/*
 * tests/milestones.test.js — Node tests for js/milestones.js:
 * batting marks (50/100/150/200), five-wicket hauls, hat-tricks,
 * live banners and the tournament milestones list.
 * Run: node tests/milestones.test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const Settings = require('../public/js/settings.js');
const Scoring = require('../public/js/scoring.js');
const Milestones = require('../public/js/milestones.js');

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

function mkSettings(over) {
  return Object.assign({}, Settings.DEFAULT_SETTINGS,
    { oversPerInnings: 20, playersPerTeam: 11, squadSize: 11 }, over || {});
}
const NAMES = {};
for (let i = 1; i <= 11; i++) { NAMES['a' + i] = 'A' + i; NAMES['b' + i] = 'B' + i; }
const A11 = Array.from({ length: 11 }, (_, i) => 'a' + (i + 1));
const B11 = Array.from({ length: 11 }, (_, i) => 'b' + (i + 1));

function makeInnings(opts) {
  const cfg = { battingTeamId: opts.battingTeamId, bowlingTeamId: opts.bowlingTeamId,
    battingOrder: opts.battingOrder, bowlingXI: opts.bowlingXI,
    openingStrikerId: opts.striker, openingNonStrikerId: opts.nonStriker,
    openingBowlerId: opts.bowler, settings: opts.settings,
    target: opts.target == null ? null : opts.target, playerNames: NAMES };
  const st = Scoring.createState(cfg);
  const stored = [];
  opts.balls.forEach(spec => {
    if (spec.swap) {
      const r = Scoring.applySwap(st, { type: 'swap' });
      if (!r.ok) throw new Error('swap failed: ' + r.error);
      stored.push({ type: 'swap' });
      return;
    }
    const b = { batRuns: spec.batRuns || 0, extraType: spec.extraType || null,
      extraRuns: spec.extraRuns || 0, wicket: null,
      bowlerId: spec.nextBowler || st.bowlerId, strikerId: st.strikerId, nonStrikerId: st.nonStrikerId };
    if (st.pendingBatterEnd === 'striker') b.strikerId = spec.incoming;
    if (st.pendingBatterEnd === 'nonstriker') b.nonStrikerId = spec.incoming;
    if (spec.wicket) {
      const outEnd = spec.wicket.outEnd || 'striker';
      b.wicket = { type: spec.wicket.type, outEnd,
        outPlayerId: outEnd === 'nonstriker' ? b.nonStrikerId : b.strikerId,
        fielderId: spec.wicket.fielderId || null };
    }
    const r = Scoring.applyBall(st, JSON.parse(JSON.stringify(b)));
    if (!r.ok) throw new Error('ball failed: ' + r.error + ' spec=' + JSON.stringify(spec));
    stored.push(b);
  });
  return { meta: { battingTeamId: opts.battingTeamId, bowlingTeamId: opts.bowlingTeamId,
      battingOrder: opts.battingOrder, bowlingXI: opts.bowlingXI,
      openingStrikerId: opts.striker, openingNonStrikerId: opts.nonStriker,
      openingBowlerId: opts.bowler, target: opts.target == null ? null : opts.target, balls: stored },
    state: st, settings: opts.settings };
}
function msOf(inn) {
  const st = Scoring.replay(Scoring.configForInnings(inn.meta, inn.settings || mkSettings(), NAMES), inn.meta.balls);
  return { ms: Milestones.computeInningsMilestones(st, NAMES, { teamName: 'Alpha' }), state: st };
}
// A bowled wicket; `inc` is the batter who came in for THIS ball
// (the incoming pick belongs to the ball after a wicket).
const W = inc => ({ wicket: { type: 'bowled' }, incoming: inc });
// a1 keeps strike across overs: 6,6,6,6,6,1 per over (31 runs),
// rotating bowlers. Returns the first n balls of that pattern.
function a1Balls(n) {
  const bowlers = ['b11', 'b10', 'b9', 'b8', 'b7'];
  const over = [6, 6, 6, 6, 6, 1];
  const specs = [];
  for (let i = 0; i < n; i++) {
    const s = { batRuns: over[i % 6] };
    if (i > 0 && i % 6 === 0) s.nextBowler = bowlers[(i / 6) % bowlers.length];
    specs.push(s);
  }
  return specs;
}
function baseInn(balls, over) {
  return makeInnings(Object.assign({ battingTeamId: 'A', bowlingTeamId: 'B',
    battingOrder: A11, bowlingXI: B11, striker: 'a1', nonStriker: 'a2',
    bowler: 'b11', settings: mkSettings(), balls }, over || {}));
}

test('fifty crossed on the ball that takes the batter past 50', () => {
  const { ms } = msOf(baseInn(a1Balls(10))); // 31 + 6+6+6+6 = 55 off 10
  eq(ms.events.length, 1, 'one event');
  const e = ms.events[0];
  eq(e.type, 'fifty', 'fifty event');
  eq(e.mark, 50, 'mark 50');
  eq(e.playerId, 'a1', 'a1');
  eq(e.batterRuns, 55, '55 at crossing');
  eq(e.batterBalls, 10, '10 balls at crossing');
  eq(e.ballLabel, '1.4', 'crossed on ball 1.4');
  eq(e.scoreAfter.runs, 55, 'team 55');
  eq(ms.batters.a1.highestMark, 50, 'highest mark 50');
  eq(ms.batters.a1.sixes, 9, 'nine sixes');
  has(e.label, 'Fifty for A1');
});

test('hundred adds a second event; marks recorded in order', () => {
  const { ms } = msOf(baseInn(a1Balls(20))); // 93 after 3 overs, then 6,6 -> 105 off 20
  eq(ms.events.length, 2, 'fifty + hundred');
  eq(ms.events[1].type, 'hundred', 'hundred event');
  eq(ms.events[1].batterRuns, 105, '105 at crossing');
  eq(ms.events[1].batterBalls, 20, '20 balls');
  eq(ms.events[1].ballLabel, '3.2', 'crossed on 3.2');
  eq(ms.batters.a1.highestMark, 100, 'highest mark 100');
  eq(ms.batters.a1.marks.join(','), '50,100', 'both marks recorded');
});

test('no milestone before 50; wides do not count as balls faced', () => {
  const balls = a1Balls(9); // 49 off 9
  balls.push({ extraType: 'wide', extraRuns: 0 }); // team 50, a1 still 49 off 9
  balls.push({ batRuns: 2 }); // a1 51 off 10
  const { ms } = msOf(baseInn(balls));
  eq(ms.events.length, 1, 'fifty only after the 2');
  eq(ms.events[0].batterRuns, 51, '51 at crossing');
  eq(ms.events[0].batterBalls, 10, 'wide not a ball faced');
  eq(ms.events[0].scoreAfter.runs, 52, 'team score includes the wide');
});

test('hat-trick: three bowler-credited wickets in three legal balls', () => {
  const balls = [W(), W('a3'), W('a4'), { batRuns: 1, incoming: 'a5' }];
  const { ms } = msOf(baseInn(balls));
  const ht = ms.events.filter(e => e.type === 'hatTrick');
  eq(ht.length, 1, 'one hat-trick');
  eq(ht[0].playerId, 'b11', 'b11');
  eq(ht[0].ballLabel, '0.3', 'completed on 0.3');
  eq(ht[0].streakBalls.join(','), '0.1,0.2,0.3', 'streak balls');
  eq(ms.bowlers.b11.hatTricks, 1, 'bowler record');
  eq(ms.bowlers.b11.wickets, 3, 'three wickets');
  has(ht[0].label, 'HAT-TRICK for B11');
});

test('a fourth straight wicket does not mint a second hat-trick', () => {
  const balls = [W(), W('a3'), W('a4'), W('a5')];
  const { ms } = msOf(baseInn(balls));
  eq(ms.events.filter(e => e.type === 'hatTrick').length, 1, 'still one hat-trick event');
  eq(ms.bowlers.b11.bestStreak, 4, 'best streak 4');
  eq(ms.bowlers.b11.streak, 4, 'live streak 4');
});

test('hat-trick can span overs (streak survives the over break)', () => {
  const balls = [
    { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 },
    W(), W('a3'),                            // b11 ends over 1 with two in a row
    { batRuns: 0, incoming: 'a4', nextBowler: 'b10' }, { batRuns: 1 }, { batRuns: 0 },
    { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 },
    { wicket: { type: 'bowled' }, nextBowler: 'b11' } // b11 returns and completes it
  ];
  const { ms } = msOf(baseInn(balls));
  const ht = ms.events.filter(e => e.type === 'hatTrick');
  eq(ht.length, 1, 'hat-trick across overs');
  eq(ht[0].streakBalls.join(','), '0.5,0.6,2.1', 'streak labels span overs');
});

test('run-outs break the streak and never count toward a hat-trick', () => {
  const balls = [W(),
    { wicket: { type: 'runout' }, incoming: 'a3' },
    W('a4'), W('a5')];
  const { ms } = msOf(baseInn(balls));
  eq(ms.events.filter(e => e.type === 'hatTrick').length, 0, 'no hat-trick');
  eq(ms.bowlers.b11.wickets, 3, 'run-out not credited to bowler');
  eq(ms.bowlers.b11.streak, 2, 'streak restarted after run-out');
});

test('a wide between wickets neither extends nor breaks the streak', () => {
  const balls = [W(), { extraType: 'wide', extraRuns: 0, incoming: 'a3' }, W('a4'), W('a5')];
  const { ms } = msOf(baseInn(balls));
  const ht = ms.events.filter(e => e.type === 'hatTrick');
  eq(ht.length, 1, 'hat-trick despite the wide');
  eq(ht[0].streakBalls.join(','), '0.1,0.2,0.3', 'wide shares the next legal label');
});

test('five-wicket haul fires on the fifth wicket with figures at the crossing', () => {
  // W a1, W a3, W a4 (hat-trick), a5 singles (strike to a2), W a2, W a6 -> five-for
  const balls = [W(), W('a3'), W('a4'), { batRuns: 1, incoming: 'a5' }, W(), W('a6')];
  const { ms } = msOf(baseInn(balls));
  const five = ms.events.filter(e => e.type === 'fiveWickets');
  eq(five.length, 1, 'one five-for');
  eq(five[0].bowlerWickets, 5, 'fifth wicket');
  eq(five[0].bowlerOvers, '1.0', 'figures overs at crossing');
  eq(five[0].bowlerRuns, 1, 'one run conceded');
  eq(five[0].ballLabel, '0.6', 'crossed on 0.6');
  eq(ms.bowlers.b11.fiveWicketHaul, true, 'haul flagged');
  eq(ms.events.filter(e => e.type === 'hatTrick').length, 1, 'hat-trick also recorded');
});

test('live banners: approaching fifty, then the celebration on the crossing ball', () => {
  const near = msOf(baseInn(a1Balls(9))); // 49 off 9
  let banners = Milestones.liveBanners(near.state, NAMES, { teamName: 'Alpha' });
  eq(banners.length, 1, 'one banner');
  eq(banners[0].kind, 'approaching', 'approaching kind');
  has(banners[0].label, 'needs 1 for a fifty');

  const done = msOf(baseInn(a1Balls(10)));
  banners = Milestones.liveBanners(done.state, NAMES, { teamName: 'Alpha' });
  eq(banners[0].kind, 'achieved', 'achieved first');
  has(banners[0].label, 'Fifty for A1');
});

test('live banners: hat-trick ball and one-wicket-from-five-for', () => {
  const two = msOf(baseInn([W(), W('a3')]));
  let banners = Milestones.liveBanners(two.state, NAMES, {});
  ok(banners.some(b => b.kind === 'hatTrickBall'), 'hat-trick ball banner');
  has(banners.filter(b => b.kind === 'hatTrickBall')[0].label, 'on a hat-trick');

  const four = msOf(baseInn([W(), W('a3'), W('a4'), { batRuns: 1, incoming: 'a5' }, W()]));
  banners = Milestones.liveBanners(four.state, NAMES, {});
  ok(banners.some(b => b.type === 'fiveWickets' && b.kind === 'approaching'), 'five-for approaching banner');
  has(banners.filter(b => b.type === 'fiveWickets')[0].label, 'one wicket from a five-for');
});

test('no banners once the innings has ended; milestones list still shows', () => {
  const inn = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A11,
    bowlingXI: B11, striker: 'a1', nonStriker: 'a2', bowler: 'b11',
    settings: mkSettings({ oversPerInnings: 2 }),
    balls: a1Balls(12) }); // two full overs, a1 62
  const { state } = msOf(inn);
  eq(state.inningsEnded, true, 'innings ended');
  eq(Milestones.liveBanners(state, NAMES, {}).length, 0, 'no live banners');
  has(Milestones.milestonesHTML(state, NAMES, {}), 'Fifty for A1');
});

test('bannersHTML and milestonesHTML render hub markup; empty states are empty', () => {
  const { state } = msOf(baseInn(a1Balls(10)));
  const b = Milestones.bannersHTML(state, NAMES, { teamName: 'Alpha' });
  has(b, 'milestone-banner milestone-achieved');
  has(b, 'Fifty for A1');
  const m = Milestones.milestonesHTML(state, NAMES, { teamName: 'Alpha' });
  has(m, 'Milestone</th>');
  has(m, '55 off 10 balls');

  const quiet = msOf(baseInn([{ batRuns: 1 }, { batRuns: 0 }]));
  eq(Milestones.bannersHTML(quiet.state, NAMES, {}), '', 'no banner for a quiet start');
  eq(Milestones.milestonesHTML(quiet.state, NAMES, {}), '', 'no milestones list yet');
  eq(Milestones.computeInningsMilestones(null, NAMES).events.length, 0, 'null state safe');
});

test('tournament list: highest mark per innings, five-fors, hat-tricks, counts', () => {
  const inn1 = baseInn(a1Balls(20)); // A1 hundred (105)
  const inn2 = makeInnings({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B11,
    bowlingXI: A11, striker: 'b1', nonStriker: 'b2', bowler: 'a11', settings: mkSettings(),
    balls: [W(), W('b3'), W('b4'), { batRuns: 1, incoming: 'b5' }, W(), W('b6')] });
  const t = { id: 't1', teams: [{ id: 'A', name: 'Alpha' }, { id: 'B', name: 'Beta' }],
    players: A11.concat(B11).map(id => ({ id, name: NAMES[id], teamId: id[0] === 'a' ? 'A' : 'B' })) };
  const matches = [{ id: 'm1', teamAId: 'A', teamBId: 'B', date: '2026-12-10', status: 'live' }];
  const scores = { m1: { innings: [inn1.meta, inn2.meta] } };
  const res = Milestones.tournamentMilestones(t, matches, scores, {});
  eq(res.matchesCounted, 1, 'one match');
  eq(res.batting.length, 1, 'hundred listed once (not also as a fifty)');
  eq(res.batting[0].mark, 100, 'mark 100');
  eq(res.batting[0].runs, 105, 'final score 105');
  eq(res.batting[0].ballsToMark, 20, 'hundred off 20 balls');
  eq(res.batting[0].teamName, 'Alpha', 'batting team');
  eq(res.batting[0].live, true, 'live innings flagged');
  eq(res.bowling.length, 1, 'one five-for');
  eq(res.bowling[0].teamName, 'Alpha', 'five-for belongs to the bowling team (Alpha bowled)');
  eq(res.bowling[0].opponentName, 'Beta', 'against Beta');
  eq(res.bowling[0].wickets, 5, 'five wickets');
  eq(res.bowling[0].figuresAtMark, '1.0-1-5', 'figures at fifth wicket');
  eq(res.hatTricks.length, 1, 'one hat-trick');
  eq(res.counts.fifties, 0, 'no separate fifty count');
  eq(res.counts.hundreds, 1, 'one hundred');
  eq(res.counts.fiveFors, 1, 'one five-for counted');
  eq(res.counts.hatTricks, 1, 'one hat-trick counted');

  const html = Milestones.tournamentMilestonesHTML(res, { titleFor: () => 'Alpha v Beta' });
  has(html, 'Fifties &amp; hundreds');
  has(html, 'Five-wicket hauls');
  has(html, 'Hat-tricks');
  has(html, 'Alpha v Beta');
  has(html, 'badge-live');
});

test('super-over milestones never count in the tournament list', () => {
  const inn = baseInn(a1Balls(10));
  const so = Object.assign({}, inn.meta, { superOver: true });
  const t = { id: 't1', teams: [{ id: 'A', name: 'Alpha' }, { id: 'B', name: 'Beta' }],
    players: A11.concat(B11).map(id => ({ id, name: NAMES[id], teamId: id[0] === 'a' ? 'A' : 'B' })) };
  const matches = [{ id: 'm1', teamAId: 'A', teamBId: 'B', date: '2026-12-10', status: 'completed' }];
  const res = Milestones.tournamentMilestones(t, matches, { m1: { innings: [so] } }, {});
  eq(res.batting.length, 0, 'super-over fifty excluded');
  eq(Milestones.tournamentMilestonesHTML(res, {}), '', 'empty section renders nothing');
});

test('UI wiring: script load order, scorecard/Stats/scoring hooks, token-only styles', () => {
  const root = path.join(__dirname, '..');
  const index = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  const pIdx = index.indexOf('js/partnerships.js'), mIdx = index.indexOf('js/milestones.js'), aIdx = index.indexOf('js/app.js');
  ok(pIdx !== -1 && mIdx > pIdx && aIdx > mIdx, 'milestones.js loads after partnerships.js and before app.js');
  const app = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf8');
  has(app, 'Milestones.bannersHTML(state', 'scorecard banners hook');
  has(app, 'Milestones.milestonesHTML(state', 'scorecard milestones list hook');
  has(app, 'Milestones.tournamentMilestones(t, matches, scores', 'Stats milestones hook');
  has(app, "ic('sparkles')", 'Stats card heading icon');
  has(app, 'Milestones</h3>', 'Stats card heading');
  const css = fs.readFileSync(path.join(root, 'public/css/styles.css'), 'utf8');
  const block = css.slice(css.indexOf('/* milestones (FR-STA-14'), css.indexOf('@media (max-width: 420px)'));
  ok(block.indexOf('.milestone-banner') !== -1, 'banner styles present');
  ok(!/#[0-9a-fA-F]{3,8}\b/.test(block), 'milestone styles use hub tokens only (no raw hex)');
  ok(css.indexOf('data-theme') === -1, 'no theme switching reintroduced');
});

console.log('\nmilestones: ' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
