/*
 * tests/superover.test.js — Super-over decider for tied matches:
 * engine limits (1 over / 2 wickets / target), meta validation,
 * batting-order alternation, outcome computation, stats exclusion,
 * points/NRR treatment, and undo/redo across the super-over boundary.
 * Run: node tests/superover.test.js
 */
'use strict';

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

const Settings = require('../public/js/settings.js');
const Scoring = require('../public/js/scoring.js');
const Stats = require('../public/js/stats.js');
const Points = require('../public/js/points.js');
require('../public/js/permissions.js');
const Storage = require('../public/js/storage.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok - ' + name); }
  catch (e) { failed++; console.log('  FAIL - ' + name + '\n       ' + e.message); }
}
function eq(actual, expected, msg) {
  if (actual !== expected) throw new Error((msg || '') + ' expected ' + JSON.stringify(expected) + ' got ' + JSON.stringify(actual));
}
function ok(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }

const XI_A = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8'];
const XI_B = ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8'];
const NAMES = {};
XI_A.concat(XI_B).forEach(id => { NAMES[id] = id.toUpperCase(); });
const SETTINGS = Object.assign({}, Settings.DEFAULT_SETTINGS, { oversPerInnings: 5, playersPerTeam: 8 });

function ball(st, partial) {
  const b = Object.assign({ batRuns: 0, extraType: null, extraRuns: 0, wicket: null,
    bowlerId: st.bowlerId, strikerId: st.strikerId, nonStrikerId: st.nonStrikerId }, partial || {});
  return Scoring.applyBall(st, b);
}
function soMeta(over) {
  return Scoring.buildSuperOverMeta(Object.assign({
    round: 1, part: 1, battingTeamId: 'B', bowlingTeamId: 'A',
    batters: ['b1', 'b2', 'b3'], bowlingXI: XI_A, bowlerId: 'a8', target: null
  }, over || {}));
}
function soState(meta) {
  return Scoring.createState(Scoring.configForInnings(meta, SETTINGS, NAMES));
}

console.log('Super over tests');

test('buildSuperOverMeta stamps super-over limits', () => {
  const meta = soMeta();
  eq(meta.superOver, true, 'flag');
  eq(meta.oversLimit, 1, 'one over');
  eq(meta.maxWickets, 2, 'two wickets');
  eq(meta.openingStrikerId, 'b1', 'striker is batter 1');
  eq(meta.openingNonStrikerId, 'b2', 'non-striker is batter 2');
  eq(Scoring.isSuperOverInnings(meta), true, 'isSuperOverInnings');
  eq(Scoring.isSuperOverInnings({ battingTeamId: 'A' }), false, 'regulation not flagged');
});

test('buildSuperOverMeta rejects bad nominations', () => {
  let msg = '';
  try { soMeta({ batters: ['b1', 'b2'] }); } catch (e) { msg = e.message; }
  ok(/exactly 3/.test(msg), 'two batters rejected: ' + msg);
  msg = '';
  try { soMeta({ batters: ['b1', 'b1', 'b3'] }); } catch (e) { msg = e.message; }
  ok(/different players/.test(msg), 'duplicate batter rejected: ' + msg);
  msg = '';
  try { soMeta({ bowlerId: 'b1' }); } catch (e) { msg = e.message; }
  ok(/playing XI/.test(msg), 'bowler outside bowling XI rejected: ' + msg);
});

test('super-over innings ends at 2 wickets with the 3rd batter', () => {
  const st = soState(soMeta());
  let r = ball(st, { wicket: { type: 'bowled', outPlayerId: 'b1', outEnd: 'striker' } });
  ok(r.ok, r.error);
  eq(st.inningsEnded, false, 'one wicket does not end it');
  eq(st.pendingBatterEnd, 'striker', 'third batter due');
  const avail = Scoring.getAvailableBatters(st);
  eq(avail.length, 1, 'only the nominated third batter is available');
  eq(avail[0], 'b3', 'third batter');
  Scoring.setIncomingBatter(st, 'b3');
  r = ball(st, { wicket: { type: 'bowled', outPlayerId: 'b3', outEnd: 'striker' } });
  ok(r.ok, r.error);
  eq(st.wickets, 2, 'two wickets');
  eq(st.inningsEnded, true, 'innings ends at 2 wickets');
  eq(st.endReason, 'allout', 'end reason');
});

test('super-over innings ends after 6 legal balls (wides do not count)', () => {
  const st = soState(soMeta());
  ball(st, { extraType: 'wide', extraRuns: 0 });
  for (let i = 0; i < 5; i++) ball(st, { batRuns: 1 });
  eq(st.legalBalls, 5, 'five legal balls');
  eq(st.inningsEnded, false, 'not ended yet');
  ball(st, { batRuns: 2 });
  eq(st.legalBalls, 6, 'six legal balls');
  eq(st.inningsEnded, true, 'over complete ends the super over');
  eq(st.totalRuns, 1 + 5 + 2, 'runs include the wide');
  const late = ball(st, { batRuns: 1 });
  eq(late.ok, false, 'no balls after the super over ends');
});

test('super-over chase ends as soon as the target is reached', () => {
  const meta = soMeta({ part: 2, battingTeamId: 'A', bowlingTeamId: 'B',
    batters: ['a1', 'a2', 'a3'], bowlingXI: XI_B, bowlerId: 'b8', target: 7 });
  const st = soState(meta);
  ball(st, { batRuns: 6 });
  eq(st.inningsEnded, false, '6 of 7 not yet');
  ball(st, { batRuns: 1 });
  eq(st.inningsEnded, true, 'target reached');
  eq(st.endReason, 'target', 'end reason');
  eq(st.legalBalls, 2, 'ended early');
  const s = Scoring.summary(st);
  eq(s.oversQuota, 1, 'summary quota is the super-over over, not 5');
  eq(s.maxWickets, 2, 'summary max wickets');
});

test('regulation innings keep match limits (no super-over leakage)', () => {
  const st = Scoring.createState(Scoring.configForInnings({
    battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: XI_A, bowlingXI: XI_B,
    openingStrikerId: 'a1', openingNonStrikerId: 'a2', openingBowlerId: 'b8', target: null
  }, SETTINGS, NAMES));
  eq(Scoring.maxWicketsOf(st), 7, '8-player team loses 7 wickets');
  eq(Scoring.oversLimitOf(st), 5, 'match overs apply');
  for (let i = 0; i < 6; i++) ball(st, { batRuns: 0 });
  eq(st.inningsEnded, false, 'one over does not end a regulation innings');
});

test('round 1: team that batted second bats first; repeats alternate', () => {
  const innings = [
    { battingTeamId: 'A', bowlingTeamId: 'B' },
    { battingTeamId: 'B', bowlingTeamId: 'A' }
  ];
  eq(Scoring.superOverFirstBattingTeamId(innings, 1), 'B', 'round 1 first');
  eq(Scoring.superOverFirstBattingTeamId(innings, 2), 'A', 'round 2 alternates');
  eq(Scoring.superOverFirstBattingTeamId(innings, 3), 'B', 'round 3 alternates back');
  eq(Scoring.superOverFirstBattingTeamId([innings[0]], 1), null, 'needs both innings');
});

test('outcome: higher super-over score wins', () => {
  const out = Scoring.computeSuperOverOutcome([
    { teamId: 'B', runs: 12, wickets: 1, round: 1, part: 1, ended: true },
    { teamId: 'A', runs: 9, wickets: 2, round: 1, part: 2, ended: true }
  ]);
  eq(out.decided, true, 'decided');
  eq(out.winnerTeamId, 'B', 'winner');
  eq(out.loserTeamId, 'A', 'loser');
  eq(out.marginRuns, 3, 'margin');
  eq(out.winningRound, 1, 'round');
});

test('outcome: tied round needs another; second round can decide', () => {
  const tied = Scoring.computeSuperOverOutcome([
    { teamId: 'B', runs: 10, wickets: 0, round: 1, part: 1, ended: true },
    { teamId: 'A', runs: 10, wickets: 1, round: 1, part: 2, ended: true }
  ]);
  eq(tied.decided, false, 'not decided');
  eq(tied.needsAnotherRound, true, 'repeat');
  eq(tied.nextRound, 2, 'next round number');
  const decided = Scoring.computeSuperOverOutcome([
    { teamId: 'B', runs: 10, wickets: 0, round: 1, part: 1, ended: true },
    { teamId: 'A', runs: 10, wickets: 1, round: 1, part: 2, ended: true },
    { teamId: 'A', runs: 4, wickets: 2, round: 2, part: 1, ended: true },
    { teamId: 'B', runs: 6, wickets: 0, round: 2, part: 2, ended: true }
  ]);
  eq(decided.decided, true, 'round 2 decides');
  eq(decided.winnerTeamId, 'B', 'chaser wins round 2');
  eq(decided.winningRound, 2, 'winning round');
});

test('outcome: unfinished part is in progress, not decided', () => {
  const out = Scoring.computeSuperOverOutcome([
    { teamId: 'B', runs: 12, wickets: 1, round: 1, part: 1, ended: true },
    { teamId: 'A', runs: 5, wickets: 0, round: 1, part: 2, ended: false }
  ]);
  eq(out.decided, false, 'not decided mid-chase');
  eq(out.inProgress, true, 'in progress');
  const none = Scoring.computeSuperOverOutcome([]);
  eq(none.decided, false, 'no super over yet');
  eq(none.nextRound, 1, 'starts at round 1');
});

// Build a full tied match score: A 20, B 20, super over B 12 vs A 9.
function tiedScoreWithSuperOver() {
  function regInn(batTeam, bowlTeam, order, bowlXI, runsSeq) {
    const st = Scoring.createState(Scoring.configForInnings({
      battingTeamId: batTeam, bowlingTeamId: bowlTeam, battingOrder: order, bowlingXI: bowlXI,
      openingStrikerId: order[0], openingNonStrikerId: order[1], openingBowlerId: bowlXI[bowlXI.length - 1],
      target: null
    }, SETTINGS, NAMES));
    runsSeq.forEach(r => { const res = ball(st, { batRuns: r }); if (!res.ok) throw new Error(res.error); });
    return { battingTeamId: batTeam, bowlingTeamId: bowlTeam, battingOrder: order, bowlingXI: bowlXI,
      openingStrikerId: order[0], openingNonStrikerId: order[1], openingBowlerId: bowlXI[bowlXI.length - 1],
      target: null, balls: st.balls };
  }
  const inn1 = regInn('A', 'B', XI_A, XI_B, [4, 4, 4, 4, 4, 0]);       // A: 20
  const inn2 = regInn('B', 'A', XI_B, XI_A, [6, 6, 4, 4, 0, 0]);       // B: 20
  inn2.target = 21;
  const so1 = soMeta();                                                 // B bats first
  const st1 = soState(so1);
  [6, 4, 1, 1, 0, 0].forEach(r => ball(st1, { batRuns: r }));           // B super: 12
  so1.balls = st1.balls;
  const so2 = soMeta({ part: 2, battingTeamId: 'A', bowlingTeamId: 'B',
    batters: ['a1', 'a2', 'a3'], bowlingXI: XI_B, bowlerId: 'b8', target: 13 });
  const st2 = soState(so2);
  [4, 4, 1, 0, 0, 0].forEach(r => ball(st2, { batRuns: r }));           // A super: 9
  so2.balls = st2.balls;
  return { matchId: 'm_so', innings: [inn1, inn2, so1, so2], currentInnings: 3, status: 'live' };
}
const MATCH = { id: 'm_so', teamAId: 'A', teamBId: 'B', status: 'completed',
  playingXI: { A: XI_A, B: XI_B }, result: null };

test('stats exclude super-over runs and wickets', () => {
  const score = tiedScoreWithSuperOver();
  const match = Object.assign({}, MATCH, { result: { type: 'win', winnerTeamId: 'B' } });
  const impact = Stats.computeMatchImpact(match, score, { settings: SETTINGS, playerNames: NAMES, teamNames: { A: 'Alpha', B: 'Beta' } });
  const b1 = impact.ranked.find(r => r.playerId === 'b1');
  // b1 regulation: faced ball 1 (6) then crossed... exact regulation runs:
  // inn2 sequence 6,6,4,4,0,0 all by b1 except after odd? No odd runs, so b1 = 20.
  eq(b1.runs, 20, 'b1 runs are regulation only (super-over 11 not added)');
  const a1 = impact.ranked.find(r => r.playerId === 'a1');
  eq(a1.runs, 20, 'a1 runs are regulation only');
  ok(impact.mom, 'MoM computed');
  eq(impact.mom.playerId, 'b1', 'MoM from regulation impact + winning bonus');
});

test('tournament stats exclude super-over innings', () => {
  const score = tiedScoreWithSuperOver();
  const tournament = { id: 't1', teams: [{ id: 'A', name: 'Alpha' }, { id: 'B', name: 'Beta' }],
    players: XI_A.map(id => ({ id, name: NAMES[id], teamId: 'A' })).concat(XI_B.map(id => ({ id, name: NAMES[id], teamId: 'B' }))) };
  const match = Object.assign({}, MATCH, { result: { type: 'win', winnerTeamId: 'B', mom: null } });
  const stats = Stats.computeTournamentStats(tournament, [match], { m_so: score }, { settings: SETTINGS });
  const b1 = stats.batting.find(r => r.playerId === 'b1');
  eq(b1.runs, 20, 'tournament batting runs exclude super over');
  eq(b1.inns, 1, 'super over is not an extra innings');
  const totalBatRuns = stats.batting.reduce((a, r) => a + r.runs, 0);
  eq(totalBatRuns, 40, 'only the 40 regulation runs aggregate');
});

test('points: super-over win counts as a win, NRR uses regulation innings', () => {
  const teams = [{ id: 'A', name: 'Alpha' }, { id: 'B', name: 'Beta' }];
  const match = { id: 'm_so', teamAId: 'A', teamBId: 'B', status: 'completed',
    result: { type: 'win', winnerTeamId: 'B', loserTeamId: 'A', marginType: 'superOver', margin: 3,
      text: 'Beta won the super over 12–9 (match tied 20–20)',
      innings: [
        { teamId: 'A', runs: 20, wickets: 0, legalBalls: 6, allOut: false, oversQuota: 5 },
        { teamId: 'B', runs: 20, wickets: 0, legalBalls: 6, allOut: false, oversQuota: 5 }
      ] } };
  const table = Points.computePointsTable(teams, [match], SETTINGS);
  const bRow = table.find(r => r.teamId === 'B');
  const aRow = table.find(r => r.teamId === 'A');
  eq(bRow.W, 1, 'super-over winner gets the win');
  eq(aRow.L, 1, 'loser');
  eq(bRow.T, 0, 'not recorded as a tie');
  eq(bRow.runsFor, 20, 'NRR runs-for excludes super-over 12');
  eq(aRow.runsFor, 20, 'NRR runs-for excludes super-over 9');
  eq(Math.round(bRow.NRR * 1000) / 1000, 0, 'level regulation scores give level NRR');
});

test('undo crosses the super-over boundary and redo restores it', () => {
  const score = tiedScoreWithSuperOver();
  score.innings[3].balls = []; // empty part 2, as just started
  const undo = Storage.scoreOps.applyUndo(score, [], 'live');
  ok(undo.ok, 'undo ok');
  eq(undo.inningsReopened, true, 'empty super-over innings dropped');
  eq(undo.newScore.innings.length, 3, 'back to super-over part 1');
  eq(undo.newScore.currentInnings, 2, 'current is part 1');
  eq(undo.newScore.innings[2].balls.length, 5, 'last part-1 ball removed');
  const redo = Storage.scoreOps.applyRedo(undo.newScore, undo.newRedo, 'live');
  ok(redo.ok, 'redo ok');
  eq(redo.newScore.innings.length, 4, 'super-over part 2 restored');
  eq(redo.newScore.innings[3].superOver, true, 'restored meta keeps super-over flag');
  eq(redo.newScore.currentInnings, 3, 'current back to part 2');
});

test('existing saved scores without super-over fields still replay', () => {
  const legacy = { battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: XI_A, bowlingXI: XI_B,
    openingStrikerId: 'a1', openingNonStrikerId: 'a2', openingBowlerId: 'b8', target: null,
    balls: [{ batRuns: 4, extraType: null, extraRuns: 0, wicket: null, bowlerId: 'b8', strikerId: 'a1', nonStrikerId: 'a2' }] };
  const st = Scoring.replay(Scoring.configForInnings(legacy, SETTINGS, NAMES), legacy.balls);
  eq(st.totalRuns, 4, 'legacy innings replays');
  eq(st.replayErrors.length, 0, 'no replay errors');
});

console.log('\nsuperover: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
