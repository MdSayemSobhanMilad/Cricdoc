/*
 * icons.js — Inline SVG icon set (v9.24.0, FR-UI-14).
 *
 * Every decorative glyph in the UI is an inline SVG from this
 * registry — no emoji anywhere in rendered pages. Icons are drawn
 * on a 24x24 grid with stroke="currentColor", so hub CSS tokens
 * (navy header, magenta accent, team colours) colour them for
 * free. Filled variants (ball, star, live dot) take an explicit
 * colour where the meaning is the colour itself (red ball,
 * orange cap).
 *
 * Pure module (no DOM): loadable in the browser (window.Icons)
 * and in Node (module.exports), like the other CricMan modules.
 *
 * API:
 *   Icons.icon(name, opts) -> svg string ('' for unknown names)
 *     opts: { size (px, default 16), cls, color, label }
 *     With a label the svg is role="img" + aria-label; without,
 *     it is aria-hidden (the adjacent text carries the meaning).
 *   Icons.has(name), Icons.names()
 */
(function (global) {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // Path bodies only; icon() wraps them in the <svg> shell.
  // Stroke icons inherit currentColor; `fill` entries set their
  // own fill via the {c} placeholder replaced with opts.color.
  var PATHS = {
    trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M7 5H4a3 3 0 0 0 3 4M17 5h3a3 3 0 0 1-3 4"/><path d="M12 14v3M8 21h8M10 17h4l.6 4H9.4L10 17z"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    pin: '<path d="M12 21s-7-5.6-7-11a7 7 0 0 1 14 0c0 5.4-7 11-7 11z"/><circle cx="12" cy="10" r="2.6"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    rain: '<path d="M7 15a4.5 4.5 0 1 1 .9-8.9A5.5 5.5 0 0 1 18.6 8 3.8 3.8 0 0 1 17.5 15H7z"/><path d="M8.5 18.5l-1 2.5M13 18.5l-1 2.5M17.5 18.5l-1 2.5"/>',
    swords: '<path d="M5 3l9.5 9.5M19 3L9.5 12.5"/><path d="M3.5 8.5L8 4M20.5 8.5L16 4"/><path d="M13.5 14.5L19 20M10.5 14.5L5 20"/><path d="M15.5 12.5l2 2M8.5 12.5l-2 2"/>',
    book: '<path d="M5 3h13a1 1 0 0 1 1 1v17H6a1 1 0 0 1-1-1V3z"/><path d="M5 17a1 1 0 0 1 1-1h13"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/>',
    star: '<path fill="currentColor" stroke="none" d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.9l-5.4 2.8 1.1-6.1L3.2 9.4l6.1-.8L12 3z"/>',
    users: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><path d="M15.5 5.4a3.2 3.2 0 0 1 0 5.9M17.5 14.2a5.5 5.5 0 0 1 3 4.8"/>',
    sparkles: '<path d="M12 3l1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z"/>',
    fire: '<path d="M12 3s5 4.3 5 9a5 5 0 0 1-10 0c0-2 1-3.7 2.2-5.2.3 1.4 1 2.4 2 3C11.4 7.6 11.5 5 12 3z"/>',
    bat: '<path d="M14.5 3.5l6 6-8.2 8.2a3.4 3.4 0 0 1-4.8 0l-1-1a3.4 3.4 0 0 1 0-4.8l8-8.4z"/><path d="M5 15l-2 4.5a1.8 1.8 0 0 0 2.5 2.5L10 20"/>',
    ball: '<circle cx="12" cy="12" r="8.5" fill="{c}" stroke="none"/><path d="M6.5 5.5c2.5 2 2.5 11 0 13M17.5 5.5c-2.5 2-2.5 11 0 13" stroke="#fff" stroke-width="1.3"/>',
    cap: '<path d="M4 16a8 8 0 0 1 16 0z" fill="{c}" stroke="none"/><path d="M2.5 19h19"/>',
    live: '<circle cx="12" cy="12" r="4" fill="{c}" stroke="none"/><circle cx="12" cy="12" r="8.5" stroke="{c}" opacity=".45"/>',
    warning: '<path d="M12 4L2.5 20h19L12 4z"/><path d="M12 10v4.5"/><circle cx="12" cy="17.2" r=".6" fill="currentColor" stroke="none"/>',
    download: '<path d="M12 4v11M7 11l5 5 5-5"/><path d="M4 20h16"/>',
    print: '<path d="M7 8V3h10v5"/><rect x="3" y="8" width="18" height="8" rx="2"/><path d="M7 13h10v7H7z"/>',
    undo: '<path d="M8 6L4 10l4 4"/><path d="M4 10h9a6 6 0 0 1 0 12h-3"/>',
    redo: '<path d="M16 6l4 4-4 4"/><path d="M20 10h-9a6 6 0 0 0 0 12h3"/>',
    swap: '<path d="M4 8h13M14 4l4 4-4 4"/><path d="M20 16H7M10 12l-4 4 4 4"/>',
    chevUp: '<path d="M5 15l7-7 7 7"/>',
    chevDown: '<path d="M5 9l7 7 7-7"/>',
    arrowLeft: '<path d="M20 12H5M10 6l-6 6 6 6"/>',
    arrowRight: '<path d="M4 12h15M14 6l6 6-6 6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M4 4l16 16"/><path d="M9.9 6.2A9.6 9.6 0 0 1 12 6c6 0 9.5 6 9.5 6a17.6 17.6 0 0 1-3 3.6M6.6 8A16.9 16.9 0 0 0 2.5 12S6 18 12 18c1 0 2-.2 2.9-.5"/><path d="M9.6 9.8a3 3 0 0 0 4.6 3.6"/>',
    gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1"/>',
    hat: '<path d="M8 16V6a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v10"/><path d="M3 16h18v2.5H3z"/><path d="M8 12.5h8"/>',
    hundred: '<circle cx="12" cy="12" r="9"/><text x="12" y="15.5" text-anchor="middle" font-size="8.5" font-weight="700" fill="currentColor" stroke="none" font-family="inherit">100</text>',
    bolt: '<path fill="currentColor" stroke="none" d="M13 2L4.5 13.5H11L9.5 22 19 10h-6.5L13 2z"/>',
    rocket: '<path d="M12 15c5-4 6.5-9.5 6.5-12.5C15.5 2.5 10 4 6 9L4.5 13.5 9 12c.9 1.1 1.9 2.1 3 3z"/><circle cx="14" cy="7" r="1.8"/><path d="M6 14c-1.5.5-3 2-3.5 4.5C5 18 6.5 16.5 7 15M10 18c-.5 1.5-2 3-4.5 3.5C6 19 7.5 17.5 9 17"/>',
    crown: '<path d="M3 18h18M4 18l-1-9 5.5 4L12 5l3.5 8L21 9l-1 9z"/>',
    burst: '<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/><circle cx="12" cy="12" r="2.4"/>',
    chartDown: '<path d="M4 4v16h16"/><path d="M6 8l4 4 3-2 4.5 5.5"/><path d="M13.5 15.5h4v-4"/>',
    stadium: '<path d="M3 17a9 5.5 0 0 1 18 0"/><path d="M3 17v2.5a9 3 0 0 0 18 0V17"/><path d="M8 15.5a4.5 2.4 0 0 1 8 0"/>',
    jersey: '<path d="M8.5 4L3 7.5l2 3.5 2-1v9h10v-9l2 1 2-3.5L15.5 4a3.5 3.5 0 0 1-7 0z"/>',
    share: '<circle cx="6" cy="12" r="2.6"/><circle cx="17.5" cy="5.5" r="2.6"/><circle cx="17.5" cy="18.5" r="2.6"/><path d="M8.3 10.8l6.9-4M8.3 13.2l6.9 4"/>',
    radio: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5" fill="currentColor" stroke="none"/>',
    check: '<path d="M4.5 12.5l5 5L19.5 7"/>',
    lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
    flag: '<path d="M5 21V4"/><path d="M5 4h12l-2.5 4L17 12H5"/>',
    shield: '<path d="M12 3l7 2.5V11c0 4.6-3 7.8-7 9.5C8 18.8 5 15.6 5 11V5.5L12 3z"/><path d="M9 11.5l2.2 2.2L15.5 9.5"/>',
    filter: '<path d="M4 5h16l-6.2 7.2V19l-3.6-2v-4.8L4 5z"/>',
    layers: '<path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/>',
    coin: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5.2"/><path d="M12 8.2v7.6M9.8 10.2h3.4M9.8 13.8h3.4"/>'
  };

  var DEFAULT_COLORS = { ball: '#F5F5F5', cap: '#E65100', live: '#D81B60' };

  function has(name) { return Object.prototype.hasOwnProperty.call(PATHS, name); }
  function names() { return Object.keys(PATHS); }

  function icon(name, opts) {
    opts = opts || {};
    if (!has(name)) return '';
    var size = opts.size || 16;
    var color = opts.color || DEFAULT_COLORS[name] || 'currentColor';
    var body = PATHS[name].split('{c}').join(esc(color));
    var cls = 'ic ic-' + name + (opts.cls ? ' ' + opts.cls : '');
    var a11y = opts.label
      ? ' role="img" aria-label="' + esc(opts.label) + '"'
      : ' aria-hidden="true"';
    return '<svg class="' + cls + '" width="' + size + '" height="' + size +
      '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" ' +
      'stroke-linecap="round" stroke-linejoin="round" focusable="false"' + a11y + '>' +
      body + '</svg>';
  }

  var api = { icon: icon, has: has, names: names, PATHS: PATHS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Icons = api;
})(typeof window !== 'undefined' ? window : globalThis);
