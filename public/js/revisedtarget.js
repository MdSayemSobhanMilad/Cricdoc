/*
 * revisedtarget.js — Rain revised-target calculator (v9.19.0,
 * FR-SCO-30…32). Pure, Node-testable, no DOM access except the small
 * HTML helpers at the bottom (names escaped by the caller contract:
 * helpers take already-safe numbers/strings from the app).
 *
 * Two transparent methods, always labelled in the UI:
 *
 *  - 'resource' (default, "DLS-lite"): each side's scoring resource
 *    depends on overs remaining AND wickets in hand:
 *        R(ballsLeft, wicketsLost) =
 *          100 * (ballsLeft / fullBalls)^0.85
 *              * (wicketsInHand / maxWickets)^0.35
 *    R = 100% at the start of a full innings, 0% with no balls or no
 *    wickets left, and it falls monotonically as balls or wickets are
 *    used up — the same shape as the official DLS tables, in one
 *    auditable formula. This is CricMan's own model, NOT official
 *    DLS, and the UI says so wherever a revised target is shown.
 *
 *  - 'proportional': resource is overs only (wickets ignored):
 *        R(ballsLeft) = 100 * ballsLeft / fullBalls
 *    i.e. the target scales with the run rate Team 1 achieved.
 *
 * In both methods: parExact = team1Runs * R2 / R1, the par score
 * (tie score) is floor(parExact), and the target to win is par + 1.
 * R1 is the resource Team 1 actually used: a side bowled out or
 * batting its full quota used all of its starting resource; a side
 * whose innings was ended early (rain) with wickets in hand keeps
 * only the resource it consumed, so the chase target rises
 * accordingly — the standard DLS behaviour.
 *
 * Mid-chase revisions work by resource lost: resource2Total starts
 * as the chase's starting resource; each interruption subtracts
 * R(ballsLeftBefore, wickets) - R(ballsLeftAfter, wickets). The par
 * score "now" (tie score if no more play is possible) is
 * floor(team1Runs * (resource2Total - R(ballsLeftNow, wickets)) / R1).
 *
 * A revisedTarget snapshot stored on the innings-2 meta carries
 * everything later revisions and par displays need:
 *   { method, team1Runs, team1Resource, resource2, fullBalls,
 *     maxWickets, originalOvers, originalTarget, revisedOvers,
 *     par, target, appliedAt, history: [ {appliedAt, ballsBowled,
 *     wicketsLost, ballsRemainingBefore, ballsRemainingAfter,
 *     resourceLost, par, target} ... ] }
 * Legacy innings have no such field and load unchanged.
 */
(function (global) {
  'use strict';

  var METHODS = {
    resource: { id: 'resource', label: 'Resource model (DLS-lite)',
      blurb: 'Overs remaining + wickets in hand (CricMan resource model — not official DLS).' },
    proportional: { id: 'proportional', label: 'Proportional (run-rate)',
      blurb: 'Target scales with overs only; wickets ignored.' }
  };
  var MIN_OVERS_FOR_RESULT = 5; // usual minimum; advisory only

  function methodOf(method) {
    return METHODS[method] ? method : 'resource';
  }
  function methodLabel(method) { return METHODS[methodOf(method)].label; }

  function num(x, fallback) {
    var n = Number(x);
    return isFinite(n) ? n : (fallback || 0);
  }

  // Resource remaining, as a percentage (0..100) of a full innings.
  // opts: { ballsRemaining, wicketsLost, maxWickets, fullBalls, method }
  function resourcePercent(opts) {
    opts = opts || {};
    var fullBalls = num(opts.fullBalls);
    var ballsLeft = num(opts.ballsRemaining);
    var maxW = num(opts.maxWickets, 10) || 10;
    var wktsLost = num(opts.wicketsLost);
    if (fullBalls <= 0 || ballsLeft <= 0) return 0;
    var wicketsInHand = maxW - wktsLost;
    if (wicketsInHand <= 0) return 0;
    var ballFrac = Math.min(1, ballsLeft / fullBalls);
    if (methodOf(opts.method) === 'proportional') return 100 * ballFrac;
    return 100 * Math.pow(ballFrac, 0.85) * Math.pow(wicketsInHand / maxW, 0.35);
  }

  // Resource Team 1 used, given how their innings ended.
  // opts: { quotaBalls, ballsFaced, wicketsLost, allOut, maxWickets,
  //         fullBalls, method }
  // All out or full quota faced -> all of the starting resource.
  // Ended early with wickets in hand -> starting resource minus the
  // resource still unused when the innings stopped.
  function team1ResourceUsed(opts) {
    opts = opts || {};
    var quota = num(opts.quotaBalls) || num(opts.fullBalls);
    var start = resourcePercent({ ballsRemaining: quota, wicketsLost: 0,
      maxWickets: opts.maxWickets, fullBalls: opts.fullBalls, method: opts.method });
    var faced = num(opts.ballsFaced);
    if (opts.allOut || faced >= quota) return start;
    var unused = resourcePercent({ ballsRemaining: quota - faced,
      wicketsLost: opts.wicketsLost, maxWickets: opts.maxWickets,
      fullBalls: opts.fullBalls, method: opts.method });
    return Math.max(0, start - unused);
  }

  function parFromResources(team1Runs, resource1, resource2) {
    if (!(resource1 > 0)) return null;
    var parExact = num(team1Runs) * num(resource2) / resource1;
    var par = Math.floor(parExact);
    return { parExact: parExact, par: par, target: par + 1 };
  }

  function oversLabel(balls) {
    balls = Math.max(0, Math.round(num(balls)));
    return Math.floor(balls / 6) + '.' + (balls % 6);
  }
  function oversWholeLabel(balls) {
    balls = num(balls);
    return balls % 6 === 0 ? String(balls / 6) : oversLabel(balls);
  }

  function warningsFor(chaseBalls) {
    var w = [];
    if (chaseBalls > 0 && chaseBalls < MIN_OVERS_FOR_RESULT * 6) {
      w.push('Below the usual ' + MIN_OVERS_FOR_RESULT + '-over minimum for a result — the organizer decides whether the match counts.');
    }
    return w;
  }

  /*
   * preChase(opts) — rain between innings (or before the chase):
   *   { team1Runs, team1: {quotaBalls, ballsFaced, wicketsLost, allOut},
   *     chaseBalls, fullBalls, maxWickets, method }
   * Returns { ok, error?, method, resource1, resource2, parExact, par,
   *           target, chaseBalls, warnings }.
   */
  function preChase(opts) {
    opts = opts || {};
    var method = methodOf(opts.method);
    var fullBalls = num(opts.fullBalls);
    var chaseBalls = Math.round(num(opts.chaseBalls));
    if (fullBalls <= 0) return { ok: false, error: 'This match has no overs limit to revise.' };
    if (chaseBalls < 1) return { ok: false, error: 'The chase needs at least 1 ball.' };
    if (chaseBalls > fullBalls) return { ok: false, error: 'The revised chase cannot be longer than the full innings (' + oversWholeLabel(fullBalls) + ' overs).' };
    var t1 = opts.team1 || {};
    var resource1 = team1ResourceUsed({ quotaBalls: t1.quotaBalls, ballsFaced: t1.ballsFaced,
      wicketsLost: t1.wicketsLost, allOut: t1.allOut, maxWickets: opts.maxWickets,
      fullBalls: fullBalls, method: method });
    var resource2 = resourcePercent({ ballsRemaining: chaseBalls, wicketsLost: 0,
      maxWickets: opts.maxWickets, fullBalls: fullBalls, method: method });
    var p = parFromResources(opts.team1Runs, resource1, resource2);
    if (!p) return { ok: false, error: 'Team 1 used no resource — no target can be set.' };
    return { ok: true, method: method, resource1: resource1, resource2: resource2,
      parExact: p.parExact, par: p.par, target: p.target, chaseBalls: chaseBalls,
      warnings: warningsFor(chaseBalls) };
  }

  /*
   * midChase(opts) — rain during the chase:
   *   { team1Runs, resource1, resource2Total (resource available to
   *     Team 2 before this interruption), ballsRemainingBefore,
   *     ballsRemainingAfter, wicketsLost, ballsBowled, fullBalls,
   *     maxWickets, method }
   * Returns { ok, error?, resourceLost, resource2, parExact, par,
   *           target, parNow, totalBalls (bowled + remaining after),
   *           warnings }.
   */
  function midChase(opts) {
    opts = opts || {};
    var method = methodOf(opts.method);
    var fullBalls = num(opts.fullBalls);
    var before = Math.round(num(opts.ballsRemainingBefore));
    var after = Math.round(num(opts.ballsRemainingAfter));
    if (fullBalls <= 0) return { ok: false, error: 'This match has no overs limit to revise.' };
    if (after < 0) return { ok: false, error: 'Overs remaining cannot be negative.' };
    if (after >= before) return { ok: false, error: 'A revision must leave fewer balls than remain now (' + before + ' balls).' };
    var resource1 = num(opts.resource1);
    var resource2Before = num(opts.resource2Total);
    if (!(resource1 > 0) || !(resource2Before > 0)) return { ok: false, error: 'Resource figures are missing — no target can be set.' };
    var rBefore = resourcePercent({ ballsRemaining: before, wicketsLost: opts.wicketsLost,
      maxWickets: opts.maxWickets, fullBalls: fullBalls, method: method });
    var rAfter = resourcePercent({ ballsRemaining: after, wicketsLost: opts.wicketsLost,
      maxWickets: opts.maxWickets, fullBalls: fullBalls, method: method });
    var lost = Math.max(0, rBefore - rAfter);
    var resource2 = Math.max(0, resource2Before - lost);
    var p = parFromResources(opts.team1Runs, resource1, resource2);
    if (!p) return { ok: false, error: 'No target can be set from these figures.' };
    var totalBalls = Math.round(num(opts.ballsBowled)) + after;
    return { ok: true, method: method, resourceLost: lost, resource2: resource2,
      parExact: p.parExact, par: p.par, target: p.target,
      parNow: parScoreNow({ team1Runs: opts.team1Runs, resource1: resource1,
        resource2Total: resource2, ballsRemaining: after,
        wicketsLost: opts.wicketsLost, maxWickets: opts.maxWickets,
        fullBalls: fullBalls, method: method }),
      totalBalls: totalBalls, warnings: warningsFor(totalBalls) };
  }

  /*
   * parScoreNow(opts) — the tie score if no more play is possible:
   *   { team1Runs, resource1, resource2Total, ballsRemaining,
   *     wicketsLost, maxWickets, fullBalls, method }
   * Returns an integer score, or null when resources are missing.
   */
  function parScoreNow(opts) {
    opts = opts || {};
    var resource1 = num(opts.resource1);
    if (!(resource1 > 0)) return null;
    var remaining = resourcePercent({ ballsRemaining: opts.ballsRemaining,
      wicketsLost: opts.wicketsLost, maxWickets: opts.maxWickets,
      fullBalls: opts.fullBalls, method: opts.method });
    var used = Math.max(0, num(opts.resource2Total) - remaining);
    return Math.floor(num(opts.team1Runs) * used / resource1);
  }

  // Where the chase stands against par right now.
  // Returns { parNow, diff, state: 'ahead'|'level'|'behind' } or null.
  function chaseStanding(opts) {
    var parNow = parScoreNow(opts);
    if (parNow == null) return null;
    var diff = num(opts.runs) - parNow;
    return { parNow: parNow, diff: diff,
      state: diff > 0 ? 'ahead' : (diff === 0 ? 'level' : 'behind') };
  }

  // Outcome if the match ended at this score against a target:
  // 'win' | 'tie' | 'loss' from the chasing side's view.
  function outcomeAgainstTarget(runs, target) {
    if (target == null) return null;
    if (runs >= target) return 'win';
    if (runs === target - 1) return 'tie';
    return 'loss';
  }

  // Build the stored snapshot for a pre-chase revision.
  function snapshotPreChase(calc, opts) {
    opts = opts || {};
    return {
      method: calc.method, team1Runs: num(opts.team1Runs),
      team1Resource: calc.resource1, resource2: calc.resource2,
      fullBalls: num(opts.fullBalls), maxWickets: num(opts.maxWickets, 10) || 10,
      originalOvers: num(opts.fullBalls) / 6, originalTarget: num(opts.team1Runs) + 1,
      revisedOvers: calc.chaseBalls / 6, par: calc.par, target: calc.target,
      appliedAt: 'innings-break',
      history: [{ appliedAt: 'innings-break', ballsBowled: 0, wicketsLost: 0,
        ballsRemainingBefore: num(opts.fullBalls), ballsRemainingAfter: calc.chaseBalls,
        resourceLost: Math.max(0, resourcePercent({ ballsRemaining: opts.fullBalls,
          wicketsLost: 0, maxWickets: opts.maxWickets, fullBalls: opts.fullBalls,
          method: calc.method }) - calc.resource2),
        par: calc.par, target: calc.target }]
    };
  }

  // Build the updated snapshot for a mid-chase revision (prev may be
  // null when the chase started unrevised).
  function snapshotMidChase(calc, prev, opts) {
    opts = opts || {};
    var base = prev || {
      method: calc.method, team1Runs: num(opts.team1Runs),
      team1Resource: num(opts.resource1), resource2: num(opts.resource2Total),
      fullBalls: num(opts.fullBalls), maxWickets: num(opts.maxWickets, 10) || 10,
      originalOvers: num(opts.fullBalls) / 6, originalTarget: num(opts.team1Runs) + 1,
      history: []
    };
    var snap = JSON.parse(JSON.stringify(base));
    snap.method = calc.method;
    snap.resource2 = calc.resource2;
    snap.revisedOvers = calc.totalBalls / 6;
    snap.par = calc.par;
    snap.target = calc.target;
    snap.appliedAt = 'mid-chase';
    snap.history = (snap.history || []).concat([{ appliedAt: 'mid-chase',
      ballsBowled: Math.round(num(opts.ballsBowled)), wicketsLost: num(opts.wicketsLost),
      ballsRemainingBefore: Math.round(num(opts.ballsRemainingBefore)),
      ballsRemainingAfter: Math.round(num(opts.ballsRemainingAfter)),
      resourceLost: calc.resourceLost, par: calc.par, target: calc.target }]);
    return snap;
  }

  // Resource figures for a chase that has not been revised yet (the
  // starting point for a first mid-chase revision).
  function unrevisedResources(opts) {
    opts = opts || {};
    var method = methodOf(opts.method);
    var resource1 = team1ResourceUsed({ quotaBalls: (opts.team1 || {}).quotaBalls,
      ballsFaced: (opts.team1 || {}).ballsFaced, wicketsLost: (opts.team1 || {}).wicketsLost,
      allOut: (opts.team1 || {}).allOut, maxWickets: opts.maxWickets,
      fullBalls: opts.fullBalls, method: method });
    var resource2 = resourcePercent({ ballsRemaining: opts.fullBalls, wicketsLost: 0,
      maxWickets: opts.maxWickets, fullBalls: opts.fullBalls, method: method });
    return { method: method, resource1: resource1, resource2: resource2 };
  }

  function fmtPct(x) { return (Math.round(num(x) * 10) / 10).toFixed(1) + '%'; }

  // One-line summary of a stored snapshot, e.g. for scorecards/PDF.
  function summaryLine(snap) {
    if (!snap) return '';
    return 'Revised target ' + snap.target + ' in ' + oversWholeLabel(Math.round(snap.revisedOvers * 6)) +
      ' overs (par ' + snap.par + '; originally ' + snap.originalTarget + ' in ' +
      oversWholeLabel(Math.round(snap.originalOvers * 6)) + ' overs) · ' + methodLabel(snap.method);
  }

  // Live par line during a revised chase. summary: Scoring.summary().
  function parLine(snap, summary) {
    if (!snap || !summary) return '';
    var standing = chaseStanding({ team1Runs: snap.team1Runs, resource1: snap.team1Resource,
      resource2Total: snap.resource2, ballsRemaining: summary.ballsRemaining,
      wicketsLost: summary.wickets, runs: summary.runs, maxWickets: snap.maxWickets,
      fullBalls: snap.fullBalls, method: snap.method });
    if (!standing) return '';
    if (standing.state === 'ahead') return 'Par score now ' + standing.parNow + ' — ahead by ' + standing.diff;
    if (standing.state === 'level') return 'Par score now ' + standing.parNow + ' — level';
    return 'Par score now ' + standing.parNow + ' — behind by ' + (-standing.diff);
  }

  var api = { METHODS: METHODS, MIN_OVERS_FOR_RESULT: MIN_OVERS_FOR_RESULT,
    methodOf: methodOf, methodLabel: methodLabel,
    resourcePercent: resourcePercent, team1ResourceUsed: team1ResourceUsed,
    parFromResources: parFromResources, preChase: preChase, midChase: midChase,
    parScoreNow: parScoreNow, chaseStanding: chaseStanding,
    outcomeAgainstTarget: outcomeAgainstTarget,
    snapshotPreChase: snapshotPreChase, snapshotMidChase: snapshotMidChase,
    unrevisedResources: unrevisedResources,
    oversLabel: oversLabel, oversWholeLabel: oversWholeLabel,
    fmtPct: fmtPct, summaryLine: summaryLine, parLine: parLine };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.RevisedTarget = api;
})(typeof window !== 'undefined' ? window : globalThis);
