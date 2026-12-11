/*
 * tests/matchreport.test.js — Auto match report (FR-STA-30…32):
 * headline + label line, innings summaries (top scorer, best
 * bowler, highest partnership, tempo), turning-point detection
 * (biggest over, wicket cluster, winning moment, chase turn,
 * milestones), top performers from the real impact computation
 * (stored MoM honoured), super-over / rain-revised / impact-player
 * lines, no-result + live/upcoming + zero-ball guards, deterministic
 * emoji-free text, Bangla names, HTML card + share intents, and UI
 * wiring (load order, i18n parity, app hooks, print CSS).
 * Matches are built through the real scoring engine (replay), like
 * tests/pdf.test.js. Run: node tests/matchreport.test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const Settings = require('../public/js/settings.js');
const Scoring = require('../public/js/scoring.js');
const Stats = require('../public/js/stats.js');
const MatchReport = require('../public/js/matchreport.js');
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
function has(hay, needle, msg) { ok(String(hay).indexOf(needle) !== -1, (msg || '') + ' missing ' + JSON.stringify(needle) + ' in ' + JSON.stringify(String(hay).slice(0, 300))); }
function hasNot(hay, needle, msg) { ok(String(hay).indexOf(needle) === -1, (msg || '') + ' should not contain ' + JSON.stringify(needle)); }

const PA = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8'];
const PB = ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8'];
const NAMES = { a1: 'Karim', a2: 'Rahim', a3: 'Sakib', a4: 'Tamim', a8: 'Old Guard', a9: 'Impact Star',
  b1: 'Babul', b2: 'Rasel', b3: 'Fielder3', b7: 'ShakibB', b8: 'Hasan', b9: 'Beta Impact' };
PA.concat(PB).forEach(id => { if (!NAMES[id]) NAMES[id] = id.toUpperCase(); });
const TEAM_NAMES = { A: 'Alpha', B: 'Beta' };

function msettings(over) {
  return Object.assign({}, Settings.DEFAULT_SETTINGS, { oversPerInnings: 10, playersPerTeam: 8, squadSize: 9 }, over || {});
}
function playMeta(meta, seq, settings, names, bowlers) {
  const st = Scoring.createState(Scoring.configForInnings(meta, settings, names));
  const stored = [];
  let bi = 0;
  for (const spec of seq) {
    if (st.inningsEnded) break;
    if (spec.impact) {
      const ev = { type: 'impact', teamId: spec.impact.teamId, inId: spec.impact.inId, outId: spec.impact.outId };
      const r = Scoring.applyImpact(st, ev);
      if (!r.ok) throw new Error('impact failed: ' + r.error);
      stored.push(ev); continue;
    }
    if (spec.revision) {
      const ev = { type: 'revision', oversLimit: spec.revision.overs, target: spec.revision.target,
        revisedTarget: { method: 'resource', par: spec.revision.target - 1, target: spec.revision.target,
          revisedOvers: spec.revision.overs, originalTarget: meta.target, originalOvers: settings.oversPerInnings,
          history: [{ appliedAt: 'mid-chase', par: spec.revision.target - 1, target: spec.revision.target }] } };
      const r = Scoring.applyRevision(st, ev);
      if (!r.ok) throw new Error('revision failed: ' + r.error);
      stored.push(st.balls[st.balls.length - 1]); continue;
    }
    if (st.pendingBowler) {
      const eligible = Scoring.getEligibleBowlers(st).filter(e => e.eligible).map(e => e.playerId);
      let pick = null;
      for (let k = 0; k < bowlers.length; k++) {
        const cand = bowlers[(bi + k) % bowlers.length];
        if (eligible.indexOf(cand) !== -1) { pick = cand; bi = (bi + k + 1) % bowlers.length; break; }
      }
      if (!pick) pick = eligible[0];
      Scoring.setBowler(st, pick);
    }
    if (st.pendingBatterEnd) Scoring.setIncomingBatter(st, Scoring.getAvailableBatters(st)[0]);
    const b = { batRuns: spec.r || 0, extraType: spec.x || null, extraRuns: spec.xr || 0, wicket: null,
      bowlerId: st.bowlerId, strikerId: st.strikerId, nonStrikerId: st.nonStrikerId, shotDirection: null };
    if (spec.w) b.wicket = { type: spec.w, outEnd: spec.outEnd || 'striker',
      outPlayerId: (spec.outEnd === 'nonstriker' ? b.nonStrikerId : b.strikerId), fielderId: spec.f || null };
    const r = Scoring.applyBall(st, JSON.parse(JSON.stringify(b)));
    if (!r.ok) throw new Error('ball failed: ' + r.error + ' ' + JSON.stringify(spec));
    stored.push(b);
  }
  meta.balls = stored;
  return { meta, state: st };
}
function play(opts) {
  const meta = { battingTeamId: opts.bat, bowlingTeamId: opts.bowl, battingOrder: opts.order, bowlingXI: opts.xi,
    openingStrikerId: opts.order[0], openingNonStrikerId: opts.order[1], openingBowlerId: opts.bowler,
    target: opts.target == null ? null : opts.target, balls: [], endedManually: !!opts.endedManually,
    impactPlayers: { A: 'a9', B: 'b9' } };
  return playMeta(meta, opts.seq, opts.settings, opts.names || NAMES, opts.bowlers);
}
function over(runs) { return runs.map(r => (r === 'w' ? { w: 'bowled' } : { r })); }
function seqOf(overs) { return overs.reduce((a, o) => a.concat(over(o)), []); }

function finish(match, score, settings, names) {
  const reg = score.innings.filter(i => !Scoring.isSuperOverInnings(i));
  const states = reg.map(inn => {
    const st = Scoring.replay(Scoring.configForInnings(inn, settings, names), inn.balls || []);
    if (inn.endedManually) { st.inningsEnded = true; st.endReason = 'declared'; }
    return st;
  });
  let result;
  if (states.length >= 2) {
    const s1 = Scoring.summary(states[0]), s2 = Scoring.summary(states[1]);
    result = Scoring.computeResult(s1, s2, { team1Id: reg[0].battingTeamId, team2Id: reg[1].battingTeamId,
      team1Name: 'Alpha', team2Name: 'Beta', maxWickets: Scoring.maxWicketsOf(states[1]),
      target: s2.target, revised: !!s2.revisedTarget });
    if (s2.revisedTarget) result.revisedTarget = s2.revisedTarget;
    if (result.type === 'tie') {
      const soSums = score.innings.filter(i => Scoring.isSuperOverInnings(i)).map(inn => {
        const s = Scoring.summary(Scoring.replay(Scoring.configForInnings(inn, settings, names), inn.balls || []));
        return { teamId: inn.battingTeamId, teamName: TEAM_NAMES[inn.battingTeamId], runs: s.runs,
          wickets: s.wickets, legalBalls: s.legalBalls, round: inn.superOverRound || 1,
          part: inn.superOverPart || 1, ended: s.inningsEnded };
      });
      const so = Scoring.computeSuperOverOutcome(soSums);
      if (so.decided) {
        const wr = so.rounds.find(r => r.round === so.winningRound);
        const w = wr.first.teamId === so.winnerTeamId ? wr.first : wr.second;
        const l = wr.first.teamId === so.winnerTeamId ? wr.second : wr.first;
        result = { type: 'win', winnerTeamId: so.winnerTeamId, loserTeamId: so.loserTeamId,
          marginType: 'superOver', margin: so.marginRuns,
          text: TEAM_NAMES[so.winnerTeamId] + ' won the super over ' + w.runs + '–' + l.runs +
            ' (match tied ' + s1.runs + '–' + s2.runs + ')',
          superOver: { rounds: so.rounds, winningRound: so.winningRound, winnerTeamId: so.winnerTeamId, marginRuns: so.marginRuns } };
      }
    }
  } else {
    result = { type: 'nr', winnerTeamId: null, text: 'No result' };
  }
  match.result = result;
  const impact = Stats.computeMatchImpact(match, score, { settings, playerNames: names, teamNames: TEAM_NAMES });
  if (impact.mom) result.mom = { playerId: impact.mom.playerId, points: impact.mom.points, breakdown: impact.mom.breakdown, auto: true };
  return match;
}
function baseMatch(over) {
  return Object.assign({ id: 'm1', teamAId: 'A', teamBId: 'B', status: 'completed',
    label: 'Final', venue: 'Dhaka Turf', date: '2026-12-16',
    playingXI: { A: PA.slice(), B: PB.slice() }, impactPlayers: { A: 'a9', B: 'b9' } }, over || {});
}
function reportCtx(settings, names, extra) {
  return Object.assign({ settings, playerNames: names || NAMES, teamNames: TEAM_NAMES,
    tournamentName: 'Test Cup', title: 'Alpha vs Beta', dateLabel: '2026-12-16' }, extra || {});
}

function chaseWin(names) {
  const settings = msettings();
  const i1 = play({ bat: 'A', bowl: 'B', order: PA, xi: PB, bowler: 'b8', bowlers: ['b8', 'b7', 'b6', 'b5', 'b4'],
    settings, names, seq: seqOf([[4, 6, 4, 6, 4, 6], [1, 4, 6, 4, 6, 4], [1, 2, 1, 4, 1, 2], [6, 1, 1, 2, 4, 1],
      [2, 1, 4, 1, 1, 6], [1, 1, 2, 1, 4, 1], ['w', 1, 2, 4, 1, 1], [1, 4, 1, 2, 1, 1], [2, 1, 1, 4, 2, 1], [1, 1, 4, 1, 2, 1]]) });
  const target = Scoring.summary(i1.state).runs + 1;
  const i2 = play({ bat: 'B', bowl: 'A', order: PB, xi: PA, bowler: 'a8', bowlers: ['a8', 'a7', 'a6', 'a5', 'a4'],
    settings, names, target, seq: seqOf([[1, 1, 4, 1, 2, 1], [4, 1, 1, 6, 1, 1], ['w', 'w', 1, 'w', 2, 1],
      [1, 2, 1, 4, 1, 1], [6, 4, 6, 4, 2, 6], [1, 4, 1, 6, 1, 2], [4, 1, 6, 1, 4, 1], [1, 6, 1, 4, 2, 1],
      [6, 1, 4, 1, 6, 2], [4, 6, 4]]) });
  const score = { innings: [i1.meta, i2.meta] };
  const match = finish(baseMatch(), score, settings, names || NAMES);
  return { match, score, settings, target };
}
function defendWin() {
  const settings = msettings();
  const i1 = play({ bat: 'A', bowl: 'B', order: PA, xi: PB, bowler: 'b8', bowlers: ['b8', 'b7', 'b6', 'b5', 'b4'],
    settings, seq: seqOf([[4, 1, 2, 4, 1, 1], [1, 6, 1, 2, 1, 4], [2, 1, 1, 4, 1, 1], [1, 2, 4, 1, 1, 6],
      [1, 1, 2, 1, 4, 1], [4, 1, 1, 2, 1, 1], ['w', 1, 4, 1, 2, 1], [1, 1, 2, 1, 1, 4], [2, 1, 1, 1, 2, 1], [1, 4, 1, 1, 2, 1]]) });
  const target = Scoring.summary(i1.state).runs + 1;
  const i2 = play({ bat: 'B', bowl: 'A', order: PB, xi: PA, bowler: 'a8', bowlers: ['a8', 'a7', 'a6', 'a5', 'a4'],
    settings, target, seq: seqOf([[4, 1, 1, 2, 1, 1], [1, 4, 1, 1, 2, 1], [6, 1, 1, 4, 1, 1], [1, 1, 2, 1, 1, 2],
      ['w', 1, 'w', 1, 2, 1], [1, 'w', 1, 1, 'w', 1], [2, 1, 1, 'w', 1, 1], [1, 2, 1, 1, 'w', 1], [1, 1, 'w']]) });
  const score = { innings: [i1.meta, i2.meta] };
  const match = finish(baseMatch(), score, settings, NAMES);
  return { match, score, settings, target };
}

console.log('Match report tests');

test('chase win: headline, label line and innings summaries', () => {
  const { match, score, settings, target } = chaseWin();
  eq(target, 147, 'fixture target');
  const rep = MatchReport.buildMatchReport(match, score, reportCtx(settings));
  eq(rep.available, true, 'report available');
  eq(rep.headline, 'Beta won by 4 wickets (3 balls remaining)', 'headline with margin + balls remaining');
  eq(rep.subhead, 'Test Cup · Final · 2026-12-16 · Dhaka Turf', 'label line: tournament, stage, date, venue');
  eq(rep.innings.length, 2, 'two innings summaries');
  eq(rep.innings[0].scoreLine, 'Alpha 146/1 (10.0 ov)', 'innings 1 score');
  eq(rep.innings[0].topScorer.name, 'Karim', 'top scorer');
  ok(rep.innings[0].topScorer.runs >= 54, 'top scorer runs');
  eq(rep.innings[0].tempoNote.kind, 'fastestFifty', 'tempo from fastest fifty');
  eq(rep.innings[0].tempoNote.balls, 10, 'fifty off 10 balls');
  has(rep.innings[0].paragraph, 'Alpha made 146/1 in 10.0 overs', 'innings 1 paragraph lead');
  has(rep.innings[0].paragraph, 'The best stand was', 'partnership sentence');
  has(rep.innings[1].paragraph, 'Beta chased down 147 to finish on 147/3', 'chase paragraph');
  ok(rep.innings[1].bestBowler && rep.innings[1].bestBowler.wickets >= 1, 'best bowler present');
  eq(rep.innings[1].highestPartnership.wicket >= 1, true, 'partnership wicket number');
});

test('chase win: turning points find winning ball, wicket cluster and biggest over', () => {
  const { match, score, settings } = chaseWin();
  const rep = MatchReport.buildMatchReport(match, score, reportCtx(settings));
  eq(rep.turningPoints.length, 3, 'three turning points');
  const kinds = rep.turningPoints.map(t => t.kind);
  ok(kinds.indexOf('winningMoment') !== -1, 'winning moment found: ' + kinds.join(','));
  ok(kinds.indexOf('wicketCluster') !== -1, 'wicket cluster found');
  ok(kinds.indexOf('biggestOver') !== -1, 'biggest over found');
  const win = rep.turningPoints.find(t => t.kind === 'winningMoment');
  eq(win.ballLabel, '9.3', 'winning boundary ball');
  has(win.sentence, 'hit a four', 'winning shot named');
  has(win.sentence, '3 balls to spare', 'balls to spare');
  eq(win.scoreLine, 'Beta 147/3 (9.3 ov)', 'score at winning moment');
  const cluster = rep.turningPoints.find(t => t.kind === 'wicketCluster');
  eq(cluster.wickets, 3, 'cluster wickets');
  eq(cluster.spanBalls, 4, 'cluster span in legal balls');
  has(cluster.sentence, 'slid from 24/0 to 25/3', 'score swing');
  const big = rep.turningPoints.find(t => t.kind === 'biggestOver');
  eq(big.overRuns, 30, 'biggest over runs');
  eq(big.overNumber, 1, 'biggest over number');
  has(big.sentence, 'off Hasan', 'biggest over bowler');
  // chronological presentation
  const order = rep.turningPoints.map(t => t.inningsIndex * 1000 + t.ballIndex);
  eq(order.join(','), order.slice().sort((a, b) => a - b).join(','), 'turning points in ball order');
  const fifty = rep.milestones.find(m => m.type === 'fifty');
  ok(fifty && fifty.name === 'Karim', 'fifty milestone listed');
  eq(fifty.ballLabel, '1.5', 'fifty ball label');
});

test('top performers reuse the impact computation; stored MoM honoured', () => {
  const { match, score, settings } = chaseWin();
  const rep = MatchReport.buildMatchReport(match, score, reportCtx(settings));
  const impact = Stats.computeMatchImpact(match, score, { settings, playerNames: NAMES, teamNames: TEAM_NAMES });
  eq(rep.performers.top.length, 3, 'top 3');
  eq(rep.performers.top[0].playerId, impact.ranked[0].playerId, 'top performer matches impact ranking');
  eq(rep.performers.top[0].total, impact.ranked[0].total, 'flat total matches');
  eq(rep.performers.top[0].total,
    rep.performers.top[0].batting + rep.performers.top[0].bowling + rep.performers.top[0].fielding + rep.performers.top[0].bonus,
    'flat fields sum to total');
  eq(rep.performers.mom.playerId, match.result.mom.playerId, 'stored MoM honoured');
  eq(rep.performers.mom.points, impact.ranked.find(r => r.playerId === match.result.mom.playerId).total, 'MoM points from ranked entry');
  // Organizer override: recipient changes, points stay the computed ones.
  match.result.mom = { playerId: 'b8', points: 5, auto: false };
  const rep2 = MatchReport.buildMatchReport(match, score, reportCtx(settings));
  eq(rep2.performers.mom.playerId, 'b8', 'override recipient');
  eq(rep2.performers.mom.auto, false, 'override flagged');
  eq(rep2.performers.mom.points, impact.ranked.find(r => r.playerId === 'b8').total, 'override points recomputed, not stored 5');
});

test('defend win: chase turn and wicket cluster detected', () => {
  const { match, score, settings } = defendWin();
  const rep = MatchReport.buildMatchReport(match, score, reportCtx(settings));
  eq(rep.headline, 'Alpha won by 45 runs', 'defend headline');
  const kinds = rep.turningPoints.map(t => t.kind);
  ok(kinds.indexOf('chaseTurn') !== -1, 'chase turn found: ' + kinds.join(','));
  ok(kinds.indexOf('wicketCluster') !== -1, 'cluster found');
  const turn = rep.turningPoints.find(t => t.kind === 'chaseTurn');
  has(turn.sentence, 'needed ' + turn.runsNeeded + ' off ' + turn.ballsRemaining + ' balls', 'chase equation sentence');
  has(turn.sentence, 'required rate had climbed past', 'crossing wording');
  const cluster = rep.turningPoints.find(t => t.kind === 'wicketCluster');
  eq(cluster.wickets, 4, 'four wickets in the cluster window');
  ok(cluster.spanBalls <= 12, 'cluster within 12 legal balls');
  has(rep.innings[1].paragraph, 'were bowled out for 65 in 8.3 overs, 45 runs short of the target of 111', 'all-out chase paragraph');
});

test('tie decided by super over: headline and super-over line', () => {
  const settings = msettings({ oversPerInnings: 2 });
  const i1 = play({ bat: 'A', bowl: 'B', order: PA, xi: PB, bowler: 'b8', bowlers: ['b8', 'b7'], settings,
    seq: seqOf([[4, 6, 1, 2, 4, 1], [6, 2, 1, 4, 1, 2]]) });
  const i2 = play({ bat: 'B', bowl: 'A', order: PB, xi: PA, bowler: 'a8', bowlers: ['a8', 'a7'], settings, target: 35,
    seq: seqOf([[6, 4, 2, 1, 4, 1], [4, 6, 2, 2, 1, 1]]) });
  const so1Meta = Scoring.buildSuperOverMeta({ round: 1, part: 1, battingTeamId: 'B', bowlingTeamId: 'A',
    batters: ['b1', 'b2', 'b3'], bowlingXI: PA, bowlerId: 'a8', target: null });
  const so1 = playMeta(so1Meta, over([6, 1, 4, 2, 1, 0]), settings, NAMES, ['a8']);
  const so2Meta = Scoring.buildSuperOverMeta({ round: 1, part: 2, battingTeamId: 'A', bowlingTeamId: 'B',
    batters: ['a1', 'a2', 'a3'], bowlingXI: PB, bowlerId: 'b8', target: 15 });
  const so2 = playMeta(so2Meta, over([4, 2, 1, 6, 0, 0]), settings, NAMES, ['b8']);
  const score = { innings: [i1.meta, i2.meta, so1.meta, so2.meta] };
  const match = finish(baseMatch(), score, settings, NAMES);
  const rep = MatchReport.buildMatchReport(match, score, reportCtx(settings));
  eq(rep.headline, 'Beta won the super over 14–13 (match tied 34–34)', 'super-over headline');
  eq(rep.innings.length, 2, 'super overs excluded from innings summaries');
  ok(rep.special.superOver, 'super-over special present');
  eq(rep.special.superOver.decided, true, 'super over decided');
  has(rep.special.superOver.text, 'Round 1: Beta 14/0, Alpha 13/0', 'round scores');
  has(rep.special.superOver.text, 'Beta won the super over by 1 run', 'decider line');
  has(rep.text, 'Super over:', 'text carries super-over line');
  ok(!rep.turningPoints.some(t => t.kind === 'tieMoment'), 'no tie moment when super over decided it');
});

test('rain-revised target: revised line, par outcome and winning moment', () => {
  const settings = msettings();
  const i1 = play({ bat: 'A', bowl: 'B', order: PA, xi: PB, bowler: 'b8', bowlers: ['b8', 'b7', 'b6', 'b5', 'b4'],
    settings, seq: seqOf([[4, 1, 2, 4, 1, 1], [1, 6, 1, 2, 1, 4], [2, 1, 1, 4, 1, 1], [1, 2, 4, 1, 1, 6],
      [1, 1, 2, 1, 4, 1], [4, 1, 1, 2, 1, 1], ['w', 1, 4, 1, 2, 1], [1, 1, 2, 1, 1, 4], [2, 1, 1, 1, 2, 1], [1, 4, 1, 1, 2, 1]]) });
  const seq2 = seqOf([[4, 1, 2, 1, 4, 1], [1, 6, 1, 2, 1, 1]])
    .concat([{ revision: { overs: 6, target: 60 } }])
    .concat(seqOf([[4, 1, 6, 1, 2, 1], [1, 4, 1, 6, 2, 1], [4, 1]]));
  const i2 = play({ bat: 'B', bowl: 'A', order: PB, xi: PA, bowler: 'a8', bowlers: ['a8', 'a7', 'a6'],
    settings, target: 111, seq: seq2 });
  const score = { innings: [i1.meta, i2.meta] };
  const match = finish(baseMatch(), score, settings, NAMES);
  const rep = MatchReport.buildMatchReport(match, score, reportCtx(settings));
  has(rep.headline, '(revised target)', 'headline flags revision');
  ok(rep.special.revised, 'revised special present');
  eq(rep.special.revised.target, 60, 'revised target');
  eq(rep.special.revised.par, 59, 'par score');
  has(rep.special.revised.text, 'needed 60 in 6 overs (par 59, originally 111 in 10 overs)', 'revised line detail');
  has(rep.special.revised.text, 'reached the revised target with 10 balls to spare', 'par outcome');
  const win = rep.turningPoints.find(t => t.kind === 'winningMoment');
  ok(win, 'winning moment present');
  eq(win.ballLabel, '4.2', 'winning ball after revision');
});

test('impact player: substitution line names both players', () => {
  const settings = msettings({ oversPerInnings: 5 });
  const seq1 = seqOf([[4, 1, 2, 1, 4, 1], [1, 6, 1, 2, 1, 1]])
    .concat([{ impact: { teamId: 'A', inId: 'a9', outId: 'a8' } }])
    .concat(seqOf([['w', 1, 4, 1, 2, 1], [1, 1, 4, 6, 1, 2], [2, 1, 1, 4, 1, 1]]));
  const i1 = play({ bat: 'A', bowl: 'B', order: PA, xi: PB, bowler: 'b8', bowlers: ['b8', 'b7', 'b6', 'b5', 'b4'],
    settings, seq: seq1 });
  const target = Scoring.summary(i1.state).runs + 1;
  const i2 = play({ bat: 'B', bowl: 'A', order: PB, xi: PA, bowler: 'a8', bowlers: ['a8', 'a7', 'a6', 'a5', 'a4'],
    settings, target, seq: seqOf([[6, 4, 1, 2, 4, 1], [1, 6, 4, 1, 2, 1], [4, 6, 1, 2, 6, 4], [4]]) });
  const score = { innings: [i1.meta, i2.meta] };
  const match = finish(baseMatch(), score, settings, NAMES);
  const rep = MatchReport.buildMatchReport(match, score, reportCtx(settings));
  eq(rep.special.impact.length, 1, 'one impact line');
  has(rep.special.impact[0].text, 'Impact Star replaced Old Guard for Alpha', 'impact line names');
  has(rep.text, 'Impact player: Impact Star replaced Old Guard', 'text carries impact line');
});

test('no-result: short factual report, no turning points invented', () => {
  const settings = msettings();
  const i1 = play({ bat: 'A', bowl: 'B', order: PA, xi: PB, bowler: 'b8', bowlers: ['b8', 'b7', 'b6'],
    settings, seq: seqOf([[4, 1, 2, 1, 4, 1], [1, 6, 1, 2, 1, 1], [2, 1, 4, 1, 1, 2]]) });
  const score = { innings: [i1.meta] };
  const match = finish(baseMatch(), score, settings, NAMES);
  eq(match.result.type, 'nr', 'fixture is no-result');
  const rep = MatchReport.buildMatchReport(match, score, reportCtx(settings));
  eq(rep.available, true, 'no-result still reports');
  eq(rep.kind, 'no-result', 'kind');
  eq(rep.headline, 'No result', 'headline');
  eq(rep.turningPoints.length, 0, 'no turning points invented');
  has(rep.innings[0].paragraph, 'were 36/0 after 3.0 overs when the match ended', 'factual score-so-far');
  hasNot(rep.text, 'Turning points:', 'text has no turning-points section');
});

test('live and upcoming matches produce no report, only the explained state', () => {
  const { match, score, settings } = chaseWin();
  const live = Object.assign({}, match, { status: 'live', result: null });
  const repLive = MatchReport.buildMatchReport(live, score, reportCtx(settings));
  eq(repLive.available, false, 'live unavailable');
  eq(repLive.reason, 'live', 'live reason');
  eq(repLive.text, '', 'live has no report text');
  has(MatchReport.reportHTML(repLive), 'will be available after the match is completed', 'explained state in card');
  const up = Object.assign({}, match, { status: 'upcoming', result: null });
  const repUp = MatchReport.buildMatchReport(up, { innings: [] }, reportCtx(settings));
  eq(repUp.available, false, 'upcoming unavailable');
  eq(repUp.reason, 'upcoming', 'upcoming reason');
  eq(MatchReport.buildMatchReport(null, null, {}).available, false, 'null-safe');
  eq(MatchReport.buildMatchReport(match, null, reportCtx(settings)).reason, 'score-loading', 'completed without score waits for load');
});

test('zero-ball completed matches report without crashing', () => {
  const settings = msettings();
  const z = play({ bat: 'A', bowl: 'B', order: PA, xi: PB, bowler: 'b8', bowlers: ['b8'], settings, seq: [] });
  const score = { innings: [z.meta] };
  const match = finish(baseMatch(), score, settings, NAMES);
  const rep = MatchReport.buildMatchReport(match, score, reportCtx(settings));
  eq(rep.available, true, 'zero-ball report available');
  has(rep.innings[0].paragraph, 'never got started', 'zero-ball paragraph');
  eq(rep.performers.mom, null, 'no MoM without balls');
  eq(rep.performers.top.length, 0, 'no performers without balls');
  eq(rep.turningPoints.length, 0, 'no turning points without balls');
  const empty = MatchReport.buildMatchReport(
    baseMatch({ result: { type: 'nr', winnerTeamId: null, text: 'No result' } }), { innings: [] }, reportCtx(settings));
  eq(empty.available, true, 'no-innings report available');
  has(empty.text, 'No innings were played.', 'no-innings text');
});

test('text rendering: deterministic, emoji-free, paste-ready', () => {
  const { match, score, settings } = chaseWin();
  const a = MatchReport.buildMatchReport(match, score, reportCtx(settings));
  const b = MatchReport.buildMatchReport(match, score, reportCtx(settings));
  eq(a.text, b.text, 'same input, same text');
  eq(MatchReport.reportText(a), a.text, 'reportText agrees with model text');
  ok(!/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/u.test(a.text), 'no emoji in report text');
  has(a.text, 'Alpha vs Beta — Match report', 'title line');
  has(a.text, 'Beta won by 4 wickets (3 balls remaining)', 'headline in text');
  has(a.text, 'Turning points:', 'turning points section');
  has(a.text, '- 9.3 —', 'winning ball line');
  has(a.text, 'Top performers:', 'performers section');
  has(a.text, 'Man of the Match:', 'MoM line');
  has(a.text, 'Milestones:', 'milestones section');
  ok(a.text.indexOf('<') === -1, 'plain text carries no markup');
});

test('Bangla player names survive into text and HTML; HTML escapes markup', () => {
  const names = Object.assign({}, NAMES, { a1: 'সাকিব আল হাসান', a2: 'Rahim <b>' });
  const { match, score, settings } = chaseWin(names);
  const rep = MatchReport.buildMatchReport(match, score, reportCtx(settings, names));
  has(rep.text, 'সাকিব আল হাসান', 'Bangla name in text');
  has(rep.text, 'Rahim <b>', 'plain text keeps the raw name');
  const html = MatchReport.reportHTML(rep, { url: 'https://example.com/#/match/m1' });
  has(html, 'সাকিব আল হাসান', 'Bangla name in HTML');
  has(html, 'Rahim &lt;b&gt;', 'HTML escapes the name');
  hasNot(html, 'Rahim <b>', 'no raw markup injected');
});

test('all-time record note appears only when this match holds the record', () => {
  const { match, score, settings } = chaseWin();
  const rep = MatchReport.buildMatchReport(match, score, reportCtx(settings, NAMES, {
    recordsResult: { holders: {
      highestScore: { matchId: 'm1', name: 'Karim', runs: 99 },
      bestBowling: { matchId: 'other-match', name: 'Hasan', wickets: 5, runs: 10 }
    } }
  }));
  eq(rep.records.length, 1, 'only this match record noted');
  has(rep.records[0].text, 'All-time record — Highest individual score: Karim 99', 'record line');
  has(rep.text, 'All-time record', 'record in text');
  const plain = MatchReport.buildMatchReport(match, score, reportCtx(settings));
  eq(plain.records.length, 0, 'no records without a records result');
});

test('HTML card: hero, paragraphs, turning points, performers table, copy/share/print', () => {
  const { match, score, settings } = chaseWin();
  const rep = MatchReport.buildMatchReport(match, score, reportCtx(settings));
  const html = MatchReport.reportHTML(rep, { url: 'https://example.com/#/match/m1' });
  has(html, 'id="match-report"', 'card id');
  has(html, 'report-headline', 'hero headline');
  has(html, 'Beta won by 4 wickets (3 balls remaining)', 'headline rendered');
  has(html, 'Test Cup · Final · 2026-12-16 · Dhaka Turf', 'subhead rendered');
  has(html, 'report-turns', 'turning points list');
  has(html, '<table', 'performers table');
  has(html, 'data-report-copy', 'copy button');
  has(html, 'data-report-native', 'native share button');
  has(html, 'data-report-print', 'print button');
  has(html, 'https://wa.me/?text=', 'WhatsApp intent');
  has(html, 'facebook.com/sharer/sharer.php', 'Facebook intent');
  has(html, '<textarea class="report-text no-print"', 'paste-ready text area');
  ok(!/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/u.test(html), 'no emoji in card HTML');
  ok(html.indexOf('<svg') !== -1, 'SVG icons rendered');
  const noUrl = MatchReport.reportHTML(rep, {});
  hasNot(noUrl, 'wa.me', 'share intents need a URL');
  has(noUrl, 'data-report-copy', 'copy still offered without URL');
});

test('milestone turning point: a lone fifty surfaces when little else competes', () => {
  const settings = msettings({ oversPerInnings: 5 });
  const i1 = play({ bat: 'A', bowl: 'B', order: PA, xi: PB, bowler: 'b8', bowlers: ['b8', 'b7', 'b6', 'b5', 'b4'],
    settings, seq: seqOf([[4, 6, 4, 6, 4, 6], [1, 4, 6, 4, 6, 4], [1, 1, 2, 1, 1, 1], [1, 2, 1, 1, 1, 1], [1, 1, 1, 2, 1, 1]]) });
  const target = Scoring.summary(i1.state).runs + 1;
  const i2 = play({ bat: 'B', bowl: 'A', order: PB, xi: PA, bowler: 'a8', bowlers: ['a8', 'a7', 'a6', 'a5', 'a4'],
    settings, target, seq: seqOf([[1, 1, 2, 1, 1, 1], [1, 2, 1, 1, 1, 1], [1, 1, 1, 2, 1, 1], [2, 1, 1, 1, 1, 1], [1, 1, 2, 1, 1, 1]]) });
  const score = { innings: [i1.meta, i2.meta] };
  const match = finish(baseMatch(), score, settings, NAMES);
  const rep = MatchReport.buildMatchReport(match, score, reportCtx(settings));
  const ms = rep.turningPoints.find(t => t.kind === 'milestone');
  ok(ms, 'milestone turning point present: ' + rep.turningPoints.map(t => t.kind).join(','));
  eq(ms.milestoneType, 'fifty', 'fifty moment');
  has(ms.sentence, 'Karim reached a fifty at 1.5 (50 off 10 balls)', 'milestone sentence');
  has(rep.headline, 'Alpha won by', 'defend headline');
});

test('UI wiring: load order, i18n parity, app hooks, print CSS', () => {
  const root = path.join(__dirname, '..');
  const index = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  ok(index.indexOf('js/matchreport.js') !== -1, 'matchreport.js loaded');
  ok(index.indexOf('js/matchreport.js') < index.indexOf('js/app.js'), 'matchreport before app');
  ok(index.indexOf('js/matchreport.js') > index.indexOf('js/share.js'), 'matchreport after share (share intents)');
  ok(index.indexOf('js/matchreport.js') > index.indexOf('js/milestones.js'), 'matchreport after milestones');
  const app = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf8');
  has(app, 'MatchReport.buildMatchReport', 'app builds the report');
  has(app, 'MatchReport.reportHTML', 'app renders the card');
  has(app, 'wireMatchReportCard', 'app wires copy/share/print');
  has(app, 'data-report-copy', 'copy wiring present');
  const css = fs.readFileSync(path.join(root, 'public/css/styles.css'), 'utf8');
  has(css, '.match-report', 'card styles');
  has(css, '.report-hero', 'hero styles');
  has(css, '.report-turns', 'turning-point styles');
  const printBlock = css.slice(css.indexOf('@media print'));
  has(printBlock, '.report-hero', 'print-friendly hero');
  const keys = ['match.report', 'match.reportAfter', 'match.reportTurningPoints', 'match.reportTopPerformers',
    'match.reportCopy', 'match.reportCopied', 'match.reportShare', 'match.reportPrint', 'match.reportNote'];
  keys.forEach(k => {
    ok(I18n.STRINGS.en[k], 'en key ' + k);
    ok(I18n.STRINGS.bn[k], 'bn key ' + k);
  });
  eq(I18n.missingKeys ? I18n.missingKeys('bn').filter(k => keys.indexOf(k) !== -1).length : 0, 0, 'bn parity for report keys');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  has(pkg.scripts.test, 'tests/matchreport.test.js', 'suite runs matchreport tests');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
