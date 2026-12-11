/*
 * tests/dismissals.test.js — Node tests for js/dismissals.js:
 * dismissal analysis (modes and shares overall, per batter,
 * per batting team, per bowler and fielder; retired hurt kept
 * separate; position bands and innings split; dominant-mode
 * flag) over completed matches, tournament and career scopes.
 * Run: node tests/dismissals.test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const Settings = require('../public/js/settings.js');
const Scoring = require('../public/js/scoring.js');
const Dismissals = require('../public/js/dismissals.js');
const I18n = require('../public/js/i18n.js');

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
  if (actual == null || Math.abs(actual - expected) > 1e-9) {
    throw new Error((msg || '') + ' expected ~' + expected + ' got ' + actual);
  }
}

function mkSettings(over) {
  return Object.assign({}, Settings.DEFAULT_SETTINGS,
    { oversPerInnings: 10, playersPerTeam: 11, squadSize: 11, maxOversPerBowlerMode: 'off' }, over || {});
}
const A11 = [], B11 = [], NAMES = {};
for (let i = 1; i <= 11; i++) {
  A11.push('a' + i); B11.push('b' + i);
  NAMES['a' + i] = 'A' + i; NAMES['b' + i] = 'B' + i;
}
const TEAMS = [{ id: 'A', name: 'Alpha' }, { id: 'B', name: 'Beta' }];
const PLAYERS = A11.map(id => ({ id, name: NAMES[id], teamId: 'A' }))
  .concat(B11.map(id => ({ id, name: NAMES[id], teamId: 'B' })));
const TOURNAMENT = { id: 't1', name: 'Cup', teams: TEAMS, players: PLAYERS };

/*
 * Build an innings from explicit ball specs. Spec:
 * { runs, wicket:'bowled'|'caught'|..., fielder:'b3'|'bowler',
 *   outEnd:'striker'|'nonstriker', returnId:'a2' } — returnId
 * names the incoming batter (retired-hurt return).
 */
function makeInnings(battingTeamId, specs, opts) {
  opts = opts || {};
  const battingOrder = battingTeamId === 'A' ? A11 : B11;
  const bowlingXI = battingTeamId === 'A' ? B11 : A11;
  const bowlers = battingTeamId === 'A' ? ['b1', 'b2'] : ['a1', 'a2'];
  const settings = opts.settings || mkSettings();
  const cfg = { battingTeamId, bowlingTeamId: battingTeamId === 'A' ? 'B' : 'A',
    battingOrder, bowlingXI,
    openingStrikerId: battingOrder[0], openingNonStrikerId: battingOrder[1],
    openingBowlerId: bowlers[0], settings,
    target: opts.target == null ? null : opts.target, playerNames: NAMES };
  const st = Scoring.createState(cfg);
  const stored = [];
  let nextBatter = 2, legal = 0;
  specs.forEach((spec) => {
    const overIdx = Math.floor(legal / 6);
    const b = { batRuns: spec.runs || 0, extraType: null, extraRuns: 0, wicket: null,
      bowlerId: (legal % 6 === 0) ? bowlers[overIdx % 2] : st.bowlerId,
      strikerId: st.strikerId, nonStrikerId: st.nonStrikerId };
    if (st.pendingBatterEnd) {
      const incoming = spec.returnId || battingOrder[nextBatter++];
      if (st.pendingBatterEnd === 'striker') b.strikerId = incoming; else b.nonStrikerId = incoming;
    }
    if (spec.wicket) {
      const outEnd = spec.outEnd || 'striker';
      b.wicket = { type: spec.wicket, outEnd,
        outPlayerId: outEnd === 'nonstriker' ? b.nonStrikerId : b.strikerId,
        fielderId: spec.fielder === 'bowler' ? b.bowlerId : (spec.fielder || null) };
    }
    const r = Scoring.applyBall(st, JSON.parse(JSON.stringify(b)));
    if (!r.ok) throw new Error('ball failed: ' + r.error + ' spec=' + JSON.stringify(spec));
    stored.push(b);
    legal++;
  });
  const meta = { battingTeamId, bowlingTeamId: cfg.bowlingTeamId,
    battingOrder, bowlingXI,
    openingStrikerId: battingOrder[0], openingNonStrikerId: battingOrder[1],
    openingBowlerId: bowlers[0],
    target: opts.target == null ? null : opts.target, balls: stored };
  if (opts.superOver) {
    meta.superOver = true; meta.superOverRound = 1; meta.superOverPart = opts.part || 1;
    meta.oversLimit = 1; meta.maxWickets = 2;
  }
  return { meta, state: st, settings };
}

function makeMatch(id, inn1Specs, inn2Specs, opts) {
  opts = opts || {};
  const inn1 = makeInnings('A', inn1Specs);
  const target = Scoring.summary(inn1.state).runs + 1;
  const inn2 = makeInnings('B', inn2Specs, { target });
  const innings = [inn1.meta, inn2.meta];
  if (opts.superOver) {
    const so = makeInnings('B', [{ wicket: 'bowled' }, { runs: 6 }, { runs: 4 }], { superOver: true, part: 1 });
    innings.push(so.meta);
  }
  const result = Scoring.computeResult(
    Scoring.summary(inn1.state), Scoring.summary(inn2.state), {
      team1Id: 'A', team2Id: 'B', team1Name: 'Alpha', team2Name: 'Beta',
      maxWickets: Scoring.maxWicketsOf(inn2.state), target, revised: false
    });
  const match = { id, tournamentId: 't1', teamAId: 'A', teamBId: 'B',
    date: opts.date || '2026-12-01', createdAt: opts.date || '2026-12-01',
    status: opts.status || 'completed', label: '',
    battingFirstTeamId: 'A', playingXI: { A: A11, B: B11 }, result };
  return { match, score: { innings } };
}

// Match 1, innings 1 (Alpha batting, b1/b2 bowling):
//  a1: 4 then bowled b1 (4 runs, 2 balls)
//  a3: caught b3 b b1 (duck)
//  a4: lbw b1 (duck)
//  over 2 (b2): a5 run out at the non-striker end (fielder b4),
//  a2 stumped b5 b b2 (2 runs off 1 earlier? a2 faces first ball of over 2
//  after the run-out ball — see specs), a6 caught & bowled b2.
const M1_INN1 = [
  { runs: 4 },                       // a1
  { wicket: 'bowled' },              // a1 out (4 off 2)
  { wicket: 'caught', fielder: 'b3' }, // a3 out (0)
  { wicket: 'lbw' },                 // a4 out (0)
  { runs: 4 }, { runs: 4 },          // a5 boundaries, over 1 ends (14/3)
  { wicket: 'runout', outEnd: 'nonstriker', fielder: 'b4' }, // a5 (non-striker) out
  { runs: 2 },                       // a2
  { wicket: 'stumped', fielder: 'b5' }, // a2 out (2 off 2)
  { wicket: 'caught', fielder: 'bowler' }, // a6 c&b b2 (0)
  {}, {}
];
// Match 1, innings 2 (Beta batting): b1 hit wicket, b2 retired
// hurt, returns after b3 is bowled, then is bowled himself.
const M1_INN2 = [
  { runs: 6 },                       // b1
  { wicket: 'hitwicket' },           // b1 out (6 off 2)
  { runs: 1 },                       // b3 single (b2 to strike)
  { wicket: 'retiredhurt' },         // b2 retires hurt (0)
  {},                                // b4 dot
  {},                                // over 1 ends
  { wicket: 'bowled' },              // b3 bowled a2 (1)
  { returnId: 'b2' },                // b2 returns, dot
  { wicket: 'bowled' },              // b2 bowled a2 (0)
  {}, {}, {}
];

function mainSet() {
  return [makeMatch('m1', M1_INN1, M1_INN2, { superOver: true })];
}
function tournamentDismissals(list) {
  const matches = list.map(x => x.match);
  const scores = {};
  list.forEach(x => { scores[x.match.id] = x.score; });
  return Dismissals.tournamentDismissals(TOURNAMENT, matches, scores, { settings: mkSettings() });
}
function batterOf(r, name) { return r.batters.filter(x => x.name === name)[0]; }
function bowlerOf(r, name) { return r.bowlers.filter(x => x.name === name)[0]; }

test('mode counts, shares and bowler-credited split', () => {
  const r = tournamentDismissals(mainSet());
  // Inn1: bowled, caught, lbw, runout, stumped, caught = 6.
  // Inn2: hitwicket, bowled, bowled = 3. Super over excluded.
  eq(r.totalDismissals, 9, 'nine dismissals, super over excluded');
  eq(r.byType.bowled, 3, 'three bowled');
  eq(r.byType.caught, 2, 'two caught');
  eq(r.byType.lbw, 1, 'one lbw');
  eq(r.byType.runout, 1, 'one run-out');
  eq(r.byType.stumped, 1, 'one stumped');
  eq(r.byType.hitwicket, 1, 'one hit wicket');
  eq(r.byType.other, 0, 'no other');
  eq(r.bowlerCredited, 8, 'all but the run-out credit the bowler');
  near(r.bowlerCreditedShare, 800 / 9, 'bowler-credited share');
  near(r.runoutShare, 100 / 9, 'run-out share');
  near(r.shares.bowled, 300 / 9, 'bowled share');
  eq(r.mainMode.type, 'bowled', 'main mode is bowled (3 of 9)');
  eq(r.completedMatches, 1, 'one completed match');
});

test('retired hurt is separate, and a returning batter counts once', () => {
  const r = tournamentDismissals(mainSet());
  eq(r.retiredHurt, 1, 'one retired-hurt event');
  const b2 = batterOf(r, 'B2');
  eq(b2.dismissals, 1, 'B2 dismissed once (bowled after returning)');
  eq(b2.byType.bowled, 1, 'B2 mode bowled');
  eq(b2.retiredHurt, 1, 'B2 retired-hurt event recorded');
  eq(b2.inns, 1, 'B2 one innings');
});

test('per-batter figures: ducks, average score when out, not-outs', () => {
  const r = tournamentDismissals(mainSet());
  const a1 = batterOf(r, 'A1');
  eq(a1.dismissals, 1, 'A1 out once');
  eq(a1.runsWhenOut, 4, 'A1 dismissed on 4');
  near(a1.avgScoreWhenOut, 4, 'A1 average score when out');
  eq(a1.ducks, 0, 'A1 no duck');
  eq(batterOf(r, 'A3').ducks, 1, 'A3 duck');
  eq(batterOf(r, 'A4').ducks, 1, 'A4 duck');
  eq(batterOf(r, 'A7').ducks, 1, 'A7 duck (c&b)');
  eq(batterOf(r, 'A6').dismissals, 0, 'A6 not out');
  const b4 = batterOf(r, 'B4');
  eq(b4.dismissals, 0, 'B4 never dismissed');
  eq(b4.notOuts, 1, 'B4 one not-out innings');
  ok(r.neverDismissed >= 1, 'never-dismissed batters counted');
  const bowled = r.typeDetail.filter(x => x.type === 'bowled')[0];
  eq(bowled.count, 3, 'bowled detail count');
  near(bowled.avgScore, 5 / 3, 'bowled avg score (4, 1 and 0)');
  const caught = r.typeDetail.filter(x => x.type === 'caught')[0];
  near(caught.avgScore, 0, 'caught avg score (two ducks)');
});

test('per-bowler modes, caught & bowled, fielder involvements', () => {
  const r = tournamentDismissals(mainSet());
  const b1 = bowlerOf(r, 'B1');
  eq(b1.wickets, 3, 'B1 three wickets');
  eq(b1.byType.bowled, 1, 'B1 bowled one');
  eq(b1.byType.caught, 1, 'B1 caught one');
  eq(b1.byType.lbw, 1, 'B1 lbw one');
  const b2 = bowlerOf(r, 'B2');
  eq(b2.wickets, 2, 'B2 two wickets (stumped + c&b), run-out not credited');
  eq(b2.caughtAndBowled, 1, 'B2 one caught & bowled');
  eq(b2.byType.stumped, 1, 'B2 stumped one');
  const f = {};
  r.fielders.forEach(x => { f[x.name] = x; });
  eq(f.B3.catches, 1, 'B3 one catch');
  eq(f.B4.runouts, 1, 'B4 one run-out involvement');
  eq(f.B5.stumpings, 1, 'B5 one stumping');
  eq(f.B2.catches, 1, 'B2 catch is the c&b');
});

test('per-team rows, position bands and innings split', () => {
  const r = tournamentDismissals(mainSet());
  const alpha = r.teams.filter(t => t.name === 'Alpha')[0];
  eq(alpha.dismissals, 6, 'Alpha lost six wickets');
  eq(alpha.innings, 1, 'Alpha one innings');
  near(alpha.runoutShare, 100 / 6, 'Alpha run-out share');
  near(alpha.bowlerCreditedShare, 500 / 6, 'Alpha bowler-credited share');
  near(alpha.dismissalsPerInnings, 6, 'Alpha dismissals per innings');
  const beta = r.teams.filter(t => t.name === 'Beta')[0];
  eq(beta.dismissals, 3, 'Beta lost three wickets');
  eq(r.byInnings.first.dismissals, 6, 'six first-innings dismissals');
  eq(r.byInnings.second.dismissals, 3, 'three second-innings dismissals');
  const bands = {};
  r.byPositionBand.forEach(b => { bands[b.id] = b.dismissals; });
  // Openers: A1, A2, B1, B2 = 4. Top/middle (3-5): A3, A4, A5, B3 = 4. Lower-middle: A7 = 1.
  eq(bands.openers, 4, 'openers band');
  eq(bands.topMiddle, 4, 'top/middle band');
  eq(bands.lowerMiddle, 1, 'lower-middle band');
  eq(bands.tail, 0, 'tail band');
});

test('dominant main mode needs 3+ dismissals at 50%+', () => {
  // A1 out caught in three matches and bowled in one.
  const caughtInn = [{ wicket: 'caught', fielder: 'b3' }, {}, {}, {}, {}, {}];
  const bowledInn = [{ wicket: 'bowled' }, {}, {}, {}, {}, {}];
  const quiet = [{}, {}, {}, {}, {}, {}];
  const list = [
    makeMatch('d1', caughtInn, quiet, { date: '2026-12-01' }),
    makeMatch('d2', caughtInn, quiet, { date: '2026-12-02' }),
    makeMatch('d3', caughtInn, quiet, { date: '2026-12-03' }),
    makeMatch('d4', bowledInn, quiet, { date: '2026-12-04' })
  ];
  const r = tournamentDismissals(list);
  const a1 = batterOf(r, 'A1');
  eq(a1.dismissals, 4, 'A1 four dismissals');
  eq(a1.mainMode.type, 'caught', 'A1 main mode caught');
  near(a1.mainMode.share, 75, 'A1 caught share');
  eq(a1.mainMode.dominant, true, 'A1 dominant flag set');
  const a2 = batterOf(r, 'A2');
  eq(a2.mainMode, null, 'never-dismissed batter has no main mode');
  const b1 = bowlerOf(r, 'B1');
  eq(b1.wickets, 4, 'B1 four wickets');
  eq(b1.mainMode.type, 'caught', 'B1 main wicket mode caught');
});

test('live matches and missing scores are excluded', () => {
  const live = makeMatch('live1', M1_INN1, M1_INN2, { status: 'live' });
  const r = tournamentDismissals([live]);
  eq(r.totalDismissals, 0, 'live match contributes nothing');
  eq(r.completedMatches, 0, 'live match not completed');
  eq(Dismissals.tournamentHTML(r, {}), '', 'no HTML without dismissals');
  const done = mainSet()[0];
  const noScore = Dismissals.tournamentDismissals(TOURNAMENT, [done.match], {}, { settings: mkSettings() });
  eq(noScore.totalDismissals, 0, 'missing score contributes nothing');
  eq(noScore.completedMatches, 0, 'missing score not counted');
});

test('career profile: playerDismissals + profileHTML', () => {
  const list = mainSet();
  const sources = [{ id: 't1', name: 'Cup', tournament: TOURNAMENT, matches: list.map(x => x.match) }];
  const scores = { m1: list[0].score };
  const prof = Dismissals.playerDismissals(sources, scores, { settings: mkSettings() }, 'a1');
  ok(prof, 'A1 profile exists');
  eq(prof.batting.dismissals, 1, 'A1 one dismissal');
  eq(prof.batting.byType.bowled, 1, 'A1 bowled');
  ok(prof.bowling && prof.bowling.wickets >= 1, 'A1 took wickets (B1 hit wicket / B2 bowled credit)');
  const html = Dismissals.profileHTML(prof, {});
  has(html, 'How they get out', 'profile batting heading');
  has(html, 'Most often out Bowled', 'profile main-mode line');
  has(html, 'dis-bar', 'profile share bar');
  eq(Dismissals.playerDismissals(sources, scores, { settings: mkSettings() }, 'nobody'), null, 'unknown player null');
  eq(Dismissals.profileHTML(null, {}), '', 'null profile empty HTML');
});

test('tournament HTML: bar, tables, method note, escaping, Bangla', () => {
  const r = tournamentDismissals(mainSet());
  const html = Dismissals.tournamentHTML(r, {
    playerLink: (key, name) => '<a href="#/player/' + key + '">' + name + '</a>'
  });
  has(html, 'dis-bar', 'share bar rendered');
  has(html, 'width:33.3%', 'bowled segment width');
  has(html, 'How wickets fall', 'by-mode heading');
  has(html, 'Dismissals by batting team', 'team heading');
  has(html, 'How each batter gets out', 'batter heading');
  has(html, 'How each bowler takes wickets', 'bowler heading');
  has(html, 'Dismissals by batting position', 'position heading');
  has(html, 'Retired hurt is not a dismissal', 'method note');
  has(html, '#/player/a1', 'player links rendered');
  const bn = Dismissals.tournamentHTML(r, {
    t: (k, v) => I18n.t('bn', k, v),
    num: v => I18n.digits(v, 'bn')
  });
  has(bn, I18n.t('bn', 'dismissal.byMode'), 'Bangla by-mode label');
  has(bn, '৩৩%', 'Bengali digits in share');
  ok(bn.indexOf('How wickets fall') === -1, 'no English label leak in Bangla mode');
  has(bn, 'Alpha', 'team name untranslated');
});

test('empty and junk input are safe', () => {
  const empty = Dismissals.computeDismissals([], {}, {});
  eq(empty.totalDismissals, 0, 'no dismissals');
  eq(Dismissals.tournamentHTML(empty, {}), '', 'empty HTML');
  const junk = Dismissals.computeDismissals(null, null, null);
  eq(junk.totalDismissals, 0, 'junk safe');
  eq(junk.batters.length, 0, 'junk batters empty');
});

test('UI wiring: script order, Stats + profile hooks, i18n parity, token-only styles', () => {
  const pub = path.join(__dirname, '..', 'public');
  const indexHtml = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(pub, 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(pub, 'css', 'styles.css'), 'utf8');
  ok(indexHtml.indexOf('js/dismissals.js') > indexHtml.indexOf('js/venueinsights.js'), 'script after venueinsights');
  ok(indexHtml.indexOf('js/dismissals.js') < indexHtml.indexOf('js/app.js'), 'script before app');
  has(appJs, 'Dismissals.tournamentDismissals', 'Stats computes dismissals');
  has(appJs, 'Dismissals.tournamentHTML', 'Stats renders dismissal card');
  has(appJs, 'Dismissals.playerDismissals', 'profile computes dismissals');
  has(appJs, 'Dismissals.profileHTML', 'profile renders dismissal card');
  has(appJs, "T('dismissal.title')", 'Stats card title key');
  has(appJs, "T('dismissal.profileTitle')", 'profile card title key');
  has(appJs, "ic('target')", 'target icon used on cards');
  ['dismissal.title', 'dismissal.byMode', 'dismissal.byTeam', 'dismissal.byBatter',
   'dismissal.byBowler', 'dismissal.bowled', 'dismissal.caught', 'dismissal.lbw',
   'dismissal.runout', 'dismissal.stumped', 'dismissal.hitwicket', 'dismissal.other',
   'dismissal.methodNote', 'dismissal.empty', 'dismissal.profileTitle',
   'dismissal.profileMain', 'dismissal.profileBowlMain', 'dismissal.neverDismissed',
   'dismissal.bandOpeners', 'dismissal.bandTail'].forEach(k => {
    ok(I18n.STRINGS.en[k], 'en key ' + k);
    ok(I18n.STRINGS.bn[k], 'bn key ' + k);
  });
  // Every dismissal key in English exists in Bangla with matching placeholders.
  Object.keys(I18n.STRINGS.en).filter(k => k.indexOf('dismissal.') === 0).forEach(k => {
    ok(I18n.STRINGS.bn[k], 'bn parity ' + k);
    const ph = s => (String(s).match(/\{[a-zA-Z]+\}/g) || []).sort().join(',');
    eq(ph(I18n.STRINGS.bn[k]), ph(I18n.STRINGS.en[k]), 'placeholder parity ' + k);
  });
  const srs = fs.readFileSync(path.join(__dirname, '..', 'docs/SRS.md'), 'utf8');
  has(srs, 'FR-STA-45', 'SRS dismissal requirement');
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  eq(pkg.version, '9.42.0', 'package version bumped');
  const blockStart = css.indexOf('/* dismissal analysis');
  ok(blockStart !== -1, 'dismissal CSS block present');
  const block = css.slice(blockStart, blockStart + 2500);
  ok(!/#[0-9A-Fa-f]{6}/.test(block), 'dismissal styles are token-only (no raw hex)');
  has(block, 'print-color-adjust', 'share bar prints in colour');
  has(css, '--dis-bowled', 'dismissal colour tokens defined');
});

console.log('\ndismissals: ' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
