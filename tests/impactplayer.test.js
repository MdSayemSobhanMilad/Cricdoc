/*
 * tests/impactplayer.test.js — Impact player (FR-SCO-38): named at
 * setup outside the XI, brought in once to replace an XI player
 * who then takes no further part. Covers engine validation and
 * replay, batting/bowling eligibility after the swap, stats
 * inclusion, undo/redo of the substitution event, commentary, and
 * UI/backend wiring.
 * Run: node tests/impactplayer.test.js
 */
'use strict';

function makeStorage() {
  const map = new Map();
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k),
    key: i => { const keys = [...map.keys()]; return i < keys.length ? keys[i] : null; },
    get length() { return map.size; },
    _map: map
  };
}
global.localStorage = makeStorage();
global.sessionStorage = makeStorage();

const fs = require('fs');
const path = require('path');
const Scoring = require('../public/js/scoring.js');
const ImpactPlayer = require('../public/js/impactplayer.js');
const Commentary = require('../public/js/commentary.js');
require('../public/js/settings.js');
require('../public/js/permissions.js');
const Storage = require('../public/js/storage.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok - ' + name); }
  catch (e) { failed++; console.log('  FAIL - ' + name + '\n       ' + e.message); }
}
function eq(a, b, m) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || '') + ' expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a)); }
function ok(c, m) { if (!c) throw new Error(m || 'assertion failed'); }
function has(s, sub, m) { ok(String(s).includes(sub), (m || 'missing') + ': ' + sub); }

const NAMES = { a1: 'A One', a2: 'A Two', a3: 'A Three', a4: 'A Four', a5: 'A Five', ax: 'A Impact',
  b1: 'B One', b2: 'B Two', b3: 'B Three', b4: 'B Four', b5: 'B Five', bx: 'B Impact' };

function cfg(extra) {
  return Object.assign({
    battingTeamId: 'A', bowlingTeamId: 'B',
    battingOrder: ['a1', 'a2', 'a3', 'a4', 'a5'],
    bowlingXI: ['b1', 'b2', 'b3', 'b4', 'b5'],
    openingStrikerId: 'a1', openingNonStrikerId: 'a2', openingBowlerId: 'b1',
    settings: { oversPerInnings: 5, playersPerTeam: 5 },
    target: null, maxWickets: 4,
    impactPlayers: { A: 'ax', B: 'bx' }, impactUsed: {},
    playerNames: NAMES
  }, extra || {});
}
function ball(st, runs, wicket) {
  return { batRuns: runs || 0, extraType: null, extraRuns: 0, wicket: wicket || null,
    bowlerId: st.bowlerId, strikerId: st.strikerId, nonStrikerId: st.nonStrikerId };
}
function playBalls(st, list) {
  list.forEach(b => {
    const r = Scoring.applyBall(st, b);
    if (!r.ok) throw new Error('ball rejected: ' + r.error);
  });
}

test('collectSubs / effectiveXI / namedFor derive from the score record', () => {
  const score = { innings: [
    { balls: [{ batRuns: 1 }, { type: 'impact', teamId: 'B', inId: 'bx', outId: 'b5', at: 'x' }] },
    { balls: [{ type: 'impact', teamId: 'A', inId: 'ax', outId: 'a4', betweenInnings: true }] }
  ] };
  const subs = ImpactPlayer.collectSubs(score);
  eq(subs.length, 2);
  eq(subs[0].inningsIndex, 0); eq(subs[1].betweenInnings, true);
  eq(ImpactPlayer.subForTeam(score, 'A').outId, 'a4');
  eq(ImpactPlayer.subForTeam(score, 'ZZ'), null);
  eq(ImpactPlayer.effectiveXI(['b1', 'b2', 'b3', 'b4', 'b5'], subs, 'B'), ['b1', 'b2', 'b3', 'b4', 'bx']);
  eq(ImpactPlayer.effectiveXI(['a1', 'a2', 'a3', 'a4', 'a5'], subs, 'A'), ['a1', 'a2', 'a3', 'a5', 'ax']);
  const m = { playingXI: { A: ['a1', 'a2'] }, impactPlayers: { A: 'ax', B: 'b1' } };
  eq(ImpactPlayer.namedFor(m, 'A'), 'ax');
  eq(ImpactPlayer.namedFor({ playingXI: { B: ['b1', 'b2'] }, impactPlayers: { B: 'b1' } }, 'B'), null); // stale: in XI
  eq(ImpactPlayer.namedFor({}, 'A'), null);
});

test('batting-team substitution: replaced player cannot bat, impact player can and scores', () => {
  const st = Scoring.createState(cfg());
  playBalls(st, [ball(st, 1), ball(st, 0)]); // a1 scores 1, strike swaps... a2 faces ball 2
  const r = Scoring.applyImpact(st, { type: 'impact', teamId: 'A', inId: 'ax', outId: 'a4' });
  ok(r.ok, r.error);
  const avail = Scoring.getAvailableBatters(st);
  ok(avail.indexOf('a4') === -1, 'replaced player not available');
  ok(avail.indexOf('ax') !== -1, 'impact player available');
  eq(st.config.battingOrder, ['a1', 'a2', 'a3', 'a5', 'ax']);
  // Wicket falls; impact player comes in and scores.
  playBalls(st, [ball(st, 0, { type: 'bowled', outEnd: 'striker', outPlayerId: st.strikerId })]);
  ok(st.pendingBatterEnd, 'batter due');
  const inRes = Scoring.setIncomingBatter(st, 'ax');
  ok(inRes.ok, inRes.error);
  playBalls(st, [ball(st, 4), ball(st, 2)]);
  const card = Scoring.battingCard(st);
  const ax = card.filter(b => b.playerId === 'ax')[0];
  eq(ax.runs, 6);
  eq(ax.isImpactIn, true);
  ok(!card.some(b => b.playerId === 'a4'), 'replaced player never batted');
  eq(Scoring.summary(st).impactSubs.length, 1);
});

test('bowling-team substitution: replaced bowler cannot bowl, impact bowler can', () => {
  const st = Scoring.createState(cfg());
  // b1 bowls over 1 (6 dots).
  for (let i = 0; i < 6; i++) playBalls(st, [ball(st, 0)]);
  ok(st.pendingBowler, 'bowler change due');
  const r = Scoring.applyImpact(st, { type: 'impact', teamId: 'B', inId: 'bx', outId: 'b5' });
  ok(r.ok, r.error);
  const elig = Scoring.getEligibleBowlers(st, st.config.bowlingXI);
  ok(!elig.some(e => e.playerId === 'b5'), 'replaced bowler gone from picker');
  const bx = elig.filter(e => e.playerId === 'bx')[0];
  ok(bx && bx.eligible, 'impact bowler eligible');
  ok(Scoring.setBowler(st, 'bx').ok);
  playBalls(st, [ball(st, 0, { type: 'bowled', outEnd: 'striker', outPlayerId: st.strikerId })]);
  const bowl = Scoring.bowlingCard(st).filter(b => b.playerId === 'bx')[0];
  eq(bowl.wickets, 1);
  eq(bowl.isImpactIn, true);
});

test('validation: crease, current-over bowler, one-per-team, naming, super over', () => {
  const st = Scoring.createState(cfg());
  playBalls(st, [ball(st, 1)]); // b1 has bowled in this over; a2 now striker
  let v = Scoring.validateImpact(st, { teamId: 'A', inId: 'ax', outId: st.strikerId });
  ok(!v.ok); has(v.error, 'currently batting');
  v = Scoring.validateImpact(st, { teamId: 'B', inId: 'bx', outId: 'b1' });
  ok(!v.ok); has(v.error, 'bowled in this over');
  v = Scoring.validateImpact(st, { teamId: 'A', inId: 'a3', outId: 'a4' });
  ok(!v.ok); has(v.error, 'Only the named impact player');
  v = Scoring.validateImpact(st, { teamId: 'A', inId: 'ax', outId: 'zz' });
  ok(!v.ok); has(v.error, 'playing XI');
  // Legal sub, then a second one is refused.
  ok(Scoring.applyImpact(st, { type: 'impact', teamId: 'A', inId: 'ax', outId: 'a5' }).ok);
  v = Scoring.validateImpact(st, { teamId: 'A', inId: 'ax', outId: 'a4' });
  ok(!v.ok); has(v.error, 'already been used');
  // Unnamed team.
  const st2 = Scoring.createState(cfg({ impactPlayers: { A: 'ax' } }));
  v = Scoring.validateImpact(st2, { teamId: 'B', inId: 'bx', outId: 'b5' });
  ok(!v.ok); has(v.error, 'No impact player is named');
  // Super over.
  const st3 = Scoring.createState(cfg({ superOver: true }));
  v = Scoring.validateImpact(st3, { teamId: 'A', inId: 'ax', outId: 'a5' });
  ok(!v.ok); has(v.error, 'super over');
});

test('replacing the bowler picked for the next over vacates the pick', () => {
  const st = Scoring.createState(cfg());
  for (let i = 0; i < 6; i++) playBalls(st, [ball(st, 0)]);
  ok(Scoring.setBowler(st, 'b2').ok); // b2 picked, no ball bowled yet
  const r = Scoring.applyImpact(st, { type: 'impact', teamId: 'B', inId: 'bx', outId: 'b2' });
  ok(r.ok, r.error);
  eq(st.bowlerId, null);
  eq(st.pendingBowler, true);
  ok(Scoring.setBowler(st, 'bx').ok);
});

test('between-innings substitution: allowed at the break, refused without the flag', () => {
  const st = Scoring.createState(cfg({ settings: { oversPerInnings: 1, playersPerTeam: 5 } }));
  for (let i = 0; i < 6; i++) playBalls(st, [ball(st, 1)]);
  ok(st.inningsEnded, 'innings ended on overs');
  let v = Scoring.validateImpact(st, { teamId: 'B', inId: 'bx', outId: 'b5' });
  ok(!v.ok); has(v.error, 'Innings has ended');
  const r = Scoring.applyImpact(st, { type: 'impact', teamId: 'B', inId: 'bx', outId: 'b5', betweenInnings: true });
  ok(r.ok, r.error);
  eq(st.config.bowlingXI, ['b1', 'b2', 'b3', 'b4', 'bx']);
});

test('replay reproduces the substitution exactly (undo by truncation)', () => {
  const st = Scoring.createState(cfg());
  playBalls(st, [ball(st, 2)]);
  ok(Scoring.applyImpact(st, { type: 'impact', teamId: 'A', inId: 'ax', outId: 'a3' }).ok);
  playBalls(st, [ball(st, 0, { type: 'caught', outEnd: 'striker', outPlayerId: st.strikerId, fielderId: 'b2' })]);
  ok(Scoring.setIncomingBatter(st, 'ax').ok);
  playBalls(st, [ball(st, 6)]);
  const replayed = Scoring.replay(cfg(), st.balls);
  eq(replayed.replayErrors, []);
  eq(replayed.config.battingOrder, st.config.battingOrder);
  eq(replayed.impactSubs.length, 1);
  eq(Scoring.battingCard(replayed).filter(b => b.playerId === 'ax')[0].runs, 6);
  // Undo = drop the last event: truncating the impact event and
  // everything after restores the original XI.
  const truncated = Scoring.replay(cfg(), st.balls.slice(0, 1));
  eq(truncated.config.battingOrder, ['a1', 'a2', 'a3', 'a4', 'a5']);
  eq(truncated.impactSubs.length, 0);
});

test('storage ops: applyImpactSub, undo pops it, redo restores it', () => {
  const score = { matchId: 'm1', status: 'live', currentInnings: 0,
    innings: [{ battingTeamId: 'A', bowlingTeamId: 'B', balls: [{ batRuns: 1 }] }] };
  let res = Storage.scoreOps.applyImpactSub(score, [], { teamId: 'A', inId: 'ax', outId: 'a4', at: 't' });
  ok(res.ok);
  eq(ImpactPlayer.collectSubs(res.newScore).length, 1);
  eq(res.newRedo, []);
  const undone = Storage.scoreOps.applyUndo(res.newScore, res.newRedo, 'live');
  ok(undone.ok);
  eq(undone.undoneImpact, true);
  eq(ImpactPlayer.collectSubs(undone.newScore).length, 0);
  const redone = Storage.scoreOps.applyRedo(undone.newScore, undone.newRedo, 'live');
  ok(redone.ok);
  eq(redone.redoneImpact, true);
  eq(ImpactPlayer.collectSubs(redone.newScore).length, 1);
  eq(Storage.ballCount(redone.newScore), 1); // impact event is not a ball
});

test('commentary narrates the substitution', () => {
  const st = Scoring.createState(cfg());
  playBalls(st, [ball(st, 1)]);
  ok(Scoring.applyImpact(st, { type: 'impact', teamId: 'B', inId: 'bx', outId: 'b5' }).ok);
  const entries = Commentary.commentaryEntries(st, NAMES, { teamName: 'Alpha', teamNames: { A: 'Alpha', B: 'Beta' } });
  const imp = entries.filter(e => e.type === 'impact')[0];
  ok(imp, 'impact entry present');
  has(imp.text, 'Impact player: B Impact replaces B Five for Beta');
  const html = Commentary.commentaryHTML(st, NAMES, { teamName: 'Alpha', teamNames: { A: 'Alpha', B: 'Beta' } });
  has(html, 'Impact');
});

test('legacy innings without impact fields replay unchanged', () => {
  const legacy = cfg({ impactPlayers: undefined, impactUsed: undefined });
  const st = Scoring.replay(legacy, [{ batRuns: 4, extraType: null, extraRuns: 0, wicket: null, bowlerId: 'b1', strikerId: 'a1', nonStrikerId: 'a2' }]);
  eq(st.replayErrors, []);
  eq(st.impactSubs, []);
  const v = Scoring.validateImpact(st, { teamId: 'A', inId: 'ax', outId: 'a5' });
  ok(!v.ok); has(v.error, 'No impact player is named');
});

test('wiring: setup naming, scoring card/modal, backend op, PDF marker', () => {
  const root = path.join(__dirname, '..');
  const app = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf8');
  has(app, 'data-impact-team');
  has(app, 'impactCardHTML');
  has(app, 'data-impact-bring');
  has(app, 'scoreImpactSub');
  has(app, 'ImpactPlayer.effectiveXI');
  has(app, "T('match.bringImpact'");
  const backend = fs.readFileSync(path.join(root, 'public/js/backend.js'), 'utf8');
  has(backend, 'scoreImpactSub');
  has(backend, 'validateImpact');
  const storage = fs.readFileSync(path.join(root, 'public/js/storage.js'), 'utf8');
  has(storage, 'applyImpactSub');
  const index = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  has(index, 'js/impactplayer.js');
  const pdf = fs.readFileSync(path.join(root, 'public/js/pdf.js'), 'utf8');
  has(pdf, 'Impact player: ');
  has(pdf, "(Impact)'");
  const i18n = fs.readFileSync(path.join(root, 'public/js/i18n.js'), 'utf8');
  has(i18n, "'match.bringImpact'");
  has(i18n, "'setup.shortLine'");
});

console.log('\nimpactplayer: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
