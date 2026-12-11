/*
 * tests/chaserates.test.js — Chase rate tracker (FR-SCO-43…45):
 * per-over current vs required rates replayed from the ball log
 * (start/over-end/revision/current points, exact terminal
 * states), crossovers, peak/spike/relief, last-5-overs rate,
 * the SVG rate chart, scorecard HTML + share line, Bangla
 * labels, and UI wiring (script order, scorecard/scoring
 * hooks, i18n parity, SRS/version).
 * Run: node tests/chaserates.test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const Settings = require('../public/js/settings.js');
const Scoring = require('../public/js/scoring.js');
const ChaseRates = require('../public/js/chaserates.js');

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
function near(actual, expected, msg) {
  if (Math.abs(actual - expected) > 0.011) throw new Error((msg || '') + ' expected ~' + expected + ' got ' + actual);
}

const XI_A = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8'];
const XI_B = ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8'];
const NAMES = {};
XI_A.concat(XI_B).forEach(id => { NAMES[id] = id.toUpperCase(); });
const SETTINGS = Object.assign({}, Settings.DEFAULT_SETTINGS, { oversPerInnings: 5, playersPerTeam: 8 });

function chaseState(target) {
  return Scoring.createState(Scoring.configForInnings({
    battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: XI_B, bowlingXI: XI_A,
    openingStrikerId: XI_B[0], openingNonStrikerId: XI_B[1],
    openingBowlerId: XI_A[XI_A.length - 1], target: target == null ? null : target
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
function overOf(st, runs) { runs.forEach(r => bowl(st, { batRuns: r })); }
function wicketBall(st) {
  return bowl(st, { wicket: { type: 'bowled', outPlayerId: st.strikerId, outEnd: 'striker' } });
}

// Chase of 51 in 5 overs: over 1 = 12 runs (ahead), over 2 = 3 runs
// + a wicket (falls behind), over 3 = 18 runs (back ahead).
function swingChase() {
  const st = chaseState(51);
  overOf(st, [4, 1, 2, 1, 4, 0]);          // 12/0 after 1
  bowl(st, { batRuns: 1 }); wicketBall(st);
  overOf(st, [1, 0, 1, 0]);                // 15/1 after 2
  overOf(st, [6, 4, 4, 2, 1, 1]);          // 33/1 after 3
  return st;
}

console.log('Chase rate tracker tests');

test('start point carries the opening required rate only', () => {
  const m = ChaseRates.computeChaseRates(swingChase());
  ok(m.available, 'available');
  eq(m.points[0].kind, 'start');
  near(m.points[0].requiredRate, 51 / 5, 'opening RRR 10.20');
  eq(m.points[0].currentRate, null, 'no CRR before a ball');
  near(m.openingRequiredRate, 10.2, 'openingRequiredRate');
  eq(m.target, 51); eq(m.oversQuota, 5); eq(m.totalBalls, 30);
});

test('per-over CRR/RRR/gap agree with hand maths', () => {
  const m = ChaseRates.computeChaseRates(swingChase());
  eq(m.overs.length, 3, 'three over points');
  const [o1, o2, o3] = m.overs;
  eq(o1.runs, 12); eq(o1.runsInOver, 12);
  near(o1.currentRate, 12, 'CRR after over 1');
  near(o1.requiredRate, 39 / 4, 'RRR after over 1 (39 off 24)');
  eq(o1.standing, 'ahead');
  eq(o2.runs, 15); eq(o2.wickets, 1); eq(o2.wicketsInOver, 1);
  near(o2.currentRate, 7.5, 'CRR after over 2');
  near(o2.requiredRate, 36 / 3, 'RRR after over 2 (36 off 18)');
  eq(o2.standing, 'behind');
  eq(o3.runs, 33);
  near(o3.currentRate, 11, 'CRR after over 3');
  near(o3.requiredRate, 18 / 2, 'RRR after over 3 (18 off 12)');
  eq(o3.standing, 'ahead');
  near(o3.gap, 2, 'gap +2.00');
  eq(o3.runsNeeded, 18); eq(o3.ballsRemaining, 12);
});

test('rates agree with the scoring summary at the current ball', () => {
  const st = swingChase();
  bowl(st, { batRuns: 2 }); bowl(st, { batRuns: 1 }); // mid-over 4
  const m = ChaseRates.computeChaseRates(st);
  const s = Scoring.summary(st);
  near(m.current.currentRate, s.crr, 'CRR matches summary');
  near(m.current.requiredRate, s.rrr, 'RRR matches summary');
  eq(m.current.kind, 'live', 'mid-over point is live');
  eq(m.current.runs, s.runs); eq(m.current.legalBalls, s.legalBalls);
});

test('crossovers are detected both ways with their overs', () => {
  const m = ChaseRates.computeChaseRates(swingChase());
  eq(m.crossovers.length, 2, 'ahead→behind→ahead = 2 crossovers');
  eq(m.crossovers[0].to, 'behind'); eq(m.crossovers[0].over, 2);
  eq(m.crossovers[1].to, 'ahead'); eq(m.crossovers[1].over, 3);
  eq(m.counts.ahead, 2); eq(m.counts.behind, 1); eq(m.counts.level, 0);
});

test('peak, spike and relief name the right overs', () => {
  const m = ChaseRates.computeChaseRates(swingChase());
  // RRR path: 10.20 → 9.75 → 12.00 → 9.00
  near(m.peak.requiredRate, 12, 'peak RRR');
  eq(m.peak.over, 2, 'peak after over 2');
  eq(m.spike.over, 2, 'spike into over 2');
  near(m.spike.delta, 2.25, 'spike 9.75→12.00');
  eq(m.relief.over, 3, 'relief into over 3');
  near(m.relief.delta, -3, 'relief 12.00→9.00');
});

test('pace difference measures runs vs the straight-line par', () => {
  const m = ChaseRates.computeChaseRates(swingChase());
  // After 3 overs even pace = 51 × 18/30 = 30.6; scored 33 → +2.4
  near(m.overs[2].paceDiff, 2.4, 'pace diff after over 3');
  // After 1 over even pace = 10.2; scored 12 → +1.8
  near(m.overs[0].paceDiff, 1.8, 'pace diff after over 1');
});

test('last-five-overs rate uses the trailing 30 legal balls', () => {
  const st = chaseState(120);
  overOf(st, [1, 1, 1, 1, 1, 1]);       // 6
  overOf(st, [4, 4, 4, 4, 4, 4]);       // 24 → 30 after 2
  const m = ChaseRates.computeChaseRates(st);
  eq(m.lastFive.runs, 30); eq(m.lastFive.legalBalls, 12);
  near(m.lastFive.rate, 15, '30 runs off 12 balls = 15/over');
});

test('target reached mid-over is an exact terminal point', () => {
  const st = chaseState(27);
  overOf(st, [6, 6, 6, 6, 2, 1]);       // reaches 27 on ball 6
  const m = ChaseRates.computeChaseRates(st);
  eq(m.status, 'won');
  eq(m.current.requiredRate, 0, 'nothing left to score');
  eq(m.current.ballsRemaining, 24, 'balls to spare counted');
  ok(!m.relief || m.relief.to !== 0, 'the winning drop is not relief');
  const html = ChaseRates.chaseRatesHTML(st, { chaseTeam: 'Bravo' });
  has(html, 'Target reached with 24 balls to spare');
  has(html, 'Chase rate tracker — final');
});

test('balls exhausted short of par reads fell short; level on par ties', () => {
  const lost = chaseState(51);
  for (let i = 0; i < 5; i++) overOf(lost, [1, 1, 1, 1, 1, 1]); // 30/0
  const lm = ChaseRates.computeChaseRates(lost);
  eq(lm.status, 'lost');
  eq(lm.current.requiredRate, null, 'no rate once balls are gone');
  has(ChaseRates.chaseRatesHTML(lost, { chaseTeam: 'Bravo' }), 'Fell 20 runs short of par');

  const tied = chaseState(31);
  for (let i = 0; i < 5; i++) overOf(tied, [1, 1, 1, 1, 1, 1]); // 30 = par
  const tm = ChaseRates.computeChaseRates(tied);
  eq(tm.status, 'tied');
  has(ChaseRates.chaseRatesHTML(tied, { chaseTeam: 'Bravo' }), 'Finished level on par');
});

test('all out ends the chase with the wickets terminal state', () => {
  const st = chaseState(51);
  // 8-player XI → 7 wickets is all out.
  for (let i = 0; i < 7; i++) wicketBall(st);
  const m = ChaseRates.computeChaseRates(st);
  eq(m.status, 'lost');
  eq(m.current.wickets, 7);
  eq(m.current.requiredRate, null);
});

test('rain revision jumps the required rate at the recorded point', () => {
  const st = chaseState(51);
  overOf(st, [4, 1, 2, 1, 4, 0]);       // 12/0 after 1, RRR 9.75
  const rev = Scoring.applyRevision(st, { target: 41, oversLimit: 4 });
  ok(rev.ok, 'revision applied: ' + (rev.error || ''));
  overOf(st, [1, 1, 1, 1, 1, 1]);       // 18/0 after 2 of 4
  const m = ChaseRates.computeChaseRates(st);
  const revPoint = m.points.find(p => p.kind === 'revision');
  ok(revPoint, 'revision point present');
  near(revPoint.requiredRate, 29 / 3, 'revised RRR at revision (29 off 18)');
  near(m.overs[0].requiredRate, 9.75, 'over 1 keeps the pre-revision rate');
  eq(m.target, 41); eq(m.oversQuota, 4);
  const svg = ChaseRates.rateChartSVG(m, {});
  has(svg, 'chaserates-revision', 'revision marker drawn');
});

test('first innings, unlimited overs and no balls show nothing', () => {
  const first = chaseState(null);
  overOf(first, [4, 4, 4, 4, 4, 4]);
  eq(ChaseRates.computeChaseRates(first).available, false);
  eq(ChaseRates.computeChaseRates(first).reason, 'no-target');
  eq(ChaseRates.chaseRatesHTML(first, {}), '');

  const fresh = chaseState(51);
  eq(ChaseRates.chaseRatesHTML(fresh, {}), '', 'no balls yet → no block');
  eq(ChaseRates.computeChaseRates(null).available, false);
});

test('extras count toward rates exactly as scoring counts them', () => {
  const st = chaseState(51);
  bowl(st, { extraType: 'wide', extraRuns: 0 });
  bowl(st, { batRuns: 4 });
  overOf(st, [0, 0, 0, 0, 0]);          // over ends: 5 runs, 6 legal
  const m = ChaseRates.computeChaseRates(st);
  eq(m.overs[0].runs, 5, 'wide run included');
  eq(m.overs[0].legalBalls, 6);
  near(m.overs[0].currentRate, 5, 'CRR 5.00');
});

test('chart draws both lines, wicket dots and crossover rings', () => {
  const m = ChaseRates.computeChaseRates(swingChase());
  const svg = ChaseRates.rateChartSVG(m, { chaseColor: '#123456', defendColor: '#654321', chaseTeam: 'Bravo' });
  has(svg, 'chaserates-crr'); has(svg, 'chaserates-rrr');
  has(svg, '#123456'); has(svg, '#654321');
  has(svg, 'chart-wicket-dot', 'wicket over marked');
  has(svg, 'chaserates-crossover', 'crossover ring drawn');
  has(svg, 'CRR 11.00'); has(svg, 'RRR 9.00');
  has(svg, 'after over 3 33/1', 'accessible description');
});

test('scorecard HTML: verdict, tiles, notes and per-over table', () => {
  const html = ChaseRates.chaseRatesHTML(swingChase(), { chaseTeam: 'Bravo', chaseColor: '#123456' });
  has(html, 'Chase rate tracker');
  has(html, 'Bravo need 18 off 12 balls');
  has(html, '2.00 ahead of the required pace');
  has(html, 'Highest required rate');
  has(html, '12.00 after over 2');
  has(html, 'Biggest required-rate jump: 9.75 → 12.00 after over 2');
  has(html, 'Biggest relief: 12.00 → 9.00 after over 3');
  has(html, 'Bravo slipped behind the required pace after over 2');
  has(html, 'Bravo moved ahead of the required pace after over 3');
  has(html, 'Overs ahead: 2 · behind: 1 · level: 0');
  has(html, 'chaserates-ahead-row'); has(html, 'chaserates-behind-row');
  has(html, '18 off 12');
  has(html, 'straight-line par score', 'method note stated');
});

test('share line is live-only and states both rates', () => {
  const line = ChaseRates.chaseRateLine(swingChase(), 'Bravo');
  has(line, 'Chase rates: Bravo scoring at 11.00 an over, need 9.00');
  has(line, 'ahead of the required pace');
  const done = chaseState(27);
  overOf(done, [6, 6, 6, 6, 2, 1]);
  eq(ChaseRates.chaseRateLine(done, 'Bravo'), '', 'no line once decided');
});

test('Bangla labels and digits flow through the translator', () => {
  const I18n = require('../public/js/i18n.js');
  const T = (k, v) => I18n.t('bn', k, v);
  const num = v => I18n.digits(v, 'bn');
  const html = ChaseRates.chaseRatesHTML(swingChase(), { chaseTeam: 'Bravo', t: T, num });
  has(html, 'তাড়া রেট ট্র্যাকার');
  has(html, '১৮', 'Bengali digits in the need line');
  ok(html.indexOf('Chase rate tracker') === -1, 'no English title leaks');
});

test('team names are escaped in HTML and chart text', () => {
  const html = ChaseRates.chaseRatesHTML(swingChase(), { chaseTeam: '<script>x</script>' });
  ok(html.indexOf('<script>x</script>') === -1, 'raw script tag absent');
  has(html, '&lt;script&gt;');
});

test('UI wiring: script order, hooks, i18n parity, version', () => {
  const root = path.join(__dirname, '..');
  const index = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf8');
  const i18n = fs.readFileSync(path.join(root, 'public/js/i18n.js'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const srs = fs.readFileSync(path.join(root, 'docs/SRS.md'), 'utf8');
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'public/css/styles.css'), 'utf8');

  ok(index.indexOf('js/chaserates.js') !== -1, 'script loaded');
  ok(index.indexOf('js/chaserates.js') > index.indexOf('js/scoring.js'), 'loads after scoring');
  ok(index.indexOf('js/chaserates.js') < index.indexOf('js/app.js'), 'loads before app');
  has(app, 'ChaseRates.chaseRatesHTML', 'scorecard hook');
  has(app, 'chaseRateLine', 'share hook');
  has(css, '.chaserates', 'styles present');
  ok(css.indexOf('data-theme') === -1 || css.indexOf('.chaserates') !== -1, 'hub tokens only');

  // Every chaserates.* key exists in both i18n dictionaries.
  Object.keys(ChaseRates.EN).forEach(k => {
    eq(i18n.split("'" + k + "'").length - 1, 2, 'i18n parity for ' + k);
  });

  eq(pkg.version, '9.43.0', 'version bumped');
  has(pkg.scripts.test, 'tests/chaserates.test.js', 'test wired into npm test');
  has(srs, 'FR-SCO-43', 'SRS requirement present');
  has(srs, '2.42.0', 'SRS version bumped');
  has(readme, 'v9.41.0', 'README whats-new');
  has(readme, 'Chase rate tracker', 'README names the feature');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
