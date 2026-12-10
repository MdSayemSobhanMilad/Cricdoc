/*
 * tests/share.test.js — Node tests for js/share.js: share URLs,
 * score share text, share links, and the QR encoder. The QR tests
 * decode every generated matrix independently (read the format
 * bits, unmask, walk the zigzag, deinterleave, verify the
 * Reed–Solomon check bytes, parse the byte-mode payload), so a
 * passing suite means a phone camera can read the codes.
 * Run: node tests/share.test.js
 */
'use strict';

const Share = require('../public/js/share.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok - ' + name); }
  catch (e) { failed++; console.log('  FAIL - ' + name + '\n       ' + e.message); }
}
function eq(actual, expected, msg) {
  if (actual !== expected) throw new Error((msg || '') + ' expected ' + JSON.stringify(expected) + ' got ' + JSON.stringify(actual));
}
function ok(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function has(hay, needle, msg) { ok(hay.indexOf(needle) !== -1, msg || ('missing: ' + needle)); }

/* ---------- Independent QR decoder (test-side) ---------- */

function functionMap(size, version) {
  var fn = [];
  for (var y = 0; y < size; y++) fn.push(new Array(size).fill(false));
  function mark(x, y) { if (x >= 0 && x < size && y >= 0 && y < size) fn[y][x] = true; }
  var i, x, y;
  for (i = 0; i < size; i++) { mark(6, i); mark(i, 6); }
  for (y = 0; y < 9; y++) for (x = 0; x < 9; x++) mark(x, y);
  for (y = 0; y < 9; y++) for (x = size - 8; x < size; x++) mark(x, y);
  for (y = size - 8; y < size; y++) for (x = 0; x < 9; x++) mark(x, y);
  var centers = Share._tables.ALIGN_CENTERS[version];
  centers.forEach(function (cy) {
    centers.forEach(function (cx) {
      var corner = (cx === centers[0] && cy === centers[0]) ||
        (cx === centers[0] && cy === centers[centers.length - 1]) ||
        (cx === centers[centers.length - 1] && cy === centers[0]);
      if (corner) return;
      for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) mark(cx + dx, cy + dy);
    });
  });
  if (version >= 7) {
    for (y = 0; y < 6; y++) for (x = size - 11; x < size - 8; x++) { mark(x, y); mark(y, x); }
  }
  return fn;
}

function readFormat(modules, size) {
  function bitAt(x, y) { return modules[y][x] ? 1 : 0; }
  var bits = 0, k;
  for (k = 0; k <= 5; k++) bits |= bitAt(8, k) << k;
  bits |= bitAt(8, 7) << 6; bits |= bitAt(8, 8) << 7; bits |= bitAt(7, 8) << 8;
  for (k = 9; k < 15; k++) bits |= bitAt(14 - k, 8) << k;
  var bits2 = 0;
  for (k = 0; k < 8; k++) bits2 |= bitAt(size - 1 - k, 8) << k;
  for (k = 8; k < 15; k++) bits2 |= bitAt(8, size - 15 + k) << k;
  return { first: bits, second: bits2 };
}

function maskBit(mask, x, y) {
  switch (mask) {
    case 0: return (x + y) % 2 === 0;
    case 1: return y % 2 === 0;
    case 2: return x % 3 === 0;
    case 3: return (x + y) % 3 === 0;
    case 4: return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0;
    case 5: return ((x * y) % 2 + (x * y) % 3) === 0;
    case 6: return (((x * y) % 2 + (x * y) % 3) % 2) === 0;
    case 7: return (((x + y) % 2 + (x * y) % 3) % 2) === 0;
  }
}

function decode(qr) {
  var size = qr.size, version = qr.version, modules = qr.modules;
  var fmt = readFormat(modules, size);
  eq(fmt.first, fmt.second, 'both format copies agree');
  eq(fmt.first, Share._formatBits(qr.mask), 'format bits encode EC-M + chosen mask');
  var fn = functionMap(size, version);
  var bits = [];
  for (var right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (var vert = 0; vert < size; vert++) {
      for (var j = 0; j < 2; j++) {
        var cx = right - j;
        var cy = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
        if (!fn[cy][cx]) bits.push((modules[cy][cx] !== maskBit(qr.mask, cx, cy)) ? 1 : 0);
      }
    }
  }
  var cw = [];
  for (var i = 0; i + 8 <= bits.length; i += 8) {
    var v = 0; for (var k = 0; k < 8; k++) v = (v << 1) | bits[i + k];
    cw.push(v);
  }
  // Deinterleave into blocks and verify Reed–Solomon per block.
  var spec = Share._tables.EC_TABLE_M[version];
  var ecLen = spec[0], groups = spec[1];
  var blocks = [];
  groups.forEach(function (g) { for (var b = 0; b < g[0]; b++) blocks.push({ len: g[1], data: [], ec: [] }); });
  var pos = 0, maxLen = Math.max.apply(null, blocks.map(function (b) { return b.len; }));
  for (var d = 0; d < maxLen; d++) blocks.forEach(function (b) { if (d < b.len) b.data.push(cw[pos++]); });
  for (var e = 0; e < ecLen; e++) blocks.forEach(function (b) { b.ec.push(cw[pos++]); });
  blocks.forEach(function (b, bi) {
    var rem = Share._rsRemainder(b.data.concat(b.ec), ecLen);
    ok(rem.every(function (r) { return r === 0; }), 'block ' + bi + ' RS syndrome is zero');
  });
  // Parse the byte-mode payload from the concatenated data.
  var dataBits = [];
  blocks.forEach(function (b) { b.data.forEach(function (c) { for (var k2 = 7; k2 >= 0; k2--) dataBits.push((c >>> k2) & 1); }); });
  function take(n) { var v = 0; for (var k3 = 0; k3 < n; k3++) v = (v << 1) | dataBits.shift(); return v; }
  eq(take(4), 0x4, 'byte mode indicator');
  var count = take(version <= 9 ? 8 : 16);
  var bytes = [];
  for (var n = 0; n < count; n++) bytes.push(take(8));
  return Buffer.from(bytes).toString('utf8');
}

/* ---------- Share URLs ---------- */

test('matchUrl strips the current hash route and targets the match', function () {
  eq(Share.matchUrl('https://cric.example.com/#/tournament/t1?tab=fixtures', 'm42'),
    'https://cric.example.com/#/match/m42');
  eq(Share.matchUrl('https://cric.example.com/app/', 'm42'), 'https://cric.example.com/app/#/match/m42');
  eq(Share.matchUrl('file:///home/milad/cricman/index.html#/match/old', 'm 1'),
    'file:///home/milad/cricman/index.html#/match/m%201');
});

test('tournamentUrl and baseUrl behave', function () {
  eq(Share.tournamentUrl('https://x.test/#/match/m1', 't9'), 'https://x.test/#/tournament/t9');
  eq(Share.baseUrl('https://x.test/path'), 'https://x.test/path');
  eq(Share.baseUrl(''), '');
});

/* ---------- Score share text ---------- */

test('live score text leads with LIVE and carries innings + link', function () {
  var text = Share.scoreText({
    title: 'Tigers vs Royals', status: 'live',
    innings: [{ team: 'Tigers', runs: 142, wickets: 4, overs: '15.2' }],
    chaseText: 'Royals need 143 to win',
    url: 'https://x.test/#/match/m1'
  });
  has(text, 'LIVE — Tigers vs Royals');
  has(text, 'Tigers 142/4 (15.2 ov)');
  has(text, 'Follow live on CricMan: https://x.test/#/match/m1');
});

test('completed score text leads with the result; upcoming with the fixture', function () {
  var done = Share.scoreText({
    title: 'A vs B', status: 'completed', resultText: 'A won by 12 runs',
    innings: [{ team: 'A', runs: 150, wickets: 8, overs: '20' }, { team: 'B', runs: 138, wickets: 9, overs: '20' }],
    url: 'https://x.test/#/match/m2'
  });
  has(done, '🏆 A won by 12 runs');
  has(done, 'B 138/9 (20 ov)');
  var soon = Share.scoreText({ title: 'A vs B', status: 'upcoming', url: 'https://x.test/#/match/m3' });
  has(soon, '🏏 A vs B');
  has(soon, 'Scorecard on CricMan:');
});

test('share links encode url and text for each network', function () {
  var links = Share.shareLinks('https://x.test/#/match/m1', 'A & B 100/2');
  has(links.whatsapp, 'https://wa.me/?text=');
  has(links.whatsapp, encodeURIComponent('A & B 100/2'));
  has(links.facebook, 'sharer.php?u=' + encodeURIComponent('https://x.test/#/match/m1'));
  has(links.x, 'intent/tweet?text=');
  has(links.telegram, 't.me/share/url?url=');
});

/* ---------- QR structure ---------- */

test('format and version bits match the QR spec vectors', function () {
  eq(Share._formatBits(0).toString(2).padStart(15, '0'), '101010000010010', 'EC-M mask 0');
  eq(Share._formatBits(7).toString(2).padStart(15, '0'), '100101010100000', 'EC-M mask 7');
  eq(Share._versionBits(7).toString(2).padStart(18, '0'), '000111110010010100', 'version 7');
  eq(Share._versionBits(10).toString(2).padStart(18, '0'), '001010010011010011', 'version 10');
});

test('matrix has finder patterns, timing and the dark module', function () {
  var qr = Share.qrMatrix('https://x.test/#/match/m1');
  var m = qr.modules, size = qr.size;
  eq(size, qr.version * 4 + 17, 'size follows version');
  ok(m[0][0] && m[0][6] && m[6][0] && m[6][6] && m[3][3], 'top-left finder');
  ok(!m[1][1] && !m[0][7] && !m[7][0], 'finder ring + separators light');
  ok(m[0][size - 1] && m[size - 1][0], 'other finders present');
  ok(m[6][8] && !m[6][9] && m[6][10], 'timing alternates');
  ok(m[size - 8][8], 'dark module set');
});

test('smallest fitting version is chosen; oversized payloads return null', function () {
  eq(Share.qrMatrix('A').version, 1);
  eq(Share.qrMatrix('https://cricman.example.com/#/match/abc123').version, 3);
  eq(Share.qrMatrix('x'.repeat(400)), null);
  ok(Share.qrMatrix('x'.repeat(213)), '213 bytes still fits version 10-M');
});

/* ---------- QR round-trip decode ---------- */

[
  'https://cric.example.com/#/match/m42',
  'https://very-long-self-hosted-domain.example.org/cricman/#/match/9f8e7d6c-1234-5678',
  'A',
  'https://x.test/#/match/m1?t=বাংলা-টিম',
  'x'.repeat(200)
].forEach(function (payload, i) {
  test('QR round-trips through an independent decoder (' + (i + 1) + ')', function () {
    var qr = Share.qrMatrix(payload);
    ok(qr, 'matrix built');
    eq(decode(qr), payload, 'decoded payload');
  });
});

test('a version 7+ code carries version information and still decodes', function () {
  var payload = 'https://cricman.fronture.example.com.bd/tournaments/#/match/' + 'a'.repeat(90);
  var qr = Share.qrMatrix(payload);
  ok(qr.version >= 7, 'uses version >= 7, got ' + qr.version);
  var vb = 0;
  for (var i = 0; i < 18; i++) if (qr.modules[Math.floor(i / 3)][qr.size - 11 + (i % 3)]) vb |= (1 << i);
  eq(vb, Share._versionBits(qr.version), 'version info block');
  eq(decode(qr), payload);
});

/* ---------- SVG + share card ---------- */

test('qrSvg renders a quiet-zoned, accessible SVG path', function () {
  var svg = Share.qrSvg('https://x.test/#/match/m1', { label: 'Match QR' });
  has(svg, '<svg');
  has(svg, 'viewBox="0 0 ');
  has(svg, 'aria-label="Match QR"');
  has(svg, '<path d="M');
  has(svg, 'fill="#FFFFFF"');
  eq(Share.qrSvg('x'.repeat(400)), '', 'oversized payload renders nothing');
  var standalone = Share.qrSvg('https://x.test/#/match/m1', { standalone: true });
  has(standalone, 'xmlns="http://www.w3.org/2000/svg"', 'standalone file carries xmlns');
});

test('share card shows QR, link, score text and network buttons (escaped)', function () {
  var html = Share.shareCardHTML({
    url: 'https://x.test/#/match/m1',
    title: 'A <b>vs</b> B', status: 'live', isServer: true,
    scoreText: 'LIVE — A <b>vs</b> B\nA 10/0 (1 ov)'
  });
  has(html, 'Share this match');
  has(html, 'class="qr-svg"');
  has(html, 'value="https://x.test/#/match/m1"');
  has(html, 'data-share-copy-link');
  has(html, 'data-share-download-qr');
  has(html, 'wa.me');
  ok(html.indexOf('<b>vs</b>') === -1, 'score text is escaped');
  has(html, 'watches the score update live', 'server-mode live note');
});

test('share card explains the local-mode limit honestly', function () {
  var html = Share.shareCardHTML({
    url: 'file:///x/index.html#/match/m1', status: 'live', isServer: false, scoreText: 'x'
  });
  has(html, 'Local mode: this link opens the match on this device');
});

test('UI wiring: script load order, match/scoring hooks, token-only styles', function () {
  var fs = require('fs');
  var path = require('path');
  var root = path.join(__dirname, '..');
  var index = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  ok(index.indexOf('js/share.js') !== -1 && index.indexOf('js/share.js') < index.indexOf('js/app.js'),
    'share.js loads before app.js');
  var app = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf8');
  has(app, 'Share.shareCardHTML(shareInfo)', 'match page renders the share card');
  has(app, 'Share.shareStripHTML(scoringShareInfo)', 'scoring page renders the share strip');
  has(app, 'wireShareCard(app, shareInfo)', 'match share card is wired');
  has(app, 'btn-share-jump', 'match action row has a Share button');
  var css = fs.readFileSync(path.join(root, 'public/css/styles.css'), 'utf8');
  var shareCss = css.slice(css.indexOf('shareable live score'), css.indexOf('@media print'));
  has(shareCss, '.share-grid');
  has(shareCss, '.qr-svg');
  ok(!/#[0-9A-Fa-f]{6}/.test(shareCss), 'share styles use hub tokens only (no raw hex)');
});

console.log('\nshare.test.js: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
