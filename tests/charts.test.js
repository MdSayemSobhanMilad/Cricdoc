/*
 * tests/charts.test.js — Match charts (Manhattan + worm):
 * over-by-over derivation from replayed states (extras, wickets,
 * partial overs, swaps, retired hurt), SVG builders (bars, wicket
 * markers, target line, escaping), the match-page HTML assembly
 * (incl. super-over exclusion via the app's regulation filter),
 * legacy saved-score compatibility, and theme-token wiring.
 * Run: node tests/charts.test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const Settings = require('../public/js/settings.js');
const Scoring = require('../public/js/scoring.js');
const Charts = require('../public/js/charts.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok - ' + name); }
  catch (e) { failed++; console.log('  FAIL - ' + name + '\n       ' + e.message); }
}
function eq(actual, expected, msg) {
  if (actual !== expected) throw new Error((msg || '') + ' expected ' + JSON.stringify(expected) + ' got ' + JSON.stringify(actual));
}
function ok(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function count(haystack, needle) { return haystack.split(needle).length - 1; }

const XI_A = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8'];
const XI_B = ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8'];
const NAMES = {};
XI_A.concat(XI_B).forEach(id => { NAMES[id] = id.toUpperCase(); });
const SETTINGS = Object.assign({}, Settings.DEFAULT_SETTINGS, { oversPerInnings: 5, playersPerTeam: 8 });

function regState(batTeam, bowlTeam, order, bowlXI, target) {
  return Scoring.createState(Scoring.configForInnings({
    battingTeamId: batTeam, bowlingTeamId: bowlTeam, battingOrder: order, bowlingXI: bowlXI,
    openingStrikerId: order[0], openingNonStrikerId: order[1],
    openingBowlerId: bowlXI[bowlXI.length - 1], target: target == null ? null : target
  }, SETTINGS, NAMES));
}
function bowl(st, partial) {
  if (st.pendingBowler) {
    const elig = Scoring.getEligibleBowlers(st).find(e => e.eligible);
    Scoring.setBowler(st, elig.playerId);
  }
  if (st.pendingBatterEnd) Scoring.setIncomingBatter(st, Scoring.getAvailableBatters(st)[0]);
  const b = Object.assign({ batRuns: 0, extraType: null, extraRuns: 0, wicket: null,
    bowlerId: st.bowlerId, strikerId: st.strikerId, nonStrikerId: st.nonStrikerId }, partial || {});
  const r = Scoring.applyBall(st, b);
  if (!r.ok) throw new Error(r.error);
  return r;
}
function wicketBall(st) {
  return bowl(st, { wicket: { type: 'bowled', outPlayerId: st.strikerId, outEnd: 'striker' } });
}

// Innings 1: over1 = 4,1,wide,6,W,2,0 (14 runs, 1 wkt); over2 = six singles (6);
// over3 partial = 4,2 (6 so far). Total 26/1 off 14 legal balls.
function innings1() {
  const st = regState('A', 'B', XI_A, XI_B, null);
  bowl(st, { batRuns: 4 }); bowl(st, { batRuns: 1 });
  bowl(st, { extraType: 'wide', extraRuns: 0 });
  bowl(st, { batRuns: 6 }); wicketBall(st);
  bowl(st, { batRuns: 2 }); bowl(st, { batRuns: 0 });
  for (let i = 0; i < 6; i++) bowl(st, { batRuns: 1 });
  bowl(st, { batRuns: 4 }); bowl(st, { batRuns: 2 });
  return st;
}
// Innings 2 chasing 27: 6,6,6,6,2,1 reaches the target on the last ball.
function innings2() {
  const st = regState('B', 'A', XI_B, XI_A, 27);
  [6, 6, 6, 6, 2, 1].forEach(r => bowl(st, { batRuns: r }));
  return st;
}

console.log('Charts tests');

test('overSeries groups runs, wickets and extras by over', () => {
  const d = Charts.overSeries(innings1());
  eq(d.overs.length, 3, 'three overs incl. partial');
  eq(d.overs[0].runs, 14, 'over 1 runs include the wide');
  eq(d.overs[0].wickets, 1, 'over 1 wicket');
  eq(d.overs[0].complete, true, 'over 1 complete');
  eq(d.overs[1].runs, 6, 'over 2 runs');
  eq(d.overs[1].cumulativeRuns, 20, 'cumulative after over 2');
  eq(d.overs[2].runs, 6, 'partial over runs');
  eq(d.overs[2].complete, false, 'over 3 in progress');
  eq(d.overs[2].legalBalls, 2, 'partial over legal balls');
  eq(d.totalRuns, 26, 'total runs');
  eq(d.totalWickets, 1, 'total wickets');
  eq(d.legalBalls, 14, 'legal balls');
  eq(d.maxOverRuns, 14, 'max over runs');
  eq(d.wicketFalls.length, 1, 'one wicket fall');
  eq(d.wicketFalls[0].cumulativeRuns, 12, 'wicket fell at 12');
  eq(d.wicketFalls[0].oversFloat, 4 / 6, 'wicket fell after 4 legal balls');
});

test('overSeries totals match the scoring summary', () => {
  const st = innings1();
  const d = Charts.overSeries(st);
  const s = Scoring.summary(st);
  eq(d.totalRuns, s.runs, 'runs agree');
  eq(d.totalWickets, s.wickets, 'wickets agree');
  eq(d.legalBalls, s.legalBalls, 'legal balls agree');
  eq(d.overs.reduce((a, o) => a + o.runs, 0), s.runs, 'per-over runs sum to total');
});

test('swap events and retired hurt do not distort the series', () => {
  const st = regState('A', 'B', XI_A, XI_B, null);
  bowl(st, { batRuns: 1 });
  const sw = Scoring.applySwap(st, {});
  ok(sw.ok, 'swap applied');
  bowl(st, { wicket: { type: 'retiredhurt', outPlayerId: st.strikerId, outEnd: 'striker' } });
  bowl(st, { batRuns: 3 });
  const d = Charts.overSeries(st);
  eq(d.ballsBowled, 3, 'swap is not a ball bowled');
  eq(d.totalRuns, 4, 'runs unaffected by swap/retirement');
  eq(d.totalWickets, 0, 'retired hurt is not a wicket');
  eq(d.wicketFalls.length, 0, 'no wicket markers for retired hurt');
  eq(d.overs.length, 1, 'one partial over');
  eq(d.overs[0].legalBalls, 3, 'three legal balls');
});

test('empty innings produce no chart', () => {
  const st = regState('A', 'B', XI_A, XI_B, null);
  const d = Charts.overSeries(st);
  eq(d.overs.length, 0, 'no overs');
  eq(d.ballsBowled, 0, 'no balls');
  eq(Charts.matchChartsHTML([{ label: 'Alpha', state: st }]), '', 'no HTML before a ball is bowled');
  eq(Charts.matchChartsHTML([]), '', 'no innings, no HTML');
  eq(Charts.matchChartsHTML([{ label: 'Alpha', state: null }]), '', 'null state tolerated');
});

test('niceTicks picks 1/2/5 steps with headroom', () => {
  eq(JSON.stringify(Charts.niceTicks(14, 5).ticks), JSON.stringify([0, 5, 10, 15]), 'ticks for 14');
  eq(JSON.stringify(Charts.niceTicks(27, 5).ticks), JSON.stringify([0, 10, 20, 30]), 'ticks for 27');
  eq(JSON.stringify(Charts.niceTicks(20, 5).ticks), JSON.stringify([0, 5, 10, 15, 20, 25]), 'exact max gets headroom');
  eq(Charts.niceTicks(0).max, 1, 'zero max is safe');
});

test('manhattanSVG draws grouped bars, wicket marker and partial styling', () => {
  const series = [
    { label: 'Alpha', data: Charts.overSeries(innings1()) },
    { label: 'Beta', data: Charts.overSeries(innings2()) }
  ];
  const svg = Charts.manhattanSVG(series);
  eq(count(svg, '<rect class="chart-bar'), 4, 'Alpha 3 bars + Beta 1 bar');
  eq(count(svg, 'chart-bar-partial'), 1, 'one in-progress bar');
  eq(count(svg, 'chart-wicket-dot'), 1, 'one wicket marker');
  ok(svg.indexOf('>14<') !== -1, 'over-1 value label shown');
  ok(svg.indexOf('Over 1 · Alpha: 14 runs, 1 wicket') !== -1, 'bar tooltip describes the over');
  ok(svg.indexOf('(over in progress)') !== -1, 'partial over labelled');
  ok(svg.indexOf('role="img"') !== -1, 'accessible role');
  ok(svg.indexOf('chart-series-1') !== -1 && svg.indexOf('chart-series-2') !== -1, 'both series classes used');
});

test('wormSVG draws cumulative lines, wicket dots, end labels and target', () => {
  const series = [
    { label: 'Alpha', data: Charts.overSeries(innings1()) },
    { label: 'Beta', data: Charts.overSeries(innings2()) }
  ];
  const svg = Charts.wormSVG(series, { target: 27 });
  eq(count(svg, '<polyline'), 2, 'one line per innings');
  eq(count(svg, 'chart-wicket-dot'), 1, 'wicket dot on the worm');
  ok(svg.indexOf('Alpha 26/1') !== -1, 'Alpha end label');
  ok(svg.indexOf('Beta 27/0') !== -1, 'Beta end label');
  ok(svg.indexOf('chart-target-line') !== -1 && svg.indexOf('Target 27') !== -1, 'target line drawn');
  const noTarget = Charts.wormSVG(series);
  eq(count(noTarget, 'chart-target-line'), 0, 'no target line without a target');
  // Alpha polyline: origin + 3 over points (partial over at 14/6 overs).
  const m = svg.match(/<polyline class="chart-worm-line chart-series-1" points="([^"]+)"/);
  ok(m, 'Alpha polyline found');
  eq(m[1].trim().split(/\s+/).length, 4, 'origin + 3 over points');
});

test('chart labels are HTML-escaped', () => {
  const series = [{ label: '<b>X</b>', data: Charts.overSeries(innings1()) }];
  const svg = Charts.manhattanSVG(series) + Charts.wormSVG(series);
  eq(svg.indexOf('<b>X'), -1, 'raw markup never reaches the SVG');
  ok(svg.indexOf('&lt;b&gt;X&lt;/b&gt;') !== -1, 'label escaped');
});

test('matchChartsHTML assembles both charts, legend and data table', () => {
  const html = Charts.matchChartsHTML([
    { label: 'Alpha', state: innings1() },
    { label: 'Beta', state: innings2() }
  ], { target: 27 });
  ok(html.indexOf('Match charts') !== -1, 'card heading');
  ok(html.indexOf('Manhattan — runs per over') !== -1, 'manhattan heading');
  ok(html.indexOf('Worm — cumulative runs') !== -1, 'worm heading');
  ok(html.indexOf('chart-legend') !== -1, 'legend for two innings');
  eq(count(html, '<svg'), 2, 'two SVGs');
  ok(html.indexOf('<td class="num">14 (1W)</td>') !== -1, 'table: over 1 with wicket');
  ok(html.indexOf('<td class="num">6*</td>') !== -1, 'table: partial over starred');
  ok(html.indexOf('Target 27') !== -1, 'target passed through to the worm');
  const single = Charts.matchChartsHTML([{ label: 'Alpha', state: innings1() }]);
  eq(count(single, 'chart-legend'), 0, 'no legend needed for one innings');
  ok(single.indexOf('Alpha 26/1') !== -1, 'single-innings worm still labelled');
});

test('super-over innings stay out of the charts (app regulation filter)', () => {
  const inn1 = { battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: XI_A, bowlingXI: XI_B,
    openingStrikerId: 'a1', openingNonStrikerId: 'a2', openingBowlerId: 'b8', target: null,
    balls: innings1().balls };
  const inn2 = { battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: XI_B, bowlingXI: XI_A,
    openingStrikerId: 'b1', openingNonStrikerId: 'b2', openingBowlerId: 'a8', target: 27,
    balls: innings2().balls };
  const soMeta = Scoring.buildSuperOverMeta({ round: 1, part: 1, battingTeamId: 'B', bowlingTeamId: 'A',
    batters: ['b1', 'b2', 'b3'], bowlingXI: XI_A, bowlerId: 'a8', target: null });
  const soState = Scoring.createState(Scoring.configForInnings(soMeta, SETTINGS, NAMES));
  [6, 6, 6, 6, 6, 6].forEach(r => bowl(soState, { batRuns: r })); // 36 super-over runs
  soMeta.balls = soState.balls;
  const score = { innings: [inn1, inn2, soMeta] };
  // Mirror app.js matchChartsSectionHTML: regulation innings only.
  const reg = score.innings.filter(inn => !Scoring.isSuperOverInnings(inn));
  eq(reg.length, 2, 'filter keeps the two regulation innings');
  const html = Charts.matchChartsHTML(reg.map(inn => ({
    label: inn.battingTeamId === 'A' ? 'Alpha' : 'Beta',
    state: Scoring.replay(Scoring.configForInnings(inn, SETTINGS, NAMES), inn.balls)
  })), { target: reg[1].target });
  ok(html.indexOf('Beta 27/0') !== -1, 'regulation chase charted');
  eq(html.indexOf('Beta 36'), -1, 'super-over 36 never charted');
  eq(count(html, '<rect class="chart-bar'), 4, 'bar count excludes the super over');
});

test('legacy saved scores (raw balls, no computed) chart correctly after replay', () => {
  const rawBalls = innings1().balls.map(b => { const c = Object.assign({}, b); delete c.computed; return c; });
  const st = Scoring.replay(Scoring.configForInnings({
    battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: XI_A, bowlingXI: XI_B,
    openingStrikerId: 'a1', openingNonStrikerId: 'a2', openingBowlerId: 'b8', target: null
  }, SETTINGS, NAMES), rawBalls);
  eq(st.replayErrors.length, 0, 'legacy replay clean');
  const d = Charts.overSeries(st);
  eq(d.totalRuns, 26, 'legacy total charted');
  eq(d.overs.length, 3, 'legacy overs charted');
  ok(Charts.matchChartsHTML([{ label: 'Alpha', state: st }]).indexOf('Alpha 26/1') !== -1, 'legacy match gets charts');
});

test('charts use theme tokens only (no hard-coded colours) and load before app.js', () => {
  const root = path.join(__dirname, '..');
  const chartsSrc = fs.readFileSync(path.join(root, 'public/js/charts.js'), 'utf8');
  ok(!/#[0-9a-fA-F]{3,8}\b/.test(chartsSrc), 'no hex colours in charts.js');
  ok(!/fill="#/.test(chartsSrc) && !/stroke="#/.test(chartsSrc), 'no hard-coded SVG fills/strokes');
  const css = fs.readFileSync(path.join(root, 'public/css/styles.css'), 'utf8');
  ok(css.indexOf('html[data-theme="navy"] { --chart-1:') !== -1, 'navy chart tokens');
  ok(css.indexOf('html[data-theme="dark"] { --chart-1:') !== -1, 'dark chart tokens');
  ok(css.indexOf('html[data-theme="green"] { --chart-1:') !== -1, 'green chart tokens');
  ok(count(css, '--chart-wicket:') >= 4, 'wicket token in all themes + print');
  ok(css.indexOf('.chart-bar.chart-series-1 { fill: var(--chart-1); }') !== -1, 'bars fill from tokens');
  ok(css.indexOf('.chart-worm-line.chart-series-2 { stroke: var(--chart-2); }') !== -1, 'worm strokes from tokens');
  const index = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  const chartsAt = index.indexOf('js/charts.js'), appAt = index.indexOf('js/app.js');
  ok(chartsAt !== -1 && appAt !== -1 && chartsAt < appAt, 'charts.js loads before app.js');
  const appSrc = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf8');
  ok(count(appSrc, 'matchChartsSectionHTML(t, m, score)') >= 3, 'charts wired into match + scoring pages');
});

console.log('\ncharts: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
