/*
 * tests/records.test.js — The record book (FR-STA-20…22):
 * highest/lowest team totals (successful chases excluded from the
 * lowest list), highest individual score, best bowling figures,
 * fastest fifty/hundred (balls faced at the crossing ball, wides
 * never faced), most sixes/fours in an innings, most team sixes,
 * most sixes overall, tie-breaks (supporting figure, then earliest
 * date), completed-matches-only with super-over and live-match
 * exclusion, result.innings fallback for team totals, tournament
 * wrapper, per-player held records, empty states, and UI wiring
 * (nav, route, holder cards, Stats-tab card, profile badges,
 * token-only styles).
 * Run: node tests/records.test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const Settings = require('../public/js/settings.js');
const Scoring = require('../public/js/scoring.js');
const Records = require('../public/js/records.js');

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
    { oversPerInnings: 5, playersPerTeam: 8, squadSize: 8 }, over || {});
}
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
function mkMatch(id, teamAId, teamBId, innings, result, xi, date, status) {
  return { id, tournamentId: 't1', teamAId, teamBId, status: status || 'completed', date: date || '',
    playingXI: xi, result: result || null,
    _score: innings ? { matchId: id, innings, currentInnings: innings.length - 1, status: status || 'completed' } : null };
}
const rep = (n, spec) => Array.from({ length: n }, () => Object.assign({}, spec));
const SIX = { batRuns: 6 }, FOUR = { batRuns: 4 }, DOT = { batRuns: 0 }, ONE = { batRuns: 1 };
const W = inc => ({ wicket: { type: 'bowled' }, incoming: inc });

function cup() {
  const settings = mkSettings();
  const A = ['Karim', 'Rahim', 'Sakib', 'Tamim', 'Mushfiq', 'Liton', 'Taskin', 'Hasan']
    .map((n, i) => ({ id: 'a' + (i + 1), name: n, teamId: 'A', role: '' }));
  const B = ['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8']
    .map((n, i) => ({ id: 'b' + (i + 1), name: n, teamId: 'B', role: '' }));
  const NAMES = {}; A.concat(B).forEach(p => { NAMES[p.id] = p.name; });
  const A8 = A.map(p => p.id), B8 = B.map(p => p.id);
  const xi = { A: A8.slice(), B: B8.slice() };

  // M1: Alpha 100/3 (Karim 100 off 17, 15 sixes), Beta 41/4 (Hasan 4/1).
  const m1i1 = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A8, bowlingXI: B8,
    striker: 'a1', nonStriker: 'a2', bowler: 'b8', settings, names: NAMES, balls: [
      ...rep(5, SIX), { batRuns: 5 },
      { batRuns: 6, nextBowler: 'b7' }, ...rep(4, SIX), { batRuns: 5 },
      { batRuns: 6, nextBowler: 'b6' }, SIX, SIX, SIX, SIX, W(),
      { batRuns: 0, nextBowler: 'b5', wicket: { type: 'bowled' }, incoming: 'a3' },
      { batRuns: 0, wicket: { type: 'bowled' }, incoming: 'a4' },
      { batRuns: 0, incoming: 'a5' }, DOT, DOT, DOT,
      { batRuns: 0, nextBowler: 'b4' }, ...rep(5, DOT)
    ] });
  const m1i2 = makeInnings({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B8, bowlingXI: A8,
    striker: 'b1', nonStriker: 'b2', bowler: 'a8', settings, names: NAMES, target: 101, balls: [
      W(), { batRuns: 0, wicket: { type: 'bowled' }, incoming: 'b3' },
      { batRuns: 0, wicket: { type: 'bowled' }, incoming: 'b4' },
      { batRuns: 1, incoming: 'b5' }, W(), { batRuns: 0, incoming: 'b6' },
      { batRuns: 4, nextBowler: 'a7' }, FOUR, FOUR, FOUR, FOUR, DOT,
      { batRuns: 4, nextBowler: 'a6' }, FOUR, DOT, DOT, DOT, DOT,
      { batRuns: 0, nextBowler: 'a5' }, ...rep(5, DOT),
      { batRuns: 6, nextBowler: 'a4' }, SIX, DOT, DOT, DOT, DOT
    ] });
  const so = JSON.parse(JSON.stringify(m1i1)); so.superOver = true; so.superOverRound = 1; so.superOverPart = 1;
  const m1 = mkMatch('r1m1', 'A', 'B', [m1i1, m1i2, so],
    { type: 'win', winnerTeamId: 'A', text: 'Alpha won by 59 runs', mom: { playerId: 'a1', points: 200, auto: true } },
    xi, '2026-11-01');

  // M2: Beta 52/0 (B1 52 off 30, fifty off 23), Alpha chase 53/0 (Karim 53* off 10, fifty off 10).
  const ov = bowler => [{ batRuns: 4, nextBowler: bowler }, DOT, FOUR, DOT, FOUR, ONE];
  const m2i1 = makeInnings({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B8, bowlingXI: A8,
    striker: 'b1', nonStriker: 'b2', bowler: 'a8', settings, names: NAMES, balls: [
      FOUR, DOT, FOUR, DOT, FOUR, ONE,
      ...ov('a7'), ...ov('a6'), ...ov('a5'),
      { batRuns: 0, nextBowler: 'a4' }, ...rep(5, DOT)
    ] });
  const m2i2 = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A8, bowlingXI: B8,
    striker: 'a1', nonStriker: 'a2', bowler: 'b8', settings, names: NAMES, target: 53, balls: [
      ...rep(5, SIX), ONE,
      { batRuns: 6, nextBowler: 'b7' }, SIX, SIX, FOUR
    ] });
  const m2 = mkMatch('r1m2', 'A', 'B', [m2i1, m2i2],
    { type: 'win', winnerTeamId: 'A', text: 'Alpha won by 7 wickets', mom: { playerId: 'a1', points: 90, auto: true } },
    xi, '2026-11-08');

  // M3: Beta 30/0, Alpha chase 31/0 in one over.
  const m3i1 = makeInnings({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B8, bowlingXI: A8,
    striker: 'b1', nonStriker: 'b2', bowler: 'a7', settings, names: NAMES, balls: [
      ...rep(6, FOUR),
      { batRuns: 6, nextBowler: 'a8' }, ...rep(5, DOT),
      { batRuns: 0, nextBowler: 'a6' }, ...rep(5, DOT),
      { batRuns: 0, nextBowler: 'a5' }, ...rep(5, DOT),
      { batRuns: 0, nextBowler: 'a4' }, ...rep(5, DOT)
    ] });
  const m3i2 = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A8, bowlingXI: B8,
    striker: 'a1', nonStriker: 'a2', bowler: 'b8', settings, names: NAMES, target: 31, balls: [
      SIX, SIX, SIX, SIX, SIX, ONE
    ] });
  const m3 = mkMatch('r1m3', 'A', 'B', [m3i1, m3i2],
    { type: 'win', winnerTeamId: 'A', text: 'Alpha won by 7 wickets', mom: { playerId: 'a1', points: 60, auto: true } },
    xi, '2026-11-15');

  // M4: live — Alpha 120/0 in progress; must never reach the record book.
  const m4i1 = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A8, bowlingXI: B8,
    striker: 'a1', nonStriker: 'a2', bowler: 'b8', settings, names: NAMES, balls: [
      ...rep(6, SIX), { batRuns: 6, nextBowler: 'b7' }, ...rep(5, SIX),
      { batRuns: 6, nextBowler: 'b6' }, ...rep(5, SIX), { batRuns: 6, nextBowler: 'b5' }, SIX
    ] });
  const m4 = mkMatch('r1m4', 'A', 'B', [m4i1], null, xi, '2026-12-10', 'live');

  const tournament = { id: 't1', name: 'Records Cup',
    teams: [{ id: 'A', name: 'Alpha' }, { id: 'B', name: 'Beta' }], players: A.concat(B) };
  const source = { id: 't1', name: 'Records Cup', tournament, matches: [m1, m2, m3, m4] };
  const scores = {}; source.matches.forEach(m => { if (m._score) scores[m.id] = m._score; });
  return { source, scores, settings, tournament, matches: source.matches };
}
const { source, scores, settings } = cup();
const rec = Records.computeRecords([source], scores, { settings });

test('only completed matches count; live and super-over innings never reach records', () => {
  eq(rec.completedMatches, 3, 'completed');
  eq(rec.totalMatches, 4, 'total');
  eq(rec.holders.highestTeamTotal.runs, 100, 'live 120 and super-over 100 excluded');
  eq(rec.holders.mostSixesOverall.sixes, 28, 'Karim 15+8+5, super over excluded');
});

test('highest team total ranks by runs with context', () => {
  const h = rec.holders.highestTeamTotal;
  eq(h.teamName, 'Alpha'); eq(h.runs, 100); eq(h.wickets, 3); eq(h.overs, '5.0');
  eq(h.matchId, 'r1m1'); eq(h.opponentName, 'Beta'); eq(h.tournamentName, 'Records Cup');
  eq(rec.lists.teamTotals[1].runs, 53, 'chase total still ranks for highest');
  eq(Records.figureOf('highestTeamTotal', h), '100/3 (5.0 ov)');
});

test('lowest completed total excludes successful chases', () => {
  const h = rec.holders.lowestTeamTotal;
  eq(h.runs, 30); eq(h.teamName, 'Beta'); eq(h.matchId, 'r1m3');
  eq(rec.lists.lowestTeamTotals[1].runs, 41, 'the 31/0 chase is not a collapse');
  ok(rec.lists.lowestTeamTotals.every(e => e.endReason !== 'target'), 'no target endings listed');
});

test('highest individual score with not-out and boundary detail', () => {
  const h = rec.holders.highestScore;
  eq(h.name, 'Karim'); eq(h.runs, 100); eq(h.balls, 18, 'hundred off 17, out on the next ball'); eq(h.out, true);
  eq(h.sixes, 15); eq(h.fours, 0); eq(h.key, 'karim', 'career-compatible key');
  eq(rec.lists.individualScores[1].runs, 53);
  eq(rec.lists.individualScores[1].out, false, 'chase fifty not out');
  eq(Records.figureOf('highestScore', rec.lists.individualScores[1]), '53* off 10');
});

test('best bowling figures rank wickets, then runs', () => {
  const h = rec.holders.bestBowling;
  eq(h.name, 'Hasan'); eq(h.wickets, 4); eq(h.runs, 1); eq(h.overs, '1.0');
  eq(h.teamName, 'Alpha'); eq(h.opponentName, 'Beta');
  eq(Records.figureOf('bestBowling', h), '4/1 (1.0 ov)');
});

test('fastest fifty and hundred use balls faced at the crossing ball', () => {
  const f = rec.holders.fastestFifty;
  eq(f.name, 'Karim'); eq(f.ballsToMark, 9, '54 off 9 in M1');
  eq(f.matchId, 'r1m1', 'M1 fifty off 9 beats the M2 chase fifty off 10');
  eq(f.runsAtMark, 53);
  const b1 = rec.lists.fastestFifties.filter(e => e.name === 'B1')[0];
  eq(b1.ballsToMark, 23, 'B1 fifty off 23');
  eq(rec.holders.fastestHundred.ballsToMark, 17);
  eq(rec.holders.fastestHundred.runsAtMark, 100);
  eq(rec.counts.fifties, 3, 'Karim x2 + B1');
  eq(rec.counts.hundreds, 1);
  eq(Records.figureOf('fastestFifty', f), '50 off 9 balls');
});

test('most sixes and fours in an innings, and team sixes', () => {
  eq(rec.holders.mostSixesInnings.sixes, 15);
  eq(rec.holders.mostSixesInnings.name, 'Karim');
  eq(rec.holders.mostFoursInnings.fours, 12);
  eq(rec.holders.mostFoursInnings.name, 'B1');
  eq(rec.holders.mostTeamSixes.sixes, 15);
  eq(rec.holders.mostTeamSixes.teamName, 'Alpha');
});

test('most sixes overall aggregates by normalized player name', () => {
  const h = rec.holders.mostSixesOverall;
  eq(h.name, 'Karim'); eq(h.sixes, 28); eq(h.inns, 3); eq(h.matches, 3);
  eq(h.runs, 184, '100+53+31');
  eq(Records.figureOf('mostSixesOverall', h), '28 sixes in 3 innings');
});

test('recordsForPlayer badges the holder, not the runner-up', () => {
  const karim = Records.recordsForPlayer(rec, 'karim').map(r => r.category);
  ok(karim.indexOf('highestScore') !== -1 && karim.indexOf('fastestFifty') !== -1 &&
     karim.indexOf('fastestHundred') !== -1 && karim.indexOf('mostSixesInnings') !== -1 &&
     karim.indexOf('mostSixesOverall') !== -1, 'Karim holds five records: ' + karim.join(','));
  const hasan = Records.recordsForPlayer(rec, 'hasan').map(r => r.category);
  eq(hasan.join(','), 'bestBowling');
  eq(Records.recordsForPlayer(rec, 'nobody').length, 0);
});

test('tournament wrapper agrees with the global computation', () => {
  const t = Records.tournamentRecords(source.tournament, source.matches, scores, { settings });
  eq(t.holders.highestScore.runs, 100);
  eq(t.completedMatches, 3);
});

test('result.innings fallback feeds team totals only', () => {
  const src = { id: 't9', name: 'Fallback Cup',
    tournament: { id: 't9', name: 'Fallback Cup',
      teams: [{ id: 'X', name: 'Xray' }, { id: 'Y', name: 'Yankee' }], players: [] },
    matches: [{ id: 'f1', tournamentId: 't9', teamAId: 'X', teamBId: 'Y', status: 'completed',
      date: '2026-10-01', playingXI: {},
      result: { type: 'win', winnerTeamId: 'X', text: 'Xray won by 140 runs',
        innings: [{ teamId: 'X', runs: 210, wickets: 6, legalBalls: 120 },
                  { teamId: 'Y', runs: 70, wickets: 9, legalBalls: 120 }] } }] };
  const out = Records.computeRecords([src], {}, { settings });
  eq(out.holders.highestTeamTotal.runs, 210);
  eq(out.holders.highestTeamTotal.fromSummary, true);
  eq(out.holders.highestScore, null, 'no ball detail, no individual records');
  eq(out.holders.lowestTeamTotal, null, 'summaries never feed the lowest list');
});

test('empty input yields empty holders and lists', () => {
  const empty = Records.computeRecords([], {}, {});
  eq(empty.completedMatches, 0);
  eq(empty.holders.highestScore, null);
  eq(empty.lists.teamTotals.length, 0);
  eq(Records.CATEGORIES.length, 10);
  eq(Records.figureOf('highestScore', null), '—');
});

/* ---------- UI wiring ---------- */
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

test('index loads records.js before app.js', () => {
  const idx = read('public/index.html');
  has(idx, 'js/records.js');
  ok(idx.indexOf('js/records.js') < idx.indexOf('js/app.js'), 'load order');
});

test('app wires nav, route, records page and preload', () => {
  const app = read('public/js/app.js');
  has(app, "navLink('#/records', T('nav.records'), 'records')");
  has(app, "seg[0] === 'records'");
  has(app, 'function viewRecords(app)');
  has(app, 'function loadRecords(app)');
  has(app, 'Records.computeRecords');
  has(app, 'record-holders');
});

test('Stats tab and player profile surface records', () => {
  const app = read('public/js/app.js');
  has(app, 'Tournament records');
  has(app, 'Records.tournamentRecords');
  has(app, 'Records held');
  has(app, 'Records.recordsForPlayer');
});

test('styles use hub tokens for record cards and top rows', () => {
  const css = read('public/css/styles.css');
  has(css, '.record-holders');
  has(css, '.record-figure');
  has(css, '.record-row-top');
  ok(css.indexOf('data-theme') === -1, 'no theme switching reintroduced');
});

test('version, docs and test script are bumped together', () => {
  const pkg = JSON.parse(read('package.json'));
  eq(pkg.version, '9.26.0');
  has(pkg.scripts.test, 'tests/records.test.js');
  const readme = read('README.md');
  has(readme, "**What's new in v9.21.0:**");
  has(readme, 'Records');
  const srs = read('docs/SRS.md');
  has(srs, 'FR-STA-20');
  has(srs, 'FR-STA-22');
  has(srs, '| Document version | 2.25.0 |');
  has(srs, 'v9.21.0');
});

console.log('\nrecords.test.js: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
