/*
 * teamcolors.js — Team colours + player avatar initials (v9.20.0).
 *
 * Pure helpers, no DOM access; the app renders the returned data.
 * Node-testable (tests/teamcolors.test.js).
 *
 * A team may carry an optional `color` field (#RRGGBB, a palette id
 * or a palette name). Teams without one (every team saved before
 * v9.20.0) get a deterministic colour from the palette: assignment
 * is stable for a given team list, respects explicit colours, and
 * avoids two teams in one tournament sharing a palette colour while
 * unused colours remain. Nothing is written back for legacy teams —
 * the colour is derived at render time until an organizer picks one.
 *
 * Every palette colour pairs with a text colour (white or the hub
 * ink) at WCAG AA contrast (>= 4.5:1); custom colours get whichever
 * of the two reads better.
 */
(function (global) {
  'use strict';

  var INK = '#12233F';
  var WHITE = '#FFFFFF';

  var PALETTE = [
    { id: 'navy', name: 'Navy', hex: '#12315E' },
    { id: 'magenta', name: 'Magenta', hex: '#C2185B' },
    { id: 'teal', name: 'Teal', hex: '#0F766E' },
    { id: 'green', name: 'Green', hex: '#15803D' },
    { id: 'orange', name: 'Orange', hex: '#C2410C' },
    { id: 'purple', name: 'Purple', hex: '#6D28D9' },
    { id: 'red', name: 'Red', hex: '#B91C1C' },
    { id: 'sky', name: 'Sky', hex: '#0369A1' },
    { id: 'maroon', name: 'Maroon', hex: '#7A1233' },
    { id: 'amber', name: 'Amber', hex: '#F59E0B' },
    { id: 'lime', name: 'Lime', hex: '#84CC16' },
    { id: 'slate', name: 'Slate', hex: '#475569' }
  ];

  /* ---------- hex + contrast ---------- */
  function normalizeHex(v) {
    if (v == null) return null;
    var s = String(v).trim();
    var m = s.match(/^#?([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/);
    if (!m) return null;
    var h = m[1];
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    return '#' + h.toUpperCase();
  }
  function rgbOf(hex) {
    var h = normalizeHex(hex);
    if (!h) return null;
    return {
      r: parseInt(h.slice(1, 3), 16),
      g: parseInt(h.slice(3, 5), 16),
      b: parseInt(h.slice(5, 7), 16)
    };
  }
  function luminance(hex) {
    var c = rgbOf(hex);
    if (!c) return 0;
    function lin(v) { v = v / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
    return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  }
  function contrastRatio(a, b) {
    var la = luminance(a), lb = luminance(b);
    var hi = Math.max(la, lb), lo = Math.min(la, lb);
    return (hi + 0.05) / (lo + 0.05);
  }
  // The readable text colour on a background: white or hub ink,
  // whichever contrasts more.
  function textOn(hex) {
    var h = normalizeHex(hex);
    if (!h) return WHITE;
    return contrastRatio(WHITE, h) >= contrastRatio(INK, h) ? WHITE : INK;
  }
  // A pale tint of a colour (mixed toward white) for soft chips.
  function softTint(hex, keep) {
    var c = rgbOf(hex);
    if (!c) return null;
    var k = keep == null ? 0.16 : keep;
    function mix(v) { return Math.round(v * k + 255 * (1 - k)); }
    function h2(v) { return ('0' + v.toString(16)).slice(-2).toUpperCase(); }
    return '#' + h2(mix(c.r)) + h2(mix(c.g)) + h2(mix(c.b));
  }

  /* ---------- palette lookup / explicit colours ---------- */
  function paletteEntry(v) {
    if (v == null) return null;
    var s = String(v).trim().toLowerCase();
    var hex = normalizeHex(v);
    for (var i = 0; i < PALETTE.length; i++) {
      var p = PALETTE[i];
      if (s === p.id || s === p.name.toLowerCase() || (hex && hex === p.hex)) return p;
    }
    return null;
  }
  // A stored team colour (palette id, palette name or hex) -> hex.
  function resolveColor(value) {
    var p = paletteEntry(value);
    if (p) return p.hex;
    return normalizeHex(value);
  }
  function explicitColor(team) {
    return team ? resolveColor(team.color) : null;
  }
  function isPaletteColor(hex) { return !!paletteEntry(hex); }

  /* ---------- deterministic assignment ---------- */
  function hashName(name) {
    var s = String(name == null ? '' : name).trim().toLowerCase().replace(/\s+/g, ' ');
    var h = 5381;
    for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    return h;
  }
  function fallbackColor(name) {
    return PALETTE[hashName(name) % PALETTE.length].hex;
  }
  function teamKey(team, i) {
    if (team && team.id != null && team.id !== '') return String(team.id);
    return 'name:' + String((team && team.name) || ('team-' + i));
  }
  /*
   * assignColors(teams) -> { teamId: '#RRGGBB' } for every team.
   * Explicit colours win and reserve their hex. Unset teams start at
   * their name-hash palette slot and probe forward for an unused
   * palette colour, so a tournament's teams read as distinct colours
   * and the same list always assigns the same colours. With more
   * teams than palette colours, later teams reuse their hash colour.
   */
  function assignColors(teams) {
    var list = (teams || []).filter(Boolean);
    var out = {}, used = {};
    list.forEach(function (team, i) {
      var hex = explicitColor(team);
      if (hex) { out[teamKey(team, i)] = hex; used[hex] = true; }
    });
    list.forEach(function (team, i) {
      var key = teamKey(team, i);
      if (out[key]) return;
      var start = hashName(team.name) % PALETTE.length;
      var chosen = null;
      for (var k = 0; k < PALETTE.length; k++) {
        var cand = PALETTE[(start + k) % PALETTE.length].hex;
        if (!used[cand]) { chosen = cand; break; }
      }
      out[key] = chosen || PALETTE[start].hex;
      used[out[key]] = true;
    });
    return out;
  }
  function colorForTeam(team, teams) {
    if (!team) return fallbackColor('');
    if (teams && teams.length) {
      var map = assignColors(teams);
      var hex = map[teamKey(team, teams.indexOf(team))];
      if (hex) return hex;
    }
    return explicitColor(team) || fallbackColor(team.name);
  }
  function colorForTeamId(teams, teamId) {
    var list = teams || [];
    var team = null;
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === teamId) { team = list[i]; break; }
    if (!team) return fallbackColor(teamId || '');
    return assignColors(list)[teamKey(team, list.indexOf(team))] || fallbackColor(team.name);
  }
  // The palette colour a brand-new team should get: first unused by
  // the current assignment, else the hash slot for its name.
  function nextUnusedColor(teams, newName) {
    var map = assignColors(teams || []);
    var used = {};
    Object.keys(map).forEach(function (k) { used[map[k]] = true; });
    for (var i = 0; i < PALETTE.length; i++) {
      if (!used[PALETTE[i].hex]) return PALETTE[i].hex;
    }
    return fallbackColor(newName || '');
  }
  // Two name-keyed colours that differ (head-to-head pages, where
  // teams are matched by name across tournaments).
  function pairColors(nameA, nameB) {
    var map = assignColors([
      { id: '__a__', name: nameA || '' },
      { id: '__b__', name: nameB || '' }
    ]);
    return { a: map.__a__, b: map.__b__ };
  }

  /* ---------- player avatars ---------- */
  // "Sayem Milad" -> "SM"; "Md Sayem Sobhan Milad" -> "MM" (first +
  // last); "Rahim" -> "RA"; "" -> "?".
  function playerInitials(name) {
    var words = String(name == null ? '' : name).trim().split(/\s+/)
      .map(function (w) { return w.replace(/[^A-Za-z0-9]/g, ''); })
      .filter(Boolean);
    if (!words.length) return '?';
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return (words[0].charAt(0) + words[words.length - 1].charAt(0)).toUpperCase();
  }
  function avatarForPlayer(name, bgHex) {
    var bg = resolveColor(bgHex) || fallbackColor(name);
    return { initials: playerInitials(name), bg: bg, text: textOn(bg), tint: softTint(bg) };
  }
  function avatarForTeam(team, teams) {
    var bg = colorForTeam(team, teams);
    return { bg: bg, text: textOn(bg), tint: softTint(bg), explicit: !!explicitColor(team) };
  }

  var api = {
    PALETTE: PALETTE,
    INK: INK,
    normalizeHex: normalizeHex,
    rgbOf: rgbOf,
    luminance: luminance,
    contrastRatio: contrastRatio,
    textOn: textOn,
    softTint: softTint,
    paletteEntry: paletteEntry,
    resolveColor: resolveColor,
    explicitColor: explicitColor,
    isPaletteColor: isPaletteColor,
    hashName: hashName,
    fallbackColor: fallbackColor,
    assignColors: assignColors,
    colorForTeam: colorForTeam,
    colorForTeamId: colorForTeamId,
    nextUnusedColor: nextUnusedColor,
    pairColors: pairColors,
    playerInitials: playerInitials,
    avatarForPlayer: avatarForPlayer,
    avatarForTeam: avatarForTeam
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.TeamColors = api;
})(typeof window !== 'undefined' ? window : globalThis);
