/*
 * tests/wagonwheel.test.js — Wagon wheels (FR-SCO-24…26): ground
 * geometry (zone angles → SVG points), shot-length scaling,
 * deterministic fan-out, per-batter/team aggregation, boundary
 * styling, empty states (no balls / no directions / legacy
 * matches), HTML escaping, and UI wiring (load order, scorecard
 * hook, token-only styling).
 * Run: node tests/wagonwheel.test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const Settings = require('../public/js/settings.js');
const Scoring = require('../public/js/scoring.js');
const ShotDirection = require('../public/js/shotdirection.js');
const WagonWheel = require('../public/js/wagonwheel.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok - ' + name); }
  catch (e) { failed++; console.log('  FAIL - ' + name + '\n       ' + e.message); }
}
function eq(actual, expected, msg) {
  if (actual !== expected) throw new Error((msg || '') + ' expected ' + JSON.stringify(expected) + ' got ' + JSON.stringify(actual));
}
function ok(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function near(actual, expected, msg) {
  if (Math.abs(actual - expected) > 0.51) throw new Error((msg || '') + ' expected ~' + expected + ' got ' + actual);
}

const XI_A = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8'];
const XI_B = ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8'];
const NAMES = {};
XI_A.concat(XI_B).forEach(id => { NAMES[id] = id.toUpperCase(); });
const SETTINGS = Object.assign({}, Settings.DEFAULT_SETTINGS, { oversPerInnings: 5, playersPerTeam: 8 });

function regState() {
  return Scoring.createState(Scoring.configForInnings({
    battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: XI_A, bowlingXI: XI_B,
    openingStrikerId: 'a1', openingNonStrikerId: 'a2', openingBowlerId: 'b8', target: null
  }, SETTINGS, NAMES));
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
// a1: 4 cover, 4 cover (fan pair), 1 point (swap). a2: 6 straight,
// 2 mid-wicket, dot (over ends, ends swap). a1: 1 square-leg
// (swap). a2: bowled — a3 faces one dot with no direction.
function directedInnings() {
  const st = regState();
  bowl(st, { batRuns: 4, shotDirection: 'cover' });
  bowl(st, { batRuns: 4, shotDirection: 'cover' });
  bowl(st, { batRuns: 1, shotDirection: 'point' });
  bowl(st, { batRuns: 6, shotDirection: 'straight' });
  bowl(st, { batRuns: 2, shotDirection: 'mid-wicket' });
  bowl(st, { batRuns: 0 });
  bowl(st, { batRuns: 1, shotDirection: 'square-leg' });
  bowl(st, { batRuns: 0, wicket: { type: 'bowled' } });
  bowl(st, { batRuns: 0 });
  return st;
}

console.log('Wagon wheel tests');

test('pointFor maps zone angles clockwise from straight (top)', () => {
  const C = WagonWheel.C, R = WagonWheel.R;
  const straight = WagonWheel.pointFor(0, 1);
  near(straight.x, C, 'straight x centred'); near(straight.y, C - R, 'straight reaches top of rope');
  const point = WagonWheel.pointFor(90, 1);
  near(point.x, C + R, 'point is to the right'); near(point.y, C, 'point y centred');
  const sq = WagonWheel.pointFor(270, 1);
  near(sq.x, C - R, 'square leg is to the left'); near(sq.y, C, 'square leg y centred');
  const cover = WagonWheel.pointFor(45, 1);
  ok(cover.x > C && cover.y < C, 'cover is upper right');
  const fine = WagonWheel.pointFor(225, 1);
  ok(fine.x < C && fine.y > C, 'fine leg is lower left (behind)');
  const half = WagonWheel.pointFor(0, 0.5);
  near(half.y, C - R / 2, 'half length stops halfway');
  eq(WagonWheel.pointFor(0, 0).x, C, 'zero length is the centre');
});

test('shot lengths: boundaries reach the rope, shorter shots stop inside', () => {
  eq(WagonWheel.shotLengthFrac(6), 1, 'six to the rope');
  eq(WagonWheel.shotLengthFrac(4), 1, 'four to the rope');
  eq(WagonWheel.shotLengthFrac(5), 1, 'five (overthrow boundary) to the rope');
  ok(WagonWheel.shotLengthFrac(3) < 1 && WagonWheel.shotLengthFrac(3) > WagonWheel.shotLengthFrac(2), 'three inside, beyond two');
  ok(WagonWheel.shotLengthFrac(2) > WagonWheel.shotLengthFrac(1), 'two beyond one');
  ok(WagonWheel.shotLengthFrac(1) > 0, 'single still drawn');
  eq(WagonWheel.shotClass(6), 'wagon-shot-six', 'six class');
  eq(WagonWheel.shotClass(4), 'wagon-shot-four', 'four class');
  eq(WagonWheel.shotClass(2), 'wagon-shot-run', 'run class');
  ok(WagonWheel.isBoundary(4) && WagonWheel.isBoundary(6) && !WagonWheel.isBoundary(3), 'boundary test');
});

test('directedShots feeds the wheel in ball order with zone angles', () => {
  const shots = ShotDirection.directedShots(directedInnings());
  eq(shots.length, 6, 'six directed shots');
  eq(shots[0].zoneId, 'cover', 'first shot zone');
  eq(shots[0].angle, 45, 'cover angle carried');
  eq(shots[3].playerId, 'a2', 'six credited to a2');
  eq(shots[3].runs, 6, 'six runs carried');
  eq(ShotDirection.directedShots(regState()).length, 0, 'no balls, no shots');
});

test('fanAngles spreads repeated zone shots deterministically', () => {
  const raw = [
    { playerId: 'a1', zoneId: 'cover', label: 'Cover', angle: 45, runs: 4 },
    { playerId: 'a1', zoneId: 'cover', label: 'Cover', angle: 45, runs: 1 },
    { playerId: 'a1', zoneId: 'point', label: 'Point', angle: 90, runs: 2 }
  ];
  const drawn = WagonWheel.fanAngles(raw);
  eq(drawn.length, 3, 'all shots drawn');
  ok(drawn[0].angle < 45 && drawn[1].angle > 45, 'cover pair fans around the zone angle');
  ok(drawn[0].x !== drawn[1].x || drawn[0].y !== drawn[1].y, 'fanned shots land apart');
  eq(drawn[2].angle, 90, 'single shot keeps the zone angle');
  eq(JSON.stringify(WagonWheel.fanAngles(raw)), JSON.stringify(drawn), 'fan-out is deterministic');
  eq(drawn[0].frac, 1, 'boundary drawn full length');
  ok(drawn[1].frac < 1, 'single drawn short');
  eq(drawn[0].cls, 'wagon-shot-four', 'boundary class on drawn shot');
});

test('wagonData aggregates team and per-batter wheels', () => {
  const data = WagonWheel.wagonData(directedInnings());
  eq(data.totalShots, 6, 'total directed shots');
  eq(data.team.summary.runs, 18, 'team directed runs');
  eq(data.team.summary.fours, 2, 'team fours');
  eq(data.team.summary.sixes, 1, 'team sixes');
  eq(data.team.summary.topZone.zoneId, 'cover', 'cover is the top zone');
  eq(data.team.summary.topZone.runs, 8, 'cover runs');
  eq(data.byBatter.length, 2, 'two batters with wheels');
  eq(data.byBatter[0].playerId, 'a1', 'sorted by directed runs desc');
  eq(data.byBatter[0].summary.runs, 10, 'a1 directed runs (4+4+1+1)');
  eq(data.byBatter[0].summary.fours, 2, 'a1 fours');
  eq(data.byBatter[1].playerId, 'a2', 'a2 second');
  eq(data.byBatter[1].summary.runs, 8, 'a2 directed runs (6+2)');
  eq(data.byBatter[1].summary.sixes, 1, 'a2 six');
  eq(data.byBatter[0].shots.length, 4, 'a1 drawn shots');
  eq(data.noDirectionBatters.length, 1, 'one batter without directions');
  eq(data.noDirectionBatters[0], 'a3', 'a3 faced a ball but has no direction');
});

test('facedBatters ignores wides and swaps', () => {
  const st = regState();
  bowl(st, { extraType: 'wide', extraRuns: 0 });
  eq(WagonWheel.facedBatters(st).length, 0, 'a wide is not a ball faced');
  bowl(st, { batRuns: 0 });
  eq(WagonWheel.facedBatters(st).join(','), 'a1', 'dot ball faced by striker');
  eq(WagonWheel.wagonData(st).noDirectionBatters.join(','), 'a1', 'faced without direction listed');
});

test('groundSVG draws the ground, labels and one line per shot', () => {
  const data = WagonWheel.wagonData(directedInnings());
  const svg = WagonWheel.groundSVG(data.byBatter[0].shots, 'Wagon wheel — A1', 'A1: 4 directed shots.');
  ok(svg.startsWith('<svg class="wagon-svg"'), 'svg root');
  ok(svg.includes('role="img"') && svg.includes('aria-label="Wagon wheel — A1"'), 'accessible label');
  eq((svg.match(/class="wagon-shot /g) || []).length, 4, 'one line per shot');
  eq((svg.match(/class="wagon-shot-dot /g) || []).length, 2, 'dots on the two boundaries');
  ok(svg.includes('wagon-shot-four'), 'four styling present');
  ['Straight', 'Cover', 'Point', 'Third Man', 'Fine Leg', 'Square Leg', 'Mid Wicket', 'Long On']
    .forEach(l => ok(svg.includes('>' + l + '<'), l + ' zone label drawn'));
  ok(svg.includes('Cover · 4 runs'), 'shot tooltip');
  ok(svg.includes('Point · 1 run'), 'single tooltip singular');
  const empty = WagonWheel.groundSVG([], 'Empty', 'None.');
  ok(!empty.includes('wagon-shot '), 'empty ground has no shot lines');
  ok(empty.includes('wagon-boundary'), 'empty ground still draws the rope');
});

test('wagonWheelHTML renders team + per-batter wheels with summaries', () => {
  const html = WagonWheel.wagonWheelHTML(directedInnings(), NAMES);
  ok(html.includes('Wagon wheels:'), 'intro line');
  ok(html.includes('6 directed shots · 18 runs · 2 fours · 1 six'), 'team summary line');
  ok(html.includes('most runs: Cover (8)'), 'top zone named');
  ok(html.includes('Team wagon wheel'), 'team wheel heading');
  eq((html.match(/class="wagon-card"/g) || []).length, 2, 'one card per batter');
  eq((html.match(/class="wagon-svg"/g) || []).length, 3, 'team + two batter SVGs');
  ok(html.includes('<h4>A1</h4>') && html.includes('<h4>A2</h4>'), 'batter cards named');
  ok(html.includes('No directions recorded yet for: A3.'), 'no-direction note');
  ok(html.includes('boundaries reach the rope'), 'reading guide line');
  ok(html.includes('wagon-legend'), 'legend present');
});

test('empty states: no balls → nothing; balls without directions → explained empty wheel', () => {
  eq(WagonWheel.wagonWheelHTML(regState(), NAMES), '', 'no balls bowled renders nothing');
  const st = regState();
  bowl(st, { batRuns: 4 }); bowl(st, { batRuns: 1 }); bowl(st, { batRuns: 0 });
  const html = WagonWheel.wagonWheelHTML(st, NAMES);
  ok(html.includes('wagon-empty'), 'empty state wrapper');
  ok(html.includes('No shot directions recorded yet for this innings.'), 'empty state explains itself');
  ok(html.includes('class="wagon-svg"'), 'empty ground drawn');
  ok(!html.includes('wagon-shot '), 'no shot lines in empty state');
  ok(!html.includes('wagon-card'), 'no batter cards in empty state');
});

test('legacy matches (no shotDirection field) load into the empty state', () => {
  const legacy = [
    { batRuns: 4, extraType: null, extraRuns: 0, wicket: null, bowlerId: 'b8', strikerId: 'a1', nonStrikerId: 'a2' },
    { batRuns: 6, extraType: null, extraRuns: 0, wicket: null, bowlerId: 'b8', strikerId: 'a1', nonStrikerId: 'a2' }
  ];
  const st = Scoring.replay(Scoring.configForInnings({
    battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: XI_A, bowlingXI: XI_B,
    openingStrikerId: 'a1', openingNonStrikerId: 'a2', openingBowlerId: 'b8'
  }, SETTINGS, NAMES), legacy);
  eq(st.replayErrors.length, 0, 'legacy replay clean');
  eq(WagonWheel.wagonData(st).totalShots, 0, 'no directed shots from legacy balls');
  ok(WagonWheel.wagonWheelHTML(st, NAMES).includes('No shot directions recorded yet'), 'legacy innings shows empty state');
});

test('wagon wheels never change the score or cards', () => {
  const st = directedInnings();
  const before = JSON.stringify(Scoring.summary(st)) + JSON.stringify(Scoring.battingCard(st));
  WagonWheel.wagonData(st); WagonWheel.wagonWheelHTML(st, NAMES);
  const after = JSON.stringify(Scoring.summary(st)) + JSON.stringify(Scoring.battingCard(st));
  eq(after, before, 'state untouched by wheel rendering');
  eq(Scoring.summary(st).runs, 18, 'score as scored');
});

test('super-over innings get wagon wheels like regulation innings', () => {
  const meta = Scoring.buildSuperOverMeta({ round: 1, part: 1, battingTeamId: 'B', bowlingTeamId: 'A',
    batters: ['b1', 'b2', 'b3'], bowlingXI: XI_A, bowlerId: 'a8', target: null });
  const st = Scoring.createState(Scoring.configForInnings(meta, SETTINGS, NAMES));
  bowl(st, { batRuns: 6, shotDirection: 'long-on' });
  const html = WagonWheel.wagonWheelHTML(st, NAMES);
  ok(html.includes('1 directed shot · 6 runs · 1 six'), 'super-over wheel summary');
  ok(html.includes('most runs: Long On (6)'), 'super-over top zone');
});

test('HTML escaping: batter names cannot inject markup', () => {
  const names = Object.assign({}, NAMES, { a1: 'A<B> & "Co"' });
  const html = WagonWheel.wagonWheelHTML(directedInnings(), names);
  ok(html.includes('A&lt;B&gt; &amp; &quot;Co&quot;'), 'name escaped in card');
  ok(!html.includes('<B>'), 'no raw markup injected');
  ok(html.includes('aria-label="Wagon wheel — A&lt;B&gt;'), 'name escaped in aria label');
});

test('UI wiring: load order, scorecard hook, token-only styling', () => {
  const root = path.join(__dirname, '..');
  const app = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf8');
  const index = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'public/css/styles.css'), 'utf8');
  const ww = fs.readFileSync(path.join(root, 'public/js/wagonwheel.js'), 'utf8');
  ok(app.includes('WagonWheel.wagonWheelHTML'), 'scorecard renders wagon wheels');
  ok(app.includes("'<h3>' + T('match.wagonWheels') + '</h3>'"), 'wagon wheels section heading (localized since v9.23.0)');
  const sdAt = index.indexOf('js/shotdirection.js'), wwAt = index.indexOf('js/wagonwheel.js'), appAt = index.indexOf('js/app.js');
  ok(sdAt !== -1 && wwAt > sdAt && appAt > wwAt, 'wagonwheel.js loads after shotdirection.js, before app.js');
  ['.wagon-grid', '.wagon-card', '.wagon-boundary', '.wagon-shot-six', '.wagon-shot-four', '.wagon-zone-label']
    .forEach(cls => ok(css.includes(cls), cls + ' style present'));
  ok(css.includes('stroke: var(--chart-1)') && css.includes('stroke: var(--chart-2)'), 'boundary colours from chart tokens');
  ok(!/#[0-9a-fA-F]{3,8}\b/.test(ww), 'no hard-coded colours in wagonwheel.js');
  ok(!css.includes('data-theme'), 'no theme switching reintroduced');
});

console.log('\nwagonwheel: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
