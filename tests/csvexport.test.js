/*
 * tests/csvexport.test.js — Node tests for js/csvexport.js: the
 * CSV export pack (FR-SHA-07…10). RFC-4180 quoting (comma /
 * quote / newline / Bangla names), UTF-8 BOM + CRLF, plain
 * numbers with empty undefined averages, not-out HS stars,
 * filename slugging, per-group points sections, header/column
 * agreement with the Stats models built from real scored
 * matches (Scoring replay fixtures, like tests/stats.test.js),
 * fixtures/career/scorecard exports, empty-data guards, and UI
 * wiring (script order, download buttons, i18n parity).
 * Run: node tests/csvexport.test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const Settings = require('../public/js/settings.js');
const Scoring = require('../public/js/scoring.js');
const Points = require('../public/js/points.js');
const Stats = require('../public/js/stats.js');
const Career = require('../public/js/career.js');
const Mvp = require('../public/js/mvp.js');
const Csv = require('../public/js/csvexport.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok - ' + name); }
  catch (e) { failed++; console.log('  FAIL - ' + name + '\n       ' + e.message); }
}
function eq(actual, expected, msg) {
  if (actual !== expected) throw new Error((msg || '') + ' expected ' + JSON.stringify(expected) + ' got ' + JSON.stringify(actual));
}
function ok(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function has(hay, needle, msg) { ok(String(hay).indexOf(needle) !== -1, (msg || '') + ' missing ' + JSON.stringify(needle)); }
function lacks(hay, needle, msg) { ok(String(hay).indexOf(needle) === -1, (msg || '') + ' unexpected ' + JSON.stringify(needle)); }

// Minimal RFC-4180 reader for assertions (handles quoted fields
// with embedded commas, quotes and newlines).
function parseCsv(text) {
  const s = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
  const rows = [];
  let row = [], field = '', inQuotes = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\r') { row.push(field); rows.push(row); row = []; field = ''; if (s[i + 1] === '\n') i++; }
    else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/* ---------- real scored-match fixtures (Scoring replay) ---------- */

function mkSettings(over) {
  return Object.assign({}, Settings.DEFAULT_SETTINGS,
    { oversPerInnings: 2, playersPerTeam: 5, squadSize: 5 }, over || {});
}
// a1's name carries a comma, quotes and Bangla script on purpose:
// every export that prints it must quote it correctly.
const NAMES = { a1: 'করিম, "কিং" রহমান', a2: 'Rahim', a3: 'Sakib', a4: 'Tamim', a5: 'Hasan',
  b1: 'B1', b2: 'B2', b3: 'B3', b4: 'B4', b5: 'B5' };
const A5 = ['a1', 'a2', 'a3', 'a4', 'a5'], B5 = ['b1', 'b2', 'b3', 'b4', 'b5'];

function makeInnings(opts) {
  const cfg = { battingTeamId: opts.battingTeamId, bowlingTeamId: opts.bowlingTeamId,
    battingOrder: opts.battingOrder, bowlingXI: opts.bowlingXI,
    openingStrikerId: opts.striker, openingNonStrikerId: opts.nonStriker,
    openingBowlerId: opts.bowler, settings: opts.settings,
    target: opts.target == null ? null : opts.target, playerNames: NAMES };
  const st = Scoring.createState(cfg);
  const stored = [];
  opts.balls.forEach(spec => {
    const b = { batRuns: spec.batRuns || 0, extraType: spec.extraType || null,
      extraRuns: spec.extraRuns || 0, wicket: null,
      bowlerId: spec.nextBowler || st.bowlerId, strikerId: st.strikerId, nonStrikerId: st.nonStrikerId };
    if (st.pendingBatterEnd === 'striker') b.strikerId = spec.incoming;
    if (st.pendingBatterEnd === 'nonstriker') b.nonStrikerId = spec.incoming;
    if (spec.wicket) {
      const outEnd = spec.wicket.outEnd || 'striker';
      b.wicket = { type: spec.wicket.type, outEnd,
        outPlayerId: outEnd === 'nonstriker' ? b.nonStrikerId : b.strikerId,
        fielderId: spec.wicket.fielderId || null };
    }
    const r = Scoring.applyBall(st, JSON.parse(JSON.stringify(b)));
    if (!r.ok) throw new Error('ball failed: ' + r.error);
    stored.push(b);
  });
  return { battingTeamId: opts.battingTeamId, bowlingTeamId: opts.bowlingTeamId,
    battingOrder: opts.battingOrder, bowlingXI: opts.bowlingXI,
    openingStrikerId: opts.striker, openingNonStrikerId: opts.nonStriker,
    openingBowlerId: opts.bowler, target: opts.target == null ? null : opts.target, balls: stored };
}

// Alpha 52/0 (a1: 52* off 12) beat Beta 1/3 (a5: 3 wkts, a4: maiden).
function scoredMatch() {
  const settings = mkSettings();
  const inn1 = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings, balls: [
      { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 6 }, { batRuns: 1 },
      { batRuns: 6, nextBowler: 'b4' }, { batRuns: 6 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 5 }
    ] });
  const inn2 = makeInnings({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B5, bowlingXI: A5,
    striker: 'b1', nonStriker: 'b2', bowler: 'a5', settings, target: 53, balls: [
      { wicket: { type: 'bowled' } },
      { wicket: { type: 'caught', fielderId: 'a2' }, incoming: 'b3' },
      { wicket: { type: 'lbw' }, incoming: 'b4' },
      { batRuns: 1, incoming: 'b5' }, { batRuns: 0 }, { batRuns: 0 },
      { batRuns: 0, nextBowler: 'a4' }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }
    ] });
  const match = { id: 'm1', tournamentId: 't1', teamAId: 'A', teamBId: 'B', status: 'completed',
    date: '2026-12-01', time: '14:30', venue: 'Main Ground, Dhaka', label: 'Round 1',
    playingXI: { A: A5.slice(), B: B5.slice() },
    result: { type: 'win', winnerTeamId: 'A', text: 'Alpha won by 51 runs',
      mom: { playerId: 'a1', points: 110, auto: true },
      innings: [
        { teamId: 'A', runs: 52, wickets: 0, legalBalls: 12, allOut: false, oversQuota: 2 },
        { teamId: 'B', runs: 1, wickets: 3, legalBalls: 12, allOut: false, oversQuota: 2 }
      ] } };
  const score = { matchId: 'm1', innings: [inn1, inn2], currentInnings: 1, status: 'completed' };
  return { match, score, settings };
}

const tournament = { id: 't1', name: 'Fronture Cup 2026',
  teams: [{ id: 'A', name: 'Alpha' }, { id: 'B', name: 'Beta' }],
  players: A5.map(id => ({ id, name: NAMES[id], teamId: 'A' }))
    .concat(B5.map(id => ({ id, name: NAMES[id], teamId: 'B' }))) };

/* ---------- primitives ---------- */

test('escapeField: RFC-4180 quoting for comma, quote, newline; plain otherwise', () => {
  eq(Csv.escapeField('Alpha'), 'Alpha');
  eq(Csv.escapeField(''), '');
  eq(Csv.escapeField(null), '');
  eq(Csv.escapeField(42), '42');
  eq(Csv.escapeField('a,b'), '"a,b"');
  eq(Csv.escapeField('say "hi"'), '"say ""hi"""');
  eq(Csv.escapeField('line1\nline2'), '"line1\nline2"');
  eq(Csv.escapeField('line1\r\nline2'), '"line1\r\nline2"');
  eq(Csv.escapeField('করিম রহমান'), 'করিম রহমান', 'Bangla needs no quoting without specials');
  eq(Csv.escapeField('করিম, "কিং"'), '"করিম, ""কিং"""', 'Bangla + comma + quotes');
});

test('toCsv: UTF-8 BOM, CRLF endings, trailing CRLF, round-trips through a parser', () => {
  const csv = Csv.toCsv([['Player', 'Runs'], ['করিম, "কিং" রহমান', '52'], ['Two\nLines', '3']]);
  eq(csv.charCodeAt(0), 0xFEFF, 'starts with BOM');
  ok(csv.indexOf('\r\n') !== -1, 'CRLF present');
  const simple = Csv.toCsv([['a', 'b'], ['c', 'd']]);
  eq(simple.replace(/\r\n/g, '').indexOf('\n'), -1, 'record separators are CRLF, never bare LF');
  eq(simple.replace(/\r\n/g, '').indexOf('\r'), -1, 'no bare CR either');
  ok(csv.endsWith('\r\n'), 'final record terminated');
  const rows = parseCsv(csv);
  eq(rows.length, 3);
  eq(rows[1][0], 'করিম, "কিং" রহমান', 'quoted Bangla name round-trips');
  eq(rows[2][0], 'Two\nLines', 'embedded newline round-trips');
  eq(Csv.toCsv([]), Csv.BOM, 'empty input is BOM only');
});

test('number formatting: plain numbers, undefined averages empty, HS star kept', () => {
  eq(Csv.fmtNum(52.5, 2), '52.50');
  eq(Csv.fmtNum(433.333, 1), '433.3');
  eq(Csv.fmtNum(null), '', 'null average is empty');
  eq(Csv.fmtNum(undefined), '');
  eq(Csv.fmtNum(NaN), '', 'NaN never reaches the file');
  eq(Csv.fmtNum(1234.5, 2), '1234.50', 'no thousands separator');
  eq(Csv.fmtInt(7), '7');
  eq(Csv.fmtInt(null), '');
  eq(Csv.fmtNrr(1.23456), '1.235');
  eq(Csv.fmtNrr(-0.5), '-0.500');
  eq(Csv.fmtNrr(null), '');
  eq(Csv.fmtHs(52, true), '52*', 'not-out star as on screen');
  eq(Csv.fmtHs(52, false), '52');
  eq(Csv.fmtHs(null, false), '');
});

test('filename: slugified tournament + kind + date, shareimage conventions', () => {
  eq(Csv.filename('points-table', 'Fronture Cup 2026!', { now: '2026-12-11T10:00:00' }),
    'fronture-cup-2026-points-table-2026-12-11.csv');
  eq(Csv.filename('batting-stats', '  ', { now: '2026-01-05T10:00:00' }),
    'cricman-batting-stats-2026-01-05.csv', 'empty name falls back');
  eq(Csv.slugify('A--B__C'), 'a-b-c');
  ok(Csv.filename('scorecard', 'করিম কাপ', { now: '2026-12-11T10:00:00' }).endsWith('.csv'));
});

/* ---------- points table ---------- */

const pSettings = { pointsWin: 2, pointsTie: 1, pointsNoResult: 1, tiebreakers: ['nrr', 'headToHead', 'wins'] };
function innS(teamId, runs, wkts, balls) {
  return { teamId, runs, wickets: wkts, legalBalls: balls, allOut: wkts >= 10, oversQuota: 20 };
}
function doneMatch(id, a, b, winner, date) {
  return { id, teamAId: a, teamBId: b, status: 'completed', date,
    createdAt: date + 'T00:00:00Z', updatedAt: date + 'T00:00:00Z',
    result: { type: 'win', winnerTeamId: winner,
      innings: [innS(a, winner === a ? 180 : 120, 5, 120), innS(b, winner === b ? 181 : 121, 6, 120)] } };
}

test('points CSV: header, order, figures and form agree with Points.computePointsTable', () => {
  const t = { id: 't9', name: 'League', teams: [
    { id: 'a', name: 'Alpha Royals' }, { id: 'b', name: 'Beta Strikers' }, { id: 'c', name: 'Gamma XI' }] };
  const matches = [doneMatch('m1', 'a', 'b', 'a', '2026-12-01'),
    doneMatch('m2', 'a', 'c', 'a', '2026-12-02'), doneMatch('m3', 'b', 'c', 'b', '2026-12-03')];
  const out = Csv.pointsCsv(t, matches, pSettings, { now: '2026-12-11T10:00:00' });
  ok(out.hasData, 'has data');
  eq(out.filename, 'league-points-table-2026-12-11.csv');
  const rows = parseCsv(out.csv);
  eq(rows[0].join(','), 'Group,Pos,Team,P,W,L,T,NR,Pts,NRR,Form', 'header');
  const direct = Points.computePointsTable(t.teams, matches, pSettings);
  eq(rows.length, 1 + direct.length);
  direct.forEach((r, i) => {
    const row = rows[i + 1];
    eq(row[0], '', 'single league: group empty');
    eq(row[1], String(r.position));
    eq(row[2], r.name);
    eq(row[3], String(r.P)); eq(row[4], String(r.W)); eq(row[5], String(r.L));
    eq(row[8], String(r.Pts));
    eq(row[9], r.NRR.toFixed(3), 'NRR matches engine');
  });
  eq(rows[1][10], 'W W', 'form oldest to newest');
  eq(rows[3][10], 'L L');
});

test('points CSV: per-group sections with restarting positions', () => {
  const t = { id: 'tg', name: 'Grouped', teams: [
    { id: 'a', name: 'Alpha', group: 'Group A' }, { id: 'b', name: 'Beta', group: 'Group A' },
    { id: 'c', name: 'Gamma', group: 'Group B' }, { id: 'd', name: 'Delta', group: 'Group B' }] };
  const matches = [doneMatch('g1', 'a', 'b', 'b', '2026-12-01'), doneMatch('g2', 'c', 'd', 'c', '2026-12-01')];
  const rows = parseCsv(Csv.pointsCsv(t, matches, pSettings, {}).csv);
  eq(rows.length, 5, 'header + 4 teams');
  eq(rows[1][0], 'Group A'); eq(rows[2][0], 'Group A');
  eq(rows[3][0], 'Group B'); eq(rows[4][0], 'Group B');
  eq(rows[1][2], 'Beta', 'group A winner first');
  eq(rows[1][1], '1'); eq(rows[3][1], '1', 'positions restart per group');
  eq(rows[3][2], 'Gamma');
});

/* ---------- batting / bowling stats ---------- */

test('batting CSV: Stats-tab columns and figures from a real scored match', () => {
  const { match, score } = scoredMatch();
  const stats = Stats.computeTournamentStats(tournament, [match], { m1: score }, { globalSettings: mkSettings() });
  const out = Csv.battingCsv(tournament, stats, { now: '2026-12-11T10:00:00' });
  ok(out.hasData);
  eq(out.filename, 'fronture-cup-2026-batting-stats-2026-12-11.csv');
  const rows = parseCsv(out.csv);
  eq(rows[0].join(','), 'Player,Team,Mat,Inns,NO,Runs,HS,Ave,BF,SR,100s,50s,4s,6s',
    'mirrors the Stats batting table exactly');
  eq(rows.length, 1 + stats.batting.length, 'one row per Stats batting row');
  const top = rows[1];
  eq(top[0], NAMES.a1, 'Bangla name with comma/quotes survives quoting');
  eq(top[1], 'Alpha');
  eq(top[5], '52', 'runs agree with Stats');
  eq(top[6], '52*', 'not-out HS star');
  eq(top[7], '', 'never dismissed: average is an empty field');
  eq(top[8], '12', 'balls faced');
  eq(top[9], (52 * 100 / 12).toFixed(1), 'SR agrees with Stats');
  eq(top[11], '1', 'one fifty');
  eq(top[12], '7', 'fours'); eq(top[13], '3', 'sixes');
  // Every row agrees with the Stats model field by field.
  stats.batting.forEach((r, i) => {
    const row = rows[i + 1];
    eq(row[0], r.name); eq(row[5], String(r.runs));
    eq(row[7], r.ave == null ? '' : r.ave.toFixed(2));
    eq(row[9], r.sr == null ? '' : r.sr.toFixed(1));
  });
  lacks(out.csv, '—', 'no em-dash placeholders in CSV');
  lacks(out.csv, 'NaN', 'no NaN in CSV');
  ok(!/[০-৯]/.test(out.csv), 'Western digits only, even with Bangla names');
});

test('bowling CSV: Stats-tab columns, BBI and rates from a real scored match', () => {
  const { match, score } = scoredMatch();
  const stats = Stats.computeTournamentStats(tournament, [match], { m1: score }, { globalSettings: mkSettings() });
  const out = Csv.bowlingCsv(tournament, stats, {});
  ok(out.hasData);
  const rows = parseCsv(out.csv);
  eq(rows[0].join(','), 'Player,Team,Mat,Inns,Overs,Mdns,Runs,Wkts,BBI,Ave,Econ,SR',
    'mirrors the Stats bowling table exactly');
  eq(rows.length, 1 + stats.bowling.length);
  const hasan = rows.filter(r => r[0] === 'Hasan')[0];
  ok(hasan, 'Hasan row present');
  eq(hasan[4], '1.0', 'overs notation as on screen');
  eq(hasan[7], '3', 'wickets');
  eq(hasan[8], '3/1', 'BBI');
  eq(hasan[9], (1 / 3).toFixed(2), 'bowling average');
  eq(hasan[10], '1.00', 'economy');
  eq(hasan[11], '2.0', 'bowling strike rate');
  const wicketless = rows.filter(r => r[7] === '0')[0];
  if (wicketless) {
    eq(wicketless[9], '', 'no wickets: average empty');
    eq(wicketless[11], '', 'no wickets: SR empty');
  }
  stats.bowling.forEach((r, i) => {
    const row = rows[i + 1];
    eq(row[0], r.name); eq(row[7], String(r.wkts)); eq(row[8], r.bbi || '');
    eq(row[10], r.econ == null ? '' : r.econ.toFixed(2));
  });
});

/* ---------- fixtures & results ---------- */

test('fixtures CSV: schedule order, stage, venue quoting, result and MoM', () => {
  const { match } = scoredMatch();
  const upcoming = { id: 'm2', teamAId: null, teamBId: null, status: 'upcoming',
    date: '2026-12-20', time: '', venue: '', label: 'Final', result: null };
  const out = Csv.fixturesCsv(tournament, [upcoming, match], { now: '2026-12-11T10:00:00' });
  ok(out.hasData);
  eq(out.filename, 'fronture-cup-2026-fixtures-results-2026-12-11.csv');
  const rows = parseCsv(out.csv);
  eq(rows[0].join(','), 'Match,Stage/Group,Date,Time,Venue,Team A,Team B,Result,Man of the Match');
  eq(rows[1][0], 'Alpha vs Beta', 'dated match first');
  eq(rows[1][1], 'Round 1');
  eq(rows[1][2], '2026-12-01');
  eq(rows[1][3], '14:30', '24-hour machine-readable time');
  eq(rows[1][4], 'Main Ground, Dhaka', 'venue comma quoted and round-trips');
  eq(rows[1][7], 'Alpha won by 51 runs');
  eq(rows[1][8], NAMES.a1, 'MoM name');
  eq(rows[2][0], 'TBD vs TBD', 'knockout placeholder teams');
  eq(rows[2][1], 'Final');
  eq(rows[2][7], '', 'unplayed: empty result');
  eq(rows[2][8], '', 'unplayed: empty MoM');
});

/* ---------- career ---------- */

test('career CSV: career.js fields plus summed tournament MVP points', () => {
  const { match, score } = scoredMatch();
  const sources = [{ id: 't1', name: 'Fronture Cup 2026', tournament, matches: [match] }];
  const scores = { m1: score };
  const career = Career.computeCareerStats(sources, scores, { globalSettings: mkSettings() });
  const mvpByKey = Csv.careerMvpByKey(sources, scores, { globalSettings: mkSettings() });
  const mvp = Mvp.computeTournamentMvp(tournament, [match], scores, { globalSettings: mkSettings() });
  const a1Mvp = mvp.rows.filter(r => r.playerId === 'a1')[0];
  eq(mvpByKey[Career.keyForName(NAMES.a1)], a1Mvp.total, 'MVP total agrees with Mvp module');

  const out = Csv.careerCsv(career.players, mvpByKey, { now: '2026-12-11T10:00:00' });
  ok(out.hasData);
  eq(out.filename, 'cricman-players-career-stats-2026-12-11.csv');
  const rows = parseCsv(out.csv);
  eq(rows[0].join(','), 'Player,Teams,Mat,Runs,HS,Ave,SR,50s,100s,Wkts,BBI,Bowl Ave,Econ,Catches,Stumpings,MoM,MVP points');
  eq(rows.length, 1 + career.players.length);
  const karim = rows.filter(r => r[0] === NAMES.a1)[0];
  ok(karim, 'career row for the Bangla-named player');
  eq(karim[1], 'Alpha');
  eq(karim[2], '1', 'matches');
  eq(karim[3], '52', 'career runs');
  eq(karim[4], '52*', 'career HS star');
  eq(karim[5], '', 'never dismissed: empty average');
  eq(karim[15], '1', 'MoM count');
  eq(karim[16], String(a1Mvp.total), 'career MVP points');
  const hasan = rows.filter(r => r[0] === 'Hasan')[0];
  eq(hasan[9], '3', 'career wickets');
  eq(hasan[10], '3/1', 'career BBI');
  const rahim = rows.filter(r => r[0] === 'Rahim')[0];
  eq(rahim[13], '1', 'catches');
  // Single-tournament career agrees with that tournament's Stats tab.
  const stats = Stats.computeTournamentStats(tournament, [match], scores, { globalSettings: mkSettings() });
  eq(karim[3], String(stats.batting[0].runs), 'career runs = Stats runs');
});

/* ---------- match scorecard ---------- */

test('scorecard CSV: batting, bowling and summary blocks mirror the scorecard cards', () => {
  const { match, score, settings } = scoredMatch();
  const innings = score.innings.map(inn => {
    const state = Scoring.replay(Scoring.configForInnings(inn, settings, NAMES), inn.balls || []);
    const batCard = Scoring.battingCard(state);
    const didNotBat = (state.config.battingOrder || [])
      .filter(pid => !batCard.some(b => b.playerId === pid)).map(pid => NAMES[pid]);
    return { battingTeamName: inn.battingTeamId === 'A' ? 'Alpha' : 'Beta',
      bowlingTeamName: inn.bowlingTeamId === 'A' ? 'Alpha' : 'Beta',
      summary: Scoring.summary(state), battingCard: batCard,
      bowlingCard: Scoring.bowlingCard(state), didNotBat };
  });
  const out = Csv.scorecardCsv(tournament, match, innings, { now: '2026-12-11T10:00:00' });
  ok(out.hasData);
  eq(out.filename, 'fronture-cup-2026-alpha-vs-beta-scorecard-2026-12-11.csv');
  const rows = parseCsv(out.csv);
  eq(rows[0].join(','), 'Innings,Batting Team,Batter,Dismissal,R,B,4s,6s,SR');
  const karim = rows.filter(r => r[2] === NAMES.a1)[0];
  ok(karim, 'top scorer row');
  eq(karim[0], '1'); eq(karim[1], 'Alpha');
  eq(karim[3], 'not out');
  eq(karim[4], '52'); eq(karim[5], '12');
  eq(karim[8], (52 * 100 / 12).toFixed(1), 'SR matches the card');
  const caught = rows.filter(r => r[3] === 'c Rahim b Hasan')[0];
  ok(caught, 'dismissal text matches the scorecard');
  const dnb = rows.filter(r => r[3] === 'did not bat');
  ok(dnb.length >= 3, 'did-not-bat rows included');
  eq(dnb[0][4], '', 'did-not-bat figures empty');
  const bowlHead = rows.findIndex(r => r[0] === 'Innings' && r[2] === 'Bowler');
  ok(bowlHead > 0, 'bowling block header');
  const hasan = rows.slice(bowlHead + 1).filter(r => r[2] === 'Hasan')[0];
  eq(hasan[3], '1.0'); eq(hasan[6], '3'); eq(hasan[7], '1.00');
  const sumHead = rows.findIndex(r => r[0] === 'Innings' && r[2] === 'Total');
  ok(sumHead > bowlHead, 'summary block after bowling');
  eq(rows[sumHead + 1][2], '52', 'innings 1 total');
  eq(rows[sumHead + 1][3], '0', 'innings 1 wickets');
  eq(rows[sumHead + 2][2], '1', 'innings 2 total');
  eq(rows[sumHead + 2][3], '3', 'innings 2 wickets');
});

/* ---------- empty-data guards ---------- */

test('empty states: hasData false with header-only files, never a crash', () => {
  const p = Csv.pointsCsv({ name: 'Empty', teams: [] }, [], pSettings, {});
  eq(p.hasData, false, 'no teams: points guard');
  eq(parseCsv(p.csv).length, 1, 'header only');
  eq(Csv.battingCsv(tournament, { batting: [] }, {}).hasData, false);
  eq(Csv.bowlingCsv(tournament, null, {}).hasData, false);
  eq(Csv.fixturesCsv(tournament, [], {}).hasData, false);
  eq(Csv.careerCsv([], {}, {}).hasData, false);
  eq(Csv.scorecardCsv(tournament, { teamAId: 'A', teamBId: 'B' }, [], {}).hasData, false);
  eq(Csv.pointsCsv(null, null, null, {}).hasData, false, 'null inputs safe');
  eq(Csv.careerCsv(null, null, {}).hasData, false);
  // Teams but no matches yet: the table exists (all zeros), so export is allowed.
  eq(Csv.pointsCsv(tournament, [], pSettings, {}).hasData, true);
});

/* ---------- UI wiring ---------- */

const pub = path.join(__dirname, '..', 'public');
const indexHtml = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(pub, 'js', 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(pub, 'css', 'styles.css'), 'utf8');
const I18n = require(path.join(pub, 'js', 'i18n.js'));

test('wiring: script order, download buttons on every surface, hub-token styles', () => {
  const csvAt = indexHtml.indexOf('js/csvexport.js');
  ok(csvAt !== -1, 'csvexport.js loaded');
  ok(csvAt > indexHtml.indexOf('js/shareimage.js'), 'loads after shareimage');
  ok(csvAt < indexHtml.indexOf('js/app.js'), 'loads before app.js');
  ['pointsCsv', 'battingCsv', 'bowlingCsv', 'fixturesCsv', 'careerCsv', 'scorecardCsv', 'careerMvpByKey']
    .forEach(fn => has(appJs, 'CsvExport.' + fn, 'app uses ' + fn));
  has(appJs, 'data-csv="', 'csv buttons carry data-csv hooks');
  has(appJs, "csvButtonHTML('points', 'csv.points'", 'points button');
  has(appJs, "csvButtonHTML('batting', 'csv.batting'", 'batting button');
  has(appJs, "csvButtonHTML('bowling', 'csv.bowling'", 'bowling button');
  has(appJs, "csvButtonHTML('fixtures', 'csv.fixtures'", 'fixtures button');
  has(appJs, "csvButtonHTML('career', 'csv.career'", 'career button');
  has(appJs, 'btn-csv-scorecard', 'scorecard button');
  has(appJs, 'text/csv', 'CSV blob download');
  has(css, '.csv-actions', 'csv button row styled');
});

test('i18n: csv labels exist in English and Bangla with parity', () => {
  const keys = ['csv.points', 'csv.batting', 'csv.bowling', 'csv.fixtures',
    'csv.career', 'csv.scorecard', 'csv.downloaded', 'csv.noData'];
  keys.forEach(k => {
    ok(I18n.t('en', k) && I18n.t('en', k) !== k, 'en ' + k);
    ok(I18n.t('bn', k) && I18n.t('bn', k) !== k, 'bn ' + k);
    ok(appJs.indexOf("T('" + k + "')") !== -1 || appJs.indexOf("'" + k + "'") !== -1,
      'app renders ' + k);
  });
});

test('zero emoji: the new module and its UI hooks carry no pictographs', () => {
  const src = fs.readFileSync(path.join(pub, 'js', 'csvexport.js'), 'utf8');
  ok(!/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(src), 'no emoji in csvexport.js');
  const hooks = appJs.match(/csv[^\n]{0,200}/gi) || [];
  ok(hooks.length > 0, 'csv hooks found');
  hooks.forEach(h => ok(!/[\u{1F000}-\u{1FAFF}]/u.test(h), 'no emoji in hook: ' + h.slice(0, 60)));
});

console.log('\ncsvexport.test.js: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
