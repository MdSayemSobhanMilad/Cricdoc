/*
 * tests/server.test.js — Self-hosting server (server.js) smoke tests.
 *
 * Spawns `node server.js` as a child process in demo mode
 * (CRICKET_DB=memory, ephemeral port via PORT=0) and exercises the
 * real HTTP surface: static serving, API routing through
 * api/_lib/dispatch.js, setup/login flow, and the blocked-path
 * rules (.env, server.js, unknown API paths).
 *
 * Run: node tests/server.test.js   (exit code 0 = all pass)
 */
'use strict';

const { spawn } = require('child_process');
const http = require('http');
const path = require('path');

let passed = 0, failed = 0;
const tests = [];
function test(name, fn) { tests.push({ name, fn }); }
function eq(actual, expected, msg) {
  if (actual !== expected) throw new Error((msg || '') + ' expected ' + JSON.stringify(expected) + ' got ' + JSON.stringify(actual));
}
function ok(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }

function request(port, method, urlPath, body, headers) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null : JSON.stringify(body);
    const req = http.request({
      host: '127.0.0.1', port, path: urlPath, method,
      headers: Object.assign(
        data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {},
        headers || {})
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch (e) { /* plain text */ }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

function waitForPort(child) {
  return new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error('server did not start in 15s; output: ' + buf)), 15000);
    child.stdout.on('data', d => {
      buf += d.toString();
      const m = buf.match(/listening on http:\/\/0\.0\.0\.0:(\d+)/);
      if (m) { clearTimeout(timer); resolve(Number(m[1])); }
    });
    child.stderr.on('data', d => { buf += d.toString(); });
    child.on('exit', code => { clearTimeout(timer); reject(new Error('server exited early (' + code + '): ' + buf)); });
  });
}

async function waitReady(port) {
  for (let i = 0; i < 50; i++) {
    try {
      const r = await request(port, 'GET', '/api/health');
      if (r.status === 200) return;
    } catch (e) { /* not up yet */ }
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error('server never became ready');
}

(async () => {
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: Object.assign({}, process.env, {
      CRICKET_DB: 'memory',
      SETUP_TOKEN: 'test-token',
      JWT_SECRET: 'test-secret-for-server-tests',
      PORT: '0'
    }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let token = null;
  try {
    const port = await waitForPort(child);
    await waitReady(port);

    test('GET / serves the app HTML', async () => {
      const r = await request(port, 'GET', '/');
      eq(r.status, 200);
      ok(/Cricket Tournament/.test(r.text), 'title present');
      ok(/text\/html/.test(r.headers['content-type'] || ''), 'html content type');
    });

    test('GET /api/health before setup: ok, cloud mode, setup false', async () => {
      const r = await request(port, 'GET', '/api/health');
      eq(r.status, 200);
      eq(r.json.ok, true);
      eq(r.json.mode, 'cloud');
      eq(r.json.setup, false);
    });

    test('GET /api/setup with wrong token is rejected 403', async () => {
      const r = await request(port, 'GET', '/api/setup?token=wrong');
      eq(r.status, 403);
      eq(r.json.error, 'invalid-setup-token');
    });

    test('POST /api/setup with the token seeds the database', async () => {
      const r = await request(port, 'POST', '/api/setup?token=test-token', {});
      eq(r.status, 200);
      eq(r.json.ok, true);
      eq(r.json.seeded, true);
    });

    test('POST /api/auth/login admin/admin123 returns a token', async () => {
      const r = await request(port, 'POST', '/api/auth/login', { username: 'admin', password: 'admin123' });
      eq(r.status, 200);
      ok(typeof r.json.token === 'string' && r.json.token.length > 10, 'token present');
      token = r.json.token;
    });

    test('GET /api/state with the token is authenticated', async () => {
      const r = await request(port, 'GET', '/api/state', null, { Authorization: 'Bearer ' + token });
      eq(r.status, 200);
      eq(r.json.authenticated, true);
    });

    test('GET /.env is blocked (404)', async () => {
      const r = await request(port, 'GET', '/.env');
      eq(r.status, 404);
    });

    test('GET /server.js is blocked (404)', async () => {
      const r = await request(port, 'GET', '/server.js');
      eq(r.status, 404);
    });

    test('GET /api/nope returns 404 JSON', async () => {
      const r = await request(port, 'GET', '/api/nope');
      eq(r.status, 404);
      eq(r.json.ok, false);
      eq(r.json.error, 'not-found');
    });

    for (const t of tests) {
      try { await t.fn(); passed++; console.log('  ok - ' + t.name); }
      catch (e) { failed++; console.log('  FAIL - ' + t.name + '\n       ' + e.message); }
    }
  } catch (e) {
    failed++;
    console.log('  FAIL - server harness\n       ' + e.message);
  } finally {
    child.kill('SIGTERM');
    await Promise.race([
      new Promise(r => child.on('exit', r)),
      new Promise(r => setTimeout(() => { child.kill('SIGKILL'); r(); }, 3000))
    ]);
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
