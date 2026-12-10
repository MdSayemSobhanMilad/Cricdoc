/*
 * tests/pdf.test.js — Node tests for js/pdf.js: hand-written PDF 1.4
 * writer (structure, xref offsets, pagination, WinAnsi sanitization),
 * scorecard model assembly, and filename generation.
 * Run: node tests/pdf.test.js   (exit code 0 = all pass)
 */
'use strict';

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
    const entry = lines[2 + n]; // lines[2] is the free entry for object 0
    const off = Number(entry.slice(0, 10));
    eq(s.slice(off, off + String(n).length + 6), n + ' 0 obj', 'object ' + n + ' at xref offset');
  }
  const sx = s.match(/startxref\n(\d+)\n%%EOF/);
  ok(sx, 'startxref + EOF present');
  eq(Number(sx[1]), xrefAt + 1, 'startxref points at xref');
}
function pageCount(bytes) {
  return (latin1(bytes).match(/\/Type \/Page[^s]/g) || []).length;
}

function sampleSummary(over) {
  return Object.assign({
    runs: 186, wickets: 7, overs: '20.0', crr: 9.3, target: null,
    extras: { total: 12, wides: { count: 3, runs: 5 }, noballs: { count: 2, runs: 2 },
      byes: { count: 2, runs: 3 }, legbyes: { count: 1, runs: 2 }, overthrows: { count: 0, runs: 0 } },
    fallOfWickets: [
      { wicket: 1, score: 12, overs: '1.3', playerId: 'a1' },
      { wicket: 2, score: 54, overs: '6.2', playerId: 'a2' }
    ],
    inningsEnded: true, runsNeeded: null, ballsRemaining: null
  }, over || {});
}
function sampleModel() {
  return Pdf.assembleScorecardModel({
    tournamentName: 'Fronture Short Pitch Cricket Tournament Season 2',
    matchTitle: 'Red Tigers vs Blue Sharks',
    teamAName: 'Red Tigers', teamBName: 'Blue Sharks',
    venue: 'Dhaka Turf', date: '2026-12-16', status: 'completed',
    resultText: 'Red Tigers won by 34 runs',
    mom: { name: 'A. Rahman', teamName: 'Red Tigers', points: 112, auto: true },
    playerNames: { a1: 'A. Rahman', a2: 'B. Karim' },
    generatedAt: '7 Dec 2026, 1:47 AM',
    innings: [
      { battingTeamName: 'Red Tigers', summary: sampleSummary(),
        battingCard: [
          { name: 'A. Rahman', dismissal: 'c B1 b B2', runs: 72, balls: 41, fours: 8, sixes: 3, strikeRate: 175.6, out: true },
          { name: 'B. Karim', dismissal: 'b B3', runs: 18, balls: 12, fours: 2, sixes: 0, strikeRate: 150.0, out: true },
          { name: 'C. Das', dismissal: 'not out', runs: 44, balls: 20, fours: 4, sixes: 2, strikeRate: 220.0, out: false }
        ],
        bowlingCard: [
          { name: 'B2', overs: '4.0', maidens: 0, runs: 38, wickets: 2, economy: 9.5 },
          { name: 'B3', overs: '4.0', maidens: 1, runs: 29, wickets: 3, economy: 7.25 }
        ],
        didNotBat: ['D. Sen', 'E. Roy'] },
      { battingTeamName: 'Blue Sharks',
        summary: sampleSummary({ runs: 152, wickets: 9, overs: '20.0', target: 187, crr: 7.6,
          fallOfWickets: [{ wicket: 1, score: 9, overs: '0.5', playerName: 'B1' }] }),
        battingCard: [
          { name: 'B1', dismissal: 'lbw b A2', runs: 9, balls: 5, fours: 1, sixes: 0, strikeRate: 180.0, out: true }
        ],
        bowlingCard: [
          { name: 'A2', overs: '4.0', maidens: 0, runs: 31, wickets: 4, economy: 7.75 }
        ],
        didNotBat: [] }
    ]
  });
}

test('pdf structure: header, EOF, valid xref offsets', () => {
  const bytes = Pdf.buildScorecardPdf(sampleModel());
  const s = latin1(bytes);
  ok(s.startsWith('%PDF-1.4'), 'starts with %PDF-1.4');
  ok(s.trimEnd().endsWith('%%EOF'), 'ends with %%EOF');
  assertXrefValid(bytes);
  ok(bytes.length > 1500, 'non-trivial size, got ' + bytes.length);
});

test('pdf content: title, batter, MoM line, footer present', () => {
  const s = latin1(Pdf.buildScorecardPdf(sampleModel()));
  ok(s.includes('Red Tigers vs Blue Sharks'), 'match title in content');
  ok(s.includes('A. Rahman'), 'batter name in content');
  ok(s.includes('Man of the Match: A. Rahman \\(Red Tigers\\)'), 'MoM line in content (parens escaped in stream)');
  ok(s.includes('112 pts'), 'MoM points in content');
  ok(s.includes('Page 1 of '), 'footer page count in content');
  ok(s.includes('Generated 7 Dec 2026, 1:47 AM'), 'footer generated stamp');
  ok(s.includes('Fall of wickets: 1-12 \\(A. Rahman, 1.3 ov\\)'), 'FoW line with resolved names');
  ok(s.includes('Did not bat: D. Sen, E. Roy'), 'did-not-bat line');
});

test('model assembly: extras/total/status lines', () => {
  const m = sampleModel();
  eq(m.innings[0].extrasLine, 'Extras: 12 (w 5, nb 2, b 3, lb 2)', 'extras line');
  eq(m.innings[0].totalLine, 'Total: 186/7 (20.0 ov)  ·  CRR 9.30', 'total line');
  eq(m.innings[1].totalLine, 'Total: 152/9 (20.0 ov)  ·  CRR 7.60  ·  Target 187', 'chase total line');
  eq(m.innings[0].scoreLine, '186/7 (20.0 ov)', 'score line');
  eq(m.statusLine, 'Red Tigers won by 34 runs', 'status from result');
  eq(m.metaLine, '16 Dec 2026 · Dhaka Turf', 'meta line');
  eq(m.innings[0].batting[0].sr, '175.6', 'SR formatted');
  eq(m.innings[0].bowling[1].econ, '7.25', 'econ formatted');
});

test('model assembly: live + break status lines', () => {
  const live = Pdf.assembleScorecardModel({ status: 'live', innings: [
    { battingTeamName: 'Alpha', summary: sampleSummary({ runs: 120, wickets: 3, overs: '14.2', inningsEnded: false, target: 187, runsNeeded: 67, ballsRemaining: 34 }),
      battingCard: [], bowlingCard: [], didNotBat: [] }
  ] });
  eq(live.statusLine, 'Live — Alpha 120/3 (14.2 ov), need 67 off 34 balls', 'live chase line');
  const brk = Pdf.assembleScorecardModel({ status: 'live', innings: [
    { battingTeamName: 'Alpha', summary: sampleSummary(), battingCard: [], bowlingCard: [], didNotBat: [] }
  ] });
  eq(brk.statusLine, 'Innings break — Alpha 186/7 (20.0 ov)', 'break line');
  const none = Pdf.assembleScorecardModel({ status: 'upcoming', innings: [] });
  eq(none.statusLine, 'Match not started', 'not started line');
  eq(none.momLine, null, 'no MoM when absent');
});

test('multi-page: long scorecard paginates with repeated totals', () => {
  const rows = [];
  for (let i = 1; i <= 40; i++) {
    rows.push({ name: 'Batter Number ' + i, dismissal: 'c Fielder' + i + ' b Bowler' + i,
      runs: i, balls: i + 5, fours: 1, sixes: 0, strikeRate: 100, out: true });
  }
  const bowl = [];
  for (let i = 1; i <= 25; i++) bowl.push({ name: 'Bowler ' + i, overs: '4.0', maidens: 0, runs: 30, wickets: 1, economy: 7.5 });
  const m = Pdf.assembleScorecardModel({
    tournamentName: 'Big Tournament', matchTitle: 'Alpha vs Beta', status: 'completed',
    resultText: 'Alpha won by 10 runs', generatedAt: '7 Dec 2026, 1:47 AM',
    innings: [
      { battingTeamName: 'Alpha', summary: sampleSummary(), battingCard: rows, bowlingCard: bowl, didNotBat: [] },
      { battingTeamName: 'Beta', summary: sampleSummary(), battingCard: rows, bowlingCard: bowl, didNotBat: [] }
    ]
  });
  const bytes = Pdf.buildScorecardPdf(m);
  const pages = pageCount(bytes);
  ok(pages >= 2, 'at least 2 pages, got ' + pages);
  const s = latin1(bytes);
  ok(s.includes('Page 1 of ' + pages), 'page 1 footer total matches');
  ok(s.includes('Page ' + pages + ' of ' + pages), 'last page footer total matches');
  assertXrefValid(bytes);
});

test('sanitization: emoji, taka sign, parens, backslash stay valid', () => {
  const m = Pdf.assembleScorecardModel({
    tournamentName: 'Cup 🏏 ৳5000', matchTitle: 'A (XI) vs B\\C', status: 'live',
    generatedAt: '7 Dec 2026, 1:47 AM',
    innings: [{ battingTeamName: 'A (XI)', summary: sampleSummary({ inningsEnded: false }),
      battingCard: [{ name: 'Player (Test) \\ 🏏', dismissal: 'c X (sub) b Y', runs: 10, balls: 5, fours: 1, sixes: 0, strikeRate: 200, out: true }],
      bowlingCard: [], didNotBat: [] }]
  });
  const bytes = Pdf.buildScorecardPdf(m);
  const s = latin1(bytes);
  assertXrefValid(bytes);
  ok(!bytes.includes(0xF0), 'no UTF-8 emoji lead byte');
  ok(s.includes('Player \\(Test\\) \\\\'), 'parens and backslash escaped');
  ok(s.includes('Tk5000'), 'taka sign mapped to Tk');
  ok(s.includes('\x97') || s.includes('Live'), 'em dash mapped or live line present');
  eq(Pdf.sanitize('a—b'), 'a\x97b', 'em dash maps to WinAnsi 0x97');
  eq(Pdf.sanitize('x🏏y'), 'xy', 'emoji dropped');
  eq(Pdf.sanitize(Pdf.sanitize('a—b “q” •')), Pdf.sanitize('a—b “q” •'), 'sanitize is idempotent');
  const s2 = latin1(Pdf.buildScorecardPdf(sampleModel()));
  ok(s2.includes('Red Tigers \x97 1st innings'), 'innings title carries WinAnsi em dash byte, not ?');
});

test('filename: sanitized scorecard name', () => {
  eq(Pdf.scorecardFilename(sampleModel()), 'scorecard-red-tigers-vs-blue-sharks-2026-12-16.pdf', 'standard filename');
  eq(Pdf.scorecardFilename({ matchTitle: 'Team A! vs Team B?', date: '2026-01-05' }),
    'scorecard-team-a-vs-team-b-2026-01-05.pdf', 'from match title');
  const f = Pdf.scorecardFilename({ teamAName: 'A (XI)', teamBName: 'B\\C 🏏', date: '' });
  ok(/^scorecard-a-xi-vs-b-c-\d{4}-\d{2}-\d{2}\.pdf$/.test(f), 'unsafe chars stripped: ' + f);
});

/* --- v9.24.0: colourful, analysis-complete scorecard --- */

function richModel() {
  return Pdf.assembleScorecardModel({
    tournamentName: 'Fronture Cup', matchTitle: 'Red Tigers vs Blue Sharks',
    teamAName: 'Red Tigers', teamBName: 'Blue Sharks',
    teamAColor: '#C62828', teamBColor: '#1565C0',
    venue: 'Dhaka Turf', date: '2026-12-16', status: 'completed',
    resultText: 'Red Tigers won the super over',
    mom: { name: 'A. Rahman', teamName: 'Red Tigers', points: 112, auto: true },
    playerNames: { a1: 'A. Rahman' },
    generatedAt: '10 Dec 2026, 4:00 PM',
    innings: [
      { battingTeamName: 'Red Tigers', battingTeamColor: '#C62828', bowlingTeamColor: '#1565C0',
        summary: sampleSummary(),
        battingCard: [{ name: 'A. Rahman', dismissal: 'c B1 b B2', runs: 72, balls: 41, fours: 8, sixes: 3, strikeRate: 175.6, out: true }],
        bowlingCard: [{ name: 'B2', overs: '4.0', maidens: 0, runs: 38, wickets: 2, economy: 9.5 }],
        didNotBat: ['D. Sen'],
        partnerships: [
          { wicket: 1, batters: [{ name: 'A. Rahman', runs: 40, balls: 22 }, { name: 'B. Karim', runs: 18, balls: 12 }],
            runs: 62, balls: 36, runRate: 10.33, startScore: 0, endScore: 62, endOvers: '6.0', wicketsAtEnd: 1 },
          { wicket: 2, batters: [{ name: 'A. Rahman', runs: 32, balls: 19 }, { name: 'C. Das', runs: 44, balls: 20 }],
            runs: 80, balls: 42, runRate: 11.43, startScore: 62, endScore: 142, endOvers: '13.0', wicketsAtEnd: 2 }
        ],
        milestones: [
          { label: 'Fifty for A. Rahman', detail: '52 off 30 balls', ballLabel: '8.2' },
          { label: 'HAT-TRICK for B3!', detail: 'Three wickets in three balls', ballLabel: '15.3' }
        ],
        manhattan: { overs: [
          { over: 1, runs: 12, wickets: 0, cumulativeRuns: 12, cumulativeLegalBalls: 6 },
          { over: 2, runs: 18, wickets: 1, cumulativeRuns: 30, cumulativeLegalBalls: 12 },
          { over: 3, runs: 9, wickets: 0, cumulativeRuns: 39, cumulativeLegalBalls: 18 }
        ], maxOverRuns: 18, wicketFalls: [{ oversFloat: 2, cumulativeRuns: 30 }] },
        wagon: { totalShots: 3,
          team: { shots: [
            { angle: 45, frac: 1, runs: 4, boundary: true },
            { angle: 90, frac: 1, runs: 6, boundary: true },
            { angle: 270, frac: 0.46, runs: 1, boundary: false }
          ], summary: { shots: 3, runs: 11, fours: 1, sixes: 1, topZone: { label: 'Point', runs: 6 } } },
          byBatter: [{ playerId: 'a1', name: 'A. Rahman',
            shots: [{ angle: 45, frac: 1, runs: 4, boundary: true }],
            summary: { shots: 1, runs: 4, fours: 1, sixes: 0, topZone: null } }] },
        commentary: [
          { type: 'ball', ballLabel: '0.1', text: '0.1 — B2 to A. Rahman, FOUR through cover', scoreAfter: { runs: 4, wickets: 0 } },
          { type: 'ball', ballLabel: '0.2', text: '0.2 — B2 to A. Rahman, no run', scoreAfter: { runs: 4, wickets: 0 } },
          { type: 'revision', text: 'Rain revision — target now 150 in 16 overs', scoreAfter: { runs: 4, wickets: 0 } },
          { type: 'overEnd', overNumber: 1, text: 'End of over 1: Red Tigers 12/0', scoreAfter: { runs: 12, wickets: 0 } }
        ] },
      { battingTeamName: 'Red Tigers', superOver: true, superOverRound: 1,
        battingTeamColor: '#C62828', bowlingTeamColor: '#1565C0',
        summary: sampleSummary({ runs: 12, wickets: 1, overs: '1.0', fallOfWickets: [] }),
        battingCard: [{ name: 'A. Rahman', dismissal: 'not out', runs: 12, balls: 4, fours: 1, sixes: 1, strikeRate: 300, out: false }],
        bowlingCard: [], didNotBat: [] }
    ],
    worm: { target: 187, series: [
      { name: 'Red Tigers', color: '#C62828', points: [{ x: 0, y: 0 }, { x: 1, y: 12 }, { x: 2, y: 30 }, { x: 3, y: 39 }],
        wickets: [{ x: 2, y: 30 }] }
    ] },
    mvpRows: [
      { name: 'A. Rahman', teamName: 'Red Tigers', batting: 90, bowling: 0, fielding: 10, bonus: 12, total: 112 },
      { name: 'B3', teamName: 'Blue Sharks', batting: 5, bowling: 60, fielding: 0, bonus: 0, total: 65 }
    ],
    playingXIs: [{ teamName: 'Red Tigers', color: '#C62828', players: ['A. Rahman', 'B. Karim'] }]
  });
}

test('rich model: analysis sections assemble from derived data', () => {
  const m = richModel();
  eq(m.innings[0].partnerships.length, 2);
  ok(m.innings[0].partnerships[0].pair.includes('A. Rahman 40 (22)'), 'pair line');
  eq(m.innings[0].partnerships[0].score, '62/1 (6.0 ov)');
  ok(m.innings[0].milestones[0].includes('Fifty for A. Rahman'), 'milestone line');
  eq(m.innings[0].manhattan.overs.length, 3);
  eq(m.innings[0].wagon.batters.length, 1);
  eq(m.innings[0].commentary[2].label, 'Rain');
  eq(m.mvpRows[0].total, '112');
  eq(m.superOverLines.length, 1);
  ok(m.worm.series[0].points.length === 4);
});

test('rich PDF: every analysis section renders with colour, multi-page, valid xref', () => {
  const bytes = Pdf.buildScorecardPdf(richModel());
  assertXrefValid(bytes);
  const s = latin1(bytes);
  ['Partnerships', 'Milestones', 'Manhattan', 'Wagon wheels', 'Ball-by-ball commentary',
   'Worm', 'Impact points', 'Super over', 'Playing XIs', 'Fifty for A. Rahman',
   'FOUR through cover', 'End of over 1'].forEach(t => ok(s.includes(t), 'missing section: ' + t));
  ok(s.includes('0.78 0.16 0.16 rg'), 'team colour fill drawn (red)');
  ok(s.includes('Target 187'), 'worm target label');
  ok(pageCount(bytes) >= 2, 'rich scorecard paginates');
  ok(!bytes.includes(0xF0), 'no UTF-8 emoji lead byte in rich PDF');
});

test('legacy innings without analysis omit sections cleanly', () => {
  const m = Pdf.assembleScorecardModel({
    matchTitle: 'A vs B', teamAName: 'A', teamBName: 'B',
    innings: [{ battingTeamName: 'A', summary: sampleSummary(),
      battingCard: [{ name: 'P1', dismissal: 'not out', runs: 5, balls: 3, fours: 0, sixes: 0, strikeRate: 166.7, out: false }],
      bowlingCard: [], didNotBat: [] }],
    generatedAt: '10 Dec 2026, 4:00 PM'
  });
  eq(m.innings[0].partnerships, null);
  eq(m.innings[0].wagon, null);
  eq(m.mvpRows, null);
  const s = latin1(Pdf.buildScorecardPdf(m));
  ok(!s.includes('Wagon wheels'), 'wagon section leaked into legacy PDF');
  ok(s.includes('Batting'), 'core scorecard still renders');
});

/* ---------- regression: real-match pipeline (v9.28.0) ----------
 * The v9.24.0 rich PDF read e.points.* off Stats.computeMatchImpact
 * ranked entries, which carry FLAT batting/bowling/fielding/bonus/
 * total fields — every real match threw and fell back to print.
 * These tests run the real Scoring → Stats → Pdf.mvpRowsFromRanked
 * → assemble → build pipeline for several match shapes. */
const Settings = require('../public/js/settings.js');
const Scoring = require('../public/js/scoring.js');
const Charts = require('../public/js/charts.js');
const WagonWheel = require('../public/js/wagonwheel.js');
const Partnerships = require('../public/js/partnerships.js');
const Milestones = require('../public/js/milestones.js');
const Commentary = require('../public/js/commentary.js');
const BowlingSpells = require('../public/js/bowlingspells.js');
const Stats = require('../public/js/stats.js');
const ImpactPlayer = require('../public/js/impactplayer.js');

const PNAMES = {};
const PA = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8'], PB = ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8'];
PA.forEach((id, i) => { PNAMES[id] = 'Alpha Player ' + (i + 1); });
PB.forEach((id, i) => { PNAMES[id] = 'Beta Player ' + (i + 1); });
PNAMES.a9 = 'Alpha Impact'; PNAMES.b9 = 'Beta Impact';

function psettings(over) {
  return Object.assign({}, Settings.DEFAULT_SETTINGS, { oversPerInnings: 5, playersPerTeam: 8, squadSize: 9 }, over || {});
}
function play(opts) {
  const cfg = { battingTeamId: opts.bat, bowlingTeamId: opts.bowl, battingOrder: opts.order, bowlingXI: opts.xi,
    openingStrikerId: opts.order[0], openingNonStrikerId: opts.order[1], openingBowlerId: opts.bowler,
    settings: opts.settings, target: opts.target == null ? null : opts.target, playerNames: PNAMES, impactPlayers: { A: 'a9', B: 'b9' } };
  const st = Scoring.createState(cfg);
  const stored = [];
  const bowlers = opts.bowlers; let bi = 0;
  for (const spec of opts.seq) {
    if (st.inningsEnded) break;
    if (spec.impact) {
      const ev = { type: 'impact', teamId: spec.impact.teamId, inId: spec.impact.inId, outId: spec.impact.outId };
      const r = Scoring.applyImpact(st, ev);
      if (!r.ok) throw new Error('impact failed: ' + r.error);
      stored.push(ev); continue;
    }
    if (spec.swap) { const r = Scoring.applySwap(st, { type: 'swap' }); if (!r.ok) throw new Error('swap ' + r.error); stored.push({ type: 'swap' }); continue; }
    if (spec.revision) {
      const ev = { type: 'revision', oversLimit: spec.revision.overs, target: spec.revision.target, revisedTarget: { method: 'resource', par: spec.revision.target - 1 } };
      const r = Scoring.applyRevision(st, ev); if (!r.ok) throw new Error('revision ' + r.error);
      stored.push(r.state.balls[r.state.balls.length - 1]); continue;
    }
    const b = { batRuns: spec.r || 0, extraType: spec.x || null, extraRuns: spec.xr || 0, wicket: null,
      bowlerId: st.bowlerId, strikerId: st.strikerId, nonStrikerId: st.nonStrikerId, shotDirection: spec.dir || null };
    if (st.pendingBowler) { bi = (bi + 1) % bowlers.length; b.bowlerId = bowlers[bi]; }
    if (st.pendingBatterEnd === 'striker') b.strikerId = spec.in;
    if (st.pendingBatterEnd === 'nonstriker') b.nonStrikerId = spec.in;
    if (spec.w) b.wicket = { type: spec.w, outEnd: spec.outEnd || 'striker', outPlayerId: (spec.outEnd === 'nonstriker' ? b.nonStrikerId : b.strikerId), fielderId: spec.f || null };
    const r = Scoring.applyBall(st, JSON.parse(JSON.stringify(b)));
    if (!r.ok) throw new Error('ball failed: ' + r.error + ' ' + JSON.stringify(spec));
    stored.push(b);
  }
  const meta = { battingTeamId: opts.bat, bowlingTeamId: opts.bowl, battingOrder: opts.order, bowlingXI: opts.xi,
    openingStrikerId: opts.order[0], openingNonStrikerId: opts.order[1], openingBowlerId: opts.bowler,
    target: opts.target == null ? null : opts.target, balls: stored, endedManually: !!opts.endedManually, impactPlayers: { A: 'a9', B: 'b9' } };
  if (opts.superOver) { meta.superOver = true; meta.superOverRound = 1; meta.superOverPart = 1; }
  return { meta, state: st };
}
function seqRich(p) {
  return [
    { r: 4, dir: 'cover' }, { r: 1 }, { w: 'bowled' }, { r: 6, in: p + '3', dir: 'midwicket' }, { x: 'wide', xr: 1 }, { r: 2 }, { r: 1 },
    { r: 0 }, { r: 4, dir: 'point' }, { r: 1 }, { r: 6, dir: 'longon' }, { r: 2 }, { r: 1 },
    { r: 1 }, { w: 'caught', f: 'b3' }, { r: 4, in: p + '4', dir: 'cover' }, { r: 1 }, { r: 0 }, { r: 2 },
    { r: 6, dir: 'straight' }, { r: 1 }, { r: 4, dir: 'fineleg' }, { r: 1 }, { r: 0 }, { r: 2 },
    { r: 1 }, { r: 4, dir: 'thirdman' }, { r: 6, dir: 'squareleg' }, { r: 1 }, { r: 2 }, { r: 0 }
  ];
}
function buildRealModel(match, score, opts) {
  opts = opts || {};
  const innings = []; const wormSeries = [];
  (score.innings || []).forEach(inn => {
    const cfg = Scoring.configForInnings(inn, opts.settings || psettings(), PNAMES);
    const state = Scoring.replay(cfg, inn.balls || []);
    if (inn.endedManually) { state.inningsEnded = true; state.endReason = 'declared'; state.pendingBatterEnd = null; state.pendingBowler = false; }
    const batCard = Scoring.battingCard(state);
    const didNotBat = (state.config.battingOrder || []).filter(pid => !batCard.some(b => b.playerId === pid)).map(pid => PNAMES[pid] || pid);
    const isSO = Scoring.isSuperOverInnings(inn);
    const series = Charts.overSeries(state);
    const wagon = WagonWheel.wagonData(state);
    wagon.byBatter.forEach(b => { b.name = PNAMES[b.playerId] || b.playerId; });
    innings.push({ battingTeamName: inn.battingTeamId === 'A' ? 'Alpha' : 'Beta',
      battingTeamColor: '#C2185B', bowlingTeamColor: '#12315E',
      superOver: isSO, superOverRound: inn.superOverRound || null,
      summary: Scoring.summary(state), battingCard: batCard, bowlingCard: Scoring.bowlingCard(state),
      didNotBat, partnerships: Partnerships.computePartnerships(state, PNAMES),
      bowlingSpells: BowlingSpells.analyseInnings(state, PNAMES),
      milestones: Milestones.computeInningsMilestones(state, PNAMES, { teamName: 'Alpha' }).events,
      manhattan: series, wagon, commentary: Commentary.commentaryEntries(state, PNAMES, { teamName: 'Alpha', teamNames: { A: 'Alpha', B: 'Beta' } }) });
    if (!isSO) {
      const pts = [{ x: 0, y: 0 }];
      series.overs.forEach(o => pts.push({ x: o.cumulativeLegalBalls / 6, y: o.cumulativeRuns }));
      wormSeries.push({ name: inn.battingTeamId, color: '#C2185B', points: pts, wickets: series.wicketFalls.map(w => ({ x: w.oversFloat, y: w.cumulativeRuns })) });
    }
  });
  const impact = Stats.computeMatchImpact(match, score, opts.statsCtx || {});
  const mvpRows = Pdf.mvpRowsFromRanked(impact.ranked, tid => tid, 12);
  const xis = ['A', 'B'].map(tid => {
    const sub = ImpactPlayer.subForTeam(score, tid);
    const named = ImpactPlayer.namedFor(match, tid);
    return { teamName: tid, color: '#12315E', players: (match.playingXI[tid] || []).map(pid => PNAMES[pid] || pid),
      impact: sub ? { name: PNAMES[sub.inId], replacedName: PNAMES[sub.outId], used: true } : (named ? { name: PNAMES[named], replacedName: null, used: false } : null) };
  });
  return Pdf.assembleScorecardModel({
    tournamentName: 'Test Cup', matchTitle: 'Alpha vs Beta', teamAName: 'Alpha', teamBName: 'Beta',
    teamAColor: '#C2185B', teamBColor: '#12315E', venue: 'Dhaka', date: '2026-12-16', status: match.status,
    resultText: match.result ? match.result.text : null,
    mom: match.result && match.result.mom ? { name: PNAMES[match.result.mom.playerId] || match.result.mom.playerId, teamName: 'Alpha', points: match.result.mom.points, auto: true } : null,
    innings, playingXIs: xis, playerNames: PNAMES,
    worm: wormSeries.length ? { series: wormSeries, target: opts.wormTarget || null } : null,
    mvpRows, generatedAt: new Date()
  });
}
function assertPdfOk(model, markers) {
  const bytes = Pdf.buildScorecardPdf(model);
  eq(latin1(bytes).slice(0, 8), '%PDF-1.4', 'PDF header');
  assertXrefValid(bytes);
  const s = latin1(bytes);
  (markers || []).forEach(t => ok(s.includes(t), 'missing marker: ' + t));
  ok(pageCount(bytes) >= 1, 'at least one page');
  return bytes;
}
const matchBase = { id: 'm1', teamAId: 'A', teamBId: 'B', status: 'completed', playingXI: { A: PA.slice(), B: PB.slice() },
  impactPlayers: { A: 'a9', B: 'b9' }, result: { text: 'Alpha won by 10 runs', mom: { playerId: 'a1', points: 100, auto: true } } };

test('mvpRowsFromRanked maps real flat impact entries (the v9.24.0 regression)', () => {
  const i1 = play({ bat: 'A', bowl: 'B', order: PA, xi: PB, bowler: 'b8', bowlers: ['b8', 'b7', 'b6', 'b5', 'b4'], settings: psettings(), seq: seqRich('a') });
  const impact = Stats.computeMatchImpact(matchBase, { innings: [i1.meta] }, {});
  ok(impact.ranked.length > 0, 'ranked entries exist');
  eq(impact.ranked[0].points, undefined, 'ranked entries have no points object (regression shape)');
  const rows = Pdf.mvpRowsFromRanked(impact.ranked, tid => tid, 12);
  eq(rows.length, Math.min(12, impact.ranked.length));
  eq(rows[0].name, impact.ranked[0].name);
  eq(typeof rows[0].total, 'number', 'total mapped');
  eq(rows[0].total, impact.ranked[0].total);
  eq(Pdf.mvpRowsFromRanked(null), null, 'null-safe');
  eq(Pdf.mvpRowsFromRanked([]), null, 'empty-safe');
  const sparse = Pdf.mvpRowsFromRanked([{ name: 'X' }, null, { name: 'Y', breakdown: { batting: 5, total: 5 } }]);
  eq(sparse[2].batting, 5, 'breakdown mirror honoured');
});

test('rich completed match builds a full PDF with MVP and spells sections', () => {
  const i1 = play({ bat: 'A', bowl: 'B', order: PA, xi: PB, bowler: 'b8', bowlers: ['b8', 'b7', 'b6', 'b5', 'b4'], settings: psettings(), seq: seqRich('a') });
  const target = Scoring.summary(i1.state).runs + 1;
  const i2 = play({ bat: 'B', bowl: 'A', order: PB, xi: PA, bowler: 'a8', bowlers: ['a8', 'a7', 'a6', 'a5', 'a4'], settings: psettings(), target, seq: seqRich('b') });
  const model = buildRealModel(matchBase, { innings: [i1.meta, i2.meta] }, { wormTarget: target });
  ok(model.mvpRows && model.mvpRows.length > 0, 'MVP rows assembled');
  assertPdfOk(model, ['Impact points', 'MVP table', 'Bowling spells', 'Manhattan', 'Worm', 'Wagon wheels', 'Ball-by-ball commentary', 'Partnerships', 'Playing XIs', 'Alpha Player 1']);
});

test('impact player, super over, revised target, swap/retired-hurt shapes build', () => {
  const seq = seqRich('a'); seq.splice(9, 0, { impact: { teamId: 'A', inId: 'a9', outId: 'a8' } });
  const i1 = play({ bat: 'A', bowl: 'B', order: PA, xi: PB, bowler: 'b8', bowlers: ['b8', 'b7', 'b6', 'b5', 'b4'], settings: psettings(), seq });
  const target = Scoring.summary(i1.state).runs + 1;
  const seq2 = seqRich('b'); seq2.splice(10, 0, { revision: { overs: 3, target: 40 } });
  const i2 = play({ bat: 'B', bowl: 'A', order: PB, xi: PA, bowler: 'a8', bowlers: ['a8', 'a7', 'a6'], settings: psettings(), target, seq: seq2 });
  const so = play({ bat: 'B', bowl: 'A', order: ['b1', 'b2', 'b3'], xi: PA, bowler: 'a8', bowlers: ['a8'], settings: psettings({ oversPerInnings: 1 }), target: 7,
    seq: [{ r: 6 }, { r: 1 }], superOver: true });
  assertPdfOk(buildRealModel(matchBase, { innings: [i1.meta, i2.meta, so.meta] }, { wormTarget: target }),
    ['Impact points', 'Super over', 'Playing XIs']);
  const seq3 = [{ r: 1 }, { swap: true }, { r: 2 }, { w: 'retired hurt' }, { r: 4, in: 'a3' }, { r: 1 }, { w: 'runout', outEnd: 'nonstriker' }, { r: 6, in: 'a4' }, { r: 1 }, { r: 0 }, { r: 4 }, { r: 2 }];
  const i3 = play({ bat: 'A', bowl: 'B', order: PA, xi: PB, bowler: 'b8', bowlers: ['b8', 'b7'], settings: psettings(), seq: seq3 });
  assertPdfOk(buildRealModel(matchBase, { innings: [i3.meta] }, {}), ['Impact points']);
});

test('zero-ball, upcoming, declared and no-ball/free-hit shapes build', () => {
  const z = play({ bat: 'A', bowl: 'B', order: PA, xi: PB, bowler: 'b8', bowlers: ['b8'], settings: psettings(), seq: [] });
  assertPdfOk(buildRealModel(matchBase, { innings: [z.meta] }, {}));
  assertPdfOk(buildRealModel(Object.assign({}, matchBase, { status: 'upcoming', result: null }), { innings: [] }, {}));
  const d = play({ bat: 'A', bowl: 'B', order: PA, xi: PB, bowler: 'b8', bowlers: ['b8', 'b7'], settings: psettings(), seq: [{ r: 4 }, { r: 1 }, { r: 6 }, { r: 2 }], endedManually: true });
  assertPdfOk(buildRealModel(matchBase, { innings: [d.meta] }, {}));
  const nb = play({ bat: 'A', bowl: 'B', order: PA, xi: PB, bowler: 'b8', bowlers: ['b8', 'b7'], settings: psettings(),
    seq: [{ x: 'noball', xr: 1, r: 2 }, { r: 6 }, { x: 'noball', xr: 1, w: 'runout' }, { r: 1, in: 'a3' }, { x: 'wide', xr: 2 }, { r: 4 }, { r: 0 }, { r: 1 }, { r: 2 }] });
  assertPdfOk(buildRealModel(matchBase, { innings: [nb.meta] }, {}), ['Impact points']);
});

test('legacy balls without shotDirection and Bangla names still build', () => {
  const seq = seqRich('a').map(s => { const c = Object.assign({}, s); delete c.dir; return c; });
  const i1 = play({ bat: 'A', bowl: 'B', order: PA, xi: PB, bowler: 'b8', bowlers: ['b8', 'b7', 'b6', 'b5', 'b4'], settings: psettings(), seq });
  i1.meta.balls.forEach(b => { delete b.shotDirection; });
  const saved = PNAMES.a1; PNAMES.a1 = 'সাকিব আল হাসান';
  try {
    assertPdfOk(buildRealModel(matchBase, { innings: [i1.meta] }, {}), ['Impact points', 'Man of the Match']);
  } finally { PNAMES.a1 = saved; }
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
