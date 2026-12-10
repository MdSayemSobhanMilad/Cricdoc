/*
 * share.js — Shareable live score: public share link + QR code
 * (FR-SHA-01…03).
 *
 * Pure module (no DOM access at load): loadable in the browser
 * (window.Share) and in Node (module.exports), following the
 * milestones.js / partnerships.js pattern. Nothing here stores
 * data — a share link is just the match's own public scorecard
 * URL (the hash route every spectator already uses), so sharing
 * works for existing matches immediately and never changes
 * permissions: private tournaments stay private for anyone the
 * link reaches.
 *
 * The QR code is generated client-side as SVG by a small
 * dependency-free encoder below (byte mode, error-correction
 * level M, versions 1–10 — enough for any CricMan URL, including
 * long self-hosted domains). No external service ever sees the
 * link, and the code prints/scans offline at the ground.
 */
(function (global) {
  'use strict';

  var Icons = (typeof module !== 'undefined' && module.exports)
    ? require('./icons.js') : global.Icons;
  function ic(name, opts) { return Icons ? Icons.icon(name, opts) : ''; }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ---------- Share URLs ---------- */

  // The shareable base is the current page URL without its hash
  // route, so the link lands on the app and the hash selects the
  // match. Works for http(s) hosting and file:// local use alike.
  function baseUrl(href) {
    var s = String(href == null ? '' : href);
    var hash = s.indexOf('#');
    return hash === -1 ? s : s.slice(0, hash);
  }
  function matchUrl(href, matchId) {
    return baseUrl(href) + '#/match/' + encodeURIComponent(matchId == null ? '' : matchId);
  }
  function tournamentUrl(href, tournamentId) {
    return baseUrl(href) + '#/tournament/' + encodeURIComponent(tournamentId == null ? '' : tournamentId);
  }

  /* ---------- Score share text ---------- */

  // info: { title, status, resultText, innings: [{team, runs,
  // wickets, overs}], chaseText, url }
  function scoreText(info) {
    info = info || {};
    var lines = [];
    var title = info.title || 'CricMan match';
    if (info.status === 'live') lines.push('LIVE — ' + title);
    else if (info.status === 'completed' && info.resultText) lines.push(info.resultText);
    else lines.push(title);
    (info.innings || []).forEach(function (inn) {
      if (!inn || !inn.team) return;
      lines.push(inn.team + ' ' + inn.runs + '/' + inn.wickets + ' (' + inn.overs + ' ov)');
    });
    if (info.chaseText) lines.push(info.chaseText);
    if (info.url) {
      lines.push((info.status === 'live' ? 'Follow live on CricMan: ' : 'Scorecard on CricMan: ') + info.url);
    }
    return lines.join('\n');
  }

  function shareLinks(url, text) {
    var u = encodeURIComponent(url || '');
    var t = encodeURIComponent(text || '');
    return {
      whatsapp: 'https://wa.me/?text=' + t,
      telegram: 'https://t.me/share/url?url=' + u + '&text=' + t,
      facebook: 'https://www.facebook.com/sharer/sharer.php?u=' + u,
      x: 'https://twitter.com/intent/tweet?text=' + t
    };
  }

  /* ---------- QR encoder (byte mode, EC level M, v1–10) ---------- */

  // [ecCodewordsPerBlock, [[blockCount, dataCodewordsPerBlock], …]]
  var EC_TABLE_M = {
    1: [10, [[1, 16]]],
    2: [16, [[1, 28]]],
    3: [26, [[1, 44]]],
    4: [18, [[2, 32]]],
    5: [24, [[2, 43]]],
    6: [16, [[4, 27]]],
    7: [18, [[4, 31]]],
    8: [22, [[2, 38], [2, 39]]],
    9: [22, [[3, 36], [2, 37]]],
    10: [26, [[4, 43], [1, 44]]]
  };
  var ALIGN_CENTERS = {
    1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30],
    6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50]
  };
  var REMAINDER_BITS = { 1: 0, 2: 7, 3: 7, 4: 7, 5: 7, 6: 7, 7: 0, 8: 0, 9: 0, 10: 0 };

  function dataCapacity(version) {
    var groups = EC_TABLE_M[version][1];
    var n = 0;
    groups.forEach(function (g) { n += g[0] * g[1]; });
    return n;
  }
  function countBits(version) { return version <= 9 ? 8 : 16; }

  function utf8Bytes(str) {
    var bytes = [];
    var s = String(str == null ? '' : str);
    for (var i = 0; i < s.length; i++) {
      var c = s.codePointAt(i);
      if (c > 0xFFFF) i++;
      if (c < 0x80) bytes.push(c);
      else if (c < 0x800) bytes.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F));
      else if (c < 0x10000) bytes.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
      else bytes.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 0x3F), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
    }
    return bytes;
  }

  // Reed–Solomon over GF(256), primitive polynomial 0x11D.
  var GF_EXP = [], GF_LOG = [];
  (function () {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      GF_EXP[i] = x; GF_LOG[x] = i;
      x <<= 1; if (x & 0x100) x ^= 0x11D;
    }
  })();
  function gfMul(a, b) { return (a && b) ? GF_EXP[(GF_LOG[a] + GF_LOG[b]) % 255] : 0; }
  function rsGenerator(degree) {
    var poly = [1];
    for (var i = 0; i < degree; i++) {
      var next = new Array(poly.length + 1).fill(0);
      for (var j = 0; j < poly.length; j++) {
        next[j] ^= gfMul(poly[j], GF_EXP[i]); // × α^i
        next[j + 1] ^= poly[j];              // × x
      }
      poly = next;
    }
    return poly; // coefficients, highest degree last
  }
  function rsRemainder(data, degree) {
    var gen = rsGenerator(degree);
    var rem = new Array(degree).fill(0);
    data.forEach(function (b) {
      var factor = b ^ rem.shift();
      rem.push(0);
      if (factor) {
        for (var i = 0; i < degree; i++) rem[i] ^= gfMul(gen[degree - 1 - i], factor);
      }
    });
    return rem;
  }

  function buildDataCodewords(bytes, version) {
    var capacityBits = dataCapacity(version) * 8;
    var bits = [];
    function push(val, len) { for (var i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); }
    push(0x4, 4); // byte mode
    push(bytes.length, countBits(version));
    bytes.forEach(function (b) { push(b, 8); });
    var term = Math.min(4, capacityBits - bits.length);
    for (var i = 0; i < term; i++) bits.push(0);
    while (bits.length % 8) bits.push(0);
    var cw = [];
    for (var j = 0; j < bits.length; j += 8) {
      var v = 0; for (var k = 0; k < 8; k++) v = (v << 1) | bits[j + k];
      cw.push(v);
    }
    var pads = [0xEC, 0x11], p = 0;
    while (cw.length < dataCapacity(version)) cw.push(pads[p++ % 2]);
    return cw;
  }

  function interleave(dataCw, version) {
    var spec = EC_TABLE_M[version];
    var ecLen = spec[0], groups = spec[1];
    var blocks = [], pos = 0;
    groups.forEach(function (g) {
      for (var i = 0; i < g[0]; i++) {
        var data = dataCw.slice(pos, pos + g[1]); pos += g[1];
        blocks.push({ data: data, ec: rsRemainder(data, ecLen) });
      }
    });
    var out = [];
    var maxLen = Math.max.apply(null, blocks.map(function (b) { return b.data.length; }));
    for (var i = 0; i < maxLen; i++) blocks.forEach(function (b) { if (i < b.data.length) out.push(b.data[i]); });
    for (var e = 0; e < ecLen; e++) blocks.forEach(function (b) { out.push(b.ec[e]); });
    return out;
  }

  function formatBits(mask) {
    var data = mask; // EC level M format bits are 00, so data = 00<<3 | mask
    var rem = data;
    for (var i = 0; i < 10; i++) rem = (rem << 1) ^ (((rem >>> 9) & 1) * 0x537);
    return ((data << 10) | (rem & 0x3FF)) ^ 0x5412;
  }
  function versionBits(version) {
    var rem = version;
    for (var i = 0; i < 12; i++) rem = (rem << 1) ^ (((rem >>> 11) & 1) * 0x1F25);
    return (version << 12) | (rem & 0xFFF);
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
    return false;
  }

  function buildMatrix(text) {
    var bytes = utf8Bytes(text);
    var version = 0;
    for (var v = 1; v <= 10; v++) {
      if (4 + countBits(v) + bytes.length * 8 <= dataCapacity(v) * 8) { version = v; break; }
    }
    if (!version) return null;
    var size = version * 4 + 17;
    var codewords = interleave(buildDataCodewords(bytes, version), version);
    var stream = [];
    codewords.forEach(function (cw) { for (var i = 7; i >= 0; i--) stream.push((cw >>> i) & 1); });
    for (var r = 0; r < REMAINDER_BITS[version]; r++) stream.push(0);

    // Function modules (drawn once; format bits filled per mask).
    var mod = [], fn = [];
    for (var y0 = 0; y0 < size; y0++) { mod.push(new Array(size).fill(false)); fn.push(new Array(size).fill(false)); }
    function setFn(x, y, dark) {
      if (x < 0 || x >= size || y < 0 || y >= size) return;
      mod[y][x] = !!dark; fn[y][x] = true;
    }
    var i, x, y;
    for (i = 0; i < size; i++) { setFn(6, i, i % 2 === 0); setFn(i, 6, i % 2 === 0); }
    [[3, 3], [size - 4, 3], [3, size - 4]].forEach(function (c) {
      for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) {
        var dist = Math.max(Math.abs(dx), Math.abs(dy));
        setFn(c[0] + dx, c[1] + dy, dist !== 2 && dist !== 4);
      }
    });
    var centers = ALIGN_CENTERS[version];
    centers.forEach(function (cy) {
      centers.forEach(function (cx) {
        var corner = (cx === centers[0] && cy === centers[0]) ||
          (cx === centers[0] && cy === centers[centers.length - 1]) ||
          (cx === centers[centers.length - 1] && cy === centers[0]);
        if (corner) return;
        for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) {
          setFn(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      });
    });
    function drawFormat(mask) {
      var bits = formatBits(mask);
      function bit(k) { return ((bits >>> k) & 1) === 1; }
      for (var k = 0; k <= 5; k++) setFn(8, k, bit(k));
      setFn(8, 7, bit(6)); setFn(8, 8, bit(7)); setFn(7, 8, bit(8));
      for (var k2 = 9; k2 < 15; k2++) setFn(14 - k2, 8, bit(k2));
      for (var k3 = 0; k3 < 8; k3++) setFn(size - 1 - k3, 8, bit(k3));
      for (var k4 = 8; k4 < 15; k4++) setFn(8, size - 15 + k4, bit(k4));
      setFn(8, size - 8, true); // dark module
    }
    if (version >= 7) {
      var vb = versionBits(version);
      for (i = 0; i < 18; i++) {
        var b = ((vb >>> i) & 1) === 1;
        setFn(size - 11 + (i % 3), Math.floor(i / 3), b);
        setFn(Math.floor(i / 3), size - 11 + (i % 3), b);
      }
    }
    drawFormat(0); // reserve format cells before data placement

    function placeData(mask) {
      var idx = 0;
      for (var right = size - 1; right >= 1; right -= 2) {
        if (right === 6) right = 5;
        for (var vert = 0; vert < size; vert++) {
          for (var j = 0; j < 2; j++) {
            var cx = right - j;
            var upward = ((right + 1) & 2) === 0;
            var cy = upward ? size - 1 - vert : vert;
            if (!fn[cy][cx] && idx < stream.length) {
              mod[cy][cx] = (stream[idx++] === 1) !== maskBit(mask, cx, cy);
            }
          }
        }
      }
    }

    function penalty() {
      var score = 0, dark = 0;
      var lines = [];
      for (var yy = 0; yy < size; yy++) lines.push(mod[yy]);
      for (var xx = 0; xx < size; xx++) { var col = []; for (var yy2 = 0; yy2 < size; yy2++) col.push(mod[yy2][xx]); lines.push(col); }
      lines.forEach(function (line) {
        var runColor = line[0], runLen = 1;
        for (var k = 1; k <= line.length; k++) {
          if (k < line.length && line[k] === runColor) runLen++;
          else { if (runLen >= 5) score += 3 + (runLen - 5); runColor = line[k]; runLen = 1; }
        }
        var s = line.map(function (c) { return c ? '1' : '0'; }).join('');
        ['10111010000', '00001011101'].forEach(function (pat) {
          var at = s.indexOf(pat);
          while (at !== -1) { score += 40; at = s.indexOf(pat, at + 1); }
        });
      });
      for (y = 0; y < size - 1; y++) for (x = 0; x < size - 1; x++) {
        if (mod[y][x] === mod[y][x + 1] && mod[y][x] === mod[y + 1][x] && mod[y][x] === mod[y + 1][x + 1]) score += 3;
      }
      mod.forEach(function (row) { row.forEach(function (c) { if (c) dark++; }); });
      var total = size * size;
      var k = Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1;
      if (k > 0) score += k * 10;
      return score;
    }

    var bestMask = 0, bestPenalty = Infinity, bestModules = null;
    for (var mask = 0; mask < 8; mask++) {
      drawFormat(mask);
      placeData(mask);
      var p = penalty();
      if (p < bestPenalty) {
        bestPenalty = p; bestMask = mask;
        bestModules = mod.map(function (row) { return row.slice(); });
      }
    }
    return { version: version, size: size, mask: bestMask, modules: bestModules };
  }

  function qrSvg(text, opts) {
    opts = opts || {};
    var qr = buildMatrix(text);
    if (!qr) return '';
    var quiet = opts.quiet == null ? 4 : opts.quiet;
    var dim = qr.size + quiet * 2;
    var d = '';
    qr.modules.forEach(function (row, yy) {
      row.forEach(function (dark, xx) {
        if (dark) d += 'M' + (xx + quiet) + ' ' + (yy + quiet) + 'h1v1h-1z';
      });
    });
    var label = opts.label || ('QR code for ' + text);
    return '<svg class="qr-svg" viewBox="0 0 ' + dim + ' ' + dim + '" role="img" aria-label="' + esc(label) + '"' +
      (opts.standalone ? ' xmlns="http://www.w3.org/2000/svg" width="' + (opts.px || 512) + '" height="' + (opts.px || 512) + '"' : '') +
      ' shape-rendering="crispEdges"><rect width="' + dim + '" height="' + dim + '" fill="#FFFFFF"/>' +
      '<path d="' + d + '" fill="#0A1A33"/></svg>';
  }

  /* ---------- Share card HTML ---------- */

  // opts: { url, title, status, scoreText, isServer }
  function shareCardHTML(opts) {
    opts = opts || {};
    var url = opts.url || '';
    var text = opts.scoreText || url;
    var links = shareLinks(url, text);
    var live = opts.status === 'live';
    var note = opts.isServer
      ? (live
        ? 'Anyone with this link watches the score update live — no account needed. Show the QR code at the ground and spectators are in.'
        : 'Anyone with this link can open the scorecard — no account needed.')
      : 'Local mode: this link opens the match on this device and browser only. Run CricMan in server mode and the same link follows live on every phone.';
    return '<div class="card share-card no-print" id="share-card"><h3>' + ic('share') + 'Share this match</h3>' +
      '<div class="share-grid">' +
      '<div class="share-qr">' + qrSvg(url, { label: 'QR code linking to this match on CricMan' }) +
      '<p class="small muted share-qr-cap">Scan to ' + (live ? 'follow live' : 'open the scorecard') + '</p></div>' +
      '<div class="share-main">' +
      '<p class="small">' + esc(note) + '</p>' +
      '<label class="share-label" for="share-url">Share link</label>' +
      '<div class="share-row"><input id="share-url" class="share-url" type="text" readonly value="' + esc(url) + '">' +
      '<button class="btn btn-sm btn-primary" type="button" data-share-copy-link>Copy link</button></div>' +
      '<label class="share-label" for="share-text">Score message</label>' +
      '<textarea id="share-text" class="share-text" rows="4" readonly>' + esc(text) + '</textarea>' +
      '<div class="share-row share-actions">' +
      '<button class="btn btn-sm" type="button" data-share-copy-text>Copy score text</button>' +
      '<button class="btn btn-sm" type="button" data-share-native>Share…</button>' +
      '<a class="btn btn-sm" href="' + esc(links.whatsapp) + '" target="_blank" rel="noopener">WhatsApp</a>' +
      '<a class="btn btn-sm" href="' + esc(links.telegram) + '" target="_blank" rel="noopener">Telegram</a>' +
      '<a class="btn btn-sm" href="' + esc(links.facebook) + '" target="_blank" rel="noopener">Facebook</a>' +
      '<a class="btn btn-sm" href="' + esc(links.x) + '" target="_blank" rel="noopener">X</a>' +
      '<button class="btn btn-sm" type="button" data-share-download-qr>Download QR (SVG)</button>' +
      '</div></div></div></div>';
  }

  // Compact strip for the scoring page: the scorer can hold the
  // phone up between overs and spectators scan straight in.
  function shareStripHTML(opts) {
    opts = opts || {};
    var url = opts.url || '';
    var live = opts.status === 'live';
    return '<div class="card share-strip no-print">' +
      '<div class="share-strip-qr">' + qrSvg(url, { label: 'QR code linking to this match on CricMan' }) + '</div>' +
      '<div class="share-strip-main"><strong>' + ic('share') + (live ? 'Spectators: scan to follow live' : 'Share this match') + '</strong>' +
      '<p class="small muted">' + (opts.isServer
        ? 'The QR code opens this match\'s public scorecard — no account needed.'
        : 'Local mode: the link works on this device/browser only (server mode shares it to every phone).') + '</p>' +
      '<div class="share-row"><button class="btn btn-sm btn-primary" type="button" data-share-copy-link>Copy link</button>' +
      '<button class="btn btn-sm" type="button" data-share-copy-text>Copy score text</button>' +
      '<button class="btn btn-sm" type="button" data-share-download-qr>Download QR</button></div></div></div>';
  }

  var api = {
    baseUrl: baseUrl,
    matchUrl: matchUrl,
    tournamentUrl: tournamentUrl,
    scoreText: scoreText,
    shareLinks: shareLinks,
    qrMatrix: buildMatrix,
    qrSvg: qrSvg,
    shareCardHTML: shareCardHTML,
    shareStripHTML: shareStripHTML,
    // Exposed for tests: spec tables + primitives.
    _tables: { EC_TABLE_M: EC_TABLE_M, ALIGN_CENTERS: ALIGN_CENTERS, REMAINDER_BITS: REMAINDER_BITS },
    _rsRemainder: rsRemainder,
    _formatBits: formatBits,
    _versionBits: versionBits,
    _dataCapacity: dataCapacity
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.Share = api;
})(typeof window !== 'undefined' ? window : globalThis);
