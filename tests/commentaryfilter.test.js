/*
 * tests/commentaryfilter.test.js — Commentary filter
 * (FR-SCO-46…48, v9.43.0): filterEntries over a replayed
 * two-over innings (boundaries, wickets incl. a non-striker
 * run-out, several batters/bowlers), flag-shape filters,
 * unknown-player empty results, bye/retired-hurt exclusions,
 * super-over filtering + options, filtered HTML (matching
 * lines only, empty over headers dropped, showing count,
 * explained empty state, unfiltered feed unchanged), the
 * filter bar markup, Bangla labels, and UI wiring.
 * Run: node tests/commentaryfilter.test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const Settings = require('../public/js/settings.js');
const Scoring = require('../public/js/scoring.js');
const Commentary = require('../public/js/commentary.js');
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
function has(hay, needle, msg) { ok(String(hay).indexOf(needle) !== -1, (msg || '') + ' missing ' + JSON.stringify(needle) + ' in ' + JSON.stringify(String(hay).slice(0, 260))); }
function hasNot(hay, needle, msg) { ok(String(hay).indexOf(needle) === -1, (msg || '') + ' should not contain ' + JSON.stringify(needle)); }

const XI_A = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8'];
const XI_B = ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8'];
const NAMES = { a1: 'Karim', a2: 'Rahim', a3: 'Sakib', a4: 'Tamim', b1: 'BowlerOne', b8: 'Hasan', b3: 'Fielder3' };
XI_A.concat(XI_B).forEach(id => { if (!NAMES[id]) NAMES[id] = id.toUpperCase(); });
const SETTINGS = Object.assign({}, Settings.DEFAULT_SETTINGS, { oversPerInnings: 5, playersPerTeam: 8 });
const OPTS = { teamName: 'Alpha' };

function regState(over, settings) {
  return Scoring.createState(Scoring.configForInnings(Object.assign({
    battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: XI_A, bowlingXI: XI_B,
    openingStrikerId: 'a1', openingNonStrikerId: 'a2', openingBowlerId: 'b8', target: null
  }, over || {}), settings || SETTINGS, NAMES));
}
function bowl(st, partial) {
  if (st.pendingBowler) Scoring.setBowler(st, Scoring.getEligibleBowlers(st).find(e => e.eligible).playerId);
  if (st.pendingBatterEnd) Scoring.setIncomingBatter(st, Scoring.getAvailableBatters(st)[0]);
  const b = Object.assign({ batRuns: 0, extraType: null, extraRuns: 0, wicket: null, shotDirection: null,
    bowlerId: st.bowlerId, strikerId: st.strikerId, nonStrikerId: st.nonStrikerId }, partial || {});
  const r = Scoring.applyBall(st, b);
  if (!r.ok) throw new Error(r.error);
  return r;
}
function entries(st) { return Commentary.commentaryEntries(st, NAMES, OPTS); }
function balls(st) { return Commentary.ballEntries(st, NAMES, OPTS); }
function filtered(st, filter) { return Commentary.filterEntries(entries(st), filter); }
function labels(list) { return list.map(e => e.ballLabel).join(','); }

// Two overs, two bowlers (b8 then b1), four batters.
// Over 1 (Hasan): Karim 4, Karim 1, Rahim 6, Rahim 0,
//   Rahim caught, Sakib 2.          -> 13/1
// Over 2 (BowlerOne): Karim 1, Sakib 4, Sakib 1 + Karim run
//   out (non-striker), Tamim 0, Tamim 6, Tamim 1.
function twoOverInnings() {
  const st = regState();
  bowl(st, { batRuns: 4 });
  bowl(st, { batRuns: 1 });
  bowl(st, { batRuns: 6 });
  bowl(st, { batRuns: 0 });
  bowl(st, { batRuns: 0, wicket: { type: 'caught', fielderId: 'b3' } });
  bowl(st, { batRuns: 2 });
  bowl(st, { batRuns: 1 });
  bowl(st, { batRuns: 4 });
  bowl(st, { batRuns: 1, wicket: { type: 'runout', outPlayerId: 'a1', outEnd: 'nonstriker' } });
  bowl(st, { batRuns: 0 });
  bowl(st, { batRuns: 6 });
  bowl(st, { batRuns: 1 });
  return st;
}

console.log('Commentary filter tests');

test('fixture sanity: 12 balls, 4 boundaries, 2 wickets, strikers as scored', () => {
  const bs = balls(twoOverInnings());
  eq(bs.length, 12, 'twelve balls');
  eq(bs.map(b => b.strikerId).join(','), 'a1,a1,a2,a2,a2,a3,a1,a3,a3,a4,a4,a4', 'striker sequence');
  eq(bs.map(b => b.bowlerId).join(','), 'b8,b8,b8,b8,b8,b8,b1,b1,b1,b1,b1,b1', 'bowler sequence');
  eq(bs.filter(b => b.isBoundary).length, 4, 'four boundaries');
  eq(bs.filter(b => b.isWicket).length, 2, 'two wickets');
});

test('all filter is the identity, non-ball entries included, input unmutated', () => {
  const all = entries(twoOverInnings());
  const out = Commentary.filterEntries(all, { mode: 'all' });
  eq(out.length, all.length, 'same length');
  eq(JSON.stringify(out), JSON.stringify(all), 'same entries in order');
  ok(out.some(e => e.type === 'overEnd'), 'over-end lines survive the all filter');
  eq(Commentary.filterEntries(all, null).length, all.length, 'no filter means all');
  eq(Commentary.filterEntries(all, { mode: 'bogus' }).length, all.length, 'unknown mode falls back to all');
  const before = JSON.stringify(all);
  Commentary.filterEntries(all, { mode: 'wickets' });
  eq(JSON.stringify(all), before, 'filtering does not mutate the entries');
  eq(Commentary.isFilterActive({ mode: 'all' }), false, 'all is inactive');
  eq(Commentary.isFilterActive({ mode: 'wickets' }), true, 'wickets is active');
});

test('boundaries only: fours and sixes, no-ball six counts, byes do not', () => {
  const out = filtered(twoOverInnings(), { mode: 'boundaries' });
  eq(labels(out), '0.1,0.3,1.2,1.5', 'boundary ball labels');
  ok(out.every(e => e.isBoundary && e.type === 'ball'), 'every result is a boundary ball');
  eq(filtered(twoOverInnings(), { boundariesOnly: true }).length, 4, 'flag shape works');
  const st = regState();
  bowl(st, { extraType: 'bye', extraRuns: 4 });
  bowl(st, { extraType: 'legbye', extraRuns: 4 });
  bowl(st, { extraType: 'noball', batRuns: 6 });
  bowl(st, { extraType: 'overthrow', batRuns: 1, extraRuns: 3 });
  const bs = balls(st);
  eq(bs[0].isBoundary, false, 'four byes are not a boundary');
  eq(bs[1].isBoundary, false, 'four leg-byes are not a boundary');
  eq(bs[2].isBoundary, true, 'no-ball six off the bat is a boundary');
  eq(bs[3].isBoundary, false, 'overthrow four is not a boundary');
  eq(Commentary.filterEntries(entries(st), { mode: 'boundaries' }).length, 1, 'only the no-ball six passes');
});

test('wickets only: caught and the non-striker run-out, retired hurt excluded', () => {
  const out = filtered(twoOverInnings(), { mode: 'wickets' });
  eq(labels(out), '0.5,1.3', 'wicket ball labels');
  has(out[0].text, 'OUT, caught by Fielder3', 'caught included');
  has(out[1].text, 'OUT, run out', 'run-out included');
  eq(filtered(twoOverInnings(), { wicketsOnly: true }).length, 2, 'flag shape works');
  const st = regState();
  bowl(st, { batRuns: 2 });
  bowl(st, { batRuns: 0, wicket: { type: 'retiredhurt' } });
  bowl(st, { batRuns: 0, wicket: { type: 'bowled' } });
  eq(Commentary.filterEntries(entries(st), { mode: 'wickets' }).length, 1, 'retired hurt is not a wicket result');
});

test('batter filter: only that striker\u2019s balls, flag shape, unknown player is empty', () => {
  eq(labels(filtered(twoOverInnings(), { mode: 'batter', playerId: 'a1' })), '0.1,0.2,1.1', 'Karim faced three balls');
  eq(labels(filtered(twoOverInnings(), { mode: 'batter', playerId: 'a3' })), '0.6,1.2,1.3', 'Sakib faced three balls');
  eq(labels(filtered(twoOverInnings(), { batterId: 'a4' })), '1.4,1.5,1.6', 'flag shape works for Tamim');
  const karim = filtered(twoOverInnings(), { mode: 'batter', playerId: 'a1' });
  ok(karim.every(e => e.strikerId === 'a1'), 'every result has the chosen striker');
  eq(filtered(twoOverInnings(), { mode: 'batter', playerId: 'zz9' }).length, 0, 'unknown batter matches nothing');
  eq(filtered(twoOverInnings(), { mode: 'batter' }).length, 0, 'batter mode without a player matches nothing');
});

test('bowler filter: only that bowler\u2019s balls, unknown bowler is empty', () => {
  eq(labels(filtered(twoOverInnings(), { mode: 'bowler', playerId: 'b8' })), '0.1,0.2,0.3,0.4,0.5,0.6', 'Hasan bowled over 1');
  eq(labels(filtered(twoOverInnings(), { bowlerId: 'b1' })), '1.1,1.2,1.3,1.4,1.5,1.6', 'BowlerOne bowled over 2');
  eq(filtered(twoOverInnings(), { mode: 'bowler', playerId: 'a1' }).length, 0, 'a batter id matches no bowler balls');
  eq(filtered(twoOverInnings(), { mode: 'bowler', playerId: 'zz9' }).length, 0, 'unknown bowler matches nothing');
});

test('filter options: appearance order with ball counts, empty innings is empty', () => {
  const opts = Commentary.commentaryFilterOptions(twoOverInnings(), NAMES, OPTS);
  eq(opts.batters.map(p => p.id).join(','), 'a1,a2,a3,a4', 'batters in appearance order');
  eq(opts.batters.map(p => p.balls).join(','), '3,3,3,3', 'batter ball counts');
  eq(opts.batters[0].name, 'Karim', 'batter names resolved');
  eq(opts.bowlers.map(p => p.id).join(','), 'b8,b1', 'bowlers in appearance order');
  eq(opts.bowlers.map(p => p.balls).join(','), '6,6', 'bowler ball counts');
  const empty = Commentary.commentaryFilterOptions(regState(), NAMES, OPTS);
  eq(empty.batters.length + empty.bowlers.length, 0, 'no balls, no options');
});

test('super-over innings filter like regulation innings, participants listed', () => {
  const meta = Scoring.buildSuperOverMeta({
    round: 1, part: 2, battingTeamId: 'B', bowlingTeamId: 'A',
    batters: ['b1', 'b2', 'b3'], bowlingXI: XI_A, bowlerId: 'a8', target: 20
  });
  const st = Scoring.createState(Scoring.configForInnings(meta, SETTINGS, NAMES));
  bowl(st, { batRuns: 6 });
  bowl(st, { batRuns: 0, wicket: { type: 'bowled' } });
  bowl(st, { batRuns: 4 });
  eq(labels(Commentary.filterEntries(entries(st), { mode: 'boundaries' })), '0.1,0.3', 'super-over boundaries');
  eq(Commentary.filterEntries(entries(st), { mode: 'wickets' }).length, 1, 'super-over wicket');
  const opts = Commentary.commentaryFilterOptions(st, NAMES, OPTS);
  eq(opts.batters.map(p => p.id).join(','), 'b1,b3', 'super-over batters listed (b2 never faced, b3 came in after the wicket)');
  eq(opts.bowlers.map(p => p.id).join(','), 'a8', 'super-over bowler listed');
  eq(labels(Commentary.filterEntries(entries(st), { mode: 'bowler', playerId: 'a8' })), '0.1,0.2,0.3', 'super-over bowler filter');
});

test('filtered HTML: matching lines only, empty over headers dropped, count shown', () => {
  const st = twoOverInnings();
  const html = Commentary.commentaryHTML(st, NAMES, Object.assign({}, OPTS, { filter: { mode: 'boundaries' } }));
  has(html, 'Showing 4 of 12 balls', 'showing count');
  has(html, 'FOUR, finds the boundary', 'boundary line present');
  hasNot(html, 'dot ball', 'dot balls filtered out');
  hasNot(html, 'commentary-over-end', 'over-end lines drop out of a filtered view');
  ok(html.indexOf('Over 2') < html.indexOf('Over 1'), 'latest over still first');
  const tamim = Commentary.commentaryHTML(st, NAMES, Object.assign({}, OPTS, { filter: { mode: 'batter', playerId: 'a4' } }));
  has(tamim, 'Showing 3 of 12 balls', 'batter count');
  has(tamim, 'Over 2', 'over with matches keeps its header');
  hasNot(tamim, 'Over 1', 'over without matches loses its header');
  has(tamim, 'Tamim', 'chosen batter lines present');
  hasNot(tamim, 'Hasan to Karim', 'other batters filtered out');
});

test('filtered HTML: zero matches render the explained empty state, labels localize', () => {
  const st = twoOverInnings();
  const html = Commentary.commentaryHTML(st, NAMES, Object.assign({}, OPTS, { filter: { mode: 'batter', playerId: 'zz9' } }));
  has(html, 'Showing 0 of 12 balls', 'zero count stated');
  has(html, 'No balls match this filter.', 'explained empty state');
  hasNot(html, 'commentary-list', 'no empty list rendered');
  const bn = Commentary.commentaryHTML(st, NAMES, Object.assign({}, OPTS, {
    filter: { mode: 'wickets' },
    labels: { showing: (s, t) => I18n.t('bn', 'match.commentaryShowing', { shown: I18n.digits(s, 'bn'), total: I18n.digits(t, 'bn') }), empty: I18n.t('bn', 'match.commentaryNoMatch') }
  }));
  has(bn, I18n.digits(2, 'bn'), 'Bangla showing count uses Bengali digits');
  has(bn, 'বলের মধ্যে', 'Bangla showing template');
  const emptyBn = Commentary.commentaryHTML(st, NAMES, Object.assign({}, OPTS, {
    filter: { mode: 'bowler', playerId: 'zz9' }, labels: { empty: I18n.t('bn', 'match.commentaryNoMatch') }
  }));
  has(emptyBn, 'এই ফিল্টারে কোনো বল মেলেনি।', 'Bangla empty state');
});

test('unfiltered HTML is unchanged: no count line, over-end lines kept', () => {
  const st = twoOverInnings();
  const plain = Commentary.commentaryHTML(st, NAMES, OPTS);
  const allMode = Commentary.commentaryHTML(st, NAMES, Object.assign({}, OPTS, { filter: { mode: 'all' } }));
  eq(allMode, plain, 'explicit all renders the original feed');
  hasNot(plain, 'Showing', 'no showing line when unfiltered');
  has(plain, 'commentary-over-end', 'over-end lines present when unfiltered');
  has(plain, 'Auto-generated from the ball-by-ball record', 'original feed note kept');
  eq(Commentary.commentaryHTML(regState(), NAMES, Object.assign({}, OPTS, { filter: { mode: 'wickets' } })), '', 'no balls still renders nothing');
});

test('filter bar: chips, selects, selection state, escaping', () => {
  const opts = Commentary.commentaryFilterOptions(twoOverInnings(), NAMES, OPTS);
  const bar = Commentary.commentaryFilterBarHTML(opts, { mode: 'batter', playerId: 'a3' }, null, 'm1|reg|A');
  has(bar, 'data-cf-mode="all"', 'all chip');
  has(bar, 'data-cf-mode="boundaries"', 'boundaries chip');
  has(bar, 'data-cf-mode="wickets"', 'wickets chip');
  has(bar, 'data-cf-select="batter"', 'batter select');
  has(bar, 'data-cf-select="bowler"', 'bowler select');
  has(bar, 'data-cf-key="m1|reg|A"', 'section key carried');
  has(bar, '<option value="a3" selected>Sakib (3)</option>', 'chosen batter selected with count');
  has(bar, 'Batter…', 'batter placeholder');
  has(bar, 'Bowler…', 'bowler placeholder');
  has(bar, 'aria-pressed="false"', 'inactive chips not pressed');
  const wickets = Commentary.commentaryFilterBarHTML(opts, { mode: 'wickets' }, null, 'k');
  has(wickets, 'commentary-chip-active', 'active chip marked');
  ok(wickets.indexOf('data-cf-mode="wickets"') !== -1 && /commentary-chip-active" data-cf-mode="wickets"/.test(wickets), 'wickets chip is the active one');
  const evil = Commentary.commentaryFilterBarHTML({ batters: [{ id: 'x', name: '<script>1</script>', balls: 1 }], bowlers: [] }, null, null, 'k');
  hasNot(evil, '<script>', 'player names escaped in the bar');
});

test('Bangla parity: every filter label exists in en and bn', () => {
  const keys = ['match.commentaryFilter', 'match.commentaryAllBalls', 'match.commentaryBoundaries',
    'match.commentaryWickets', 'match.commentaryBatter', 'match.commentaryBowler',
    'match.commentaryShowing', 'match.commentaryNoMatch'];
  keys.forEach(k => {
    ok(I18n.t('en', k) && I18n.t('en', k) !== k, 'en label for ' + k);
    ok(I18n.t('bn', k) && I18n.t('bn', k) !== k && I18n.t('bn', k) !== I18n.t('en', k), 'bn label for ' + k);
  });
  eq(I18n.t('en', 'match.commentaryShowing', { shown: 4, total: 12 }), 'Showing 4 of 12 balls', 'en showing template');
});

test('UI wiring: section state survives re-renders, latest line stays unfiltered', () => {
  const root = path.join(__dirname, '..');
  const app = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf8');
  has(app, 'commentarySectionHTML', 'scorecard renders the filterable section');
  has(app, 'commentaryFilters', 'filter state held outside the render');
  has(app, 'wireCommentaryFilters(app)', 'controls wired after render');
  has(app, 'data-cf-section', 'section re-rendered in place');
  has(app, "T('match.commentaryFilter')", 'localized filter label');
  has(app, "T('match.commentaryShowing'", 'localized showing count');
  ok(!/latestCommentaryHTML\([^)]*filter/.test(app), 'latest ticker never receives a filter');
  const css = fs.readFileSync(path.join(root, 'public/css/styles.css'), 'utf8');
  has(css, '.commentary-filter', 'filter bar styles');
  has(css, '.commentary-chip-active', 'active chip styles');
  has(css, '.commentary-empty', 'empty state styles');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  eq(pkg.version, '9.43.0', 'version bumped');
  has(pkg.scripts.test, 'tests/commentaryfilter.test.js', 'suite runs in npm test');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
