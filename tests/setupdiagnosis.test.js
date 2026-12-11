/*
 * tests/setupdiagnosis.test.js — Self-diagnosing setup screen (v9.40.0).
 *
 * Covers: DATABASE_URL database-name parsing (name only, never
 * credentials), the four diagnosis reasons (ready /
 * no-database-selected / meta-missing / unreachable) over a fake
 * mysql2 pool and the memory DB, /api/health carrying the diagnosis,
 * and the 503 not-setup body carrying it too.
 *
 * Run: node tests/setupdiagnosis.test.js   (exit code 0 = all pass)
 */
'use strict';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.SETUP_TOKEN = process.env.SETUP_TOKEN || 'test-setup-token';

const Db = require('../lib/db.js');
const H = require('../lib/handlers.js');
const Http = require('../lib/http.js');

let passed = 0, failed = 0;
const tests = [];
function test(name, fn) { tests.push({ name, fn }); }
function eq(actual, expected, msg) {
  if (actual !== expected) throw new Error((msg || '') + ' expected ' + JSON.stringify(expected) + ' got ' + JSON.stringify(actual));
}
function ok(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }

function fakePool(handler) {
  const calls = [];
  return { calls, query: async (text, values) => { calls.push({ text, values: values || [] }); return [handler(text, values || []), []]; } };
}

/* ---------- parseDatabaseUrlName ---------- */

test('parseDatabaseUrlName extracts only the database name', () => {
  eq(Db.parseDatabaseUrlName('mysql://cricdoc:secretpw@localhost:3306/cricdoc'), 'cricdoc');
  eq(Db.parseDatabaseUrlName('mysql://cricdoc:secretpw@localhost:3306/cricdoc?connectionLimit=10'), 'cricdoc');
  eq(Db.parseDatabaseUrlName('mysql://u:p@host/my%20db'), 'my db');
});

test('parseDatabaseUrlName returns null when no database is named', () => {
  eq(Db.parseDatabaseUrlName('mysql://cricdoc:secretpw@localhost:3306'), null);
  eq(Db.parseDatabaseUrlName('mysql://cricdoc:secretpw@localhost:3306/'), null);
  eq(Db.parseDatabaseUrlName('not a url'), null);
  eq(Db.parseDatabaseUrlName(''), null);
  eq(Db.parseDatabaseUrlName(null), null);
  eq(Db.parseDatabaseUrlName(42), null);
});

/* ---------- buildSetupDiagnosis ---------- */

test('no database selected: says DATABASE_URL has no database name', () => {
  const d = Db.buildSetupDiagnosis({ kind: 'mysql', database: null, initialized: false });
  eq(d.reason, 'no-database-selected');
  eq(d.databaseSelected, false);
  ok(d.message.includes('DATABASE_URL has no database name'), 'plain wording');
  ok(d.message.includes('/<dbname>'), 'shows the fix shape');
  ok(d.hint.includes('Do not run the one-time setup link'), 'warns off setup link');
});

test('meta missing: names the connected database', () => {
  const d = Db.buildSetupDiagnosis({ kind: 'mysql', database: 'cricdoc', initialized: false });
  eq(d.reason, 'meta-missing');
  eq(d.database, 'cricdoc');
  ok(d.message.includes('"cricdoc"'), 'names the database');
  ok(d.message.includes('meta table was not found'), 'states the check');
  ok(d.hint.includes('fresh install'), 'setup link only for fresh installs');
  ok(d.hint.includes('old server process'), 'stale-process note');
});

test('ready: names the database and reports initialized', () => {
  const d = Db.buildSetupDiagnosis({ kind: 'mysql', database: 'cricdoc', initialized: true });
  eq(d.reason, 'ready');
  eq(d.initialized, true);
  ok(d.message.includes('"cricdoc"'), 'names the database');
});

test('unreachable: carries only a sanitized error code', () => {
  const d = Db.buildSetupDiagnosis({ kind: 'mysql', database: 'cricdoc', initialized: false, errorCode: 'ECONNREFUSED' });
  eq(d.reason, 'unreachable');
  eq(d.errorCode, 'ECONNREFUSED');
  const weird = Db.buildSetupDiagnosis({ kind: 'mysql', database: null, initialized: false, errorCode: 'bad code with spaces!!' });
  eq(weird.errorCode, null, 'unsafe code dropped');
  eq(weird.reason, 'no-database-selected', 'falls through without a safe code');
});

test('diagnosis never leaks credentials, host or user', () => {
  const name = Db.parseDatabaseUrlName('mysql://cricdoc:secretpw@db.internal:3306/cricdoc');
  const d = Db.buildSetupDiagnosis({ kind: 'mysql', database: name, initialized: false });
  const text = JSON.stringify(d);
  ok(!text.includes('secretpw'), 'no password');
  ok(!text.includes('db.internal'), 'no host');
  ok(!text.includes('3306'), 'no port');
});

/* ---------- MySQL setupDiagnosis over a fake pool ---------- */

test('mysql diagnosis: DATABASE() null -> no-database-selected', async () => {
  const pool = fakePool(() => [{ db_name: null, meta_count: 0 }]);
  const d = await Db.createMysqlDb(pool).setupDiagnosis();
  eq(d.reason, 'no-database-selected');
  eq(d.initialized, false);
  ok(pool.calls[0].text.includes('DATABASE()'), 'asks MySQL for the selected database');
  ok(pool.calls[0].text.includes("table_name = 'meta'"), 'checks the meta table');
});

test('mysql diagnosis: named database without meta -> meta-missing', async () => {
  const d = await Db.createMysqlDb(fakePool(() => [{ db_name: 'cricdoc', meta_count: 0 }])).setupDiagnosis();
  eq(d.reason, 'meta-missing');
  eq(d.database, 'cricdoc');
});

test('mysql diagnosis: meta present -> ready, isInitialized agrees', async () => {
  const db = Db.createMysqlDb(fakePool(() => [{ db_name: 'cricdoc', meta_count: 1 }]));
  eq((await db.setupDiagnosis()).reason, 'ready');
  eq(await db.isInitialized(), true);
  const no = Db.createMysqlDb(fakePool(() => [{ db_name: 'cricdoc', meta_count: 0 }]));
  eq(await no.isInitialized(), false);
});

test('mysql diagnosis: query failure -> unreachable with error code', async () => {
  const pool = fakePool(() => { const e = new Error('connect failed'); e.code = 'ECONNREFUSED'; throw e; });
  const d = await Db.createMysqlDb(pool).setupDiagnosis();
  eq(d.reason, 'unreachable');
  eq(d.errorCode, 'ECONNREFUSED');
  eq(d.initialized, false);
  const noCode = await Db.createMysqlDb(fakePool(() => { throw new Error('boom'); })).setupDiagnosis();
  eq(noCode.reason, 'unreachable');
  eq(noCode.errorCode, 'DB_ERROR', 'generic code when the driver gives none');
});

/* ---------- memory DB + health handler ---------- */

test('memory diagnosis before/after init', async () => {
  const db = Db.createMemoryDb();
  let d = await db.setupDiagnosis();
  eq(d.kind, 'memory');
  eq(d.reason, 'meta-missing');
  eq(d.database, null);
  await db.init();
  d = await db.setupDiagnosis();
  eq(d.reason, 'ready');
  eq(d.initialized, true);
});

test('health carries the diagnosis fields', async () => {
  const db = Db.createMemoryDb();
  let r = await H.health({ db, user: null, body: {}, params: {}, query: {}, headers: {} });
  eq(r.status, 200);
  eq(r.json.setup, false);
  eq(r.json.setupReason, 'meta-missing');
  eq(r.json.database, null);
  eq(r.json.databaseSelected, false);
  ok(typeof r.json.setupMessage === 'string' && r.json.setupMessage.length > 0, 'message present');
  await db.init();
  r = await H.health({ db, user: null, body: {}, params: {}, query: {}, headers: {} });
  eq(r.json.setup, true);
  eq(r.json.setupReason, 'ready');
});

/* ---------- 503 not-setup body ---------- */

function fakeRes() {
  return { statusCode: 0, headers: {}, body: '',
    setHeader(k, v) { this.headers[k] = v; },
    end(text) { this.body = text; } };
}

test('503 not-setup body carries the diagnosis', async () => {
  const db = Db.createMemoryDb();
  Db.setDbForTests(db);
  const handler = Http.route({ GET: async () => ({ status: 200, json: { ok: true } }) });
  const res = fakeRes();
  await handler({ method: 'GET', url: '/api/state', headers: {} }, res);
  eq(res.statusCode, 503);
  const json = JSON.parse(res.body);
  eq(json.error, 'not-setup');
  eq(json.setupReason, 'meta-missing');
  ok(json.message.includes('in-memory demo database'), 'diagnosis message, not the generic one');
  await db.init();
  const res2 = fakeRes();
  await handler({ method: 'GET', url: '/api/state', headers: {} }, res2);
  eq(res2.statusCode, 200, 'passes once set up');
});

(async () => {
  for (const t of tests) {
    try { await t.fn(); passed++; console.log('  ok - ' + t.name); }
    catch (e) { failed++; console.log('  FAIL - ' + t.name + '\n       ' + e.message); }
  }
  console.log('\nsetupdiagnosis: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
