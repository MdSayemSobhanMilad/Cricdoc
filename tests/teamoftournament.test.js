/*
 * tests/teamoftournament.test.js — Node tests for
 * js/teamoftournament.js: the auto-picked, role-balanced Team of
 * the Tournament (quotas, keeper by stumpings, captain = MVP
 * leader, shortfall filling, reserves, batting order, text export).
 * Run: node tests/teamoftournament.test.js
 */
'use strict';

const Settings = require('../public/js/settings.js');
const Scoring = require('../public/js/scoring.js');
const Tot = require('../public/js/teamoftournament.js');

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

/* Same two matches as the awards tests: a1 stars with the bat
 * (83 runs, 2× MoM, 216 MVP pts), a5 takes 3 wickets, b1 scores 31. */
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

/* Match 3: a2 keeps wicket — two stumpings — and a5 scores 31* in
 * the chase, making him a genuine all-rounder. */
function match3(over) {
  const settings = mkSettings();
  const inn1 = makeInnings({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B5, bowlingXI: A5,
    striker: 'b1', nonStriker: 'b2', bowler: 'a5', settings, balls: [
      { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 },
      { wicket: { type: 'stumped', fielderId: 'a2' } },
      { batRuns: 6, incoming: 'b3' },
      { wicket: { type: 'stumped', fielderId: 'a2' }, nextBowler: 'a4' },
      { batRuns: 0, incoming: 'b4' }, { batRuns: 0 }, { batRuns: 0 },
      { batRuns: 0 }, { batRuns: 0 }
    ] });
  const inn2 = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a5', nonStriker: 'a2', bowler: 'b5', settings, target: 31, balls: [
      { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 1 }
    ] });
  return mkMatch('m3', [inn1, inn2],
    { type: 'win', winnerTeamId: 'A', loserTeamId: 'B', marginType: 'wickets', margin: 4,
      text: 'Alpha won by 4 wickets', mom: { playerId: 'a5', points: 80, auto: true } }, over);
}

function teamOf(matches, settingsOver) {
  const scores = {};
  matches.forEach(m => { if (m._score) scores[m.id] = m._score; });
  return Tot.computeTeamOfTournament(TOURNAMENT, matches, scores,
    { settings: mkSettings(settingsOver) });
}
function xiIds(model) { return model.xi.map(r => r.playerId); }

test('quotas scale with the format and always sum to the team size', () => {
  const xi = Tot.quotasFor(11, true);
  eq(xi.batter, 5, 'XI batters'); eq(xi.keeper, 1, 'XI keeper');
  eq(xi.allrounder, 2, 'XI all-rounders'); eq(xi.bowler, 3, 'XI bowlers');
  eq(Tot.quotasFor(11, false).batter, 6, 'no keeper evidence: place goes to a batter');
  eq(Tot.quotasFor(11, false).keeper, 0, 'no keeper slot without stumpings');
  [11, 8, 5, 3, 2].forEach(n => {
    const q = Tot.quotasFor(n, true);
    eq(q.batter + q.keeper + q.allrounder + q.bowler, n, 'quotas sum for ' + n);
    ok(q.bowler >= 1, 'at least one bowler for ' + n);
  });
  eq(Tot.quotasFor(0, true).bowler, 0, 'empty team has no quotas');
});

test('role classification needs real contributions in both disciplines', () => {
  eq(Tot.classifyRole({ battingPts: 60, bowlingPts: 25, bowled: true }), 'allrounder', 'runs + a wicket');
  eq(Tot.classifyRole({ battingPts: 19, bowlingPts: 25, bowled: true }), 'bowler', 'too few batting points');
  eq(Tot.classifyRole({ battingPts: 60, bowlingPts: 24, bowled: true }), 'batter', 'no wicket yet');
  eq(Tot.classifyRole({ battingPts: 0, bowlingPts: 0, bowled: true }), 'bowler', 'wicketless bowler');
  eq(Tot.classifyRole({ battingPts: 40, bowlingPts: 0, bowled: false }), 'batter', 'did not bowl');
  eq(Tot.classifyRole({ battingPts: 0, bowlingPts: 0, bowled: false }), 'batter', 'fielding-only contributor');
});

test('five-a-side team: format size, captain is the MVP leader, bowler included', () => {
  const model = teamOf([match1(), match2()]);
  eq(model.teamSize, 5, 'team size follows playersPerTeam');
  eq(model.xi.length, 5, 'five picked');
  eq(model.poolSize, 10, 'pool is everyone who played');
  eq(model.captainId, 'a1', 'MVP leader captains');
  ok(xiIds(model).indexOf('a1') !== -1, 'captain in the team');
  ok(xiIds(model).indexOf('a5') !== -1, 'leading bowler a5 picked');
  eq(model.xi.filter(r => r.playerId === 'a5')[0].role, 'bowler', 'a5 as bowler');
  eq(model.decided, true, 'decided when all matches complete');
  eq(model.keeperId, null, 'no stumpings, no keeper');
  const ids = xiIds(model);
  eq(new Set(ids).size, ids.length, 'no player picked twice');
});

test('batting order puts bowlers last and numbers the whole team', () => {
  const model = teamOf([match1(), match2()]);
  model.xi.forEach((r, i) => eq(r.battingOrder, i + 1, 'order numbers'));
  const lastBowler = model.xi.map(r => r.role).lastIndexOf('bowler');
  const firstNonBowlerAfter = model.xi.findIndex((r, i) => i > lastBowler && r.role !== 'bowler');
  eq(firstNonBowlerAfter, -1, 'no batter below a bowler');
  eq(model.xi[0].playerId, 'a1', 'top batting points open the order');
});

test('reserves are the next MVP players and never overlap the team', () => {
  const model = teamOf([match1(), match2()]);
  ok(model.reserves.length > 0 && model.reserves.length <= 4, 'up to four reserves');
  const ids = xiIds(model);
  model.reserves.forEach(r => ok(ids.indexOf(r.playerId) === -1, 'reserve not in XI'));
  for (let i = 1; i < model.reserves.length; i++) {
    ok(model.reserves[i - 1].mvpTotal >= model.reserves[i].mvpTotal, 'reserves in MVP order');
  }
});

test('keeper slot goes to the most stumpings; all-rounder needs runs and wickets', () => {
  const model = teamOf([match1(), match2(), match3()]);
  eq(model.keeperId, 'a2', 'a2 kept wicket (2 stumpings)');
  const keeper = model.xi.filter(r => r.isKeeper)[0];
  eq(keeper.roleLabel, 'Wicket-keeper', 'keeper label');
  has(keeper.reason, '2 stumpings', 'keeper reason');
  const a5 = model.xi.filter(r => r.playerId === 'a5')[0];
  ok(a5, 'a5 picked');
  eq(a5.role, 'allrounder', 'a5: 24 runs + wickets = all-rounder');
  has(a5.reason, 'All-rounder', 'all-rounder reason');
});

test('XI format on a small pool: pool caps the team and shortfalls are reported', () => {
  const model = teamOf([match1(), match2()], { playersPerTeam: 11, squadSize: 11 });
  eq(model.teamSize, 10, 'pool of ten caps the XI');
  eq(model.xi.length, 10, 'everyone picked');
  ok(model.shortfalls.length > 0, 'unfilled role quotas reported');
  has(model.shortfalls.join(' '), 'all-rounder', 'all-rounder shortfall named');
});

test('balance and team counts describe the picked team', () => {
  const model = teamOf([match1(), match2(), match3()]);
  const b = model.balance;
  eq(b.batter + b.keeper + b.allrounder + b.bowler, model.xi.length, 'balance sums to team');
  ok(b.bowlingOptions >= 1, 'at least one bowling option');
  eq(model.countsByTeam.reduce((s, t) => s + t.count, 0), model.xi.length, 'team counts sum');
  model.xi.forEach(r => { has(r.detail, 'MVP points', 'detail carries MVP points'); ok(r.reason, 'reason present'); });
});

test('provisional while matches remain; empty tournament is safe', () => {
  const upcoming = { id: 'm4', tournamentId: 't1', teamAId: 'A', teamBId: 'B', status: 'upcoming',
    label: 'Final', date: '2026-12-06', playingXI: { A: A5.slice(), B: B5.slice() }, result: null };
  const live = teamOf([match1(), upcoming]);
  eq(live.decided, false, 'provisional');
  ok(live.xi.length > 0, 'team so far still picked');
  const text = Tot.teamText(TOURNAMENT, live);
  has(text, 'Provisional — 1 of 2 matches played', 'provisional label in text');

  const empty = teamOf([]);
  eq(empty.xi.length, 0, 'no team without matches');
  eq(empty.captainId, null, 'no captain');
  has(Tot.teamText(TOURNAMENT, empty), 'No completed matches yet', 'empty text');
});

test('text export numbers the team with captain and keeper marks', () => {
  const model = teamOf([match1(), match2(), match3()]);
  const text = Tot.teamText(TOURNAMENT, model);
  has(text, 'Cup — Team of the Tournament', 'title');
  has(text, 'A1 (C)', 'captain mark');
  has(text, 'A2 (wk)', 'keeper mark');
  has(text, 'Reserves:', 'reserves line');
  ok(text.indexOf('Provisional') === -1, 'no provisional label when finished');
});

test('selection is deterministic', () => {
  const a = teamOf([match1(), match2(), match3()]);
  const b = teamOf([match1(), match2(), match3()]);
  eq(JSON.stringify(a.xi), JSON.stringify(b.xi), 'same team twice');
});

console.log('\nteamoftournament.test.js: ' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
