/*
 * tests/mvp.test.js — Node tests for js/mvp.js: Tournament MVP points
 * (per-match impact points + Man of the Match bonus, aggregated into
 * the MVP leaderboard). Run: node tests/mvp.test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const Settings = require('../public/js/settings.js');
const Scoring = require('../public/js/scoring.js');
const Stats = require('../public/js/stats.js');
const Mvp = require('../public/js/mvp.js');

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
['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'b1', 'b2', 'b3', 'b4', 'b5', 'b6'].forEach(id => { NAMES[id] = id.toUpperCase(); });
const TEAM_NAMES = { A: 'Alpha', B: 'Beta' };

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
function mkMatch(id, innings, result) {
  return { id, tournamentId: 't1', teamAId: 'A', teamBId: 'B', status: 'completed',
    date: '2026-12-0' + id.slice(1), playingXI: { A: A5.slice(), B: B5.slice() }, result,
    _score: { matchId: id, innings, currentInnings: innings.length - 1, status: 'completed' } };
}
const TOURNAMENT = { id: 't1', name: 'Cup',
  teams: [{ id: 'A', name: 'Alpha' }, { id: 'B', name: 'Beta' }],
  players: A5.concat(['a6']).map(id => ({ id, name: NAMES[id], teamId: 'A' }))
    .concat(B5.map(id => ({ id, name: NAMES[id], teamId: 'B' }))) };

/* Match 1: A 52/0 (a1 52 off 12) beat B 1/3 (a5 3 wkts). Auto MoM a1 (110). */
function match1() {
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
      text: 'Alpha won by 51 runs', mom: { playerId: 'a1', points: 110, auto: true } });
}

/* Match 2: B 30/0 (b1 30 off 12), A chase 31 (a1 31 off 6). Organizer picks a1 as MoM. */
function match2() {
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
      text: 'Alpha won by 4 wickets', mom: { playerId: 'a1', points: 56, auto: false } });
}

function mvpOf(matches) {
  const scores = {};
  matches.forEach(m => { scores[m.id] = m._score; });
  return Mvp.computeTournamentMvp(TOURNAMENT, matches, scores, { settings: mkSettings() });
}
function byId(rows, pid) { return rows.filter(r => r.playerId === pid)[0]; }

test('MVP aggregates impact points + MoM bonus across matches', () => {
  const mvp = mvpOf([match1(), match2()]);
  eq(mvp.completedMatches, 2, 'completed matches');
  const a1 = byId(mvp.rows, 'a1');
  // m1: impact 110 + 25 MoM; m2: impact 56 (31 + 10 sixes + 5 not out + 10 win) + 25 organizer MoM
  eq(a1.impact, 166, 'a1 impact sum');
  eq(a1.momCount, 2, 'a1 MoM count');
  eq(a1.momBonus, 50, 'a1 MoM bonus');
  eq(a1.total, 216, 'a1 MVP total');
  eq(a1.batting, 146, 'a1 batting points 100 + 46');
  eq(a1.bonus, 20, 'a1 winning bonuses');
  eq(a1.runs, 83, 'a1 runs 52 + 31');
  eq(a1.mat, 2, 'a1 matches');
  eq(mvp.leader.playerId, 'a1', 'leader is a1');
  eq(mvp.rows[0].playerId, 'a1', 'a1 ranked first');
  eq(mvp.rows[0].rank, 1, 'rank 1');
  const a5 = byId(mvp.rows, 'a5');
  eq(a5.total, 105, 'a5: 95 (m1) + 10 win bonus (m2)');
  eq(a5.wickets, 3, 'a5 wickets');
  const b1 = byId(mvp.rows, 'b1');
  eq(b1.total, 42, 'b1: 0 (m1) + 42 batting (m2: 30 + 5 fours + 2 six + 5 not out; 8 balls faced, no SR bonus)');
  eq(b1.momCount, 0, 'organizer pick means b1 gets no MoM bonus');
  const a2 = byId(mvp.rows, 'a2');
  eq(a2.fielding, 10, 'a2 catch points count toward MVP');
  // MVP total = sum of Stats impact totals + 25 per stored MoM
  [match1(), match2()].forEach(m => {
    const impact = Stats.computeMatchImpact(m, m._score, { settings: mkSettings(), playerNames: NAMES, teamNames: TEAM_NAMES });
    impact.ranked.forEach(e => {
      const line = byId(mvp.rows, e.playerId).perMatch.filter(x => x.matchId === m.id)[0];
      eq(line.total, e.total + (m.result.mom.playerId === e.playerId ? Mvp.MOM_BONUS : 0),
        'per-match MVP line matches impact for ' + e.playerId + ' in ' + m.id);
    });
  });
});

test('per-match breakdown: opponents, MoM flags, sums to total', () => {
  const mvp = mvpOf([match2(), match1()]); // input order must not matter
  const a1 = byId(mvp.rows, 'a1');
  eq(a1.perMatch.length, 2, 'two match lines');
  eq(a1.perMatch[0].matchId, 'm1', 'lines in date order');
  eq(a1.perMatch[0].opponentName, 'Beta', 'opponent named');
  eq(a1.perMatch[0].isMom, true, 'm1 MoM flagged');
  eq(a1.perMatch[0].total, 135, 'm1 line total');
  eq(a1.perMatch[1].total, 81, 'm2 line total');
  eq(a1.perMatch.reduce((s, x) => s + x.total, 0), a1.total, 'lines sum to MVP total');
  eq(a1.perMatch[0].batting + a1.perMatch[0].bowling + a1.perMatch[0].fielding +
     a1.perMatch[0].bonus + a1.perMatch[0].momBonus, a1.perMatch[0].total, 'line components sum');
});

test('ties share a rank; tie-breaks order by MoMs, wickets, runs', () => {
  const mvp = mvpOf([match1()]);
  const zeros = mvp.rows.filter(r => r.total === 0);
  ok(zeros.length >= 2, 'several scoreless players');
  zeros.forEach(r => eq(r.rank, zeros[0].rank, 'equal totals share a rank'));
  const names = zeros.map(r => r.name);
  eq(names.join(','), names.slice().sort().join(','), 'full ties order by name');
  // a3 (10: win bonus only, 0 wkts/runs) vs a4 (15) — distinct totals, distinct ranks
  ok(byId(mvp.rows, 'a4').rank < byId(mvp.rows, 'a3').rank, 'higher total ranks higher');
});

test('MoM bonus reaches a picked player missing from the impact table', () => {
  const m = match1();
  m.result.mom = { playerId: 'a6', points: 0, auto: false }; // squad member, not in XI
  const mvp = mvpOf([m]);
  const a6 = byId(mvp.rows, 'a6');
  ok(a6, 'a6 appears on the leaderboard');
  eq(a6.total, Mvp.MOM_BONUS, 'bonus-only total');
  eq(a6.mat, 1, 'appearance counted');
  eq(a6.perMatch[0].opponentName, 'Beta', 'opponent resolved from squad team');
  eq(byId(mvp.rows, 'a1').momCount, 0, 'a1 no longer the MoM');
});

test('empty states: no matches, non-completed only, no-result match', () => {
  const empty = Mvp.computeTournamentMvp(TOURNAMENT, [], {}, {});
  eq(empty.rows.length, 0, 'no rows');
  eq(empty.leader, null, 'no leader');
  const upcoming = match1(); upcoming.status = 'upcoming';
  const none = mvpOf([upcoming]);
  eq(none.completedMatches, 0, 'upcoming ignored');
  eq(none.rows.length, 0, 'no rows before completion');
  const nr = mkMatch('m3', [], { type: 'nr', winnerTeamId: null, text: 'No result' });
  const withNr = mvpOf([nr]);
  eq(withNr.completedMatches, 1, 'NR counted as completed');
  ok(withNr.rows.length > 0, 'XI players listed for NR');
  eq(withNr.leader, null, 'no leader when nobody has points');
  withNr.rows.forEach(r => eq(r.total, 0, 'NR awards no points'));
});

test('formula constants are exported for the UI note', () => {
  eq(Mvp.MOM_BONUS, 25, 'MoM bonus is 25');
  has(Mvp.FORMULA_NOTE, '25 bonus points', 'note states the bonus');
  has(Mvp.FORMULA_NOTE, 'Super-over balls never count', 'note states super-over exclusion');
});

test('UI wiring: script load order and Stats-tab leaderboard', () => {
  const root = path.join(__dirname, '..');
  const index = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'public/css/styles.css'), 'utf8');
  ok(index.indexOf('js/stats.js') < index.indexOf('js/mvp.js'), 'mvp.js loads after stats.js');
  ok(index.indexOf('js/mvp.js') < index.indexOf('js/app.js'), 'mvp.js loads before app.js');
  has(app, 'Mvp.computeTournamentMvp', 'MVP computed in the app');
  has(app, 'MVP leaderboard', 'leaderboard section rendered');
  has(app, 'Player of the Tournament', 'leader card rendered');
  has(app, 'Mvp.FORMULA_NOTE', 'formula note shown');
  has(css, '.mvp-leader', 'MVP leader styling present');
  ok(css.slice(css.indexOf('.mvp-leader'), css.indexOf('.mvp-leader') + 400).indexOf('#') === -1,
    'MVP styles use tokens, no hard-coded colours');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
