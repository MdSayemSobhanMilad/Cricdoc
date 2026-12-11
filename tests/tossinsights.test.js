/*
 * tests/tossinsights.test.js — Node tests for js/tossinsights.js:
 * toss & chase insights (bat-first vs chase win split, toss-
 * decision outcomes, scoring-environment averages, per-team toss
 * luck) over completed matches.
 * Run: node tests/tossinsights.test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const Settings = require('../public/js/settings.js');
const Scoring = require('../public/js/scoring.js');
const TossInsights = require('../public/js/tossinsights.js');
const I18n = require('../public/js/i18n.js');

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
function near(actual, expected, msg) {
  if (actual == null || Math.abs(actual - expected) > 1e-9) {
    throw new Error((msg || '') + ' expected ~' + expected + ' got ' + actual);
  }
}

function mkSettings(over) {
  return Object.assign({}, Settings.DEFAULT_SETTINGS,
    { oversPerInnings: 10, playersPerTeam: 11, squadSize: 11, maxOversPerBowlerMode: 'off' }, over || {});
}
const A11 = [], B11 = [], NAMES = {};
for (let i = 1; i <= 11; i++) {
  A11.push('a' + i); B11.push('b' + i);
  NAMES['a' + i] = 'A' + i; NAMES['b' + i] = 'B' + i;
}
const TEAMS = [{ id: 'A', name: 'Alpha' }, { id: 'B', name: 'Beta' }];
const PLAYERS = A11.map(id => ({ id, name: NAMES[id], teamId: 'A' }))
  .concat(B11.map(id => ({ id, name: NAMES[id], teamId: 'B' })));
const TOURNAMENT = { id: 't1', name: 'Cup', teams: TEAMS, players: PLAYERS };

// Ball specs for an innings of exactly `runs` runs, `wkts`
// wickets, over `balls` legal balls. Scoring balls sit at the
// end so a chase reaches its target only on the final ball;
// wickets fall first. When wkts is 10 the innings ends on the
// last ball, so balls must be the ball of the 10th wicket.
function specsFor(runs, wkts, balls) {
  const specs = [];
  for (let i = 0; i < balls; i++) specs.push({ batRuns: 0 });
  const scoringBalls = runs > 0 ? Math.ceil(runs / 6) : 0;
  if (scoringBalls + wkts > balls) throw new Error('cannot fit ' + runs + ' runs in ' + balls + ' balls with ' + wkts + ' wickets');
  const wicketAt = {};
  if (wkts === 10) {
    // All out: the 10th wicket is the last ball; the other nine
    // spread over the earlier balls, scoring balls in between.
    wicketAt[balls - 1] = true;
    for (let i = 0; i < 9; i++) wicketAt[Math.floor(i * (balls - 1) / 9)] = true;
  } else if (wkts > 0) {
    // Wickets spread over the non-scoring balls at the front, so
    // a chase reaches its target only on the final ball.
    const front = balls - scoringBalls;
    for (let i = 0; i < wkts; i++) wicketAt[Math.floor(i * front / wkts)] = true;
  }
  Object.keys(wicketAt).forEach(i => { specs[Number(i)] = { batRuns: 0, wicket: 'bowled' }; });
  let left = runs;
  for (let i = balls - 1; i >= 0 && left > 0; i--) {
    if (wicketAt[i]) continue;
    const take = Math.min(6, left);
    specs[i] = { batRuns: take };
    left -= take;
  }
  if (left > 0) throw new Error('cannot fit ' + runs + ' runs in ' + balls + ' balls with ' + wkts + ' wickets');
  return specs;
}

// Build one innings meta from flat ball specs, bowling rotating
// b1/b2 (or a1/a2) by over, incoming batters in order.
function makeInningsMeta(battingTeamId, specs, opts) {
  opts = opts || {};
  const battingOrder = battingTeamId === 'A' ? A11 : B11;
  const bowlingXI = battingTeamId === 'A' ? B11 : A11;
  const bowlers = battingTeamId === 'A' ? ['b1', 'b2'] : ['a1', 'a2'];
  const settings = opts.settings || mkSettings();
  const cfg = { battingTeamId, bowlingTeamId: battingTeamId === 'A' ? 'B' : 'A',
    battingOrder, bowlingXI,
    openingStrikerId: battingOrder[0], openingNonStrikerId: battingOrder[1],
    openingBowlerId: bowlers[0], settings,
    target: opts.target == null ? null : opts.target, playerNames: NAMES };
  const st = Scoring.createState(cfg);
  const stored = [];
  let nextBatter = 2, legal = 0;
  specs.forEach((spec) => {
    const overIdx = Math.floor(legal / 6);
    const b = { batRuns: spec.batRuns || 0, extraType: null, extraRuns: 0, wicket: null,
      bowlerId: (legal % 6 === 0) ? bowlers[overIdx % 2] : st.bowlerId,
      strikerId: st.strikerId, nonStrikerId: st.nonStrikerId };
    if (st.pendingBatterEnd) {
      const incoming = battingOrder[nextBatter++];
      if (st.pendingBatterEnd === 'striker') b.strikerId = incoming; else b.nonStrikerId = incoming;
    }
    if (spec.wicket) {
      b.wicket = { type: spec.wicket, outEnd: 'striker',
        outPlayerId: b.strikerId, fielderId: null };
    }
    const r = Scoring.applyBall(st, JSON.parse(JSON.stringify(b)));
    if (!r.ok) throw new Error('ball failed: ' + r.error + ' spec=' + JSON.stringify(spec));
    stored.push(b);
    legal++;
  });
  const meta = { battingTeamId, bowlingTeamId: cfg.bowlingTeamId,
    battingOrder, bowlingXI,
    openingStrikerId: battingOrder[0], openingNonStrikerId: battingOrder[1],
    openingBowlerId: bowlers[0],
    target: opts.target == null ? null : opts.target, balls: stored };
  if (opts.revised) meta.revisedTarget = true;
  if (opts.superOver) {
    meta.superOver = true; meta.superOverRound = opts.round || 1;
    meta.superOverPart = opts.part || 1; meta.oversLimit = 1; meta.maxWickets = 2;
  }
  return { meta, state: st, settings };
}

// A completed match: innings 1 by batFirst (runs1/wkts1 in 60
// balls unless all out sooner), innings 2 chasing target.
// opts: { id, date, batFirst, runs1, wkts1, balls1, runs2,
//   wkts2, balls2, target (default runs1+1), revised, toss:
//   {winnerTeamId, decision}|null, result override, superOver }
function makeMatch(opts) {
  const batFirst = opts.batFirst || 'A';
  const chase = batFirst === 'A' ? 'B' : 'A';
  const target = opts.target == null ? opts.runs1 + 1 : opts.target;
  const inn1 = makeInningsMeta(batFirst,
    specsFor(opts.runs1, opts.wkts1 || 0, opts.balls1 || 60));
  const inn2 = makeInningsMeta(chase,
    specsFor(opts.runs2, opts.wkts2 || 0, opts.balls2 || 60),
    { target, revised: !!opts.revised });
  const innings = [inn1.meta, inn2.meta];
  let result = Scoring.computeResult(
    Scoring.summary(inn1.state), Scoring.summary(inn2.state), {
      team1Id: batFirst, team2Id: chase,
      team1Name: batFirst === 'A' ? 'Alpha' : 'Beta',
      team2Name: chase === 'A' ? 'Alpha' : 'Beta',
      maxWickets: Scoring.maxWicketsOf(inn2.state),
      target, revised: !!opts.revised
    });
  if (opts.superOverWinner) {
    // Regulation tie decided by a super over: result reads as a
    // win for the super-over winner (app.js computeFinalResult).
    result = { type: 'win', winnerTeamId: opts.superOverWinner,
      loserTeamId: opts.superOverWinner === 'A' ? 'B' : 'A',
      marginType: 'superOver', margin: 4,
      text: 'won the super over',
      superOver: { rounds: [], winningRound: 1, winnerTeamId: opts.superOverWinner, marginRuns: 4 } };
    const so1 = makeInningsMeta(chase, specsFor(10, 0, 6), { superOver: true, round: 1, part: 1 });
    const so2 = makeInningsMeta(batFirst, specsFor(14, 0, 6), { superOver: true, round: 1, part: 2, target: 11 });
    innings.push(so1.meta, so2.meta);
  }
  result.innings = [
    { teamId: batFirst, runs: opts.runs1, wickets: opts.wkts1 || 0, legalBalls: opts.balls1 || 60, oversQuota: 10 },
    { teamId: chase, runs: opts.runs2, wickets: opts.wkts2 || 0, legalBalls: opts.balls2 || 60, oversQuota: 10, target, revisedTarget: !!opts.revised }
  ];
  const match = { id: opts.id, tournamentId: 't1', teamAId: 'A', teamBId: 'B',
    date: opts.date || '2026-12-01', createdAt: opts.date || '2026-12-01',
    status: opts.status || 'completed', label: opts.label || '',
    toss: opts.toss === null ? { winnerTeamId: null, decision: null }
      : (opts.toss || { winnerTeamId: batFirst, decision: 'bat' }),
    battingFirstTeamId: opts.battingFirstTeamId === undefined ? batFirst : opts.battingFirstTeamId,
    playingXI: { A: A11, B: B11 }, result };
  return { match, score: { innings } };
}

function insights(list) {
  const matches = list.map(x => x.match);
  const scores = {};
  list.forEach(x => { scores[x.match.id] = x.score; });
  return TossInsights.computeTossInsights(TOURNAMENT, matches, scores, { settings: mkSettings() });
}

// The main fixture: 4 decisive (2 defend, 2 chase), 1 tie,
// 1 super-over decider, 1 no-result, 1 missing-toss chase.
function mainSet() {
  return [
    // m1: Alpha bat first 120, Beta 100 — defend by 20. Alpha won toss, bat.
    makeMatch({ id: 'm1', date: '2026-12-01', batFirst: 'A', runs1: 120, wkts1: 5, runs2: 100, wkts2: 8 }),
    // m2: Beta bat first 90, Alpha chase 91/3 in 30 balls — chase by 7 wkts, 30 balls left. Beta won toss, bat (lost).
    makeMatch({ id: 'm2', date: '2026-12-02', batFirst: 'B', runs1: 90, wkts1: 10, balls1: 40, runs2: 91, wkts2: 3, balls2: 30,
      toss: { winnerTeamId: 'B', decision: 'bat' } }),
    // m3: Alpha bat first 150, Beta 140 — defend by 10. Beta won toss, bowl (lost).
    makeMatch({ id: 'm3', date: '2026-12-03', batFirst: 'A', runs1: 150, wkts1: 6, runs2: 140, wkts2: 9,
      toss: { winnerTeamId: 'B', decision: 'bowl' } }),
    // m4: tie 110-110. Alpha won toss, bat.
    makeMatch({ id: 'm4', date: '2026-12-04', batFirst: 'A', runs1: 110, wkts1: 7, runs2: 110, wkts2: 8 }),
    // m5: tie 100-100, super over won by Alpha (bat-first team).
    makeMatch({ id: 'm5', date: '2026-12-05', batFirst: 'A', runs1: 100, wkts1: 9, runs2: 100, wkts2: 10, balls2: 50,
      superOverWinner: 'A' }),
    // m6: no toss recorded; Beta bat first 80, Alpha chase 81/2 in 24 balls.
    makeMatch({ id: 'm6', date: '2026-12-06', batFirst: 'B', runs1: 80, wkts1: 10, balls1: 36, runs2: 81, wkts2: 2, balls2: 24,
      toss: null })
  ];
}

test('bat-first vs chase tallies; tie excluded, super-over decider counts as a win', () => {
  const r = insights(mainSet());
  eq(r.completed, 6, 'completed');
  eq(r.decisive, 5, 'decisive (m1,m2,m3,m5,m6)');
  eq(r.ties, 1, 'one tie (m4)');
  eq(r.nrs, 0, 'no no-results');
  eq(r.batFirstWins, 3, 'bat-first wins m1,m3,m5 (super over)');
  eq(r.chaseWins, 2, 'chase wins m2,m6');
  near(r.batFirstWinPct, 60, 'bat-first 3/5');
  near(r.chaseWinPct, 40, 'chase 2/5');
  eq(r.smallSample, false, '5 decisive is not small');
  const m5 = r.matches.filter(x => x.matchId === 'm5')[0];
  eq(m5.outcome, 'batFirst', 'super-over winner batted first');
  eq(m5.superOver, true, 'super-over flagged');
});

test('no-result matches count separately and stay out of denominators', () => {
  const set = mainSet();
  const nr = makeMatch({ id: 'm7', date: '2026-12-07', batFirst: 'A', runs1: 60, wkts1: 2, runs2: 0, wkts2: 0 });
  nr.match.result = { type: 'nr', winnerTeamId: null, text: 'No result',
    innings: [{ teamId: 'A', runs: 60, wickets: 2, legalBalls: 60, oversQuota: 10 }] };
  nr.score = { innings: [nr.score.innings[0]] };
  set.push(nr);
  const live = makeMatch({ id: 'm8', date: '2026-12-08', batFirst: 'A', runs1: 50, runs2: 0, status: 'live' });
  set.push(live);
  const r = insights(set);
  eq(r.completed, 7, 'live match ignored');
  eq(r.nrs, 1, 'one no-result');
  eq(r.decisive, 5, 'denominator unchanged');
  near(r.batFirstWinPct, 60, 'pct unchanged by NR');
});

test('missing toss: excluded from toss stats, included via battingFirstTeamId, coverage reported', () => {
  const r = insights(mainSet());
  eq(r.tossRecorded, 5, 'toss recorded in 5 of 6');
  eq(r.tossMissing, 1, 'm6 has no toss');
  eq(r.batFirstKnown, 6, 'batting first known for all');
  const m6 = r.matches.filter(x => x.matchId === 'm6')[0];
  eq(m6.outcome, 'chase', 'm6 still counts as a chase win');
  eq(m6.tossWinnerTeamId, null, 'm6 toss empty');
});

test('toss-decision outcomes: choices, toss-winner win rate, bat vs bowl splits', () => {
  const r = insights(mainSet());
  eq(r.toss.choseBat, 4, 'bat chosen m1,m2,m4,m5');
  eq(r.toss.choseBowl, 1, 'bowl chosen m3');
  // Decisive toss-recorded: m1 (A bat, A won), m2 (B bat, B lost),
  // m3 (B bowl, B lost), m5 (A bat, A won). m4 tie excluded.
  eq(r.toss.winnerDecisive, 4, 'decisive with toss');
  eq(r.toss.winnerWins, 2, 'toss winner won m1,m5');
  near(r.toss.winnerWinPct, 50, 'toss-winner 2/4');
  eq(r.toss.batDecisive, 3, 'bat-choice decisive m1,m2,m5');
  eq(r.toss.batWins, 2, 'bat-choice wins m1,m5');
  near(r.toss.batWinPct, 200 / 3, 'bat-choice 2/3');
  eq(r.toss.bowlDecisive, 1, 'bowl-choice decisive m3');
  eq(r.toss.bowlWins, 0, 'bowl-choice lost');
  eq(r.toss.bowlWinPct, 0, 'bowl-choice 0%');
});

test('scoring environment: averages, margins, highest chase, lowest defended', () => {
  const r = insights(mainSet());
  const env = r.environment;
  eq(env.firstInningsCount, 6, 'all six first innings completed');
  near(env.avgFirstInnings, (120 + 90 + 150 + 110 + 100 + 80) / 6, 'avg first-innings total');
  eq(env.defendCount, 2, 'defend wins m1,m3 (super over excluded)');
  near(env.avgDefendMarginRuns, 15, 'margins 20 and 10');
  eq(env.chaseCount, 2, 'chase wins m2,m6');
  near(env.avgChaseMarginWickets, 7.5, '7 and 8 wickets in hand');
  near(env.avgChaseBallsRemaining, 33, '30 and 36 balls remaining');
  eq(env.superOverWins, 1, 'one super-over decider');
  eq(env.highestChase.matchId, 'm2', 'highest chase is 91');
  eq(env.highestChase.target, 91, 'target chased');
  eq(env.highestChase.teamName, 'Alpha', 'Alpha chased');
  eq(env.lowestDefended.matchId, 'm1', 'lowest defended is 120');
  eq(env.lowestDefended.runs, 120, 'defended 120');
  const m1 = r.matches.filter(x => x.matchId === 'm1')[0];
  eq(m1.marginRuns, 20, 'm1 margin 20 runs');
  const m2 = r.matches.filter(x => x.matchId === 'm2')[0];
  eq(m2.marginWickets, 7, 'm2 margin 7 wickets');
  eq(m2.ballsRemaining, 30, 'm2 30 balls remaining');
});

test('rain-revised match counts normally with margin from par', () => {
  // Alpha 150, revised target 100 (par 99), Beta 90: defend by 9.
  const rev = makeMatch({ id: 'r1', date: '2026-12-10', batFirst: 'A',
    runs1: 150, wkts1: 6, runs2: 90, wkts2: 8, target: 100, revised: true });
  const r = insights([rev]);
  eq(r.batFirstWins, 1, 'revised defend win');
  eq(r.matches[0].marginRuns, 9, 'margin from par 99-90');
  eq(r.matches[0].revised, true, 'revised flagged');
  eq(r.environment.lowestDefended.effectiveRuns, 99, 'effective defended = par');
  eq(r.environment.lowestDefended.runs, 150, 'actual total kept');
  eq(r.environment.lowestDefended.revised, true, 'revised defended flagged');
});

test('per-team toss luck', () => {
  const r = insights(mainSet());
  const a = r.tossLuck.filter(x => x.teamId === 'A')[0];
  const b = r.tossLuck.filter(x => x.teamId === 'B')[0];
  eq(a.played, 6, 'Alpha played 6');
  eq(a.tossPlayed, 5, 'Alpha toss-recorded 5');
  eq(a.tossesWon, 3, 'Alpha won tosses m1,m4,m5');
  near(a.tossWinPct, 60, 'Alpha 3/5');
  eq(a.choseBat, 3, 'Alpha always chose bat');
  eq(a.winsAfterWinningToss, 2, 'Alpha won after winning toss m1,m5');
  eq(b.tossesWon, 2, 'Beta won tosses m2,m3');
  eq(b.choseBat, 1, 'Beta chose bat once');
  eq(b.choseBowl, 1, 'Beta chose bowl once');
  eq(r.tossLuck[0].teamId, 'A', 'Alpha tops toss luck');
});

test('small-sample guard: fewer than 3 decisive leads with counts', () => {
  const r = insights(mainSet().slice(0, 2));
  eq(r.decisive, 2, 'two decisive');
  eq(r.smallSample, true, 'small sample under 3');
  const html = TossInsights.tournamentHTML(r, {});
  has(html, 'Small sample', 'small-sample note shown');
  has(html, '1/2', 'counts lead');
  const r3 = insights(mainSet().slice(0, 3));
  eq(r3.smallSample, false, '3 decisive is enough');
  ok(TossInsights.tournamentHTML(r3, {}).indexOf('Small sample') === -1, 'no note at 3');
  eq(TossInsights.pctText(7, 11), '64% (7/11)', 'pct with counts');
  eq(TossInsights.pctText(0, 0), '—', 'no denominator');
});

test('batting first falls back to first innings; result.innings fallback works without scores', () => {
  const set = mainSet().slice(0, 3);
  set.forEach(x => { x.match.battingFirstTeamId = null; });
  const r = insights(set);
  eq(r.batFirstWins, 2, 'fallback finds bat-first wins');
  eq(r.chaseWins, 1, 'fallback finds chase win');
  // No scores at all: stored result.innings summaries carry it.
  const matches = set.map(x => x.match);
  const r2 = TossInsights.computeTossInsights(TOURNAMENT, matches, {}, { settings: mkSettings() });
  eq(r2.batFirstWins, 2, 'result.innings fallback bat-first wins');
  eq(r2.chaseWins, 1, 'result.innings fallback chase win');
  near(r2.environment.avgFirstInnings, 120, 'fallback average (120+90+150)/3');
});

test('deterministic: same input, same output; empty states safe', () => {
  const a = insights(mainSet()), b = insights(mainSet());
  eq(JSON.stringify(a), JSON.stringify(b), 'deterministic');
  const empty = TossInsights.computeTossInsights(TOURNAMENT, [], {}, {});
  eq(empty.completed, 0, 'empty completed');
  eq(empty.batFirstWinPct, null, 'empty pct null');
  eq(TossInsights.tournamentHTML(empty, {}), '', 'empty HTML');
  const junk = TossInsights.computeTossInsights(null, [null, { id: 'x' }], null, null);
  eq(junk.completed, 0, 'junk input safe');
});

test('HTML: split bar, tables, coverage, escaping, Bangla labels with Bengali digits', () => {
  const r = insights(mainSet());
  const html = TossInsights.tournamentHTML(r, {
    titleFor: id => 'Match <' + id + '>'
  });
  has(html, 'toss-split-bat', 'split bar bat segment');
  has(html, 'width:60.0%', 'bat-first width 60%');
  has(html, '60% (3/5)', 'bat-first pct with counts');
  has(html, 'based on 5 of 6', 'coverage line');
  has(html, 'Highest successful chase', 'highest chase heading');
  has(html, 'Match &lt;m2&gt;', 'match title escaped');
  has(html, 'Toss luck by team', 'toss luck table');
  ok(html.indexOf('Match <m2>') === -1, 'no unescaped title');
  const bn = TossInsights.tournamentHTML(r, {
    t: (k, v) => I18n.t('bn', k, v),
    num: v => I18n.digits(v, 'bn')
  });
  has(bn, I18n.t('bn', 'toss.title') === 'toss.title' ? '' : I18n.t('bn', 'toss.batFirst'), 'Bangla label used');
  has(bn, '৬০%', 'Bengali digits in percentage');
  ok(bn.indexOf('Batting first') === -1, 'no English label leak in Bangla mode');
});

test('UI wiring: script order, Stats card, icons, i18n parity, token-only styles', () => {
  const pub = path.join(__dirname, '..', 'public');
  const indexHtml = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(pub, 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(pub, 'css', 'styles.css'), 'utf8');
  ok(indexHtml.indexOf('js/tossinsights.js') > indexHtml.indexOf('js/bowlingspells.js'), 'script after bowlingspells');
  ok(indexHtml.indexOf('js/tossinsights.js') < indexHtml.indexOf('js/app.js'), 'script before app');
  has(appJs, 'TossInsights.computeTossInsights', 'Stats computes insights');
  has(appJs, 'TossInsights.tournamentHTML', 'Stats renders card');
  has(appJs, "ic('coin')", 'coin icon on card');
  const Icons = require('../public/js/icons.js');
  ok(Icons.has('coin'), 'coin icon exists');
  ok(Icons.icon('coin').indexOf('<svg') === 0, 'coin renders svg');
  ['toss.title', 'toss.batFirst', 'toss.chasing', 'toss.coverage', 'toss.smallSample',
   'toss.highestChase', 'toss.lowestDefended', 'toss.luck'].forEach(k => {
    ok(I18n.STRINGS.en[k], 'en key ' + k);
    ok(I18n.STRINGS.bn[k], 'bn key ' + k);
  });
  const tossCss = css.slice(css.indexOf('.toss-split'));
  ok(tossCss.indexOf('var(--chart-1)') !== -1, 'bat segment uses chart token');
  ok(tossCss.indexOf('var(--chart-2)') !== -1, 'chase segment uses chart token');
  const tossBlock = css.slice(css.indexOf('/* toss & chase insights'), css.indexOf('/* toss & chase insights') + 2000);
  ok(!/#[0-9A-Fa-f]{6}/.test(tossBlock), 'toss styles are token-only (no raw hex)');
  has(css, 'print-color-adjust', 'split bar prints in colour');
});

console.log('\ntossinsights: ' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
