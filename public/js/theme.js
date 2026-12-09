/* theme.js — CricMan theme switcher.
 *
 * Four themes: "navy" (default, the original light UI), "dark"
 * (deep-navy dark mode), "green" and "professional" (restrained
 * corporate slate/blue with tighter radii and tabular numerals). The choice is stored in
 * localStorage under "cricman_theme" and applied as data-theme on
 * <html>; css/styles.css keys every color token off that attribute.
 * An inline script in index.html applies the stored theme before
 * first paint (no flash); this module wires the header picker,
 * persists changes, swaps the logo variant and updates the
 * theme-color meta. The OS color-scheme is deliberately NOT
 * followed: with nothing stored, the app opens in Navy.
 *
 * Pure helpers (resolveTheme, logoSrc) are exported for Node tests
 * via the same UMD pattern as the other public/js modules.
 */
(function (global) {
  'use strict';

  var THEMES = ['navy', 'dark', 'green', 'professional'];
  var STORAGE_KEY = 'cricman_theme';
  var LOGOS = { navy: 'logo.svg', dark: 'logo-dark.svg', green: 'logo-green.svg', professional: 'logo-professional.svg' };
  var THEME_COLORS = { navy: '#0B132B', dark: '#070F22', green: '#2A7C13', professional: '#0F172A' };

  // Any stored value that is not a known theme resolves to navy.
  function resolveTheme(stored) {
    return THEMES.indexOf(stored) !== -1 ? stored : 'navy';
  }

  function logoSrc(theme) {
    return LOGOS[resolveTheme(theme)];
  }

  function currentTheme() {
    if (typeof document === 'undefined') return 'navy';
    return resolveTheme(document.documentElement.dataset.theme);
  }

  function readStored() {
    try { return global.localStorage.getItem(STORAGE_KEY); } catch (e) { return null; }
  }

  function persist(theme) {
    try { global.localStorage.setItem(STORAGE_KEY, theme); } catch (e) { /* private mode etc. */ }
  }

  // Reflect the theme in the picker buttons, logo images and meta.
  function syncUi(theme) {
    var btns = document.querySelectorAll('[data-theme-choice]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].setAttribute('aria-pressed', btns[i].getAttribute('data-theme-choice') === theme ? 'true' : 'false');
    }
    var logos = document.querySelectorAll('.logo-img');
    for (var j = 0; j < logos.length; j++) logos[j].src = logoSrc(theme);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', THEME_COLORS[theme]);
  }

  function applyTheme(theme, save) {
    var t = resolveTheme(theme);
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = t;
      syncUi(t);
    }
    if (save !== false) persist(t);
    return t;
  }

  function init() {
    if (typeof document === 'undefined') return;
    applyTheme(resolveTheme(readStored()), false);
    var picker = document.querySelector('.theme-picker');
    if (!picker) return;
    picker.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('[data-theme-choice]') : null;
      if (btn) applyTheme(btn.getAttribute('data-theme-choice'));
    });
  }

  var api = {
    THEMES: THEMES,
    STORAGE_KEY: STORAGE_KEY,
    resolveTheme: resolveTheme,
    logoSrc: logoSrc,
    currentTheme: currentTheme,
    applyTheme: applyTheme,
    init: init
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.CricTheme = api;

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }
})(typeof window !== 'undefined' ? window : globalThis);
