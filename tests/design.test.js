/*
 * tests/design.test.js — Node tests for the World Cup hub design
 * language (v9.13.0): navy header + navy-to-maroon gradient hero,
 * magenta accent, dashboard cards, match cards with countdowns,
 * standings form badges, progress stepper and knockout bracket.
 * Pins: no theme picker/switching remnants, hub tokens as the base
 * :root tokens, hub.js computations (initials, form, countdown,
 * progress, bracket), responsive safeguards, light print, and
 * WCAG AA contrast for the palette.
 * Run: node tests/design.test.js   (exit code 0 = all pass)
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

const pub = path.join(__dirname, '..', 'public');
const indexHtml = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(pub, 'css', 'styles.css'), 'utf8');
const appJs = fs.readFileSync(path.join(pub, 'js', 'app.js'), 'utf8');
const Hub = require(path.join(pub, 'js', 'hub.js'));

/* --- No theme machinery (one look only) --- */

test('header has no theme picker and no theme bootstrap', function () {
  ok(!indexHtml.includes('theme-picker') && !indexHtml.includes('data-theme-choice'), 'picker markup present');
  ok(!indexHtml.includes('cricman_theme') && !indexHtml.includes('data-theme'), 'theme bootstrap present');
  ok(!indexHtml.includes('js/theme.js'), 'theme.js still loaded');
  ok(!fs.existsSync(path.join(pub, 'js', 'theme.js')), 'theme.js still exists');
  ok(!appJs.includes('CricTheme'), 'app.js references CricTheme');
  ok(!css.includes('data-theme') && !css.includes('.theme-picker'), 'theme CSS present');
});

test('hub.js loads before app.js and app uses it', function () {
  const hubIdx = indexHtml.indexOf('js/hub.js');
  const appIdx = indexHtml.indexOf('js/app.js');
  ok(hubIdx !== -1 && appIdx !== -1 && hubIdx < appIdx, 'hub.js must load before app.js');
  ok(appJs.includes('window.Hub'), 'app.js does not bind Hub');
  ['hubHeroHTML', 'matchCard', 'formBadgesHTML', 'bracketHTML', 'progressStepperHTML', 'countdownCardHTML']
    .forEach(function (fn) { ok(appJs.includes('function ' + fn), fn + ' missing in app.js'); });
});

/* --- Design tokens --- */

test(':root carries the hub palette and structure tokens', function () {
  const m = css.match(/:root \{([\s\S]*?)\n\}/);
  ok(m, ':root token block not found');
  const block = m[1];
  ['--bg: #EDF1F7', '--card: #FFFFFF', '--ink: #12233F', '--brand: #C2185B',
   '--header-bg: #0A1A33', '--header-text: #FFFFFF', '--header-btn-bg: #C2185B',
   '--hero-gradient: linear-gradient(100deg, #0A1A33', '#7A1233',
   '--radius: 12px', '--radius-lg: 16px', '--num-variant: tabular-nums',
   '--chart-1: #1B4F9C', '--chart-2: #C2185B', '--chart-wicket: #B91C1C',
   '--form-w-bg: #15803D', '--form-l-bg: #B91C1C'].forEach(function (tok) {
    ok(block.includes(tok), 'missing token ' + tok);
  });
  ok(!block.includes('--header-bg: #1E40AF'), 'old blue navbar token still present');
});

test('theme-color meta matches the navy header', function () {
  ok(indexHtml.includes('<meta name="theme-color" content="#0A1A33">'), 'theme-color not navy');
});

test('hub components are styled (hero, stepper, countdown, cards, bracket)', function () {
  ['.hub-hero { background: var(--hero-gradient)', '.stepper', '.step.done .step-dot',
   '.countdown-digits', '.match-card', '.team-avatar', '.form-badge.form-w',
   '.bracket-match', '.dashboard-grid', '.section-head', '.main-nav a.nav-active',
   'border-bottom-color: var(--brand)'].forEach(function (sel) {
    ok(css.includes(sel), 'missing CSS ' + sel);
  });
});

test('logo is the hub mark (navy C, magenta handle)', function () {
  const logo = fs.readFileSync(path.join(pub, 'logo.svg'), 'utf8');
  ok(logo.includes('cm-ink') && logo.includes('#0A1A33') && logo.includes('#C2185B'), 'logo not recolored to hub palette');
  ok(appJs.includes("function logoSrc() { return 'logo.svg'; }"), 'logoSrc changed');
});

test('responsive safeguards: fluid grids, scrollable tables, mobile tweaks', function () {
  ok(css.includes('grid-template-columns: minmax(0, 1fr)'), 'fluid grid columns missing');
  ok(css.includes('.table-wrap { overflow-x: auto; }'), 'tables must scroll inside their wrap');
  ok(css.includes('@media (max-width: 420px)'), 'small-phone rules missing');
  ok(css.includes('.score-pad { display: grid; grid-template-columns: repeat(3, 1fr)'), 'scoring pad grid changed');
  ok(css.includes('min-height: 4.2rem'), 'scoring touch targets shrunk');
});

test('print hides header and hero, keeps a light scorecard', function () {
  const printIdx = css.indexOf('@media print');
  ok(printIdx !== -1, 'print block missing');
  const printCss = css.slice(printIdx);
  ok(printCss.includes('.site-header') && printCss.includes('.hub-hero'), 'print does not hide header/hero');
  ok(printCss.includes('background: #fff'), 'print body is not white');
});

/* --- Hub computations --- */

test('teamInitials builds avatar codes', function () {
  eq(Hub.teamInitials('Dev'), 'DEV');
  eq(Hub.teamInitials('Fronture Royals'), 'FR');
  eq(Hub.teamInitials('Sri Lanka A'), 'SLA');
  eq(Hub.teamInitials(''), 'TBD');
  eq(Hub.teamInitials(null), 'TBD');
});

function cm(id, date, a, b, result, extra) {
  return Object.assign({ id: id, date: date, createdAt: date + 'T00:00:00Z', teamAId: a, teamBId: b,
    status: 'completed', result: result }, extra || {});
}

test('formForTeam returns last five results oldest to newest', function () {
  const matches = [
    cm('m1', '2026-12-01', 'A', 'B', { type: 'win', winnerTeamId: 'A' }),
    cm('m2', '2026-12-02', 'B', 'A', { type: 'win', winnerTeamId: 'B' }),
    cm('m3', '2026-12-03', 'A', 'C', { type: 'tie' }),
    cm('m4', '2026-12-04', 'A', 'B', { type: 'nr' }),
    cm('m5', '2026-12-05', 'C', 'A', { type: 'win', winnerTeamId: 'A' }),
    cm('m6', '2026-12-06', 'A', 'B', { type: 'win', winnerTeamId: 'B' }),
    { id: 'm7', date: '2026-12-07', teamAId: 'A', teamBId: 'B', status: 'upcoming', result: null }
  ];
  const form = Hub.formForTeam('A', matches, 5);
  eq(form.map(function (f) { return f.code; }).join(','), 'L,T,NR,W,L', 'form codes');
  eq(form[0].matchId, 'm2', 'oldest of the last five');
  eq(Hub.formForTeam('Z', matches).length, 0, 'unknown team has no form');
});

test('countdown handles date-only matches in whole days', function () {
  const now = new Date('2026-12-10T09:00:00');
  eq(Hub.countdown({ status: 'upcoming', date: '2026-12-10' }, now).label, 'Match day — today');
  eq(Hub.countdown({ status: 'upcoming', date: '2026-12-11' }, now).label, 'Tomorrow');
  eq(Hub.countdown({ status: 'upcoming', date: '2026-12-16' }, now).label, 'in 6 days');
  eq(Hub.countdown({ status: 'upcoming', date: '2026-12-09' }, now).state, 'awaiting');
  eq(Hub.countdown({ status: 'upcoming' }, now).label, 'Date to be confirmed');
  eq(Hub.countdown({ status: 'live', date: '2026-12-10' }, now).state, 'live');
});

test('countdown uses exact time when a match time exists', function () {
  const now = new Date('2026-12-10T09:00:00');
  const cd = Hub.countdown({ status: 'upcoming', date: '2026-12-10', time: '11:30' }, now);
  eq(cd.label, 'in 2h 30m');
  eq(cd.hours, 2); eq(cd.minutes, 30);
  eq(Hub.countdown({ status: 'upcoming', date: '2026-12-10', time: '08:00' }, now).state, 'starting');
});

test('nextMatch picks the soonest upcoming match', function () {
  const matches = [
    { id: 'b', status: 'upcoming', date: '2026-12-16' },
    { id: 'a', status: 'upcoming', date: '2026-12-12' },
    { id: 'c', status: 'completed', date: '2026-12-10' }
  ];
  eq(Hub.nextMatch(matches, new Date('2026-12-10T09:00:00')).id, 'a');
  eq(Hub.nextMatch([], new Date()), null);
});

test('progressStages tracks fixtures to completion', function () {
  const t = { status: 'ongoing' };
  let stages = Hub.progressStages(t, []);
  eq(stages[0].state, 'current', 'no fixtures yet');
  const group = [
    cm('g1', '2026-12-16', 'A', 'B', { type: 'win', winnerTeamId: 'A' }),
    { id: 'g2', date: '2026-12-16', teamAId: 'A', teamBId: 'C', status: 'upcoming', result: null }
  ];
  stages = Hub.progressStages(t, group);
  eq(stages[0].state, 'done'); eq(stages[1].state, 'current'); eq(stages[1].detail, '1/2 played');
  const ko = group.concat([
    cm('sf1', '2026-12-16', 'A', 'B', { type: 'win', winnerTeamId: 'A' }, { label: 'Semi-final 1' }),
    { id: 'f1', date: '2026-12-16', teamAId: 'A', teamBId: 'B', status: 'upcoming', result: null, label: 'Final' }
  ]);
  ko[1] = cm('g2', '2026-12-16', 'A', 'C', { type: 'win', winnerTeamId: 'C' });
  stages = Hub.progressStages(t, ko);
  eq(stages[1].state, 'done'); eq(stages[2].state, 'current');
  const done = ko.map(function (m) {
    return m.id === 'f1' ? cm('f1', '2026-12-16', 'A', 'B', { type: 'win', winnerTeamId: 'A' }, { label: 'Final' }) : m;
  });
  stages = Hub.progressStages(t, done);
  ok(stages.every(function (s) { return s.state === 'done'; }), 'all stages done at completion');
  eq(Hub.championTeamId(done), 'A');
});

test('bracketColumns groups knockout rounds in playing order', function () {
  const matches = [
    { id: 'f', label: 'Final (Winner SF1 vs Winner SF2)', status: 'upcoming', date: '2026-12-16' },
    { id: 'sf2', label: 'Semi-final 2 (2nd vs 3rd)', status: 'upcoming', date: '2026-12-16' },
    { id: 'sf1', label: 'Semi-final 1 (1st vs 4th)', status: 'upcoming', date: '2026-12-16' },
    { id: 'g', label: 'Round 1', status: 'upcoming', date: '2026-12-16' }
  ];
  const cols = Hub.bracketColumns(matches);
  eq(cols.map(function (c) { return c.round; }).join(','), 'Semi-finals,Final');
  eq(cols[0].matches.length, 2);
  eq(Hub.bracketColumns([{ id: 'g', label: 'Round 1' }]).length, 0, 'no knockouts, no bracket');
  ok(Hub.isKnockout({ label: 'Semi-final 1' }) && !Hub.isKnockout({ label: 'Round 1' }), 'knockout detection');
});

/* --- WCAG contrast for the hub palette (AA: >= 4.5:1) --- */

function lum(hex) {
  const c = [1, 3, 5].map(function (i) {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function ratio(a, b) {
  const la = lum(a), lb = lum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

test('hub palette meets WCAG AA contrast for text pairs', function () {
  const pairs = [
    ['#12233F', '#EDF1F7', 'ink on page bg'],
    ['#12233F', '#FFFFFF', 'ink on card'],
    ['#52637A', '#EDF1F7', 'muted on page bg'],
    ['#52637A', '#FFFFFF', 'muted on card'],
    ['#52637A', '#F4F7FB', 'muted on th-bg'],
    ['#C2185B', '#FFFFFF', 'magenta link on card'],
    ['#FFFFFF', '#C2185B', 'white on magenta button'],
    ['#FFFFFF', '#AD1457', 'white on magenta hover'],
    ['#FFFFFF', '#0A1A33', 'white on navy header'],
    ['#C7D2E4', '#0A1A33', 'nav muted on navy header'],
    ['#C7D2E4', '#7A1233', 'hero muted on maroon end'],
    ['#FFFFFF', '#7A1233', 'white on maroon hero end'],
    ['#FFFFFF', '#15803D', 'form W badge'],
    ['#FFFFFF', '#B91C1C', 'form L badge / danger'],
    ['#FFFFFF', '#64748B', 'form T badge'],
    ['#334155', '#E2E8F0', 'form NR badge'],
    ['#12315E', '#DCE9FA', 'boundary chip text'],
    ['#880E4F', '#FCE4EC', 'accent soft text'],
    ['#1B4F9C', '#FFFFFF', 'chart series 1 label'],
    ['#C2185B', '#FFFFFF', 'chart series 2 label'],
    ['#B91C1C', '#FFFFFF', 'chart wicket label']
  ];
  pairs.forEach(function (p) {
    const r = ratio(p[0], p[1]);
    ok(r >= 4.5, p[2] + ' contrast ' + r.toFixed(2) + ' < 4.5');
  });
});

console.log('\ndesign: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
