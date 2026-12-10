/*
 * tests/i18n.test.js — Bangla (বাংলা) language toggle
 * (FR-UI-11…13): complete en/bn dictionaries (no missing keys,
 * placeholders preserved), defensive language normalization +
 * per-device persistence (guarded storage), Bengali digits and
 * date/schedule/countdown wording, fallback behaviour (missing
 * Bangla -> English, missing key -> the key, never blank),
 * scorer-pad labels in both languages with hooks intact, and UI
 * wiring (script order, header toggle, html lang/title, main
 * views rendered through T()).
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
const I = require(path.join(pub, 'js', 'i18n.js'));
const Pad = require(path.join(pub, 'js', 'scorerpad.js'));
const Scheduling = require(path.join(pub, 'js', 'scheduling.js'));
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

test('languages normalize defensively', function () {
  eq(I.normalizeLang('bn'), 'bn');
  eq(I.normalizeLang(' BN '), 'bn');
  eq(I.normalizeLang('bn-BD'), 'bn');
  eq(I.normalizeLang('bangla'), 'bn');
  eq(I.normalizeLang('en'), 'en');
  eq(I.normalizeLang('en-US'), 'en');
  eq(I.normalizeLang('fr'), 'en');
  eq(I.normalizeLang(null), 'en');
  eq(I.normalizeLang(42), 'en');
  ok(I.isBangla('bn') && !I.isBangla('en') && !I.isBangla('junk'), 'isBangla');
  eq(I.nextLang('bn'), 'en');
  eq(I.nextLang('en'), 'bn');
  eq(I.nextLang('junk'), 'bn');
  deepEq(I.LANGS, ['en', 'bn'], 'language list');
  eq(I.langName('bn'), 'বাংলা');
  eq(I.langName('en'), 'English');
});

test('preference persists per device and survives corrupt storage', function () {
  const st = fakeStorage();
  eq(I.loadLang(st), 'en', 'default when unset');
  eq(I.saveLang(st, 'bn'), 'bn');
  eq(st.map[I.STORAGE_KEY], 'bn', 'stored under the language key');
  eq(I.loadLang(st), 'bn', 'roundtrip');
  eq(I.saveLang(st, 'nonsense'), 'en', 'save normalizes');
  eq(I.loadLang(fakeStorage({ [I.STORAGE_KEY]: 'garbage' })), 'en', 'corrupt value falls back');
  eq(I.loadLang(throwingStorage), 'en', 'throwing getItem falls back');
  eq(I.saveLang(throwingStorage, 'bn'), 'bn', 'throwing setItem still returns the language');
  eq(I.loadLang(null), 'en', 'no storage');
  eq(I.STORAGE_KEY, 'cricman_lang', 'stable storage key');
});

test('dictionaries are complete: every English key has a Bangla string with the same placeholders', function () {
  deepEq(I.missingKeys('bn'), [], 'no missing Bangla keys');
  const enKeys = I.keys('en');
  ok(enKeys.length >= 120, 'main UI covered (' + enKeys.length + ' keys)');
  function placeholders(s) { return (String(s).match(/\{(\w+)\}/g) || []).sort(); }
  enKeys.forEach(function (k) {
    ok(I.STRINGS.bn[k] && I.STRINGS.bn[k].trim().length > 0, 'bn string for ' + k);
    deepEq(placeholders(I.STRINGS.bn[k]), placeholders(I.STRINGS.en[k]), 'placeholders match for ' + k);
  });
  // Spot-check real Bangla, not copied English.
  eq(I.t('bn', 'nav.tournaments'), 'টুর্নামেন্ট');
  eq(I.t('bn', 'nav.players'), 'খেলোয়াড়');
  eq(I.t('bn', 'match.wicket'), 'উইকেট');
  eq(I.t('bn', 'match.batting'), 'ব্যাটিং');
  eq(I.t('bn', 'points.points'), 'পয়েন্ট');
  eq(I.t('en', 'nav.tournaments'), 'Tournaments', 'English keeps original wording');
});

test('translation interpolates, converts digits in Bangla, and never blanks', function () {
  eq(I.t('en', 'common.teamsCount', { n: 6 }), '6 teams');
  eq(I.t('bn', 'common.teamsCount', { n: 6 }), '৬ দল');
  eq(I.t('bn', 'common.matchesPlayed', { done: 3, total: 10 }), '৩/১০ ম্যাচ খেলা হয়েছে');
  eq(I.t('bn', 'home.loggedInAs', { name: 'Milad' }), 'আপনি Milad হিসেবে লগইন করেছেন।', 'names pass through untranslated');
  eq(I.t('en', 'common.teamsCount', {}), '{n} teams', 'missing var keeps placeholder');
  eq(I.t('bn', 'no.such.key'), 'no.such.key', 'unknown key renders as itself');
  eq(I.t('fr', 'nav.home'), 'Home', 'unknown language falls back to English');
  ok(I.has('bn', 'nav.home') && !I.has('bn', 'no.such.key'), 'has()');
});

test('Bengali digits convert figures and leave English untouched', function () {
  eq(I.digits(120, 'bn'), '১২০');
  eq(I.digits('15.2', 'bn'), '১৫.২');
  eq(I.digits('120/4', 'bn'), '১২০/৪');
  eq(I.digits(120, 'en'), '120');
  eq(I.digits(null, 'bn'), '');
  eq(I.digits('NRR +1.250', 'bn'), 'NRR +১.২৫০');
});

test('status labels translate known statuses and pass unknown data through', function () {
  eq(I.statusLabel('bn', 'live'), 'লাইভ');
  eq(I.statusLabel('bn', 'completed'), 'সম্পন্ন');
  eq(I.statusLabel('bn', 'upcoming'), 'আসন্ন');
  eq(I.statusLabel('en', 'ongoing'), 'ongoing');
  eq(I.statusLabel('bn', 'weird-status'), 'weird-status', 'unknown status is data');
});

test('dates render with Bengali weekday/month names and digits', function () {
  eq(I.formatDateLabel('en', '2026-12-10'), 'Thu, 10 Dec 2026');
  eq(I.formatDateLabel('bn', '2026-12-10'), 'বৃহস্পতি, ১০ ডিসে ২০২৬');
  eq(I.formatDateLabel('bn', '2026-02-29'), '', 'invalid date');
  eq(I.formatDateLabel('bn', ''), '');
  const now = new Date('2026-12-10T09:00:00');
  eq(I.dayLabel('bn', '2026-12-10', Scheduling, now), 'আজ · বৃহস্পতি, ১০ ডিসে ২০২৬');
  eq(I.dayLabel('bn', '2026-12-11', Scheduling, now), 'আগামীকাল · শুক্র, ১১ ডিসে ২০২৬');
  eq(I.relativeDayLabel('bn', '2026-12-13', Scheduling, now), '৩ দিনে');
  eq(I.relativeDayLabel('bn', '2026-12-09', Scheduling, now), 'গতকাল');
});

test('schedule lines: English delegates, Bangla rebuilds with local time words', function () {
  const m = { date: '2026-12-10', time: '14:30', venue: 'Main Ground' };
  const now = new Date('2026-12-10T09:00:00');
  eq(I.scheduleLabel('en', m, Scheduling, now), Scheduling.scheduleLabel(m, now), 'English is the scheduling wording');
  eq(I.scheduleLabel('bn', m, Scheduling, now), 'আজ · বৃহস্পতি, ১০ ডিসে ২০২৬ · ২:৩০ বিকাল · Main Ground');
  eq(I.scheduleLabel('bn', { date: '2026-12-12' }, Scheduling, now), 'শনি, ১২ ডিসে ২০২৬ · সময় নির্ধারণ বাকি');
  eq(I.scheduleLabel('bn', {}, Scheduling, now), 'তারিখ নির্ধারণ বাকি');
  eq(I.scheduleLabel('bn', { date: '2026-12-10', time: '09:05' }, Scheduling, now).includes('৯:০৫ সকাল'), true, 'morning word');
});

test('countdown wording follows the schedule state in both languages', function () {
  const now = new Date('2026-12-10T09:00:00');
  function label(lang, m) { return I.countdownLabel(lang, Scheduling.scheduleStatus(m, now), m, Scheduling); }
  eq(label('bn', { status: 'live', date: '2026-12-10' }), 'এখন লাইভ');
  eq(label('bn', { status: 'completed', date: '2026-12-10' }), 'সম্পন্ন');
  eq(label('bn', { status: 'upcoming' }), 'তারিখ নির্ধারণ বাকি');
  eq(label('bn', { status: 'upcoming', date: '2026-12-10' }), 'ম্যাচের দিন — আজ');
  eq(label('bn', { status: 'upcoming', date: '2026-12-10', time: '09:45' }), '৪৫ মিনিটে শুরু');
  eq(label('bn', { status: 'upcoming', date: '2026-12-10', time: '11:15' }), '২ ঘণ্টা ১৫ মিনিটে শুরু');
  eq(label('bn', { status: 'upcoming', date: '2026-12-11', time: '14:30' }), 'আগামীকাল · ২:৩০ বিকাল');
  eq(label('bn', { status: 'upcoming', date: '2026-12-13' }), '৩ দিনে');
  eq(label('en', { status: 'upcoming', date: '2026-12-10', time: '09:45' }), 'Starts in 45 minutes');
  eq(label('en', { status: 'upcoming', date: '2026-12-09' }), 'Awaiting start');
});

test('hero countdown wording maps Hub states', function () {
  eq(I.hubCountdownLabel('bn', { state: 'future', days: 2, hours: 3, minutes: 5 }), '২ দিন ৩ ঘণ্টায়');
  eq(I.hubCountdownLabel('bn', { state: 'future', days: 0, hours: 1, minutes: 20 }), '১ ঘণ্টা ২০ মিনিটে');
  eq(I.hubCountdownLabel('bn', { state: 'future', days: 0, hours: 0, minutes: 9 }), '৯ মিনিটে');
  eq(I.hubCountdownLabel('bn', { state: 'future', days: 1, hours: null }), 'আগামীকাল');
  eq(I.hubCountdownLabel('bn', { state: 'today', days: 0, hours: null }), 'ম্যাচের দিন — আজ');
  eq(I.hubCountdownLabel('en', { state: 'future', days: 3, hours: null }), 'in 3 days');
});

test('scorer pad speaks Bangla while hooks and numerals stay identical', function () {
  const settings = { boundaryFourRuns: 4, boundarySixRuns: 6, extrasEnabled: { byes: true, legByes: true, overthrows: true } };
  const bn = Pad.padHTML(settings, 'standard', I.padLabels('bn'));
  ok(bn.includes('>উইকেট</button>'), 'Bangla WICKET');
  ok(bn.includes('aria-label="ডট বল, রান নেই"'), 'Bangla dot aria');
  ok(bn.includes('aria-label="ব্যাট থেকে রান"'), 'Bangla runs group');
  ok(bn.includes('>ওয়াইড</button>') && bn.includes('>নো-বল</button>') && bn.includes('>লেগ-বাই</button>'), 'Bangla extras');
  ok(bn.includes('data-runs="6"') && bn.includes('id="btn-wicket"') && bn.includes('data-extra="wide"'), 'hooks intact');
  const en = Pad.padHTML(settings, 'standard', I.padLabels('en'));
  ok(en.includes('>WICKET</button>') && en.includes('aria-label="Dot ball, no run"'), 'English pad unchanged');
  eq(Pad.padHTML(settings, 'standard'), en, 'no labels = English default');
  const tog = Pad.toggleHTML('big', I.padLabels('bn'));
  ok(tog.includes('বড় বোতাম: চালু'), 'Bangla pad toggle');
  deepEq(Pad.runButtons(settings, I.padLabels('bn')).map(b => b.runs), [0, 1, 2, 3, 4, 6], 'run order unchanged');
});

test('header toggle names the other language; html attrs carry lang + title', function () {
  const en = I.toggleHTML('en');
  ok(en.includes('id="btn-lang-toggle"') && en.includes('>বাংলা</button>') && en.includes('lang="bn"'), 'English UI offers বাংলা');
  ok(en.includes('aria-label="Switch language to Bangla"'), 'switch label');
  const bn = I.toggleHTML('bn');
  ok(bn.includes('>English</button>') && bn.includes('lang="en"'), 'Bangla UI offers English');
  const a = I.htmlAttrs('bn');
  eq(a.lang, 'bn'); eq(a.dir, 'ltr'); ok(a.title.includes('ক্রিকেট'), 'Bangla title');
  eq(I.htmlAttrs('en').lang, 'en');
  eq(I.htmlAttrs('junk').lang, 'en', 'unknown language attrs fall back');
});

test('UI wiring: script order, toggle, lang attrs, main views through T()', function () {
  const i18nIdx = indexHtml.indexOf('js/i18n.js');
  const appIdx = indexHtml.indexOf('js/app.js');
  ok(i18nIdx !== -1 && appIdx !== -1 && i18nIdx < appIdx, 'i18n.js loads before app.js');
  ok(appJs.includes('window.I18n'), 'app binds I18n');
  ok(appJs.includes('I18n.loadLang(langStorage())'), 'session loads the device language');
  ok(appJs.includes('I18n.saveLang(langStorage(), I18n.nextLang(lang))'), 'toggle persists the next language');
  ok(appJs.includes('I18n.toggleHTML(lang)'), 'header toggle rendered');
  ok(appJs.includes("$('#btn-lang-toggle')"), 'toggle wired');
  ok(appJs.includes('document.documentElement.lang = a.lang'), 'html lang stamped');
  ok(appJs.includes('document.title = a.title'), 'document title follows language');
  ok(appJs.includes("T('nav.tournaments')") && appJs.includes("T('home.liveNow')"), 'nav + home translated');
  ok(appJs.includes("T('points.team')") && appJs.includes("T('tabs.fixtures')"), 'points + tabs translated');
  ok(appJs.includes("T('match.batting')") && appJs.includes("T('match.ball')"), 'scorecard + scoring translated');
  ok(appJs.includes('I18n.scheduleLabel(lang, m, Scheduling)'), 'schedule lines localized');
  ok(appJs.includes('I18n.countdownLabel(lang, cd, m, Scheduling)'), 'countdowns localized');
  ok(appJs.includes('ScorerPad.padHTML(settings, padMode, I18n ? I18n.padLabels(lang) : null)'), 'pad localized');
  ok(css.includes('html[lang="bn"] body'), 'Bangla line-height rule');
  ok(css.includes('.btn-lang'), 'language button style');
  const langCss = css.slice(css.indexOf('Bangla language toggle'));
  ok(!/#[0-9A-Fa-f]{6}/.test(langCss), 'language styles use tokens, no raw hex');
  // Every T('...') key used in app.js exists in the dictionary.
  const used = new Set();
  appJs.replace(/T\('([a-z]+\.[A-Za-z]+)'/g, function (m, k) { used.add(k); return m; });
  ok(used.size >= 60, 'app uses many keys (' + used.size + ')');
  used.forEach(function (k) { ok(I.has('en', k) && I.has('bn', k), 'dictionary has ' + k); });
});

console.log('\ni18n: ' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
