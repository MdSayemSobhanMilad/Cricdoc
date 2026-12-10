/*
 * tests/scorerpad.test.js — Big-button scorer pad mode
 * (FR-SCO-33…35): mode normalization + per-device persistence
 * (guarded storage), layout contract (big targets ≥72px, sticky,
 * haptics; standard keeps the classic sizes), identical button
 * order in both modes, settings-driven boundary values and
 * extras gating, accessible pad/toggle HTML with the existing
 * data-runs/data-extra/#btn-wicket hooks, haptic lengths, and
 * UI wiring (script order, scoring hooks, token-only big styles,
 * body class cleared on render).
 */
'use strict';

const fs = require('fs');
const path = require('path');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok - ' + name); }
  catch (e) { failed++; console.log('  FAIL - ' + name + '\n       ' + e.message); }
}
function ok(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function eq(a, b, msg) { if (a !== b) throw new Error((msg || 'not equal') + ': ' + JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }
function deepEq(a, b, msg) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((msg || 'not deep-equal') + ': ' + JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }

const pub = path.join(__dirname, '..', 'public');
const Pad = require(path.join(pub, 'js', 'scorerpad.js'));
const indexHtml = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(pub, 'css', 'styles.css'), 'utf8');
const appJs = fs.readFileSync(path.join(pub, 'js', 'app.js'), 'utf8');

function fakeStorage(initial) {
  const map = Object.assign({}, initial || {});
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; },
    setItem(k, v) { map[k] = String(v); },
    map
  };
}
const throwingStorage = {
  getItem() { throw new Error('blocked'); },
  setItem() { throw new Error('blocked'); }
};

test('modes normalize defensively', function () {
  eq(Pad.normalizeMode('big'), 'big');
  eq(Pad.normalizeMode(' BIG '), 'big');
  eq(Pad.normalizeMode('standard'), 'standard');
  eq(Pad.normalizeMode('huge'), 'standard');
  eq(Pad.normalizeMode(null), 'standard');
  eq(Pad.normalizeMode(undefined), 'standard');
  eq(Pad.normalizeMode(42), 'standard');
  ok(Pad.isBig('big') && !Pad.isBig('standard') && !Pad.isBig('junk'), 'isBig');
  eq(Pad.nextMode('big'), 'standard');
  eq(Pad.nextMode('standard'), 'big');
  eq(Pad.nextMode('junk'), 'big');
  deepEq(Pad.MODES, ['standard', 'big'], 'mode list');
});

test('preference persists per device and survives corrupt storage', function () {
  const st = fakeStorage();
  eq(Pad.loadMode(st), 'standard', 'default when unset');
  eq(Pad.saveMode(st, 'big'), 'big');
  eq(st.map[Pad.STORAGE_KEY], 'big', 'stored under the pad key');
  eq(Pad.loadMode(st), 'big', 'roundtrip');
  eq(Pad.saveMode(st, 'nonsense'), 'standard', 'save normalizes');
  eq(Pad.loadMode(fakeStorage({ [Pad.STORAGE_KEY]: 'garbage' })), 'standard', 'corrupt value falls back');
  eq(Pad.loadMode(throwingStorage), 'standard', 'throwing getItem falls back');
  eq(Pad.saveMode(throwingStorage, 'big'), 'big', 'throwing setItem still returns the mode');
  eq(Pad.loadMode(null), 'standard', 'no storage');
  eq(Pad.STORAGE_KEY, 'cricman_scorer_pad', 'stable storage key');
});

test('layout contract: big targets clear 72px, standard keeps classic sizes', function () {
  const big = Pad.layoutFor('big');
  const std = Pad.layoutFor('standard');
  ok(big.minTouchPx >= 72, 'big min touch');
  ok(big.runMinHeightPx >= 88 && big.wicketMinHeightPx >= 88, 'big run/wicket heights');
  ok(big.pickMinHeightPx >= 56 && big.zoneMinHeightPx >= 64, 'big pick/zone heights');
  ok(big.runFontRem > std.runFontRem, 'big run font larger');
  eq(big.sticky, true, 'big pad sticks in thumb reach');
  eq(big.haptics, true, 'big mode ticks');
  eq(std.sticky, false, 'standard not sticky');
  eq(std.haptics, false, 'standard silent');
  ok(std.minTouchPx >= 44, 'standard still meets the 44px floor');
  eq(Pad.layoutFor('junk').mode, 'standard', 'unknown mode lays out standard');
  const copy = Pad.layoutFor('big'); copy.minTouchPx = 1;
  eq(Pad.layoutFor('big').minTouchPx, big.minTouchPx, 'layout copies are independent');
});

test('run buttons: same order both modes, boundaries from settings', function () {
  deepEq(Pad.runButtons({ boundaryFourRuns: 4, boundarySixRuns: 6 }).map(b => b.runs), [0, 1, 2, 3, 4, 6], 'default order');
  deepEq(Pad.runButtons({ boundaryFourRuns: 5, boundarySixRuns: 8 }).map(b => b.runs), [0, 1, 2, 3, 5, 8], 'variant boundaries');
  deepEq(Pad.runButtons({}).map(b => b.runs), [0, 1, 2, 3, 4, 6], 'missing settings default');
  deepEq(Pad.runButtons(null).map(b => b.runs), [0, 1, 2, 3, 4, 6], 'null settings default');
  deepEq(Pad.runButtons({ boundaryFourRuns: 0, boundarySixRuns: -2 }).map(b => b.runs), [0, 1, 2, 3, 4, 6], 'bad boundaries default');
  const btns = Pad.runButtons({ boundaryFourRuns: 4, boundarySixRuns: 6 });
  eq(btns[0].aria, 'Dot ball, no run', 'dot aria');
  ok(btns[4].boundary && btns[5].boundary && !btns[3].boundary, 'boundary flags');
  ok(btns.every(b => b.label === String(b.runs)), 'labels match runs');
});

test('extras respect settings gates; wide and no-ball always offered', function () {
  deepEq(Pad.extraButtons({ extrasEnabled: { byes: true, legByes: true, overthrows: true } }).map(e => e.type),
    ['wide', 'noball', 'bye', 'legbye', 'overthrow'], 'all extras');
  deepEq(Pad.extraButtons({ extrasEnabled: { byes: false, legByes: true, overthrows: false } }).map(e => e.type),
    ['wide', 'noball', 'legbye'], 'gated extras hidden');
  deepEq(Pad.extraButtons({}).map(e => e.type), ['wide', 'noball'], 'no extras config');
  deepEq(Pad.extraButtons(null).map(e => e.type), ['wide', 'noball'], 'null settings');
});

test('pad HTML keeps the existing save hooks and accessible labels', function () {
  const settings = { boundaryFourRuns: 4, boundarySixRuns: 6, extrasEnabled: { byes: true, legByes: true, overthrows: true } };
  const std = Pad.padHTML(settings, 'standard');
  const big = Pad.padHTML(settings, 'big');
  [std, big].forEach(function (html, i) {
    ok(html.includes('data-runs="0"') && html.includes('data-runs="6"'), 'run hooks ' + i);
    ok(html.includes('data-extra="wide"') && html.includes('data-extra="overthrow"'), 'extra hooks ' + i);
    ok(html.includes('id="btn-wicket"'), 'wicket hook ' + i);
    ok(html.includes('aria-label="Dot ball, no run"'), 'dot label ' + i);
    ok(html.includes('aria-label="Wicket — open dismissal options"'), 'wicket label ' + i);
    ok(html.includes('role="group" aria-label="Runs off the bat"'), 'group label ' + i);
    eq((html.match(/data-runs=/g) || []).length, 6, 'six run buttons ' + i);
    ok(html.indexOf('data-runs="3"') < html.indexOf('data-runs="4"'), 'order preserved ' + i);
  });
  ok(big.includes('score-pad-big') && big.includes('extra-pad-big') && big.includes('wicket-btn-big'), 'big classes');
  ok(!std.includes('score-pad-big') && !std.includes('wicket-btn-big'), 'standard has no big classes');
  ok(std.includes('class="score-btn boundary" type="button" data-runs="4"'), 'boundary styling hook');
});

test('pad HTML honours variant boundaries and disabled extras', function () {
  const html = Pad.padHTML({ boundaryFourRuns: 5, boundarySixRuns: 8, extrasEnabled: { byes: false, legByes: false, overthrows: false } }, 'big');
  ok(html.includes('data-runs="5"') && html.includes('data-runs="8"'), 'variant boundaries rendered');
  ok(!html.includes('data-extra="bye"') && !html.includes('data-extra="legbye"') && !html.includes('data-extra="overthrow"'), 'disabled extras absent');
  ok(html.includes('data-extra="wide"') && html.includes('data-extra="noball"'), 'wide/no-ball remain');
});

test('toggle HTML states the mode for sighted and assistive users', function () {
  const off = Pad.toggleHTML('standard');
  const on = Pad.toggleHTML('big');
  ok(off.includes('id="btn-pad-toggle"') && off.includes('aria-pressed="false"') && off.includes('Big buttons: Off'), 'off state');
  ok(on.includes('aria-pressed="true"') && on.includes('Big buttons: On') && on.includes('pad-toggle-on'), 'on state');
  ok(Pad.describe('big').includes('vibration tick'), 'big description');
  ok(Pad.describe('standard').includes('one-handed'), 'standard description points at big mode');
  eq(Pad.modeLabel('big'), 'Big buttons');
  eq(Pad.modeLabel('junk'), 'Standard');
});

test('view/pick classes and haptics follow the mode', function () {
  eq(Pad.viewClass('big'), 'scoring-view pad-big');
  eq(Pad.viewClass('standard'), 'scoring-view');
  eq(Pad.pickButtonClass('big'), 'btn pick-btn-big');
  eq(Pad.pickButtonClass('standard'), 'btn');
  eq(Pad.hapticMs('standard', 'runs'), 0, 'standard never vibrates');
  eq(Pad.hapticMs('big', 'runs'), 18, 'run tick');
  ok(Pad.hapticMs('big', 'wicket') > Pad.hapticMs('big', 'runs'), 'wicket tick is stronger');
  eq(Pad.hapticMs('junk', 'wicket'), 0, 'unknown mode silent');
});

test('UI wiring: script order, scoring hooks, big styles, body class lifecycle', function () {
  const padIdx = indexHtml.indexOf('js/scorerpad.js');
  const appIdx = indexHtml.indexOf('js/app.js');
  ok(padIdx !== -1 && appIdx !== -1 && padIdx < appIdx, 'scorerpad.js loads before app.js');
  ok(appJs.includes('window.ScorerPad'), 'app binds ScorerPad');
  ok(appJs.includes('ScorerPad.loadMode(padStorage())'), 'session loads the device preference');
  ok(appJs.includes('ScorerPad.saveMode(padStorage(), ScorerPad.nextMode('), 'toggle persists the next mode');
  ok(appJs.includes('ScorerPad.padHTML(settings, padMode, I18n ? I18n.padLabels(lang) : null)'), 'ball card renders through the module');
  ok(appJs.includes('ScorerPad.toggleHTML(padMode, I18n ? I18n.padLabels(lang) : null)'), 'toggle rendered');
  ok(appJs.includes('ScorerPad.pickButtonClass(padMode)'), 'pick buttons enlarge');
  ok(appJs.includes("padHaptic('wicket')") && appJs.includes('navigator.vibrate'), 'haptics wired with a guard');
  ok(appJs.includes("document.body.classList.remove('pad-big-active')"), 'render clears the modal big class');
  ok(appJs.includes("document.body.classList.add('pad-big-active')"), 'scoring view sets the modal big class');
  ok(css.includes('.pad-big .score-pad-big .score-btn') && css.includes('min-height: 5.75rem'), 'big run sizing');
  ok(css.includes('.pad-big .ball-card { position: sticky'), 'sticky thumb-zone pad');
  ok(css.includes('body.pad-big-active .zone-btn'), 'big shot-direction zones');
  ok(css.includes('touch-action: manipulation'), 'no double-tap zoom delay on the pad');
  const bigCss = css.slice(css.indexOf('Big-button scorer pad'));
  ok(!/#[0-9A-Fa-f]{6}/.test(bigCss.replace(/--[a-z-]+:\s*#[0-9A-Fa-f]{6}/g, '')), 'big styles use tokens, no raw hex');
});

console.log('\nscorerpad: ' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
