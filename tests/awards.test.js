/*
 * tests/awards.test.js — Node tests for js/awards.js: the tournament
 * awards ceremony winners list (Champion/Runner-up from the final or
 * the league table, Player of the Tournament, Best Batter/Bowler/
 * Fielder, Most MoM awards, Highest score, Best figures) and the
 * plain-text ceremony script. Run: node tests/awards.test.js
 */
'use strict';

const Settings = require('../public/js/settings.js');
const Scoring = require('../public/js/scoring.js');
const Awards = require('../public/js/awards.js');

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
    { oversPerInnings: 2, playersPerTeam: 5, squadSize: 5 }, over || {});
}
const NAMES = {};
['a1', 'a2', 'a3', 'a4', 'a5', 'b1', 'b2', 'b3', 'b4', 'b5'].forEach(id => { NAMES[id] = id.toUpperCase(); });

function makeInnings(opts) {
  const cfg = { battingTeamId: opts.battingTeamId, bowlingTeamId: opts.bowlingTeamId,
    battingOrder: opts.battingOrder, bowlingXI: opts.bowlingXI,
    openingStrikerId: opts.striker, openingNonStrikerId: opts.nonStriker,
    openingBowlerId: opts.bowler, settings: opts.settings,
    target: opts.target == null ? null : opts.target, playerNames: NAMES };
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
const A5 = ['a1', 'a2', 'a3', 'a4', 'a5'], B5 = ['b1', 'b2', 'b3', 'b4', 'b5'];
function mkMatch(id, innings, result, over) {
  return Object.assign({ id, tournamentId: 't1', teamAId: 'A', teamBId: 'B', status: 'completed',
    date: '2026-12-0' + id.slice(1), playingXI: { A: A5.slice(), B: B5.slice() }, result,
    _score: { matchId: id, innings, currentInnings: innings.length - 1, status: 'completed' } }, over || {});
}
const TOURNAMENT = { id: 't1', name: 'Cup',
  teams: [{ id: 'A', name: 'Alpha' }, { id: 'B', name: 'Beta' }],
  players: A5.map(id => ({ id, name: NAMES[id], teamId: 'A' }))
    .concat(B5.map(id => ({ id, name: NAMES[id], teamId: 'B' }))) };

/* Match 1: A 52/0 (a1 52 off 12) beat B 1/3 (a5 3 wkts, a2 catch). MoM a1. */
function match1(over) {
  const settings = mkSettings();
  const inn1 = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings, balls: [
      { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 6 }, { batRuns: 1 },
      { batRuns: 6, nextBowler: 'b4' }, { batRuns: 6 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 5 }
    ] });
  const inn2 = makeInnings({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B5, bowlingXI: A5,
    striker: 'b1', nonStriker: 'b2', bowler: 'a5', settings, target: 53, balls: [
      { wicket: { type: 'bowled' } },
      { wicket: { type: 'caught', fielderId: 'a2' }, incoming: 'b3' },
      { wicket: { type: 'lbw' }, incoming: 'b4' },
      { batRuns: 1, incoming: 'b5' }, { batRuns: 0 }, { batRuns: 0 },
      { batRuns: 0, nextBowler: 'a4' }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }
    ] });
  return mkMatch('m1', [inn1, inn2],
    { type: 'win', winnerTeamId: 'A', loserTeamId: 'B', marginType: 'runs', margin: 51,
      text: 'Alpha won by 51 runs', mom: { playerId: 'a1', points: 110, auto: true } }, over);
}

/* Match 2: B 30/0 (b1 30), A chase 31 (a1 31 off 6). MoM a1 (organizer). */
function match2(over) {
  const settings = mkSettings();
  const inn1 = makeInnings({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B5, bowlingXI: A5,
    striker: 'b1', nonStriker: 'b2', bowler: 'a5', settings, balls: [
      { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 1 },
      { batRuns: 6, nextBowler: 'a4' }, { batRuns: 3 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }
    ] });
  const inn2 = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings, target: 31, balls: [
      { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 1 }
    ] });
  return mkMatch('m2', [inn1, inn2],
    { type: 'win', winnerTeamId: 'A', loserTeamId: 'B', marginType: 'wickets', margin: 4,
      text: 'Alpha won by 4 wickets', mom: { playerId: 'a1', points: 56, auto: false } }, over);
}

function awardsOf(matches) {
  const scores = {};
  matches.forEach(m => { if (m._score) scores[m.id] = m._score; });
  return Awards.computeAwards(TOURNAMENT, matches, scores, { settings: mkSettings() });
}
function byKey(model, key) { return model.awards.filter(a => a.key === key)[0]; }

test('pure league crowns the points-table top two once all matches are done', () => {
  const model = awardsOf([match1(), match2()]);
  eq(model.allCompleted, true, 'all completed');
  eq(model.ready, true, 'ceremony ready');
  eq(model.championBasis, 'league', 'league basis');
  eq(byKey(model, 'champion').name, 'Alpha', 'champion');
  eq(byKey(model, 'champion').decided, true, 'champion decided');
  has(byKey(model, 'champion').detail, 'League champions', 'champion detail');
  eq(byKey(model, 'runnerUp').name, 'Beta', 'runner-up');
  eq(model.finalMatch, null, 'no final');
});

test('player awards come from the stats and MVP aggregates', () => {
  const model = awardsOf([match1(), match2()]);
  eq(byKey(model, 'bestBatter').playerId, 'a1', 'best batter');
  has(byKey(model, 'bestBatter').detail, '83 runs', 'best batter detail');
  eq(byKey(model, 'bestBowler').playerId, 'a5', 'best bowler');
  has(byKey(model, 'bestBowler').detail, '3 wickets', 'best bowler detail');
  eq(byKey(model, 'playerOfTournament').playerId, 'a1', 'player of tournament');
  has(byKey(model, 'playerOfTournament').detail, '216 MVP points', 'pott detail');
  eq(byKey(model, 'bestFielder').playerId, 'a2', 'best fielder');
  has(byKey(model, 'bestFielder').detail, '1 catch', 'fielder detail');
  eq(byKey(model, 'mostMom').playerId, 'a1', 'most MoM');
  has(byKey(model, 'mostMom').detail, '2 Man of the Match awards', 'mom detail');
  eq(byKey(model, 'highestScore').playerId, 'a1', 'highest score');
  has(byKey(model, 'highestScore').detail, '52*', 'highest score detail');
  eq(byKey(model, 'bestFigures').playerId, 'a5', 'best figures');
  has(byKey(model, 'bestFigures').detail, '3/1', 'figures detail');
  model.awards.forEach(a => eq(a.decided, true, a.key + ' decided'));
});

test('ceremony order announces individual honours first, champion last', () => {
  const model = awardsOf([match1(), match2()]);
  eq(model.awards.length, 9, 'nine awards');
  eq(model.awards[0].key, 'bestFielder', 'first announced');
  eq(model.awards[8].key, 'champion', 'champion last');
  eq(model.awards[7].key, 'runnerUp', 'runner-up before champion');
});

test('a played final decides champion and runner-up over the league table', () => {
  const fin = match2({ id: 'm3', label: 'Final' });
  fin.result = { type: 'win', winnerTeamId: 'B', loserTeamId: 'A', marginType: 'runs', margin: 9,
    text: 'Beta won by 9 runs', mom: { playerId: 'b1', points: 60, auto: true } };
  const model = awardsOf([match1(), match2(), fin]);
  eq(model.championBasis, 'final', 'final basis');
  eq(byKey(model, 'champion').name, 'Beta', 'final winner is champion');
  eq(byKey(model, 'runnerUp').name, 'Alpha', 'final loser is runner-up');
  has(byKey(model, 'champion').detail, 'Beta won by 9 runs', 'champion detail');
  eq(model.finalMatch.id, 'm3', 'final match recorded');
  eq(model.leagueLeader.name, 'Alpha', 'league leader still reported');
});

test('unfinished tournament: provisional leaders, champion pending', () => {
  const upcoming = { id: 'm3', tournamentId: 't1', teamAId: 'A', teamBId: 'B', status: 'upcoming',
    label: 'Final', date: '2026-12-05', playingXI: { A: A5.slice(), B: B5.slice() }, result: null };
  const model = awardsOf([match1(), match2(), upcoming]);
  eq(model.ready, false, 'not ready');
  eq(model.completedMatches, 2, 'completed count');
  eq(model.totalMatches, 3, 'total count');
  eq(byKey(model, 'champion').name, null, 'champion pending while a final awaits');
  eq(byKey(model, 'bestBatter').playerId, 'a1', 'provisional best batter');
  eq(byKey(model, 'bestBatter').decided, false, 'provisional flag');
  eq(model.leagueLeader.name, 'Alpha', 'league leader named');
});

test('highest score prefers the not-out innings on a tie', () => {
  const settings = mkSettings();
  const inn1 = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings, balls: [
      { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 },
      { wicket: { type: 'bowled' } },
      { batRuns: 0, incoming: 'a3', nextBowler: 'b4' }, { batRuns: 0 }, { batRuns: 0 },
      { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }
    ] });
  const inn2 = makeInnings({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B5, bowlingXI: A5,
    striker: 'b1', nonStriker: 'b2', bowler: 'a5', settings, target: 31, balls: [
      { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 0 },
      { batRuns: 0, nextBowler: 'a4' }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }
    ] });
  const m = mkMatch('m1', [inn1, inn2],
    { type: 'tie', winnerTeamId: null, loserTeamId: null, marginType: null, margin: 0, text: 'Match tied' });
  const model = awardsOf([m]);
  eq(byKey(model, 'highestScore').playerId, 'b1', 'not-out 30* beats dismissed 30');
  has(byKey(model, 'highestScore').detail, '30*', 'detail');
  eq(byKey(model, 'bestBatter').playerId, 'a1', 'best batter tie-breaks by strike rate');
});

test('shortlists carry the top three with values', () => {
  const model = awardsOf([match1(), match2()]);
  eq(model.shortlists.batting[0].name, 'A1', 'batting leader');
  eq(model.shortlists.batting[0].value, '83 runs', 'batting value');
  eq(model.shortlists.bowling[0].name, 'A5', 'bowling leader');
  eq(model.shortlists.mvp[0].value, '216 MVP points', 'mvp value');
  ok(model.shortlists.batting.length <= 3, 'shortlist capped at three');
});

test('ceremony text lists winners and labels provisional tournaments', () => {
  const done = awardsOf([match1(), match2()]);
  const text = Awards.ceremonyText(TOURNAMENT, done);
  has(text, 'Cup — Awards', 'title');
  has(text, 'Champion: Alpha', 'champion line');
  has(text, 'Player of the Tournament: A1 (Alpha)', 'pott line');
  ok(text.indexOf('Provisional') === -1, 'no provisional label when finished');

  const upcoming = { id: 'm3', tournamentId: 't1', teamAId: 'A', teamBId: 'B', status: 'upcoming',
    label: 'Final', playingXI: { A: A5.slice(), B: B5.slice() }, result: null };
  const live = awardsOf([match1(), upcoming]);
  const liveText = Awards.ceremonyText(TOURNAMENT, live);
  has(liveText, 'Provisional — 1 of 2 matches played', 'provisional label');
  has(liveText, 'Champion: To be decided', 'pending champion line');
});

test('no completed matches: every award undecided, nothing crashes', () => {
  const model = awardsOf([]);
  eq(model.completedMatches, 0, 'no matches');
  eq(model.ready, false, 'not ready');
  model.awards.forEach(a => eq(a.name, null, a.key + ' empty'));
  eq(model.leagueLeader, null, 'no league leader');
  const text = Awards.ceremonyText(TOURNAMENT, model);
  has(text, 'To be decided', 'text handles empty awards');
});

console.log('\nawards.test.js: ' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
