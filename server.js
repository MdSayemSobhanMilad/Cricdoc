/*
 * server.js — Self-hosting entry point (your own VPS or any
 * Node.js server). Zero extra dependencies beyond package.json.
 *
 * Serves the static frontend from this folder and routes /api/*
 * to the same dispatcher the Vercel serverless functions use
 * (api/_lib/dispatch.js), so behavior is identical in both
 * deployments. Configuration comes from environment variables,
 * optionally loaded from a .env file next to this script (see
 * .env.example and DEPLOYMENT.md).
 *
 * Database: PostgreSQL via DATABASE_URL — on a VPS this is the
 * PostgreSQL server you install yourself (standard `pg` driver;
 * a neon.tech URL still uses the Neon driver). Set
 * CRICKET_DB=memory for a throwaway demo with NO persistence.
 */
'use strict';

var fs = require('fs');
var path = require('path');
var http = require('http');

/* ---------- tiny .env loader (no dotenv dependency) ---------- */
(function loadDotEnv() {
  var envPath = path.join(__dirname, '.env');
  var text;
  try { text = fs.readFileSync(envPath, 'utf8'); } catch (e) { return; }
  text.split(/\r?\n/).forEach(function (line) {
    var m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) return;
    var key = m[1];
    var value = m[2];
    if ((value.charAt(0) === '"' && value.charAt(value.length - 1) === '"') ||
        (value.charAt(0) === "'" && value.charAt(value.length - 1) === "'")) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  });
})();

/* ---------- database mode ---------- */
var Db = require('./api/_lib/db.js');
var MEMORY_MODE = process.env.CRICKET_DB === 'memory';
if (MEMORY_MODE) {
  Db.setDbForTests(Db.createMemoryDb());
  console.warn('[cricket] WARNING: CRICKET_DB=memory — demo mode. ' +
    'All data is kept in RAM and is LOST when the server restarts. ' +
    'Set DATABASE_URL (PostgreSQL) for real use.');
}

var dispatch = require('./api/_lib/dispatch.js');

/* ---------- API routing (mirrors the Vercel grouped files) ---------- */
function apiRoute(segments) {
  if (segments.length === 1) return dispatch.singleAction;
  if (segments.length === 2 && segments[0] === 'auth') return dispatch.authAction;
  if (segments[0] === 'tournaments') {
    if (segments.length === 2) return dispatch.tournament;
    if (segments.length === 3 && segments[2] === 'assignments') return dispatch.tournamentAssignments;
    if (segments.length === 4 && segments[2] === 'assignments') return dispatch.tournamentAssignmentUser;
  }
  if (segments[0] === 'matches') {
    if (segments.length === 2) return dispatch.match;
    if (segments.length === 3 && segments[2] === 'reset-score') return dispatch.matchResetScore;
  }
  if (segments.length === 2 && segments[0] === 'scores') return dispatch.score;
  if (segments.length === 2 && segments[0] === 'users') return dispatch.user;
  return null;
}

function sendJson404(res) {
  res.statusCode = 404;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify({ ok: false, error: 'not-found' }));
}

/* ---------- static file serving ---------- */
var ROOT = __dirname;
var MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff'
};

/* Paths that must never be served: dotfiles (.env, .gitignore, ...),
 * server-side code and config, tests, dependencies, archives. */
function isBlocked(segments, filePath) {
  for (var i = 0; i < segments.length; i++) {
    if (segments[i].charAt(0) === '.') return true;
  }
  var first = segments[0] || '';
  if (first === 'node_modules' || first === 'tests' || first === 'api') return true;
  var base = path.basename(filePath);
  if (base === 'server.js' || base === 'package.json' || base === 'package-lock.json') return true;
  if (/\.zip$/i.test(base)) return true;
  return false;
}

function sendFile(req, res, filePath) {
  var ext = path.extname(filePath).toLowerCase();
  fs.stat(filePath, function (err, st) {
    if (err || !st.isFile()) return sendStatic404(res);
    res.statusCode = 200;
    res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
    if (ext === '.html' || ext === '.js' || ext === '.css') {
      res.setHeader('Cache-Control', 'no-cache');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=86400');
    }
    res.setHeader('Content-Length', st.size);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(filePath).pipe(res);
  });
}

function sendStatic404(res) {
  res.statusCode = 404;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.end('Not found');
}

function serveStatic(req, res, pathname) {
  var segments = pathname.split('/').filter(function (s) { return s !== ''; });
  var decoded = segments.map(function (s) {
    try { return decodeURIComponent(s); } catch (e) { return s; }
  });
  if (decoded.some(function (s) { return s === '..' || s.indexOf('/') !== -1 || s.indexOf('\\') !== -1; })) {
    return sendStatic404(res);
  }
  var filePath = path.resolve(ROOT, decoded.join(path.sep));
  if (filePath !== ROOT && filePath.indexOf(ROOT + path.sep) !== 0) {
    return sendStatic404(res); // path traversal
  }
  if (isBlocked(decoded, filePath)) return sendStatic404(res);
  if (decoded.length === 0) return sendFile(req, res, path.join(ROOT, 'index.html'));
  fs.stat(filePath, function (err, st) {
    if (!err && st.isFile()) return sendFile(req, res, filePath);
    var last = decoded[decoded.length - 1] || '';
    if (last.indexOf('.') === -1) {
      // Extensionless path: hash-routed SPA fallback.
      return sendFile(req, res, path.join(ROOT, 'index.html'));
    }
    return sendStatic404(res);
  });
}

/* ---------- server ---------- */
var server = http.createServer(function (req, res) {
  var pathname = '/';
  try { pathname = new URL(req.url || '/', 'http://localhost').pathname; }
  catch (e) { pathname = String(req.url || '/').split('?')[0]; }

  if (pathname === '/api' || pathname.indexOf('/api/') === 0) {
    var segments = pathname.split('/').filter(function (s) { return s !== ''; }).slice(1);
    var handler = apiRoute(segments);
    if (!handler) return sendJson404(res);
    Promise.resolve(handler(req, res)).catch(function (err) {
      console.error('[cricket] API error:', err && err.stack || err);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ ok: false, error: 'server-error' }));
      } else {
        res.end();
      }
    });
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') return sendStatic404(res);
  serveStatic(req, res, pathname);
});

var PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', function () {
  var actual = server.address() && server.address().port;
  console.log('[cricket] listening on http://0.0.0.0:' + actual +
    ' (db: ' + (MEMORY_MODE ? 'memory (demo, not persistent)'
      : 'postgresql (' + Db.selectDriver(process.env.DATABASE_URL, process.env.DB_DRIVER) + ' driver)') + ')');
});

process.on('SIGTERM', function () {
  console.log('[cricket] SIGTERM received, shutting down…');
  server.close(function () { process.exit(0); });
  setTimeout(function () { process.exit(0); }, 5000).unref();
});
process.on('SIGINT', function () {
  server.close(function () { process.exit(0); });
  setTimeout(function () { process.exit(0); }, 5000).unref();
});
