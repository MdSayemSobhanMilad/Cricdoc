/*
 * lib/db.js — Database layer for server mode (MySQL) and tests (in-memory).
 *
 * Implementations of one semantic helper interface:
 *   - createMysqlDb(poolOrUrl): MySQL 8 via the mysql2 promise
 *     driver, adapted by mysqlSql() to a tagged-template `sql`
 *     shape with ? placeholders. DATABASE_URL looks like
 *     mysql://cricdoc:PASSWORD@localhost:3306/cricdoc.
 *   - createMemoryDb(): in-memory Maps with identical semantics,
 *     used by tests (no HTTP, no real database) and by the
 *     CRICKET_DB=memory demo mode.
 *
 * Schema (JSON-document style mirroring the localStorage model):
 *   users(id, username UNIQUE, display_name, password_hash, role, active, created_at, parent_id)
 *   tournaments(id, owner_id, data JSON, updated_at)
 *   matches(id, tournament_id NULL, data JSON, updated_at)
 *   scores(match_id PK, data JSON, version INT, updated_by, updated_at)
 *   redo_stacks(match_id PK, data JSON, updated_at)
 *   settings(id=1, data JSON, updated_at)
 *   activity_log(id, at, user_id, action, details)   (pruned to latest 1000)
 *   tombstones(id, kind, at)                          (pruned after 7 days)
 *   meta(key, value)                                  (dataset epoch, seed flags)
 *
 * Timestamps are app-generated ISO-8601 UTC strings stored in
 * VARCHAR(30) columns, so watermark comparisons (>=) keep exact
 * lexicographic semantics identical to the in-memory double.
 *
 * Score writes are version-checked (optimistic concurrency): putScore /
 * deleteScore only apply when expectedVersion matches the stored row
 * version (0 / null means "no score row expected"). Conflicts return
 * {ok:false, currentVersion} so the client can refetch + recompute.
 */
'use strict';

function nowISO() { return new Date().toISOString(); }
function toISO(v) {
  if (v == null) return null;
  if (v instanceof Date) return v.toISOString();
  var d = new Date(v);
  return isNaN(d) ? String(v) : d.toISOString();
}
function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }
function msOf(iso) { var t = Date.parse(iso || ''); return isNaN(t) ? 0 : t; }
function normalizeAccountRole(role) {
  return role === 'admin' || role === 'moderator' ? role : 'user';
}

/* Watermark / timestamp hardening.
 *
 * Root cause of the live /api/changes 500: JavaScript's Date.parse
 * accepts '0' (it yields 2000-01-01), so a raw client watermark of
 * '0' passed the handler's isNaN check and reached Postgres, which
 * rejects '0' as timestamp input. Every watermark is therefore
 * canonicalized to an ISO string here before it can reach SQL. Client
 * input can never produce a 500: anything unparseable (or a
 * non-positive number) means "from the beginning" (epoch), which
 * the polling client reconciles like a full sync.
 */
var EPOCH_ISO = '1970-01-01T00:00:00.000Z';
function dateFromNumeric(n) {
  if (!isFinite(n) || n <= 0) return null;
  var ms = n >= 1e12 ? n : (n >= 1e9 ? n * 1000 : null);
  if (ms == null) return null;
  var d = new Date(ms);
  return isNaN(d) ? null : d;
}
function dateFromValue(value) {
  if (value == null || value === '') return null;
  if (value instanceof Date) return isNaN(value) ? null : value;
  if (typeof value === 'number') return dateFromNumeric(value);
  var s = String(value).trim();
  if (!s) return null;
  if (/^-?\d+(\.\d+)?$/.test(s)) return dateFromNumeric(Number(s));
  var t = Date.parse(s);
  return isNaN(t) ? null : new Date(t);
}
function normalizeSince(value) {
  var d = dateFromValue(value);
  return d ? d.toISOString() : EPOCH_ISO;
}
/* For writes: a valid timestamp keeps its instant (canonical ISO);
 * anything else falls back to now, so imported/malformed stamps
 * cannot fail a timestamp column either. */
function normalizeTimestamp(value) {
  var d = dateFromValue(value);
  return d ? d.toISOString() : nowISO();
}
function safeVersion(v) {
  var n = Number(v);
  return isFinite(n) && n > 0 ? Math.floor(n) : 0;
}
function safeLimit(v, def) {
  var n = Number(v);
  if (!isFinite(n) || n <= 0) return def || 200;
  return Math.min(1000, Math.max(1, Math.floor(n)));
}
function hasId(v) { return v != null && v !== ''; }

/* ---------- setup diagnosis (v9.40.0) ----------
 * The setup screen used to say only "database connected but not
 * initialized", which gives no clue when the real problem is a
 * DATABASE_URL without a database name (DATABASE() is NULL, so the
 * meta check finds nothing) or a DATABASE_URL naming the wrong
 * database. These helpers name the connected database and the exact
 * problem — database NAME only, never credentials, host or user. */
function parseDatabaseUrlName(url) {
  if (typeof url !== 'string' || !url) return null;
  try {
    var name = new URL(url).pathname.replace(/^\/+/, '');
    if (!name) return null;
    try { name = decodeURIComponent(name); } catch (e) { /* keep raw */ }
    return name || null;
  } catch (e) { return null; }
}
function safeErrorCode(e) {
  var code = e && e.code ? String(e.code) : '';
  return /^[A-Za-z0-9_]{1,64}$/.test(code) ? code : null;
}
function buildSetupDiagnosis(opts) {
  opts = opts || {};
  var kind = opts.kind === 'memory' ? 'memory' : 'mysql';
  var database = opts.database != null && opts.database !== '' ? String(opts.database) : null;
  var initialized = !!opts.initialized;
  var errorCode = opts.errorCode ? safeErrorCode({ code: opts.errorCode }) : null;
  var reason, message, hint;
  if (errorCode) {
    reason = 'unreachable';
    message = 'CricMan could not check the database (error ' + errorCode + '). ' +
      'Check that MySQL is running and that DATABASE_URL in .env is correct, then restart the server.';
    hint = 'Do not run the one-time setup link until the database check passes.';
  } else if (kind === 'mysql' && !database) {
    reason = 'no-database-selected';
    message = 'DATABASE_URL has no database name — add /<dbname> at the end ' +
      '(for example /cricdoc). The server connected to MySQL, but no database is selected, ' +
      'so CricMan cannot see its tables even if they already exist.';
    hint = 'Fix DATABASE_URL, restart the server (stopping the old process first), then reload. ' +
      'Do not run the one-time setup link for this problem.';
  } else if (!initialized) {
    reason = 'meta-missing';
    if (kind === 'memory') {
      message = 'The in-memory demo database has not been set up yet.';
      hint = 'Run the one-time setup link once to seed the demo database.';
    } else {
      message = 'Connected to database "' + database + '", but the CricMan meta table was not found there. ' +
        'If your CricMan tables already live in a different database, the database name at the end of ' +
        'DATABASE_URL is wrong — fix it and restart the server.';
      hint = 'Only run the one-time setup link if "' + database + '" really is a fresh install. ' +
        'If you just pulled new code, also make sure the old server process was stopped before npm start — ' +
        'a running server keeps the .env values it read at startup.';
    }
  } else {
    reason = 'ready';
    message = kind === 'memory'
      ? 'The in-memory demo database is set up.'
      : 'Connected to database "' + database + '" and the CricMan tables were found.';
    hint = '';
  }
  return { kind: kind, database: database, databaseSelected: !!database,
    initialized: initialized, reason: reason, errorCode: errorCode,
    message: message, hint: hint };
}

/* ================= MySQL implementation (mysql2) ================= */

/* Adapt a mysql2 promise Pool/Connection to the tagged-template
 * sql shape used below: sql`… ${value} …` becomes a parameterized
 * query with ? placeholders. Resolves to the rows array for
 * SELECTs and to the ResultSetHeader (with affectedRows) for
 * INSERT/UPDATE/DELETE. */
function mysqlSql(pool) {
  return async function sql(strings) {
    var values = Array.prototype.slice.call(arguments, 1);
    var text = strings[0];
    for (var i = 0; i < values.length; i++) {
      text += '?' + strings[i + 1];
    }
    var result = await pool.query(text, values);
    return result[0];
  };
}

function jsonVal(v) {
  if (typeof v === 'string') {
    try { return JSON.parse(v); } catch (e) { return v; }
  }
  return v;
}
function boolVal(v) {
  return v === true || Number(v) === 1;
}

function createMysqlDb(poolOrUrl) {
  var pool = poolOrUrl;
  if (!pool || typeof pool.query !== 'function') {
    var mysql = require('mysql2/promise');
    pool = mysql.createPool({
      uri: String(poolOrUrl || ''),
      connectionLimit: 10,
      charset: 'utf8mb4',
      timezone: 'Z'
    });
  }
  var sql = mysqlSql(pool);
  var initialized = null; // cached promise

  function init() {
    if (!initialized) {
      initialized = (async function () {
        await sql`CREATE TABLE IF NOT EXISTS users (
          id VARCHAR(191) PRIMARY KEY, username VARCHAR(191) NOT NULL UNIQUE,
          display_name VARCHAR(255) NOT NULL, password_hash VARCHAR(255) NOT NULL,
          role VARCHAR(32) NOT NULL DEFAULT 'user',
          active TINYINT(1) NOT NULL DEFAULT 1, created_at VARCHAR(30) NOT NULL,
          parent_id VARCHAR(191) NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;
        // Migration (v9.28.0): parent_id (account creator) for the
        // moderator branch model. Existing installs gain the column
        // with NULLs, which read as "root / admin branch".
        var pcols = await sql`SELECT COUNT(*) AS c FROM information_schema.columns
          WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'parent_id'`;
        if (!(pcols[0] && Number(pcols[0].c) > 0)) {
          await sql`ALTER TABLE users ADD COLUMN parent_id VARCHAR(191) NULL`;
        }
        await sql`CREATE TABLE IF NOT EXISTS tournaments (
          id VARCHAR(191) PRIMARY KEY, owner_id VARCHAR(191) NULL,
          data JSON NOT NULL, updated_at VARCHAR(30) NOT NULL,
          KEY idx_tournaments_updated (updated_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;
        await sql`CREATE TABLE IF NOT EXISTS matches (
          id VARCHAR(191) PRIMARY KEY, tournament_id VARCHAR(191) NULL,
          data JSON NOT NULL, updated_at VARCHAR(30) NOT NULL,
          KEY idx_matches_tournament (tournament_id),
          KEY idx_matches_updated (updated_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;
        await sql`CREATE TABLE IF NOT EXISTS scores (
          match_id VARCHAR(191) PRIMARY KEY, data JSON NOT NULL,
          version INT NOT NULL, updated_by VARCHAR(191) NULL,
          updated_at VARCHAR(30) NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;
        await sql`CREATE TABLE IF NOT EXISTS redo_stacks (
          match_id VARCHAR(191) PRIMARY KEY, data JSON NOT NULL,
          updated_at VARCHAR(30) NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;
        await sql`CREATE TABLE IF NOT EXISTS settings (
          id INT PRIMARY KEY, data JSON NOT NULL, updated_at VARCHAR(30) NOT NULL,
          CONSTRAINT chk_settings_singleton CHECK (id = 1)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;
        await sql`CREATE TABLE IF NOT EXISTS activity_log (
          id VARCHAR(191) PRIMARY KEY, at VARCHAR(30) NOT NULL,
          user_id VARCHAR(191) NULL, action VARCHAR(191) NOT NULL, details TEXT NULL,
          KEY idx_activity_at (at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;
        await sql`CREATE TABLE IF NOT EXISTS tombstones (
          id VARCHAR(191) NOT NULL, kind VARCHAR(64) NOT NULL,
          at VARCHAR(30) NOT NULL, PRIMARY KEY (id, kind),
          KEY idx_tombstones_at (at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;
        await sql`CREATE TABLE IF NOT EXISTS meta (
          \`key\` VARCHAR(191) PRIMARY KEY, \`value\` TEXT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;
        return true;
      })();
    }
    return initialized;
  }

  var configuredDbName = typeof poolOrUrl === 'string' ? parseDatabaseUrlName(poolOrUrl) : null;

  async function setupDiagnosis() {
    try {
      var rows = await sql`SELECT DATABASE() AS db_name,
        (SELECT COUNT(*) FROM information_schema.tables
          WHERE table_schema = DATABASE() AND table_name = 'meta') AS meta_count`;
      var row = rows[0] || {};
      return buildSetupDiagnosis({ kind: 'mysql',
        database: row.db_name != null ? row.db_name : configuredDbName,
        initialized: Number(row.meta_count) > 0 });
    } catch (e) {
      return buildSetupDiagnosis({ kind: 'mysql', database: configuredDbName,
        initialized: false, errorCode: safeErrorCode(e) || 'DB_ERROR' });
    }
  }

  async function isInitialized() {
    return (await setupDiagnosis()).initialized;
  }

  function userRow(r) {
    return r ? { id: r.id, username: r.username, displayName: r.display_name,
      passwordHash: r.password_hash, role: r.role, active: boolVal(r.active),
      parentId: r.parent_id || null,
      createdAt: toISO(r.created_at) } : null;
  }
  function entityRow(r) {
    return r ? { id: r.id, ownerId: r.owner_id || null, tournamentId: r.tournament_id || null,
      data: jsonVal(r.data), updatedAt: toISO(r.updated_at) } : null;
  }
  function scoreRow(r) {
    return r ? { matchId: r.match_id, data: jsonVal(r.data), version: Number(r.version),
      updatedBy: r.updated_by || null, updatedAt: toISO(r.updated_at) } : null;
  }

  var db = {
    init: init,
    isInitialized: isInitialized,
    setupDiagnosis: setupDiagnosis,
    now: nowISO,
    pool: pool,

    /* users */
    getUserById: async function (id) {
      var rows = await sql`SELECT * FROM users WHERE id = ${id}`;
      return userRow(rows[0]);
    },
    getUserByUsername: async function (username) {
      var rows = await sql`SELECT * FROM users WHERE LOWER(username) = LOWER(${String(username || '')})`;
      return userRow(rows[0]);
    },
    listUsers: async function () {
      var rows = await sql`SELECT * FROM users ORDER BY created_at ASC`;
      return rows.map(userRow);
    },
    insertUser: async function (u) {
      if (!u || !hasId(u.id)) return null;
      var username = String(u.username || '');
      await sql`INSERT INTO users (id, username, display_name, password_hash, role, active, created_at, parent_id)
        VALUES (${u.id}, ${username}, ${String(u.displayName || username)}, ${String(u.passwordHash || '')}, ${normalizeAccountRole(u.role)}, ${u.active !== false ? 1 : 0}, ${normalizeTimestamp(u.createdAt)}, ${u.parentId || null})`;
      return u;
    },
    updateUser: async function (id, fields) {
      var cur = await this.getUserById(id);
      if (!cur) return null;
      var next = { displayName: fields.displayName != null ? fields.displayName : cur.displayName,
        role: fields.role != null ? normalizeAccountRole(fields.role) : cur.role,
        active: fields.active != null ? !!fields.active : cur.active,
        parentId: fields.parentId !== undefined ? (fields.parentId || null) : cur.parentId,
        passwordHash: fields.passwordHash != null ? fields.passwordHash : cur.passwordHash };
      await sql`UPDATE users SET display_name = ${next.displayName}, role = ${next.role},
        active = ${next.active ? 1 : 0}, password_hash = ${next.passwordHash},
        parent_id = ${next.parentId} WHERE id = ${id}`;
      return this.getUserById(id);
    },
    deleteUser: async function (id) {
      await sql`DELETE FROM users WHERE id = ${id}`;
    },

    /* tournaments / matches */
    getTournament: async function (id) {
      var rows = await sql`SELECT * FROM tournaments WHERE id = ${id}`;
      return entityRow(rows[0]);
    },
    listTournaments: async function () {
      var rows = await sql`SELECT * FROM tournaments ORDER BY updated_at ASC`;
      return rows.map(entityRow);
    },
    listTournamentsSince: async function (since) {
      var rows = await sql`SELECT * FROM tournaments WHERE updated_at >= ${normalizeSince(since)} ORDER BY updated_at ASC`;
      return rows.map(entityRow);
    },
    putTournament: async function (data, stamp) {
      if (!data || !hasId(data.id)) return null;
      await sql`INSERT INTO tournaments (id, owner_id, data, updated_at)
        VALUES (${data.id}, ${data.ownerId || null}, ${JSON.stringify(data)}, ${normalizeTimestamp(stamp)})
        ON DUPLICATE KEY UPDATE owner_id = VALUES(owner_id), data = VALUES(data), updated_at = VALUES(updated_at)`;
      return this.getTournament(data.id);
    },
    deleteTournament: async function (id) {
      await sql`DELETE FROM tournaments WHERE id = ${id}`;
    },
    getMatch: async function (id) {
      var rows = await sql`SELECT * FROM matches WHERE id = ${id}`;
      return entityRow(rows[0]);
    },
    listMatches: async function () {
      var rows = await sql`SELECT * FROM matches ORDER BY updated_at ASC`;
      return rows.map(entityRow);
    },
    listMatchesSince: async function (since) {
      var rows = await sql`SELECT * FROM matches WHERE updated_at >= ${normalizeSince(since)} ORDER BY updated_at ASC`;
      return rows.map(entityRow);
    },
    listMatchesByTournament: async function (tournamentId) {
      var rows = await sql`SELECT * FROM matches WHERE tournament_id = ${tournamentId} ORDER BY updated_at ASC`;
      return rows.map(entityRow);
    },
    putMatch: async function (data, stamp) {
      if (!data || !hasId(data.id)) return null;
      await sql`INSERT INTO matches (id, tournament_id, data, updated_at)
        VALUES (${data.id}, ${data.tournamentId || null}, ${JSON.stringify(data)}, ${normalizeTimestamp(stamp)})
        ON DUPLICATE KEY UPDATE tournament_id = VALUES(tournament_id), data = VALUES(data), updated_at = VALUES(updated_at)`;
      return this.getMatch(data.id);
    },
    deleteMatch: async function (id) {
      await sql`DELETE FROM matches WHERE id = ${id}`;
    },

    /* scores (version-checked) */
    getScore: async function (matchId) {
      var rows = await sql`SELECT * FROM scores WHERE match_id = ${matchId}`;
      return scoreRow(rows[0]);
    },
    putScore: async function (matchId, data, expectedVersion, updatedBy, stamp) {
      if (!hasId(matchId)) return { ok: false, currentVersion: 0 };
      var expected = safeVersion(expectedVersion);
      var stampIso = normalizeTimestamp(stamp);
      var cur = await this.getScore(matchId);
      if (!cur) {
        if (expected > 0) return { ok: false, currentVersion: 0 };
        try {
          await sql`INSERT INTO scores (match_id, data, version, updated_by, updated_at)
            VALUES (${matchId}, ${JSON.stringify(data)}, 1, ${updatedBy || null}, ${stampIso})`;
          return { ok: true, version: 1, updatedAt: stampIso };
        } catch (e) { // lost an insert race
          var now1 = await this.getScore(matchId);
          return { ok: false, currentVersion: now1 ? now1.version : 0 };
        }
      }
      if (cur.version !== expected) return { ok: false, currentVersion: cur.version };
      var upd = await sql`UPDATE scores SET data = ${JSON.stringify(data)},
        version = version + 1, updated_by = ${updatedBy || null}, updated_at = ${stampIso}
        WHERE match_id = ${matchId} AND version = ${expected}`;
      if (!upd || upd.affectedRows !== 1) {
        var now2 = await this.getScore(matchId);
        return { ok: false, currentVersion: now2 ? now2.version : 0 };
      }
      return { ok: true, version: expected + 1, updatedAt: stampIso };
    },
    deleteScore: async function (matchId, expectedVersion) {
      if (!hasId(matchId)) return { ok: false, currentVersion: 0 };
      var expected = safeVersion(expectedVersion);
      var cur = await this.getScore(matchId);
      if (!cur) return expected > 0 ? { ok: false, currentVersion: 0 } : { ok: true, version: 0 };
      if (cur.version !== expected) return { ok: false, currentVersion: cur.version };
      var del = await sql`DELETE FROM scores WHERE match_id = ${matchId} AND version = ${expected}`;
      if (!del || del.affectedRows !== 1) {
        var now3 = await this.getScore(matchId);
        return { ok: false, currentVersion: now3 ? now3.version : 0 };
      }
      return { ok: true, version: 0 };
    },
    /* Score metadata for every match that has a score row and/or a redo
     * stack: [{matchId, version, updatedAt, updatedBy, redoCount}]. */
    listScoreMeta: async function () {
      var scores = await sql`SELECT match_id, version, updated_by, updated_at FROM scores`;
      var redos = await sql`SELECT match_id, data, updated_at FROM redo_stacks`;
      return mergeScoreMeta(scores.map(function (r) {
        return { matchId: r.match_id, version: Number(r.version), updatedBy: r.updated_by || null, updatedAt: toISO(r.updated_at) };
      }), redos.map(function (r) {
        return { matchId: r.match_id, redoCount: redoStackOf(jsonVal(r.data)).length, updatedAt: toISO(r.updated_at) };
      }));
    },
    /* Full score payloads ({matchId, data|null, redo, version, updatedAt,
     * updatedBy}) for matches whose score or redo changed since `since`,
     * including score deletions (data null). */
    listScoreChangesSince: async function (since) {
      var sinceIso = normalizeSince(since);
      var changed = await sql`SELECT * FROM scores WHERE updated_at >= ${sinceIso}`;
      var redoChanged = await sql`SELECT * FROM redo_stacks WHERE updated_at >= ${sinceIso}`;
      var tombs = await sql`SELECT * FROM tombstones WHERE kind = 'score' AND at >= ${sinceIso}`;
      var ids = {};
      changed.forEach(function (r) { ids[r.match_id] = true; });
      redoChanged.forEach(function (r) { ids[r.match_id] = true; });
      tombs.forEach(function (r) { ids[r.id] = true; });
      var out = [];
      for (var matchId of Object.keys(ids)) {
        var s = await this.getScore(matchId);
        var redo = await this.getRedo(matchId);
        out.push({ matchId: matchId, data: s ? s.data : null, redo: redo,
          version: s ? s.version : 0, updatedAt: s ? s.updatedAt : null,
          updatedBy: s ? s.updatedBy : null });
      }
      return out;
    },

    /* redo stacks */
    getRedo: async function (matchId) {
      var rows = await sql`SELECT data FROM redo_stacks WHERE match_id = ${matchId}`;
      return rows.length ? redoStackOf(jsonVal(rows[0].data)) : [];
    },
    putRedo: async function (matchId, stack, stamp) {
      if (!hasId(matchId)) return;
      if (!stack || !stack.length) { await this.deleteRedo(matchId); return; }
      await sql`INSERT INTO redo_stacks (match_id, data, updated_at)
        VALUES (${matchId}, ${JSON.stringify({ matchId: matchId, stack: stack })}, ${normalizeTimestamp(stamp)})
        ON DUPLICATE KEY UPDATE data = VALUES(data), updated_at = VALUES(updated_at)`;
    },
    deleteRedo: async function (matchId) {
      await sql`DELETE FROM redo_stacks WHERE match_id = ${matchId}`;
    },

    /* settings */
    getSettings: async function () {
      var rows = await sql`SELECT data, updated_at FROM settings WHERE id = 1`;
      return rows.length ? { data: jsonVal(rows[0].data), updatedAt: toISO(rows[0].updated_at) } : null;
    },
    putSettings: async function (data, stamp) {
      var stampIso = normalizeTimestamp(stamp);
      await sql`INSERT INTO settings (id, data, updated_at)
        VALUES (1, ${JSON.stringify(data)}, ${stampIso})
        ON DUPLICATE KEY UPDATE data = VALUES(data), updated_at = VALUES(updated_at)`;
      return { data: data, updatedAt: stampIso };
    },

    /* activity */
    insertActivity: async function (entry) {
      entry = entry || {};
      var id = hasId(entry.id) ? String(entry.id)
        : 'act_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9);
      await sql`INSERT IGNORE INTO activity_log (id, at, user_id, action, details)
        VALUES (${id}, ${normalizeTimestamp(entry.at)}, ${entry.userId || null}, ${String(entry.action || '')}, ${String(entry.details || '')})`;
      await sql`DELETE FROM activity_log WHERE id IN
        (SELECT id FROM (SELECT id FROM activity_log ORDER BY at DESC LIMIT 100000 OFFSET 1000) AS old_ids)`;
      return entry;
    },
    listActivity: async function (limit) {
      var rows = await sql`SELECT * FROM activity_log ORDER BY at DESC LIMIT ${safeLimit(limit, 200)}`;
      return rows.map(activityRow);
    },
    listActivitySince: async function (since) {
      var rows = await sql`SELECT * FROM activity_log WHERE at >= ${normalizeSince(since)} ORDER BY at ASC`;
      return rows.map(activityRow);
    },

    /* tombstones */
    addTombstone: async function (id, kind, stamp) {
      if (!hasId(id) || !hasId(kind)) return;
      await sql`INSERT INTO tombstones (id, kind, at) VALUES (${id}, ${kind}, ${normalizeTimestamp(stamp)})
        ON DUPLICATE KEY UPDATE at = VALUES(at)`;
      var cutoff = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
      await sql`DELETE FROM tombstones WHERE at < ${cutoff}`;
    },
    listTombstonesSince: async function (since) {
      var rows = await sql`SELECT * FROM tombstones WHERE at >= ${normalizeSince(since)} ORDER BY at ASC`;
      return rows.map(function (r) { return { id: r.id, kind: r.kind, at: toISO(r.at) }; });
    },

    /* meta */
    getMeta: async function (key) {
      var rows = await sql`SELECT \`value\` FROM meta WHERE \`key\` = ${key}`;
      return rows.length ? rows[0].value : null;
    },
    setMeta: async function (key, value) {
      await sql`INSERT INTO meta (\`key\`, \`value\`) VALUES (${key}, ${value})
        ON DUPLICATE KEY UPDATE \`value\` = VALUES(\`value\`)`;
    },

    wipeAll: async function () {
      await sql`DELETE FROM scores`;
      await sql`DELETE FROM redo_stacks`;
      await sql`DELETE FROM matches`;
      await sql`DELETE FROM tournaments`;
      await sql`DELETE FROM users`;
      await sql`DELETE FROM settings`;
      await sql`DELETE FROM activity_log`;
      await sql`DELETE FROM tombstones`;
    }
  };
  return db;
}
function redoStackOf(data) {
  if (Array.isArray(data)) return data;
  return (data && Array.isArray(data.stack)) ? data.stack : [];
}
function activityRow(r) {
  return { id: r.id, at: toISO(r.at), userId: r.user_id || null, action: r.action, details: r.details || '' };
}
function mergeScoreMeta(scores, redos) {
  var byId = {};
  scores.forEach(function (s) {
    byId[s.matchId] = { matchId: s.matchId, version: s.version, updatedAt: s.updatedAt, updatedBy: s.updatedBy, redoCount: 0 };
  });
  redos.forEach(function (r) {
    if (!byId[r.matchId]) byId[r.matchId] = { matchId: r.matchId, version: 0, updatedAt: r.updatedAt, updatedBy: null, redoCount: 0 };
    byId[r.matchId].redoCount = r.redoCount;
  });
  return Object.keys(byId).map(function (k) { return byId[k]; });
}

/* ================= In-memory implementation (tests) ================= */

function createMemoryDb() {
  var initialized = false;
  var users = new Map(), tournaments = new Map(), matches = new Map(),
      scores = new Map(), redos = new Map(), activity = [], tombstones = new Map(),
      meta = new Map(), settingsRow = null;

  function ent(m, id) { var r = m.get(id); return r ? clone(r) : null; }
  function sinceList(map, since) {
    var t = msOf(normalizeSince(since));
    return Array.from(map.values()).filter(function (r) { return msOf(r.updatedAt) >= t; })
      .sort(function (a, b) { return msOf(a.updatedAt) - msOf(b.updatedAt); }).map(clone);
  }

  var db = {
    init: async function () { initialized = true; return true; },
    isInitialized: async function () { return initialized; },
    setupDiagnosis: async function () {
      return buildSetupDiagnosis({ kind: 'memory', database: null, initialized: initialized });
    },
    now: nowISO,

    getUserById: async function (id) { return ent(users, id); },
    getUserByUsername: async function (username) {
      var un = String(username || '').toLowerCase();
      var found = null;
      users.forEach(function (u) { if (u.username.toLowerCase() === un) found = u; });
      return found ? clone(found) : null;
    },
    listUsers: async function () {
      return Array.from(users.values()).sort(function (a, b) { return msOf(a.createdAt) - msOf(b.createdAt); }).map(clone);
    },
    insertUser: async function (u) {
      if (!u || !hasId(u.id)) return null;
      var username = String(u.username || '');
      var dup = false;
      users.forEach(function (x) { if (String(x.username || '').toLowerCase() === username.toLowerCase()) dup = true; });
      if (dup) { var e = new Error('duplicate username'); e.code = '23505'; throw e; }
      var stored = clone(u);
      stored.username = username;
      stored.displayName = String(u.displayName || username);
      stored.passwordHash = String(u.passwordHash || '');
      stored.role = normalizeAccountRole(u.role);
      stored.parentId = u.parentId || null;
      stored.active = u.active !== false;
      stored.createdAt = normalizeTimestamp(u.createdAt);
      users.set(u.id, stored); return clone(stored);
    },
    updateUser: async function (id, fields) {
      var cur = users.get(id); if (!cur) return null;
      if (fields.displayName != null) cur.displayName = fields.displayName;
      if (fields.role != null) cur.role = normalizeAccountRole(fields.role);
      if (fields.active != null) cur.active = !!fields.active;
      if (fields.parentId !== undefined) cur.parentId = fields.parentId || null;
      if (fields.passwordHash != null) cur.passwordHash = fields.passwordHash;
      return clone(cur);
    },
    deleteUser: async function (id) { users.delete(id); },

    getTournament: async function (id) { return ent(tournaments, id); },
    listTournaments: async function () { return Array.from(tournaments.values()).map(clone); },
    listTournamentsSince: async function (since) { return sinceList(tournaments, since); },
    putTournament: async function (data, stamp) {
      if (!data || !hasId(data.id)) return null;
      var row = { id: data.id, ownerId: data.ownerId || null, tournamentId: null, data: clone(data), updatedAt: normalizeTimestamp(stamp) };
      tournaments.set(data.id, row); return clone(row);
    },
    deleteTournament: async function (id) { tournaments.delete(id); },

    getMatch: async function (id) { return ent(matches, id); },
    listMatches: async function () { return Array.from(matches.values()).map(clone); },
    listMatchesSince: async function (since) { return sinceList(matches, since); },
    listMatchesByTournament: async function (tid) {
      return Array.from(matches.values()).filter(function (m) { return m.tournamentId === tid; }).map(clone);
    },
    putMatch: async function (data, stamp) {
      if (!data || !hasId(data.id)) return null;
      var row = { id: data.id, ownerId: null, tournamentId: data.tournamentId || null, data: clone(data), updatedAt: normalizeTimestamp(stamp) };
      matches.set(data.id, row); return clone(row);
    },
    deleteMatch: async function (id) { matches.delete(id); },

    getScore: async function (matchId) { return ent(scores, matchId); },
    putScore: async function (matchId, data, expectedVersion, updatedBy, stamp) {
      if (!hasId(matchId)) return { ok: false, currentVersion: 0 };
      var expected = safeVersion(expectedVersion);
      var stampIso = normalizeTimestamp(stamp);
      var cur = scores.get(matchId);
      if (!cur) {
        if (expected > 0) return { ok: false, currentVersion: 0 };
        scores.set(matchId, { matchId: matchId, data: clone(data), version: 1, updatedBy: updatedBy || null, updatedAt: stampIso });
        return { ok: true, version: 1, updatedAt: stampIso };
      }
      if (cur.version !== expected) return { ok: false, currentVersion: cur.version };
      cur.data = clone(data); cur.version += 1; cur.updatedBy = updatedBy || null; cur.updatedAt = stampIso;
      return { ok: true, version: cur.version, updatedAt: stampIso };
    },
    deleteScore: async function (matchId, expectedVersion) {
      if (!hasId(matchId)) return { ok: false, currentVersion: 0 };
      var expected = safeVersion(expectedVersion);
      var cur = scores.get(matchId);
      if (!cur) return expected > 0 ? { ok: false, currentVersion: 0 } : { ok: true, version: 0 };
      if (cur.version !== expected) return { ok: false, currentVersion: cur.version };
      scores.delete(matchId);
      return { ok: true, version: 0 };
    },
    listScoreMeta: async function () {
      return mergeScoreMeta(
        Array.from(scores.values()).map(function (s) {
          return { matchId: s.matchId, version: s.version, updatedAt: s.updatedAt, updatedBy: s.updatedBy };
        }),
        Array.from(redos.values()).map(function (r) {
          return { matchId: r.matchId, redoCount: redoStackOf(r.data).length, updatedAt: r.updatedAt };
        }));
    },
    listScoreChangesSince: async function (since) {
      var t = msOf(normalizeSince(since)), ids = {};
      scores.forEach(function (s) { if (msOf(s.updatedAt) >= t) ids[s.matchId] = true; });
      redos.forEach(function (r) { if (msOf(r.updatedAt) >= t) ids[r.matchId] = true; });
      tombstones.forEach(function (tb) { if (tb.kind === 'score' && msOf(tb.at) >= t) ids[tb.id] = true; });
      var out = [];
      for (var matchId of Object.keys(ids)) {
        var s = scores.get(matchId);
        out.push({ matchId: matchId, data: s ? clone(s.data) : null,
          redo: await db.getRedo(matchId), version: s ? s.version : 0,
          updatedAt: s ? s.updatedAt : null, updatedBy: s ? s.updatedBy : null });
      }
      return out;
    },

    getRedo: async function (matchId) {
      var r = redos.get(matchId);
      return r ? clone(redoStackOf(r.data)) : [];
    },
    putRedo: async function (matchId, stack, stamp) {
      if (!hasId(matchId)) return;
      if (!stack || !stack.length) { redos.delete(matchId); return; }
      redos.set(matchId, { matchId: matchId, data: { matchId: matchId, stack: clone(stack) }, updatedAt: normalizeTimestamp(stamp) });
    },
    deleteRedo: async function (matchId) { redos.delete(matchId); },

    getSettings: async function () { return settingsRow ? clone(settingsRow) : null; },
    putSettings: async function (data, stamp) {
      settingsRow = { data: clone(data), updatedAt: normalizeTimestamp(stamp) };
      return clone(settingsRow);
    },

    insertActivity: async function (entry) {
      if (!activity.some(function (e) { return e.id === entry.id; })) activity.push(clone(entry));
      activity.sort(function (a, b) { return msOf(b.at) - msOf(a.at); });
      activity = activity.slice(0, 1000);
      return clone(entry);
    },
    listActivity: async function (limit) {
      return activity.slice().sort(function (a, b) { return msOf(b.at) - msOf(a.at); })
        .slice(0, safeLimit(limit, 200)).map(clone);
    },
    listActivitySince: async function (since) {
      var t = msOf(normalizeSince(since));
      return activity.filter(function (e) { return msOf(e.at) >= t; })
        .sort(function (a, b) { return msOf(a.at) - msOf(b.at); }).map(clone);
    },

    addTombstone: async function (id, kind, stamp) {
      if (!hasId(id) || !hasId(kind)) return;
      tombstones.set(id + '|' + kind, { id: id, kind: kind, at: normalizeTimestamp(stamp) });
      var cutoff = Date.now() - 7 * 24 * 3600 * 1000;
      tombstones.forEach(function (tb, k) { if (msOf(tb.at) < cutoff) tombstones.delete(k); });
    },
    listTombstonesSince: async function (since) {
      var t = msOf(normalizeSince(since));
      return Array.from(tombstones.values()).filter(function (tb) { return msOf(tb.at) >= t; })
        .sort(function (a, b) { return msOf(a.at) - msOf(b.at); }).map(clone);
    },

    getMeta: async function (key) { return meta.has(key) ? meta.get(key) : null; },
    setMeta: async function (key, value) { meta.set(key, value); },

    wipeAll: async function () {
      users.clear(); tournaments.clear(); matches.clear(); scores.clear();
      redos.clear(); activity = []; tombstones.clear(); settingsRow = null;
    }
  };
  return db;
}

/* Default DB built lazily from DATABASE_URL (MySQL via mysql2). */
var _defaultDb = null;
function defaultDb() {
  if (_defaultDb) return _defaultDb;
  var url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  _defaultDb = createMysqlDb(url);
  return _defaultDb;
}
var _testDb = null;
function setDbForTests(db) { _testDb = db; }
function getDb() { return _testDb || defaultDb(); }

module.exports = { createMysqlDb: createMysqlDb, mysqlSql: mysqlSql,
  createMemoryDb: createMemoryDb, parseDatabaseUrlName: parseDatabaseUrlName,
  buildSetupDiagnosis: buildSetupDiagnosis,
  getDb: getDb, setDbForTests: setDbForTests, nowISO: nowISO, toISO: toISO, clone: clone,
  normalizeSince: normalizeSince, normalizeTimestamp: normalizeTimestamp };
