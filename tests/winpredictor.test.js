/*
 * tests/winpredictor.test.js — Node tests for
 * js/winpredictor.js: the live chase win-probability estimate
 * (resource model, momentum, tie share, terminal states),
 * first-innings projections, ball-by-ball history with rain
 * revisions, and the scorecard HTML block.
 * Run: node tests/winpredictor.test.js
 */
'use strict';

const Settings = require('../public/js/settings.js');
const Scoring = require('../public/js/scoring.js');
const Win = require('../public/js/winpredictor.js');
const RevisedTarget = require('../public/js/revisedtarget.js');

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
function between(v, lo, hi, msg) { ok(v >= lo && v <= hi, (msg || '') + ' expected ' + lo + '..' + hi + ' got ' + v); }

function chase(over) {
  return Win.chaseWinProbability(Object.assign(
    { target: 161, runs: 0, wickets: 0, legalBalls: 0, oversQuota: 20, maxWickets: 10 }, over || {}));
}

test('a fresh chase opens near 50% and the shares sum to 100', () => {
  const p = chase();
  ok(p.available);
  between(p.chaseWinPct, 45, 55, 'opening chase %');
  eq(Math.round((p.chaseWinPct + p.defendWinPct + p.tiePct) * 10) / 10, 100, 'shares sum');
  eq(p.runsNeeded, 161); eq(p.ballsRemaining, 120); eq(p.wicketsInHand, 10);
  eq(p.favourite, 'even');
});

test('an easy finish is a strong chase favourite', () => {
  const p = chase({ runs: 151, wickets: 5, legalBalls: 90 }); // 10 off 30, 5 wkts
  ok(p.chaseWinPct > 85, 'chase % ' + p.chaseWinPct);
  eq(p.favourite, 'chase'); eq(p.label, 'Strong favourites');
  ok(p.projectedScore > 160, 'projected past target');
});

test('a steep finish favours the defending side', () => {
  const p = chase({ runs: 131, wickets: 7, legalBalls: 108 }); // 30 off 12, 3 wkts
  ok(p.chaseWinPct < 35, 'chase % ' + p.chaseWinPct);
  eq(p.favourite, 'defend');
  ok(p.requiredRate > 14, 'required rate shown');
});

test('more wickets in hand always helps the chase', () => {
  const base = { runs: 100, legalBalls: 72 };
  const few = chase(Object.assign({}, base, { wickets: 8 }));
  const many = chase(Object.assign({}, base, { wickets: 2 }));
  ok(many.chaseWinPct > few.chaseWinPct, many.chaseWinPct + ' > ' + few.chaseWinPct);
});

test('fewer balls remaining always hurts the chase', () => {
  const base = { runs: 100, wickets: 3 };
  const early = chase(Object.assign({}, base, { legalBalls: 60 }));
  const late = chase(Object.assign({}, base, { legalBalls: 102 }));
  ok(early.chaseWinPct > late.chaseWinPct, early.chaseWinPct + ' > ' + late.chaseWinPct);
});

test('scoring more runs always helps the chase', () => {
  const base = { wickets: 3, legalBalls: 72 };
  const behind = chase(Object.assign({}, base, { runs: 80 }));
  const ahead = chase(Object.assign({}, base, { runs: 120 }));
  ok(ahead.chaseWinPct > behind.chaseWinPct);
});

test('momentum: a hot recent rate nudges the estimate up', () => {
  const base = { runs: 90, wickets: 3, legalBalls: 72 };
  const cold = chase(Object.assign({}, base, { recentRate: 3, recentBalls: 30 }));
  const hot = chase(Object.assign({}, base, { recentRate: 15, recentBalls: 30 }));
  ok(hot.chaseWinPct > cold.chaseWinPct, hot.chaseWinPct + ' > ' + cold.chaseWinPct);
  ok(hot.chaseWinPct - cold.chaseWinPct < 25, 'momentum stays a nudge, not the model');
});

test('terminal states are exact: target reached, fell short, tied on par', () => {
  const won = chase({ runs: 161, wickets: 4, legalBalls: 100 });
  eq(won.chaseWinPct, 100); eq(won.defendWinPct, 0);
  const lost = chase({ runs: 150, wickets: 10, legalBalls: 110 });
  eq(lost.defendWinPct, 100); eq(lost.chaseWinPct, 0);
  const tied = chase({ runs: 160, wickets: 6, legalBalls: 120 });
  eq(tied.tiePct, 100); eq(tied.favourite, 'tie');
  const ballsOut = chase({ runs: 140, wickets: 6, legalBalls: 120 });
  eq(ballsOut.defendWinPct, 100);
});

test('the tie share grows late with the scores close', () => {
  const early = chase({ runs: 20, wickets: 1, legalBalls: 24 });
  const late = chase({ runs: 155, wickets: 8, legalBalls: 114 }); // 6 off 6
  ok(late.tiePct > early.tiePct, late.tiePct + ' > ' + early.tiePct);
  ok(late.tiePct >= 1, 'tie visible late');
  between(late.chaseWinPct, 55, 90, '6 off 6 with 2 wkts');
});

test('unlimited overs and no target report unavailable, never guess', () => {
  eq(Win.chaseWinProbability({ target: 100, oversQuota: null }).available, false);
  eq(Win.chaseWinProbability({ target: null, oversQuota: 20 }).available, false);
  eq(Win.chaseWinProbability({ target: 100, oversQuota: null }).reason, 'unlimited-overs');
});

test('super-over chase maths works (6 balls, 2 wickets)', () => {
  const start = Win.chaseWinProbability({ target: 13, runs: 0, wickets: 0, legalBalls: 0, oversQuota: 1, maxWickets: 2 });
  between(start.chaseWinPct, 40, 60, 'super over opens even');
  const easy = Win.chaseWinProbability({ target: 13, runs: 12, wickets: 0, legalBalls: 3, oversQuota: 1, maxWickets: 2 });
  ok(easy.chaseWinPct > 80, '1 off 3: ' + easy.chaseWinPct);
  const hard = Win.chaseWinProbability({ target: 13, runs: 2, wickets: 1, legalBalls: 4, oversQuota: 1, maxWickets: 2 });
  ok(hard.chaseWinPct < 25, '11 off 2: ' + hard.chaseWinPct);
});

test('resource remaining falls with balls and wickets', () => {
  eq(Win.resourceRemaining(120, 120, 10, 10), 1);
  eq(Win.resourceRemaining(0, 120, 10, 10), 0);
  ok(Win.resourceRemaining(60, 120, 10, 10) > Win.resourceRemaining(60, 120, 3, 10));
  ok(Win.resourceRemaining(60, 120, 10, 10) > Win.resourceRemaining(30, 120, 10, 10));
});

test('resource model matches the revised-target exponents (0.85/0.35)', () => {
  // Same balls/wickets inputs must give the same resource in
  // both modules, so predictor par and revised-target par agree.
  [[60, 3], [30, 7], [114, 1], [12, 9], [90, 0]].forEach(([ballsLeft, wktsLost]) => {
    const mine = Win.resourceRemaining(ballsLeft, 120, 10 - wktsLost, 10);
    const theirs = RevisedTarget.resourcePercent({ ballsRemaining: ballsLeft,
      wicketsLost: wktsLost, maxWickets: 10, fullBalls: 120, method: 'resource' }) / 100;
    ok(Math.abs(mine - theirs) < 1e-9, 'resource at ' + ballsLeft + ' balls, ' + wktsLost + ' down: ' + mine + ' vs ' + theirs);
  });
});

test('on revised-target par the chase and defend shares are level', () => {
  // Mid-chase: 60 balls left, 3 wickets down, target 161.
  const par = RevisedTarget.parScoreNow({ team1Runs: 160, resource1: 100,
    resource2Total: 100, ballsRemaining: 60, wicketsLost: 3,
    maxWickets: 10, fullBalls: 120, method: 'resource' });
  const p = chase({ runs: par, wickets: 3, legalBalls: 60 });
  ok(Math.abs(p.chaseWinPct - p.defendWinPct) <= 5,
    'at par ' + par + ': chase ' + p.chaseWinPct + ' vs defend ' + p.defendWinPct);
  ok(p.tiePct <= 5, 'tie share small at par: ' + p.tiePct);
  // A second par point, earlier and with wickets intact.
  const par2 = RevisedTarget.parScoreNow({ team1Runs: 160, resource1: 100,
    resource2Total: 100, ballsRemaining: 90, wicketsLost: 0,
    maxWickets: 10, fullBalls: 120, method: 'resource' });
  const p2 = chase({ runs: par2, wickets: 0, legalBalls: 30 });
  ok(Math.abs(p2.chaseWinPct - p2.defendWinPct) <= 5,
    'at par ' + par2 + ': chase ' + p2.chaseWinPct + ' vs defend ' + p2.defendWinPct);
  // Ahead of par favours the chase; behind par favours the defence.
  ok(chase({ runs: par + 20, wickets: 3, legalBalls: 60 }).chaseWinPct > p.chaseWinPct, 'ahead of par helps');
  ok(chase({ runs: par - 20, wickets: 3, legalBalls: 60 }).chaseWinPct < p.chaseWinPct, 'behind par hurts');
});

test('opening prior is target-aware: small targets open high, steep targets low', () => {
  const small = chase({ target: 120 }); // 120 off 120 balls
  const steep = chase({ target: 220 }); // 220 off 120 balls
  between(small.chaseWinPct, 20, 80, 'small target opening');
  between(steep.chaseWinPct, 20, 80, 'steep target opening');
  ok(small.chaseWinPct - steep.chaseWinPct >= 20,
    'materially different openings: ' + small.chaseWinPct + ' vs ' + steep.chaseWinPct);
  ok(small.chaseWinPct > 55, 'small target opens chase-favoured');
  ok(steep.chaseWinPct < 45, 'steep target opens defend-favoured');
  // A par-for-format target (near the ~162 reference total) opens near 50.
  between(chase({ target: 162 }).chaseWinPct, 45, 55, 'par target opening');
  between(Win.referenceTotal(20), 155, 170, '20-over reference total');
  // Monotonic in target at the opening.
  ok(chase({ target: 100 }).chaseWinPct > small.chaseWinPct);
  ok(chase({ target: 260 }).chaseWinPct < steep.chaseWinPct);
});

test('the opening prior fades as the chase is played', () => {
  // Same score/balls/wickets late in a steep chase: the resource
  // term, not the opening prior, should dominate — a side well
  // ahead of the required rate is favoured despite the big target.
  const late = chase({ target: 220, runs: 200, wickets: 4, legalBalls: 108 }); // 20 off 12
  ok(late.chaseWinPct > 55, 'ahead late in a steep chase: ' + late.chaseWinPct);
  // Even in a steep chase, scoring exactly at revised-target
  // par mid-chase reads level: the opening prior has faded.
  const steepPar = RevisedTarget.parScoreNow({ team1Runs: 219, resource1: 100,
    resource2Total: 100, ballsRemaining: 60, wicketsLost: 3,
    maxWickets: 10, fullBalls: 120, method: 'resource' });
  const atPar = chase({ target: 220, runs: steepPar, wickets: 3, legalBalls: 60 });
  ok(Math.abs(atPar.chaseWinPct - atPar.defendWinPct) <= 6,
    'steep chase at par ' + steepPar + ': chase ' + atPar.chaseWinPct + ' vs defend ' + atPar.defendWinPct);
});

test('live shares are clamped: no possible outcome reads 0 or 100', () => {
  const states = [
    { target: 20, runs: 0, wickets: 0, legalBalls: 0 },          // tiny target opening
    { target: 400, runs: 0, wickets: 0, legalBalls: 0 },         // huge target opening
    { runs: 159, wickets: 0, legalBalls: 30 },                    // 2 off 90, 10 wkts
    { runs: 20, wickets: 9, legalBalls: 114 },                    // 141 off 6, 1 wkt
    { runs: 160, wickets: 9, legalBalls: 119 },                   // 1 off 1: defend impossible
    { runs: 100, wickets: 5, legalBalls: 60 }
  ];
  states.forEach(st => {
    const p = chase(st);
    between(p.chaseWinPct, 1, 99, 'chase clamp ' + JSON.stringify(st));
    between(p.tiePct, 1, 99, 'tie clamp ' + JSON.stringify(st));
    if (p.runsNeeded > 1) between(p.defendWinPct, 1, 99, 'defend clamp ' + JSON.stringify(st));
    else eq(p.defendWinPct, 0, 'defend impossible when 1 run wins');
    eq(Math.round((p.chaseWinPct + p.defendWinPct + p.tiePct) * 10) / 10, 100, 'shares still sum to 100');
  });
});

test('first-innings projection: range, wickets damping, final state', () => {
  const strong = Win.firstInningsProjection({ runs: 100, wickets: 2, legalBalls: 60, oversQuota: 20, maxWickets: 10 });
  ok(strong.available);
  between(strong.projected, 180, 210, '100/2 at halfway');
  ok(strong.low < strong.projected && strong.high > strong.projected, 'range around projection');
  const weak = Win.firstInningsProjection({ runs: 100, wickets: 8, legalBalls: 60, oversQuota: 20, maxWickets: 10 });
  ok(weak.projected < strong.projected, 'wickets down projects less');
  const done = Win.firstInningsProjection({ runs: 145, wickets: 7, legalBalls: 120, oversQuota: 20, maxWickets: 10, inningsEnded: true });
  eq(done.projected, 145); eq(done.final, true);
  eq(Win.firstInningsProjection({ runs: 50, oversQuota: null }).available, false);
});

/* ---- State-level tests through the real scoring replay ---- */
function mkSettings(over) {
  return Object.assign({}, Settings.DEFAULT_SETTINGS,
    { oversPerInnings: 4, playersPerTeam: 5, squadSize: 5 }, over || {});
}
const NAMES = {};
['a1', 'a2', 'a3', 'a4', 'a5', 'b1', 'b2', 'b3', 'b4', 'b5'].forEach(id => { NAMES[id] = id.toUpperCase(); });
const A5 = ['a1', 'a2', 'a3', 'a4', 'a5'], B5 = ['b1', 'b2', 'b3', 'b4', 'b5'];

function makeState(opts) {
  const cfg = { battingTeamId: opts.battingTeamId, bowlingTeamId: opts.bowlingTeamId,
    battingOrder: opts.battingOrder, bowlingXI: opts.bowlingXI,
    openingStrikerId: opts.striker, openingNonStrikerId: opts.nonStriker,
    openingBowlerId: opts.bowler, settings: opts.settings || mkSettings(),
    target: opts.target == null ? null : opts.target, playerNames: NAMES };
  const st = Scoring.createState(cfg);
  opts.balls.forEach(spec => {
    if (spec.revision) {
      const r = Scoring.applyRevision(st, spec.revision);
      if (!r.ok) throw new Error('revision failed: ' + r.error);
      return;
    }
    const b = { batRuns: spec.batRuns || 0, extraType: spec.extraType || null,
      extraRuns: spec.extraRuns || 0, wicket: null,
      bowlerId: spec.nextBowler || st.bowlerId, strikerId: st.strikerId, nonStrikerId: st.nonStrikerId };
    if (st.pendingBatterEnd === 'striker') b.strikerId = spec.incoming;
    if (st.pendingBatterEnd === 'nonstriker') b.nonStrikerId = spec.incoming;
    if (spec.wicket) {
      b.wicket = { type: spec.wicket.type, outEnd: 'striker',
        outPlayerId: b.strikerId, fielderId: spec.wicket.fielderId || null };
    }
    const r = Scoring.applyBall(st, JSON.parse(JSON.stringify(b)));
    if (!r.ok) throw new Error('ball failed: ' + r.error + ' spec=' + JSON.stringify(spec));
  });
  return st;
}

function chaseState() {
  // Target 41 in 4 overs: a strong start, a wicket, then a finish.
  return makeState({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B5, bowlingXI: A5,
    striker: 'b1', nonStriker: 'b2', bowler: 'a5', target: 41, balls: [
      { batRuns: 6 }, { batRuns: 4 }, { batRuns: 6 }, { wicket: { type: 'bowled' } },
      { batRuns: 1, incoming: 'b3' }, { batRuns: 4 },
      { batRuns: 6, nextBowler: 'a4' }, { batRuns: 6 }, { batRuns: 4 }, { batRuns: 4 }
    ] });
}

test('history tracks the chase % after every ball and finds the biggest swing', () => {
  const st = chaseState();
  const h = Win.historyFromState(st);
  eq(h.points.length, 10, 'one point per ball');
  between(h.startPct, 40, 60, 'opens near even');
  eq(h.points[9].chaseWinPct, 100, 'target reached on the last ball');
  ok(h.points[2].chaseWinPct > h.startPct, 'boundaries lift the chase %');
  ok(h.points[3].chaseWinPct < h.points[2].chaseWinPct, 'the wicket drops it');
  ok(h.biggestSwing && Math.abs(h.biggestSwing.delta) >= 5, 'swing recorded');
  eq(h.points[9].runs, 41); eq(h.points[9].wickets, 1);
});

test('history replays rain revisions at the recorded point', () => {
  const st = makeState({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B5, bowlingXI: A5,
    striker: 'b1', nonStriker: 'b2', bowler: 'a5', target: 81, balls: [
      { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 },
      { revision: { target: 41, oversLimit: 2, revisedTarget: { method: 'resource', target: 41 } } },
      { batRuns: 6, nextBowler: 'a4' }, { batRuns: 6 }, { batRuns: 4 }
    ] });
  const h = Win.historyFromState(st);
  eq(h.points.length, 9, 'revision is not a ball point');
  // Before the revision the chase needed 57 off 18 (hard); after
  // it, 17 off 12 — the % must jump across the revision boundary.
  ok(h.points[6].chaseWinPct > h.points[5].chaseWinPct,
    'revision lifts chase %: ' + h.points[5].chaseWinPct + ' -> ' + h.points[6].chaseWinPct);
});

test('predictor HTML: bar widths, team names, sparkline, swing, method note', () => {
  const st = chaseState();
  const html = Win.predictorHTML(st, { chaseTeam: 'Beta <XI>', defendTeam: 'Alpha',
    chaseColor: '#C2185B', defendColor: '#0A1A33' });
  has(html, 'win-predictor');
  has(html, 'Beta &lt;XI&gt;', 'team name escaped');
  has(html, 'Alpha');
  has(html, 'win-bar');
  has(html, 'width:100%', 'completed chase fills the bar');
  has(html, 'win-spark', 'sparkline drawn');
  has(html, 'Biggest swing');
  has(html, 'not a guarantee', 'method honesty');
  ok(!/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(html), 'no emoji in predictor HTML');
});

test('predictor HTML mid-chase shows need line and projected score', () => {
  const st = makeState({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B5, bowlingXI: A5,
    striker: 'b1', nonStriker: 'b2', bowler: 'a5', target: 41, balls: [
      { batRuns: 4 }, { batRuns: 1 }, { batRuns: 6 }, { batRuns: 0 }, { batRuns: 2 }, { batRuns: 1 }
    ] });
  const html = Win.predictorHTML(st, { chaseTeam: 'Beta', defendTeam: 'Alpha' });
  has(html, 'Need 27 off 18 balls');
  has(html, 'Projected score');
  has(html, 'Beta');
});

test('first innings shows a projected total; no balls yet shows nothing', () => {
  const empty = makeState({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', balls: [] });
  eq(Win.predictorHTML(empty, { chaseTeam: 'Alpha', defendTeam: 'Beta' }), '');
  const live = makeState({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', balls: [
      { batRuns: 4 }, { batRuns: 6 }, { batRuns: 4 }, { batRuns: 1 }, { batRuns: 4 }, { batRuns: 6 }
    ] });
  const html = Win.predictorHTML(live, { chaseTeam: 'Alpha', defendTeam: 'Beta' });
  has(html, 'Projected total');
  has(html, 'Alpha 25/0');
});

test('Bangla labels render when passed', () => {
  const st = chaseState();
  const html = Win.predictorHTML(st, { chaseTeam: 'Beta', defendTeam: 'Alpha',
    labels: { title: 'জয়ের পূর্বাভাস', biggestSwing: 'সবচেয়ে বড় পরিবর্তন' } });
  has(html, 'জয়ের পূর্বাভাস');
  has(html, 'সবচেয়ে বড় পরিবর্তন');
});

test('predictorLine feeds share text only during a live chase', () => {
  const live = makeState({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B5, bowlingXI: A5,
    striker: 'b1', nonStriker: 'b2', bowler: 'a5', target: 41, balls: [
      { batRuns: 6 }, { batRuns: 6 }, { batRuns: 4 }
    ] });
  const line = Win.predictorLine(live, 'Beta', 'Alpha');
  has(line, 'Win predictor: Beta');
  has(line, 'Alpha');
  eq(Win.predictorLine(chaseState(), 'Beta', 'Alpha'), '', 'ended chase has no live line');
});

test('sparkline needs at least two points and marks the 50% line', () => {
  eq(Win.sparklineSVG({ points: [{ chaseWinPct: 50 }] }), '');
  const svg = Win.sparklineSVG({ points: [
    { chaseWinPct: 50 }, { chaseWinPct: 70 }, { chaseWinPct: 30 }] });
  has(svg, 'polyline');
  has(svg, 'win-spark-mid');
});

console.log('\nwinpredictor: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
