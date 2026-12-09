/*
 * tests/theme.test.js — Node tests for the single Professional theme
 * (v9.7.0): the Navy/Dark/Green themes, the header theme picker and
 * js/theme.js are gone; the Professional look is the app's only
 * theme, with a blue navbar (#1E40AF). These tests pin that reality:
 * no picker/bootstrap/switching remnants, professional tokens as the
 * base :root tokens, blue navbar, one logo, light print, and WCAG AA
 * contrast for the palette (navbar included).
 * Run: node tests/theme.test.js   (exit code 0 = all pass)
 */
'use strict';

const fs = require('fs');
const path = require('path');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok - ' + name); }
  catch (e) { failed++; console.log('  FAIL - ' + name + '\n       ' + e.message); }
}
function ok(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }

const pub = path.join(__dirname, '..', 'public');
const indexHtml = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(pub, 'css', 'styles.css'), 'utf8');
const appJs = fs.readFileSync(path.join(pub, 'js', 'app.js'), 'utf8');

/* --- The picker and switching machinery are gone --- */

test('header has no theme picker buttons', function () {
  ok(!indexHtml.includes('theme-picker'), 'theme-picker markup still present');
  ok(!indexHtml.includes('data-theme-choice'), 'theme choice buttons still present');
  ok(!indexHtml.includes('theme-swatch'), 'theme swatches still present');
});

test('no theme bootstrap or stored-theme reading in index.html', function () {
  ok(!indexHtml.includes('cricman_theme'), 'index.html still reads cricman_theme');
  ok(!indexHtml.includes('data-theme'), 'index.html still sets data-theme');
  ok(!indexHtml.includes('js/theme.js'), 'index.html still loads theme.js');
});

test('theme.js is deleted and nothing references CricTheme', function () {
  ok(!fs.existsSync(path.join(pub, 'js', 'theme.js')), 'public/js/theme.js still exists');
  ok(!appJs.includes('CricTheme'), 'app.js still references CricTheme');
});

test('CSS has no per-theme token blocks or picker styles', function () {
  ok(!css.includes('data-theme'), 'CSS still keys styles off data-theme');
  ok(!css.includes('.theme-picker') && !css.includes('.theme-btn'), 'picker CSS still present');
  ok(!css.includes('--picker-') && !css.includes('--swatch-'), 'picker/swatch tokens still present');
});

/* --- Professional is the base (only) theme --- */

test(':root carries the Professional palette and structure tokens', function () {
  const m = css.match(/:root \{([\s\S]*?)\n\}/);
  ok(m, ':root token block not found');
  const block = m[1];
  ['--bg: #F8FAFC', '--card: #FFFFFF', '--ink: #0F172A', '--muted: #475569',
   '--brand: #1D4ED8', '--line: #E2E8F0', '--th-bg: #F1F5F9', '--table-zebra: #F8FAFC',
   '--radius: 8px', '--btn-radius: 6px', '--num-variant: tabular-nums',
   '--chart-1: #1D4ED8', '--chart-2: #0F766E', '--chart-wicket: #B91C1C'].forEach(function (tok) {
    ok(block.includes(tok), 'missing token ' + tok);
  });
});

test('navbar is the lighter professional blue with white text', function () {
  ok(css.includes('--header-bg: #1E40AF'), 'navbar blue #1E40AF missing');
  ok(css.includes('--header-text: #FFFFFF'), 'navbar white text missing');
  ok(css.includes('--header-btn-text: #1E40AF'), 'navbar button text should match the blue');
  ok(indexHtml.includes('<meta name="theme-color" content="#1E40AF">'), 'theme-color meta not updated to the navbar blue');
});

test('professional refinements apply unconditionally', function () {
  ok(css.includes('.header-inner { padding: .45rem 1rem; }'), 'slim header rule missing');
  ok(css.includes('text-transform: uppercase; letter-spacing: .07em'), 'uppercase section labels missing');
  ok(css.includes('.result-banner { border-left: 3px solid var(--brand); }'), 'result banner accent missing');
});

/* --- One logo --- */

test('only the professional logo remains and is the standard logo.svg', function () {
  ['logo-dark.svg', 'logo-green.svg', 'logo-professional.svg'].forEach(function (f) {
    ok(!fs.existsSync(path.join(pub, f)), f + ' should be deleted');
  });
  const logo = fs.readFileSync(path.join(pub, 'logo.svg'), 'utf8');
  ok(logo.includes('<svg'), 'logo.svg is not an SVG');
  ok(logo.includes('cm-ink') && logo.includes('#1D4ED8'), 'logo.svg is not the professional mark');
});

test('app uses logo.svg directly (no logo swapping)', function () {
  ok(appJs.includes("function logoSrc() { return 'logo.svg'; }"), 'logoSrc does not return logo.svg');
  ok(!appJs.includes('logo-dark') && !appJs.includes('logo-green') && !appJs.includes('logo-professional'),
    'app.js still references a removed logo variant');
  ok(indexHtml.includes('src="logo.svg"'), 'index.html logo references missing');
});

/* --- Print stays light --- */

test('print styles hide the navbar and keep a light scorecard', function () {
  const printIdx = css.indexOf('@media print');
  ok(printIdx !== -1, 'print block missing');
  const printCss = css.slice(printIdx);
  ok(printCss.includes('.site-header'), 'print does not hide the header');
  ok(printCss.includes('background: #fff'), 'print body is not white');
  ok(!printCss.includes('data-theme'), 'print block still references themes');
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
    ['#FFFFFF', '#1E40AF', 'navbar text on navbar blue'],
    ['#1E40AF', '#FFFFFF', 'navbar button text'],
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

test('navbar blue is lighter than the previous ink header', function () {
  ok(lum('#1E40AF') > lum('#0F172A'), '#1E40AF is not lighter than #0F172A');
});

console.log('\ntheme: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
