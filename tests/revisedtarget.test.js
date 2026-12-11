/* revisedtarget.test.js — Rain revised-target calculator
 * (FR-SCO-30…32, v9.19.0): resource model, pre-chase and mid-chase
 * revisions, par scores, replay/undo integration, result margins
 * against a revised target, DLS-style NRR, UI wiring. */
'use strict';
const fs = require('fs');
const path = require('path');

function makeStorage() {
  const map = new Map();
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k),
    key: i => { const keys = [...map.keys()]; return i < keys.length ? keys[i] : null; },
    get length() { return map.size; },
    _map: map
  };
}
global.localStorage = makeStorage();
global.sessionStorage = makeStorage();

const R = require('../public/js/revisedtarget.js');
const Scoring = require('../public/js/scoring.js');
const Points = require('../public/js/points.js');
const Commentary = require('../public/js/commentary.js');
const Storage = require('../public/js/storage.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok - ' + name); }
  catch (e) { failed++; console.log('  FAIL - ' + name + ': ' + e.message); }
}
function ok(cond, msg) { if (!cond) throw new Error(msg || 'expected truthy'); }
function eq(a, b, msg) { if (a !== b) throw new Error((msg || 'eq') + ': ' + JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }
function near(a, b, eps, msg) { if (Math.abs(a - b) > (eps || 0.01)) throw new Error((msg || 'near') + ': ' + a + ' !~= ' + b); }
function has(hay, needle, msg) { ok(String(hay).indexOf(needle) !== -1, (msg || 'has') + ': missing ' + JSON.stringify(needle)); }

const FULL = 120; // 20 overs in balls
function rp(balls, wkts, method) {
  return R.resourcePercent({ ballsRemaining: balls, wicketsLost: wkts, maxWickets: 10, fullBalls: FULL, method: method || 'resource' });
}
const T1_FULL = { quotaBalls: 120, ballsFaced: 120, wicketsLost: 6, allOut: false };

/* ---------- resource model ---------- */
test('resource is 100% at the start and 0% with no balls or wickets left', () => {
  eq(rp(120, 0), 100);
  eq(rp(0, 0), 0);
  eq(rp(60, 10), 0);
  eq(rp(120, 0, 'proportional'), 100);
  eq(rp(0, 3, 'proportional'), 0);
});

test('resource falls as balls and wickets are used up', () => {
  ok(rp(90, 0) < rp(120, 0) && rp(60, 0) < rp(90, 0) && rp(30, 0) < rp(60, 0), 'balls monotonic');
  ok(rp(60, 5) < rp(60, 2) && rp(60, 2) < rp(60, 0), 'wickets monotonic');
  near(rp(60, 0), 55.48, 0.05, 'half the overs, all wickets in hand');
  near(rp(60, 5), 43.53, 0.05, 'half the overs, five down');
});

test('proportional resource ignores wickets', () => {
  eq(rp(60, 0, 'proportional'), 50);
  eq(rp(60, 7, 'proportional'), 50);
  eq(rp(30, 0, 'proportional'), 25);
});

test('unknown methods fall back to the resource model with its label', () => {
  eq(R.methodOf('dls'), 'resource');
  has(R.METHODS.resource.blurb, 'not official DLS');
  eq(R.methodLabel('resource'), 'Resource model (DLS-lite)');
  eq(R.methodLabel('proportional'), 'Proportional (run-rate)');
});

/* ---------- Team 1 resource ---------- */
test('Team 1 resource: full quota or all out uses everything', () => {
  eq(R.team1ResourceUsed(Object.assign({}, T1_FULL, { fullBalls: FULL, maxWickets: 10, method: 'resource' })), 100);
  eq(R.team1ResourceUsed({ quotaBalls: 120, ballsFaced: 84, wicketsLost: 10, allOut: true, fullBalls: FULL, maxWickets: 10, method: 'resource' }), 100);
});

test('Team 1 resource: an innings ended early keeps only what it used', () => {
  const used = R.team1ResourceUsed({ quotaBalls: 120, ballsFaced: 60, wicketsLost: 2, allOut: false, fullBalls: FULL, maxWickets: 10, method: 'resource' });
  near(used, 48.69, 0.05);
  const usedProp = R.team1ResourceUsed({ quotaBalls: 120, ballsFaced: 60, wicketsLost: 2, allOut: false, fullBalls: FULL, maxWickets: 10, method: 'proportional' });
  eq(usedProp, 50);
});

/* ---------- pre-chase revisions ---------- */
test('pre-chase: 180 in 20 overs, 10-over chase (resource target 100, proportional 91)', () => {
  const res = R.preChase({ team1Runs: 180, team1: T1_FULL, chaseBalls: 60, fullBalls: FULL, maxWickets: 10, method: 'resource' });
  ok(res.ok, res.error);
  eq(res.par, 99); eq(res.target, 100); eq(res.resource1, 100);
  const prop = R.preChase({ team1Runs: 180, team1: T1_FULL, chaseBalls: 60, fullBalls: FULL, maxWickets: 10, method: 'proportional' });
  eq(prop.par, 90); eq(prop.target, 91);
});

test('pre-chase: full-length chase after a full innings keeps the original target', () => {
  const res = R.preChase({ team1Runs: 180, team1: T1_FULL, chaseBalls: 120, fullBalls: FULL, maxWickets: 10, method: 'resource' });
  eq(res.target, 181);
});

test('pre-chase: Team 1 cut short with wickets in hand raises the target', () => {
  const res = R.preChase({ team1Runs: 100, team1: { quotaBalls: 120, ballsFaced: 60, wicketsLost: 2, allOut: false },
    chaseBalls: 120, fullBalls: FULL, maxWickets: 10, method: 'resource' });
  ok(res.ok, res.error);
  eq(res.par, 205); eq(res.target, 206);
});

test('pre-chase: validation and the 5-over minimum warning', () => {
  eq(R.preChase({ team1Runs: 100, team1: T1_FULL, chaseBalls: 0, fullBalls: FULL, maxWickets: 10 }).ok, false);
  eq(R.preChase({ team1Runs: 100, team1: T1_FULL, chaseBalls: 126, fullBalls: FULL, maxWickets: 10 }).ok, false);
  eq(R.preChase({ team1Runs: 100, team1: T1_FULL, chaseBalls: 60, fullBalls: 0, maxWickets: 10 }).ok, false);
  const short = R.preChase({ team1Runs: 100, team1: T1_FULL, chaseBalls: 24, fullBalls: FULL, maxWickets: 10, method: 'resource' });
  ok(short.ok); eq(short.warnings.length, 1); has(short.warnings[0], '5-over minimum');
  const five = R.preChase({ team1Runs: 100, team1: T1_FULL, chaseBalls: 30, fullBalls: FULL, maxWickets: 10, method: 'resource' });
  eq(five.warnings.length, 0);
});

/* ---------- mid-chase revisions ---------- */
test('mid-chase: rain at 80/2 after 10 overs, match cut to 15 overs', () => {
  const calc = R.midChase({ team1Runs: 180, resource1: 100, resource2Total: 100,
    ballsRemainingBefore: 60, ballsRemainingAfter: 30, wicketsLost: 2, ballsBowled: 60,
    fullBalls: FULL, maxWickets: 10, method: 'resource' });
  ok(calc.ok, calc.error);
  near(calc.resourceLost, 22.84, 0.05);
  eq(calc.par, 138); eq(calc.target, 139);
  eq(calc.parNow, 87, 'par now: 80 is behind by 7');
  eq(calc.totalBalls, 90);
});

test('mid-chase: proportional method scales by overs only', () => {
  const calc = R.midChase({ team1Runs: 180, resource1: 100, resource2Total: 100,
    ballsRemainingBefore: 60, ballsRemainingAfter: 30, wicketsLost: 8, ballsBowled: 60,
    fullBalls: FULL, maxWickets: 10, method: 'proportional' });
  ok(calc.ok, calc.error);
  eq(calc.resourceLost, 25); eq(calc.par, 135); eq(calc.target, 136); eq(calc.parNow, 90);
});

test('mid-chase: successive revisions keep lowering the target', () => {
  const first = R.midChase({ team1Runs: 180, resource1: 100, resource2Total: 100,
    ballsRemainingBefore: 60, ballsRemainingAfter: 30, wicketsLost: 2, ballsBowled: 60,
    fullBalls: FULL, maxWickets: 10, method: 'resource' });
  const second = R.midChase({ team1Runs: 180, resource1: 100, resource2Total: first.resource2,
    ballsRemainingBefore: 30, ballsRemainingAfter: 12, wicketsLost: 3, ballsBowled: 78,
    fullBalls: FULL, maxWickets: 10, method: 'resource' });
  ok(second.ok, second.error);
  ok(second.target < first.target, 'second target lower');
  eq(second.totalBalls, 90);
});

test('mid-chase: a revision must actually shorten the chase', () => {
  const base = { team1Runs: 180, resource1: 100, resource2Total: 100, ballsRemainingBefore: 60,
    wicketsLost: 2, ballsBowled: 60, fullBalls: FULL, maxWickets: 10, method: 'resource' };
  eq(R.midChase(Object.assign({}, base, { ballsRemainingAfter: 60 })).ok, false);
  eq(R.midChase(Object.assign({}, base, { ballsRemainingAfter: 66 })).ok, false);
  eq(R.midChase(Object.assign({}, base, { ballsRemainingAfter: -6 })).ok, false);
  ok(R.midChase(Object.assign({}, base, { ballsRemainingAfter: 0 })).ok, 'zero remaining ends the innings');
});

/* ---------- par scores and outcomes ---------- */
test('par score now tracks the chase standing', () => {
  const base = { team1Runs: 180, resource1: 100, resource2Total: 100, maxWickets: 10, fullBalls: FULL, method: 'resource' };
  eq(R.parScoreNow(Object.assign({}, base, { ballsRemaining: 120, wicketsLost: 0 })), 0);
  eq(R.parScoreNow(Object.assign({}, base, { ballsRemaining: 0, wicketsLost: 4 })), 180);
  const behind = R.chaseStanding(Object.assign({}, base, { ballsRemaining: 60, wicketsLost: 0, runs: 80 }));
  eq(behind.parNow, 80, 'half the resource used at 10 overs, no wickets down');
  eq(behind.state, 'level');
  const ahead = R.chaseStanding(Object.assign({}, base, { ballsRemaining: 60, wicketsLost: 5, runs: 110 }));
  eq(ahead.state, 'ahead'); ok(ahead.diff > 0);
  eq(R.parScoreNow({ team1Runs: 100, resource1: 0, resource2Total: 100, ballsRemaining: 60, wicketsLost: 0, maxWickets: 10, fullBalls: FULL }), null);
});

test('outcome against a target: win / tie at par / loss', () => {
  eq(R.outcomeAgainstTarget(100, 100), 'win');
  eq(R.outcomeAgainstTarget(99, 100), 'tie');
  eq(R.outcomeAgainstTarget(98, 100), 'loss');
  eq(R.outcomeAgainstTarget(50, null), null);
});

test('snapshots accumulate revision history', () => {
  const pre = R.preChase({ team1Runs: 180, team1: T1_FULL, chaseBalls: 90, fullBalls: FULL, maxWickets: 10, method: 'resource' });
  const snap = R.snapshotPreChase(pre, { team1Runs: 180, fullBalls: FULL, maxWickets: 10 });
  eq(snap.originalTarget, 181); eq(snap.revisedOvers, 15); eq(snap.history.length, 1);
  eq(snap.history[0].appliedAt, 'innings-break');
  const mid = R.midChase({ team1Runs: 180, resource1: snap.team1Resource, resource2Total: snap.resource2,
    ballsRemainingBefore: 60, ballsRemainingAfter: 30, wicketsLost: 1, ballsBowled: 30,
    fullBalls: FULL, maxWickets: 10, method: 'resource' });
  const snap2 = R.snapshotMidChase(mid, snap, { team1Runs: 180, ballsBowled: 30, wicketsLost: 1,
    ballsRemainingBefore: 60, ballsRemainingAfter: 30, fullBalls: FULL, maxWickets: 10 });
  eq(snap2.history.length, 2);
  eq(snap2.target, mid.target); eq(snap2.originalTarget, 181);
  has(R.summaryLine(snap2), 'Revised target ' + mid.target);
  has(R.summaryLine(snap2), 'originally 181 in 20 overs');
});

/* ---------- scoring-engine integration ---------- */
const XI = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9', 'p10', 'p11'];
const NAMES = {}; XI.forEach(id => { NAMES[id] = id.toUpperCase(); });
const SETTINGS = { oversPerInnings: 20, playersPerTeam: 11, widePenaltyRuns: 1, noBallPenaltyRuns: 1,
  freeHitEnabled: true, boundaryFourRuns: 4, boundarySixRuns: 6, maxOversPerBowlerMode: 'off' };

// 2 runs off every ball: striker never changes ends; bowlers alternate overs.
function twoRunBalls(n) {
  const balls = [];
  for (let i = 0; i < n; i++) {
    balls.push({ batRuns: 2, extraType: null, extraRuns: 0, wicket: null,
      bowlerId: Math.floor(i / 6) % 2 === 0 ? 'p10' : 'p11', strikerId: 'p1', nonStrikerId: 'p2' });
  }
  return balls;
}
function chaseMeta(over) {
  return Object.assign({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: XI, bowlingXI: XI,
    openingStrikerId: 'p1', openingNonStrikerId: 'p2', openingBowlerId: 'p10',
    target: 181, balls: [] }, over || {});
}
function replayMeta(meta) {
  return Scoring.replay(Scoring.configForInnings(meta, SETTINGS, NAMES), meta.balls);
}

test('replay: a revision ends the innings when the new target is already passed', () => {
  const meta = chaseMeta({ target: 90, originalTarget: 181, originalOversLimit: null,
    oversLimit: 15, revisedTargetBase: null,
    revisedTarget: { method: 'resource', par: 89, target: 90, revisedOvers: 15, originalOvers: 20, originalTarget: 181 },
    balls: twoRunBalls(50).concat([{ type: 'revision', target: 90, oversLimit: 15,
      revisedTarget: { method: 'resource', par: 89, target: 90, revisedOvers: 15, originalOvers: 20, originalTarget: 181 } }]) });
  const st = replayMeta(meta);
  const s = Scoring.summary(st);
  eq(s.runs, 100); eq(s.inningsEnded, true); eq(s.endReason, 'target');
  eq(s.target, 90); eq(s.oversQuota, 15);
  ok(s.revisedTarget && s.revisedTarget.par === 89);
  eq(st.replayErrors.length, 0, 'no replay errors: earlier balls are not re-judged');
});

test('replay: play continues under the revised target and ends on reaching it', () => {
  const balls = twoRunBalls(50)
    .concat([{ type: 'revision', target: 110, oversLimit: 15, revisedTarget: { method: 'resource', par: 109, target: 110, revisedOvers: 15, originalOvers: 20, originalTarget: 181 } }])
    .concat(twoRunBalls(5).map((b, i) => Object.assign({}, b, { bowlerId: i < 4 ? 'p10' : 'p11' })));
  const meta = chaseMeta({ target: 110, originalTarget: 181, originalOversLimit: null, oversLimit: 15, balls });
  const s = Scoring.summary(replayMeta(meta));
  eq(s.runs, 110); eq(s.inningsEnded, true); eq(s.endReason, 'target');
  eq(s.ballsRemaining, 35);
});

test('replay: a revision with no balls remaining ends the innings on overs', () => {
  const balls = twoRunBalls(30).concat([{ type: 'revision', target: 150, oversLimit: 5, revisedTarget: null }]);
  const meta = chaseMeta({ target: 150, originalTarget: 181, originalOversLimit: null, oversLimit: 5, balls });
  const s = Scoring.summary(replayMeta(meta));
  eq(s.inningsEnded, true); eq(s.endReason, 'overs'); eq(s.runs, 60);
});

test('replay: legacy innings without revision fields replay unchanged', () => {
  const s = Scoring.summary(replayMeta(chaseMeta({ balls: twoRunBalls(12) })));
  eq(s.runs, 24); eq(s.target, 181); eq(s.revisedTarget, null); eq(s.inningsEnded, false);
});

test('validateRevision rejects revisions after the innings ends', () => {
  const st = replayMeta(chaseMeta({ balls: twoRunBalls(50).concat([{ type: 'revision', target: 90, oversLimit: 15 }]),
    target: 90, originalTarget: 181, originalOversLimit: null, oversLimit: 15 }));
  eq(Scoring.validateRevision(st, { target: 80, oversLimit: 10 }).ok, false);
  const live = replayMeta(chaseMeta({ balls: twoRunBalls(6) }));
  eq(Scoring.validateRevision(live, { target: 0, oversLimit: 10 }).ok, false);
  eq(Scoring.validateRevision(live, { target: 150, oversLimit: 15 }).ok, true);
});

/* ---------- result computation ---------- */
function inn(runs, wickets, legalBalls, oversQuota) {
  return { runs, wickets, legalBalls, oversQuota, allOut: wickets >= 10 };
}
const META = { team1Id: 'A', team2Id: 'B', team1Name: 'Alpha', team2Name: 'Beta', maxWickets: 10 };

test('result: revised chase win by wickets with the revised label', () => {
  const r = Scoring.computeResult(inn(180, 6, 120, 20), inn(100, 3, 48, 10),
    Object.assign({}, META, { target: 100, revised: true }));
  eq(r.type, 'win'); eq(r.winnerTeamId, 'B'); eq(r.marginType, 'wickets'); eq(r.margin, 7);
  eq(r.ballsRemaining, 12); has(r.text, '(revised target)');
});

test('result: finishing on par ties a revised match', () => {
  const r = Scoring.computeResult(inn(180, 6, 120, 20), inn(99, 8, 60, 10),
    Object.assign({}, META, { target: 100, revised: true }));
  eq(r.type, 'tie'); eq(r.par, 99); has(r.text, 'Match tied');
});

test('result: Team 1 margin is measured from par, not their raw total', () => {
  const r = Scoring.computeResult(inn(180, 6, 120, 20), inn(90, 10, 54, 10),
    Object.assign({}, META, { target: 100, revised: true }));
  eq(r.type, 'win'); eq(r.winnerTeamId, 'A'); eq(r.margin, 9);
  has(r.text, 'Alpha won by 9 runs (revised target)');
});

test('result: unrevised matches compute exactly as before', () => {
  const win = Scoring.computeResult(inn(180, 6, 120, 20), inn(181, 4, 110, 20), META);
  eq(win.winnerTeamId, 'B'); eq(win.margin, 6); ok(win.text.indexOf('revised') === -1);
  const loss = Scoring.computeResult(inn(180, 6, 120, 20), inn(150, 10, 100, 20), META);
  eq(loss.margin, 30);
  eq(Scoring.computeResult(inn(180, 6, 120, 20), inn(180, 9, 120, 20), META).type, 'tie');
});

/* ---------- NRR treatment ---------- */
test('NRR: Team 1 is credited with par over the revised quota', () => {
  const teams = [{ id: 'A', name: 'Alpha' }, { id: 'B', name: 'Beta' }];
  const matches = [{ id: 'm1', teamAId: 'A', teamBId: 'B', status: 'completed',
    result: { type: 'win', winnerTeamId: 'B', innings: [
      { teamId: 'A', runs: 180, wickets: 6, legalBalls: 120, allOut: false, oversQuota: 20, nrrRuns: 99, nrrOversQuota: 10 },
      { teamId: 'B', runs: 100, wickets: 3, legalBalls: 48, allOut: false, oversQuota: 10, target: 100, revisedTarget: true }
    ] } }];
  const table = Points.computePointsTable(teams, matches, {});
  const a = table.filter(r => r.teamId === 'A')[0];
  const b = table.filter(r => r.teamId === 'B')[0];
  near(b.NRR, 100 / 8 - 99 / 10, 1e-9, 'Beta NRR uses par for Alpha');
  near(a.NRR, -b.NRR, 1e-9);
  eq(Points.nrrRunsOf(matches[0].result.innings[0]), 99);
  eq(Points.adjustedBalls(matches[0].result.innings[0]), 60);
});

test('NRR: matches without nrr fields are unchanged', () => {
  const innA = { teamId: 'A', runs: 180, wickets: 10, legalBalls: 100, allOut: true, oversQuota: 20 };
  eq(Points.adjustedBalls(innA), 120, 'all out still charges the full quota');
  eq(Points.nrrRunsOf(innA), 180);
});

/* ---------- storage ops: apply / undo / redo ---------- */
test('storage: revision applies, undoes and redoes with meta restored', () => {
  const score = { matchId: 'm1', status: 'live', currentInnings: 1, innings: [
    { battingTeamId: 'A', balls: [] },
    { battingTeamId: 'B', target: 181, balls: [{ batRuns: 2 }, { batRuns: 1 }] }
  ] };
  const rev = { target: 139, oversLimit: 15, at: '2026-12-10T10:00:00Z',
    revisedTarget: { method: 'resource', par: 138, target: 139 } };
  const applied = Storage.scoreOps.applyTargetRevision(score, [{ kind: 'ball' }], rev);
  ok(applied.ok);
  eq(applied.newRedo.length, 0, 'revision clears the redo stack');
  const inn2 = applied.newScore.innings[1];
  eq(inn2.target, 139); eq(inn2.oversLimit, 15); eq(inn2.originalTarget, 181);
  eq(inn2.balls.length, 3); eq(inn2.balls[2].type, 'revision');
  eq(Storage.ballCount(applied.newScore), 2, 'revision events are not balls');

  const undone = Storage.scoreOps.applyUndo(applied.newScore, applied.newRedo, 'live');
  ok(undone.ok); eq(undone.undoneRevision, true);
  const inn2u = undone.newScore.innings[1];
  eq(inn2u.target, 181); eq(inn2u.oversLimit, undefined); eq(inn2u.revisedTarget, undefined);
  eq(inn2u.balls.length, 2);

  const redone = Storage.scoreOps.applyRedo(undone.newScore, undone.newRedo, 'live');
  ok(redone.ok); eq(redone.redoneRevision, true);
  eq(redone.newScore.innings[1].target, 139);
  eq(redone.newScore.innings[1].oversLimit, 15);
});

test('storage: a second revision undoes back to the first', () => {
  const score = { matchId: 'm1', status: 'live', currentInnings: 1, innings: [
    { battingTeamId: 'A', balls: [] }, { battingTeamId: 'B', target: 181, balls: [{ batRuns: 1 }] }
  ] };
  const a1 = Storage.scoreOps.applyTargetRevision(score, [], { target: 150, oversLimit: 17, revisedTarget: { par: 149, target: 150 } });
  const a2 = Storage.scoreOps.applyTargetRevision(a1.newScore, [], { target: 130, oversLimit: 14, revisedTarget: { par: 129, target: 130 } });
  eq(a2.newScore.innings[1].originalTarget, 181, 'original target stays the pre-revision one');
  const undone = Storage.scoreOps.applyUndo(a2.newScore, a2.newRedo, 'live');
  eq(undone.newScore.innings[1].target, 150);
  eq(undone.newScore.innings[1].oversLimit, 17);
  eq(undone.newScore.innings[1].revisedTarget.par, 149);
});

/* ---------- commentary ---------- */
test('commentary: a revision produces a rain line and later overs use the new target', () => {
  const balls = twoRunBalls(12)
    .concat([{ type: 'revision', target: 150, oversLimit: 15, revisedTarget: { par: 149, target: 150, revisedOvers: 15 } }])
    .concat(twoRunBalls(6).map(b => Object.assign({}, b, { bowlerId: 'p10' })));
  const meta = chaseMeta({ target: 150, originalTarget: 181, originalOversLimit: null, oversLimit: 15, balls });
  const st = replayMeta(meta);
  const entries = Commentary.commentaryEntries(st, NAMES, { teamName: 'Beta' });
  const revs = entries.filter(e => e.type === 'revision');
  eq(revs.length, 1);
  has(revs[0].text, 'Rain revision — target now 150 in 15 overs (par 149)');
  has(revs[0].text, 'Beta are 24/0 (2.0 ov)');
  const overEnds = entries.filter(e => e.type === 'overEnd');
  has(overEnds[overEnds.length - 1].text, 'Need 114 off 72 balls', 'chase line uses the revised target');
});

/* ---------- UI wiring ---------- */
test('UI wiring: script order, hooks and token-only styles', () => {
  const root = path.join(__dirname, '..');
  const index = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  ok(index.indexOf('js/revisedtarget.js') > index.indexOf('js/scoring.js'), 'revisedtarget loads after scoring');
  ok(index.indexOf('js/revisedtarget.js') < index.indexOf('js/app.js'), 'revisedtarget loads before app');
  const app = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf8');
  has(app, 'id="btn-rain"'); has(app, 'id="rain-enabled"'); has(app, 'applyTargetRevision');
  has(app, 'buildRainRevision'); has(app, 'rainContext');
  const backend = fs.readFileSync(path.join(root, 'public/js/backend.js'), 'utf8');
  has(backend, 'applyTargetRevision');
  const css = fs.readFileSync(path.join(root, 'public/css/styles.css'), 'utf8');
  const rainCss = css.slice(css.indexOf('.commentary-line.commentary-revision'), css.indexOf('.rain-card') + 60);
  ok(rainCss.indexOf('#') === -1, 'rain styles use design tokens only: ' + rainCss);
  has(css, '.rain-line'); has(css, '.commentary-revision');
  const pdf = fs.readFileSync(path.join(root, 'public/js/pdf.js'), 'utf8');
  has(pdf, '(revised, par ');
});

test('version, docs and test script are bumped together', () => {
  const root = path.join(__dirname, '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  eq(pkg.version, '9.30.0');
  has(pkg.scripts.test, 'tests/revisedtarget.test.js');
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  has(readme, "**What's new in v9.19.0:**");
  has(readme, 'Rain revised-target calculator');
  const srs = fs.readFileSync(path.join(root, 'docs/SRS.md'), 'utf8');
  has(srs, 'FR-SCO-30'); has(srs, 'FR-SCO-32');
  has(srs, '| Document version | 2.29.0 |');
  has(srs, 'v9.19.0');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
