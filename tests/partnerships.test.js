/*
 * tests/partnerships.test.js — Node tests for js/partnerships.js:
 * partnership (stand) statistics per innings and the tournament
 * highest-partnerships list. Run: node tests/partnerships.test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const Settings = require('../public/js/settings.js');
const Scoring = require('../public/js/scoring.js');
const Partnerships = require('../public/js/partnerships.js');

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

function mkSettings(over) {
  return Object.assign({}, Settings.DEFAULT_SETTINGS,
    { oversPerInnings: 5, playersPerTeam: 5, squadSize: 5 }, over || {});
}
const NAMES = {};
['a1', 'a2', 'a3', 'a4', 'a5', 'b1', 'b2', 'b3', 'b4', 'b5'].forEach(id => { NAMES[id] = id.toUpperCase(); });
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
    if (spec.swap) {
      const r = Scoring.applySwap(st, { type: 'swap' });
      if (!r.ok) throw new Error('swap failed: ' + r.error);
      stored.push({ type: 'swap' });
      return;
    }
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
  return { meta: { battingTeamId: opts.battingTeamId, bowlingTeamId: opts.bowlingTeamId,
      battingOrder: opts.battingOrder, bowlingXI: opts.bowlingXI,
      openingStrikerId: opts.striker, openingNonStrikerId: opts.nonStriker,
      openingBowlerId: opts.bowler, target: opts.target == null ? null : opts.target, balls: stored },
    state: st };
}
function standsOf(inn) {
  const st = Scoring.replay(Scoring.configForInnings(inn.meta, inn.settings || mkSettings(), NAMES), inn.meta.balls);
  return { stands: Partnerships.computePartnerships(st, NAMES), state: st };
}
function batOf(stand, pid) { return stand.batters.filter(b => b.playerId === pid)[0]; }

test('opening stand broken by a wicket: runs, balls, split, extras, score at fall', () => {
  const inn = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings: mkSettings(), balls: [
      { batRuns: 4 }, { batRuns: 1 }, { batRuns: 6 },
      { extraType: 'wide', extraRuns: 1 }, { batRuns: 2 },
      { wicket: { type: 'bowled' } },
      { batRuns: 1, incoming: 'a3' }, { batRuns: 4, nextBowler: 'b4' }
    ] });
  const { stands, state } = standsOf(inn);
  eq(stands.length, 2, 'two stands');
  const s1 = stands[0];
  eq(s1.wicket, 1, 'first-wicket stand');
  eq(s1.runs, 15, 'stand runs 4+1+6+2(wide)+2+0');
  eq(s1.balls, 5, 'balls faced excludes the wide');
  eq(s1.legalBalls, 5, 'legal balls');
  eq(s1.extras, 2, 'extras = wide runs');
  eq(s1.startScore, 0, 'starts at 0');
  eq(s1.endScore, 15, 'score at fall');
  eq(s1.wicketsAtEnd, 1, 'one wicket down');
  eq(s1.endOvers, '0.5', 'overs at fall');
  eq(s1.outPlayerId, 'a1', 'a1 out');
  eq(s1.dismissal, 'bowled', 'dismissal kind');
  eq(s1.unbroken, false, 'broken stand');
  eq(s1.runRate, 18, 'run rate 15 off 5 legal balls');
  const a1 = batOf(s1, 'a1'), a2 = batOf(s1, 'a2');
  eq(a1.runs, 7, 'a1 runs in stand 4+1+2');
  eq(a1.balls, 4, 'a1 balls 4,1,2,W');
  eq(a1.fours, 1, 'a1 four');
  eq(a1.out, true, 'a1 marked out');
  eq(a2.runs, 6, 'a2 runs in stand');
  eq(a2.balls, 1, 'a2 faced one ball (wide not faced)');
  eq(a2.sixes, 1, 'a2 six');
  eq(a2.out, false, 'a2 not out in stand');
  eq(a1.runs + a2.runs + s1.extras, s1.runs, 'split + extras = stand runs');
  eq(s1.batters[0].playerId, 'a1', 'batting order listing');
  const s2 = stands[1];
  eq(s2.wicket, 2, 'second-wicket stand');
  eq(s2.runs, 5, 'second stand runs 1+4');
  eq(s2.balls, 2, 'second stand balls');
  eq(s2.startScore, 15, 'second stand starts at 15');
  eq(s2.inProgress, true, 'live stand in progress');
  eq(s2.unbroken, false, 'live stand not yet unbroken');
  const sum = Scoring.summary(state);
  eq(s2.runs, sum.partnership.runs, 'live stand agrees with summary partnership runs');
  eq(s2.balls, sum.partnership.balls, 'live stand agrees with summary partnership balls');
  eq(stands.reduce((n, s) => n + s.runs, 0), sum.runs, 'stands sum to team total');
});

test('unbroken stands at target and at overs end', () => {
  const chase = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings: mkSettings(), target: 11, balls: [
      { batRuns: 6 }, { batRuns: 4 }, { batRuns: 1 }
    ] });
  const c = standsOf(chase).stands;
  eq(c.length, 1, 'one stand');
  eq(c[0].runs, 11, 'chase stand runs');
  eq(c[0].unbroken, true, 'target reached unbroken');
  eq(c[0].inProgress, false, 'innings over');
  eq(c[0].outPlayerId, null, 'nobody out');
  eq(c[0].wicketsAtEnd, 0, 'no wickets down');
  const overs = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings: mkSettings({ oversPerInnings: 1 }), balls: [
      { batRuns: 1 }, { batRuns: 1 }, { batRuns: 1 }, { batRuns: 1 }, { batRuns: 1 }, { batRuns: 1 }
    ] });
  overs.settings = mkSettings({ oversPerInnings: 1 });
  const o = standsOf(overs).stands;
  eq(o[0].unbroken, true, 'overs used up unbroken');
  eq(o[0].runs, 6, 'six singles');
  eq(batOf(o[0], 'a1').runs, 3, 'strike rotated each ball');
  eq(batOf(o[0], 'a2').runs, 3, 'a2 three singles');
});

test('retired hurt breaks the stand, keeps the wicket number, return starts fresh', () => {
  const inn = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings: mkSettings(), balls: [
      { batRuns: 2 },
      { wicket: { type: 'retiredhurt' } },
      { batRuns: 2, incoming: 'a3' },
      { wicket: { type: 'bowled' } },
      { batRuns: 4, incoming: 'a1' }
    ] });
  const { stands, state } = standsOf(inn);
  eq(stands.length, 3, 'three stands');
  eq(stands[0].wicket, 1, 'stand 1 is for wicket 1');
  eq(stands[0].retiredHurt, true, 'broken by retired hurt');
  eq(stands[0].dismissal, 'retired hurt', 'dismissal label');
  eq(stands[0].outPlayerId, 'a1', 'a1 retired');
  eq(stands[0].wicketsAtEnd, 0, 'no wicket fell');
  eq(batOf(stands[0], 'a1').out, false, 'retired is not out');
  eq(stands[1].wicket, 1, 'next stand keeps wicket number 1');
  eq(stands[1].runs, 2, 'second stand runs');
  eq(stands[1].outPlayerId, 'a3', 'a3 bowled');
  eq(stands[1].wicketsAtEnd, 1, 'first wicket now down');
  eq(stands[2].wicket, 2, 'third stand is for wicket 2');
  eq(batOf(stands[2], 'a1').runs, 4, 'returning a1 starts fresh in the new stand');
  eq(batOf(stands[2], 'a1').balls, 1, 'fresh balls count');
  eq(Scoring.summary(state).wickets, 1, 'engine agrees: one wicket');
});

test('run-out of the non-striker ends the stand with that batter out', () => {
  const inn = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings: mkSettings(), balls: [
      { batRuns: 1 },
      { batRuns: 1, wicket: { type: 'runout', outEnd: 'nonstriker', fielderId: 'b3' } }
    ] });
  const { stands } = standsOf(inn);
  eq(stands.length, 1, 'one closed stand (no new ball yet)');
  eq(stands[0].runs, 2, 'both singles count');
  eq(stands[0].outPlayerId, 'a1', 'non-striker at the run-out ball (a1 after the single) is out');
  eq(stands[0].dismissal, 'run out', 'dismissal label');
  eq(batOf(stands[0], 'a1').out, true, 'a1 marked out');
  eq(batOf(stands[0], 'a2').runs, 1, 'striker credited with the run-out ball run');
});

test('wides add runs but not balls faced; swap events never break a stand', () => {
  const inn = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings: mkSettings(), balls: [
      { extraType: 'wide' }, { extraType: 'wide', extraRuns: 2 },
      { batRuns: 2 }, { swap: true }, { batRuns: 3 }
    ] });
  const { stands, state } = standsOf(inn);
  eq(stands.length, 1, 'swap keeps one stand');
  eq(stands[0].runs, 9, '1 + 3 (wides) + 2 + 3');
  eq(stands[0].balls, 2, 'only two balls faced');
  eq(stands[0].legalBalls, 2, 'two legal balls');
  eq(stands[0].extras, 4, 'all wide runs are extras');
  eq(batOf(stands[0], 'a1').runs, 2, 'a1 faced the 2');
  eq(batOf(stands[0], 'a2').runs, 3, 'after swap a2 faced the 3');
  eq(stands[0].runs, Scoring.summary(state).partnership.runs, 'agrees with summary');
});

test('50 and 100 stand milestones', () => {
  const fifty = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings: mkSettings({ oversPerInnings: 2 }), balls: [
      { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 6 }, { batRuns: 1 },
      { batRuns: 6, nextBowler: 'b4' }, { batRuns: 6 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 5 }
    ] });
  fifty.settings = mkSettings({ oversPerInnings: 2 });
  const f = standsOf(fifty).stands[0];
  eq(f.runs, 52, '52 stand');
  eq(f.fifty, true, 'fifty flagged');
  eq(f.hundred, false, 'not a hundred');
  eq(f.milestone, 50, 'milestone 50');
  const balls = [];
  for (let i = 0; i < 17; i++) balls.push({ batRuns: 6, nextBowler: i === 6 ? 'b4' : (i === 12 ? 'b3' : undefined) });
  const hundred = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings: mkSettings(), balls });
  const h = standsOf(hundred).stands[0];
  eq(h.runs, 102, '102 stand');
  eq(h.hundred, true, 'hundred flagged');
  eq(h.milestone, 100, 'milestone 100');
});

test('custom boundary values drive fours/sixes in the stand split', () => {
  const settings = mkSettings({ boundaryFourRuns: 5, boundarySixRuns: 8 });
  const inn = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings, balls: [
      { batRuns: 5 }, { batRuns: 8 }, { batRuns: 4 }
    ] });
  inn.settings = settings;
  const s = standsOf(inn).stands[0];
  const a1 = batOf(s, 'a1'), a2 = batOf(s, 'a2');
  eq(a1.fours, 1, '5 counts as the custom four');
  eq(a1.runs, 5, 'a1 faced only the 5 (odd runs swap strike)');
  eq(a2.sixes, 1, '8 counts as the custom six');
  eq(a2.runs, 12, 'a2 faced the 8 and the 4');
  eq(s.runs, 17, 'stand runs unchanged');
});

test('empty innings: no partnerships, empty HTML', () => {
  const st = Scoring.createState({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5,
    bowlingXI: B5, openingStrikerId: 'a1', openingNonStrikerId: 'a2', openingBowlerId: 'b5',
    settings: mkSettings(), target: null, playerNames: NAMES });
  eq(Partnerships.computePartnerships(st, NAMES).length, 0, 'no stands before the first ball');
  eq(Partnerships.partnershipsHTML(st, NAMES), '', 'no HTML before the first ball');
  eq(Partnerships.highestPartnershipsHTML({ top: [], byWicket: [] }), '', 'no highest HTML when empty');
  const none = Partnerships.highestPartnerships({ teams: [], players: [] }, [], {}, {});
  eq(none.top.length, 0, 'no top stands');
  eq(none.byWicket.length, 10, 'by-wicket always has 10 slots');
  ok(none.byWicket.every(x => x === null), 'all by-wicket slots empty');
});

const TOURNAMENT = { id: 't1', name: 'Cup',
  teams: [{ id: 'A', name: 'Alpha' }, { id: 'B', name: 'Beta' }],
  players: A5.map(id => ({ id, name: NAMES[id], teamId: 'A' }))
    .concat(B5.map(id => ({ id, name: NAMES[id], teamId: 'B' }))) };
function mkMatch(id, date, innings, status) {
  return { id, tournamentId: 't1', teamAId: 'A', teamBId: 'B', status: status || 'completed',
    date, playingXI: { A: A5.slice(), B: B5.slice() },
    _score: { matchId: id, innings, currentInnings: innings.length - 1, status: status || 'completed' } };
}
function highestOf(matches) {
  const scores = {};
  matches.forEach(m => { scores[m.id] = m._score; });
  return Partnerships.highestPartnerships(TOURNAMENT, matches, scores, { settings: mkSettings() });
}

test('highest partnerships: ordering, tie-breaks, by-wicket bests, super-over exclusion', () => {
  // m1 (earlier): A opening stand 30 off 6 (unbroken, overs end), B stand 12.
  const m1inn1 = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings: mkSettings({ oversPerInnings: 1 }), target: 30, balls: [
      { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 5 }, { batRuns: 1 }
    ] }).meta;
  const m1inn2 = makeInnings({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B5, bowlingXI: A5,
    striker: 'b1', nonStriker: 'b2', bowler: 'a5', settings: mkSettings({ oversPerInnings: 1 }), target: 31, balls: [
      { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }
    ] }).meta;
  // Super over with a 36-run stand — must never appear.
  const so = Scoring.buildSuperOverMeta({ round: 1, part: 1, battingTeamId: 'A', bowlingTeamId: 'B',
    batters: ['a1', 'a2', 'a3'], bowlingXI: B5, bowlerId: 'b5' });
  so.balls = [6, 6, 6, 6, 6, 6].map(r => ({ batRuns: r, extraType: null, extraRuns: 0, wicket: null,
    bowlerId: 'b5', strikerId: 'a1', nonStrikerId: 'a2' }));
  const m1 = mkMatch('m1', '2026-12-01', [m1inn1, m1inn2, so]);
  // m2 (later): A chase stand 30 off 5 (fewer balls wins the tie).
  const m2inn1 = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings: mkSettings({ oversPerInnings: 1 }), target: 30, balls: [
      { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }
    ] }).meta;
  const m2 = mkMatch('m2', '2026-12-03', [m2inn1]);
  // m3 (live): B stand 30 off 6 — same runs+balls as m1's, later date loses.
  const m3inn1 = makeInnings({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B5, bowlingXI: A5,
    striker: 'b1', nonStriker: 'b2', bowler: 'a5', settings: mkSettings(), balls: [
      { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 0 }
    ] }).meta;
  const m3 = mkMatch('m3', '2026-12-05', [m3inn1], 'live');
  const res = highestOf([m3, m1, m2]);
  eq(res.matchesCounted, 3, 'live match counted too');
  ok(res.top.every(e => e.runs !== 36), 'super-over 36 stand excluded');
  eq(res.top[0].matchId, 'm2', '30 off 5 balls beats 30 off 6');
  eq(res.top[0].runs, 30, 'top stand 30');
  eq(res.top[0].balls, 5, 'm2: five sixes, target reached');
  eq(res.top[1].matchId, 'm1', 'equal runs+balls: earlier date (m1) before m3');
  eq(res.top[2].matchId, 'm3', 'm3 third');
  eq(res.top[2].inProgress, true, 'live stand flagged in progress');
  eq(res.top[1].unbroken, true, 'm1 stand unbroken at overs end');
  eq(res.top[0].teamName, 'Alpha', 'team named');
  eq(res.top[0].opponentName, 'Beta', 'opponent named');
  eq(res.top[0].batterNames, 'A1 & A2', 'pair named');
  eq(res.byWicket[0].matchId, 'm2', 'best 1st-wicket stand is m2');
  ok(res.byWicket.slice(1).every(x => x === null), 'no stands beyond wicket 1 in these matches');
  eq(res.top[3].runs, 12, 'B 12 stand fourth');
});

test('highest list: fewer balls wins a runs tie', () => {
  const slow = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings: mkSettings({ oversPerInnings: 1 }), balls: [
      { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 0 }
    ] }).meta;
  const fast = makeInnings({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B5, bowlingXI: A5,
    striker: 'b1', nonStriker: 'b2', bowler: 'a5', settings: mkSettings(), balls: [
      { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 2 }
    ] }).meta;
  const res = highestOf([mkMatch('m1', '2026-12-01', [slow]), mkMatch('m2', '2026-12-02', [fast])]);
  eq(res.top[0].runs, 20, 'both stands 20');
  eq(res.top[0].matchId, 'm2', '20 off 4 beats 20 off 6 despite later date');
  eq(res.top[0].balls, 4, 'four balls');
});

test('scorecard HTML: table content, milestone badge, escaping', () => {
  const inn = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings: mkSettings({ oversPerInnings: 2 }), balls: [
      { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 6 }, { batRuns: 1 },
      { batRuns: 6, nextBowler: 'b4' }, { batRuns: 6 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 4 }, { batRuns: 5 }
    ] });
  inn.settings = mkSettings({ oversPerInnings: 2 });
  const { state } = standsOf(inn);
  const html = Partnerships.partnershipsHTML(state, NAMES);
  has(html, '<th class="num">Wkt</th>', 'wicket column');
  has(html, 'A1 52 (12b)', 'per-batter line');
  has(html, '<strong>52*</strong>', 'unbroken runs starred');
  has(html, '50 stand', 'milestone badge');
  has(html, 'unbroken*', 'unbroken noted');
  has(html, 'pship-milestone', 'milestone row class');
  const evil = Object.assign({}, NAMES, { a1: '<script>alert(1)</script>' });
  const evilState = Scoring.replay(Scoring.configForInnings(inn.meta, inn.settings, evil), inn.meta.balls);
  const evilHtml = Partnerships.partnershipsHTML(evilState, evil);
  ok(evilHtml.indexOf('<script>') === -1, 'names escaped');
  has(evilHtml, '&lt;script&gt;', 'escaped form present');
});

test('highest HTML: match links, by-wicket table, live marker', () => {
  const inn = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings: mkSettings(), balls: [
      { batRuns: 6 }, { batRuns: 6 }, { wicket: { type: 'bowled' } },
      { batRuns: 4, incoming: 'a3' }, { batRuns: 4 }
    ] }).meta;
  const res = highestOf([mkMatch('m9', '2026-12-04', [inn], 'live')]);
  const html = Partnerships.highestPartnershipsHTML(res, { titleFor: id => 'Alpha v Beta (' + id + ')' });
  has(html, 'href="#/match/m9"', 'match link');
  has(html, 'Alpha v Beta (m9)', 'match title used');
  has(html, 'Best partnership by wicket', 'by-wicket section');
  has(html, '<strong>12</strong>', 'broken 12 stand unstarred');
  has(html, '<strong>8*</strong>', 'live 8 stand starred');
  has(html, 'super-over stands never count', 'exclusion noted');
});

test('UI wiring: script load order, scorecard + Stats hooks, token-only styles', () => {
  const root = path.join(__dirname, '..');
  const index = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'public/css/styles.css'), 'utf8');
  ok(index.indexOf('js/scoring.js') < index.indexOf('js/partnerships.js'), 'partnerships.js loads after scoring.js');
  ok(index.indexOf('js/settings.js') < index.indexOf('js/partnerships.js'), 'partnerships.js loads after settings.js');
  ok(index.indexOf('js/partnerships.js') < index.indexOf('js/app.js'), 'partnerships.js loads before app.js');
  has(app, 'Partnerships.partnershipsHTML', 'scorecard partnerships rendered');
  has(app, "'<h3>' + T('match.partnerships') + '</h3>'", 'scorecard section heading (localized since v9.23.0)');
  has(app, 'Partnerships.highestPartnerships', 'highest list computed');
  has(app, 'Highest partnerships', 'Stats card rendered');
  ok(app.indexOf("T('match.fallOfWickets')") < app.indexOf('Partnerships.partnershipsHTML') &&
     app.indexOf('Partnerships.partnershipsHTML') < app.indexOf("T('match.ballByBall')"),
     'partnerships sit between fall of wickets and ball by ball');
  const pshipCss = css.slice(css.indexOf('.pship-milestone'), css.indexOf('.pship-milestone') + 200);
  ok(pshipCss.indexOf('#') === -1, 'partnership styles use tokens, no hard-coded colours');
  const mod = fs.readFileSync(path.join(root, 'public/js/partnerships.js'), 'utf8');
  ok(mod.indexOf('no-print') === -1, 'partnerships print with the scorecard (no no-print hiding)');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
