/*
 * impactplayer.js — Impact player helpers (v9.26.0, FR-SCO-38).
 *
 * Pure module (no DOM): loadable in the browser
 * (window.ImpactPlayer) and in Node (module.exports).
 *
 * The scoring engine (scoring.js) owns validation and replay of
 * impact events; this module owns the score-level derivations the
 * UI and PDF need: which substitutions happened, each team's
 * effective XI after substitutions, and plain-language summary
 * lines. A substitution is an event in an innings ball log:
 * { type:'impact', at, teamId, inId, outId, betweenInnings? }.
 * The named impact players live on the match record
 * (match.impactPlayers = { teamId: playerId|null }).
 */
(function (global) {
  'use strict';

  function isImpactEvent(ev) { return !!ev && ev.type === 'impact'; }

  // Every impact substitution in a score record, in log order.
  function collectSubs(score) {
    var out = [];
    ((score && score.innings) || []).forEach(function (inn, idx) {
      (inn.balls || []).forEach(function (b) {
        if (isImpactEvent(b)) {
          out.push({ teamId: b.teamId, inId: b.inId, outId: b.outId,
            at: b.at || null, betweenInnings: !!b.betweenInnings, inningsIndex: idx });
        }
      });
    });
    return out;
  }

  // The substitution a team already used, or null.
  function subForTeam(score, teamId) {
    var subs = collectSubs(score);
    for (var i = 0; i < subs.length; i++) if (subs[i].teamId === teamId) return subs[i];
    return null;
  }

  function usedMap(score) {
    var used = {};
    collectSubs(score).forEach(function (s) { used[s.teamId] = true; });
    return used;
  }

  // Effective XI after substitutions: replaced player removed,
  // impact player appended. Input order otherwise preserved.
  function effectiveXI(baseXI, subs, teamId) {
    var ids = (baseXI || []).slice();
    (subs || []).forEach(function (s) {
      if (s.teamId !== teamId) return;
      ids = ids.filter(function (id) { return id !== s.outId; });
      if (ids.indexOf(s.inId) === -1) ids.push(s.inId);
    });
    return ids;
  }

  // The named impact player for a team on a match record, or null.
  // A name that is also in the saved XI is stale (selection changed
  // after naming) and reads as no impact player.
  function namedFor(match, teamId) {
    var named = match && match.impactPlayers ? match.impactPlayers[teamId] : null;
    if (!named) return null;
    var xi = (match.playingXI && match.playingXI[teamId]) || [];
    return xi.indexOf(named) === -1 ? named : null;
  }

  // "Impact player: X replaces Y" / "... replaced Y" lines.
  function subLine(sub, nameOf, teamName) {
    var line = 'Impact player: ' + nameOf(sub.inId) + ' replaces ' + nameOf(sub.outId);
    return teamName ? line + ' for ' + teamName : line;
  }

  var api = {
    isImpactEvent: isImpactEvent,
    collectSubs: collectSubs,
    subForTeam: subForTeam,
    usedMap: usedMap,
    effectiveXI: effectiveXI,
    namedFor: namedFor,
    subLine: subLine
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.ImpactPlayer = api;
})(typeof window !== 'undefined' ? window : globalThis);
