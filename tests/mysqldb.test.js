/*
 * tests/mysqldb.test.js — MySQL data-layer unit tests.
 *
 * Unit-tests the mysqlSql tagged-template shim (? placeholders) and
 * createMysqlDb over a fake mysql2-style pool (query(text, values)
 * resolving to [rowsOrHeader, fields]): DDL shape, the
 * information_schema init check, TINYINT boolean mapping, JSON
 * string/object handling, and the affectedRows-based
 * version-conflict paths for scores. No real database needed —
 * real-MySQL integration is exercised separately against
 * `next start`.
 *
 * Run: node tests/mysqldb.test.js   (exit code 0 = all pass)
 */
'use strict';

const Db = require('../lib/db.js');

let passed = 0, failed = 0;
const tests = [];
function test(name, fn) { tests.push({ name, fn }); }
function eq(actual, expected, msg) {
  if (actual !== expected) throw new Error((msg || '') + ' expected ' + JSON.stringify(expected) + ' got ' + JSON.stringify(actual));
}
function ok(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }

/* Fake mysql2 pool: records calls; handler(text, values) returns
 * the rows array (SELECT) or a ResultSetHeader-like object. */
function fakePool(handler) {
  const calls = [];
  return {
    calls,
    query: async (text, values) => {
      calls.push({ text, values: values || [] });
      const result = handler ? handler(text, values || []) : [];
      return [result, []];
    }
  };
}

/* ---------- mysqlSql shim ---------- */

test('mysqlSql builds ? placeholders and preserves value order', async () => {
  const pool = fakePool(() => [{ id: 1 }]);
  const sql = Db.mysqlSql(pool);
  const rows = await sql`SELECT * FROM users WHERE id = ${'u1'} AND role = ${'admin'}`;
  eq(pool.calls[0].text, 'SELECT * FROM users WHERE id = ? AND role = ?');
  eq(JSON.stringify(pool.calls[0].values), JSON.stringify(['u1', 'admin']));
  eq(rows[0].id, 1, 'rows passthrough');
});

test('mysqlSql with no values sends raw text and empty params', async () => {
  const pool = fakePool(() => []);
  const sql = Db.mysqlSql(pool);
  await sql`DELETE FROM scores`;
  eq(pool.calls[0].text, 'DELETE FROM scores');
  eq(pool.calls[0].values.length, 0);
});

test('mysqlSql passes nulls and numbers through untouched', async () => {
  const pool = fakePool(() => ({ affectedRows: 1 }));
  const sql = Db.mysqlSql(pool);
  const res = await sql`UPDATE t SET a = ${null}, b = ${42} WHERE id = ${'x'}`;
  eq(JSON.stringify(pool.calls[0].values), JSON.stringify([null, 42, 'x']));
  eq(res.affectedRows, 1, 'write header passthrough');
});

/* ---------- createMysqlDb over a fake pool ---------- */

test('init creates all 9 tables with MySQL types and inline indexes', async () => {
  const pool = fakePool(() => ({ affectedRows: 0 }));
  const db = Db.createMysqlDb(pool);
  await db.init();
  const creates = pool.calls.filter(c => /CREATE TABLE/i.test(c.text));
  eq(creates.length, 9, 'nine CREATE TABLE statements');
  const all = pool.calls.map(c => c.text).join('\n');
  ok(all.includes('data JSON NOT NULL'), 'JSON columns');
  ok(all.includes('active TINYINT(1) NOT NULL DEFAULT 1'), 'TINYINT active');
  ok(all.includes('created_at VARCHAR(30) NOT NULL'), 'VARCHAR(30) timestamps');
  ok(all.includes('username VARCHAR(191) NOT NULL UNIQUE'), 'unique username');
  ok(all.includes('parent_id VARCHAR(191) NULL'), 'parent_id column for branches');
  ok(all.includes('KEY idx_matches_tournament (tournament_id)'), 'inline index');
  ok(all.includes('ENGINE=InnoDB'), 'InnoDB');
  ok(!/JSONB|TIMESTAMPTZ|::|RETURNING|ON CONFLICT/i.test(all), 'no Postgres syntax left');
});

test('init migrates parent_id only when the column is missing', async () => {
  const missing = fakePool(() => [{ c: 0 }]);
  await Db.createMysqlDb(missing).init();
  ok(missing.calls.some(c => /ALTER TABLE users ADD COLUMN parent_id/i.test(c.text)), 'ALTER runs when missing');
  const present = fakePool(() => [{ c: 1 }]);
  await Db.createMysqlDb(present).init();
  ok(!present.calls.some(c => /ALTER TABLE/i.test(c.text)), 'no ALTER when present');
});

test('insertUser stores moderator role and parent_id', async () => {
  const pool = fakePool(() => ({ affectedRows: 1 }));
  const db = Db.createMysqlDb(pool);
  await db.insertUser({ id: 'u_mod', username: 'mod1', displayName: 'Mod One', passwordHash: 'h',
    role: 'moderator', parentId: 'u_admin', active: true, createdAt: '2026-12-10T00:00:00.000Z' });
  const call = pool.calls[0];
  ok(/parent_id/i.test(call.text), 'insert names parent_id');
  ok(call.values.includes('moderator'), 'moderator role bound');
  ok(call.values.includes('u_admin'), 'parent id bound');
  await db.insertUser({ id: 'u_x', username: 'x', displayName: 'X', passwordHash: 'h',
    role: 'superuser', active: true, createdAt: '2026-12-10T00:00:00.000Z' });
  ok(pool.calls[1].values.includes('user'), 'unknown role normalizes to user');
  ok(pool.calls[1].values.includes(null), 'missing parent binds null');
});

test('isInitialized reads information_schema count via the setup diagnosis', async () => {
  const yes = Db.createMysqlDb(fakePool(() => [{ db_name: 'cricdoc', meta_count: 1 }]));
  eq(await yes.isInitialized(), true);
  const no = Db.createMysqlDb(fakePool(() => [{ db_name: 'cricdoc', meta_count: 0 }]));
  eq(await no.isInitialized(), false);
  const pool = fakePool(() => [{ db_name: 'cricdoc', meta_count: '1' }]);
  const strCount = Db.createMysqlDb(pool);
  eq(await strCount.isInitialized(), true, 'string count handled');
  ok(pool.calls[0].text.includes('information_schema.tables'), 'information_schema query');
  ok(pool.calls[0].text.includes('DATABASE()'), 'current-schema scope');
  ok(pool.calls[0].text.includes('db_name'), 'diagnosis asks for the connected database name');
});

test('getUserByUsername lowercases via SQL param and maps TINYINT active', async () => {
  const pool = fakePool(() => [{ id: 'u_admin', username: 'Admin', display_name: 'Administrator',
    password_hash: 'h', role: 'admin', active: 1, created_at: '2026-12-07T00:00:00.000Z' }]);
  const db = Db.createMysqlDb(pool);
  const u = await db.getUserByUsername('ADMIN');
  ok(pool.calls[0].text.includes('LOWER(username) = LOWER(?)'), 'lower() lookup: ' + pool.calls[0].text);
  eq(pool.calls[0].values[0], 'ADMIN');
  eq(u.active, true, 'TINYINT 1 -> boolean true');
  eq(u.displayName, 'Administrator');
  const pool0 = fakePool(() => [{ id: 'u2', username: 'bob', display_name: 'Bob',
    password_hash: 'h', role: 'user', active: 0, created_at: '2026-12-07T00:00:00.000Z' }]);
  const u0 = await Db.createMysqlDb(pool0).getUserById('u2');
  eq(u0.active, false, 'TINYINT 0 -> boolean false');
});

test('insertUser binds active as 1/0 and canonical timestamp', async () => {
  const pool = fakePool(() => ({ affectedRows: 1 }));
  const db = Db.createMysqlDb(pool);
  await db.insertUser({ id: 'u1', username: 'bob', displayName: 'Bob', passwordHash: 'h', role: 'user', active: false, createdAt: 'garbage' });
  eq(pool.calls[0].values[5], 0, 'active false -> 0');
  ok(!isNaN(Date.parse(pool.calls[0].values[6])), 'created_at canonicalized');
});

test('entity rows parse JSON strings defensively and pass objects through', async () => {
  const asString = Db.createMysqlDb(fakePool(() => [{ id: 't_1', owner_id: 'u1',
    data: JSON.stringify({ id: 't_1', name: 'Cup' }), updated_at: '2026-12-07T00:00:00.000Z' }]));
  const t1 = await asString.getTournament('t_1');
  eq(t1.data.name, 'Cup', 'JSON string parsed');
  const asObject = Db.createMysqlDb(fakePool(() => [{ id: 't_1', owner_id: 'u1',
    data: { id: 't_1', name: 'Cup' }, updated_at: '2026-12-07T00:00:00.000Z' }]));
  const t2 = await asObject.getTournament('t_1');
  eq(t2.data.name, 'Cup', 'JSON object passthrough');
});

test('putTournament upserts with ON DUPLICATE KEY UPDATE then re-reads', async () => {
  const pool = fakePool(text => {
    if (/^INSERT INTO tournaments/.test(text)) return { affectedRows: 1 };
    return [{ id: 't_1', owner_id: 'u1', data: { id: 't_1' }, updated_at: '2026-12-07T00:00:00.000Z' }];
  });
  const db = Db.createMysqlDb(pool);
  const out = await db.putTournament({ id: 't_1', ownerId: 'u1' }, '2026-12-07T00:00:00.000Z');
  ok(pool.calls[0].text.includes('ON DUPLICATE KEY UPDATE'), 'upsert shape');
  eq(out.id, 't_1', 're-read row returned');
});

test('putScore insert path: version 1 with parameterized data/stamp', async () => {
  const pool = fakePool(text => {
    if (/^SELECT \* FROM scores/.test(text)) return [];
    return { affectedRows: 1 };
  });
  const db = Db.createMysqlDb(pool);
  const res = await db.putScore('m_1', { matchId: 'm_1' }, 0, 'u1', '2026-12-16T10:30:00.000Z');
  eq(res.ok, true);
  eq(res.version, 1);
  const ins = pool.calls.find(c => c.text.includes('INSERT INTO scores'));
  ok(ins, 'insert issued');
  eq(ins.values[0], 'm_1');
  eq(ins.values[2], 'u1');
  eq(ins.values[3], '2026-12-16T10:30:00.000Z');
  ok(!/RETURNING/.test(ins.text), 'no RETURNING');
});

test('putScore conflict: UPDATE affectedRows 0 re-reads current version', async () => {
  let scoreVersion = 3;
  const pool = fakePool(text => {
    if (/^SELECT \* FROM scores/.test(text)) {
      return [{ match_id: 'm_1', data: { matchId: 'm_1' }, version: scoreVersion, updated_by: 'u1', updated_at: '2026-12-16T10:30:00.000Z' }];
    }
    if (/^UPDATE scores/.test(text)) { scoreVersion = 4; return { affectedRows: 0 }; }
    return { affectedRows: 1 };
  });
  const db = Db.createMysqlDb(pool);
  const res = await db.putScore('m_1', { matchId: 'm_1' }, 3, 'u1', '2026-12-16T10:31:00.000Z');
  eq(res.ok, false, 'conflict reported');
  eq(res.currentVersion, 4, 'current version re-read');
});

test('putScore happy update: affectedRows 1 bumps version', async () => {
  const pool = fakePool(text => {
    if (/^SELECT \* FROM scores/.test(text)) {
      return [{ match_id: 'm_1', data: { matchId: 'm_1' }, version: 2, updated_by: 'u1', updated_at: '2026-12-16T10:30:00.000Z' }];
    }
    return { affectedRows: 1 };
  });
  const db = Db.createMysqlDb(pool);
  const res = await db.putScore('m_1', { matchId: 'm_1' }, 2, 'u1', '2026-12-16T10:31:00.000Z');
  eq(res.ok, true);
  eq(res.version, 3);
});

test('deleteScore uses affectedRows and preserves conflict contract', async () => {
  const pool = fakePool(text => {
    if (/^SELECT \* FROM scores/.test(text)) {
      return [{ match_id: 'm_1', data: {}, version: 5, updated_by: null, updated_at: '2026-12-16T10:30:00.000Z' }];
    }
    if (/^DELETE FROM scores/.test(text)) return { affectedRows: 1 };
    return { affectedRows: 1 };
  });
  const db = Db.createMysqlDb(pool);
  const stale = await db.deleteScore('m_1', 4);
  eq(stale.ok, false, 'stale expectedVersion refused');
  eq(stale.currentVersion, 5);
  const done = await db.deleteScore('m_1', 5);
  eq(done.ok, true);
  eq(done.version, 0);
  const del = pool.calls.find(c => c.text.includes('DELETE FROM scores'));
  ok(del && !/RETURNING/.test(del.text), 'delete without RETURNING');
});

test('meta get/set backtick the reserved key/value columns', async () => {
  const pool = fakePool(text => {
    if (/^SELECT/.test(text)) return [{ value: '0' }];
    return { affectedRows: 1 };
  });
  const db = Db.createMysqlDb(pool);
  eq(await db.getMeta('epoch'), '0');
  ok(pool.calls[0].text.includes('`key` = ?'), 'backticked key');
  await db.setMeta('epoch', '1');
  ok(pool.calls[1].text.includes('ON DUPLICATE KEY UPDATE'), 'meta upsert');
});

test('createMysqlDb exposes the pool', () => {
  const pool = fakePool(() => []);
  const db = Db.createMysqlDb(pool);
  eq(db.pool, pool);
});

(async () => {
  for (const t of tests) {
    try { await t.fn(); passed++; console.log('  ok - ' + t.name); }
    catch (e) { failed++; console.log('  FAIL - ' + t.name + '\n       ' + e.message); }
  }
  console.log('\nmysqldb: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
