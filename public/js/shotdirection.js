/*
 * shotdirection.js — Shot-direction summaries (FR-SCO-21…23).
 *
 * Pure aggregation + HTML-string builders over a replayed scoring
 * state. No DOM access. Loadable in the browser
 * (window.ShotDirection) and in Node (module.exports) via a
 * UMD-style guard, so tests/shotdirection.test.js can exercise the
 * exact same code the UI uses.
 *
 * Directions are captured per ball as ball.shotDirection (a zone id
 * from Scoring.SHOT_ZONES, or null). Balls saved before v9.8.0 have
 * no direction and are simply skipped here — summaries appear only
 * once at least one direction has been recorded. This module is
 * also the data foundation for the wagon wheel: summarizeDirections
 * groups shots and batter runs by zone per batter, and each zone
 * carries the ground angle from Scoring.SHOT_ZONES.
 *
 * Colours come from CSS classes backed by the hub design
 * tokens; this file contains no hard-coded colours.
 */
(function (global) {
  'use strict';

  var ScoringRef = null;
  if (typeof module !== 'undefined' && module.exports) {
    try { ScoringRef = require('./scoring.js'); } catch (e) { ScoringRef = null; }
  }
  if (!ScoringRef && global.Scoring) ScoringRef = global.Scoring;

  function zones() { return (ScoringRef && ScoringRef.SHOT_ZONES) || []; }
  function isValidZone(zoneId) {
    return ScoringRef ? ScoringRef.isValidShotZone(zoneId) : false;
  }
  function zoneLabel(zoneId) {
    return ScoringRef ? ScoringRef.shotZoneLabel(zoneId) : null;
  }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // Batter runs for a replayed ball: prefer the computed block
  // (applyBall stores batterRuns), fall back to the raw fields.
  function ballBatterRuns(b) {
    if (b.computed && typeof b.computed.batterRuns === 'number') return b.computed.batterRuns;
    return ScoringRef ? ScoringRef.batterRunsOf(b) : (b.batRuns || 0);
  }
  function ballZone(b) {
    if (!b || b.type === 'swap' || b.type === 'revision' || b.type === 'impact') return null;
    var z = b.shotDirection || (b.computed && b.computed.shotDirection) || null;
    return isValidZone(z) ? z : null;
  }

  /*
   * summarizeDirections(state) -> {
   *   totalShots, totalRuns,
   *   byZone: { zoneId: { shots, runs } },          // every zone, zeros included
   *   byBatter: [{ playerId, shots, runs,
   *                byZone: { zoneId: { shots, runs } },
   *                topZones: [{ zoneId, label, shots, runs }] }]
   * }
   * byBatter is sorted by runs desc, then shots desc. Only balls
   * with a recorded direction count; swaps, dots and legacy balls
   * without a direction are ignored.
   */
  function summarizeDirections(state) {
    var byZone = {};
    zones().forEach(function (z) { byZone[z.id] = { shots: 0, runs: 0 }; });
    var batters = {};
    var totalShots = 0, totalRuns = 0;
    ((state && state.balls) || []).forEach(function (b) {
      var zoneId = ballZone(b);
      if (!zoneId || !b.strikerId) return;
      var runs = ballBatterRuns(b);
      totalShots++; totalRuns += runs;
      byZone[zoneId].shots++; byZone[zoneId].runs += runs;
      var rec = batters[b.strikerId];
      if (!rec) {
        rec = batters[b.strikerId] = { playerId: b.strikerId, shots: 0, runs: 0, byZone: {} };
        zones().forEach(function (z) { rec.byZone[z.id] = { shots: 0, runs: 0 }; });
      }
      rec.shots++; rec.runs += runs;
      rec.byZone[zoneId].shots++; rec.byZone[zoneId].runs += runs;
    });
    var byBatter = Object.keys(batters).map(function (id) {
      var rec = batters[id];
      rec.topZones = zones()
        .map(function (z) {
          return { zoneId: z.id, label: z.label,
            shots: rec.byZone[z.id].shots, runs: rec.byZone[z.id].runs };
        })
        .filter(function (z) { return z.shots > 0; })
        .sort(function (a, b2) { return (b2.runs - a.runs) || (b2.shots - a.shots); });
      return rec;
    }).sort(function (a, b2) { return (b2.runs - a.runs) || (b2.shots - a.shots); });
    return { totalShots: totalShots, totalRuns: totalRuns, byZone: byZone, byBatter: byBatter };
  }

  // The most recent ball with a recorded direction, for the scoring
  // page's "Last shot" line. Returns null when none exists.
  function lastShot(state) {
    var balls = (state && state.balls) || [];
    for (var i = balls.length - 1; i >= 0; i--) {
      var zoneId = ballZone(balls[i]);
      if (!zoneId) continue;
      return { playerId: balls[i].strikerId, zoneId: zoneId, label: zoneLabel(zoneId),
        runs: ballBatterRuns(balls[i]),
        description: balls[i].computed ? balls[i].computed.description : String(ballBatterRuns(balls[i])) };
    }
    return null;
  }

  /*
   * shotDirectionHTML(state, playerNames) — per-batter summary
   * table for the scorecard. Returns '' when no direction has been
   * recorded, so existing matches render exactly as before.
   */
  function shotDirectionHTML(state, playerNames) {
    var sum = summarizeDirections(state);
    if (!sum.totalShots) return '';
    var names = playerNames || (state && state.config && state.config.playerNames) || {};
    var zoneLine = zones()
      .filter(function (z) { return sum.byZone[z.id].shots > 0; })
      .map(function (z) {
        var s = sum.byZone[z.id];
        return esc(z.label) + ' ' + s.shots + ' (' + s.runs + ')';
      }).join(' · ');
    var rows = sum.byBatter.map(function (rec) {
      var tops = rec.topZones.map(function (z) {
        return esc(z.label) + ' ' + z.shots + ' (' + z.runs + ')';
      }).join(', ');
      return '<tr><td>' + esc(names[rec.playerId] || rec.playerId) + '</td>' +
        '<td class="num">' + rec.shots + '</td><td class="num"><strong>' + rec.runs + '</strong></td>' +
        '<td class="small">' + tops + '</td></tr>';
    }).join('');
    return '<div class="shotdir-summary"><p class="small"><strong>Shot directions:</strong> ' +
      sum.totalShots + ' scoring shot' + (sum.totalShots === 1 ? '' : 's') + ' · ' + zoneLine + '</p>' +
      '<div class="table-wrap"><table><thead><tr><th>Batter</th><th class="num">Shots</th>' +
      '<th class="num">Runs</th><th>Zones (shots · runs)</th></tr></thead><tbody>' + rows +
      '</tbody></table></div></div>';
  }

  /*
   * directedShots(state) -> [{ playerId, zoneId, label, angle, runs }]
   * in ball order — the per-shot feed the wagon wheel draws from.
   * Only balls with a recorded direction appear; legacy balls are
   * skipped exactly as in summarizeDirections.
   */
  function directedShots(state) {
    var byId = {};
    zones().forEach(function (z) { byId[z.id] = z; });
    var out = [];
    ((state && state.balls) || []).forEach(function (b) {
      var zoneId = ballZone(b);
      if (!zoneId || !b.strikerId) return;
      out.push({ playerId: b.strikerId, zoneId: zoneId, label: byId[zoneId].label,
        angle: byId[zoneId].angle, runs: ballBatterRuns(b) });
    });
    return out;
  }

  var api = { zones: zones, isValidZone: isValidZone, zoneLabel: zoneLabel,
    summarizeDirections: summarizeDirections, lastShot: lastShot,
    directedShots: directedShots,
    shotDirectionHTML: shotDirectionHTML };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.ShotDirection = api;
})(typeof window !== 'undefined' ? window : globalThis);
