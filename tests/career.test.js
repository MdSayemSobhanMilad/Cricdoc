/*
 * tests/career.test.js — Player career stats across tournaments
 * (FR-STA-07…09): name-normalized identity merging (case/spacing
 * variants combine, different names and orphan ids do not), career
 * aggregates agreeing with the tournament Stats tab, HS and BBI across
 * tournaments, ducks and five-wicket hauls, MoM counts, per-tournament
 * breakdowns summing to the career, match-by-match lines (incl. DNB
 * appearances), super-over exclusion, leader tie-breaks, search/sort
 * helpers, empty states, and UI wiring (nav, routes, visibility
 * scoping, score preloading, token-only styles).
 * Run: node tests/career.test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const Settings = require('../public/js/settings.js');
const Scoring = require('../public/js/scoring.js');
const Stats = require('../public/js/stats.js');
const Career = require('../public/js/career.js');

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

function mkSettings(over) {
  return Object.assign({}, Settings.DEFAULT_SETTINGS,
    { oversPerInnings: 2, playersPerTeam: 5, squadSize: 5 }, over || {});
}
// Build one innings meta by applying ball specs through the real engine.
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
function mkMatch(id, tid, teamAId, teamBId, innings, result, xi, date) {
  return { id, tournamentId: tid, teamAId, teamBId, status: 'completed', date: date || '',
    playingXI: xi, result,
    _score: { matchId: id, innings, currentInnings: innings.length - 1, status: 'completed' } };
}
function playersOf(prefix, names, teamId) {
  return names.map((n, i) => ({ id: prefix + (i + 1), name: n, teamId, role: '' }));
}
function namesMap(players) { const m = {}; players.forEach(p => { m[p.id] = p.name; }); return m; }

/* Tournament 1 "Cup One": Karim 52* (a1), Hasan 3 wkts (a5), Rahim 1 catch (a2). */
function cupOne() {
  const settings = mkSettings();
  const A = playersOf('a', ['Karim', 'Rahim', 'Sakib', 'Tamim', 'Hasan'], 'A');
  const B = playersOf('b', ['B1', 'B2', 'B3', 'B4', 'B5'], 'B');
  const NAMES = namesMap(A.concat(B));
  const A5 = A.map(p => p.id), B5 = B.map(p => p.id);
  const inn1 = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings, names: NAMES, balls: [
      { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 6 }, { batRuns: 1 },
      { batRuns: 6, nextBowler: 'b4' }, { batRuns: 6 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 5 }
    ] });
  const inn2 = makeInnings({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B5, bowlingXI: A5,
    striker: 'b1', nonStriker: 'b2', bowler: 'a5', settings, names: NAMES, target: 53, balls: [
      { wicket: { type: 'bowled' } },
      { wicket: { type: 'caught', fielderId: 'a2' }, incoming: 'b3' },
      { wicket: { type: 'lbw' }, incoming: 'b4' },
      { batRuns: 1, incoming: 'b5' }, { batRuns: 0 }, { batRuns: 0 },
      { batRuns: 0, nextBowler: 'a4' }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }
    ] });
  // A super-over innings full of Karim runs must never reach the career.
  const so = JSON.parse(JSON.stringify(inn1)); so.superOver = true; so.superOverRound = 1; so.superOverPart = 1;
  const m = mkMatch('c1m1', 't1', 'A', 'B', [inn1, inn2, so],
    { type: 'win', winnerTeamId: 'A', text: 'Alpha won by 51 runs', mom: { playerId: 'a1', points: 110, auto: true } },
    { A: A5.slice(), B: B5.slice() }, '2026-11-01');
  const tournament = { id: 't1', name: 'Cup One',
    teams: [{ id: 'A', name: 'Alpha' }, { id: 'B', name: 'Beta' }], players: A.concat(B) };
  return { source: { id: 't1', name: 'Cup One', tournament, matches: [m] }, match: m, tournament };
}

/* Tournament 2 "Cup Two": "KARIM" (c1, different id + case) chases with 31*. */
function cupTwo() {
  const settings = mkSettings();
  const C = playersOf('c', ['KARIM', 'C2', 'C3', 'C4', 'C5'], 'C');
  const D = playersOf('d', ['D1', 'D2', 'D3', 'D4', 'D5'], 'D');
  const NAMES = namesMap(C.concat(D));
  const C5 = C.map(p => p.id), D5 = D.map(p => p.id);
  const inn1 = makeInnings({ battingTeamId: 'D', bowlingTeamId: 'C', battingOrder: D5, bowlingXI: C5,
    striker: 'd1', nonStriker: 'd2', bowler: 'c5', settings, names: NAMES, balls: [
      { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 1 },
      { batRuns: 6, nextBowler: 'c4' }, { batRuns: 3 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }
    ] });
  const inn2 = makeInnings({ battingTeamId: 'C', bowlingTeamId: 'D', battingOrder: C5, bowlingXI: D5,
    striker: 'c1', nonStriker: 'c2', bowler: 'd5', settings, names: NAMES, target: 31, balls: [
      { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 1 }
    ] });
  const m = mkMatch('c2m1', 't2', 'C', 'D', [inn1, inn2],
    { type: 'win', winnerTeamId: 'C', text: 'Comets won by 4 wickets', mom: { playerId: 'c1', points: 60, auto: true } },
    { C: C5.slice(), D: D5.slice() }, '2026-12-01');
  const tournament = { id: 't2', name: 'Cup Two',
    teams: [{ id: 'C', name: 'Comets' }, { id: 'D', name: 'Deltas' }], players: C.concat(D) };
  return { source: { id: 't2', name: 'Cup Two', tournament, matches: [m] }, match: m };
}

/* Standalone: " Karim " (s1, padded name) is out for a duck. */
function standalone() {
  const settings = mkSettings();
  const S = playersOf('s', [' Karim ', 'S2', 'S3', 'S4', 'S5'], 'S');
  const T = playersOf('t', ['T1', 'T2', 'T3', 'T4', 'T5'], 'T');
  const NAMES = namesMap(S.concat(T));
  const S5 = S.map(p => p.id), T5 = T.map(p => p.id);
  const inn1 = makeInnings({ battingTeamId: 'S', bowlingTeamId: 'T', battingOrder: S5, bowlingXI: T5,
    striker: 's1', nonStriker: 's2', bowler: 't5', settings, names: NAMES, balls: [
      { wicket: { type: 'bowled' } },
      { batRuns: 1, incoming: 's3' }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 },
      { batRuns: 0, nextBowler: 't4' }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }
    ] });
  const inn2 = makeInnings({ battingTeamId: 'T', bowlingTeamId: 'S', battingOrder: T5, bowlingXI: S5,
    striker: 't1', nonStriker: 't2', bowler: 's5', settings, names: NAMES, target: 2, balls: [
      { batRuns: 4 }
    ] });
  const m = mkMatch('sam1', null, 'S', 'T', [inn1, inn2],
    { type: 'win', winnerTeamId: 'T', text: 'Blues won by 4 wickets', mom: { playerId: 't5', points: 35, auto: true } },
    { S: S5.slice(), T: T5.slice() }, '2026-12-05');
  const tournament = { id: '__standalone__', name: 'Standalone matches',
    teams: [{ id: 'S', name: 'Reds' }, { id: 'T', name: 'Blues' }], players: S.concat(T) };
  return { source: { id: '__standalone__', name: 'Standalone matches', tournament, matches: [m] }, match: m };
}

function allCareer() {
  const one = cupOne(), two = cupTwo(), sa = standalone();
  const scores = {};
  [one, two, sa].forEach(x => { scores[x.match.id] = x.match._score; });
  return Career.computeCareerStats([one.source, two.source, sa.source], scores,
    { globalSettings: Settings.DEFAULT_SETTINGS });
}
function byName(career, name) { return Career.findPlayer(career.players, Career.keyForName(name)); }

console.log('Career tests');

test('identity: normalization folds case and spacing, keeps distinct names apart', () => {
  eq(Career.normalizeName('  Md   Sayem  '), 'md sayem', 'collapse + trim + fold');
  eq(Career.keyForName('KARIM'), Career.keyForName(' karim '), 'same key');
  ok(Career.keyForName('Karim') !== Career.keyForName('Karim Rahman'), 'different people, different keys');
  eq(Career.normalizeName(null), '', 'null-safe');
  ok(Career.isOrphanKey(Career.orphanKey('t1', 'zz')), 'orphan key shape');
  ok(!Career.isOrphanKey(Career.keyForName('Karim')), 'name key is not an orphan key');
});

test('career merges the same player across tournaments and standalone matches', () => {
  const career = allCareer();
  eq(career.completedMatches, 3, 'three completed matches');
  eq(career.tournamentCount, 3, 'three sources');
  const karim = byName(career, 'Karim');
  ok(karim, 'Karim career exists');
  eq(karim.playerIds.length, 3, 'three per-tournament ids merged (a1, c1, s1)');
  eq(karim.mat, 3, 'matches across all sources');
  eq(karim.bat.runs, 83, 'runs 52+31+0 (super over excluded)');
  eq(karim.bat.inns, 3, 'innings');
  eq(karim.bat.no, 2, 'not-outs');
  eq(karim.bat.hs, 52, 'career HS from Cup One');
  eq(karim.bat.hsNotOut, true, 'HS was not out');
  eq(karim.bat.ave, 83, 'average from totals: 83 / 1 dismissal');
  eq(karim.bat.bf, 19, 'balls faced 12+6+1');
  eq(karim.bat.fifties, 1, 'one fifty');
  eq(karim.bat.sixes, 8, 'sixes 3+5');
  eq(karim.bat.ducks, 1, 'standalone duck counted');
  eq(karim.moms, 2, 'two MoM awards');
  eq(karim.momPoints, 170, 'MoM points summed');
  eq(karim.tournamentNames.length, 3, 'played in three sources');
  eq(karim.teams.length, 3, 'three team stints (Alpha, Comets, Reds)');
  eq(karim.firstDate, '2026-11-01', 'first match date');
  eq(karim.lastDate, '2026-12-05', 'last match date');
  ok(karim.nameVariants.indexOf('KARIM') !== -1, 'case variant recorded');
});

test('bowling, fielding and leaders across sources', () => {
  const career = allCareer();
  const hasan = byName(career, 'Hasan');
  eq(hasan.bowl.wkts, 3, 'Hasan wickets');
  eq(hasan.bowl.bbi, '3/1', 'Hasan BBI');
  eq(hasan.bowl.maidens, 0, 'Hasan maidens');
  const rahim = byName(career, 'Rahim');
  eq(rahim.field.catches, 1, 'Rahim catch');
  eq(rahim.field.total, 1, 'Rahim fielding total');
  eq(career.leaders.mostRuns.key, Career.keyForName('Karim'), 'career most runs');
  eq(career.leaders.mostWickets.key, Career.keyForName('Hasan'), 'career most wickets');
  eq(career.leaders.mostMoms.key, Career.keyForName('Karim'), 'career most MoMs');
  eq(career.leaders.mostMatches.key, Career.keyForName('Karim'), 'career most matches');
});

test('per-tournament breakdown sums to the career; match lines are faithful', () => {
  const career = allCareer();
  const karim = byName(career, 'Karim');
  eq(karim.breakdown.length, 3, 'three breakdown rows');
  eq(karim.breakdown.reduce((n, b) => n + b.bat.runs, 0), karim.bat.runs, 'breakdown runs sum');
  eq(karim.breakdown.reduce((n, b) => n + b.bat.mat, 0), karim.mat, 'breakdown matches sum');
  eq(karim.breakdown.reduce((n, b) => n + b.moms, 0), karim.moms, 'breakdown MoMs sum');
  const cupOneRow = karim.breakdown.filter(b => b.sourceId === 't1')[0];
  eq(cupOneRow.teamName, 'Alpha', 'Cup One team');
  eq(cupOneRow.bat.hs, 52, 'Cup One HS');
  eq(karim.matches.length, 3, 'three match lines');
  eq(karim.matches[0].matchId, 'sam1', 'match lines are latest first');
  const duck = karim.matches[0];
  eq(duck.batting.runs, 0, 'duck line runs');
  eq(duck.batting.out, true, 'duck line out');
  const fifty = karim.matches.filter(m => m.matchId === 'c1m1')[0];
  eq(fifty.batting.runs, 52, 'fifty line runs');
  eq(fifty.batting.balls, 12, 'fifty line balls');
  eq(fifty.mom, true, 'fifty line MoM flag');
  eq(fifty.opponentName, 'Beta', 'opponent named');
  const hasan = byName(career, 'Hasan');
  eq(hasan.matches[0].bowling.wickets, 3, 'bowling line wickets');
  eq(hasan.matches[0].bowling.runs, 1, 'bowling line runs');
});

test('DNB appearances count as matches but not innings; tables filter correctly', () => {
  const career = allCareer();
  const sakib = byName(career, 'Sakib'); // in Cup One XI, never batted or bowled
  eq(sakib.mat, 1, 'Sakib played one match');
  eq(sakib.bat.inns, 0, 'Sakib never batted');
  eq(sakib.matches[0].batting, null, 'DNB match line has no batting');
  ok(Career.battingTable(career.players).every(p => p.bat.inns > 0), 'batting table excludes DNB-only players');
  ok(Career.bowlingTable(career.players).every(p => p.bowl.inns > 0), 'bowling table excludes non-bowlers');
  ok(Career.fieldingTable(career.players).every(p => p.field.total > 0), 'fielding table excludes zeros');
  eq(Career.battingTable(career.players)[0].name, 'Karim', 'batting table sorted by runs');
  eq(Career.bowlingTable(career.players)[0].name, 'Hasan', 'bowling table sorted by wickets');
});

test('single-tournament career agrees with the tournament Stats tab', () => {
  const one = cupOne();
  const scores = { c1m1: one.match._score };
  const career = Career.computeCareerStats([one.source], scores, { globalSettings: Settings.DEFAULT_SETTINGS });
  const tstats = Stats.computeTournamentStats(one.tournament, [one.match], scores,
    { globalSettings: Settings.DEFAULT_SETTINGS });
  const tBat = pid => tstats.batting.filter(r => r.playerId === pid)[0];
  const tBowl = pid => tstats.bowling.filter(r => r.playerId === pid)[0];
  const karim = byName(career, 'Karim'), hasan = byName(career, 'Hasan');
  eq(karim.bat.runs, tBat('a1').runs, 'Karim runs agree');
  eq(karim.bat.hs, tBat('a1').hs, 'Karim HS agrees');
  eq(karim.bat.sr, tBat('a1').sr, 'Karim SR agrees');
  eq(hasan.bowl.wkts, tBowl('a5').wkts, 'Hasan wickets agree');
  eq(hasan.bowl.bbi, tBowl('a5').bbi, 'Hasan BBI agrees');
  eq(hasan.bowl.econ, tBowl('a5').econ, 'Hasan economy agrees');
  eq(karim.moms, tstats.momAwards.filter(a => a.playerId === 'a1').length, 'MoM count agrees');
});

test('most-runs leader tie-break: fewer innings wins', () => {
  const settings = mkSettings();
  const A = playersOf('a', ['P', 'A2', 'A3', 'A4', 'A5'], 'A');
  const B = playersOf('b', ['Q', 'B2', 'B3', 'B4', 'B5'], 'B');
  const NAMES = namesMap(A.concat(B));
  const A5 = A.map(p => p.id), B5 = B.map(p => p.id);
  const m1inn1 = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings, names: NAMES, balls: [
      { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 1 },
      { batRuns: 4, nextBowler: 'b4' }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 3 }, { batRuns: 0 }
    ] });
  const m1inn2 = makeInnings({ battingTeamId: 'B', bowlingTeamId: 'A',
    battingOrder: ['b2', 'b3', 'b4', 'b5', 'b1'], bowlingXI: A5,
    striker: 'b2', nonStriker: 'b3', bowler: 'a5', settings, names: NAMES, target: 41, balls: [
      { wicket: { type: 'bowled' } },
      { batRuns: 0, incoming: 'b4' }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 },
      { wicket: { type: 'bowled' } },
      { batRuns: 0, nextBowler: 'a4', incoming: 'b5' }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }
    ] });
  function chaseMatch(id) {
    const inn1 = makeInnings({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B5, bowlingXI: A5,
      striker: 'b1', nonStriker: 'b2', bowler: 'a5', settings, names: NAMES, balls: [
        { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 0 },
        { batRuns: 0, nextBowler: 'a4' }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }
      ] });
    const inn2 = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B',
      battingOrder: ['a3', 'a4', 'a5', 'a2', 'a1'], bowlingXI: B5,
      striker: 'a3', nonStriker: 'a4', bowler: 'b5', settings, names: NAMES, target: 21, balls: [
        { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 1 }, { batRuns: 4 }
      ] });
    return mkMatch(id, 't9', 'A', 'B', [inn1, inn2], { type: 'win', winnerTeamId: 'A', text: 'Alpha won' },
      { A: A5.slice(), B: B5.slice() });
  }
  const m1 = mkMatch('x1', 't9', 'A', 'B', [m1inn1, m1inn2], { type: 'win', winnerTeamId: 'A', text: 'Alpha won' },
    { A: A5.slice(), B: B5.slice() });
  const m2 = chaseMatch('x2'), m3 = chaseMatch('x3');
  const tournament = { id: 't9', name: 'Tie Cup',
    teams: [{ id: 'A', name: 'Alpha' }, { id: 'B', name: 'Beta' }], players: A.concat(B) };
  const scores = {}; [m1, m2, m3].forEach(m => { scores[m.id] = m._score; });
  const career = Career.computeCareerStats(
    [{ id: 't9', name: 'Tie Cup', tournament, matches: [m1, m2, m3] }], scores,
    { globalSettings: Settings.DEFAULT_SETTINGS });
  eq(byName(career, 'P').bat.runs, 40, 'P total runs');
  eq(byName(career, 'P').bat.inns, 1, 'P batted once');
  eq(byName(career, 'Q').bat.runs, 40, 'Q total runs');
  eq(byName(career, 'Q').bat.inns, 2, 'Q batted twice');
  eq(career.leaders.mostRuns.name, 'P', 'tie-break: fewer innings leads');
});

test('five-wicket hauls counted per innings', () => {
  const settings = mkSettings({ playersPerTeam: 6, squadSize: 6, oversPerInnings: 3 });
  const A = playersOf('a', ['A1', 'A2', 'A3', 'A4', 'A5', 'A6'], 'A');
  const B = playersOf('b', ['B1', 'B2', 'B3', 'B4', 'Bowler5', 'B6'], 'B');
  const NAMES = namesMap(A.concat(B));
  const A6 = A.map(p => p.id), B6 = B.map(p => p.id);
  const inn1 = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A6, bowlingXI: B6,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings, names: NAMES, balls: [
      { wicket: { type: 'bowled' } },
      { wicket: { type: 'bowled' }, incoming: 'a3' },
      { wicket: { type: 'bowled' }, incoming: 'a4' },
      { wicket: { type: 'bowled' }, incoming: 'a5' },
      { wicket: { type: 'bowled' }, incoming: 'a6' }
    ] });
  const inn2 = makeInnings({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B6, bowlingXI: A6,
    striker: 'b1', nonStriker: 'b2', bowler: 'a5', settings, names: NAMES, target: 1, balls: [{ batRuns: 4 }] });
  const m = mkMatch('h1', 'th', 'A', 'B', [inn1, inn2], { type: 'win', winnerTeamId: 'B', text: 'Beta won' },
    { A: A6.slice(), B: B6.slice() });
  const tournament = { id: 'th', name: 'Haul Cup',
    teams: [{ id: 'A', name: 'Alpha' }, { id: 'B', name: 'Beta' }], players: A.concat(B) };
  const career = Career.computeCareerStats(
    [{ id: 'th', name: 'Haul Cup', tournament, matches: [m] }], { h1: m._score },
    { globalSettings: Settings.DEFAULT_SETTINGS });
  const bowler = byName(career, 'Bowler5');
  eq(bowler.bowl.wkts, 5, 'five wickets');
  eq(bowler.bowl.fiveWicketHauls, 1, 'one five-wicket haul');
  eq(bowler.bowl.bbi, '5/0', 'BBI 5/0');
});

test('orphan player ids never merge across sources', () => {
  const settings = mkSettings();
  function orphanSource(sid) {
    const A5 = ['zz', 'a2', 'a3', 'a4', 'a5'], B5 = ['b1', 'b2', 'b3', 'b4', 'b5'];
    const inn1 = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
      striker: 'zz', nonStriker: 'a2', bowler: 'b5', settings, balls: [{ batRuns: 4 }, { batRuns: 2 }] });
    const m = mkMatch(sid + 'm', sid, 'A', 'B', [inn1], { type: 'win', winnerTeamId: 'A', text: 'Alpha won' },
      { A: A5.slice(), B: B5.slice() });
    const tournament = { id: sid, name: sid, teams: [{ id: 'A', name: 'Alpha' }, { id: 'B', name: 'Beta' }],
      players: playersOf('a', ['A2', 'A3', 'A4', 'A5'], 'A').map((p, i) => ({ id: 'a' + (i + 2), name: p.name, teamId: 'A' }))
        .concat(playersOf('b', ['B1', 'B2', 'B3', 'B4', 'B5'], 'B')) };
    return { source: { id: sid, name: sid, tournament, matches: [m] }, match: m };
  }
  const s1 = orphanSource('o1'), s2 = orphanSource('o2');
  const scores = {}; scores[s1.match.id] = s1.match._score; scores[s2.match.id] = s2.match._score;
  const career = Career.computeCareerStats([s1.source, s2.source], scores,
    { globalSettings: Settings.DEFAULT_SETTINGS });
  const orphans = career.players.filter(p => Career.isOrphanKey(p.key));
  eq(orphans.length, 2, 'same orphan id in two sources stays two careers');
  ok(orphans.every(p => p.bat.runs === 6), 'each orphan keeps only its own runs');
});

test('search and sort helpers', () => {
  const career = allCareer();
  eq(Career.filterPlayers(career.players, '').length, career.players.length, 'empty query returns everyone');
  eq(Career.filterPlayers(career.players, 'kar').length, 1, 'name substring search');
  eq(Career.filterPlayers(career.players, 'COMETS').length, 5, 'team search finds the Comets squad');
  ok(Career.filterPlayers(career.players, 'cup two').length >= 5, 'tournament search');
  eq(Career.filterPlayers(career.players, 'nobody').length, 0, 'no-match search');
  eq(Career.sortPlayers(career.players, 'name')[0].name, 'B1', 'name sort');
  eq(Career.sortPlayers(career.players, 'matches')[0].name, 'Karim', 'matches sort');
  eq(Career.sortPlayers(career.players, 'moms')[0].name, 'Karim', 'MoM sort');
  eq(Career.findPlayer(career.players, 'missing'), null, 'findPlayer miss');
  const fake = [
    { name: 'Low', mat: 1, moms: 0, momPoints: 0, bat: { runs: 10, inns: 1, sr: 100 }, bowl: { wkts: 2, ave: 20, econ: 8 }, field: { total: 0 } },
    { name: 'High', mat: 1, moms: 0, momPoints: 0, bat: { runs: 10, inns: 1, sr: 100 }, bowl: { wkts: 2, ave: 10, econ: 9 }, field: { total: 0 } }
  ];
  eq(Career.sortPlayers(fake, 'wickets')[0].name, 'High', 'wickets tie breaks to better average');
});

test('empty states: no sources, no completed matches, missing scores', () => {
  const empty = Career.computeCareerStats([], {}, {});
  eq(empty.players.length, 0, 'no players');
  eq(empty.leaders.mostRuns, null, 'no leaders');
  eq(empty.completedMatches, 0, 'no matches');
  const one = cupOne();
  const upcoming = Object.assign({}, one.match, { status: 'upcoming' });
  const none = Career.computeCareerStats(
    [{ id: 't1', name: 'Cup One', tournament: one.tournament, matches: [upcoming] }], {}, {});
  eq(none.completedMatches, 0, 'upcoming matches ignored');
  eq(none.players.length, 0, 'no careers before completion');
  const noScore = Career.computeCareerStats([one.source], {}, { globalSettings: Settings.DEFAULT_SETTINGS });
  eq(noScore.completedMatches, 1, 'completed match still counted without a score');
  eq(byName(noScore, 'Karim').mat, 1, 'appearance counted without a score');
  eq(byName(noScore, 'Karim').bat.runs, 0, 'no runs invented without a score');
  eq(byName(noScore, 'Karim').moms, 1, 'stored MoM still counted');
});

test('UI wiring: script load order, nav, routes, visibility scoping, styles', () => {
  const root = path.join(__dirname, '..');
  const index = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'public/css/styles.css'), 'utf8');
  ok(index.indexOf('js/stats.js') < index.indexOf('js/career.js'), 'career.js loads after stats.js');
  ok(index.indexOf('js/career.js') < index.indexOf('js/app.js'), 'career.js loads before app.js');
  has(app, '#/players', 'Players nav/route link');
  has(app, 'function viewPlayers', 'Players view exists');
  has(app, 'function viewPlayer', 'player profile view exists');
  has(app, "seg[0] === 'players'", 'players route dispatched');
  has(app, "seg[0] === 'player'", 'player route dispatched');
  has(app, 'Career.computeCareerStats', 'career computed in the app');
  has(app, 'Permissions.visibleTournaments', 'careers scoped to visible tournaments');
  has(app, 'ensureScores', 'server-mode scores preloaded');
  has(app, 'careerLink', 'tournament Stats names link to career profiles');
  has(css, '.player-tools', 'player tools styling present');
  has(css, '.team-pills', 'team pills styling present');
  ok(css.indexOf('.player-tools') !== -1 && css.slice(css.indexOf('.player-tools'), css.indexOf('.player-tools') + 400).indexOf('#') === -1,
    'player styles use tokens, no hard-coded colours');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
