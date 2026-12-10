/*
 * scoring.js — Pure ball-by-ball cricket scoring engine.
 *
 * No DOM access. Loadable in the browser (window.Scoring) and in Node
 * (module.exports) via a UMD-style guard, so tests/scoring.test.js can
 * exercise the exact same code the UI uses.
 *
 * Core idea: an innings is fully derived by REPLAYING its ball events.
 * Storage keeps only events + minimal meta (batting order, openers,
 * target); derived state (score, cards, partnerships...) is recomputed
 * on load. That makes refresh-resume and undo trivial and safe.
 *
 * Ball event shape:
 * {
 *   batRuns: number,                       // runs credited to batter (before overthrow extra)
 *   extraType: null|'wide'|'noball'|'bye'|'legbye'|'overthrow',
 *   extraRuns: number,                     // runs beyond penalty / beyond batRuns, per type
 *   wicket: null|{ type:'bowled'|'caught'|'lbw'|'runout'|'stumped'|'hitwicket'|'retiredhurt',
 *                  outPlayerId, outEnd:'striker'|'nonstriker', fielderId? },
 *   shotDirection: null|zoneId,            // optional: where a scoring shot went
 *                                          // (see SHOT_ZONES; FR-SCO-21…23)
 *   bowlerId, strikerId, nonStrikerId      // snapshot at ball start
 * }
 *
 * shotDirection is OPTIONAL metadata: balls saved before v9.8.0 have
 * no such field and replay unchanged. It never affects runs, wickets,
 * strike rotation, stats or NRR — it only records where a scoring
 * shot went, for shot-direction summaries and the wagon wheel.
 *
 * The event log may also contain NON-BALL swap events (scorer pressed
 * "Swap batters"): { type:'swap', at:ISO }. A swap exchanges the
 * striker/non-striker ends; it is not a legal ball, does not count as
 * a ball faced, and does not affect the over, bowler, partnership, or
 * stats — it only changes who faces the next ball. Keeping it in the
 * event log makes replay, undo, and redo exact.
 *
 * Rain target revisions (FR-SCO-30…32) are also NON-BALL events:
 * { type:'revision', at:ISO, target, oversLimit, revisedTarget }.
 * Replay applies a revision at the exact point it was recorded, so
 * balls bowled under the old target are never re-judged against the
 * new one; if the chasing side has already passed the revised
 * target (or no balls remain), the innings ends at the revision.
 * The innings meta mirrors the latest target/oversLimit and keeps
 * originalTarget/originalOversLimit so replay starts from the
 * pre-revision values. Legacy innings have none of these fields.
 *
 * Impact-player substitutions (FR-SCO-38) are NON-BALL events too:
 * { type:'impact', at:ISO, teamId, inId, outId, betweenInnings? }.
 * Each team may name one impact player at setup (outside the XI)
 * and bring them in once, replacing an XI player who then takes
 * no further part. Replay applies the swap to the effective
 * batting order / bowling XI at the recorded point; the innings
 * meta carries the named impact players and which teams already
 * used theirs in earlier innings, so validation is exact on every
 * replay. betweenInnings marks a substitution made at the break
 * (recorded at the end of innings 1; innings 2 is then built from
 * the effective XIs). Legacy matches have no impact fields.
 *
 * Run accounting:
 *   normal:    total = batRuns; batter += batRuns; bowler += batRuns
 *   wide:      total = widePenalty + extraRuns; bowler += total; batter += 0; not a legal ball, not a ball faced
 *   noball:    total = noBallPenalty + batRuns + extraRuns(byes); batter += batRuns;
 *              bowler += penalty + batRuns; not legal, but counts as ball faced
 *   bye/legbye:total = extraRuns; bowler += 0; legal ball, ball faced
 *   overthrow: total = batRuns + extraRuns; batter += total; bowler += total; legal ball
 * Strike swaps when runs CROSSED is odd. The penalty run itself never
 * crosses: wide crosses extraRuns only; noball crosses batRuns+extraRuns.
 * Ends also swap at over completion. On a wicket, the replacement takes
 * the out batter's end, then the crossed-runs swap and over-end swap apply.
 */
(function (global) {
  'use strict';

  var BOWLER_WICKET_TYPES = { bowled: 1, caught: 1, lbw: 1, stumped: 1, hitwicket: 1 };

  /* ---------------- Shot direction (FR-SCO-21…23) ----------------
   * Eight named field zones a scoring shot can be tapped into after
   * the ball. `angle` is degrees clockwise from straight (0 = back
   * past the bowler, 90 = point side, 270 = square-leg side) so the
   * wagon wheel can place each zone on the ground. Zones are named
   * field areas, so the scorer taps where the ball actually went.
   */
  var SHOT_ZONES = [
    { id: 'straight', label: 'Straight', angle: 0 },
    { id: 'cover', label: 'Cover', angle: 45 },
    { id: 'point', label: 'Point', angle: 90 },
    { id: 'third-man', label: 'Third Man', angle: 135 },
    { id: 'fine-leg', label: 'Fine Leg', angle: 225 },
    { id: 'square-leg', label: 'Square Leg', angle: 270 },
    { id: 'mid-wicket', label: 'Mid Wicket', angle: 300 },
    { id: 'long-on', label: 'Long On', angle: 340 }
  ];
  var SHOT_ZONE_IDS = {};
  SHOT_ZONES.forEach(function (z) { SHOT_ZONE_IDS[z.id] = z; });

  function isValidShotZone(zoneId) {
    return typeof zoneId === 'string' && Object.prototype.hasOwnProperty.call(SHOT_ZONE_IDS, zoneId);
  }
  function shotZoneLabel(zoneId) {
    return isValidShotZone(zoneId) ? SHOT_ZONE_IDS[zoneId].label : null;
  }
  // Runs credited to the batter off this ball (mirrors applyBall's
  // accounting): bat runs on a normal/no-ball delivery, bat+overthrow
  // runs on an overthrow, zero for wides/byes/leg-byes.
  function batterRunsOf(ball) {
    if (!ball) return 0;
    var bat = ball.batRuns || 0, extra = ball.extraRuns || 0;
    switch (ball.extraType || null) {
      case 'wide': case 'bye': case 'legbye': return 0;
      case 'overthrow': return bat + extra;
      default: return bat; // normal + noball
    }
  }
  // A direction can be captured only for a scoring shot: runs off
  // the bat and no wicket on the ball. Dot balls, wides, byes,
  // leg-byes and dismissal balls never qualify.
  function shotDirectionQualifies(ball) {
    if (!ball || ball.wicket) return false;
    return batterRunsOf(ball) > 0;
  }
  // Keep a direction only when it is a known zone on a qualifying
  // ball; anything else (missing, unknown, non-qualifying) becomes
  // null, so hand-edited or legacy data can never break replay.
  function normalizeShotDirection(zoneId, ball) {
    if (!isValidShotZone(zoneId)) return null;
    if (ball && !shotDirectionQualifies(ball)) return null;
    return zoneId;
  }

  function clone(obj) { return JSON.parse(JSON.stringify(obj)); }

  function oversString(legalBalls) {
    var o = Math.floor(legalBalls / 6), b = legalBalls % 6;
    return o + '.' + b;
  }
  function oversDecimal(legalBalls) { return legalBalls / 6; }

  function maxOversForBowler(settings, oversPerInnings) {
    var mode = settings.maxOversPerBowlerMode || 'auto';
    if (mode === 'off') return Infinity;
    if (mode === 'custom') {
      var c = Number(settings.maxOversPerBowler);
      return (isFinite(c) && c > 0) ? c : Infinity;
    }
    // auto: ceil(overs/5); unlimited overs -> no cap
    if (oversPerInnings == null || !isFinite(oversPerInnings)) return Infinity;
    return Math.ceil(oversPerInnings / 5);
  }

  function newBatterStat(playerId, pos) {
    return { playerId: playerId, runs: 0, balls: 0, fours: 0, sixes: 0,
      out: false, retiredHurt: false, batted: false, battingPos: pos || null,
      dismissalType: null, dismissalBowlerId: null, dismissalFielderId: null };
  }
  function newBowlerStat(playerId) {
    return { playerId: playerId, legalBalls: 0, runs: 0, wickets: 0, maidens: 0 };
  }

  /*
   * createState(config)
   * config: { battingTeamId, bowlingTeamId, battingOrder:[ids], bowlingXI:[ids],
   *   openingStrikerId, openingNonStrikerId, openingBowlerId,
   *   settings:{...effective settings}, target:number|null, playerNames:{id:name} }
   */
  function createState(config) {
    var batting = {};
    (config.battingOrder || []).forEach(function (id, i) { batting[id] = newBatterStat(id, i + 1); });
    var st = {
      config: config,
      settings: config.settings || {},
      target: (config.target == null ? null : config.target),
      balls: [],
      totalRuns: 0, wickets: 0, legalBalls: 0,
      batting: batting, bowling: {},
      strikerId: config.openingStrikerId || null,
      nonStrikerId: config.openingNonStrikerId || null,
      bowlerId: config.openingBowlerId || null,
      lastBowlerId: null,
      currentOver: { bowlerId: config.openingBowlerId || null, legalBalls: 0, bowlerRuns: 0, teamRuns: 0, descriptions: [] },
      overRunsList: [],
      extras: {
        wides: { count: 0, runs: 0 }, noballs: { count: 0, runs: 0 },
        byes: { count: 0, runs: 0 }, legbyes: { count: 0, runs: 0 },
        overthrows: { count: 0, runs: 0 }, total: 0
      },
      fallOfWickets: [],
      partnership: { runs: 0, balls: 0 },
      freeHitNext: false, lastBallWasFreeHit: false,
      pendingBatterEnd: null, pendingBowler: false,
      inningsEnded: false, endReason: null,
      nextBattingPos: 3,
      // Impact player (FR-SCO-38): teams that already used theirs
      // (seeded from earlier innings via config) + this innings' subs.
      impactUsed: clone(config.impactUsed || {}),
      impactSubs: []
    };
    if (st.strikerId && batting[st.strikerId]) { batting[st.strikerId].batted = true; batting[st.strikerId].battingPos = 1; }
    if (st.nonStrikerId && batting[st.nonStrikerId]) { batting[st.nonStrikerId].batted = true; batting[st.nonStrikerId].battingPos = 2; }
    if (st.bowlerId) st.bowling[st.bowlerId] = newBowlerStat(st.bowlerId);
    return st;
  }

  function playersPerTeamOf(state) {
    var s = state.settings;
    if (s.playersPerTeam != null) return s.playersPerTeam;
    if (s.squadSize != null) return s.squadSize;
    return (state.config.battingOrder || []).length || 11;
  }
  function maxWicketsOf(state) {
    if (state.config && state.config.maxWickets != null) return state.config.maxWickets;
    return playersPerTeamOf(state) - 1;
  }
  // Per-innings overs limit: a super-over innings carries oversLimit=1
  // in its config/meta, overriding the match's oversPerInnings setting.
  function oversLimitOf(state) {
    if (state.config && state.config.oversLimit != null) return state.config.oversLimit;
    return state.settings.oversPerInnings;
  }

  function getAvailableBatters(state) {
    var out = [];
    (state.config.battingOrder || []).forEach(function (id) {
      var b = state.batting[id];
      if (!b || b.out) return;
      if (id === state.strikerId || id === state.nonStrikerId) return;
      out.push(id); // not-yet-batted + retired-hurt (may return)
    });
    return out;
  }

  function bowlerOversBowled(state, bowlerId) {
    var b = state.bowling[bowlerId];
    return b ? b.legalBalls / 6 : 0;
  }

  // Bowler eligibility. A player's role (Batter / Bowler / All-rounder /
  // Wicket-keeper) is a descriptive label only and is NEVER consulted
  // here: any player in the playing XI may bowl, including the
  // wicket-keeper. Only two rules restrict eligibility — a bowler may
  // not bowl consecutive overs, and the max-overs-per-bowler limit.
  function getEligibleBowlers(state, bowlingXI) {
    var max = maxOversForBowler(state.settings, oversLimitOf(state));
    return (bowlingXI || state.config.bowlingXI || []).map(function (id) {
      var reasons = [];
      if (state.pendingBowler && state.lastBowlerId === id) reasons.push('bowled the previous over');
      if (bowlerOversBowled(state, id) >= max) reasons.push('reached max ' + max + ' overs');
      return { playerId: id, eligible: reasons.length === 0, reason: reasons.join('; ') };
    });
  }

  function setIncomingBatter(state, playerId) {
    if (!state.pendingBatterEnd) return { ok: false, error: 'No batter is due in.' };
    if (getAvailableBatters(state).indexOf(playerId) === -1) return { ok: false, error: 'That player is not available to bat.' };
    if (state.pendingBatterEnd === 'striker') state.strikerId = playerId; else state.nonStrikerId = playerId;
    var b = state.batting[playerId];
    if (b) {
      if (!b.batted) { b.batted = true; b.battingPos = state.nextBattingPos++; }
      b.retiredHurt = false; // returning after retiring hurt
    }
    state.pendingBatterEnd = null;
    state.partnership = { runs: 0, balls: 0 };
    return { ok: true };
  }

  function setBowler(state, bowlerId) {
    if (!state.pendingBowler) return { ok: false, error: 'A bowler change is not due.' };
    var elig = getEligibleBowlers(state).filter(function (e) { return e.playerId === bowlerId; })[0];
    if (elig && !elig.eligible) return { ok: false, error: 'Bowler ineligible: ' + elig.reason };
    state.bowlerId = bowlerId;
    state.currentOver = { bowlerId: bowlerId, legalBalls: 0, bowlerRuns: 0, teamRuns: 0, descriptions: [] };
    if (!state.bowling[bowlerId]) state.bowling[bowlerId] = newBowlerStat(bowlerId);
    state.pendingBowler = false;
    return { ok: true };
  }

  function validateBall(state, ball) {
    if (state.inningsEnded) return { ok: false, error: 'Innings has ended.' };
    if (state.pendingBatterEnd) return { ok: false, error: 'Choose the incoming batter first.' };
    if (state.pendingBowler) return { ok: false, error: 'Choose the next bowler first.' };
    var strikerId = ball.strikerId || state.strikerId;
    var nonStrikerId = ball.nonStrikerId || state.nonStrikerId;
    var bowlerId = ball.bowlerId || state.bowlerId;
    if (!strikerId || !nonStrikerId) return { ok: false, error: 'Both batters must be set.' };
    if (strikerId === nonStrikerId) return { ok: false, error: 'Striker and non-striker cannot be the same player.' };
    if (!bowlerId) return { ok: false, error: 'Bowler must be set.' };
    if (ball.extraType === 'wide' && ball.batRuns) return { ok: false, error: 'A wide cannot have bat runs.' };
    if (ball.wicket && state.freeHitNext) {
      var t = ball.wicket.type;
      if (t !== 'runout' && t !== 'retiredhurt') {
        return { ok: false, error: 'Free hit: only run-out (or retired hurt) dismissals are allowed.' };
      }
    }
    // Bowler eligibility at over start
    if (state.currentOver.legalBalls === 0 && state.balls.length > 0) {
      // bowler was validated by setBowler; re-check max overs defensively
      var max = maxOversForBowler(state.settings, oversLimitOf(state));
      if (bowlerOversBowled(state, bowlerId) >= max) return { ok: false, error: 'Bowler has reached the max-overs limit.' };
    }
    return { ok: true };
  }

  function ballDescription(ball, computed) {
    if (ball.wicket && ball.wicket.type !== 'retiredhurt') {
      var base = 'W';
      if (computed.totalRuns > 0) base += '+' + computed.totalRuns;
      return base;
    }
    if (ball.wicket && ball.wicket.type === 'retiredhurt') return 'ret';
    switch (ball.extraType) {
      case 'wide': return 'wd' + (ball.extraRuns ? '+' + ball.extraRuns : '');
      case 'noball': return 'nb' + (computed.totalRuns > (computed.penalty || 1) ? '+' + (computed.totalRuns - (computed.penalty || 1)) : '');
      case 'bye': return ball.extraRuns + 'b';
      case 'legbye': return ball.extraRuns + 'lb';
      case 'overthrow': return computed.totalRuns + 'ot';
      default: return String(ball.batRuns || 0);
    }
  }

  function swapEnds(state) {
    var tmp = state.strikerId; state.strikerId = state.nonStrikerId; state.nonStrikerId = tmp;
  }

  function isSwapEvent(ev) { return !!ev && ev.type === 'swap'; }

  // A swap is only meaningful with both batters at the crease during a
  // live innings: not before openers are set, not after the innings
  // ends, and not while a new-batter selection is pending. A pending
  // bowler change does NOT block a swap (both ends are occupied).
  function validateSwap(state) {
    if (state.inningsEnded) return { ok: false, error: 'Innings has ended.' };
    if (state.pendingBatterEnd) return { ok: false, error: 'Choose the incoming batter first.' };
    if (!state.strikerId || !state.nonStrikerId) return { ok: false, error: 'Both batters must be set.' };
    if (state.strikerId === state.nonStrikerId) return { ok: false, error: 'Striker and non-striker cannot be the same player.' };
    return { ok: true };
  }

  // Apply a swap event: exchange ends and record the event (with a
  // zero-run, non-legal computed block so over history / last-5-overs
  // derivations treat it uniformly). The partnership is unchanged —
  // the same pair is still batting.
  function applySwap(state, rawEvent) {
    var v = validateSwap(state);
    if (!v.ok) return { ok: false, error: v.error, state: state };
    swapEnds(state);
    var ev = { type: 'swap', at: (rawEvent && rawEvent.at) || null,
      computed: { totalRuns: 0, isLegal: false, wasFreeHit: false, penalty: 0, description: '⇄' } };
    state.balls.push(ev);
    return { ok: true, state: state, computed: ev.computed };
  }

  function isRevisionEvent(ev) { return !!ev && ev.type === 'revision'; }

  // A revision is only meaningful on a live chase innings: not after
  // the innings ends, and it must carry a positive integer target
  // and a positive overs limit.
  function validateRevision(state, ev) {
    if (state.inningsEnded) return { ok: false, error: 'Innings has ended.' };
    if (!ev || ev.target == null || !isFinite(Number(ev.target)) || Number(ev.target) < 1) {
      return { ok: false, error: 'A revised target of at least 1 is required.' };
    }
    if (ev.oversLimit == null || !isFinite(Number(ev.oversLimit)) || Number(ev.oversLimit) <= 0) {
      return { ok: false, error: 'A revised overs limit is required.' };
    }
    return { ok: true };
  }

  // Apply a rain revision: the chase continues (or ends) under the
  // new target and overs limit from this point in the event log.
  function applyRevision(state, rawEvent) {
    var v = validateRevision(state, rawEvent);
    if (!v.ok) return { ok: false, error: v.error, state: state };
    state.target = Number(rawEvent.target);
    state.config.oversLimit = Number(rawEvent.oversLimit);
    state.config.revisedTarget = rawEvent.revisedTarget || null;
    var ev = { type: 'revision', at: rawEvent.at || null,
      target: state.target, oversLimit: state.config.oversLimit,
      revisedTarget: rawEvent.revisedTarget || null,
      computed: { totalRuns: 0, isLegal: false, wasFreeHit: false, penalty: 0, description: 'Rain revision' } };
    state.balls.push(ev);
    if (state.totalRuns >= state.target) {
      state.inningsEnded = true; state.endReason = 'target';
    } else if (state.legalBalls >= state.config.oversLimit * 6) {
      state.inningsEnded = true; state.endReason = 'overs';
    }
    if (state.inningsEnded) { state.pendingBatterEnd = null; state.pendingBowler = false; }
    return { ok: true, state: state, computed: ev.computed };
  }

  /* ---------------- Impact player (FR-SCO-38) ----------------
   * One named impact player per team (outside the XI), brought in
   * once to replace an XI player who then takes no further part:
   * removed from the batting order (cannot bat or return from
   * retired hurt) and from the bowling XI (cannot bowl or field).
   * The impact player bats/bowls normally from the swap point.
   * Restrictions: the replaced player cannot be at the crease, nor
   * have bowled in the current over. A substitution at the innings
   * break is recorded at the end of innings 1 with
   * betweenInnings:true (the crease/over restrictions do not apply
   * once the innings has ended). Super overs never take impact
   * substitutions (they have their own nominations).
   */
  function isImpactEvent(ev) { return !!ev && ev.type === 'impact'; }

  function impactName(state, id) {
    var names = (state.config && state.config.playerNames) || {};
    return names[id] || id || 'That player';
  }

  // Balls bowled so far in the current over (wides/no-balls count
  // as bowled). currentOver.descriptions holds one entry per ball
  // of the live over and resets when the over completes.
  function ballsThisOver(state) {
    return state.currentOver ? (state.currentOver.descriptions || []).length : 0;
  }

  function bowledInCurrentOver(state, playerId) {
    var remaining = ballsThisOver(state);
    if (!remaining || !playerId) return false;
    for (var i = state.balls.length - 1; i >= 0 && remaining > 0; i--) {
      var b = state.balls[i];
      if (!b || b.type) continue; // non-ball events are not deliveries
      remaining--;
      if (b.bowlerId === playerId) return true;
    }
    return false;
  }

  // The effective XI a team fields right now (post-substitution):
  // the batting order for the batting team, the bowling XI for the
  // bowling team. applyImpact keeps config lists effective.
  function effectiveTeamIds(state, teamId) {
    if (teamId === state.config.battingTeamId) return (state.config.battingOrder || []).slice();
    if (teamId === state.config.bowlingTeamId) return (state.config.bowlingXI || []).slice();
    return [];
  }

  function validateImpact(state, ev) {
    if (!ev || !ev.teamId || !ev.inId || !ev.outId) {
      return { ok: false, error: 'Choose the player to replace.' };
    }
    if (state.config.superOver) {
      return { ok: false, error: 'Impact players cannot be used in a super over.' };
    }
    if (ev.teamId !== state.config.battingTeamId && ev.teamId !== state.config.bowlingTeamId) {
      return { ok: false, error: 'That team is not playing this innings.' };
    }
    var named = (state.config.impactPlayers || {})[ev.teamId] || null;
    if (!named) return { ok: false, error: 'No impact player is named for this team.' };
    if (ev.inId !== named) return { ok: false, error: 'Only the named impact player can come in.' };
    if (state.impactUsed && state.impactUsed[ev.teamId]) {
      return { ok: false, error: 'The impact player has already been used for this team.' };
    }
    var ids = effectiveTeamIds(state, ev.teamId);
    if (ids.indexOf(ev.inId) !== -1) {
      return { ok: false, error: impactName(state, ev.inId) + ' is already in the playing XI.' };
    }
    if (ids.indexOf(ev.outId) === -1) {
      return { ok: false, error: 'Choose a player from the playing XI to replace.' };
    }
    if (state.inningsEnded) {
      if (!ev.betweenInnings) return { ok: false, error: 'Innings has ended.' };
      return { ok: true }; // break substitution: no crease/over restrictions
    }
    if (ev.outId === state.strikerId || ev.outId === state.nonStrikerId) {
      return { ok: false, error: impactName(state, ev.outId) + ' is currently batting and cannot be replaced.' };
    }
    if (bowledInCurrentOver(state, ev.outId)) {
      return { ok: false, error: impactName(state, ev.outId) + ' has bowled in this over and cannot be replaced until the over ends.' };
    }
    return { ok: true };
  }

  // Per-player replaceability for the scorer's picker: every
  // effective-XI member with eligible flag + reason. Pass
  // betweenInnings=true at the innings break.
  function impactReplaceable(state, teamId, betweenInnings) {
    return effectiveTeamIds(state, teamId).map(function (id) {
      var v = validateImpact(state, { teamId: teamId, betweenInnings: !!betweenInnings,
        inId: (state.config.impactPlayers || {})[teamId] || '__none__', outId: id });
      return { playerId: id, eligible: v.ok, reason: v.ok ? '' : v.error };
    });
  }

  function applyImpact(state, rawEvent) {
    var v = validateImpact(state, rawEvent);
    if (!v.ok) return { ok: false, error: v.error, state: state };
    var teamId = rawEvent.teamId, inId = rawEvent.inId, outId = rawEvent.outId;
    if (teamId === state.config.battingTeamId) {
      var order = (state.config.battingOrder || []).slice();
      order = order.filter(function (id) { return id !== outId; });
      order.push(inId);
      state.config.battingOrder = order;
      if (!state.batting[inId]) state.batting[inId] = newBatterStat(inId, null);
    } else {
      var xi = (state.config.bowlingXI || []).slice();
      xi = xi.filter(function (id) { return id !== outId; });
      xi.push(inId);
      state.config.bowlingXI = xi;
      // Replacing the bowler picked for the next over before he has
      // bowled a ball in it: the pick is vacated, choose again.
      if (!state.inningsEnded && outId === state.bowlerId && ballsThisOver(state) === 0) {
        state.bowlerId = null;
        state.pendingBowler = true;
        state.currentOver = { bowlerId: null, legalBalls: 0, bowlerRuns: 0, teamRuns: 0, descriptions: [] };
      }
    }
    state.impactUsed[teamId] = true;
    state.impactSubs.push({ teamId: teamId, inId: inId, outId: outId, at: rawEvent.at || null });
    var ev = { type: 'impact', at: rawEvent.at || null, teamId: teamId, inId: inId, outId: outId,
      betweenInnings: !!rawEvent.betweenInnings,
      computed: { totalRuns: 0, isLegal: false, wasFreeHit: false, penalty: 0, description: 'Impact' } };
    state.balls.push(ev);
    return { ok: true, state: state, computed: ev.computed };
  }

  function applyBall(state, rawBall) {
    var ball = clone(rawBall);
    ball.batRuns = ball.batRuns || 0; ball.extraRuns = ball.extraRuns || 0;
    ball.extraType = ball.extraType || null; ball.wicket = ball.wicket || null;
    ball.shotDirection = normalizeShotDirection(ball.shotDirection, ball);

    // Replay support: fill pending slots from the ball snapshot.
    if (state.pendingBatterEnd) {
      var incoming = state.pendingBatterEnd === 'striker' ? ball.strikerId : ball.nonStrikerId;
      if (incoming) setIncomingBatter(state, incoming);
    }
    if (state.pendingBowler && ball.bowlerId) setBowler(state, ball.bowlerId);
    if (!ball.strikerId) ball.strikerId = state.strikerId;
    if (!ball.nonStrikerId) ball.nonStrikerId = state.nonStrikerId;
    if (!ball.bowlerId) ball.bowlerId = state.bowlerId;

    var v = validateBall(state, ball);
    if (!v.ok) return { ok: false, error: v.error, state: state };

    var s = state.settings;
    var widePen = (s.widePenaltyRuns == null ? 1 : s.widePenaltyRuns);
    var nbPen = (s.noBallPenaltyRuns == null ? 1 : s.noBallPenaltyRuns);
    var fourVal = (s.boundaryFourRuns == null ? 4 : s.boundaryFourRuns);
    var sixVal = (s.boundarySixRuns == null ? 6 : s.boundarySixRuns);

    var total = 0, crossed = 0, bowlerRuns = 0, batterRuns = 0, penalty = 0;
    var isLegal = !(ball.extraType === 'wide' || ball.extraType === 'noball');
    var ballFaced = ball.extraType === 'wide' ? 0 : 1;

    switch (ball.extraType) {
      case 'wide':
        penalty = widePen; total = widePen + ball.extraRuns; crossed = ball.extraRuns;
        bowlerRuns = total; batterRuns = 0;
        state.extras.wides.count++; state.extras.wides.runs += total;
        break;
      case 'noball':
        penalty = nbPen; total = nbPen + ball.batRuns + ball.extraRuns;
        crossed = ball.batRuns + ball.extraRuns; bowlerRuns = nbPen + ball.batRuns; batterRuns = ball.batRuns;
        state.extras.noballs.count++; state.extras.noballs.runs += nbPen;
        if (ball.extraRuns > 0) { state.extras.byes.count++; state.extras.byes.runs += ball.extraRuns; }
        break;
      case 'bye':
        total = ball.extraRuns; crossed = ball.extraRuns; bowlerRuns = 0; batterRuns = 0;
        state.extras.byes.count++; state.extras.byes.runs += total;
        break;
      case 'legbye':
        total = ball.extraRuns; crossed = ball.extraRuns; bowlerRuns = 0; batterRuns = 0;
        state.extras.legbyes.count++; state.extras.legbyes.runs += total;
        break;
      case 'overthrow':
        total = ball.batRuns + ball.extraRuns; crossed = total; bowlerRuns = total; batterRuns = total;
        state.extras.overthrows.count++; state.extras.overthrows.runs += ball.extraRuns;
        break;
      default:
        total = ball.batRuns; crossed = ball.batRuns; bowlerRuns = ball.batRuns; batterRuns = ball.batRuns;
    }
    state.extras.total = state.extras.wides.runs + state.extras.noballs.runs +
      state.extras.byes.runs + state.extras.legbyes.runs; // overthrow runs sit in batter runs

    var wasFreeHit = state.freeHitNext;

    // Totals
    state.totalRuns += total;
    if (isLegal) state.legalBalls++;

    // Batting (striker faces)
    var bat = state.batting[ball.strikerId];
    if (bat) {
      bat.batted = true;
      bat.balls += ballFaced;
      bat.runs += batterRuns;
      if (ball.batRuns === fourVal && (ball.extraType === null || ball.extraType === 'noball')) bat.fours++;
      if (ball.batRuns === sixVal && (ball.extraType === null || ball.extraType === 'noball')) bat.sixes++;
    }
    // Bowling
    if (!state.bowling[ball.bowlerId]) state.bowling[ball.bowlerId] = newBowlerStat(ball.bowlerId);
    var bowl = state.bowling[ball.bowlerId];
    if (isLegal) bowl.legalBalls++;
    bowl.runs += bowlerRuns;

    // Current over
    state.currentOver.bowlerId = ball.bowlerId;
    if (isLegal) state.currentOver.legalBalls++;
    state.currentOver.bowlerRuns += bowlerRuns;
    state.currentOver.teamRuns += total;

    // Partnership (runs off the ball count; balls = balls faced)
    state.partnership.runs += total;
    state.partnership.balls += ballFaced;

    // Wicket / strike rotation
    var wicketFell = false;
    if (ball.wicket) {
      var w = ball.wicket;
      var outId = w.outPlayerId || (w.outEnd === 'nonstriker' ? ball.nonStrikerId : ball.strikerId);
      var outBat = state.batting[outId];
      if (w.type === 'retiredhurt') {
        if (outBat) { outBat.retiredHurt = true; outBat.dismissalType = 'retiredhurt'; }
      } else {
        wicketFell = true;
        state.wickets++;
        if (BOWLER_WICKET_TYPES[w.type]) bowl.wickets++;
        if (outBat) {
          outBat.out = true; outBat.dismissalType = w.type;
          outBat.dismissalBowlerId = ball.bowlerId; outBat.dismissalFielderId = w.fielderId || null;
        }
        state.fallOfWickets.push({ wicket: state.wickets, score: state.totalRuns,
          overs: oversString(state.legalBalls), playerId: outId });
      }
      // Vacate the out end, then apply crossed-runs swap (replacement takes out end first).
      if (outId === state.strikerId) state.strikerId = null; else state.nonStrikerId = null;
      if (crossed % 2 === 1) swapEnds(state);
      state.pendingBatterEnd = state.strikerId === null ? 'striker' : 'nonstriker';
      state.partnership = { runs: 0, balls: 0 };
    } else if (crossed % 2 === 1) {
      swapEnds(state);
    }

    // Free hit for next ball
    if (ball.extraType === 'noball' && s.freeHitEnabled) state.freeHitNext = true;
    else if (ball.extraType === 'wide') state.freeHitNext = wasFreeHit; // wide keeps free hit alive
    else state.freeHitNext = false;
    state.lastBallWasFreeHit = wasFreeHit;

    // Over completion
    var overCompleted = false;
    if (isLegal && state.currentOver.legalBalls === 6) {
      overCompleted = true;
      if (state.currentOver.bowlerRuns === 0) bowl.maidens++; // byes/leg-byes don't break a maiden
      state.overRunsList.push(state.currentOver.teamRuns);
      state.lastBowlerId = ball.bowlerId;
      swapEnds(state);
      if (state.pendingBatterEnd) state.pendingBatterEnd = state.strikerId === null ? 'striker' : 'nonstriker';
      state.currentOver = { bowlerId: null, legalBalls: 0, bowlerRuns: 0, teamRuns: 0, descriptions: [] };
      state.bowlerId = null;
      state.pendingBowler = true;
    }

    // Record event with computed fields
    var computed = { totalRuns: total, isLegal: isLegal, wasFreeHit: wasFreeHit, penalty: penalty,
      batterRuns: batterRuns, shotDirection: ball.shotDirection, description: '' };
    computed.description = ballDescription(ball, computed);
    ball.computed = computed;
    if (!overCompleted) state.currentOver.descriptions.push(computed.description);
    state.balls.push(ball);

    // Innings end
    var maxW = maxWicketsOf(state);
    var oversLimit = oversLimitOf(state);
    if (state.target != null && state.totalRuns >= state.target) {
      state.inningsEnded = true; state.endReason = 'target';
    } else if (state.wickets >= maxW) {
      state.inningsEnded = true; state.endReason = 'allout';
    } else if (oversLimit != null && isFinite(oversLimit) && state.legalBalls >= oversLimit * 6) {
      state.inningsEnded = true; state.endReason = 'overs';
    } else if (state.pendingBatterEnd && getAvailableBatters(state).length === 0) {
      state.inningsEnded = true; state.endReason = 'allout';
    }
    if (state.inningsEnded) { state.pendingBatterEnd = null; state.pendingBowler = false; }

    return { ok: true, state: state, computed: computed };
  }

  function replay(config, balls) {
    var state = createState(config);
    var errors = [];
    (balls || []).forEach(function (b, i) {
      var r = isSwapEvent(b) ? applySwap(state, b)
        : (isRevisionEvent(b) ? applyRevision(state, b)
        : (isImpactEvent(b) ? applyImpact(state, b) : applyBall(state, b)));
      if (!r.ok) errors.push({ index: i, error: r.error });
    });
    state.replayErrors = errors;
    return state;
  }

  function battingCard(state) {
    var names = state.config.playerNames || {};
    return Object.keys(state.batting).map(function (id) { return state.batting[id]; })
      .filter(function (b) { return b.batted; })
      .sort(function (a, b) { return (a.battingPos || 99) - (b.battingPos || 99); })
      .map(function (b) {
        var sub = (state.impactSubs || []).filter(function (s) { return s.teamId === state.config.battingTeamId; })[0];
        return { playerId: b.playerId, name: names[b.playerId] || b.playerId,
          runs: b.runs, balls: b.balls, fours: b.fours, sixes: b.sixes,
          strikeRate: b.balls ? (b.runs * 100 / b.balls) : 0,
          out: b.out, retiredHurt: b.retiredHurt,
          dismissal: dismissalText(state, b),
          isImpactIn: !!sub && sub.inId === b.playerId,
          replacedByImpact: !!sub && sub.outId === b.playerId,
          isStriker: b.playerId === state.strikerId, isNonStriker: b.playerId === state.nonStrikerId };
      });
  }

  function dismissalText(state, b) {
    var names = state.config.playerNames || {};
    var nm = function (id) { return names[id] || id || ''; };
    if (!b.out && !b.retiredHurt) return (b.playerId === state.strikerId || b.playerId === state.nonStrikerId) ? 'not out' : '';
    switch (b.dismissalType) {
      case 'bowled': return 'b ' + nm(b.dismissalBowlerId);
      case 'caught': return 'c ' + nm(b.dismissalFielderId) + ' b ' + nm(b.dismissalBowlerId);
      case 'lbw': return 'lbw b ' + nm(b.dismissalBowlerId);
      case 'stumped': return 'st ' + nm(b.dismissalFielderId) + ' b ' + nm(b.dismissalBowlerId);
      case 'hitwicket': return 'hit wicket b ' + nm(b.dismissalBowlerId);
      case 'runout': return 'run out' + (b.dismissalFielderId ? ' (' + nm(b.dismissalFielderId) + ')' : '');
      case 'retiredhurt': return 'retired hurt';
      default: return b.out ? 'out' : '';
    }
  }

  function bowlingCard(state) {
    var names = state.config.playerNames || {};
    return Object.keys(state.bowling).map(function (id) { return state.bowling[id]; })
      .filter(function (b) { return b.legalBalls > 0 || b.runs > 0 || b.wickets > 0; })
      .map(function (b) {
        var sub = (state.impactSubs || []).filter(function (s) { return s.teamId === state.config.bowlingTeamId; })[0];
        return { playerId: b.playerId, name: names[b.playerId] || b.playerId,
          overs: oversString(b.legalBalls), legalBalls: b.legalBalls,
          maidens: b.maidens, runs: b.runs, wickets: b.wickets,
          isImpactIn: !!sub && sub.inId === b.playerId,
          replacedByImpact: !!sub && sub.outId === b.playerId,
          economy: b.legalBalls ? (b.runs / (b.legalBalls / 6)) : 0 };
      });
  }

  function lastFiveOversRuns(state) {
    var list = state.overRunsList.slice(-5);
    var sum = list.reduce(function (a, b) { return a + b; }, 0);
    // Include current partial over if fewer than 5 completed overs exist after it? Standard
    // "last 5 overs" = last 30 legal balls. Approximate with completed overs + current over runs
    // when total overs < 5; otherwise sum of last 5 completed overs plus current partial is
    // misleading, so use last 30 legal balls from events.
    var legalSeen = 0, runs = 0;
    for (var i = state.balls.length - 1; i >= 0 && legalSeen < 30; i--) {
      var b = state.balls[i];
      runs += b.computed ? b.computed.totalRuns : 0;
      if (b.computed && b.computed.isLegal) legalSeen++;
    }
    return runs;
  }

  function summary(state) {
    var maxW = maxWicketsOf(state);
    var oversLimit = oversLimitOf(state);
    var crr = state.legalBalls ? state.totalRuns / (state.legalBalls / 6) : 0;
    var rrr = null, ballsRemaining = null, runsNeeded = null;
    if (state.target != null && oversLimit != null && isFinite(oversLimit)) {
      ballsRemaining = oversLimit * 6 - state.legalBalls;
      runsNeeded = state.target - state.totalRuns;
      rrr = ballsRemaining > 0 ? runsNeeded / (ballsRemaining / 6) : null;
    }
    return { runs: state.totalRuns, wickets: state.wickets, legalBalls: state.legalBalls,
      overs: oversString(state.legalBalls), oversDecimal: oversDecimal(state.legalBalls),
      allOut: state.wickets >= maxW, maxWickets: maxW,
      oversQuota: (oversLimit == null ? null : oversLimit),
      crr: crr, rrr: rrr, runsNeeded: runsNeeded, ballsRemaining: ballsRemaining,
      target: state.target, revisedTarget: state.config.revisedTarget || null,
      impactSubs: clone(state.impactSubs || []), impactUsed: clone(state.impactUsed || {}),
      inningsEnded: state.inningsEnded, endReason: state.endReason,
      partnership: clone(state.partnership), extras: clone(state.extras),
      fallOfWickets: clone(state.fallOfWickets), lastFiveOversRuns: lastFiveOversRuns(state),
      freeHitNext: state.freeHitNext };
  }

  /*
   * computeResult(inn1, inn2, meta)
   * inn1/inn2: summary() objects (inn2 may be null for no-result).
   * meta: { team1Id, team2Id, team1Name, team2Name, maxWickets }
   */
  function computeResult(inn1, inn2, meta) {
    if (!inn2) return { type: 'nr', winnerTeamId: null, marginType: null, margin: null,
      text: 'No result' };
    var maxW = meta.maxWickets;
    // Rain revisions (FR-SCO-31): when meta.target is set the chase is
    // judged against it — par (target - 1) ties, and Team 1's winning
    // margin is measured from par, not from their raw total. Without
    // a revision target = inn1.runs + 1, which reduces to the classic
    // comparison exactly.
    var target = (meta.target != null) ? meta.target : inn1.runs + 1;
    var par = target - 1;
    var suffix = meta.revised ? ' (revised target)' : '';
    if (inn2.runs >= target) {
      var wktsInHand = maxW - inn2.wickets;
      var ballsLeft = (inn2.oversQuota != null) ? (inn2.oversQuota * 6 - inn2.legalBalls) : null;
      return { type: 'win', winnerTeamId: meta.team2Id, loserTeamId: meta.team1Id,
        marginType: 'wickets', margin: wktsInHand, ballsRemaining: ballsLeft,
        target: target, par: par, revisedTarget: !!meta.revised,
        text: meta.team2Name + ' won by ' + wktsInHand + ' wicket' + (wktsInHand === 1 ? '' : 's') +
          (ballsLeft != null ? ' (' + ballsLeft + ' balls remaining)' : '') + suffix };
    }
    if (inn2.runs < par) {
      var diff = par - inn2.runs;
      return { type: 'win', winnerTeamId: meta.team1Id, loserTeamId: meta.team2Id,
        marginType: 'runs', margin: diff, target: target, par: par,
        revisedTarget: !!meta.revised,
        text: meta.team1Name + ' won by ' + diff + ' run' + (diff === 1 ? '' : 's') + suffix };
    }
    return { type: 'tie', winnerTeamId: null, marginType: null, margin: 0,
      target: target, par: par, revisedTarget: !!meta.revised,
      text: 'Match tied' + suffix };
  }

  /* ---------------- Super over (tied-match decider) ----------------
   * A super over is stored as extra innings entries in score.innings,
   * flagged { superOver:true, superOverRound:n, superOverPart:1|2,
   * oversLimit:1, maxWickets:2 }. Each part is a normal innings replay
   * with a 3-player batting order (the nominated batters) and a target
   * on part 2, so undo/redo and replay work unchanged. Super-over
   * runs/wickets are excluded from player stats, awards and NRR by
   * stats.js / result computation (they read regulation innings only).
   * The team that batted second in the match bats first in round 1;
   * repeat rounds alternate who bats first.
   */
  var SUPER_OVER_OVERS = 1;
  var SUPER_OVER_MAX_WICKETS = 2;
  var SUPER_OVER_BATTERS = 3;

  function isSuperOverInnings(innMeta) { return !!innMeta && innMeta.superOver === true; }

  // Single replay-config builder for every innings (regulation or
  // super over) so app, stats and the server backend replay identically.
  function configForInnings(innMeta, settings, playerNames) {
    innMeta = innMeta || {};
    return {
      battingTeamId: innMeta.battingTeamId, bowlingTeamId: innMeta.bowlingTeamId,
      battingOrder: innMeta.battingOrder, bowlingXI: innMeta.bowlingXI,
      openingStrikerId: innMeta.openingStrikerId, openingNonStrikerId: innMeta.openingNonStrikerId,
      openingBowlerId: innMeta.openingBowlerId,
      settings: settings || {},
      // Rain revisions: replay starts from the pre-revision target and
      // overs limit; revision events in the ball log switch them at
      // the recorded point. revisedTarget starts as the innings-break
      // snapshot (or null) and is replaced by each revision event.
      target: innMeta.originalTarget != null ? innMeta.originalTarget
        : (innMeta.target == null ? null : innMeta.target),
      maxWickets: innMeta.maxWickets == null ? null : innMeta.maxWickets,
      oversLimit: Object.prototype.hasOwnProperty.call(innMeta, 'originalOversLimit')
        ? innMeta.originalOversLimit
        : (innMeta.oversLimit == null ? null : innMeta.oversLimit),
      revisedTarget: Object.prototype.hasOwnProperty.call(innMeta, 'revisedTargetBase')
        ? innMeta.revisedTargetBase
        : (innMeta.revisedTarget || null),
      // Impact player (FR-SCO-38): named impact players + teams that
      // already used theirs in earlier innings, snapshotted on the
      // meta at innings creation. Legacy metas have neither field.
      impactPlayers: innMeta.impactPlayers || {},
      impactUsed: innMeta.impactUsed || {},
      superOver: !!innMeta.superOver,
      playerNames: playerNames || {}
    };
  }

  // Who bats first in super-over round n (1-based): round 1 = the team
  // that batted second in the match (innings[1]); later rounds alternate.
  function superOverFirstBattingTeamId(innings, round) {
    var reg = (innings || []).filter(function (i) { return !isSuperOverInnings(i); });
    if (reg.length < 2) return null;
    var second = reg[1].battingTeamId, first = reg[0].battingTeamId;
    return (round % 2 === 1) ? second : first;
  }

  // Build one super-over innings meta. opts: {round, part, battingTeamId,
  // bowlingTeamId, batters:[3 ids in order], bowlingXI:[ids], bowlerId,
  // target}. Throws Error with a scorer-readable message on bad input.
  function buildSuperOverMeta(opts) {
    opts = opts || {};
    var batters = (opts.batters || []).filter(Boolean);
    if (batters.length !== SUPER_OVER_BATTERS) {
      throw new Error('Nominate exactly ' + SUPER_OVER_BATTERS + ' batters for the super over.');
    }
    var seen = {};
    batters.forEach(function (id) {
      if (seen[id]) throw new Error('The 3 nominated batters must be different players.');
      seen[id] = true;
    });
    if (!opts.bowlerId) throw new Error('Choose a bowler for the super over.');
    if ((opts.bowlingXI || []).indexOf(opts.bowlerId) === -1) {
      throw new Error('The super-over bowler must be in the bowling team\'s playing XI.');
    }
    if (!opts.battingTeamId || !opts.bowlingTeamId || opts.battingTeamId === opts.bowlingTeamId) {
      throw new Error('Super-over teams are not set correctly.');
    }
    return {
      battingTeamId: opts.battingTeamId, bowlingTeamId: opts.bowlingTeamId,
      battingOrder: batters.slice(), bowlingXI: (opts.bowlingXI || []).slice(),
      openingStrikerId: batters[0], openingNonStrikerId: batters[1],
      openingBowlerId: opts.bowlerId,
      target: opts.target == null ? null : opts.target, balls: [],
      superOver: true, superOverRound: opts.round || 1, superOverPart: opts.part || 1,
      oversLimit: SUPER_OVER_OVERS, maxWickets: SUPER_OVER_MAX_WICKETS
    };
  }

  // Group super-over innings summaries into rounds.
  // summaries: [{teamId, teamName?, runs, wickets, legalBalls, round, part, ended}]
  function superOverRounds(summaries) {
    var byRound = {};
    (summaries || []).forEach(function (s) {
      var r = s.round || 1;
      if (!byRound[r]) byRound[r] = { round: r, first: null, second: null };
      if (s.part === 2) byRound[r].second = s; else byRound[r].first = s;
    });
    return Object.keys(byRound).map(function (k) { return byRound[k]; })
      .sort(function (a, b) { return a.round - b.round; });
  }

  // Decide the super over from its rounds. A round decides when both
  // parts ended and runs differ; a tied completed round needs another.
  function computeSuperOverOutcome(summaries) {
    var rounds = superOverRounds(summaries);
    for (var i = 0; i < rounds.length; i++) {
      var r = rounds[i];
      if (!r.first || !r.second || !r.first.ended || !r.second.ended) {
        return { decided: false, winnerTeamId: null, loserTeamId: null, rounds: rounds,
          needsAnotherRound: false, inProgress: true };
      }
      if (r.first.runs !== r.second.runs) {
        var w = r.first.runs > r.second.runs ? r.first : r.second;
        var l = w === r.first ? r.second : r.first;
        return { decided: true, winnerTeamId: w.teamId, loserTeamId: l.teamId,
          marginRuns: Math.abs(r.first.runs - r.second.runs), rounds: rounds,
          winningRound: r.round, needsAnotherRound: false, inProgress: false };
      }
      // tied round: fall through to the next round if one exists
      if (i === rounds.length - 1) {
        return { decided: false, winnerTeamId: null, loserTeamId: null, rounds: rounds,
          needsAnotherRound: true, inProgress: false, nextRound: r.round + 1 };
      }
    }
    return { decided: false, winnerTeamId: null, loserTeamId: null, rounds: rounds,
      needsAnotherRound: rounds.length === 0, inProgress: false, nextRound: 1 };
  }

  var api = { createState: createState, applyBall: applyBall, replay: replay,
    applySwap: applySwap, validateSwap: validateSwap, isSwapEvent: isSwapEvent,
    applyRevision: applyRevision, validateRevision: validateRevision, isRevisionEvent: isRevisionEvent,
    applyImpact: applyImpact, validateImpact: validateImpact, isImpactEvent: isImpactEvent,
    impactReplaceable: impactReplaceable, effectiveTeamIds: effectiveTeamIds,
    bowledInCurrentOver: bowledInCurrentOver,
    validateBall: validateBall, setIncomingBatter: setIncomingBatter, setBowler: setBowler,
    getAvailableBatters: getAvailableBatters, getEligibleBowlers: getEligibleBowlers,
    battingCard: battingCard, bowlingCard: bowlingCard, summary: summary,
    computeResult: computeResult, oversString: oversString, oversDecimal: oversDecimal,
    maxOversForBowler: maxOversForBowler, maxWicketsOf: maxWicketsOf, playersPerTeamOf: playersPerTeamOf,
    oversLimitOf: oversLimitOf, configForInnings: configForInnings,
    isSuperOverInnings: isSuperOverInnings, buildSuperOverMeta: buildSuperOverMeta,
    superOverFirstBattingTeamId: superOverFirstBattingTeamId,
    superOverRounds: superOverRounds, computeSuperOverOutcome: computeSuperOverOutcome,
    SUPER_OVER_OVERS: SUPER_OVER_OVERS, SUPER_OVER_MAX_WICKETS: SUPER_OVER_MAX_WICKETS,
    SUPER_OVER_BATTERS: SUPER_OVER_BATTERS,
    SHOT_ZONES: SHOT_ZONES, isValidShotZone: isValidShotZone, shotZoneLabel: shotZoneLabel,
    batterRunsOf: batterRunsOf, shotDirectionQualifies: shotDirectionQualifies,
    normalizeShotDirection: normalizeShotDirection };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Scoring = api;
})(typeof window !== 'undefined' ? window : globalThis);
