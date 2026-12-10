/*
 * tests/teamcolors.test.js — Node tests for team colours + player
 * avatar initials (v9.20.0, FR-UI-08…10): palette contrast,
 * deterministic distinct assignment with explicit colours winning,
 * legacy teams without a colour, player initials, chart series in
 * team colours, and PDF scorecards carrying colour chips/bars.
 * Run: node tests/teamcolors.test.js   (exit code 0 = all pass)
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
const TC = require(path.join(pub, 'js', 'teamcolors.js'));
const Charts = require(path.join(pub, 'js', 'charts.js'));
const Pdf = require(path.join(pub, 'js', 'pdf.js'));
const Scoring = require(path.join(pub, 'js', 'scoring.js'));
const appJs = fs.readFileSync(path.join(pub, 'js', 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(pub, 'css', 'styles.css'), 'utf8');
const indexHtml = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');

/* --- palette + contrast --- */

test('palette has 12 distinct named colours', function () {
  eq(TC.PALETTE.length, 12);
  const hexes = new Set(TC.PALETTE.map(p => p.hex));
  eq(hexes.size, 12, 'palette hexes not distinct');
  TC.PALETTE.forEach(p => { ok(p.id && p.name && /^#[0-9A-F]{6}$/.test(p.hex), 'bad palette entry ' + JSON.stringify(p)); });
});

test('every palette colour pairs with AA text (white or ink)', function () {
  TC.PALETTE.forEach(p => {
    const t = TC.textOn(p.hex);
    ok(t === '#FFFFFF' || t === TC.INK, p.name + ' text not white/ink');
    ok(TC.contrastRatio(t, p.hex) >= 4.5, p.name + ' contrast ' + TC.contrastRatio(t, p.hex).toFixed(2) + ' < 4.5');
  });
  eq(TC.textOn('#F59E0B'), TC.INK, 'amber should take ink text');
  eq(TC.textOn('#12315E'), '#FFFFFF', 'navy should take white text');
  eq(TC.textOn('not-a-colour'), '#FFFFFF', 'invalid falls back to white');
});

test('normalizeHex accepts #rgb/#rrggbb/bare hex, rejects junk', function () {
  eq(TC.normalizeHex('#abc'), '#AABBCC');
  eq(TC.normalizeHex('12ab34'), '#12AB34');
  eq(TC.normalizeHex('#C2185B'), '#C2185B');
  eq(TC.normalizeHex('red'), null);
  eq(TC.normalizeHex('#12345'), null);
  eq(TC.normalizeHex(''), null);
  eq(TC.normalizeHex(null), null);
  eq(TC.normalizeHex('#GGGGGG'), null);
});

test('resolveColor accepts palette id, name and custom hex', function () {
  eq(TC.resolveColor('teal'), '#0F766E');
  eq(TC.resolveColor('Teal'), '#0F766E');
  eq(TC.resolveColor('#0f766e'), '#0F766E');
  eq(TC.resolveColor('#123456'), '#123456');
  eq(TC.resolveColor('bogus'), null);
  eq(TC.resolveColor(undefined), null);
});

test('softTint lightens toward white and stays valid', function () {
  const t = TC.softTint('#12315E');
  ok(/^#[0-9A-F]{6}$/.test(t), 'tint not hex');
  ok(TC.luminance(t) > TC.luminance('#12315E'), 'tint not lighter');
  eq(TC.softTint('junk'), null);
});

/* --- assignment --- */

test('legacy teams (no colour) get distinct deterministic colours', function () {
  const teams = [
    { id: 't1', name: 'Tigers' }, { id: 't2', name: 'Royals' },
    { id: 't3', name: 'Strikers' }, { id: 't4', name: 'Titans' },
    { id: 't5', name: 'Warriors' }, { id: 't6', name: 'Kings' }
  ];
  const a = TC.assignColors(teams);
  const b = TC.assignColors(teams);
  eq(JSON.stringify(a), JSON.stringify(b), 'assignment not deterministic');
  eq(new Set(Object.values(a)).size, 6, 'legacy teams share a colour');
  Object.values(a).forEach(h => ok(TC.isPaletteColor(h), 'assigned colour not in palette: ' + h));
});

test('explicit colours win and reserve their hex', function () {
  const teams = [
    { id: 't1', name: 'Tigers', color: '#123456' },
    { id: 't2', name: 'Royals', color: 'magenta' },
    { id: 't3', name: 'Strikers' }
  ];
  const a = TC.assignColors(teams);
  eq(a.t1, '#123456');
  eq(a.t2, '#C2185B');
  ok(a.t3 !== '#C2185B' && a.t3 !== '#123456', 'unset team took a reserved colour');
  eq(TC.colorForTeamId(teams, 't1'), '#123456');
  eq(TC.colorForTeamId(teams, 'missing'), TC.fallbackColor('missing'));
});

test('invalid stored colour is treated as unset, never crashes', function () {
  const a = TC.assignColors([{ id: 't1', name: 'Tigers', color: 'banana' }, { id: 't2', name: 'Royals' }]);
  ok(TC.isPaletteColor(a.t1) && TC.isPaletteColor(a.t2), 'invalid colour not replaced');
  ok(a.t1 !== a.t2, 'teams collide after invalid colour');
  eq(TC.explicitColor({ color: 'banana' }), null);
});

test('more teams than palette colours still assigns everyone', function () {
  const teams = Array.from({ length: 15 }, (_, i) => ({ id: 't' + i, name: 'Team ' + i }));
  const a = TC.assignColors(teams);
  eq(Object.keys(a).length, 15);
  Object.values(a).forEach(h => ok(/^#[0-9A-F]{6}$/.test(h), 'bad colour ' + h));
  eq(new Set(Object.values(a).slice(0, 12)).size, 12, 'first 12 not distinct');
});

test('nextUnusedColor picks an unused palette colour for a new team', function () {
  const teams = [{ id: 't1', name: 'Tigers', color: '#12315E' }, { id: 't2', name: 'Royals', color: '#C2185B' }];
  const next = TC.nextUnusedColor(teams, 'Newcomers');
  ok(TC.isPaletteColor(next) && next !== '#12315E' && next !== '#C2185B', 'next colour collides');
  const full = TC.PALETTE.map((p, i) => ({ id: 'f' + i, name: 'Full ' + i, color: p.hex }));
  eq(TC.nextUnusedColor(full, 'Overflow'), TC.fallbackColor('Overflow'));
});

test('pairColors gives two different colours for a rivalry', function () {
  const p = TC.pairColors('Tigers', 'Royals');
  ok(p.a !== p.b, 'pair colours collide');
  eq(TC.pairColors('Tigers', 'Royals').a, p.a, 'pair not deterministic');
  const same = TC.pairColors('Tigers', 'Tigers');
  ok(same.a !== same.b, 'same-name pair collides');
});

test('fallbackColor is stable per name (case/space-insensitive)', function () {
  eq(TC.fallbackColor('Fronture Royals'), TC.fallbackColor('  fronture   royals '));
  ok(TC.isPaletteColor(TC.fallbackColor('Anything')));
});

/* --- player avatars --- */

test('playerInitials: first + last, single names, edge cases', function () {
  eq(TC.playerInitials('Sayem Milad'), 'SM');
  eq(TC.playerInitials('Md Sayem Sobhan Milad'), 'MM');
  eq(TC.playerInitials('Rahim'), 'RA');
  eq(TC.playerInitials('A'), 'A');
  eq(TC.playerInitials(''), '?');
  eq(TC.playerInitials(null), '?');
  eq(TC.playerInitials('  karim   uddin '), 'KU');
  eq(TC.playerInitials("O'Brien Smith"), 'OS');
});

test('avatarForPlayer uses team colour or a stable fallback', function () {
  const a = TC.avatarForPlayer('Sayem Milad', '#C2185B');
  eq(a.initials, 'SM'); eq(a.bg, '#C2185B'); eq(a.text, '#FFFFFF');
  const b = TC.avatarForPlayer('Sayem Milad', null);
  eq(b.bg, TC.fallbackColor('Sayem Milad'));
  ok(TC.contrastRatio(b.text, b.bg) >= 4.5, 'fallback avatar text not AA');
  const c = TC.avatarForPlayer('Rahim', 'junk');
  eq(c.bg, TC.fallbackColor('Rahim'), 'junk colour should fall back');
});

test('avatarForTeam reports explicit vs derived', function () {
  const teams = [{ id: 't1', name: 'Tigers', color: '#0F766E' }, { id: 't2', name: 'Royals' }];
  eq(TC.avatarForTeam(teams[0], teams).explicit, true);
  eq(TC.avatarForTeam(teams[0], teams).bg, '#0F766E');
  eq(TC.avatarForTeam(teams[1], teams).explicit, false);
});

/* --- charts in team colours --- */

const Settings = require(path.join(pub, 'js', 'settings.js'));
function stateWithBalls() {
  const names = { a1: 'A One', a2: 'A Two', a3: 'A Three', b1: 'B One', b2: 'B Two' };
  const settings = Object.assign({}, Settings.DEFAULT_SETTINGS, { oversPerInnings: 20, playersPerTeam: 3 });
  const st = Scoring.createState(Scoring.configForInnings({
    battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: ['a1', 'a2', 'a3'],
    bowlingXI: ['b1', 'b2'], openingStrikerId: 'a1', openingNonStrikerId: 'a2',
    openingBowlerId: 'b1', target: null
  }, settings, names));
  [4, 1, 6, 0, 2, 1].forEach(r => {
    const res = Scoring.applyBall(st, { batRuns: r, extraType: null, extraRuns: 0, wicket: null,
      bowlerId: st.bowlerId, strikerId: st.strikerId, nonStrikerId: st.nonStrikerId });
    if (!res.ok) throw new Error(res.error);
  });
  return st;
}

test('charts wear validated team colours, ignore junk colours', function () {
  const st = stateWithBalls();
  const html = Charts.matchChartsHTML([
    { label: 'Tigers', color: '#0F766E', state: st },
    { label: 'Royals', color: '#C2185B', state: st }
  ], {});
  ok(html.includes('style="fill:#0F766E"'), 'manhattan bars not in team colour');
  ok(html.includes('style="stroke:#C2185B"'), 'worm line not in team colour');
  ok(html.includes('style="background:#0F766E"'), 'legend swatch not in team colour');
  const junk = Charts.matchChartsHTML([
    { label: 'Tigers', color: 'red;}</style><script>', state: st },
    { label: 'Royals', color: null, state: st }
  ], {});
  ok(!junk.includes('script'), 'junk colour leaked into chart HTML');
  ok(!junk.includes('style="fill:'), 'junk colour applied as fill');
  ok(junk.includes('chart-series-1'), 'token fallback classes missing');
});

/* --- PDF scorecards --- */

function pdfModel() {
  const st = stateWithBalls();
  return Pdf.assembleScorecardModel({
    tournamentName: 'Cup', matchTitle: 'Tigers vs Royals',
    teamAName: 'Tigers', teamBName: 'Royals',
    teamAColor: '#0F766E', teamBColor: '#C2185B',
    date: '2026-12-10', venue: 'Ground',
    innings: [{
      battingTeamName: 'Tigers', battingTeamColor: '#0F766E', bowlingTeamColor: '#C2185B',
      summary: Scoring.summary(st), battingCard: Scoring.battingCard(st),
      bowlingCard: Scoring.bowlingCard(st), didNotBat: []
    }],
    playingXIs: [
      { teamName: 'Tigers', color: '#0F766E', players: ['A One', 'A Two'] },
      { teamName: 'Royals', color: '#C2185B', players: ['B One'] }
    ],
    playerNames: { a1: 'A One', a2: 'A Two', b1: 'B One' },
    generatedAt: '10 Dec 2026, 4:00 PM'
  });
}

test('PDF model carries team colours and player initials', function () {
  const m = pdfModel();
  eq(m.teamAColor, '#0F766E'); eq(m.teamBColor, '#C2185B');
  eq(m.innings[0].color, '#0F766E');
  eq(m.innings[0].batting[0].initials, 'AO');
  eq(m.innings[0].batting[0].color, '#0F766E');
  eq(m.innings[0].bowling[0].initials, 'BO');
  eq(m.innings[0].bowling[0].color, '#C2185B');
  eq(Pdf._initials('Md Sayem Sobhan Milad'), 'MM');
  eq(Pdf._teamInitials('Fronture Royals'), 'FR');
  eq(Pdf._textOn('#F59E0B'), '#12233F');
});

test('PDF bytes draw colour chips, bars and initials', function () {
  const bytes = Pdf.buildScorecardPdf(pdfModel());
  const text = Buffer.from(bytes).toString('latin1');
  ok(text.startsWith('%PDF-1.4'), 'not a PDF');
  ok(text.includes(' re f'), 'no filled rect (chips/bars) drawn');
  // teal 0F766E -> rgb01 0.06 0.46 0.43 (rounded to 2dp by fmt)
  ok(text.includes('0.06 0.46 0.43 rg'), 'teal fill missing');
  ok(text.includes('0.76 0.09 0.36 rg'), 'magenta fill missing');
  ok(text.includes('(AO)'), 'batting initials missing');
  ok(text.includes('(BO)'), 'bowling initials missing');
  ok(text.includes('(TIG)'), 'team strip initials missing');
  ok(text.includes('(ROY)'), 'team strip initials missing for Royals');
});

test('legacy PDF model without colours still builds (hero chips use fallback colour)', function () {
  const st = stateWithBalls();
  const m = Pdf.assembleScorecardModel({
    matchTitle: 'Tigers vs Royals', teamAName: 'Tigers', teamBName: 'Royals',
    innings: [{ battingTeamName: 'Tigers', summary: Scoring.summary(st),
      battingCard: Scoring.battingCard(st), bowlingCard: Scoring.bowlingCard(st), didNotBat: [] }],
    generatedAt: '10 Dec 2026, 4:00 PM'
  });
  eq(m.teamAColor, null);
  eq(m.innings[0].batting[0].color, null);
  const text = Buffer.from(Pdf.buildScorecardPdf(m)).toString('latin1');
  ok(text.startsWith('%PDF-1.4') && text.includes('%%EOF'), 'legacy PDF broken');
  ok(text.includes('(AO)'), 'initials chip missing on legacy model');
  ok(text.includes('(TIG)'), 'hero team chip missing on legacy model');
});

/* --- UI wiring --- */

test('teamcolors.js loads before app.js and app uses it', function () {
  const tcIdx = indexHtml.indexOf('js/teamcolors.js');
  const appIdx = indexHtml.indexOf('js/app.js');
  ok(tcIdx !== -1 && tcIdx < appIdx, 'teamcolors.js must load before app.js');
  ok(appJs.includes('window.TeamColors'), 'app.js does not bind TeamColors');
  ['teamAvatar', 'playerAvatarHTML', 'playerCellHTML', 'colorPickerHTML', 'wireColorPicker', 'teamColor']
    .forEach(fn => ok(appJs.includes('function ' + fn), fn + ' missing in app.js'));
  ok(appJs.includes("color: TeamColors.nextUnusedColor(t.teams, name)"), 'new teams get no colour');
  ok(appJs.includes('battingTeamColor: teamColor(t, inn.battingTeamId)'), 'PDF model lacks team colours');
  ok(appJs.includes('color: teamColor(t, inn.battingTeamId)'), 'charts lack team colours');
  ok(appJs.includes("wireColorPicker(body, 'team'"), 'tournament colour picker not wired');
  ok(appJs.includes("wireColorPicker(app, 'sa'"), 'standalone colour picker not wired');
  ok(appJs.includes('delete team.color'), 'Auto reset missing');
  ok(appJs.includes('team.color ? { id: nid, name: team.name, color: team.color }'), 'clone drops team colour');
});

test('avatar + picker styles exist and print keeps colours', function () {
  ['.player-avatar {', '.player-avatar-sm', '.player-avatar-lg', '.player-avatar-xl',
   '.color-swatch', '.color-swatch-sel', '.color-custom input[type=color]', '.team-dot']
    .forEach(sel => ok(css.includes(sel), 'missing CSS ' + sel));
  ok(css.includes('print-color-adjust: exact'), 'avatars would lose colour in print');
  ok(!css.includes('data-theme'), 'theme machinery crept back');
});

console.log('\nteamcolors: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
