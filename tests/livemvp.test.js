/*
 * tests/livemvp.test.js — Node tests for js/livemvp.js: the live
 * MVP race (per-ball impact leader, lead changes, biggest jump,
 * contenders, win-bonus swing, completed/empty states, HTML).
 * Run: node tests/livemvp.test.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const Settings = require('../public/js/settings.js');
const Scoring = require('../public/js/scoring.js');
const Stats = require('../public/js/stats.js');
const LiveMvp = require('../public/js/livemvp.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok - ' + name); }
  catch (e) { failed++; console.log('  FAIL - ' + name + '\n       ' + e.message); }
}
function eq(a, e, m) { if (a !== e) throw new Error((m || '') + ' expected ' + JSON.stringify(e) + ' got ' + JSON.stringify(a)); }
function ok(c, m) { if (!c) throw new Error(m || 'assertion failed'); }
function has(h, n, m) { ok(h.indexOf(n) !== -1, m || ('missing: ' + n)); }

function mkSettings(over) {
  return Object.assign({}, Settings.DEFAULT_SETTINGS,
    { oversPerInnings: 2, playersPerTeam: 5, squadSize: 5 }, over || {});
}
const NAMES = {};
['a1', 'a2', 'a3', 'a4', 'a5', 'b1', 'b2', 'b3', 'b4', 'b5'].forEach(id => { NAMES[id] = id.toUpperCase(); });
const TEAM_NAMES = { A: 'Alpha', B: 'Beta' };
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
function ctx(settings) { return { settings, playerNames: NAMES, teamNames: TEAM_NAMES }; }

// Live: a1 smashes 30 off 6 (4,4,6,6,4,6=30 + 3 fours + 3*2 sixes + SR20 = 59? compute: 30+3+6+20=59)
// b5 takes no wickets. Then a1 out bowled by b5 in over 2 -> b5 gets 25.
function liveMatch() {
  const settings = mkSettings();
  const inn1 = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings, balls: [
      { batRuns: 4 }, { batRuns: 4 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 4 }, { batRuns: 6 },
      { wicket: { type: 'bowled' }, nextBowler: 'b4' }
    ] });
  const match = { id: 'lm1', tournamentId: 't1', teamAId: 'A', teamBId: 'B', status: 'live',
    playingXI: { A: A5.slice(), B: B5.slice() }, result: null };
  return { match, score: { matchId: 'lm1', innings: [inn1], currentInnings: 0, status: 'live' }, settings };
}

test('live race: leader agrees with computeMatchImpact and has no win bonus yet', () => {
  const { match, score, settings } = liveMatch();
  const race = LiveMvp.computeLiveMvp(match, score, ctx(settings));
  const impact = Stats.computeMatchImpact(match, score, ctx(settings));
  eq(race.status, 'live');
  eq(race.balls, 7);
  eq(race.leader.playerId, impact.ranked[0].playerId, 'leader matches impact');
  eq(race.leader.playerId, 'a1');
  eq(race.leader.bonus, 0, 'no win bonus while live');
  ok(race.winBonusPending);
  eq(race.leader.total, impact.ranked[0].total);
  ok(race.gap > 0);
  eq(race.runnerUp.playerId, 'b4', 'b4 took the wicket');
  eq(race.rows[1].behind, race.gap);
  eq(race.rows[1].needsToLead, race.gap + 1);
});

test('timeline: one point per ball, leader tracked, biggest jump found', () => {
  const { match, score, settings } = liveMatch();
  const race = LiveMvp.computeLiveMvp(match, score, ctx(settings));
  eq(race.timeline.length, 7);
  eq(race.timeline[0].leaderId, 'a1', 'a1 leads after the first four');
  eq(race.timeline[0].label, 'Inn 1 · 0.1');
  eq(race.timeline[6].label, 'Inn 1 · 1.1');
  ok(race.biggestJump.points >= 25, 'wicket ball jump at least 25: ' + JSON.stringify(race.biggestJump));
  eq(race.biggestJump.playerId, 'b4');
  eq(race.biggestJump.label, 'Inn 1 · 1.1');
  ok(race.leaderSince && race.leaderSince.playerId === 'a1');
  eq(race.leadChanges.length, 0, 'a1 led throughout');
});

test('lead change: a bowler overtaking the batter is recorded with its ball', () => {
  const settings = mkSettings();
  // a1 scores 10 off 6 (leader early), then b4 takes 2 wickets in over 2 -> 50 pts, overtakes.
  const inn1 = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings, balls: [
      { batRuns: 4 }, { batRuns: 4 }, { batRuns: 1 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 1 },
      { wicket: { type: 'bowled' }, nextBowler: 'b4' },
      { wicket: { type: 'bowled' }, incoming: 'a3' }
    ] });
  const match = { id: 'lm2', tournamentId: 't1', teamAId: 'A', teamBId: 'B', status: 'live',
    playingXI: { A: A5.slice(), B: B5.slice() }, result: null };
  const race = LiveMvp.computeLiveMvp(match, { innings: [inn1] }, ctx(settings));
  eq(race.leader.playerId, 'b4');
  ok(race.leadChanges.length >= 1, 'a lead change was recorded');
  const last = race.leadChanges[race.leadChanges.length - 1];
  eq(last.playerId, 'b4');
  eq(last.previousLeaderId, 'a1');
  eq(last.label, 'Inn 1 · 1.1', 'first wicket ball already passes a1 (25 > 12)');
  eq(race.leaderSince.label, 'Inn 1 · 1.1');
  ok(race.contenders.length >= 0);
  const a1row = race.rows.filter(r => r.playerId === 'a1')[0];
  ok(a1row.behind > 0);
});

test('contender flag: within one wicket (25 pts) of the leader', () => {
  const settings = mkSettings();
  const inn1 = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings, balls: [
      { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 1 },
      { batRuns: 6, nextBowler: 'b4' }, { batRuns: 6 },
      { wicket: { type: 'bowled' } },
      { wicket: { type: 'bowled' }, incoming: 'a3' },
      { batRuns: 0, incoming: 'a4' }, { batRuns: 0 }
    ] });
  const match = { id: 'lm3', tournamentId: 't1', teamAId: 'A', teamBId: 'B', status: 'live',
    playingXI: { A: A5.slice(), B: B5.slice() }, result: null };
  const race = LiveMvp.computeLiveMvp(match, { innings: [inn1] }, ctx(settings));
  // a1: 43 runs + 14 six-bonus = 57 (8 balls, no SR tier; the single off ball 6 keeps him on strike).
  // b4: 50. Gap 7 <= 25 -> contender.
  eq(race.leader.playerId, 'a1');
  eq(race.gap, 7);
  eq(race.contenders.length, 1);
  eq(race.contenders[0].playerId, 'b4');
  eq(race.contenders[0].needsToLead, 8);
});

test('completed: win bonus applied, swing detected, stored MoM compared', () => {
  const settings = mkSettings();
  // B's b4 takes 2 wickets (50). A's a1 scores 45ish. A wins -> +10 to A players.
  // Construct: inn1 A: a1 4x6=24... need a1 play-alone behind b4 but ahead after +10.
  // a1: 6,6,6,6,6,6 = 36+12+20=68 too much. Use 4,4,4,4,4,4=24+6+20(SR400)=50; then out -> 50.
  // b4: 2 wkts = 50. Level on play; tie-break: winner A -> a1 ahead after bonus. Hmm leader same.
  // Instead a1: 24 runs no SR? SR needs 10 balls. a1 30 off 12: 4,4,4,4,4,4,1,1,1,1,1,1 = 30+6 fours=36, SR 250 -> +20 = 56. Too much.
  // a1: 20 off 12 (4,4,4,4,4,0,0,0,0,0,0,0): 20+5+SR166->+10 = 35. b4 2 wkts=50. a1 +10 = 45 < 50 no swing.
  // a1: 28 off 12: 4*7=28+7=35 SR233 +20 = 55. b4 50. a1 already leads.
  // Target: a1 play 41..49, b4 play 50, a1 +10 -> 51..59 swings.
  // a1: 6,6,6,4,4,4,0,0,0,0,0,0 = 30 runs, 3 sixes(+6), 3 fours(+3), SR 250 (+20) = 59. No.
  // a1 off 6 balls only (innings ends? 2 overs quota=12). Keep a1 not out: +5 at innings end.
  // a1: 4,4,4,4,4,4 (24+6=30) then a2 faces over 2 dots: a1 SR 400 but balls=6 <10 so no SR bonus.
  // a1 = 30 + 5 not-out = 35. Still low.
  // a1: 6,6,6,6,6,1 (31+10=41) then dots from a2; a1 balls 6 <10 no SR; +5 not out = 46.
  // b4 bowls over 2 taking 2 wickets (a2 + a3) = 50. a1 play 46 < 50; +10 win = 56 > 50 swing!
  const inn1 = makeInnings({ battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: A5, bowlingXI: B5,
    striker: 'a1', nonStriker: 'a2', bowler: 'b5', settings, balls: [
      { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 1 },
      { wicket: { type: 'bowled' }, nextBowler: 'b4' },
      { wicket: { type: 'bowled' }, incoming: 'a3' },
      { batRuns: 0, incoming: 'a4' }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 1 }
    ] });
  const inn2 = makeInnings({ battingTeamId: 'B', bowlingTeamId: 'A', battingOrder: B5, bowlingXI: A5,
    striker: 'b1', nonStriker: 'b2', bowler: 'a5', settings, target: 34, balls: [
      { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 },
      { batRuns: 0, nextBowler: 'a4' }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }, { batRuns: 0 }
    ] });
  const match = { id: 'lm4', tournamentId: 't1', teamAId: 'A', teamBId: 'B', status: 'completed',
    playingXI: { A: A5.slice(), B: B5.slice() },
    result: { type: 'win', winnerTeamId: 'A', loserTeamId: 'B', marginType: 'runs', margin: 33,
      text: 'Alpha won by 33 runs', mom: { playerId: 'a1' } } };
  const race = LiveMvp.computeLiveMvp(match, { innings: [inn1, inn2] }, ctx(settings));
  eq(race.status, 'completed');
  eq(race.preBonusLeader.playerId, 'b4', 'b4 led on play alone');
  eq(race.leader.playerId, 'a1', 'a1 ahead after win bonus');
  ok(race.bonusSwung, 'bonus swing detected');
  eq(race.leader.bonus, 10);
  ok(!race.winBonusPending);
  ok(race.momMatchesLeader);
  eq(race.timeline.length, 24, 'timeline spans both innings');
  eq(race.timeline[12].label, 'Inn 2 · 0.1');
});

test('no balls: explained empty state, no leader', () => {
  const settings = mkSettings();
  const match = { id: 'lm5', tournamentId: 't1', teamAId: 'A', teamBId: 'B', status: 'upcoming',
    playingXI: { A: A5.slice(), B: B5.slice() }, result: null };
  const race = LiveMvp.computeLiveMvp(match, null, ctx(settings));
  eq(race.status, 'no-balls');
  eq(race.leader, null);
  eq(race.rows.length, 0);
  const html = LiveMvp.raceHTML(race, {});
  has(html, 'starts with the first ball');
});

test('super-over innings are excluded from the race', () => {
  const { match, score, settings } = liveMatch();
  const so = JSON.parse(JSON.stringify(score.innings[0]));
  so.superOver = true;
  const withSo = { innings: [score.innings[0], so] };
  const race = LiveMvp.computeLiveMvp(match, withSo, ctx(settings));
  eq(race.balls, 7, 'super-over balls not counted');
});

test('HTML: leader hero, bars, table, notes, escaping, Bangla via t()', () => {
  const { match, score, settings } = liveMatch();
  const race = LiveMvp.computeLiveMvp(match, score, ctx(settings));
  const html = LiveMvp.raceHTML(race, { teamColor: () => '#123456', avatar: () => '<span class="avatar">X</span>' });
  has(html, 'Live MVP race');
  has(html, 'A1 is winning Man of the Match right now');
  has(html, 'livemvp-bar');
  has(html, 'Biggest jump');
  has(html, 'winning-team +10 is not added yet');
  has(html, 'Super-over balls never count');
  ok(html.indexOf('<script') === -1);
  // Bangla labels through injected translator + Bengali digits via num
  const bn = LiveMvp.raceHTML(race, {
    t: (k, v) => ({ 'livemvp.title': 'লাইভ MVP দৌড়', 'livemvp.leading': '{name} এখন সেরা',
      'livemvp.pts': '{n} পয়েন্ট' }[k] || LiveMvp.EN[k] || k)
      .replace('{name}', (v && v.name) || '').replace('{n}', (v && v.n) || ''),
    num: v => String(v).replace(/[0-9]/g, d => '০১২৩৪৫৬৭৮৯'[+d])
  });
  has(bn, 'লাইভ MVP দৌড়');
  has(bn, 'পয়েন্ট');
  // XSS: player name escaped
  const evil = JSON.parse(JSON.stringify(race));
  evil.leader.name = '<img src=x onerror=alert(1)>';
  evil.rows[0].name = evil.leader.name;
  const eh = LiveMvp.raceHTML(evil, {});
  ok(eh.indexOf('<img src=x') === -1, 'name escaped');
  has(eh, '&lt;img');
});

test('determinism: same input, same race', () => {
  const { match, score, settings } = liveMatch();
  const a = LiveMvp.computeLiveMvp(match, score, ctx(settings));
  const b = LiveMvp.computeLiveMvp(match, score, ctx(settings));
  eq(JSON.stringify(a), JSON.stringify(b));
});

test('UI wiring: script loaded, scorecard + scoring hooks, i18n parity, SRS + version', () => {
  const root = path.join(__dirname, '..');
  const index = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf8');
  const i18n = fs.readFileSync(path.join(root, 'public/js/i18n.js'), 'utf8');
  const srs = fs.readFileSync(path.join(root, 'docs/SRS.md'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  has(index, 'js/livemvp.js');
  ok(index.indexOf('js/stats.js') < index.indexOf('js/livemvp.js'), 'livemvp after stats');
  has(app, 'LiveMvp.raceHTML');
  has(app, 'liveMvpBlockHTML');
  const enKeys = Object.keys(LiveMvp.EN);
  enKeys.forEach(k => {
    ok(i18n.split("'" + k + "'").length - 1 >= 2, 'i18n en+bn for ' + k);
  });
  has(srs, 'FR-STA-42');
  eq(pkg.version, '9.40.0');
});

console.log('\nlivemvp: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
