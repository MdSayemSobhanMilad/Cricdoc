/*
 * tests/shotdirection.test.js — Shot-direction capture (FR-SCO-21…23):
 * the 8-zone model, which balls qualify for a direction, defensive
 * normalization, applyBall/replay storage, legacy-score compatibility,
 * per-batter summaries + HTML, undo/redo preservation, super-over
 * capture, and UI/backend wiring (picker, intent plumbing, load order,
 * token-only styling).
 * Run: node tests/shotdirection.test.js
 */
'use strict';

// localStorage stubs must exist before requiring storage.js (scoreOps test).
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

const fs = require('fs');
const path = require('path');
const Settings = require('../public/js/settings.js');
const Scoring = require('../public/js/scoring.js');
const ShotDirection = require('../public/js/shotdirection.js');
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

function regState(target) {
  return Scoring.createState(Scoring.configForInnings({
    battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: XI_A, bowlingXI: XI_B,
    openingStrikerId: 'a1', openingNonStrikerId: 'a2',
    openingBowlerId: 'b8', target: target == null ? null : target
  }, SETTINGS, NAMES));
}
function bowl(st, partial) {
  if (st.pendingBowler) {
    const elig = Scoring.getEligibleBowlers(st).find(e => e.eligible);
    Scoring.setBowler(st, elig.playerId);
  }
  if (st.pendingBatterEnd) Scoring.setIncomingBatter(st, Scoring.getAvailableBatters(st)[0]);
  const b = Object.assign({ batRuns: 0, extraType: null, extraRuns: 0, wicket: null, shotDirection: null,
    bowlerId: st.bowlerId, strikerId: st.strikerId, nonStrikerId: st.nonStrikerId }, partial || {});
  const r = Scoring.applyBall(st, b);
  if (!r.ok) throw new Error(r.error);
  return r;
}

// a1: 4 cover, 1 point (swap). a2: 6 straight, 2 mid-wicket,
// no-ball + 2 cover, overthrow 1+2 square-leg (swap). a1: dot
// (direction attempted, dropped), then a wide.
function directedInnings() {
  const st = regState(null);
  bowl(st, { batRuns: 4, shotDirection: 'cover' });
  bowl(st, { batRuns: 1, shotDirection: 'point' });
  bowl(st, { batRuns: 6, shotDirection: 'straight' });
  bowl(st, { batRuns: 2, shotDirection: 'mid-wicket' });
  bowl(st, { extraType: 'noball', batRuns: 2, shotDirection: 'cover' });
  bowl(st, { extraType: 'overthrow', batRuns: 1, extraRuns: 2, shotDirection: 'square-leg' });
  bowl(st, { batRuns: 0, shotDirection: 'cover' });
  bowl(st, { extraType: 'wide', extraRuns: 0, shotDirection: 'point' });
  return st;
}

console.log('Shot direction tests');

test('SHOT_ZONES defines 8 unique named zones with ground angles', () => {
  eq(Scoring.SHOT_ZONES.length, 8, 'eight zones');
  const ids = Scoring.SHOT_ZONES.map(z => z.id);
  eq(new Set(ids).size, 8, 'unique ids');
  eq(new Set(Scoring.SHOT_ZONES.map(z => z.label)).size, 8, 'unique labels');
  Scoring.SHOT_ZONES.forEach(z => {
    ok(z.angle >= 0 && z.angle < 360, z.id + ' angle in range');
    eq(Scoring.shotZoneLabel(z.id), z.label, z.id + ' label lookup');
  });
  ['straight', 'cover', 'point', 'third-man', 'fine-leg', 'square-leg', 'mid-wicket', 'long-on']
    .forEach(id => ok(Scoring.isValidShotZone(id), id + ' is a zone'));
  ok(!Scoring.isValidShotZone('deep-extra-cover'), 'unknown zone rejected');
  eq(Scoring.shotZoneLabel('nope'), null, 'unknown label is null');
});

test('batterRunsOf mirrors applyBall run accounting', () => {
  eq(Scoring.batterRunsOf({ batRuns: 3 }), 3, 'normal');
  eq(Scoring.batterRunsOf({ extraType: 'noball', batRuns: 2, extraRuns: 1 }), 2, 'noball bat runs only');
  eq(Scoring.batterRunsOf({ extraType: 'overthrow', batRuns: 1, extraRuns: 2 }), 3, 'overthrow total');
  eq(Scoring.batterRunsOf({ extraType: 'wide', extraRuns: 2 }), 0, 'wide');
  eq(Scoring.batterRunsOf({ extraType: 'bye', extraRuns: 2 }), 0, 'bye');
  eq(Scoring.batterRunsOf({ extraType: 'legbye', extraRuns: 1 }), 0, 'legbye');
  eq(Scoring.batterRunsOf(null), 0, 'null ball');
});

test('only scoring shots qualify for a direction', () => {
  ok(Scoring.shotDirectionQualifies({ batRuns: 1 }), 'single qualifies');
  ok(Scoring.shotDirectionQualifies({ batRuns: 6 }), 'six qualifies');
  ok(Scoring.shotDirectionQualifies({ extraType: 'noball', batRuns: 4 }), 'noball boundary qualifies');
  ok(Scoring.shotDirectionQualifies({ extraType: 'overthrow', batRuns: 1, extraRuns: 1 }), 'overthrow qualifies');
  ok(!Scoring.shotDirectionQualifies({ batRuns: 0 }), 'dot does not qualify');
  ok(!Scoring.shotDirectionQualifies({ extraType: 'wide', extraRuns: 1 }), 'wide does not qualify');
  ok(!Scoring.shotDirectionQualifies({ extraType: 'bye', extraRuns: 2 }), 'bye does not qualify');
  ok(!Scoring.shotDirectionQualifies({ extraType: 'noball', batRuns: 0, extraRuns: 1 }), 'noball byes do not qualify');
  ok(!Scoring.shotDirectionQualifies({ batRuns: 2, wicket: { type: 'runout' } }), 'wicket ball does not qualify');
  ok(!Scoring.shotDirectionQualifies(null), 'null does not qualify');
});

test('normalizeShotDirection keeps valid zones and drops everything else', () => {
  eq(Scoring.normalizeShotDirection('cover', { batRuns: 4 }), 'cover', 'valid kept');
  eq(Scoring.normalizeShotDirection('cover', { batRuns: 0 }), null, 'dot drops direction');
  eq(Scoring.normalizeShotDirection('cover', { extraType: 'wide' }), null, 'wide drops direction');
  eq(Scoring.normalizeShotDirection('cover', { batRuns: 1, wicket: { type: 'runout' } }), null, 'wicket drops direction');
  eq(Scoring.normalizeShotDirection('moon', { batRuns: 4 }), null, 'unknown zone dropped');
  eq(Scoring.normalizeShotDirection(null, { batRuns: 4 }), null, 'missing stays null');
  eq(Scoring.normalizeShotDirection(42, { batRuns: 4 }), null, 'non-string dropped');
  eq(Scoring.normalizeShotDirection('cover'), 'cover', 'no ball context keeps valid zone');
});

test('applyBall stores the direction on the event and its computed block', () => {
  const st = regState(null);
  const r = bowl(st, { batRuns: 4, shotDirection: 'cover' });
  eq(st.balls[0].shotDirection, 'cover', 'stored on event');
  eq(r.computed.shotDirection, 'cover', 'computed carries direction');
  eq(r.computed.batterRuns, 4, 'computed carries batter runs');
  const r2 = bowl(st, { batRuns: 1 });
  eq(st.balls[1].shotDirection, null, 'skipped direction is null');
  eq(r2.computed.shotDirection, null, 'computed null when skipped');
});

test('directions never change the score, cards or strike rotation', () => {
  const withDir = directedInnings();
  const plain = regState(null);
  bowl(plain, { batRuns: 4 }); bowl(plain, { batRuns: 1 }); bowl(plain, { batRuns: 6 });
  bowl(plain, { batRuns: 2 }); bowl(plain, { extraType: 'noball', batRuns: 2 });
  bowl(plain, { extraType: 'overthrow', batRuns: 1, extraRuns: 2 });
  bowl(plain, { batRuns: 0 }); bowl(plain, { extraType: 'wide', extraRuns: 0 });
  const a = Scoring.summary(withDir), b = Scoring.summary(plain);
  eq(a.runs, b.runs, 'same runs');
  eq(a.wickets, b.wickets, 'same wickets');
  eq(a.legalBalls, b.legalBalls, 'same legal balls');
  eq(withDir.strikerId, plain.strikerId, 'same striker');
  eq(JSON.stringify(Scoring.battingCard(withDir)), JSON.stringify(Scoring.battingCard(plain)), 'same batting card');
  eq(JSON.stringify(Scoring.bowlingCard(withDir)), JSON.stringify(Scoring.bowlingCard(plain)), 'same bowling card');
});

test('non-qualifying balls drop any supplied direction', () => {
  const st = directedInnings();
  eq(st.balls[6].shotDirection, null, 'dot ball direction dropped');
  eq(st.balls[7].shotDirection, null, 'wide direction dropped');
  const st2 = regState(null);
  bowl(st2, { batRuns: 1, shotDirection: 'point', wicket: { type: 'runout', outPlayerId: 'a1', outEnd: 'striker' } });
  eq(st2.balls[0].shotDirection, null, 'run-out direction dropped');
});

test('replay preserves directions from stored raw balls', () => {
  const st = directedInnings();
  const raw = st.balls.map(b => {
    const c = Object.assign({}, b); delete c.computed; return c;
  });
  const replayed = Scoring.replay(Scoring.configForInnings({
    battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: XI_A, bowlingXI: XI_B,
    openingStrikerId: 'a1', openingNonStrikerId: 'a2', openingBowlerId: 'b8'
  }, SETTINGS, NAMES), raw);
  eq(replayed.balls[0].shotDirection, 'cover', 'direction survives replay');
  eq(replayed.balls[5].shotDirection, 'square-leg', 'overthrow direction survives');
  eq(replayed.balls[5].computed.batterRuns, 3, 'replayed batter runs');
  eq(Scoring.summary(replayed).runs, Scoring.summary(st).runs, 'replayed score agrees');
});

test('legacy saved balls without shotDirection replay unchanged', () => {
  const legacy = [
    { batRuns: 4, extraType: null, extraRuns: 0, wicket: null, bowlerId: 'b8', strikerId: 'a1', nonStrikerId: 'a2' },
    { batRuns: 1, extraType: null, extraRuns: 0, wicket: null, bowlerId: 'b8', strikerId: 'a1', nonStrikerId: 'a2' }
  ];
  const st = Scoring.replay(Scoring.configForInnings({
    battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: XI_A, bowlingXI: XI_B,
    openingStrikerId: 'a1', openingNonStrikerId: 'a2', openingBowlerId: 'b8'
  }, SETTINGS, NAMES), legacy);
  eq(st.replayErrors.length, 0, 'no replay errors');
  eq(Scoring.summary(st).runs, 5, 'legacy score intact');
  eq(st.balls[0].shotDirection, null, 'missing field becomes null');
  eq(ShotDirection.summarizeDirections(st).totalShots, 0, 'no directions summarized');
  eq(ShotDirection.shotDirectionHTML(st, NAMES), '', 'no summary HTML for legacy matches');
  eq(ShotDirection.lastShot(st), null, 'no last shot');
});

test('summarizeDirections aggregates shots and runs by batter and zone', () => {
  const sum = ShotDirection.summarizeDirections(directedInnings());
  eq(sum.totalShots, 6, 'six directed shots');
  eq(sum.totalRuns, 18, 'directed runs');
  eq(sum.byZone.cover.shots, 2, 'cover shots');
  eq(sum.byZone.cover.runs, 6, 'cover runs (4 + noball 2)');
  eq(sum.byZone['square-leg'].runs, 3, 'overthrow runs credited to batter');
  eq(sum.byZone['third-man'].shots, 0, 'unused zone present with zeros');
  eq(sum.byBatter.length, 2, 'two batters');
  eq(sum.byBatter[0].playerId, 'a2', 'sorted by runs desc');
  eq(sum.byBatter[0].shots, 4, 'a2 shots');
  eq(sum.byBatter[0].runs, 13, 'a2 runs');
  eq(sum.byBatter[0].topZones[0].zoneId, 'straight', 'a2 top zone is the six');
  eq(sum.byBatter[1].playerId, 'a1', 'a1 second');
  eq(sum.byBatter[1].runs, 5, 'a1 runs');
});

test('lastShot finds the most recent directed ball', () => {
  const last = ShotDirection.lastShot(directedInnings());
  eq(last.zoneId, 'square-leg', 'last directed zone');
  eq(last.label, 'Square Leg', 'last directed label');
  eq(last.playerId, 'a2', 'last directed batter');
  eq(last.runs, 3, 'last directed runs');
  eq(ShotDirection.lastShot(regState(null)), null, 'empty innings has no last shot');
});

test('shotDirectionHTML renders the summary table with escaping', () => {
  const names = Object.assign({}, NAMES, { a2: 'A<B> & "Co"' });
  const html = ShotDirection.shotDirectionHTML(directedInnings(), names);
  ok(html.includes('Shot directions:'), 'heading line present');
  ok(html.includes('6 scoring shots'), 'shot count line');
  ok(html.includes('Cover 2 (6)'), 'zone totals line');
  ok(html.includes('A&lt;B&gt; &amp; &quot;Co&quot;'), 'batter name escaped');
  ok(html.includes('<strong>13</strong>'), 'a2 runs in table');
  ok(!html.includes('<script'), 'no raw markup injected');
});

test('undo/redo preserve shot directions exactly', () => {
  const score = { matchId: 'm1', status: 'live', currentInnings: 0,
    innings: [{ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: XI_A, bowlingXI: XI_B,
      openingStrikerId: 'a1', openingNonStrikerId: 'a2', openingBowlerId: 'b8', target: null, balls: [] }] };
  const ball = { batRuns: 4, extraType: null, extraRuns: 0, wicket: null, shotDirection: 'cover',
    bowlerId: 'b8', strikerId: 'a1', nonStrikerId: 'a2' };
  const appended = Storage.scoreOps.applyAppendBall(score, [], ball);
  ok(appended.ok, 'append ok');
  eq(appended.newScore.innings[0].balls[0].shotDirection, 'cover', 'append keeps direction');
  eq(score.innings[0].balls.length, 0, 'input score not mutated');
  const undone = Storage.scoreOps.applyUndo(appended.newScore, appended.newRedo, 'live');
  ok(undone.ok, 'undo ok');
  const redone = Storage.scoreOps.applyRedo(undone.newScore, undone.newRedo, 'live');
  ok(redone.ok, 'redo ok');
  eq(redone.newScore.innings[0].balls[0].shotDirection, 'cover', 'redo restores direction');
});

test('super-over innings capture directions like regulation innings', () => {
  const meta = Scoring.buildSuperOverMeta({ round: 1, part: 1, battingTeamId: 'B', bowlingTeamId: 'A',
    batters: ['b1', 'b2', 'b3'], bowlingXI: XI_A, bowlerId: 'a8', target: null });
  const st = Scoring.createState(Scoring.configForInnings(meta, SETTINGS, NAMES));
  bowl(st, { batRuns: 6, shotDirection: 'long-on' });
  eq(st.balls[0].shotDirection, 'long-on', 'super-over direction stored');
  eq(ShotDirection.summarizeDirections(st).totalRuns, 6, 'super-over summary works');
});

test('UI and backend wiring carries shotDirection end to end', () => {
  const root = path.join(__dirname, '..');
  const app = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf8');
  const backend = fs.readFileSync(path.join(root, 'public/js/backend.js'), 'utf8');
  const index = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'public/css/styles.css'), 'utf8');
  const sd = fs.readFileSync(path.join(root, 'public/js/shotdirection.js'), 'utf8');
  ok(app.includes('withShotDirection'), 'app prompts via withShotDirection');
  ok(app.includes('data-zone'), 'zone buttons rendered');
  ok(app.includes('sd-skip'), 'skip path rendered');
  ok(app.includes('shotDirection: ball.shotDirection'), 'intent carries direction');
  ok(app.includes('btn-shotdir-toggle'), 'prompt toggle present');
  ok(app.includes('ShotDirection.shotDirectionHTML'), 'scorecard shows summary');
  eq(backend.split('normalizeShotDirection(intent.shotDirection').length - 1, 2,
    'backend normalizes in deriveBall and the local stored ball');
  const sdAt = index.indexOf('js/shotdirection.js'), appAt = index.indexOf('js/app.js');
  const scoringAt = index.indexOf('js/scoring.js');
  ok(scoringAt !== -1 && sdAt > scoringAt && appAt > sdAt, 'shotdirection.js loads after scoring.js, before app.js');
  ok(css.includes('.zone-pad') && css.includes('.zone-btn'), 'zone picker styles present');
  ok(css.includes('.ball-chip.direction'), 'directed chip style present');
  ok(!/#[0-9a-fA-F]{3,8}\b/.test(sd), 'no hard-coded colours in shotdirection.js');
  ok(!css.includes('data-theme'), 'no theme switching reintroduced');
});

console.log('\nshotdirection: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
