/*
 * tests/theme.test.js — Node tests for js/theme.js: the pure helpers
 * behind the CricMan theme switcher (Navy / Dark / Green).
 * Run: node tests/theme.test.js   (exit code 0 = all pass)
 */
'use strict';

const Theme = require('../public/js/theme.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok - ' + name); }
  catch (e) { failed++; console.log('  FAIL - ' + name + '\n       ' + e.message); }
}
function eq(actual, expected, msg) {
  if (actual !== expected) throw new Error((msg || '') + ' expected ' + JSON.stringify(expected) + ' got ' + JSON.stringify(actual));
}
function ok(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }

test('THEMES lists navy, dark, green in order', function () {
  eq(JSON.stringify(Theme.THEMES), JSON.stringify(['navy', 'dark', 'green']));
});

test('STORAGE_KEY is cricman_theme', function () {
  eq(Theme.STORAGE_KEY, 'cricman_theme');
});

test('resolveTheme keeps a stored navy', function () {
  eq(Theme.resolveTheme('navy'), 'navy');
});

test('resolveTheme keeps a stored dark', function () {
  eq(Theme.resolveTheme('dark'), 'dark');
});

test('resolveTheme keeps a stored green', function () {
  eq(Theme.resolveTheme('green'), 'green');
});

test('resolveTheme defaults to navy when nothing is stored', function () {
  eq(Theme.resolveTheme(null), 'navy');
  eq(Theme.resolveTheme(undefined), 'navy');
  eq(Theme.resolveTheme(''), 'navy');
});

test('resolveTheme defaults to navy for unknown values', function () {
  eq(Theme.resolveTheme('blue'), 'navy');
  eq(Theme.resolveTheme('DARK'), 'navy');
  eq(Theme.resolveTheme('system'), 'navy');
});

test('logoSrc maps each theme to its logo variant', function () {
  eq(Theme.logoSrc('navy'), 'logo.svg');
  eq(Theme.logoSrc('dark'), 'logo-dark.svg');
  eq(Theme.logoSrc('green'), 'logo-green.svg');
});

test('logoSrc falls back to the navy logo for unknown themes', function () {
  eq(Theme.logoSrc('bogus'), 'logo.svg');
  eq(Theme.logoSrc(null), 'logo.svg');
});

test('currentTheme is navy outside a browser', function () {
  eq(Theme.currentTheme(), 'navy');
});

console.log('\ntheme: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
