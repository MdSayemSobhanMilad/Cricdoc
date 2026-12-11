/*
 * tests/playercompare.test.js — Player comparison (FR-STA-27…29):
 * side-by-side career batting/bowling/fielding/impact rows built
 * from real scored matches replayed through scoring.js, better-side
 * rules (lower-is-better rows, undefined averages never winning by
 * default, not-out highest scores, duck/BBI participation rules),
 * career MVP sums agreeing with mvp.js, the head-to-head matchup
 * (bowler-credited wickets only, run-outs separate, wides not
 * faced, super overs excluded), same-player and unknown-player
 * states, name-normalized identity merging, deterministic ordering,
 * and UI wiring (routes, pickers, entry points, i18n, print CSS).
 * Run: node tests/playercompare.test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const Settings = require('../public/js/settings.js');
const Scoring = require('../public/js/scoring.js');
const Career = require('../public/js/career.js');
const Mvp = require('../public/js/mvp.js');
const Compare = require('../public/js/playercompare.js');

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
function close(actual, expected, msg) {
  if (Math.abs(actual - expected) > 1e-9) throw new Error((msg || '') + ' expected ' + expected + ' got ' + actual);
}

function mkSettings(over) {
  return Object.assign({}, Settings.DEFAULT_SETTINGS,
    { oversPerInnings: 2, playersPerTeam: 5, squadSize: 5 }, over || {});
}
// Build one innings meta by applying ball specs through the real engine
// (same fixture pattern as tests/career.test.js).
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

/*
 * Compare Cup, two matches (see file header for the story):
 * Karim 21 + 7* (28 runs, 1 wkt), Nasir 15 + 18* (33 runs, 0 wkts),
 * Imran bowls to Karim/Rahim, Karim bowls Nasir out, Nasir bowls to
 * Karim, Rahim is run out facing Imran, Sakib is never out.
 */
function compareCup() {
  const settings = mkSettings();
  const A = playersOf('a', ['Karim', 'Rahim', 'Sakib', 'Tamim', 'Hasan'], 'A');
  const B = playersOf('b', ['Nasir', 'B2', 'B3', 'B4', 'Imran'], 'B');
  const NAMES = namesMap(A.concat(B));
  const A5 = A.map(p => p.id), B5 = B.map(p => p.id);

  const m1inn1 = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings, names: NAMES, balls: [
      { batRuns: 4 }, { batRuns: 6 }, { extraType: 'wide' }, { batRuns: 1 },
      { batRuns: 0 }, { wicket: { type: 'bowled' } }, { batRuns: 2, incoming: 'a3' },
      { batRuns: 4, nextBowler: 'b4' }, { batRuns: 6 },
      { wicket: { type: 'caught', fielderId: 'b2' } },
      { batRuns: 1, incoming: 'a4' }, { batRuns: 0 }, { batRuns: 3 }
    ] });
  const m1inn2 = makeInnings({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B5, bowlingXI: A5,
    striker: 'b1', nonStriker: 'b2', bowler: 'a5', settings, names: NAMES, target: 29, balls: [
      { batRuns: 4 }, { batRuns: 1 }, { wicket: { type: 'bowled' } },
      { batRuns: 6, incoming: 'b3' }, { batRuns: 0 }, { batRuns: 1 },
      { batRuns: 1, nextBowler: 'a1' }, { batRuns: 6 }, { batRuns: 4 },
      { wicket: { type: 'lbw' } }, { batRuns: 0, incoming: 'b4' }, { batRuns: 2 }
    ] });
  // A super-over clone of innings 1 must never reach the comparison.
  const so = JSON.parse(JSON.stringify(m1inn1)); so.superOver = true; so.superOverRound = 1; so.superOverPart = 1;
  const m1 = mkMatch('cmp1', 'tc', 'A', 'B', [m1inn1, m1inn2, so],
    { type: 'win', winnerTeamId: 'A', text: 'Alpha won by 3 runs', mom: { playerId: 'a1', points: 62, auto: true } },
    { A: A5.slice(), B: B5.slice() }, '2026-11-01');

  const m2inn1 = makeInnings({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B5, bowlingXI: A5,
    striker: 'b1', nonStriker: 'b2', bowler: 'a5', settings, names: NAMES, balls: [
      { batRuns: 6 }, { batRuns: 4 }, { batRuns: 1 }, { batRuns: 0 },
      { wicket: { type: 'bowled' } }, { batRuns: 2, incoming: 'b3' },
      { batRuns: 6, nextBowler: 'a4' }, { batRuns: 1 }, { batRuns: 4 },
      { wicket: { type: 'caught', fielderId: 'a2' } },
      { batRuns: 0, incoming: 'b4' }, { batRuns: 3 }
    ] });
  const m2inn2 = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b1', settings, names: NAMES, target: 28, balls: [
      { batRuns: 4 }, { batRuns: 1 }, { batRuns: 6 }, { batRuns: 0 }, { batRuns: 1 }, { batRuns: 2 },
      { batRuns: 4, nextBowler: 'b5' }, { batRuns: 1 }, { extraType: 'wide', extraRuns: 1 },
      { wicket: { type: 'runout', fielderId: 'b3' } },
      { batRuns: 6, incoming: 'a3' }, { batRuns: 1 }
    ] });
  const m2 = mkMatch('cmp2', 'tc', 'A', 'B', [m2inn1, m2inn2],
    { type: 'win', winnerTeamId: 'A', text: 'Alpha won by 3 wickets', mom: { playerId: 'b1', points: 54, auto: false } },
    { A: A5.slice(), B: B5.slice() }, '2026-11-08');

  const tournament = { id: 'tc', name: 'Compare Cup', settings: mkSettings(),
    teams: [{ id: 'A', name: 'Alpha' }, { id: 'B', name: 'Beta' }], players: A.concat(B) };
  const scores = { cmp1: m1._score, cmp2: m2._score };
  return { source: { id: 'tc', name: 'Compare Cup', tournament, matches: [m1, m2] },
    tournament, matches: [m1, m2], scores };
}
function compareKarimNasir() {
  const cup = compareCup();
  return Compare.computeComparison([cup.source], cup.scores,
    { globalSettings: Settings.DEFAULT_SETTINGS }, 'Karim', 'Nasir');
}
function rowOf(model, sectionId, rowId) {
  const sec = model.sections.filter(s => s.id === sectionId)[0];
  return sec.rows.filter(r => r.id === rowId)[0];
}

console.log('Player comparison tests');

test('comparison model from real scored matches: career figures agree with career.js', () => {
  const cup = compareCup();
  const career = Career.computeCareerStats([cup.source], cup.scores,
    { globalSettings: Settings.DEFAULT_SETTINGS });
  const model = Compare.computeComparison([cup.source], cup.scores,
    { globalSettings: Settings.DEFAULT_SETTINGS }, 'karim', 'NASIR');
  eq(model.state, 'ok', 'state ok (keys normalized)');
  eq(model.a.name, 'Karim', 'side A');
  eq(model.b.name, 'Nasir', 'side B');
  const karim = Career.findPlayer(career.players, 'karim');
  const nasir = Career.findPlayer(career.players, 'nasir');
  eq(model.a.bat.runs, karim.bat.runs, 'Karim runs from career');
  eq(model.a.bat.runs, 28, 'Karim runs 21+7 (super over excluded)');
  eq(model.b.bat.runs, 33, 'Nasir runs 15+18');
  eq(model.a.bat.hs, 21, 'Karim HS');
  eq(model.b.bat.hs, 18, 'Nasir HS');
  eq(model.b.bat.hsNotOut, true, 'Nasir HS not out');
  eq(model.a.bowl.wkts, 1, 'Karim wickets');
  eq(model.b.bowl.wkts, 0, 'Nasir wickets');
  eq(model.a.moms, 1, 'Karim MoMs');
  eq(model.b.moms, 1, 'Nasir MoMs');
  eq(model.a.mat, 2, 'Karim matches');
  eq(nasir.bat.ave, 33, 'Nasir average sanity');
});

test('better-side rules on the real comparison, incl. lower-is-better rows', () => {
  const model = compareKarimNasir();
  eq(rowOf(model, 'batting', 'matches').better, null, 'matches tied');
  eq(rowOf(model, 'batting', 'runs').better, 'b', 'more runs leads');
  eq(rowOf(model, 'batting', 'hs').better, 'a', 'higher HS leads');
  eq(rowOf(model, 'batting', 'hs').bText, '18*', 'not-out HS text');
  eq(rowOf(model, 'batting', 'average').better, 'b', 'higher batting average leads');
  eq(rowOf(model, 'batting', 'strikeRate').better, 'b', 'higher SR leads');
  eq(rowOf(model, 'batting', 'fours').better, null, 'fours tied at three each');
  eq(rowOf(model, 'batting', 'sixes').better, 'b', 'more sixes leads');
  eq(rowOf(model, 'batting', 'ducks').better, null, 'ducks tied at zero');
  eq(rowOf(model, 'batting', 'ducks').lowerBetter, true, 'ducks flagged lower-better');
  eq(rowOf(model, 'bowling', 'overs').better, null, 'overs tied by legal balls');
  eq(rowOf(model, 'bowling', 'overs').aText, '1.0', 'overs text');
  eq(rowOf(model, 'bowling', 'wickets').better, 'a', 'more wickets leads');
  eq(rowOf(model, 'bowling', 'bbi').better, 'a', 'BBI 1/13 beats 0/14');
  eq(rowOf(model, 'bowling', 'bbi').aText, '1/13', 'BBI text');
  eq(rowOf(model, 'bowling', 'economy').better, 'a', 'lower economy leads');
  eq(rowOf(model, 'bowling', 'economy').lowerBetter, true, 'economy flagged lower-better');
  eq(rowOf(model, 'fielding', 'catches').better, null, 'catches tied');
  eq(rowOf(model, 'impact', 'mvpPoints').better, 'a', 'more MVP points leads');
  eq(rowOf(model, 'impact', 'moms').better, null, 'MoM count tied');
  eq(model.wins.a, 5, 'Karim rows won');
  eq(model.wins.b, 4, 'Nasir rows won');
  eq(model.wins.total, 23, '23 rows compared');
  eq(model.wins.tied, 14, 'undecided rows');
  eq(model.leader, 'a', 'Karim leads overall');
});

test('undefined averages render as — and never win a row by default', () => {
  const model = compareKarimNasir();
  const bowlAve = rowOf(model, 'bowling', 'bowlAverage');
  eq(bowlAve.b, null, 'Nasir has no wickets: bowling average undefined');
  eq(bowlAve.bText, '—', 'undefined average renders as dash');
  eq(bowlAve.better, null, 'defined side does not win by default');
  eq(rowOf(model, 'bowling', 'bowlStrikeRate').better, null, 'bowling SR undecided without wickets both sides');
  // Sakib was never out: his batting average is undefined.
  const cup = compareCup();
  const sakibModel = Compare.computeComparison([cup.source], cup.scores,
    { globalSettings: Settings.DEFAULT_SETTINGS }, 'Sakib', 'Karim');
  const ave = rowOf(sakibModel, 'batting', 'average');
  eq(ave.a, null, 'never-out average undefined');
  eq(ave.aText, '—', 'never-out average renders as dash');
  eq(ave.better, null, 'never-out player does not win the average row');
  eq(rowOf(sakibModel, 'batting', 'strikeRate').better, 'b', 'defined SRs still compare (Karim faster)');
  // Unit rules.
  eq(Compare.betterSide(null, 10, false), null, 'null never wins (higher)');
  eq(Compare.betterSide(10, null, true), null, 'null never wins (lower)');
  eq(Compare.betterSide(null, null, false), null, 'both null undecided');
  eq(Compare.betterSide(5, 5, false), null, 'equal is a tie');
  eq(Compare.betterSide(5, 9, true), 'a', 'lower wins when flagged');
  eq(Compare.betterSide(9, 5, true), 'b', 'lower wins for B');
});

test('HS, ducks and BBI edge rules', () => {
  eq(Compare.betterHs({ runs: 50, notOut: true, inns: 2 }, { runs: 50, notOut: false, inns: 2 }), 'a', '50* beats 50');
  eq(Compare.betterHs({ runs: 50, notOut: false, inns: 2 }, { runs: 50, notOut: false, inns: 1 }), null, 'equal HS tied');
  eq(Compare.betterHs({ runs: 0, notOut: false, inns: 0 }, { runs: 0, notOut: false, inns: 1 }), null, 'never batted cannot lead HS');
  eq(Compare.betterDucks({ ducks: 0, inns: 0 }, { ducks: 3, inns: 4 }), null, 'never batting is not duck-free');
  eq(Compare.betterDucks({ ducks: 0, inns: 4 }, { ducks: 2, inns: 4 }), 'a', 'fewer ducks leads');
  eq(Compare.betterBbi({ wkts: 3, runs: 40 }, { wkts: 3, runs: 25 }), 'b', 'BBI runs break wicket ties');
  eq(Compare.betterBbi({ wkts: 4, runs: 50 }, { wkts: 3, runs: 10 }), 'a', 'BBI wickets first');
  eq(Compare.betterBbi(null, { wkts: 0, runs: 30 }), null, 'never bowled cannot lead BBI');
  // Fabricated careers through buildComparison for the same rules.
  function fakePlayer(key, name, bat, bowl) {
    return { key, name, nameVariants: [name], teams: [], tournamentNames: [],
      mat: 2, firstDate: '', lastDate: '', moms: 0, momPoints: 0,
      bat: Object.assign({ mat: 2, inns: 2, no: 0, runs: 0, hs: 0, hsNotOut: false, bf: 0,
        hundreds: 0, fifties: 0, fours: 0, sixes: 0, ducks: 0, ave: null, sr: null }, bat),
      bowl: Object.assign({ inns: 0, legalBalls: 0, maidens: 0, runs: 0, wkts: 0,
        bbiWkts: -1, bbiRuns: 0, fiveWicketHauls: 0, overs: '0.0', bbi: null,
        ave: null, econ: null, sr: null }, bowl),
      field: { catches: 0, stumpings: 0, runouts: 0, total: 0 } };
  }
  const career = { players: [
    fakePlayer('x', 'X', { inns: 0, hs: 0 }, {}),
    fakePlayer('y', 'Y', { inns: 2, runs: 10, hs: 10, ducks: 1, ave: 5, sr: 50, bf: 20 },
      { inns: 1, legalBalls: 6, runs: 30, wkts: 0, bbiWkts: 0, bbiRuns: 30, overs: '1.0', bbi: '0/30', econ: 30 })
  ] };
  const model = Compare.buildComparison(career, {}, null, 'x', 'y');
  eq(rowOf(model, 'batting', 'hs').aText, '—', 'never-batted HS renders as dash');
  eq(rowOf(model, 'batting', 'hs').better, null, 'never-batted HS undecided');
  eq(rowOf(model, 'batting', 'ducks').better, null, 'ducks undecided when one never batted');
  eq(rowOf(model, 'bowling', 'bbi').better, null, 'BBI undecided when one never bowled');
  eq(rowOf(model, 'bowling', 'economy').better, null, 'economy undecided when one never bowled');
  eq(rowOf(model, 'bowling', 'overs').better, 'b', 'overs still compare by legal balls');
});

test('career MVP points follow mvp.js conventions across the tournament', () => {
  const cup = compareCup();
  const model = compareKarimNasir();
  const mvp = Mvp.computeTournamentMvp(cup.tournament, cup.matches, cup.scores,
    { globalSettings: Settings.DEFAULT_SETTINGS });
  const karimRow = mvp.rows.filter(r => r.playerId === 'a1')[0];
  const nasirRow = mvp.rows.filter(r => r.playerId === 'b1')[0];
  eq(model.a.mvp.total, karimRow.total, 'Karim MVP total agrees with mvp.js');
  eq(model.b.mvp.total, nasirRow.total, 'Nasir MVP total agrees with mvp.js');
  eq(model.a.mvp.total, 110, 'Karim MVP: 62+25 MoM bonus, then 23');
  eq(model.b.mvp.total, 72, 'Nasir MVP: 19, then 28+25 MoM bonus');
  eq(model.a.mvp.momBonus, 25, 'MoM bonus counted once');
  eq(rowOf(model, 'impact', 'mvpPoints').a, 110, 'impact row carries the career sum');
});

test('matchup: balls, runs and wickets each way from stored ball logs', () => {
  const model = compareKarimNasir();
  const mu = model.matchup;
  eq(mu.faced, true, 'they faced each other');
  eq(mu.aBowlingToB.balls, 3, 'Karim bowled 3 faced balls to Nasir');
  eq(mu.aBowlingToB.runs, 10, 'Nasir scored 10 off Karim');
  eq(mu.aBowlingToB.conceded, 10, 'Karim conceded 10 to Nasir');
  eq(mu.aBowlingToB.wickets, 1, 'Karim dismissed Nasir once (lbw)');
  eq(mu.aBowlingToB.fours, 1, 'one four');
  eq(mu.aBowlingToB.sixes, 1, 'one six');
  eq(mu.bBowlingToA.balls, 3, 'Nasir bowled 3 faced balls to Karim');
  eq(mu.bBowlingToA.runs, 7, 'Karim scored 7 off Nasir');
  eq(mu.bBowlingToA.wickets, 0, 'Nasir never dismissed Karim');
  eq(mu.matchCount, 2, 'matchup balls in both matches');
  eq(mu.meetings[0].matchId, 'cmp1', 'meetings in date order');
  eq(mu.meetings[1].matchId, 'cmp2', 'second meeting');
});

test('matchup accounting: wides not faced, run-outs not credited, super overs excluded', () => {
  const cup = compareCup();
  const ctx = { globalSettings: Settings.DEFAULT_SETTINGS };
  const imranKarim = Compare.computeComparison([cup.source], cup.scores, ctx, 'Imran', 'Karim');
  eq(imranKarim.matchup.aBowlingToB.deliveries, 5, 'Imran delivered 5 balls at Karim (incl. wides)');
  eq(imranKarim.matchup.aBowlingToB.balls, 3, 'wides are not balls faced');
  eq(imranKarim.matchup.aBowlingToB.runs, 11, 'Karim scored 11 off Imran');
  eq(imranKarim.matchup.aBowlingToB.conceded, 14, 'wide runs charged to the bowler');
  eq(imranKarim.matchup.aBowlingToB.wickets, 0, 'Imran never dismissed Karim (super over excluded)');
  eq(imranKarim.matchup.bBowlingToA.balls, 0, 'Karim never bowled to Imran (DNB)');
  eq(imranKarim.matchup.faced, true, 'one-way matchup still counts as faced');
  const imranRahim = Compare.computeComparison([cup.source], cup.scores, ctx, 'Imran', 'Rahim');
  eq(imranRahim.matchup.aBowlingToB.balls, 5, 'Rahim faced Imran 5 balls');
  eq(imranRahim.matchup.aBowlingToB.wickets, 1, 'only the bowled dismissal is credited');
  eq(imranRahim.matchup.aBowlingToB.runOuts, 1, 'run-out tallied separately, never credited');
  eq(imranRahim.matchup.aBowlingToB.runs, 5, 'Rahim runs off Imran');
  const never = Compare.computeComparison([cup.source], cup.scores, ctx, 'Tamim', 'Imran');
  eq(never.matchup.faced, false, 'Tamim and Imran never faced each other');
  eq(never.matchup.matchCount, 0, 'no matchup meetings');
});

test('same-player guard and unknown-player states', () => {
  const cup = compareCup();
  const ctx = { globalSettings: Settings.DEFAULT_SETTINGS };
  const same = Compare.computeComparison([cup.source], cup.scores, ctx, 'Karim', ' KARIM ');
  eq(same.state, 'same', 'same normalized player');
  eq(same.sections.length, 0, 'no table for a self-comparison');
  ok(same.a && same.a.name === 'Karim', 'same state still identifies the player');
  const unknown = Compare.computeComparison([cup.source], cup.scores, ctx, 'Karim', 'Nobody');
  eq(unknown.state, 'unknown', 'unknown opponent');
  eq(unknown.unknownKeys.length, 1, 'one unknown key');
  eq(unknown.unknownKeys[0], 'nobody', 'unknown key named');
  ok(unknown.a && unknown.a.name === 'Karim', 'known side still summarized');
  eq(unknown.b, null, 'unknown side empty');
  const bothUnknown = Compare.computeComparison([cup.source], cup.scores, ctx, 'Ghost One', 'Ghost Two');
  eq(bothUnknown.unknownKeys.length, 2, 'both unknown');
  const empty = Compare.computeComparison([], {}, ctx, 'Karim', 'Nasir');
  eq(empty.state, 'unknown', 'no sources: explained unknown state');
});

test('identity merges across sources; scope follows the sources passed', () => {
  const cup = compareCup();
  const settings = mkSettings();
  const S = playersOf('s', [' karim ', 'S2', 'S3', 'S4', 'S5'], 'S');
  const T = playersOf('t', ['T1', 'T2', 'T3', 'T4', 'T5'], 'T');
  const NAMES = namesMap(S.concat(T));
  const inn = makeInnings({ battingTeamId: 'S', bowlingTeamId: 'T',
    battingOrder: S.map(p => p.id), bowlingXI: T.map(p => p.id),
    striker: 's1', nonStriker: 's2', bowler: 't5', settings, names: NAMES,
    balls: [{ batRuns: 2 }, { batRuns: 0 }] });
  const m = mkMatch('sa1', null, 'S', 'T', [inn], { type: 'win', winnerTeamId: 'S', text: 'Reds won' },
    { S: S.map(p => p.id), T: T.map(p => p.id) }, '2026-12-01');
  const standalone = { id: '__standalone__', name: 'Standalone matches',
    tournament: { id: '__standalone__', name: 'Standalone matches',
      teams: [{ id: 'S', name: 'Reds' }, { id: 'T', name: 'Blues' }], players: S.concat(T) },
    matches: [m] };
  const ctx = { globalSettings: Settings.DEFAULT_SETTINGS };
  const scores = Object.assign({}, cup.scores, { sa1: m._score });
  const merged = Compare.computeComparison([cup.source, standalone], scores, ctx, 'Karim', 'Nasir');
  eq(merged.a.bat.runs, 30, 'standalone " karim " runs merge into the career');
  eq(merged.a.mat, 3, 'standalone match counted');
  const scoped = Compare.computeComparison([cup.source], cup.scores, ctx, 'Karim', 'Nasir');
  eq(scoped.a.bat.runs, 28, 'without the source, its runs stay out (visibility scope)');
});

test('deterministic ordering: sections, rows, directory and hrefs', () => {
  const model = compareKarimNasir();
  eq(model.sections.map(s => s.id).join(','), 'batting,bowling,fielding,impact', 'section order');
  eq(model.sections[0].rows.map(r => r.id).join(','),
    'matches,innings,runs,hs,average,strikeRate,fifties,hundreds,fours,sixes,ducks', 'batting row order');
  eq(model.sections[1].rows.map(r => r.id).join(','),
    'overs,wickets,bbi,bowlAverage,economy,bowlStrikeRate,fiveWicketHauls', 'bowling row order');
  eq(model.sections[2].rows.map(r => r.id).join(','), 'catches,stumpings,runouts', 'fielding row order');
  eq(model.sections[3].rows.map(r => r.id).join(','), 'mvpPoints,moms', 'impact row order');
  const again = compareKarimNasir();
  eq(JSON.stringify(again.sections), JSON.stringify(model.sections), 'repeat computation identical');
  eq(JSON.stringify(again.matchup), JSON.stringify(model.matchup), 'matchup identical');
  const cup = compareCup();
  const career = Career.computeCareerStats([cup.source], cup.scores,
    { globalSettings: Settings.DEFAULT_SETTINGS });
  const dir = Compare.directory(career);
  eq(dir[0].name, 'B2', 'directory is name-ordered');
  eq(Compare.compareHref('md sayem', 'karim'), '#/compare/md%20sayem/karim', 'deep link encodes names');
  eq(Compare.resolveKey('  Md   Sayem '), 'md sayem', 'resolveKey normalizes');
  eq(Compare.resolveKey('id:t1:zz'), 'id:t1:zz', 'orphan keys pass through');
});

test('UI wiring: script load order, routes, pickers, entry points, print styles', () => {
  const root = path.join(__dirname, '..');
  const index = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'public/css/styles.css'), 'utf8');
  const i18n = fs.readFileSync(path.join(root, 'public/js/i18n.js'), 'utf8');
  ok(index.indexOf('js/mvp.js') < index.indexOf('js/playercompare.js'), 'playercompare loads after mvp.js');
  ok(index.indexOf('js/career.js') < index.indexOf('js/playercompare.js'), 'playercompare loads after career.js');
  ok(index.indexOf('js/playercompare.js') < index.indexOf('js/app.js'), 'playercompare loads before app.js');
  has(app, 'function viewCompare', 'compare picker view exists');
  has(app, 'function viewComparePair', 'compare pair view exists');
  has(app, "seg[0] === 'compare'", 'compare route dispatched');
  has(app, 'PlayerCompare.buildFromCareer', 'comparison built from the loaded career');
  has(app, 'PlayerCompare.compareHref', 'deep links built by the module');
  has(app, 'careerSources()', 'comparison scoped to visible tournaments + standalone');
  has(app, "T('compare.compareBtn')", 'profile/players compare entry translated');
  has(app, "T('nav.compare')", 'nav compare entry translated');
  has(app, 'compare-search', 'searchable pickers present');
  has(css, '.compare-better', 'better-value highlight styling present');
  has(css, '.compare-hero', 'compare hero styling present');
  ok(css.indexOf('@media print') !== -1 && css.slice(css.indexOf('@media print')).indexOf('.compare-hero') !== -1,
    'print styles cover the comparison');
  ok(css.slice(css.indexOf('.compare-better'), css.indexOf('.compare-better') + 300).indexOf('#') === -1,
    'compare styles use tokens, no hard-coded colours');
  ['compare.title', 'compare.whoLeads', 'compare.matchupTitle', 'compare.sameTitle',
   'compare.unknownTitle', 'compare.row.mvpPoints', 'compare.row.ducks'].forEach(k => {
    ok(i18n.split("'" + k + "'").length >= 3, 'i18n key in both dictionaries: ' + k);
  });
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
