/*
 * tests/playerform.test.js — Player form graph (v9.34.0): last-5
 * batting/bowling extraction through real scoring replay (order,
 * DNB exclusion, not-out flags), Hot/Steady/Cold/New badge
 * thresholds incl. tiny-sample guards, streaks, tournament-scoped
 * form and In-form leaders, SVG sparkline shape (points, not-out
 * markers, empty state, team colour), super-over exclusion,
 * determinism, and UI/i18n/CSS wiring.
 * Run: node tests/playerform.test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const Settings = require('../public/js/settings.js');
const Scoring = require('../public/js/scoring.js');
const Career = require('../public/js/career.js');
const PlayerForm = require('../public/js/playerform.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok - ' + name); }
  catch (e) { failed++; console.log('  FAIL - ' + name + '\n       ' + e.message); }
}
function eq(actual, expected, msg) {
  if (actual !== expected) throw new Error((msg || '') + ' expected ' + JSON.stringify(expected) + ' got ' + JSON.stringify(actual));
}
function ok(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function has(hay, needle, msg) { ok(String(hay).indexOf(needle) !== -1, (msg || '') + ' missing ' + JSON.stringify(needle)); }
function count(hay, needle) { return String(hay).split(needle).length - 1; }
function near(actual, expected, msg) {
  if (Math.abs(actual - expected) > 1e-9) throw new Error((msg || '') + ' expected ' + expected + ' got ' + actual);
}

const SETTINGS = Object.assign({}, Settings.DEFAULT_SETTINGS,
  { oversPerInnings: 3, playersPerTeam: 6, squadSize: 6, maxOversPerBowlerMode: 'off' });

function makeInnings(opts) {
  const cfg = { battingTeamId: opts.battingTeamId, bowlingTeamId: opts.bowlingTeamId,
    battingOrder: opts.battingOrder, bowlingXI: opts.bowlingXI,
    openingStrikerId: opts.striker, openingNonStrikerId: opts.nonStriker,
    openingBowlerId: opts.bowler, settings: opts.settings,
    target: opts.target == null ? null : opts.target, playerNames: opts.names || {} };
  const st = Scoring.createState(cfg);
  const stored = [];
  opts.balls.forEach(spec => {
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
  return { battingTeamId: opts.battingTeamId, bowlingTeamId: opts.bowlingTeamId,
    battingOrder: opts.battingOrder, bowlingXI: opts.bowlingXI,
    openingStrikerId: opts.striker, openingNonStrikerId: opts.nonStriker,
    openingBowlerId: opts.bowler, target: opts.target == null ? null : opts.target, balls: stored };
}
function playersOf(prefix, names, teamId) {
  return names.map((n, i) => ({ id: prefix + (i + 1), name: n, teamId, role: '' }));
}
function namesMap(players) { const m = {}; players.forEach(p => { m[p.id] = p.name; }); return m; }
function decomposeEven(runs) {
  const balls = [];
  let rem = runs;
  while (rem >= 6) { balls.push(6); rem -= 6; }
  if (rem === 4) balls.push(4);
  if (rem === 2) balls.push(2);
  return balls;
}
/* Dynamic innings builders: each ball is decided from the live
 * scoring state, so strike rotation at over ends can never steal
 * the hero's runs or wickets. */
function buildDynamic(cfg, decide, incomingQueue, bowlerForOver) {
  const st = Scoring.createState(cfg);
  const stored = [];
  let guard = 0;
  while (!st.inningsEnded && guard++ < 300) {
    const spec = decide(st) || {};
    const b = { batRuns: spec.batRuns || 0, extraType: null, extraRuns: 0, wicket: null,
      bowlerId: st.bowlerId, strikerId: st.strikerId, nonStrikerId: st.nonStrikerId };
    if (st.pendingBowler) b.bowlerId = bowlerForOver(Math.floor((st.legalBalls || 0) / 6));
    if (st.pendingBatterEnd === 'striker') b.strikerId = incomingQueue.shift();
    if (st.pendingBatterEnd === 'nonstriker') b.nonStrikerId = incomingQueue.shift();
    if (spec.wicket) {
      b.wicket = { type: spec.wicket, outEnd: 'striker',
        outPlayerId: b.strikerId, fielderId: null };
    }
    const r = Scoring.applyBall(st, JSON.parse(JSON.stringify(b)));
    if (!r.ok) throw new Error('ball failed: ' + r.error + ' spec=' + JSON.stringify(spec));
    stored.push(b);
  }
  return { battingTeamId: cfg.battingTeamId, bowlingTeamId: cfg.bowlingTeamId,
    battingOrder: cfg.battingOrder, bowlingXI: cfg.bowlingXI,
    openingStrikerId: cfg.openingStrikerId, openingNonStrikerId: cfg.openingNonStrikerId,
    openingBowlerId: cfg.openingBowlerId, target: cfg.target == null ? null : cfg.target,
    balls: stored };
}
function heroBattingInnings(A6, B6, NAMES, runs, out, dnb) {
  const order = dnb ? ['a2', 'a3', 'a4', 'a5', 'a6', 'a1'] : A6;
  const cfg = { battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: order, bowlingXI: B6,
    openingStrikerId: order[0], openingNonStrikerId: order[1], openingBowlerId: 'b6',
    settings: SETTINGS, target: null, playerNames: NAMES };
  const bowlers = ['b6', 'b5', 'b4'];
  let first = true;
  return buildDynamic(cfg, st => {
    if (dnb) { const r = first ? 4 : 0; first = false; return { batRuns: r }; }
    const heroRuns = st.batting.a1 ? st.batting.a1.runs : 0;
    if (heroRuns < runs) {
      return { batRuns: st.strikerId === 'a1' ? Math.min(6, runs - heroRuns) : 1 };
    }
    if (out && !(st.batting.a1 && st.batting.a1.out)) {
      return st.strikerId === 'a1' ? { wicket: 'bowled' } : { batRuns: 1 };
    }
    return { batRuns: 0 };
  }, order.slice(2), over => bowlers[over % bowlers.length]);
}
function heroBowlingInnings(A6, B6, NAMES, wkts, runs) {
  const cfg = { battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B6, bowlingXI: A6,
    openingStrikerId: 'b1', openingNonStrikerId: 'b2', openingBowlerId: 'a1',
    settings: SETTINGS, target: 999, playerNames: NAMES };
  return buildDynamic(cfg, st => {
    if (st.bowlerId !== 'a1') return { batRuns: 0 };
    const bw = st.bowling.a1 || { wickets: 0, runs: 0 };
    if (bw.wickets < wkts) return { wicket: 'bowled' };
    if (bw.runs < runs) return { batRuns: Math.min(6, runs - bw.runs) };
    return { batRuns: 0 };
  }, ['b3', 'b4', 'b5', 'b6'], over => (over === 1 ? 'a4' : 'a1'));
}
function formMatch(id, date, bat, bowl, superOver) {
  const A = playersOf('a', ['Hero', 'A2', 'A3', 'A4', 'A5', 'A6'], 'A');
  const B = playersOf('b', ['B1', 'B2', 'B3', 'B4', 'B5', 'B6'], 'B');
  const NAMES = namesMap(A.concat(B));
  const A6 = A.map(p => p.id), B6 = B.map(p => p.id);
  const inn1 = heroBattingInnings(A6, B6, NAMES, bat.runs, bat.out, bat.dnb);
  const inn2 = heroBowlingInnings(A6, B6, NAMES, bowl.wkts, bowl.runs);
  const innings = [inn1, inn2];
  if (superOver) {
    const so = JSON.parse(JSON.stringify(inn1));
    so.superOver = true; so.superOverRound = 1; so.superOverPart = 1;
    innings.push(so);
  }
  return { id, tournamentId: 'tf', teamAId: 'A', teamBId: 'B', status: 'completed', date,
    playingXI: { A: A6.slice(), B: B6.slice() },
    result: { type: 'win', winnerTeamId: 'A', text: 'Alpha won' },
    _score: { matchId: id, innings, currentInnings: innings.length - 1, status: 'completed' } };
}
function tournamentOf(id, name, matches) {
  const A = playersOf('a', ['Hero', 'A2', 'A3', 'A4', 'A5', 'A6'], 'A');
  const B = playersOf('b', ['B1', 'B2', 'B3', 'B4', 'B5', 'B6'], 'B');
  return { id, name, teams: [{ id: 'A', name: 'Alpha' }, { id: 'B', name: 'Beta' }],
    players: A.concat(B) };
}
function mainCareer() {
  const specs = [
    ['f1', '2026-01-01', { runs: 10, out: true }, { wkts: 1, runs: 12 }],
    ['f2', '2026-01-02', { runs: 20, out: true }, { wkts: 0, runs: 18 }],
    ['f3', '2026-01-03', { dnb: true }, { wkts: 2, runs: 10 }],
    ['f4', '2026-01-04', { runs: 30, out: false }, { wkts: 3, runs: 12 }],
    ['f5', '2026-01-05', { runs: 5, out: true }, { wkts: 1, runs: 6 }],
    ['f6', '2026-01-06', { runs: 40, out: true }, { wkts: 0, runs: 20 }],
    ['f7', '2026-01-07', { runs: 35, out: false }, { wkts: 2, runs: 8 }]
  ];
  const matches = specs.map((s, i) => formMatch(s[0], s[1], s[2], s[3], i === 6));
  const t1 = tournamentOf('tf', 'Form Cup', matches);
  const m8 = formMatch('f8', '2026-02-01', { runs: 50, out: false }, { wkts: 4, runs: 6 });
  const m9 = formMatch('f9', '2026-02-02', { runs: 60, out: true }, { wkts: 1, runs: 24 });
  const t2 = tournamentOf('tf2', 'Second Cup', [m8, m9]);
  const scores = {};
  matches.concat([m8, m9]).forEach(m => { scores[m.id] = m._score; });
  return Career.computeCareerStats(
    [{ id: 'tf', name: 'Form Cup', tournament: t1, matches },
     { id: 'tf2', name: 'Second Cup', tournament: t2, matches: [m8, m9] }],
    scores, { globalSettings: Settings.DEFAULT_SETTINGS });
}
function heroOf(career) { return Career.findPlayer(career.players, Career.keyForName('Hero')); }

console.log('Player form tests');

test('last-5 extraction: chronological order, DNB excluded, not-out flags, super over excluded', () => {
  const career = mainCareer();
  const hero = heroOf(career);
  const form = PlayerForm.formForPlayer(hero, { sourceId: 'tf' });
  eq(form.batting.series.map(s => s.runs).join(','), '10,20,30,5,40,35', 'chronological batting series');
  eq(form.batting.series.map(s => (s.notOut ? '*' : '')).join(','), ',,*, , ,*'.replace(/ /g, ''), 'not-out flags');
  eq(form.batting.last5.map(s => PlayerForm.scoreText(s)).join(','), '20,30*,5,40,35*', 'last 5 scores');
  eq(form.batting.dnbCount, 1, 'one DNB appearance counted in the note');
  eq(form.batting.career.runs, 140, 'super-over runs excluded (140, not 175)');
  eq(form.batting.last5Agg.runs, 130, 'last-5 runs');
  eq(form.batting.last5Agg.dismissals, 3, 'last-5 dismissals');
  near(form.batting.last5Agg.ave, 130 / 3, 'last-5 average');
  near(form.batting.career.ave, 35, 'career average');
  eq(form.bowling.series.map(s => s.wickets).join(','), '1,0,2,3,1,0,2', 'chronological bowling series');
  eq(form.bowling.last5.map(s => PlayerForm.figureText(s)).join(','), '2/10,3/12,1/6,0/20,2/8', 'last 5 figures');
  eq(form.bowling.last5Agg.wickets, 8, 'last-5 wickets');
  eq(form.bowling.last5Agg.runs, 56, 'last-5 runs conceded');
  near(form.bowling.career.econ, 86 / 14, 'career economy (86 off 84 balls)');
  eq(form.batting.streak, 2, 'two straight 30+ scores (35*, 40)');
  eq(form.bowling.streak, 1, 'wicket streak broken by the 0-wicket innings');
  eq(form.batting.badge, 'steady', 'last-3 ave 40 is under 1.5x career 35');
  eq(form.bowling.badge, 'steady', 'no hot/cold bowling signal');
  eq(form.overall, 'steady', 'overall steady');
});

test('form aggregates agree with the career record', () => {
  const career = mainCareer();
  const hero = heroOf(career);
  const form = PlayerForm.formForPlayer(hero);
  eq(form.batting.career.runs, hero.bat.runs, 'runs agree');
  eq(form.batting.career.inns, hero.bat.inns, 'innings agree');
  eq(form.batting.career.notOuts, hero.bat.no, 'not-outs agree');
  near(form.batting.career.ave, hero.bat.ave, 'average agrees');
  eq(form.bowling.career.wickets, hero.bowl.wkts, 'wickets agree');
  eq(form.bowling.career.runs, hero.bowl.runs, 'bowling runs agree');
  near(form.bowling.career.econ, hero.bowl.econ, 'economy agrees');
  eq(form.batting.series.map(s => s.runs).join(','), '10,20,30,5,40,35,50,60', 'career series spans both tournaments');
  eq(form.batting.last5.map(s => PlayerForm.scoreText(s)).join(','), '5,40,35*,50*,60', 'career last 5 crosses tournaments');
  eq(form.batting.streak, 4, 'career 30+ streak reaches back through 35* and 40');
});

test('batting badge thresholds and tiny-sample guards', () => {
  const B = PlayerForm.battingBadge;
  eq(B({ inns: 2, ave: 20 }, { inns: 2, runs: 90, dismissals: 2, ave: 45 }), 'new', 'under 3 career innings is New');
  eq(B({ inns: 10, ave: 20 }, { inns: 3, runs: 90, dismissals: 3, ave: 30 }), 'hot', 'exactly 1.5x average with 30+ runs is Hot');
  eq(B({ inns: 10, ave: 10 }, { inns: 3, runs: 24, dismissals: 1, ave: 24 }), 'steady', 'hot ratio but under 30 runs stays Steady');
  eq(B({ inns: 10, ave: 20 }, { inns: 3, runs: 30, dismissals: 0, ave: null }), 'hot', '30 not-out runs is Hot');
  eq(B({ inns: 10, ave: 20 }, { inns: 3, runs: 29, dismissals: 0, ave: null }), 'steady', '29 not-out runs is not Hot');
  eq(B({ inns: 10, ave: 20 }, { inns: 3, runs: 30, dismissals: 3, ave: 10 }), 'cold', 'exactly 0.5x average with 3 dismissals is Cold');
  eq(B({ inns: 10, ave: 20 }, { inns: 3, runs: 33, dismissals: 3, ave: 11 }), 'steady', 'just above 0.5x stays Steady');
  eq(B({ inns: 10, ave: 20 }, { inns: 3, runs: 10, dismissals: 2, ave: 5 }), 'steady', 'cold ratio needs 3 dismissals');
  eq(B({ inns: 5, ave: null }, { inns: 3, runs: 12, dismissals: 0, ave: null }), 'steady', 'never-dismissed low scorer is Steady, not judged by ratio');
});

test('bowling badge thresholds and overs guard', () => {
  const W = PlayerForm.bowlingBadge;
  eq(W({ inns: 2, econ: 8 }, { inns: 2, wickets: 9, legalBalls: 60, econ: 4 }), 'new', 'under 3 bowling innings is New');
  eq(W({ inns: 10, econ: 8 }, { inns: 3, wickets: 5, legalBalls: 18, econ: 12 }), 'hot', '5 wickets in last 3 is Hot regardless of economy');
  eq(W({ inns: 10, econ: 8 }, { inns: 3, wickets: 2, legalBalls: 30, econ: 6 }), 'hot', 'exactly 0.75x economy over 5 overs is Hot');
  eq(W({ inns: 10, econ: 8 }, { inns: 3, wickets: 2, legalBalls: 29, econ: 6 }), 'steady', 'economy route needs 5 overs');
  eq(W({ inns: 10, econ: 8 }, { inns: 3, wickets: 1, legalBalls: 30, econ: 11.2 }), 'cold', 'exactly 1.4x economy, 5 overs, 1 wicket is Cold');
  eq(W({ inns: 10, econ: 8 }, { inns: 3, wickets: 2, legalBalls: 30, econ: 11.2 }), 'steady', '2 wickets saves the Cold badge');
  eq(W({ inns: 10, econ: 8 }, { inns: 3, wickets: 0, legalBalls: 30, econ: 11.19 }), 'steady', 'just under 1.4x stays Steady');
  eq(W({ inns: 10, econ: 8 }, { inns: 3, wickets: 0, legalBalls: 29, econ: 16 }), 'steady', 'cold route needs 5 overs');
});

test('overall badge: stronger signal wins, hot-vs-cold cancels, New abstains', () => {
  const O = PlayerForm.overallBadge;
  eq(O('hot', 'cold'), 'steady', 'hot batting + cold bowling = Steady');
  eq(O('cold', 'hot'), 'steady', 'cold batting + hot bowling = Steady');
  eq(O('hot', 'steady'), 'hot', 'hot beats steady');
  eq(O('cold', 'steady'), 'steady', 'steady beats cold');
  eq(O('cold', 'cold'), 'cold', 'both cold is Cold');
  eq(O('new', 'hot'), 'hot', 'New abstains');
  eq(O('new', 'cold'), 'cold', 'New abstains against Cold');
  eq(O('new', 'new'), 'new', 'both New is New');
});

test('streaks count backwards from the latest innings', () => {
  eq(PlayerForm.battingStreak([{ runs: 50 }, { runs: 31 }, { runs: 30 }, { runs: 29 }]), 0, 'latest under 30 means no streak');
  eq(PlayerForm.battingStreak([{ runs: 5 }, { runs: 30 }, { runs: 44 }]), 2, '30 counts, 29 would break');
  eq(PlayerForm.bowlingStreak([{ wickets: 2 }, { wickets: 1 }, { wickets: 0 }]), 0, 'latest wicketless means no streak');
  eq(PlayerForm.bowlingStreak([{ wickets: 0 }, { wickets: 3 }, { wickets: 1 }]), 2, 'two straight wicket innings');
  eq(PlayerForm.battingStreak([]), 0, 'empty series streak 0');
});

test('tournament-scoped form and In-form leaders', () => {
  const career = mainCareer();
  const hero = heroOf(career);
  const scoped = PlayerForm.formForPlayer(hero, { sourceId: 'tf2' });
  eq(scoped.batting.series.map(s => s.runs).join(','), '50,60', 'scoped series only Second Cup');
  eq(scoped.batting.badge, 'new', 'two scoped innings is New');
  eq(scoped.bowling.series.map(s => s.wickets).join(','), '4,1', 'scoped bowling series');
  const inForm = PlayerForm.tournamentInForm(career.players, 'tf', 5);
  ok(inForm.batters.length >= 1 && inForm.batters.length <= 5, 'at most five batters');
  eq(inForm.batters[0].name, 'Hero', 'Hero leads Form Cup last-5 runs');
  eq(inForm.batters[0].batting.last5Agg.runs, 130, 'leader last-5 runs');
  ok(inForm.batters.every(f => f.sourceId === 'tf'), 'leaders are tournament-scoped');
  const runs = inForm.batters.map(f => f.batting.last5Agg.runs);
  eq(runs.join(','), runs.slice().sort((a, b) => b - a).join(','), 'batters sorted by last-5 runs');
  eq(inForm.bowlers[0].name, 'Hero', 'Hero leads Form Cup last-5 wickets');
  eq(inForm.bowlers[0].bowling.last5Agg.wickets, 8, 'leader last-5 wickets');
  const none = PlayerForm.tournamentInForm(career.players, 'no-such-tournament', 5);
  eq(none.batters.length, 0, 'unknown tournament has no batters');
  eq(none.bowlers.length, 0, 'unknown tournament has no bowlers');
});

test('batting sparkline: points, not-out markers, colour, accessibility', () => {
  const career = mainCareer();
  const form = PlayerForm.formForPlayer(heroOf(career), { sourceId: 'tf' });
  const svg = PlayerForm.battingSparklineSVG(form.batting.last5, { color: '#12315E' });
  has(svg, 'role="img"', 'accessible role');
  has(svg, '<title>', 'title element');
  has(svg, '30*', 'not-out score in title text');
  eq(count(svg, 'class="form-spark-point'), 5, 'five point markers');
  eq(count(svg, 'form-spark-notout'), 2, 'two not-out markers (30* and 35*)');
  const poly = svg.match(/<polyline[^>]*points="([^"]+)"/);
  ok(poly, 'line drawn');
  eq(poly[1].trim().split(/\s+/).length, 5, 'five line points');
  has(svg, 'stroke:#12315E', 'team colour applied to the line');
  has(svg, 'form-spark-area', 'area under the line');
  const tiny = PlayerForm.battingSparklineSVG(form.batting.last5, { width: 64, height: 20 });
  has(tiny, 'viewBox="0 0 64 20"', 'directory size honoured');
  ok(tiny.indexOf('form-spark-value') === -1, 'no value labels at directory size');
  const bad = PlayerForm.battingSparklineSVG(form.batting.last5, { color: 'red;evil' });
  ok(bad.indexOf('evil') === -1, 'invalid colour never reaches the SVG');
});

test('bowling sparkline and empty/single states', () => {
  const career = mainCareer();
  const form = PlayerForm.formForPlayer(heroOf(career), { sourceId: 'tf' });
  const svg = PlayerForm.bowlingSparklineSVG(form.bowling.last5, {});
  eq(count(svg, '<rect class="form-spark-bar'), 5, 'five wickets bars');
  eq(count(svg, 'form-spark-bar-zero'), 1, 'one zero-wicket bar marked');
  has(svg, '3/12', 'figure in bar title');
  has(svg, 'econ', 'economy in bar title');
  const empty = PlayerForm.battingSparklineSVG([], {});
  has(empty, 'form-spark-empty', 'empty batting state');
  ok(empty.indexOf('<polyline') === -1, 'no line when empty');
  has(empty, 'No innings yet', 'empty text');
  const emptyBowl = PlayerForm.bowlingSparklineSVG(null, {});
  has(emptyBowl, 'form-spark-empty', 'null bowling series is the empty state');
  const single = PlayerForm.battingSparklineSVG(form.batting.last5.slice(0, 1), {});
  eq(count(single, 'class="form-spark-point'), 1, 'single point drawn');
  ok(single.indexOf('<polyline') === -1, 'no line for a single point');
  const evil = PlayerForm.battingSparklineSVG(
    [{ runs: 7, balls: 3, out: true, notOut: false, opponentName: '<b>X</b>', date: '2026-01-01' }], {});
  ok(evil.indexOf('<b>X</b>') === -1 && evil.indexOf('&lt;b&gt;') !== -1, 'opponent names are escaped');
});

test('deterministic and empty-player safe', () => {
  const career = mainCareer();
  const hero = heroOf(career);
  eq(JSON.stringify(PlayerForm.formForPlayer(hero)), JSON.stringify(PlayerForm.formForPlayer(hero)), 'same input, same form');
  const svg1 = PlayerForm.battingSparklineSVG(PlayerForm.formForPlayer(hero).batting.last5, {});
  const svg2 = PlayerForm.battingSparklineSVG(PlayerForm.formForPlayer(hero).batting.last5, {});
  eq(svg1, svg2, 'same sparkline bytes');
  const blank = PlayerForm.formForPlayer({ key: 'x', name: 'X', matches: [] });
  eq(blank.overall, 'new', 'no matches is New');
  eq(blank.batting.dnbCount, 0, 'no DNB without matches');
  eq(PlayerForm.formForPlayer(null).overall, 'new', 'null player is safe');
  eq(PlayerForm.findForm([blank], 'x'), blank, 'findForm hit');
  eq(PlayerForm.findForm([blank], 'y'), null, 'findForm miss');
});

test('UI wiring: script order, profile card, directory column, Stats In-form, i18n, styles', () => {
  const root = path.join(__dirname, '..');
  const index = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'public/css/styles.css'), 'utf8');
  const i18n = fs.readFileSync(path.join(root, 'public/js/i18n.js'), 'utf8');
  ok(index.indexOf('js/career.js') < index.indexOf('js/playerform.js'), 'playerform.js loads after career.js');
  ok(index.indexOf('js/playerform.js') < index.indexOf('js/app.js'), 'playerform.js loads before app.js');
  has(app, 'PlayerForm.formForPlayer', 'form computed in the app');
  has(app, 'PlayerForm.tournamentInForm', 'Stats In-form uses tournament-scoped form');
  has(app, 'form-card', 'profile form card');
  has(app, "T('form.title')", 'localized form title');
  has(app, "T('form.inFormTitle')", 'localized In-form title');
  has(app, 'form-badge-', 'badge classes rendered');
  has(app, "ic('fire')", 'hot badge uses the fire SVG icon');
  has(app, 'battingSparklineSVG', 'batting sparkline rendered');
  has(app, 'bowlingSparklineSVG', 'bowling sparkline rendered');
  has(app, 'width: 64, height: 20', 'directory sparkline is 64x20');
  const keys = ['form.title', 'form.hot', 'form.steady', 'form.cold', 'form.new',
    'form.inFormTitle', 'form.hotBatters', 'form.hotBowlers', 'form.dnbNote',
    'form.streakBat', 'form.streakBowl', 'form.last5VsCareer', 'form.sparkBatTitle'];
  keys.forEach(k => {
    ok(count(i18n, "'" + k + "':") >= 2, 'en+bn parity for ' + k);
  });
  ['.form-card', '.form-badge-hot', '.form-badge-cold', '.form-spark-line',
   '.form-spark-notout', '.form-spark-bar', '.form-spark-empty'].forEach(sel => {
    has(css, sel, 'style for ' + sel);
  });
  const formCss = css.slice(css.indexOf('.form-card'), css.indexOf('.form-card') + 2600);
  ok(formCss.indexOf('#') === -1, 'form styles use hub tokens, no hard-coded colours');
  const printBlock = css.slice(css.indexOf('@media print'));
  has(printBlock, '.form-card', 'form card prints');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
