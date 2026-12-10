/*
 * groups.js — Group-stage fixture settings (v9.24.0, FR-FIX-07…09).
 *
 * Pure module (no DOM): loadable in the browser (window.Groups)
 * and in Node (module.exports).
 *
 * Fixture generation can split the teams into groups before the
 * round-robin: the organizer picks how many groups, how teams are
 * assigned (sequential in listed order, snake/seeded so strength
 * spreads evenly, or a random draw), and the naming prefix
 * ("Group A, B, C…" or "Pool A, B, C…"). Each group then plays
 * its own round-robin; the points table shows one table per
 * group. Group membership is stored on the team (team.group,
 * optional — older data without it is one league table).
 */
(function (global) {
  'use strict';

  var MODES = ['sequential', 'snake', 'random'];
  var PREFIXES = ['Group', 'Pool'];

  function groupName(index, prefix) {
    var p = PREFIXES.indexOf(prefix) !== -1 ? prefix : 'Group';
    var letter = '';
    var n = index;
    do { letter = String.fromCharCode(65 + (n % 26)) + letter; n = Math.floor(n / 26) - 1; } while (n >= 0);
    return p + ' ' + letter;
  }

  function shuffled(ids, rand) {
    var r = typeof rand === 'function' ? rand : Math.random;
    var out = ids.slice();
    for (var i = out.length - 1; i > 0; i--) {
      var j = Math.floor(r() * (i + 1));
      var tmp = out[i]; out[i] = out[j]; out[j] = tmp;
    }
    return out;
  }

  /*
   * assignGroups(teamIds, count, mode, opts) -> [{name, teamIds}]
   * count is clamped to 1..teamIds.length. Group sizes differ by
   * at most one. opts: { prefix, rand }.
   */
  function assignGroups(teamIds, count, mode, opts) {
    opts = opts || {};
    var ids = (teamIds || []).slice();
    var n = Math.max(1, Math.min(Math.floor(count) || 1, Math.max(1, ids.length)));
    var m = MODES.indexOf(mode) !== -1 ? mode : 'sequential';
    var groups = [];
    for (var i = 0; i < n; i++) groups.push({ name: groupName(i, opts.prefix), teamIds: [] });
    if (!ids.length) return groups;
    if (m === 'snake') {
      ids.forEach(function (id, idx) {
        var cycle = Math.floor(idx / n);
        var pos = idx % n;
        var gi = cycle % 2 === 0 ? pos : (n - 1 - pos);
        groups[gi].teamIds.push(id);
      });
    } else {
      var ordered = m === 'random' ? shuffled(ids, opts.rand) : ids;
      var base = Math.floor(ordered.length / n);
      var extra = ordered.length % n;
      var at = 0;
      groups.forEach(function (g, gi) {
        var size = base + (gi < extra ? 1 : 0);
        g.teamIds = ordered.slice(at, at + size);
        at += size;
      });
    }
    return groups;
  }

  // Circle-method round-robin rounds (same shape as
  // Storage.roundRobinPairs): [[ [a,b], ... ], ...]
  function roundRobinRounds(teamIds) {
    var ids = (teamIds || []).slice();
    if (ids.length < 2) return [];
    if (ids.length % 2 === 1) ids.push(null);
    var n = ids.length, rounds = [];
    var arr = ids.slice();
    for (var round = 0; round < n - 1; round++) {
      var pairs = [];
      for (var i = 0; i < n / 2; i++) {
        var a = arr[i], b = arr[n - 1 - i];
        if (a && b) pairs.push(round % 2 === 0 ? [a, b] : [b, a]);
      }
      rounds.push(pairs);
      arr.splice(1, 0, arr.pop());
    }
    return rounds;
  }

  /*
   * fixturesForGroups(groups) -> [{group, round, teamAId, teamBId,
   * label}] ordered round-by-round across groups, so a shared
   * round date keeps every group in step.
   */
  function fixturesForGroups(groups) {
    var perGroup = (groups || []).map(function (g) {
      return { name: g.name, rounds: roundRobinRounds(g.teamIds || []) };
    });
    var maxRounds = perGroup.reduce(function (a, g) { return Math.max(a, g.rounds.length); }, 0);
    var out = [];
    for (var r = 0; r < maxRounds; r++) {
      perGroup.forEach(function (g) {
        (g.rounds[r] || []).forEach(function (pair) {
          out.push({ group: g.name, round: r + 1, teamAId: pair[0], teamBId: pair[1],
            label: g.name + ' · Round ' + (r + 1) });
        });
      });
    }
    return out;
  }

  // Distinct group names present on teams, in first-seen order.
  function groupNamesOf(teams) {
    var seen = [], has = {};
    (teams || []).forEach(function (t) {
      var g = t && t.group ? String(t.group).trim() : '';
      if (g && !has[g]) { has[g] = true; seen.push(g); }
    });
    return seen;
  }

  function teamsInGroup(teams, name) {
    return (teams || []).filter(function (t) { return t && String(t.group || '').trim() === name; });
  }

  var api = {
    MODES: MODES, PREFIXES: PREFIXES,
    groupName: groupName,
    assignGroups: assignGroups,
    roundRobinRounds: roundRobinRounds,
    fixturesForGroups: fixturesForGroups,
    groupNamesOf: groupNamesOf,
    teamsInGroup: teamsInGroup
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Groups = api;
})(typeof window !== 'undefined' ? window : globalThis);
