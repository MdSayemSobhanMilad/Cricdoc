/*
 * scorerpad.js — Big-button scorer pad mode (FR-SCO-33…35).
 *
 * Pure module (no DOM except injected storage): loadable in the
 * browser (window.ScorerPad) and in Node (module.exports).
 *
 * Two pad modes for the live scoring page:
 *  - "standard": the classic pad (run buttons, extras row, WICKET).
 *  - "big": phone-first scoring — extra-large touch targets
 *    (≥72px tall run buttons), a sticky thumb-zone pad, larger
 *    batter/bowler pick buttons, bigger shot-direction zones and
 *    modal actions, a larger live score head, and a short haptic
 *    tick on each tap where the device supports it.
 *
 * The mode is a per-device preference (localStorage), never match
 * data: two scorers on different phones can use different pads for
 * the same match, and switching modes never changes a ball, a
 * permission, or any stored record. Button order is identical in
 * both modes so muscle memory carries over; only size, spacing
 * and stickiness change. Every button keeps an accessible label
 * naming the ball it records.
 */
(function (global) {
  'use strict';

  var Icons = (typeof module !== 'undefined' && module.exports)
    ? require('./icons.js') : global.Icons;
  function ic(name, opts) { return Icons ? Icons.icon(name, opts) : ''; }

  var STORAGE_KEY = 'cricman_scorer_pad';
  var MODES = ['standard', 'big'];
  var DEFAULT_MODE = 'standard';

  // Layout contract per mode. minTouchPx follows the WCAG 2.5.8 /
  // platform guidance floor (44px) for standard and goes well past
  // it for big mode, where scoring happens one-handed at a ground.
  var LAYOUTS = {
    standard: { mode: 'standard', runColumns: 3, runColumnsWide: 6, extraColumns: 3, extraColumnsWide: 5,
      minTouchPx: 48, runMinHeightPx: 67, runFontRem: 1.5, wicketMinHeightPx: 67,
      pickMinHeightPx: 40, zoneMinHeightPx: 48, sticky: false, haptics: false },
    big: { mode: 'big', runColumns: 3, runColumnsWide: 3, extraColumns: 2, extraColumnsWide: 3,
      minTouchPx: 72, runMinHeightPx: 92, runFontRem: 2.3, wicketMinHeightPx: 96,
      pickMinHeightPx: 64, zoneMinHeightPx: 72, sticky: true, haptics: true }
  };

  function normalizeMode(value) {
    var v = String(value == null ? '' : value).trim().toLowerCase();
    return MODES.indexOf(v) !== -1 ? v : DEFAULT_MODE;
  }
  function isBig(mode) { return normalizeMode(mode) === 'big'; }
  function nextMode(mode) { return isBig(mode) ? 'standard' : 'big'; }
  function layoutFor(mode) {
    var l = LAYOUTS[normalizeMode(mode)];
    var copy = {}; Object.keys(l).forEach(function (k) { copy[k] = l[k]; });
    return copy;
  }
  function modeLabel(mode) { return isBig(mode) ? 'Big buttons' : 'Standard'; }
  function describe(mode) {
    return isBig(mode)
      ? 'Big-button pad on: extra-large scoring buttons that stay in thumb reach, larger batter/bowler picks, and a vibration tick on each tap where supported.'
      : 'Standard pad: the classic scoring buttons. Turn on Big buttons for one-handed phone scoring at the ground.';
  }

  // Storage is injected (localStorage in the browser, a fake in
  // tests) and every access is guarded: private-mode browsers that
  // throw on access simply fall back to the session value.
  function loadMode(storage) {
    try {
      if (storage && typeof storage.getItem === 'function') return normalizeMode(storage.getItem(STORAGE_KEY));
    } catch (e) { /* fall through */ }
    return DEFAULT_MODE;
  }
  function saveMode(storage, mode) {
    var m = normalizeMode(mode);
    try {
      if (storage && typeof storage.setItem === 'function') storage.setItem(STORAGE_KEY, m);
    } catch (e) { /* preference just will not persist */ }
    return m;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // The run buttons, in tap order. Identical in both modes; the
  // boundary values come from settings so short-pitch variants
  // (e.g. 4 = 4, 6 = 6 by default) keep their own numbers.
  // Optional `labels` (from I18n.padLabels) localize the spoken
  // labels; the visible numerals and data-runs hooks never change.
  function runButtons(settings, labels) {
    var s = settings || {};
    var L = labels || {};
    var four = Number(s.boundaryFourRuns) > 0 ? Number(s.boundaryFourRuns) : 4;
    var six = Number(s.boundarySixRuns) > 0 ? Number(s.boundarySixRuns) : 6;
    function runAria(n) { return typeof L.runAria === 'function' ? L.runAria(n) : n + (n === 1 ? ' run' : ' runs'); }
    return [
      { runs: 0, label: '0', aria: L.dotAria || 'Dot ball, no run', boundary: false },
      { runs: 1, label: '1', aria: runAria(1), boundary: false },
      { runs: 2, label: '2', aria: runAria(2), boundary: false },
      { runs: 3, label: '3', aria: runAria(3), boundary: false },
      { runs: four, label: String(four), aria: typeof L.boundaryFourAria === 'function' ? L.boundaryFourAria(four) : four + ' runs, boundary four', boundary: true },
      { runs: six, label: String(six), aria: typeof L.boundarySixAria === 'function' ? L.boundarySixAria(six) : six + ' runs, boundary six', boundary: true }
    ];
  }

  var EXTRAS = [
    { type: 'wide', label: 'Wide', aria: 'Wide ball', setting: null },
    { type: 'noball', label: 'No-ball', aria: 'No-ball', setting: null },
    { type: 'bye', label: 'Bye', aria: 'Bye runs', setting: 'byes' },
    { type: 'legbye', label: 'Leg-bye', aria: 'Leg-bye runs', setting: 'legByes' },
    { type: 'overthrow', label: 'Overthrow', aria: 'Overthrow runs', setting: 'overthrows' }
  ];
  function extraButtons(settings, labels) {
    var ex = (settings && settings.extrasEnabled) || {};
    var loc = (labels && labels.extras) || {};
    return EXTRAS.filter(function (e) { return !e.setting || ex[e.setting]; })
      .map(function (e) {
        var o = loc[e.type] || {};
        return { type: e.type, label: o.label || e.label, aria: o.aria || e.aria };
      });
  }

  // The whole ball-entry pad. Buttons carry the same data-runs /
  // data-extra / #btn-wicket hooks the scoring page already wires,
  // so big mode records balls through the identical save path.
  function padHTML(settings, mode, labels) {
    var big = isBig(mode);
    var L = labels || {};
    var runs = runButtons(settings, labels).map(function (b) {
      return '<button class="score-btn' + (b.boundary ? ' boundary' : '') + '" type="button" data-runs="' + b.runs +
        '" aria-label="' + esc(b.aria) + '">' + esc(b.label) + '</button>';
    }).join('');
    var extras = extraButtons(settings, labels).map(function (e) {
      return '<button class="extra-btn" type="button" data-extra="' + e.type + '" aria-label="' + esc(e.aria) + '">' + esc(e.label) + '</button>';
    }).join('');
    return '<div class="score-pad' + (big ? ' score-pad-big' : '') + '" role="group" aria-label="' + esc(L.runsGroup || 'Runs off the bat') + '">' + runs + '</div>' +
      '<div class="extra-pad' + (big ? ' extra-pad-big' : '') + '" role="group" aria-label="' + esc(L.extrasGroup || 'Extras') + '">' + extras + '</div>' +
      '<button class="score-btn wicket-btn' + (big ? ' wicket-btn-big' : '') + '" type="button" id="btn-wicket" aria-label="' + esc(L.wicketAria || 'Wicket — open dismissal options') + '">' + esc(L.wicket || 'WICKET') + '</button>';
  }

  // The mode switch shown on the Ball card (and on the pick cards,
  // so a scorer can enlarge the picks before choosing).
  function toggleHTML(mode, labels) {
    var big = isBig(mode);
    var L = labels || {};
    return '<button class="btn btn-sm pad-toggle' + (big ? ' pad-toggle-on' : '') + '" type="button" id="btn-pad-toggle" aria-pressed="' +
      (big ? 'true' : 'false') + '" title="' + esc(describe(mode)) + '">' + ic('radio') + esc(L.bigButtons || 'Big buttons') + ': ' + (big ? esc(L.on || 'On') : esc(L.off || 'Off')) + '</button>';
  }

  // Class hooks the scoring view puts on its wrapper so CSS can
  // enlarge picks, zones, modals and the score head in big mode.
  function viewClass(mode) { return isBig(mode) ? 'scoring-view pad-big' : 'scoring-view'; }
  function pickButtonClass(mode) { return isBig(mode) ? 'btn pick-btn-big' : 'btn'; }

  // Haptic tick length for a tap (0 = no vibration). Big mode only;
  // the caller guards navigator.vibrate availability.
  function hapticMs(mode, kind) {
    if (!isBig(mode)) return 0;
    return kind === 'wicket' ? 60 : 18;
  }

  var api = {
    STORAGE_KEY: STORAGE_KEY, MODES: MODES.slice(), DEFAULT_MODE: DEFAULT_MODE,
    normalizeMode: normalizeMode, isBig: isBig, nextMode: nextMode, layoutFor: layoutFor,
    modeLabel: modeLabel, describe: describe, loadMode: loadMode, saveMode: saveMode,
    runButtons: runButtons, extraButtons: extraButtons, padHTML: padHTML,
    toggleHTML: toggleHTML, viewClass: viewClass, pickButtonClass: pickButtonClass, hapticMs: hapticMs
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.ScorerPad = api;
})(typeof window !== 'undefined' ? window : this);
