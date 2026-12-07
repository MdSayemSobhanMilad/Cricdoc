/*
 * tests/pgdb.test.js — Self-hosted PostgreSQL (pg driver) tests.
 *
 * Unit-tests the pgSql tagged-template shim and the driver-selection
 * rule in api/_lib/db.js against a fake pool (records text/params,
 * returns canned rows), plus a createPgDb smoke run over the fake
 * pool. A real-PostgreSQL integration check is run separately
 * (server.js + live cluster) and is not part of `npm test`, so the
 * suite stays hermetic on machines without PostgreSQL.
 *
 * Run: node tests/pgdb.test.js   (exit code 0 = all pass)
 */
'use strict';

const Db = require('../api/_lib/db.js');

let passed = 0, failed = 0;
const tests = [];
function test(name, fn) { tests.push({ name, fn }); }
function eq(actual, expected, msg) {
  if (actual !== expected) throw new Error((msg || '') + ' expected ' + JSON.stringify(expected) + ' got ' + JSON.stringify(actual));
}
function ok(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function deepEq(actual, expected, msg) {
  eq(JSON.stringify(actual), JSON.stringify(expected), msg);
}

/* Fake pg pool: records every query; responder(text, values)
 * returns the rows array for that query. */
function fakePool(responder) {
  const calls = [];
  return {
    calls,
    async query(text, values) {
      calls.push({ text, values: values || [] });
      const rows = responder ? responder(text, values || []) : [];
      return { rows: rows || [] };
    }
  };
}

/* ---------- pgSql shim ---------- */

test('pgSql numbers placeholders $1..$n and preserves value order', async () => {
  const pool = fakePool(() => [{ id: 'x' }]);
  const sql = Db.pgSql(pool);
  const rows = await sql`SELECT * FROM users WHERE id = ${'u1'} AND role = ${'admin'} AND active = ${true}`;
  eq(pool.calls.length, 1);
  eq(pool.calls[0].text, 'SELECT * FROM users WHERE id = $1 AND role = $2 AND active = $3');
  deepEq(pool.calls[0].values, ['u1', 'admin', true]);
  deepEq(rows, [{ id: 'x' }], 'rows passthrough');
});

test('pgSql handles casts glued to placeholders ($1::jsonb, $2::timestamptz)', async () => {
  const pool = fakePool(() => []);
  const sql = Db.pgSql(pool);
  await sql`INSERT INTO t (data, at) VALUES (${'{"a":1}'}::jsonb, ${'2026-12-16T10:30:00.000Z'}::timestamptz)`;
  eq(pool.calls[0].text, 'INSERT INTO t (data, at) VALUES ($1::jsonb, $2::timestamptz)');
  deepEq(pool.calls[0].values, ['{"a":1}', '2026-12-16T10:30:00.000Z']);
});

test('pgSql with no values sends the raw text and an empty param list', async () => {
  const pool = fakePool(() => [{ t: 'meta' }]);
  const sql = Db.pgSql(pool);
  const rows = await sql`SELECT to_regclass('public.meta') AS t`;
  eq(pool.calls[0].text, "SELECT to_regclass('public.meta') AS t");
  deepEq(pool.calls[0].values, []);
  deepEq(rows, [{ t: 'meta' }]);
});

test('pgSql passes nulls and numbers through untouched', async () => {
  const pool = fakePool(() => []);
  const sql = Db.pgSql(pool);
  await sql`UPDATE scores SET updated_by = ${null} WHERE match_id = ${'m1'} AND version = ${3}`;
  deepEq(pool.calls[0].values, [null, 'm1', 3]);
  eq(pool.calls[0].text, 'UPDATE scores SET updated_by = $1 WHERE match_id = $2 AND version = $3');
});

/* ---------- driver selection ---------- */

test('selectDriver: neon.tech host selects the Neon driver', () => {
  eq(Db.selectDriver('postgresql://u:p@ep-foo-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require'), 'neon');
  eq(Db.selectDriver('postgres://u:p@ep-bar.eu-central-1.aws.neon.tech/db'), 'neon');
});

test('selectDriver: localhost / VPS hosts select the pg driver', () => {
  eq(Db.selectDriver('postgresql://cricdoc:pw@localhost:5432/cricdoc'), 'pg');
  eq(Db.selectDriver('postgresql://cricdoc:pw@127.0.0.1:5432/cricdoc'), 'pg');
  eq(Db.selectDriver('postgresql://cricdoc:pw@db.example.com:5432/cricdoc'), 'pg');
});

test('selectDriver: DB_DRIVER overrides win over hostname', () => {
  eq(Db.selectDriver('postgresql://u:p@ep-foo.neon.tech/db', 'pg'), 'pg');
  eq(Db.selectDriver('postgresql://u:p@localhost:5432/db', 'neon'), 'neon');
  eq(Db.selectDriver('postgresql://u:p@localhost:5432/db', 'PG'), 'pg', 'case-insensitive');
});

test('selectDriver: unparseable or missing URL falls back to pg', () => {
  eq(Db.selectDriver(''), 'pg');
  eq(Db.selectDriver(undefined), 'pg');
  eq(Db.selectDriver('not a url'), 'pg');
});

/* ---------- createPgDb over a fake pool ---------- */

test('createPgDb init creates all tables/indexes with no stray placeholders', async () => {
  const pool = fakePool(() => []);
  const db = Db.createPgDb(pool);
  await db.init();
  eq(pool.calls.length, 11, '9 tables + 2 indexes');
  ok(pool.calls[0].text.includes('CREATE TABLE IF NOT EXISTS users'), 'users first');
  ok(pool.calls.some(c => c.text.includes('CREATE TABLE IF NOT EXISTS scores')), 'scores table');
  ok(pool.calls.every(c => c.values.length === 0), 'DDL takes no params');
  ok(pool.calls.every(c => !/\$\d/.test(c.text)), 'no $n leaks into DDL');
});

test('createPgDb isInitialized reads to_regclass through the shim', async () => {
  const yes = Db.createPgDb(fakePool(() => [{ t: 'meta' }]));
  eq(await yes.isInitialized(), true);
  const no = Db.createPgDb(fakePool(() => [{ t: null }]));
  eq(await no.isInitialized(), false);
});

test('createPgDb putScore insert path parameterizes data/version/stamp', async () => {
  const pool = fakePool(text => {
    if (text.startsWith('SELECT * FROM scores')) return []; // no existing row
    if (text.startsWith('INSERT INTO scores')) {
      return [{ version: 1, updated_at: new Date('2026-12-16T10:31:00.000Z') }];
    }
    return [];
  });
  const db = Db.createPgDb(pool);
  const data = { matchId: 'm1', innings: [] };
  const res = await db.putScore('m1', data, 0, 'u_admin', '2026-12-16T10:31:00.000Z');
  eq(res.ok, true);
  eq(res.version, 1);
  eq(res.updatedAt, '2026-12-16T10:31:00.000Z', 'pg Date converted via toISO');
  const ins = pool.calls.find(c => c.text.startsWith('INSERT INTO scores'));
  ok(ins.text.includes('VALUES ($1, $2::jsonb, 1, $3, $4::timestamptz)'), 'insert shape: ' + ins.text);
  deepEq(ins.values, ['m1', JSON.stringify(data), 'u_admin', '2026-12-16T10:31:00.000Z']);
});

test('createPgDb getUserByUsername lowercases via SQL param', async () => {
  const pool = fakePool(() => [{
    id: 'u_admin', username: 'admin', display_name: 'Administrator',
    password_hash: 'h', role: 'admin', active: true,
    created_at: new Date('2026-12-07T05:13:20.166Z')
  }]);
  const db = Db.createPgDb(pool);
  const u = await db.getUserByUsername('Admin');
  eq(u.username, 'admin');
  eq(u.displayName, 'Administrator');
  eq(u.createdAt, '2026-12-07T05:13:20.166Z');
  ok(pool.calls[0].text.includes('lower(username) = lower($1)'), 'lower() lookup');
  deepEq(pool.calls[0].values, ['Admin']);
});

test('createPgDb exposes the pool for shutdown hooks', () => {
  const pool = fakePool(() => []);
  const db = Db.createPgDb(pool);
  eq(db.pool, pool);
});

/* ---------- runner ---------- */

(async () => {
  for (const t of tests) {
    try { await t.fn(); passed++; console.log('  ok - ' + t.name); }
    catch (e) { failed++; console.log('  FAIL - ' + t.name + ': ' + (e && e.message || e)); }
  }
  console.log('pgdb: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
