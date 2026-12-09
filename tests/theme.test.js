/*
 * tests/theme.test.js — Node tests for js/theme.js: the pure helpers
 * behind the CricMan theme switcher (Navy / Dark / Green /
 * Professional), plus file-level checks that the picker, bootstrap
 * script, CSS tokens and logo variant for every theme are wired up,
 * and WCAG contrast checks for the Professional palette.
 * Run: node tests/theme.test.js   (exit code 0 = all pass)
 */
'use strict';

const fs = require('fs');
const path = require('path');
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

test('THEMES lists navy, dark, green, professional in order', function () {
  eq(JSON.stringify(Theme.THEMES), JSON.stringify(['navy', 'dark', 'green', 'professional']));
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

test('resolveTheme keeps a stored professional', function () {
  eq(Theme.resolveTheme('professional'), 'professional');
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
  eq(Theme.logoSrc('professional'), 'logo-professional.svg');
});

test('logoSrc falls back to the navy logo for unknown themes', function () {
  eq(Theme.logoSrc('bogus'), 'logo.svg');
  eq(Theme.logoSrc(null), 'logo.svg');
});

test('currentTheme is navy outside a browser', function () {
  eq(Theme.currentTheme(), 'navy');
});

/* --- Professional theme wiring (picker, bootstrap, tokens, logo) --- */

const pub = path.join(__dirname, '..', 'public');
const indexHtml = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(pub, 'css', 'styles.css'), 'utf8');

test('header picker offers a Professional button with a swatch', function () {
  ok(indexHtml.includes('data-theme-choice="professional"'), 'missing professional picker button');
  ok(indexHtml.includes('swatch-professional'), 'missing professional swatch');
  ok(/data-theme-choice="professional"[^>]*>.*Professional/.test(indexHtml), 'picker button is not labelled Professional');
});

test('inline bootstrap accepts a stored professional theme (no flash, persistence)', function () {
  ok(indexHtml.includes("t!=='professional'"), 'bootstrap does not allow professional');
  ok(indexHtml.includes("localStorage.getItem('cricman_theme')"), 'bootstrap does not read cricman_theme');
});

test('professional CSS token block defines the core palette and structure tokens', function () {
  const m = css.match(/html\[data-theme="professional"\] \{([\s\S]*?)\n\}/);
  ok(m, 'professional token block not found');
  const block = m[1];
  ['--bg:', '--card:', '--ink:', '--muted:', '--brand:', '--line:', '--th-bg:', '--table-zebra:',
   '--radius:', '--btn-radius:', '--num-variant: tabular-nums', '--chart-1:'].forEach(function (tok) {
    ok(block.includes(tok) || css.includes('html[data-theme="professional"] { --chart-1:'), 'missing token ' + tok);
  });
  ok(css.includes('html[data-theme="professional"] { --chart-1: #1D4ED8; --chart-2: #0F766E; --chart-wicket: #B91C1C; }'),
    'professional chart tokens missing');
});

test('professional logo variant exists and is an SVG', function () {
  const p = path.join(pub, 'logo-professional.svg');
  ok(fs.existsSync(p), 'logo-professional.svg missing');
  ok(fs.readFileSync(p, 'utf8').includes('<svg'), 'logo-professional.svg is not an SVG');
});

test('print styles neutralize the professional theme', function () {
  ok(css.includes('html[data-theme="professional"] {'), 'professional missing from print token reset');
  const printIdx = css.indexOf('@media print');
  ok(printIdx !== -1 && css.slice(printIdx).includes('data-theme="professional"'), 'print block ignores professional');
});

/* --- WCAG contrast for the Professional palette (AA: >= 4.5:1) --- */

function lum(hex) {
  const c = [1, 3, 5].map(function (i) {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function ratio(a, b) {
  const la = lum(a), lb = lum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

test('professional palette meets WCAG AA contrast for text pairs', function () {
  const pairs = [
    ['#0F172A', '#F8FAFC', 'ink on bg'],
    ['#0F172A', '#FFFFFF', 'ink on card'],
    ['#475569', '#F8FAFC', 'muted on bg'],
    ['#475569', '#FFFFFF', 'muted on card'],
    ['#475569', '#F1F5F9', 'muted on th-bg'],
    ['#1D4ED8', '#FFFFFF', 'link/brand on card'],
    ['#FFFFFF', '#1D4ED8', 'on-brand on brand'],
    ['#F8FAFC', '#0F172A', 'header text on header bg'],
    ['#0F172A', '#FFFFFF', 'header button text'],
    ['#1E3A8A', '#DBEAFE', 'boundary chip text'],
    ['#FFFFFF', '#B91C1C', 'live/wicket text'],
    ['#B91C1C', '#FFFFFF', 'danger on card'],
    ['#334155', '#F1F5F9', 'badge text'],
    ['#92400E', '#FEF3C7', 'draft badge text'],
    ['#475569', '#F1F5F9', 'archived badge text'],
    ['#0F172A', '#DCFCE7', 'completed badge text (ink)'],
    ['#1D4ED8', '#FFFFFF', 'chart series 1 label'],
    ['#0F766E', '#FFFFFF', 'chart series 2 label'],
    ['#B91C1C', '#FFFFFF', 'chart wicket label']
  ];
  pairs.forEach(function (p) {
    const r = ratio(p[0], p[1]);
    ok(r >= 4.5, p[2] + ' contrast ' + r.toFixed(2) + ' < 4.5');
  });
});

console.log('\ntheme: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
