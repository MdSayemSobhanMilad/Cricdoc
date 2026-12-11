/*
 * tests/headtohead.test.js — Head-to-head team records
 * (FR-STA-17…19): name-normalized team identity merging across
 * tournaments (case/spacing variants combine), wins/ties/no-results
 * tallies, current streaks, summary lines, team aggregates
 * (runs/average/highest/lowest/wickets/boundaries), top performers
 * (batting/bowling/MoM leaders, best batting & bowling in the
 * rivalry), live/upcoming meetings listed separately, super-over
 * exclusion, empty states, and UI wiring (nav, routes, match-page
 * link, Stats-tab rivalries card, token-only styles).
 * Run: node tests/headtohead.test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const Settings = require('../public/js/settings.js');
const Scoring = require('../public/js/scoring.js');
const H2H = require('../public/js/headtohead.js');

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
function mkMatch(id, tid, teamAId, teamBId, innings, result, xi, date, status) {
  return { id, tournamentId: tid, teamAId, teamBId, status: status || 'completed', date: date || '',
    playingXI: xi, result: result || null,
    _score: innings ? { matchId: id, innings, currentInnings: innings.length - 1, status: status || 'completed' } : null };
}
function playersOf(prefix, names, teamId) {
  return names.map((n, i) => ({ id: prefix + (i + 1), name: n, teamId, role: '' }));
}
function namesMap(players) { const m = {}; players.forEach(p => { m[p.id] = p.name; }); return m; }
const DOTS = n => Array.from({ length: n }, () => ({ batRuns: 0 }));

/* Cup One: Alpha vs Beta meet 4 times completed (A win, B win, tie,
 * NR), once live, once upcoming; Alpha vs Gamma upcoming only. */
function cupOne() {
  const settings = mkSettings();
  const A = playersOf('a', ['Karim', 'Rahim', 'Sakib', 'Tamim', 'Hasan'], 'A');
  const B = playersOf('b', ['B1', 'B2', 'B3', 'B4', 'B5'], 'B');
  const G = playersOf('g', ['G1', 'G2', 'G3', 'G4', 'G5'], 'G');
  const NAMES = namesMap(A.concat(B, G));
  const A5 = A.map(p => p.id), B5 = B.map(p => p.id), G5 = G.map(p => p.id);
  const xiAB = { A: A5.slice(), B: B5.slice() };

  // m1: Alpha 52/0 (Karim 52*), Beta 1/3 (Hasan 3/1). Alpha won.
  const m1i1 = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings, names: NAMES, balls: [
      { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 6 }, { batRuns: 1 },
      { batRuns: 6, nextBowler: 'b4' }, { batRuns: 6 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 5 }
    ] });
  const m1i2 = makeInnings({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B5, bowlingXI: A5,
    striker: 'b1', nonStriker: 'b2', bowler: 'a5', settings, names: NAMES, target: 53, balls: [
      { wicket: { type: 'bowled' } },
      { wicket: { type: 'caught', fielderId: 'a2' }, incoming: 'b3' },
      { wicket: { type: 'lbw' }, incoming: 'b4' },
      { batRuns: 1, incoming: 'b5' }, { batRuns: 0 }, { batRuns: 0 },
      { batRuns: 0, nextBowler: 'a4' }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }
    ] });
  // A super-over innings full of Karim runs must never reach the rivalry.
  const so = JSON.parse(JSON.stringify(m1i1)); so.superOver = true; so.superOverRound = 1; so.superOverPart = 1;
  const m1 = mkMatch('h1m1', 't1', 'A', 'B', [m1i1, m1i2, so],
    { type: 'win', winnerTeamId: 'A', text: 'Alpha won by 51 runs', mom: { playerId: 'a1', points: 110, auto: true } },
    xiAB, '2026-11-01');

  // m2: Beta 30/0 (B1 30*), Alpha 5/1. Beta won by 25 runs.
  const m2i1 = makeInnings({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B5, bowlingXI: A5,
    striker: 'b1', nonStriker: 'b2', bowler: 'a5', settings, names: NAMES, balls: [
      { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 1 },
      { batRuns: 6, nextBowler: 'a4' }, { batRuns: 3 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }
    ] });
  const m2i2 = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings, names: NAMES, target: 31, balls: [
      { wicket: { type: 'bowled' } },
      { batRuns: 1, incoming: 'a3' }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 },
      { batRuns: 0, nextBowler: 'b4' }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 4 }
    ] });
  const m2 = mkMatch('h1m2', 't1', 'A', 'B', [m2i1, m2i2],
    { type: 'win', winnerTeamId: 'B', text: 'Beta won by 25 runs', mom: { playerId: 'b1', points: 70, auto: true } },
    xiAB, '2026-11-08');

  // m3: both 12/0 — tied.
  const m3i1 = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings, names: NAMES,
    balls: [{ batRuns: 6 }, { batRuns: 6 }].concat(DOTS(4), [{ batRuns: 0, nextBowler: 'b4' }], DOTS(5)) });
  const m3i2 = makeInnings({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B5, bowlingXI: A5,
    striker: 'b1', nonStriker: 'b2', bowler: 'a5', settings, names: NAMES, target: 13,
    balls: [{ batRuns: 6 }, { batRuns: 6 }].concat(DOTS(4), [{ batRuns: 0, nextBowler: 'a4' }], DOTS(5)) });
  const m3 = mkMatch('h1m3', 't1', 'A', 'B', [m3i1, m3i2],
    { type: 'tie', winnerTeamId: null, text: 'Match tied', mom: { playerId: 'a1', points: 40, auto: true } },
    xiAB, '2026-11-15');

  // m4: no result, no balls.
  const m4 = mkMatch('h1m4', 't1', 'A', 'B', [],
    { type: 'nr', winnerTeamId: null, text: 'No result', innings: [] }, xiAB, '2026-11-22');

  // m5: live — Alpha 10/0 after 3 balls.
  const m5i1 = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings, names: NAMES,
    balls: [{ batRuns: 4 }, { batRuns: 6 }, { batRuns: 0 }] });
  const m5 = mkMatch('h1m5', 't1', 'A', 'B', [m5i1], null, xiAB, '2026-12-10', 'live');

  // m6: upcoming Alpha vs Beta; m7: upcoming Alpha vs Gamma.
  const m6 = mkMatch('h1m6', 't1', 'A', 'B', null, null, xiAB, '2026-12-20', 'upcoming');
  const m7 = mkMatch('h1m7', 't1', 'A', 'G', null, null, { A: A5.slice(), G: G5.slice() }, '2026-12-25', 'upcoming');

  const tournament = { id: 't1', name: 'Cup One',
    teams: [{ id: 'A', name: 'Alpha' }, { id: 'B', name: 'Beta' }, { id: 'G', name: 'Gamma' }],
    players: A.concat(B, G) };
  return { source: { id: 't1', name: 'Cup One', tournament, matches: [m1, m2, m3, m4, m5, m6, m7] } };
}

/* Cup Two: "ALPHA" vs "Beta " — case/spacing variants must merge.
 * Beta 30/0, ALPHA chase 31/0 in one over (KARIM 31*). */
function cupTwo() {
  const settings = mkSettings();
  const C = playersOf('c', ['KARIM', 'C2', 'C3', 'C4', 'C5'], 'C');
  const D = playersOf('d', ['D1', 'D2', 'D3', 'D4', 'D5'], 'D');
  const NAMES = namesMap(C.concat(D));
  const C5 = C.map(p => p.id), D5 = D.map(p => p.id);
  const i1 = makeInnings({ battingTeamId: 'D', bowlingTeamId: 'C', battingOrder: D5, bowlingXI: C5,
    striker: 'd1', nonStriker: 'd2', bowler: 'c5', settings, names: NAMES, balls: [
      { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 1 },
      { batRuns: 6, nextBowler: 'c4' }, { batRuns: 3 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }
    ] });
  const i2 = makeInnings({ battingTeamId: 'C', bowlingTeamId: 'D', battingOrder: C5, bowlingXI: D5,
    striker: 'c1', nonStriker: 'c2', bowler: 'd5', settings, names: NAMES, target: 31, balls: [
      { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 1 }
    ] });
  const m = mkMatch('h2m1', 't2', 'C', 'D', [i1, i2],
    { type: 'win', winnerTeamId: 'C', text: 'ALPHA won by 4 wickets', mom: { playerId: 'c1', points: 60, auto: true } },
    { C: C5.slice(), D: D5.slice() }, '2026-12-01');
  const tournament = { id: 't2', name: 'Cup Two',
    teams: [{ id: 'C', name: 'ALPHA' }, { id: 'D', name: 'Beta ' }], players: C.concat(D) };
  return { source: { id: 't2', name: 'Cup Two', tournament, matches: [m] } };
}

/* Standalone: Alpha 0/0, Delta chase 6 — Delta won. */
function standalone() {
  const settings = mkSettings();
  const S = playersOf('s', ['S1', 'S2', 'S3', 'S4', 'S5'], 'S');
  const T = playersOf('t', ['T1', 'T2', 'T3', 'T4', 'T5'], 'T');
  const NAMES = namesMap(S.concat(T));
  const S5 = S.map(p => p.id), T5 = T.map(p => p.id);
  const i1 = makeInnings({ battingTeamId: 'S', bowlingTeamId: 'T', battingOrder: S5, bowlingXI: T5,
    striker: 's1', nonStriker: 's2', bowler: 't5', settings, names: NAMES,
    balls: DOTS(6).concat([{ batRuns: 0, nextBowler: 't4' }], DOTS(5)) });
  const i2 = makeInnings({ battingTeamId: 'T', bowlingTeamId: 'S', battingOrder: T5, bowlingXI: S5,
    striker: 't1', nonStriker: 't2', bowler: 's5', settings, names: NAMES, target: 1,
    balls: [{ batRuns: 6 }] });
  const m = mkMatch('hsm1', '__standalone__', 'S', 'T', [i1, i2],
    { type: 'win', winnerTeamId: 'T', text: 'Delta won by 4 wickets', mom: { playerId: 't1', points: 20, auto: true } },
    { S: S5.slice(), T: T5.slice() }, '2026-11-05');
  const tournament = { id: '__standalone__', name: 'Standalone matches',
    teams: [{ id: 'S', name: 'Alpha' }, { id: 'T', name: 'Delta' }], players: S.concat(T) };
  return { source: { id: '__standalone__', name: 'Standalone matches', tournament, matches: [m] } };
}

function computeAll() {
  const sources = [cupOne().source, cupTwo().source, standalone().source];
  const scores = {};
  sources.forEach(src => src.matches.forEach(m => { if (m._score) scores[m.id] = m._score; }));
  return H2H.computeHeadToHead(sources, scores, { settings: mkSettings() });
}
const h2h = computeAll();
const pairAB = H2H.findPair(h2h.pairs, 'alpha', 'beta');

test('team identity merges case/spacing variants across tournaments', () => {
  eq(h2h.teamCount, 4, 'teamCount');
  const alpha = H2H.findTeam(h2h.teams, 'alpha');
  ok(alpha, 'alpha exists');
  ok(alpha.nameVariants.indexOf('ALPHA') !== -1 && alpha.nameVariants.indexOf('Alpha') !== -1, 'variants merged');
  eq(alpha.tournaments.length, 3, 'alpha in 3 sources');
  const beta = H2H.findTeam(h2h.teams, 'beta');
  eq(beta.tournaments.length, 2, 'beta in 2 sources');
});

test('pair tallies: wins, tie and no-result across tournaments', () => {
  ok(pairAB, 'pair exists');
  eq(pairAB.aKey, 'alpha'); eq(pairAB.bKey, 'beta');
  eq(pairAB.played, 5, 'played');
  eq(pairAB.aWins, 2, 'alpha wins');
  eq(pairAB.bWins, 1, 'beta wins');
  eq(pairAB.ties, 1, 'ties');
  eq(pairAB.nrs, 1, 'nrs');
  eq(pairAB.summary, 'Alpha lead 2–1, 1 tied, 1 no result');
  eq(h2h.completedMatches, 6, 'completed total');
});

test('meetings are newest first with scores, result and MoM', () => {
  eq(pairAB.meetings.length, 5);
  const latest = pairAB.meetings[0];
  eq(latest.matchId, 'h2m1', 'latest is Cup Two');
  eq(latest.scores.alpha.runs, 31); eq(latest.scores.alpha.wickets, 0); eq(latest.scores.alpha.overs, '1.0');
  eq(latest.scores.beta.runs, 30); eq(latest.scores.beta.overs, '2.0');
  eq(latest.winnerKey, 'alpha');
  eq(latest.mom.name, 'KARIM'); eq(latest.mom.teamKey, 'alpha'); eq(latest.mom.points, 60);
  eq(pairAB.lastMeeting.matchId, 'h2m1');
  const m1 = pairAB.meetings.filter(x => x.matchId === 'h1m1')[0];
  eq(m1.scores.alpha.runs, 52, 'super-over runs excluded from meeting score');
  eq(m1.scores.beta.runs, 1); eq(m1.scores.beta.wickets, 3);
});

test('streak counts back from the latest meeting and stops at a no-result', () => {
  ok(pairAB.streak, 'streak exists');
  eq(pairAB.streak.teamKey, 'alpha');
  eq(pairAB.streak.count, 1, 'NR before the win breaks the streak');
});

test('live and upcoming meetings are listed separately', () => {
  eq(pairAB.otherMeetings.length, 2);
  eq(pairAB.liveMeeting.matchId, 'h1m5');
  eq(pairAB.liveMeeting.scores.alpha.runs, 10, 'live score shown');
  eq(pairAB.nextMeeting.matchId, 'h1m6');
  eq(pairAB.nextMeeting.date, '2026-12-20');
});

test('team aggregates: runs, average, highest/lowest, wickets, boundaries', () => {
  const a = pairAB.stats.alpha, b = pairAB.stats.beta;
  eq(a.innings, 4, 'alpha innings (NR adds none)');
  eq(a.runs, 100, 'alpha runs 52+5+12+31, super over excluded');
  eq(a.avgScore, 25);
  eq(a.highest.runs, 52); eq(a.highest.matchId, 'h1m1');
  eq(a.lowest.runs, 5); eq(a.lowest.matchId, 'h1m2');
  eq(a.wicketsTaken, 3);
  eq(a.fours, 8, 'alpha fours 7+1');
  eq(a.sixes, 10, 'alpha sixes 3+2 (tie) +5');
  eq(a.winPct, 40);
  eq(b.runs, 73, 'beta runs 1+30+12+30');
  eq(b.highest.runs, 30); eq(b.highest.matchId, 'h1m2', 'earlier 30 keeps highest');
  eq(b.lowest.runs, 1);
  eq(b.wicketsTaken, 1);
});

test('top performers merge player name variants and exclude super overs', () => {
  const karim = H2H.battingLeaders(pairAB)[0];
  eq(karim.key, 'karim', 'career-compatible player key');
  eq(karim.runs, 95, 'Karim 52+0+12+31, super-over 52 excluded');
  eq(karim.batInns, 4);
  eq(karim.hs, 52); eq(karim.hsNotOut, true);
  eq(karim.fifties, 1); eq(karim.hundreds, 0);
  eq(karim.mat, 5, 'played all five meetings incl. NR XI');
  eq(karim.ave, 95, 'out once');
  eq(karim.teamKey, 'alpha');
});

test('bowling and MoM leaders plus best performances', () => {
  const bowl = H2H.bowlingLeaders(pairAB);
  eq(bowl[0].name, 'Hasan'); eq(bowl[0].wkts, 3); eq(bowl[0].bbi, '3/1');
  const moms = H2H.momLeaders(pairAB);
  eq(moms[0].key, 'karim'); eq(moms[0].moms, 3, 'm1 + tie + Cup Two');
  eq(pairAB.bestBatting.name, 'Karim'); eq(pairAB.bestBatting.runs, 52); eq(pairAB.bestBatting.balls, 12);
  eq(pairAB.bestBatting.matchId, 'h1m1');
  eq(pairAB.bestBowling.name, 'Hasan'); eq(pairAB.bestBowling.wickets, 3); eq(pairAB.bestBowling.runs, 1);
});

test('overall team records span all opponents', () => {
  const alpha = H2H.findTeam(h2h.teams, 'alpha');
  eq(alpha.record.P, 6); eq(alpha.record.W, 2); eq(alpha.record.L, 2);
  eq(alpha.record.T, 1); eq(alpha.record.NR, 1);
  const deltaPair = H2H.findPair(h2h.pairs, 'delta', 'alpha');
  ok(deltaPair, 'standalone pair exists');
  eq(deltaPair.played, 1); eq(deltaPair.summary, 'Delta lead 1–0');
  eq(deltaPair.stats.alpha.lowest.runs, 0);
});

test('a pair with only an upcoming meeting reads honestly', () => {
  const ag = H2H.findPair(h2h.pairs, 'gamma', 'alpha');
  ok(ag, 'pair exists');
  eq(ag.played, 0);
  eq(ag.summary, 'No completed meetings yet');
  eq(ag.streak, null);
  eq(ag.nextMeeting.date, '2026-12-25');
  eq(ag.stats.alpha.avgScore, null);
});

test('pair lookup is order-insensitive and rejects same-team', () => {
  eq(H2H.findPair(h2h.pairs, 'beta', 'alpha').key, pairAB.key);
  eq(H2H.findPair(h2h.pairs, 'alpha', 'alpha'), null);
  eq(H2H.findPair(h2h.pairs, 'alpha', 'nobody'), null);
  eq(H2H.pairsForTeam(h2h.pairs, 'alpha').length, 3);
});

test('pairs sort by meetings played, then total fixtures', () => {
  eq(h2h.pairs[0].key, pairAB.key, 'most-played rivalry first');
});

test('empty input yields empty teams and pairs', () => {
  const empty = H2H.computeHeadToHead([], {}, {});
  eq(empty.teams.length, 0); eq(empty.pairs.length, 0);
  eq(empty.completedMatches, 0); eq(empty.teamCount, 0);
  const noScores = H2H.computeHeadToHead([cupOne().source], {}, { settings: mkSettings() });
  const p = H2H.findPair(noScores.pairs, 'alpha', 'beta');
  eq(p.played, 4, 'results still tally without scorecards');
  eq(p.stats.alpha.runs, 0, 'no innings data without scores or result.innings');
});

test('result.innings fallback supplies scores when no scorecard is loaded', () => {
  const src = { id: 't9', name: 'Fallback Cup',
    tournament: { id: 't9', name: 'Fallback Cup',
      teams: [{ id: 'X', name: 'Xray' }, { id: 'Y', name: 'Yankee' }], players: [] },
    matches: [{ id: 'f1', tournamentId: 't9', teamAId: 'X', teamBId: 'Y', status: 'completed',
      date: '2026-10-01', playingXI: {},
      result: { type: 'win', winnerTeamId: 'X', text: 'Xray won by 10 runs',
        innings: [{ teamId: 'X', runs: 80, wickets: 4, legalBalls: 60 },
                  { teamId: 'Y', runs: 70, wickets: 9, legalBalls: 60 }] } }] };
  const out = H2H.computeHeadToHead([src], {}, { settings: mkSettings() });
  const p = H2H.findPair(out.pairs, 'xray', 'yankee');
  eq(p.meetings[0].scores.xray.runs, 80);
  eq(p.stats.xray.highest.runs, 80);
  eq(p.stats.yankee.wicketsTaken, 4);
  eq(p.summary, 'Xray lead 1–0');
});

/* ---------- UI wiring ---------- */
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

test('index loads headtohead.js before app.js', () => {
  const idx = read('public/index.html');
  has(idx, 'js/headtohead.js');
  ok(idx.indexOf('js/headtohead.js') < idx.indexOf('js/app.js'), 'load order');
});

test('app wires nav, routes, picker and pair views', () => {
  const app = read('public/js/app.js');
  has(app, "navLink('#/headtohead', T('nav.headtohead'), 'headtohead')");
  has(app, "seg[0] === 'headtohead' && seg[1] && seg[2]");
  has(app, 'function viewHeadToHead(app)');
  has(app, 'function viewHeadToHeadPair(app, keyA, keyB)');
  has(app, 'HeadToHead.computeHeadToHead');
  has(app, 'loadHeadToHead');
});

test('match page and Stats tab link into head-to-head', () => {
  const app = read('public/js/app.js');
  has(app, 'headToHeadHref(t, m)');
  has(app, "ic('swords')");
  has(app, 'Head-to-head</a>');
  has(app, 'Rivalries — head-to-head');
});

test('styles use hub tokens for the rivalry hero and bars', () => {
  const css = read('public/css/styles.css');
  has(css, '.h2h-hero');
  has(css, '.h2h-record');
  has(css, '.h2h-bar');
  ok(css.indexOf('data-theme') === -1, 'no theme switching reintroduced');
});

test('version, docs and test script are bumped together', () => {
  const pkg = JSON.parse(read('package.json'));
  eq(pkg.version, '9.30.0');
  has(pkg.scripts.test, 'tests/headtohead.test.js');
  const readme = read('README.md');
  has(readme, "**What's new in v9.17.0:**");
  has(readme, 'Head-to-head');
  const srs = read('docs/SRS.md');
  has(srs, 'FR-STA-17');
  has(srs, 'FR-STA-19');
  has(srs, '| Document version | 2.29.0 |');
  has(srs, 'v9.17.0');
});

console.log('\nheadtohead.test.js: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
