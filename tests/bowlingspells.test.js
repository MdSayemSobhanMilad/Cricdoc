/*
 * tests/bowlingspells.test.js — Node tests for js/bowlingspells.js:
 * bowling spells (alternate-end runs of overs) and powerplay /
 * middle / death phase analysis per innings and per tournament.
 * Run: node tests/bowlingspells.test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const Settings = require('../public/js/settings.js');
const Scoring = require('../public/js/scoring.js');
const BowlingSpells = require('../public/js/bowlingspells.js');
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

// Build an innings from per-over specs: [{bowler, balls:[spec…]}].
// A spec is {batRuns} / {extraType, extraRuns, batRuns} /
// {wicket:'bowled'|{type, outEnd, fielderId}}. Incoming batters
// are taken in batting order automatically.
function makeInnings(opts) {
  const cfg = { battingTeamId: opts.battingTeamId, bowlingTeamId: opts.bowlingTeamId,
    battingOrder: opts.battingOrder, bowlingXI: opts.bowlingXI,
    openingStrikerId: opts.battingOrder[0], openingNonStrikerId: opts.battingOrder[1],
    openingBowlerId: opts.overs[0].bowler, settings: opts.settings || mkSettings(),
    target: opts.target == null ? null : opts.target, playerNames: NAMES };
  const st = Scoring.createState(cfg);
  const stored = [];
  let nextBatter = 2;
  opts.overs.forEach((ov, oi) => {
    ov.balls.forEach((spec, bi) => {
      const b = { batRuns: spec.batRuns || 0, extraType: spec.extraType || null,
        extraRuns: spec.extraRuns || 0, wicket: null,
        bowlerId: (oi > 0 && bi === 0) ? ov.bowler : st.bowlerId,
        strikerId: st.strikerId, nonStrikerId: st.nonStrikerId };
      if (st.pendingBatterEnd) {
        const incoming = opts.battingOrder[nextBatter++];
        if (st.pendingBatterEnd === 'striker') b.strikerId = incoming; else b.nonStrikerId = incoming;
      }
      if (spec.wicket) {
        const w = typeof spec.wicket === 'string' ? { type: spec.wicket } : spec.wicket;
        const outEnd = w.outEnd || 'striker';
        b.wicket = { type: w.type, outEnd,
          outPlayerId: outEnd === 'nonstriker' ? b.nonStrikerId : b.strikerId,
          fielderId: w.fielderId || null };
      }
      const r = Scoring.applyBall(st, JSON.parse(JSON.stringify(b)));
      if (!r.ok) throw new Error('ball failed: ' + r.error + ' spec=' + JSON.stringify(spec));
      stored.push(b);
    });
  });
  const meta = { battingTeamId: opts.battingTeamId, bowlingTeamId: opts.bowlingTeamId,
    battingOrder: opts.battingOrder, bowlingXI: opts.bowlingXI,
    openingStrikerId: opts.battingOrder[0], openingNonStrikerId: opts.battingOrder[1],
    openingBowlerId: opts.overs[0].bowler,
    target: opts.target == null ? null : opts.target, balls: stored };
  return { meta, state: st, settings: opts.settings || mkSettings() };
}
function analyse(inn, names) {
  const st = Scoring.replay(Scoring.configForInnings(inn.meta, inn.settings, NAMES), inn.meta.balls);
  return { a: BowlingSpells.analyseInnings(st, names || NAMES), state: st };
}
const dots = n => Array.from({ length: n }, () => ({ batRuns: 0 }));
const singles = n => Array.from({ length: n }, () => ({ batRuns: 1 }));

// The main 10-over innings: b1 bowls overs 1,3,5 then returns at 9.
function mainInnings() {
  return makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A11, bowlingXI: B11, overs: [
    { bowler: 'b1', balls: [{ wicket: 'bowled' }, { batRuns: 0 }, { batRuns: 1 }, { batRuns: 0 }, { batRuns: 4 }, { batRuns: 0 }] },
    { bowler: 'b2', balls: [{ batRuns: 2 }, { batRuns: 2 }, { batRuns: 2 }, { batRuns: 2 }, { batRuns: 2 }, { batRuns: 2 }] },
    { bowler: 'b1', balls: dots(6) },
    { bowler: 'b2', balls: singles(6) },
    { bowler: 'b1', balls: [{ batRuns: 6 }, { batRuns: 1 }, { wicket: 'bowled' }, { batRuns: 2 }, { batRuns: 0 }, { batRuns: 1 }] },
    { bowler: 'b3', balls: [{ batRuns: 4 }, { batRuns: 4 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 1 }, { batRuns: 1 }] },
    { bowler: 'b2', balls: [{ wicket: 'bowled' }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 1 }, { batRuns: 0 }, { batRuns: 2 }] },
    { bowler: 'b3', balls: [{ batRuns: 6 }, { batRuns: 6 }, { batRuns: 1 }, { batRuns: 1 }, { batRuns: 0 }, { batRuns: 0 }] },
    { bowler: 'b1', balls: singles(6) },
    { bowler: 'b2', balls: [{ batRuns: 0 }, { batRuns: 1 }, { batRuns: 2 }, { batRuns: 1 }, { batRuns: 0 }, { batRuns: 4 }] }
  ] });
}

test('phases scale proportionally with the overs quota', () => {
  const p20 = BowlingSpells.phasesFor(20, 0);
  eq(p20.basis, 'quota', 'quota basis');
  eq(p20.phases.map(p => p.id + ':' + p.fromOver + '-' + p.toOver).join(','), 'powerplay:1-6,middle:7-15,death:16-20', 'T20 phases');
  const p10 = BowlingSpells.phasesFor(10, 0);
  eq(p10.phases.map(p => p.fromOver + '-' + p.toOver).join(','), '1-3,4-7,8-10', '10-over phases');
  const p6 = BowlingSpells.phasesFor(6, 0);
  eq(p6.phases.map(p => p.fromOver + '-' + p.toOver).join(','), '1-2,3-4,5-6', '6-over phases');
  const p50 = BowlingSpells.phasesFor(50, 0);
  eq(p50.phases.map(p => p.fromOver + '-' + p.toOver).join(','), '1-15,16-37,38-50', '50-over phases');
  const p2 = BowlingSpells.phasesFor(2, 0);
  eq(p2.phases.map(p => p.id).join(','), 'powerplay,death', 'two-over innings has no middle');
  const p1 = BowlingSpells.phasesFor(1, 0);
  eq(p1.phases.length, 1, 'one-over innings has a single phase');
  eq(p1.phases[0].id, 'powerplay', 'single phase is the powerplay');
  const pu = BowlingSpells.phasesFor(null, 37);
  eq(pu.basis, 'overs-bowled', 'unlimited phases by overs bowled');
  eq(pu.totalOvers, 7, '37 legal balls = 7 overs started');
  eq(pu.phases.map(p => p.fromOver + '-' + p.toOver).join(','), '1-2,3-5,6-7', 'unlimited phases');
  eq(BowlingSpells.phasesFor(null, 0).phases.length, 0, 'no balls, no phases');
  eq(BowlingSpells.phaseForOver(3, p10).id, 'powerplay', 'over 3 is powerplay in 10 overs');
  eq(BowlingSpells.phaseForOver(4, p10).id, 'middle', 'over 4 is middle');
  eq(BowlingSpells.phaseForOver(10, p10).id, 'death', 'over 10 is death');
  eq(BowlingSpells.phaseLabel(p10.phases[0]), 'Powerplay (overs 1–3)', 'phase label');
});

test('spells group alternate-end overs; a return after 2+ missed overs starts a new spell', () => {
  const { a, state } = analyse(mainInnings());
  eq(a.quotaOvers, 10, 'quota from settings');
  eq(a.basis, 'quota', 'quota basis');
  const b1 = a.bowlers.filter(b => b.playerId === 'b1')[0];
  eq(b1.spellCount, 2, 'b1 has two spells');
  const s1 = b1.spells[0], s2 = b1.spells[1];
  eq(s1.overNumbers.join(','), '1,3,5', 'first spell overs 1,3,5');
  eq(s1.fromOver, 1, 'spell 1 from over 1'); eq(s1.toOver, 5, 'spell 1 to over 5');
  eq(s1.figures, '3-1-15-2', 'spell 1 figures (maiden over 3)');
  near(s1.economy, 5, 'spell 1 economy');
  eq(s1.dots, 12, 'spell 1 dots (4 + 6 + 2)');
  near(s1.dotPct, 1200 / 18, 'spell 1 dot %');
  eq(s2.overNumbers.join(','), '9', 'second spell is the over-9 return');
  eq(s2.spellIndex, 2, 'second spell index');
  eq(s2.figures, '1-0-6-0', 'spell 2 figures');
  const b2 = a.bowlers.filter(b => b.playerId === 'b2')[0];
  eq(b2.spellCount, 3, 'b2 spells: 2-4, then 7, then 10');
  eq(b2.spells.map(s => s.overNumbers.join('+')).join('|'), '2+4|7|10', 'b2 spell overs');
  const b3 = a.bowlers.filter(b => b.playerId === 'b3')[0];
  eq(b3.spellCount, 1, 'b3 overs 6 and 8 are one spell');
  eq(b3.spells[0].figures, '2-0-24-0', 'b3 spell figures');
  // Spell figures sum exactly to the bowling card.
  const card = Scoring.bowlingCard(state);
  a.bowlers.forEach(b => {
    const c = card.filter(x => x.playerId === b.playerId)[0];
    eq(b.legalBalls, c.legalBalls, b.playerId + ' legal balls match card');
    eq(b.runs, c.runs, b.playerId + ' runs match card');
    eq(b.wickets, c.wickets, b.playerId + ' wickets match card');
    eq(b.maidens, c.maidens, b.playerId + ' maidens match card');
    eq(b.spells.reduce((n, s) => n + s.runs, 0), b.runs, b.playerId + ' spells sum to total runs');
    eq(b.spells.reduce((n, s) => n + s.legalBalls, 0), b.legalBalls, b.playerId + ' spells sum to total balls');
  });
  eq(b1.figures, '4-1-21-2', 'b1 overall figures');
  near(b1.average, 10.5, 'b1 average');
  near(b1.strikeRate, 12, 'b1 strike rate');
  eq(b1.bestSpell.figures, '3-1-15-2', 'b1 best spell is the two-wicket spell');
  eq(a.bowlers.map(b => b.playerId).join(','), 'b1,b2,b3', 'bowlers in first-bowled order');
});

test('phase splits per bowler and team phase aggregates', () => {
  const { a } = analyse(mainInnings());
  const b1 = a.bowlers.filter(b => b.playerId === 'b1')[0];
  eq(b1.phases.powerplay.figures, '2-1-5-1', 'b1 powerplay (overs 1,3)');
  near(b1.phases.powerplay.economy, 2.5, 'b1 powerplay economy');
  eq(b1.phases.middle.figures, '1-0-10-1', 'b1 middle (over 5)');
  eq(b1.phases.death.figures, '1-0-6-0', 'b1 death (over 9)');
  const b3 = a.bowlers.filter(b => b.playerId === 'b3')[0];
  eq(b3.phases.powerplay, null, 'b3 never bowled in the powerplay');
  // Phase figures sum to each bowler total.
  a.bowlers.forEach(b => {
    const sum = ['powerplay', 'middle', 'death'].reduce((n, k) => n + (b.phases[k] ? b.phases[k].runs : 0), 0);
    eq(sum, b.runs, b.playerId + ' phase runs sum to total');
  });
  const pp = a.phases[0], mid = a.phases[1], death = a.phases[2];
  eq(pp.runs, 17, 'team powerplay runs 5+12+0');
  eq(pp.wickets, 1, 'team powerplay wickets');
  near(pp.runRate, 17 / 3, 'powerplay run rate');
  eq(mid.runs, 29, 'team middle runs 6+10+10+3');
  eq(mid.wickets, 2, 'team middle wickets');
  eq(death.runs, 28, 'team death runs 14+6+8');
  eq(death.wickets, 0, 'team death wickets');
  eq(pp.runs + mid.runs + death.runs, 74, 'phases sum to team total');
  eq(pp.oversBowled, '3.0', 'powerplay overs bowled');
  ok(pp.bowled && mid.bowled && death.bowled, 'all phases bowled');
});

test('extras accounting mirrors scoring: wides/no-balls vs bowler, byes free, run-outs uncredited', () => {
  const inn = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A11, bowlingXI: B11, overs: [
    { bowler: 'b1', balls: [
      { extraType: 'wide', extraRuns: 1 },            // 2 to bowler + team
      { extraType: 'noball', batRuns: 2 },            // 3 to bowler + team
      { extraType: 'bye', extraRuns: 2 },             // 2 team, 0 bowler
      { extraType: 'legbye', extraRuns: 1 },          // 1 team, 0 bowler
      { batRuns: 1, wicket: 'runout' },               // 1 run, wicket not bowler's
      { wicket: 'stumped' },                          // bowler wicket, dot
      { batRuns: 0 }, { batRuns: 4 }
    ] },
    { bowler: 'b2', balls: [
      { extraType: 'bye', extraRuns: 1 }, { extraType: 'legbye', extraRuns: 1 },
      { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }
    ] }
  ] });
  const { a, state } = analyse(inn);
  const b1 = a.bowlers.filter(b => b.playerId === 'b1')[0];
  eq(b1.runs, 10, 'b1 bowler runs 2+3+0+0+1+0+0+4');
  eq(b1.wickets, 1, 'only the stumping credits the bowler');
  eq(b1.legalBalls, 6, 'wide + no-ball are not legal');
  eq(b1.dots, 2, 'stumping ball + dot ball');
  eq(b1.wides, 1, 'one wide'); eq(b1.noballs, 1, 'one no-ball');
  eq(b1.fours, 1, 'one four conceded');
  eq(b1.maidens, 0, 'no maiden');
  const b2 = a.bowlers.filter(b => b.playerId === 'b2')[0];
  eq(b2.maidens, 1, 'byes/leg-byes do not break a maiden');
  eq(b2.runs, 0, 'b2 conceded no bowler runs');
  eq(a.phases[0].runs, 15, 'team runs include byes (13 + 2)');
  eq(a.phases[0].bowlerRuns, 10, 'phase bowler runs exclude byes');
  eq(a.phases[0].wickets, 2, 'two wickets fell (run-out + stumped)');
  eq(a.phases[0].bowlerWickets, 1, 'one bowler wicket in phase');
  const card = Scoring.bowlingCard(state);
  eq(card.filter(c => c.playerId === 'b2')[0].maidens, 1, 'card agrees on the maiden');
});

test('live innings: partial over, in-progress spell, unbowled death phase', () => {
  const inn = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A11, bowlingXI: B11, overs: [
    { bowler: 'b1', balls: singles(6) },
    { bowler: 'b2', balls: dots(6) },
    { bowler: 'b1', balls: [{ batRuns: 4 }, { batRuns: 0 }, { wicket: 'bowled' }] }
  ] });
  const { a } = analyse(inn);
  const b1 = a.bowlers.filter(b => b.playerId === 'b1')[0];
  eq(b1.overs, '1.3', 'b1 overs include the partial over');
  eq(b1.spellCount, 1, 'overs 1 and 3 are one spell');
  eq(b1.spells[0].inProgress, true, 'live spell flagged in progress');
  eq(b1.spells[0].figures, '1.3-0-10-1', 'live spell figures');
  const b2 = a.bowlers.filter(b => b.playerId === 'b2')[0];
  eq(b2.spells[0].inProgress, false, 'b2 spell not current');
  eq(b2.maidens, 1, 'b2 maiden');
  eq(a.phases[2].bowled, false, 'death not bowled yet');
  eq(a.phases[2].runRate, null, 'no death run rate yet');
  const html = BowlingSpells.inningsHTML(Scoring.replay(Scoring.configForInnings(inn.meta, inn.settings, NAMES), inn.meta.balls), NAMES);
  has(html, 'bowling</span>', 'live spell badge in HTML');
});

test('empty innings and unlimited-overs phasing', () => {
  const empty = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A11, bowlingXI: B11,
    overs: [{ bowler: 'b1', balls: [] }] });
  const ea = analyse(empty).a;
  eq(ea.ballsBowled, 0, 'no balls');
  eq(ea.bowlers.length, 0, 'no bowlers');
  eq(BowlingSpells.inningsHTML(empty.state, NAMES), '', 'no section before the first ball');

  const unlimited = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A11, bowlingXI: B11,
    settings: mkSettings({ oversPerInnings: null }),
    overs: [
      { bowler: 'b1', balls: singles(6) }, { bowler: 'b2', balls: singles(6) },
      { bowler: 'b1', balls: singles(6) }, { bowler: 'b2', balls: singles(6) },
      { bowler: 'b1', balls: singles(6) }
    ] });
  const ua = analyse(unlimited).a;
  eq(ua.quotaOvers, null, 'no quota');
  eq(ua.basis, 'overs-bowled', 'phased by overs bowled');
  eq(ua.totalOvers, 5, 'five overs bowled');
  eq(ua.phases.map(p => p.fromOver + '-' + p.toOver).join(','), '1-2,3-4,5-5', 'phases over 5 overs');
  const b1 = ua.bowlers.filter(b => b.playerId === 'b1')[0];
  eq(b1.phases.death.figures, '1-0-6-0', 'over 5 counts as death so far');
});

test('tournament aggregation: phase leaders, best spells, super-over exclusion', () => {
  const m1 = mainInnings();
  const m2 = makeInnings({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B11, bowlingXI: A11, overs: [
    { bowler: 'a2', balls: singles(6) }, { bowler: 'a3', balls: singles(6) },
    { bowler: 'a2', balls: singles(6) }, { bowler: 'a3', balls: singles(6) },
    { bowler: 'a2', balls: singles(6) }, { bowler: 'a3', balls: singles(6) },
    { bowler: 'a2', balls: singles(6) }, { bowler: 'a3', balls: singles(6) },
    { bowler: 'a1', balls: [{ wicket: 'bowled' }, { wicket: 'bowled' }, { batRuns: 0 }, { batRuns: 1 }, { batRuns: 0 }, { batRuns: 0 }] },
    { bowler: 'a2', balls: dots(6) }
  ] });
  // A super-over innings on m1 that must never count.
  const soMeta = Scoring.buildSuperOverMeta({ round: 1, part: 1, battingTeamId: 'A', bowlingTeamId: 'B',
    batters: ['a1', 'a2', 'a3'], bowlingXI: B11, bowlerId: 'b5', target: null });
  const soState = Scoring.replay(Scoring.configForInnings(soMeta, mkSettings(), NAMES), []);
  const soBall = { batRuns: 0, extraType: null, extraRuns: 0,
    wicket: { type: 'bowled', outEnd: 'striker', outPlayerId: 'a1', fielderId: null },
    bowlerId: 'b5', strikerId: 'a1', nonStrikerId: 'a2' };
  ok(Scoring.applyBall(soState, JSON.parse(JSON.stringify(soBall))).ok, 'super-over ball applies');
  soMeta.balls = [soBall];

  const tournament = { id: 't1', name: 'Cup',
    teams: [{ id: 'A', name: 'Alpha' }, { id: 'B', name: 'Beta' }],
    players: A11.map(id => ({ id, name: NAMES[id], teamId: 'A' }))
      .concat(B11.map(id => ({ id, name: NAMES[id], teamId: 'B' }))) };
  const matches = [
    { id: 'm1', teamAId: 'A', teamBId: 'B', date: '2026-12-10', status: 'completed' },
    { id: 'm2', teamAId: 'A', teamBId: 'B', date: '2026-12-11', status: 'completed' }
  ];
  const scores = { m1: { innings: [m1.meta, soMeta] }, m2: { innings: [m2.meta] } };
  const res = BowlingSpells.tournamentBowlingAnalysis(tournament, matches, scores, { settings: mkSettings() });
  eq(res.matchesCounted, 2, 'two matches counted');
  eq(res.inningsCounted, 2, 'super-over innings excluded');
  ok(!res.bowlers.some(b => b.playerId === 'b5'), 'super-over bowler absent');
  const b1 = res.bowlers.filter(b => b.playerId === 'b1')[0];
  eq(b1.figures, '4-1-21-2', 'b1 tournament figures');
  eq(b1.mat, 1, 'b1 one match'); eq(b1.inns, 1, 'b1 one innings');
  eq(b1.spellCount, 2, 'b1 two spells');
  eq(res.phaseLeaders.death.mostWickets.playerId, 'a1', 'a1 leads death wickets');
  eq(res.phaseLeaders.death.mostWickets.figures.wickets, 2, 'a1 death wickets');
  eq(res.phaseLeaders.death.bestEconomy, null, 'nobody has 2 death overs for best economy');
  eq(res.phaseLeaders.powerplay.mostWickets.playerId, 'b1', 'b1 leads powerplay wickets');
  eq(res.bestSpells[0].playerId, 'a1', 'best spell: 2 wickets for 1 run beats 2 for 15');
  eq(res.bestSpells[0].figures, '1-0-1-2', 'best spell figures');
  eq(res.bestSpells[1].figures, '3-1-15-2', 'second-best spell');
  eq(res.bestSpells[0].matchId, 'm2', 'best spell match link');
  const res6 = BowlingSpells.tournamentBowlingAnalysis(tournament, matches, scores,
    { settings: mkSettings(), phaseMinBalls: 6 });
  eq(res6.phaseLeaders.death.bestEconomy.playerId, 'a2', 'with a 1-over minimum, a2\u2019s death maiden leads economy');
  near(res6.phaseLeaders.death.bestEconomy.figures.economy, 0, 'a2 death economy 0');
  // Tournament totals agree with the Stats bowling table.
  const Stats = require('../public/js/stats.js');
  const stats = Stats.computeTournamentStats(tournament, matches, scores, { settings: mkSettings() });
  res.bowlers.forEach(b => {
    const s = stats.bowling.filter(x => x.playerId === b.playerId)[0];
    ok(s, 'stats row for ' + b.playerId);
    eq(b.wickets, s.wkts, b.playerId + ' wickets agree with Stats');
    eq(b.runs, s.runs, b.playerId + ' runs agree with Stats');
    eq(b.maidens, s.maidens, b.playerId + ' maidens agree with Stats');
  });
});

test('HTML rendering: sections, figures, escaping, tournament card', () => {
  const inn = mainInnings();
  const evilNames = Object.assign({}, NAMES, { b1: 'B1 <script>alert(1)</script>' });
  const { a, state } = analyse(inn, evilNames);
  const html = BowlingSpells.inningsHTML(state, evilNames);
  has(html, 'Powerplay (overs 1–3)', 'phase label in scorecard section');
  has(html, '2-1-5-1', 'phase figures in HTML');
  has(html, '<td class="num">3.0</td><td class="num">1</td>', 'spell overs/maidens columns');
  has(html, '1st · Overs 1–5', 'spell range label');
  has(html, 'spell-best', 'best spell highlighted');
  has(html, '&lt;script&gt;', 'bowler name escaped');
  ok(html.indexOf('<script>alert') === -1, 'no raw script tag');
  has(html, 'first 30%', 'phase rule stated');

  const tournament = { id: 't1', name: 'Cup',
    teams: [{ id: 'A', name: 'Alpha' }, { id: 'B', name: 'Beta' }],
    players: A11.map(id => ({ id, name: NAMES[id], teamId: 'A' }))
      .concat(B11.map(id => ({ id, name: NAMES[id], teamId: 'B' }))) };
  const matches = [{ id: 'm1', teamAId: 'A', teamBId: 'B', date: '2026-12-10', status: 'completed' }];
  const res = BowlingSpells.tournamentBowlingAnalysis(tournament, matches,
    { m1: { innings: [inn.meta] } }, { settings: mkSettings() });
  const thtml = BowlingSpells.tournamentHTML(res, { titleFor: () => 'Alpha v Beta (m1)' });
  has(thtml, 'Phase leaders', 'phase leaders section');
  has(thtml, 'Best spells', 'best spells section');
  has(thtml, 'Alpha v Beta (m1)', 'match title used');
  has(thtml, 'Super-over bowling never counts', 'exclusion noted');
  eq(BowlingSpells.tournamentHTML({ bowlers: [] }), '', 'empty tournament renders nothing');
  ok(a.bowlers.length === 3, 'three bowlers analysed');
});

test('PDF model carries spells and phases; PDF builds', () => {
  const inn = mainInnings();
  const { a, state } = analyse(inn);
  const rows = Pdf._bowlingSpellsOf(a);
  eq(rows.phases.length, 3, 'three PDF phase rows');
  eq(rows.phases[0].phase, 'Powerplay (Overs 1–3)', 'PDF phase label');
  eq(rows.spells[0].bowler, 'B1', 'first spell bowler');
  eq(rows.spells[0].spell, '1st · Overs 1–5', 'PDF spell label');
  eq(rows.bowlers[0].powerplay, '2-1-5-1 (2.50)', 'PDF phase figures');
  eq(Pdf._bowlingSpellsOf(null), null, 'no analysis, no section');
  eq(Pdf._bowlingSpellsOf({ ballsBowled: 0, bowlers: [] }), null, 'empty innings omits section');
  const model = Pdf.assembleScorecardModel({
    tournamentName: 'Cup', matchTitle: 'Alpha v Beta', status: 'completed',
    innings: [{ battingTeamName: 'Alpha', summary: Scoring.summary(state),
      battingCard: Scoring.battingCard(state), bowlingCard: Scoring.bowlingCard(state),
      bowlingSpells: a }]
  });
  eq(model.innings[0].bowlingSpells.spells.length, a.spells.length, 'model carries spell rows');
  const bytes = Pdf.buildScorecardPdf(model);
  const s = Buffer.from(bytes).toString('latin1');
  ok(s.startsWith('%PDF-1.4'), 'PDF builds');
  has(s, 'Bowling spells', 'PDF spells section present');
  has(s, 'Bowlers by phase', 'PDF phase split present');
});

test('UI wiring: script load order, scorecard + Stats hooks, token-only styles', () => {
  const root = path.join(__dirname, '..');
  const index = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'public/css/styles.css'), 'utf8');
  const i18n = fs.readFileSync(path.join(root, 'public/js/i18n.js'), 'utf8');
  ok(index.indexOf('js/scoring.js') < index.indexOf('js/bowlingspells.js'), 'bowlingspells.js loads after scoring.js');
  ok(index.indexOf('js/settings.js') < index.indexOf('js/bowlingspells.js'), 'bowlingspells.js loads after settings.js');
  ok(index.indexOf('js/bowlingspells.js') < index.indexOf('js/app.js'), 'bowlingspells.js loads before app.js');
  has(app, 'BowlingSpells.inningsHTML', 'scorecard spells rendered');
  has(app, "'<h3>' + T('match.bowlingSpells') + '</h3>'", 'scorecard section heading localized');
  has(app, 'BowlingSpells.tournamentBowlingAnalysis', 'tournament analysis computed');
  has(app, 'Bowling spells & phases', 'Stats card rendered');
  has(app, 'bowlingSpells: BowlingSpells.analyseInnings', 'PDF model passes analysis');
  ok(app.indexOf('Partnerships.partnershipsHTML') < app.indexOf('BowlingSpells.inningsHTML') &&
     app.indexOf('BowlingSpells.inningsHTML') < app.indexOf("T('match.ballByBall')"),
     'spells sit between partnerships and ball by ball');
  has(i18n, "'match.bowlingSpells': 'Bowling spells & phases'", 'English heading key');
  has(i18n, "'match.bowlingSpells': 'বোলিং স্পেল ও ধাপ'", 'Bangla heading key');
  const spellCss = css.slice(css.indexOf('.spell-best'), css.indexOf('.spell-best') + 220);
  ok(spellCss.indexOf('#') === -1, 'spell styles use tokens, no hard-coded colours');
  const mod = fs.readFileSync(path.join(root, 'public/js/bowlingspells.js'), 'utf8');
  ok(mod.indexOf('no-print') === -1, 'spells print with the scorecard (no no-print hiding)');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
