/*
 * tests/icons.test.js — SVG icon registry (FR-UI-14): every UI
 * glyph is an inline SVG, no emoji in rendered pages.
 * Run: node tests/icons.test.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const Icons = require('../public/js/icons.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok - ' + name); }
  catch (e) { failed++; console.log('  FAIL - ' + name + '\n       ' + e.message); }
}
function eq(a, b, m) { if (a !== b) throw new Error((m || '') + ' expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a)); }
function ok(c, m) { if (!c) throw new Error(m || 'assertion failed'); }
function has(s, sub, m) { ok(String(s).includes(sub), (m || 'missing') + ': ' + sub); }

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

test('icon() returns an inline svg with currentColor stroke', () => {
  const svg = Icons.icon('trophy');
  has(svg, '<svg');
  has(svg, 'viewBox="0 0 24 24"');
  has(svg, 'stroke="currentColor"');
  has(svg, 'aria-hidden="true"');
  has(svg, 'class="ic ic-trophy"');
});

test('unknown icon names render nothing (never break the page)', () => {
  eq(Icons.icon('nope'), '');
  eq(Icons.has('nope'), false);
  ok(Icons.has('trophy'));
});

test('label option makes the icon accessible as an image', () => {
  const svg = Icons.icon('ball', { label: 'red ball', color: '#C62828' });
  has(svg, 'role="img"');
  has(svg, 'aria-label="red ball"');
  has(svg, '#C62828');
});

test('size and class options are honoured', () => {
  const svg = Icons.icon('eye', { size: 18, cls: 'x' });
  has(svg, 'width="18"');
  has(svg, 'ic-eye x');
});

test('every icon referenced by the UI exists in the registry', () => {
  const files = ['public/js/app.js', 'public/js/milestones.js', 'public/js/records.js',
    'public/js/share.js', 'public/js/commentary.js', 'public/js/scorerpad.js'];
  const used = new Set();
  files.forEach(f => {
    const src = read(f);
    let m;
    const re = /(?:\bic|Icons\.icon)\('([a-zA-Z]+)'/g;
    while ((m = re.exec(src))) used.add(m[1]);
    const re2 = /icon: '([a-zA-Z]+)'/g;
    while ((m = re2.exec(src))) used.add(m[1]);
  });
  ok(used.size > 15, 'expected many icon references, got ' + used.size);
  used.forEach(n => ok(Icons.has(n), 'missing icon: ' + n));
});

test('no emoji remain in UI source (comments and PDF sanitizer excluded)', () => {
  const emoji = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/u;
  const files = fs.readdirSync(path.join(root, 'public/js')).filter(f => f.endsWith('.js'));
  files.forEach(f => {
    if (f === 'permissions.js' || f === 'pdf.js') return;
    const lines = read('public/js/' + f).split('\n');
    lines.forEach((line, i) => {
      if (line.trim().startsWith('*') || line.trim().startsWith('//')) return;
      ok(!emoji.test(line), f + ':' + (i + 1) + ' still has emoji: ' + line.trim().slice(0, 80));
    });
  });
});

test('icons.js loads before app.js in index.html', () => {
  const html = read('public/index.html');
  ok(html.indexOf('js/icons.js') !== -1 && html.indexOf('js/icons.js') < html.indexOf('js/app.js'));
});

test('password toggle + Settings wiring exist in app.js', () => {
  const app = read('public/js/app.js');
  has(app, "ic('eye'");
  has(app, 'data-pw-toggle');
  has(app, "seg[0] === 'settings'");
  has(app, "navLink('#/settings'");
  ok(!app.includes('<h3>Change password</h3><form id="pw-form">'), 'dashboard still carries change-password card');
});

console.log('\nicons: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
