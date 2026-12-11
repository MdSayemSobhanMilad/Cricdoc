/*
 * tests/tournamentsummary.test.js — Node tests for
 * js/tournamentsummary.js + the tournament summary PDF in
 * js/pdf.js (FR-PDF-11…13): real summary PDFs built from seeded
 * tournament fixtures — a completed tournament with a final, an
 * in-progress (provisional) tournament, a tournament with no
 * matches played, a grouped tournament, a pure league, and
 * Bangla team/player names.
 * Run: node tests/tournamentsummary.test.js
 */
'use strict';

const Settings = require('../public/js/settings.js');
const Scoring = require('../public/js/scoring.js');
const TournamentSummary = require('../public/js/tournamentsummary.js');
const Pdf = require('../public/js/pdf.js');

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

function latin1(bytes) { return Buffer.from(bytes).toString('latin1'); }
function assertXrefValid(bytes) {
  const s = latin1(bytes);
  const xrefAt = s.lastIndexOf('\nxref\n');
  ok(xrefAt !== -1, 'xref table present');
  const lines = s.slice(xrefAt + 1).split('\n');
  eq(lines[0], 'xref', 'xref keyword');
  const count = Number(lines[1].split(' ')[1]);
  ok(count >= 2, 'xref count sane');
  for (let n = 1; n < count; n++) {
    const off = Number(lines[2 + n].slice(0, 10));
    eq(s.slice(off, off + String(n).length + 6), n + ' 0 obj', 'object ' + n + ' at xref offset');
  }
  const sx = s.match(/startxref\n(\d+)\n%%EOF/);
  ok(sx, 'startxref + EOF present');
  eq(Number(sx[1]), xrefAt + 1, 'startxref points at xref');
}
function assertValidPdf(bytes) {
  const s = latin1(bytes);
  ok(s.startsWith('%PDF-1.4'), 'starts with %PDF-1.4');
  ok(s.trimEnd().endsWith('%%EOF'), 'ends with %%EOF');
  assertXrefValid(bytes);
  ok(bytes.length > 1500, 'non-trivial size, got ' + bytes.length);
  return s;
}
function assertSections(s) {
  ['Points table', 'Results summary', 'Awards', 'Top stats', 'Top batters',
    'Top bowlers', 'MVP leaderboard', 'Tournament records', 'Team of the Tournament',
    'Page 1 of '].forEach(marker => has(s, marker, 'section marker: ' + marker));
}

/* Fixtures follow tests/awards.test.js: two 5-a-side teams, 2-over
 * innings, real ball-by-ball scores replayed by the aggregates. */
function mkSettings(over) {
  return Object.assign({}, Settings.DEFAULT_SETTINGS,
    { oversPerInnings: 2, playersPerTeam: 5, squadSize: 5 }, over || {});
}
function namesFor(ids, map) {
  const out = {};
  ids.forEach(id => { out[id] = map && map[id] ? map[id] : id.toUpperCase(); });
  return out;
}
const A5 = ['a1', 'a2', 'a3', 'a4', 'a5'], B5 = ['b1', 'b2', 'b3', 'b4', 'b5'];
const ALL_IDS = A5.concat(B5);

function makeInnings(opts) {
  const cfg = { battingTeamId: opts.battingTeamId, bowlingTeamId: opts.bowlingTeamId,
    battingOrder: opts.battingOrder, bowlingXI: opts.bowlingXI,
    openingStrikerId: opts.striker, openingNonStrikerId: opts.nonStriker,
    openingBowlerId: opts.bowler, settings: opts.settings,
    target: opts.target == null ? null : opts.target, playerNames: opts.names };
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
    if (!r.ok) throw new Error('ball failed: ' + r.error + ' spec=' + JSON.stringify(spec));
    stored.push(b);
  });
  return { battingTeamId: opts.battingTeamId, bowlingTeamId: opts.bowlingTeamId,
    battingOrder: opts.battingOrder, bowlingXI: opts.bowlingXI,
    openingStrikerId: opts.striker, openingNonStrikerId: opts.nonStriker,
    openingBowlerId: opts.bowler, target: opts.target == null ? null : opts.target, balls: stored };
}
function mkMatch(id, innings, result, over) {
  return Object.assign({ id, tournamentId: 't1', teamAId: 'A', teamBId: 'B', status: 'completed',
    date: '2026-12-0' + id.slice(1), playingXI: { A: A5.slice(), B: B5.slice() }, result,
    _score: { matchId: id, innings, currentInnings: innings.length - 1, status: 'completed' } }, over || {});
}
function tournamentWith(names, teamNames, tName) {
  return { id: 't1', name: tName || 'Cup', startDate: '2026-12-01', endDate: '2026-12-05',
    teams: [{ id: 'A', name: (teamNames && teamNames.A) || 'Alpha' },
      { id: 'B', name: (teamNames && teamNames.B) || 'Beta' }],
    players: A5.map(id => ({ id, name: names[id], teamId: 'A' }))
      .concat(B5.map(id => ({ id, name: names[id], teamId: 'B' }))) };
}
const NAMES = namesFor(ALL_IDS);
const TOURNAMENT = tournamentWith(NAMES);

/* Match 1: A 52/0 (a1 52 off 12) beat B 1/3 (a5 3 wkts, a2 catch). MoM a1. */
function match1(names, over) {
  const settings = mkSettings();
  const inn1 = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings, names, balls: [
      { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 6 }, { batRuns: 1 },
      { batRuns: 6, nextBowler: 'b4' }, { batRuns: 6 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 5 }
    ] });
  const inn2 = makeInnings({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B5, bowlingXI: A5,
    striker: 'b1', nonStriker: 'b2', bowler: 'a5', settings, names, target: 53, balls: [
      { wicket: { type: 'bowled' } },
      { wicket: { type: 'caught', fielderId: 'a2' }, incoming: 'b3' },
      { wicket: { type: 'lbw' }, incoming: 'b4' },
      { batRuns: 1, incoming: 'b5' }, { batRuns: 0 }, { batRuns: 0 },
      { batRuns: 0, nextBowler: 'a4' }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }
    ] });
  return mkMatch('m1', [inn1, inn2],
    { type: 'win', winnerTeamId: 'A', loserTeamId: 'B', marginType: 'runs', margin: 51,
      text: 'Alpha won by 51 runs', mom: { playerId: 'a1', points: 110, auto: true } }, over);
}
/* Match 2: B 30/0 (b1 30), A chase 31 (a1 31 off 6). MoM a1. */
function match2(names, over) {
  const settings = mkSettings();
  const inn1 = makeInnings({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B5, bowlingXI: A5,
    striker: 'b1', nonStriker: 'b2', bowler: 'a5', settings, names, balls: [
      { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 1 },
      { batRuns: 6, nextBowler: 'a4' }, { batRuns: 3 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }
    ] });
  const inn2 = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings, names, target: 31, balls: [
      { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 1 }
    ] });
  return mkMatch('m2', [inn1, inn2],
    { type: 'win', winnerTeamId: 'A', loserTeamId: 'B', marginType: 'wickets', margin: 4,
      text: 'Alpha won by 4 wickets', mom: { playerId: 'a1', points: 56, auto: false } }, over);
}
function finalMatch() {
  const fin = match2(NAMES, { id: 'm3', label: 'Final', date: '2026-12-05', venue: 'Dhaka Turf' });
  fin.result = { type: 'win', winnerTeamId: 'B', loserTeamId: 'A', marginType: 'runs', margin: 9,
    text: 'Beta won by 9 runs', mom: { playerId: 'b1', points: 60, auto: true } };
  return fin;
}
function summaryOf(tournament, matches) {
  const scores = {};
  matches.forEach(m => { if (m._score) scores[m.id] = m._score; });
  return TournamentSummary.buildSummaryModel(tournament, matches, scores,
    { settings: mkSettings(), generatedAt: '11 Dec 2026, 6:30 PM' });
}
function pdfOf(tournament, matches) {
  const model = summaryOf(tournament, matches);
  return { model, bytes: Pdf.buildTournamentSummaryPdf(model) };
}

test('completed tournament with a final: champion, sections, records in a valid PDF', () => {
  const { model, bytes } = pdfOf(TOURNAMENT, [match1(NAMES), match2(NAMES), finalMatch()]);
  eq(model.allCompleted, true, 'all completed');
  eq(model.provisional, false, 'not provisional');
  eq(model.champion.name, 'Beta', 'final winner is champion');
  eq(model.champion.basis, 'final', 'champion basis');
  eq(model.runnerUp.name, 'Alpha', 'runner-up');
  eq(model.knockoutLines.length, 1, 'one knockout line');
  eq(model.knockoutLines[0].round, 'Final', 'final round');
  eq(model.topBatting[0].name, 'A1', 'top batter');
  eq(model.topBatting[0].runs, 114, 'top batter runs (52+31+31)');
  eq(model.topBowling[0].name, 'A5', 'top bowler');
  eq(model.topBowling[0].wkts, 3, 'top bowler wickets');
  eq(model.topMvp[0].name, 'A1', 'MVP leader');
  const hs = model.records.filter(r => r.title === 'Highest individual score')[0];
  eq(hs.holder, 'A1', 'highest score holder');
  has(hs.figure, '52', 'highest score figure');
  eq(model.teamOfTournament.xi.length, 5, 'team of the tournament sized to format');
  eq(model.teamOfTournament.xi.filter(r => r.isCaptain)[0].name, 'A1', 'captain is MVP leader');
  eq(model.pointsTables.length, 1, 'one points table');
  eq(model.pointsTables[0].rows[0].name, 'Alpha', 'points leader');
  eq(model.pointsTables[0].rows[0].Pts, 4, 'points leader points');

  const s = assertValidPdf(bytes);
  assertSections(s);
  has(s, 'Champion: Beta', 'champion in hero');
  has(s, 'Final summary', 'final summary banner');
  has(s, 'Beta won by 9 runs', 'final result line');
  has(s, 'Player of the Tournament', 'award title');
  has(s, 'Highest individual score', 'record title');
  has(s, 'Generated 11 Dec 2026, 6:30 PM', 'footer stamp');
  ok(s.indexOf('Provisional summary') === -1, 'no provisional banner when finished');
});

test('pure league: league champions, results note explains no knockouts', () => {
  const { model, bytes } = pdfOf(TOURNAMENT, [match1(NAMES), match2(NAMES)]);
  eq(model.champion.name, 'Alpha', 'league champion');
  eq(model.champion.basis, 'league', 'league basis');
  eq(model.knockoutLines.length, 0, 'no knockouts');
  has(model.resultsNote, 'Pure league', 'results note');
  const s = assertValidPdf(bytes);
  has(s, 'Champion: Alpha', 'champion in hero');
  has(s, 'Pure league format', 'league explanation in PDF');
});

test('in-progress tournament: provisional markers, champion pending', () => {
  const upcoming = { id: 'm3', tournamentId: 't1', teamAId: 'A', teamBId: 'B', status: 'upcoming',
    label: 'Final', date: '2026-12-05', playingXI: { A: A5.slice(), B: B5.slice() }, result: null };
  const { model, bytes } = pdfOf(TOURNAMENT, [match1(NAMES), upcoming]);
  eq(model.provisional, true, 'provisional');
  eq(model.champion, null, 'champion pending');
  eq(model.leagueLeader.name, 'Alpha', 'league leader named');
  eq(model.completedMatches, 1, 'completed count');
  eq(model.knockoutLines[0].outcome, 'To be played', 'final still to play');
  const s = assertValidPdf(bytes);
  assertSections(s);
  has(s, 'Provisional summary', 'provisional banner');
  has(s, '1 of 2', 'played/total count');
  has(s, 'League leader so far: Alpha', 'league leader in hero while champion pending');
  has(s, 'To be decided', 'undecided award winner text');
});

test('no matches played: clean explained PDF with the teams listed', () => {
  const { model, bytes } = pdfOf(TOURNAMENT, []);
  eq(model.hasPlayed, false, 'nothing played');
  eq(model.champion, null, 'no champion');
  eq(model.pointsTables[0].rows.length, 2, 'teams listed in points table');
  eq(model.pointsTables[0].rows[0].P, 0, 'zero played');
  eq(model.topBatting.length, 0, 'no batting figures');
  const s = assertValidPdf(bytes);
  assertSections(s);
  has(s, 'No matches played yet', 'explained empty state');
  has(s, 'Alpha', 'team listed');
  has(s, 'No awards yet', 'awards explained');
  has(s, 'No records yet', 'records explained');
  has(s, 'No Team of the Tournament yet', 'team of tournament explained');
});

test('grouped tournament: one points table per group, positions restart', () => {
  const grouped = { id: 't1', name: 'Grouped Cup',
    teams: [{ id: 'A', name: 'Alpha', group: 'Group A' }, { id: 'B', name: 'Beta', group: 'Group A' },
      { id: 'C', name: 'Gamma', group: 'Group B' }, { id: 'D', name: 'Delta', group: 'Group B' }],
    players: [] };
  function resultOnly(id, aId, bId, winnerId, runsA, runsB) {
    return { id, tournamentId: 't1', teamAId: aId, teamBId: bId, status: 'completed',
      date: '2026-12-0' + id.slice(1), playingXI: {}, result: {
        type: 'win', winnerTeamId: winnerId, loserTeamId: winnerId === aId ? bId : aId,
        text: 'won', innings: [
          { teamId: aId, runs: runsA, wickets: 4, legalBalls: 60, allOut: false, oversQuota: 10 },
          { teamId: bId, runs: runsB, wickets: 8, legalBalls: 60, allOut: false, oversQuota: 10 }] } };
  }
  const matches = [resultOnly('m1', 'A', 'B', 'A', 90, 70), resultOnly('m2', 'C', 'D', 'D', 60, 61)];
  const { model, bytes } = pdfOf(grouped, matches);
  eq(model.grouped, true, 'grouped');
  eq(model.pointsTables.length, 2, 'two group tables');
  eq(model.pointsTables[0].title, 'Group A', 'first group');
  eq(model.pointsTables[1].title, 'Group B', 'second group');
  eq(model.pointsTables[0].rows[0].name, 'Alpha', 'group A leader');
  eq(model.pointsTables[0].rows[0].position, 1, 'group A position restarts');
  eq(model.pointsTables[1].rows[0].name, 'Delta', 'group B leader');
  eq(model.pointsTables[1].rows[0].position, 1, 'group B position restarts');
  ok(model.pointsTables[0].rows[0].nrr.indexOf('+') === 0, 'signed NRR from result innings');
  const s = assertValidPdf(bytes);
  has(s, 'Group A', 'group A heading');
  has(s, 'Group B', 'group B heading');
  has(s, 'Highest team total', 'records from result summaries');
});

test('Bangla team and player names: model keeps them, PDF stays valid', () => {
  const bnNames = namesFor(ALL_IDS, { a1: 'রহিম উদ্দিন', a2: 'করিম', a5: 'সাকিব', b1: 'তামিম' });
  const bnTournament = tournamentWith(bnNames, { A: 'লাল দল', B: 'নীল দল' }, 'ঢাকা কাপ');
  const { model, bytes } = pdfOf(bnTournament, [match1(bnNames)]);
  eq(model.tournamentName, 'ঢাকা কাপ', 'model keeps Bangla tournament name');
  eq(model.topBatting[0].name, 'রহিম উদ্দিন', 'model keeps Bangla player name');
  eq(model.pointsTables[0].rows[0].name, 'লাল দল', 'model keeps Bangla team name');
  const s = assertValidPdf(bytes);
  assertSections(s);
  has(s, 'Points table', 'latin section markers survive sanitization');
  eq(Pdf.tournamentSummaryFilename(model), 'tournament-summary.pdf', 'Bangla-only name filename fallback');
});

test('summary filename: slugified tournament name', () => {
  eq(Pdf.tournamentSummaryFilename({ tournamentName: 'Fronture Cup 2026!' }),
    'fronture-cup-2026-summary.pdf', 'slugified filename');
  eq(Pdf.tournamentSummaryFilename({}), 'tournament-summary.pdf', 'empty model filename');
  eq(Pdf.tournamentSummaryFilename(summaryOf(TOURNAMENT, [])), 'cup-summary.pdf', 'from model');
});

test('empty and partial models never crash the PDF builder', () => {
  assertValidPdf(Pdf.buildTournamentSummaryPdf({}));
  assertValidPdf(Pdf.buildTournamentSummaryPdf(null));
  const s = assertValidPdf(Pdf.buildTournamentSummaryPdf({ tournamentName: 'Solo', hasPlayed: true,
    statusLine: 'Provisional summary — 0 of 1 matches played.', provisional: true }));
  has(s, 'Solo', 'tournament name printed');
});

console.log('\ntournamentsummary.test.js: ' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
