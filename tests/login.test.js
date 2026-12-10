/*
 * tests/login.test.js — Login credential-suggestion removal
 * (FR-AUTH-10): the login page shows no default-credential hint
 * and its username/password fields carry autocomplete="off" so
 * browsers do not pop credential suggestions. The show-password
 * toggle (FR-AUTH-09) stays.
 * Run: node tests/login.test.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok - ' + name); }
  catch (e) { failed++; console.log('  FAIL - ' + name + '\n       ' + e.message); }
}
function ok(c, m) { if (!c) throw new Error(m || 'assertion failed'); }
function has(s, sub, m) { ok(String(s).includes(sub), (m || 'missing') + ': ' + sub); }

const app = fs.readFileSync(path.join(__dirname, '../public/js/app.js'), 'utf8');
const loginView = app.slice(app.indexOf('function viewLogin'), app.indexOf('function viewDashboard'));

test('login view exists and renders the login form', () => {
  ok(loginView.length > 0, 'viewLogin found');
  has(loginView, 'id="login-form"');
  has(loginView, 'id="li-user"');
});

test('no default-credential hint on the login page', () => {
  ok(!loginView.includes('admin123'), 'no admin123 hint');
  ok(!/fresh install/i.test(loginView), 'no fresh-install credential suggestion');
  ok(!loginView.includes('admin /'), 'no credential pair suggestion');
});

test('username and password fields disable autocomplete', () => {
  has(loginView, 'id="li-user" autocomplete="off"');
  has(loginView, "passwordFieldHTML('li-pass', 'off')");
  ok(!loginView.includes('autocomplete="username"'), 'username autocomplete suggestion removed');
  ok(!loginView.includes("'current-password'"), 'password autocomplete suggestion removed');
});

test('show-password toggle kept on the login form', () => {
  has(loginView, 'wirePasswordToggles(app)');
  has(app, 'data-pw-toggle');
});

test('setup screen (separate from login) still explains first-time admin setup', () => {
  // The one-time setup screen is not the login page: it must keep
  // telling a fresh installer how to sign in the first time.
  has(app, 'admin / admin123');
});

console.log('\nlogin: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
