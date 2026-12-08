/*
 * tests/nextapi.test.js — Next.js production server smoke tests.
 *
 * Requires a prior `npm run build`. Spawns `next start` (via the
 * PORT environment variable, exactly as PM2 runs it in production)
 * in demo mode (CRICKET_DB=memory) and exercises the real HTTP
 * surface: SPA serving at '/', static assets, API routing through
 * app/api/[...path]/route.js, setup/login flow, tournament + match
 * + score round-trip, and stale-score 409.
 *
 * Run: npm run build && node tests/nextapi.test.js
 */
'use strict';

const { spawn } = require('child_process');
const http = require('http');
const net = require('net');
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

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

async function waitReady(port, child, getLog) {
  for (let i = 0; i < 150; i++) {
    if (child.exitCode !== null) throw new Error('next start exited early: ' + getLog());
    try {
      const r = await request(port, 'GET', '/api/health');
      if (r.status === 200) return;
    } catch (e) { /* not up yet */ }
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error('next start never became ready: ' + getLog());
}

function tournamentData(id, name) {
  return { id: id, name: name, description: '', ownerId: 'spoofed-owner', status: 'draft',
    visibility: 'public', teams: [], players: [], assignments: [],
    settings: {}, createdAt: '2026-12-07T00:00:00.000Z', updatedAt: '2026-12-07T00:00:00.000Z' };
}
function matchData(id, tournamentId) {
  return { id: id, tournamentId: tournamentId, teamAId: 'ta', teamBId: 'tb', label: 'Match 1',
    venue: 'Turf', date: '2026-12-16', overs: null, settings: {}, status: 'upcoming',
    toss: null, battingFirstTeamId: null, playingXI: {}, scorers: [], result: null,
    createdAt: '2026-12-07T00:00:00.000Z', updatedAt: '2026-12-07T00:00:00.000Z' };
}
function scoreData(matchId, balls) {
  var events = [];
  for (var i = 0; i < balls; i++) events.push({ type: 'ball', runs: 1 });
  return { matchId: matchId, status: 'live',
    innings: [{ battingTeamId: 'ta', bowlingTeamId: 'tb', events: events, status: 'in-progress' }],
    updatedAt: '', updatedBy: '' };
}

(async () => {
  const port = await freePort();
  const nextBin = path.join(__dirname, '..', 'node_modules', 'next', 'dist', 'bin', 'next');
  let log = '';
  const child = spawn(process.execPath, [nextBin, 'start'], {
    cwd: path.join(__dirname, '..'),
    env: Object.assign({}, process.env, {
      CRICKET_DB: 'memory',
      SETUP_TOKEN: 'test-token',
      JWT_SECRET: 'test-secret',
      PORT: String(port),
      NODE_ENV: 'production'
    }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.on('data', d => { log += d; });
  child.stderr.on('data', d => { log += d; });

  let token = null;
  const auth = () => ({ Authorization: 'Bearer ' + token });
  try {
    await waitReady(port, child, () => log);

    test('GET / serves the SPA HTML (rewrite to public/index.html)', async () => {
      const r = await request(port, 'GET', '/');
      eq(r.status, 200);
      ok(/Cricket Tournament/.test(r.text), 'title present');
      ok(/text\/html/.test(r.headers['content-type'] || ''), 'html content type');
    });

    test('GET /js/backend.js serves the frontend asset', async () => {
      const r = await request(port, 'GET', '/js/backend.js');
      eq(r.status, 200);
      ok(/pollMs/.test(r.text), 'backend.js content');
    });

    test('GET /api/health before setup: ok, server mode, setup false', async () => {
      const r = await request(port, 'GET', '/api/health');
      eq(r.status, 200);
      eq(r.json.ok, true);
      eq(r.json.mode, 'server');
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
      const r = await request(port, 'GET', '/api/state', null, auth());
      eq(r.status, 200);
      eq(r.json.authenticated, true);
    });

    test('PUT tournament + match, score round-trip', async () => {
      let r = await request(port, 'PUT', '/api/tournaments/t_1', { data: tournamentData('t_1', 'Fronture Cup') }, auth());
      eq(r.status, 200, 'tournament put');
      r = await request(port, 'PUT', '/api/matches/m_1', { data: matchData('m_1', 't_1') }, auth());
      eq(r.status, 200, 'match put');
      r = await request(port, 'PUT', '/api/scores/m_1', { data: scoreData('m_1', 1), redo: [], expectedVersion: 0 }, auth());
      eq(r.status, 200, 'score put v1');
      eq(r.json.version, 1);
      r = await request(port, 'GET', '/api/scores/m_1', null, auth());
      eq(r.status, 200, 'score get');
      eq(r.json.version, 1);
      eq(r.json.data.innings[0].events.length, 1);
    });

    test('stale score write returns 409', async () => {
      const r = await request(port, 'PUT', '/api/scores/m_1', { data: scoreData('m_1', 2), redo: [], expectedVersion: 0 }, auth());
      eq(r.status, 409);
    });

    test('GET /api/changes watermark returns 200', async () => {
      const r = await request(port, 'GET', '/api/changes?since=0&epoch=0', null, auth());
      eq(r.status, 200);
      eq(r.json.ok, true);
    });

    test('GET /.env is not served (404)', async () => {
      const r = await request(port, 'GET', '/.env');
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
    console.log('  FAIL - next harness\n       ' + e.message);
  } finally {
    child.kill('SIGTERM');
    await Promise.race([
      new Promise(r => child.on('exit', r)),
      new Promise(r => setTimeout(() => { child.kill('SIGKILL'); r(); }, 5000))
    ]);
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
