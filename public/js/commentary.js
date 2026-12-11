/*
 * commentary.js — Auto ball-by-ball commentary (FR-SCO-27…29)
 * plus the scorecard commentary filter (FR-SCO-46…48, v9.43.0).
 *
 * Pure text + HTML-string builders over a replayed scoring state.
 * No DOM access. Loadable in the browser (window.Commentary) and in
 * Node (module.exports) via a UMD-style guard, so
 * tests/commentary.test.js can exercise the exact same code the UI
 * uses.
 *
 * Every line is generated from the stored ball events alone — no
 * new stored data, so matches scored before v9.10.0 get commentary
 * immediately and undo/redo simply regenerate the feed. Lines are
 * deterministic: the same balls always produce the same text (any
 * phrasing variety is picked by ball position, never at random).
 *
 * Ball labels use the standard commentary numbering: the first
 * legal ball is "0.1", the sixth is "0.6", the next over starts at
 * "1.1". A wide or no-ball carries the label of the legal ball it
 * precedes (e.g. a wide before the third legal ball is "0.3"),
 * matching how live feeds number extras.
 *
 * Wording stays faithful to what was recorded: shot direction is
 * only mentioned when the scorer captured one (FR-SCO-21), a
 * catcher is only named when the wicket carries a fielder, and
 * milestone notes (fifty/hundred, five-wicket haul, 50/100
 * partnership, team hundred) fire only when the running totals
 * actually cross the mark on that ball.
 *
 * Colours come from CSS classes backed by the hub design
 * tokens; this file contains no hard-coded colours.
 */
(function (global) {
  'use strict';

  var Icons = (typeof module !== 'undefined' && module.exports)
    ? require('./icons.js') : global.Icons;
  function ic(name, opts) { return Icons ? Icons.icon(name, opts) : ''; }

  var ScoringRef = null;
  if (typeof module !== 'undefined' && module.exports) {
    try { ScoringRef = require('./scoring.js'); } catch (e) { ScoringRef = null; }
  }
  if (!ScoringRef && global.Scoring) ScoringRef = global.Scoring;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function nameOf(names, id) { return (names && names[id]) || id || '—'; }
  function oversString(legalBalls) {
    return Math.floor(legalBalls / 6) + '.' + (legalBalls % 6);
  }
  function plural(n, one, many) { return n === 1 ? one : many; }

  // Zone phrases: how a scoring shot into each captured zone is
  // described. `run` for 1–3 runs, `four`/`six` for boundaries.
  var ZONE_PHRASES = {
    'straight':   { run: 'down the ground',        four: 'down the ground',        six: 'over the bowler’s head' },
    'cover':      { run: 'through the covers',     four: 'through the covers',     six: 'over the covers' },
    'point':      { run: 'through point',          four: 'through point',          six: 'over point' },
    'third-man':  { run: 'down to third man',      four: 'down to third man',      six: 'over third man' },
    'fine-leg':   { run: 'down to fine leg',       four: 'down to fine leg',       six: 'over fine leg' },
    'square-leg': { run: 'out to square leg',      four: 'out to square leg',      six: 'over square leg' },
    'mid-wicket': { run: 'through mid-wicket',     four: 'through mid-wicket',     six: 'over mid-wicket' },
    'long-on':    { run: 'towards long on',        four: 'towards long on',        six: 'over long on' }
  };
  function zonePhrase(zoneId, kind) {
    var z = zoneId && ZONE_PHRASES[zoneId];
    return z ? z[kind] : null;
  }
  function ballZone(b) {
    if (!b || b.type === 'swap') return null;
    var z = b.shotDirection || (b.computed && b.computed.shotDirection) || null;
    return (ScoringRef && ScoringRef.isValidShotZone(z)) ? z : null;
  }

  function dismissalText(w, names, bowlerId) {
    var fielder = w.fielderId ? nameOf(names, w.fielderId) : null;
    switch (w.type) {
      case 'bowled': return 'bowled';
      case 'caught': return fielder ? 'caught by ' + fielder : 'caught';
      case 'lbw': return 'lbw';
      case 'stumped': return fielder ? 'stumped by ' + fielder : 'stumped';
      case 'hitwicket': return 'hit wicket';
      case 'runout': return fielder ? 'run out (' + fielder + ')' : 'run out';
      default: return w.type || 'out';
    }
  }

  /*
   * commentaryEntries(state, playerNames, opts) -> [entry]
   * opts: { teamName } — batting team name for over/innings lines.
   * Entry (ball): { type:'ball', index, ballLabel, overNumber,
   *   kind, text, description, totalRuns, batterRuns, isLegal,
   *   isBoundary, isWicket, freeHit, strikerId, bowlerId,
   *   scoreAfter:{runs,wickets,overs}, batterAfter:{runs,balls},
   *   milestones:[{type,label}] }
   * Entry (overEnd): { type:'overEnd', overNumber, text,
   *   scoreAfter, bowlerFigures:{overs,maidens,runs,wickets} }
   * Entry (inningsEnd): { type:'inningsEnd', text, scoreAfter }
   * Swap events produce no entry — they are not balls.
   */
  function commentaryEntries(state, playerNames, opts) {
    var names = playerNames || (state && state.config && state.config.playerNames) || {};
    var teamName = (opts && opts.teamName) || 'Batting team';
    var settings = (state && state.settings) || {};
    var fourVal = settings.boundaryFourRuns == null ? 4 : settings.boundaryFourRuns;
    var sixVal = settings.boundarySixRuns == null ? 6 : settings.boundarySixRuns;
    // Start from the pre-revision target/limit (config carries them);
    // rain revision events switch both at the recorded point, so
    // over-end chase lines before a revision keep the old target.
    var target = state && state.config && state.config.target !== undefined
      ? state.config.target : (state ? state.target : null);
    var oversLimit = state && state.config && state.config.oversLimit != null
      ? state.config.oversLimit : settings.oversPerInnings;

    var entries = [];
    var legalBefore = 0, teamRuns = 0, wickets = 0, ballIndex = 0;
    var batters = {};   // id -> {runs, balls}
    var bowlers = {};   // id -> {legalBalls, runs, wickets, maidens}
    var partnership = { runs: 0, balls: 0 };
    var dotStreak = 0;
    var overBowlerRuns = 0, overTeamRuns = 0, overBowlerId = null;

    function batterRec(id) {
      return batters[id] || (batters[id] = { runs: 0, balls: 0 });
    }
    function bowlerRec(id) {
      return bowlers[id] || (bowlers[id] = { legalBalls: 0, runs: 0, wickets: 0, maidens: 0 });
    }
    // Bowler runs mirror scoring.js accounting: wides and no-ball
    // penalty+bat runs count against the bowler; byes/leg-byes don't.
    function bowlerRunsOf(b, total, batterRuns) {
      switch (b.extraType || null) {
        case 'bye': case 'legbye': return 0;
        case 'noball': return (b.computed ? b.computed.penalty || 0 : 0) + batterRuns;
        default: return total;
      }
    }

    ((state && state.balls) || []).forEach(function (b) {
      if (!b || b.type === 'swap') return;
      if (b.type === 'impact') {
        var subTeam = (opts && opts.teamNames && opts.teamNames[b.teamId]) ||
          (state.config && b.teamId === state.config.battingTeamId ? teamName : null);
        entries.push({ type: 'impact', overNumber: Math.floor(legalBefore / 6) + 1,
          text: 'Impact player: ' + nameOf(playerNames, b.inId) + ' replaces ' +
            nameOf(playerNames, b.outId) + (subTeam ? ' for ' + subTeam : '') +
            '. ' + nameOf(playerNames, b.outId) + ' takes no further part in the match.',
          scoreAfter: { runs: teamRuns, wickets: wickets, overs: oversString(legalBefore) } });
        return;
      }
      if (b.type === 'revision') {
        target = b.target; oversLimit = b.oversLimit;
        var snap = b.revisedTarget || {};
        entries.push({ type: 'revision', overNumber: Math.floor(legalBefore / 6) + 1,
          text: 'Rain revision — target now ' + b.target + ' in ' +
            (snap.revisedOvers != null ? snap.revisedOvers : b.oversLimit) + ' overs' +
            (snap.par != null ? ' (par ' + snap.par + ')' : '') + '. ' +
            teamName + ' are ' + teamRuns + '/' + wickets + ' (' + oversString(legalBefore) + ' ov).',
          scoreAfter: { runs: teamRuns, wickets: wickets, overs: oversString(legalBefore) } });
        return;
      }
      var computed = b.computed || {};
      // Fallbacks mirror scoring.js run accounting, so even a raw
      // (non-replayed) ball list still commentates sensibly.
      var fallbackTotal = (function () {
        var bat = b.batRuns || 0, extra = b.extraRuns || 0;
        switch (b.extraType || null) {
          case 'wide': return (settings.widePenaltyRuns == null ? 1 : settings.widePenaltyRuns) + extra;
          case 'noball': return (settings.noBallPenaltyRuns == null ? 1 : settings.noBallPenaltyRuns) + bat + extra;
          case 'bye': case 'legbye': return extra;
          case 'overthrow': return bat + extra;
          default: return bat;
        }
      })();
      var total = typeof computed.totalRuns === 'number' ? computed.totalRuns : fallbackTotal;
      var isLegal = typeof computed.isLegal === 'boolean' ? computed.isLegal
        : !(b.extraType === 'wide' || b.extraType === 'noball');
      var batterRuns = typeof computed.batterRuns === 'number'
        ? computed.batterRuns
        : (ScoringRef ? ScoringRef.batterRunsOf(b) : (b.batRuns || 0));
      var bat = batterRec(b.strikerId);
      var bowl = bowlerRec(b.bowlerId);
      var prevBatterRuns = bat.runs, prevTeamRuns = teamRuns;
      var prevPartnershipRuns = partnership.runs, prevBowlerWickets = bowl.wickets;

      // Ball label: the next legal ball's number. Legal balls take
      // their own label; extras take the label of the legal ball
      // they precede.
      var labelLegal = legalBefore + 1;
      var ballLabel = Math.floor((labelLegal - 1) / 6) + '.' + (((labelLegal - 1) % 6) + 1);
      var overNumber = Math.floor(legalBefore / 6) + 1;

      // Apply the ball to the running totals.
      teamRuns += total;
      if (isLegal) { legalBefore++; bowl.legalBalls++; }
      var ballFaced = b.extraType === 'wide' ? 0 : 1;
      bat.runs += batterRuns; bat.balls += ballFaced;
      var bRuns = bowlerRunsOf(b, total, batterRuns);
      bowl.runs += bRuns;
      overBowlerRuns += bRuns; overTeamRuns += total; overBowlerId = b.bowlerId;
      partnership.runs += total; partnership.balls += ballFaced;

      var w = b.wicket || null;
      var isWicket = !!(w && w.type !== 'retiredhurt');
      var outId = null, outRec = null;
      if (w) {
        outId = w.outPlayerId || (w.outEnd === 'nonstriker' ? b.nonStrikerId : b.strikerId);
        outRec = batterRec(outId);
        if (isWicket) {
          wickets++;
          // Bowler-credited dismissals, mirroring scoring.js.
          if (['bowled', 'caught', 'lbw', 'stumped', 'hitwicket'].indexOf(w.type) !== -1) bowl.wickets++;
        }
      }

      // Dot streak: consecutive legal balls with no run and no wicket.
      if (isLegal && total === 0 && !isWicket) dotStreak++; else dotStreak = 0;

      // Outcome wording.
      var zoneId = ballZone(b);
      var isFour = (b.extraType == null || b.extraType === 'noball') && (b.batRuns || 0) === fourVal && !isWicket;
      var isSix = (b.extraType == null || b.extraType === 'noball') && (b.batRuns || 0) === sixVal && !isWicket;
      var kind, outcome;
      if (isWicket) {
        kind = 'wicket';
        outcome = 'OUT, ' + dismissalText(w, names, b.bowlerId) + '! ' +
          nameOf(names, outId) + ' ' + outRec.runs + ' (' + outRec.balls + ')';
        if (total > 0) outcome += ' — ' + total + ' ' + plural(total, 'run', 'runs') + ' completed';
      } else if (w && w.type === 'retiredhurt') {
        kind = 'retired';
        outcome = nameOf(names, outId) + ' retires hurt on ' + outRec.runs + ' (' + outRec.balls + ')';
        if (total > 0) outcome += ', ' + total + ' ' + plural(total, 'run', 'runs') + ' off the ball';
      } else if (b.extraType === 'wide') {
        kind = 'wide';
        outcome = 'wide' + (b.extraRuns ? ', ' + total + ' runs in all' : '');
      } else if (b.extraType === 'noball') {
        kind = 'noball';
        if (isSix) outcome = 'no ball, SIX off the bat';
        else if (isFour) outcome = 'no ball, FOUR off the bat';
        else if (batterRuns > 0) outcome = 'no ball, ' + batterRuns + ' ' + plural(batterRuns, 'run', 'runs') + ' off the bat';
        else if (b.extraRuns > 0) outcome = 'no ball, ' + b.extraRuns + ' ' + plural(b.extraRuns, 'bye', 'byes');
        else outcome = 'no ball';
        var zp = isSix ? zonePhrase(zoneId, 'six') : (isFour ? zonePhrase(zoneId, 'four') : zonePhrase(zoneId, 'run'));
        if (zp && batterRuns > 0) outcome += ', ' + zp;
        if (settings.freeHitEnabled) outcome += ' — free hit next';
      } else if (b.extraType === 'bye' || b.extraType === 'legbye') {
        kind = b.extraType;
        outcome = total + ' ' + (b.extraType === 'bye' ? plural(total, 'bye', 'byes') : plural(total, 'leg-bye', 'leg-byes'));
      } else if (isSix) {
        kind = 'six';
        outcome = (sixVal === 6 ? 'SIX' : 'MAXIMUM — ' + sixVal) + (zonePhrase(zoneId, 'six') ? ', ' + zonePhrase(zoneId, 'six') : ', clears the rope');
      } else if (isFour) {
        kind = 'four';
        outcome = (fourVal === 4 ? 'FOUR' : 'BOUNDARY — ' + fourVal) + (zonePhrase(zoneId, 'four') ? ', ' + zonePhrase(zoneId, 'four') : ', finds the boundary');
      } else if (b.extraType === 'overthrow') {
        kind = 'overthrow';
        outcome = total + ' ' + plural(total, 'run', 'runs') + ' with overthrows' +
          (zonePhrase(zoneId, 'run') ? ', ' + zonePhrase(zoneId, 'run') : '');
      } else if (total === 0) {
        kind = 'dot';
        outcome = ['no run', 'dot ball', 'no run'][ballIndex % 3];
        if (dotStreak >= 3) outcome += ' — ' + dotStreak + ' dots in a row';
      } else {
        kind = 'runs';
        outcome = total === 1 ? '1 run' : total + ' runs';
        var rp = zonePhrase(zoneId, 'run');
        if (rp) outcome += ', ' + rp;
      }

      var text = ballLabel + ' — ' + nameOf(names, b.bowlerId) + ' to ' + nameOf(names, b.strikerId) + ', ' +
        (computed.wasFreeHit ? 'free hit, ' : '') + outcome;

      // Milestones crossed on this ball.
      var milestones = [];
      [50, 100, 150, 200].forEach(function (mark) {
        if (prevBatterRuns < mark && bat.runs >= mark) {
          milestones.push({ type: mark === 50 ? 'fifty' : mark === 100 ? 'hundred' : 'milestone',
            label: (mark === 50 ? 'Fifty' : mark === 100 ? 'Hundred' : mark) + ' for ' +
              nameOf(names, b.strikerId) + ' (' + bat.runs + ' off ' + bat.balls + ')' });
        }
      });
      if (prevBowlerWickets < 5 && bowl.wickets >= 5) {
        milestones.push({ type: 'fiveWickets', label: 'Five-wicket haul for ' + nameOf(names, b.bowlerId) });
      }
      [50, 100, 150, 200].forEach(function (mark) {
        if (prevPartnershipRuns < mark && partnership.runs >= mark && !isWicket) {
          milestones.push({ type: 'partnership', label: mark + ' partnership (' + partnership.runs + ' off ' + partnership.balls + ')' });
        }
      });
      if (prevTeamRuns < 100 && teamRuns >= 100) {
        milestones.push({ type: 'teamHundred', label: 'Team hundred up for ' + teamName });
      }
      if (milestones.length) text += '. ' + milestones.map(function (m) { return m.label; }).join('. ') + '!';

      entries.push({
        type: 'ball', index: ballIndex, ballLabel: ballLabel, overNumber: overNumber,
        kind: kind, text: text,
        description: computed.description || String(total),
        totalRuns: total, batterRuns: batterRuns, isLegal: isLegal,
        isBoundary: isFour || isSix, isFour: isFour, isSix: isSix, isWicket: isWicket,
        freeHit: !!computed.wasFreeHit,
        strikerId: b.strikerId, bowlerId: b.bowlerId,
        scoreAfter: { runs: teamRuns, wickets: wickets, overs: oversString(legalBefore) },
        batterAfter: { runs: bat.runs, balls: bat.balls },
        milestones: milestones
      });
      ballIndex++;

      if (w) partnership = { runs: 0, balls: 0 };

      // Over-end summary after every completed over.
      if (isLegal && legalBefore % 6 === 0) {
        if (overBowlerRuns === 0) bowl.maidens++;
        var chase = '';
        if (target != null && oversLimit != null && isFinite(oversLimit) && teamRuns < target) {
          var ballsLeft = oversLimit * 6 - legalBefore;
          if (ballsLeft > 0) chase = ' · Need ' + (target - teamRuns) + ' off ' + ballsLeft + ' balls';
        }
        entries.push({
          type: 'overEnd', overNumber: overNumber,
          text: 'End of over ' + overNumber + ': ' + teamName + ' ' + teamRuns + '/' + wickets +
            ' · ' + overTeamRuns + ' off the over · ' + nameOf(names, overBowlerId) + ' ' +
            oversString(bowl.legalBalls) + '-' + bowl.maidens + '-' + bowl.runs + '-' + bowl.wickets + chase,
          scoreAfter: { runs: teamRuns, wickets: wickets, overs: oversString(legalBefore) },
          bowlerFigures: { overs: oversString(bowl.legalBalls), maidens: bowl.maidens, runs: bowl.runs, wickets: bowl.wickets }
        });
        overBowlerRuns = 0; overTeamRuns = 0;
      }
    });

    if (state && state.inningsEnded && ballIndex > 0) {
      var endText = 'Innings complete: ' + teamName + ' ' + teamRuns + '/' + wickets +
        ' (' + oversString(legalBefore) + ' ov)';
      if (state.endReason === 'target') endText += ' — target reached';
      else if (state.endReason === 'allout') endText += ' — all out';
      else if (state.endReason === 'overs') endText += ' — overs used up';
      entries.push({ type: 'inningsEnd', text: endText,
        scoreAfter: { runs: teamRuns, wickets: wickets, overs: oversString(legalBefore) } });
    }
    return entries;
  }

  function ballEntries(state, playerNames, opts) {
    return commentaryEntries(state, playerNames, opts).filter(function (e) { return e.type === 'ball'; });
  }

  /*
   * Commentary filter (FR-SCO-46…48, v9.43.0) — a pure view over
   * the generated entries; filtering never changes stored data.
   * A filter is single-select: { mode, playerId } with mode
   * 'all' | 'boundaries' | 'wickets' | 'batter' | 'bowler'.
   * The flag shape { batterId } / { bowlerId } /
   * { boundariesOnly } / { wicketsOnly } is accepted too and
   * normalized to the same thing. Boundaries use the entry's
   * isBoundary flag (bat runs 4/6 off a normal delivery or a
   * no-ball; byes/leg-byes/overthrows reaching the rope do not
   * count, mirroring the wording above). Wickets use isWicket
   * (every dismissal incl. run-outs; retired hurt is not one).
   * Batter/bowler match the ball's strikerId/bowlerId.
   */
  var FILTER_MODES = ['all', 'boundaries', 'wickets', 'batter', 'bowler'];
  function normalizeFilter(filter) {
    var f = filter || {};
    var mode = f.mode || null, playerId = f.playerId || null;
    if (!mode) {
      if (f.batterId) { mode = 'batter'; playerId = f.batterId; }
      else if (f.bowlerId) { mode = 'bowler'; playerId = f.bowlerId; }
      else if (f.boundariesOnly) mode = 'boundaries';
      else if (f.wicketsOnly) mode = 'wickets';
      else mode = 'all';
    }
    if (FILTER_MODES.indexOf(mode) === -1) mode = 'all';
    if (mode !== 'batter' && mode !== 'bowler') playerId = null;
    return { mode: mode, playerId: playerId };
  }
  function isFilterActive(filter) { return normalizeFilter(filter).mode !== 'all'; }
  function entryMatchesFilter(e, f) {
    if (!e || e.type !== 'ball') return false;
    switch (f.mode) {
      case 'boundaries': return !!e.isBoundary;
      case 'wickets': return !!e.isWicket;
      case 'batter': return !!f.playerId && e.strikerId === f.playerId;
      case 'bowler': return !!f.playerId && e.bowlerId === f.playerId;
      default: return true;
    }
  }
  /*
   * filterEntries(entries, filter) -> entries
   * 'all' is the identity (every entry, ball and non-ball, in
   * order). Any other mode returns only the matching ball
   * entries; over-end/innings-end/impact/revision lines drop
   * out of a filtered view. An unknown player id matches
   * nothing (the caller shows the explained empty state).
   */
  function filterEntries(entries, filter) {
    var list = entries || [];
    var f = normalizeFilter(filter);
    if (f.mode === 'all') return list.slice();
    return list.filter(function (e) { return entryMatchesFilter(e, f); });
  }
  /*
   * commentaryFilterOptions(state, playerNames, opts) ->
   * { batters: [{id, name, balls}], bowlers: [{id, name, balls}] }
   * The strikers and bowlers who actually appear in this
   * innings' balls, in first-appearance order, with the ball
   * counts each filter would show. Works for super-over states
   * exactly like regulation ones (same entry derivation).
   */
  function commentaryFilterOptions(state, playerNames, opts) {
    var names = playerNames || (state && state.config && state.config.playerNames) || {};
    var batters = [], bowlers = [], seenBat = {}, seenBowl = {};
    ballEntries(state, playerNames, opts).forEach(function (e) {
      if (e.strikerId) {
        if (!seenBat[e.strikerId]) { seenBat[e.strikerId] = { id: e.strikerId, name: nameOf(names, e.strikerId), balls: 0 }; batters.push(seenBat[e.strikerId]); }
        seenBat[e.strikerId].balls++;
      }
      if (e.bowlerId) {
        if (!seenBowl[e.bowlerId]) { seenBowl[e.bowlerId] = { id: e.bowlerId, name: nameOf(names, e.bowlerId), balls: 0 }; bowlers.push(seenBowl[e.bowlerId]); }
        seenBowl[e.bowlerId].balls++;
      }
    });
    return { batters: batters, bowlers: bowlers };
  }
  function filterCountText(labels, shown, total) {
    var L = labels || {};
    if (typeof L.showing === 'function') return L.showing(shown, total);
    var tpl = L.showing || 'Showing {shown} of {total} balls';
    return String(tpl).replace('{shown}', shown).replace('{total}', total);
  }
  function latestEntry(state, playerNames, opts) {
    var balls = ballEntries(state, playerNames, opts);
    return balls.length ? balls[balls.length - 1] : null;
  }
  function recentEntries(state, playerNames, opts, limit) {
    var balls = ballEntries(state, playerNames, opts);
    var n = limit == null ? 3 : limit;
    return balls.slice(Math.max(0, balls.length - n)).reverse(); // newest first
  }

  function entryClass(e) {
    var cls = '';
    if (e.type === 'revision') cls = 'commentary-revision';
    else if (e.type === 'impact') cls = 'commentary-impact';
    else if (e.type === 'overEnd') cls = 'commentary-over-end';
    else if (e.type === 'inningsEnd') cls = 'commentary-innings-end';
    else if (e.isWicket) cls = 'commentary-wicket';
    else if (e.isSix) cls = 'commentary-six';
    else if (e.isFour) cls = 'commentary-four';
    if (e.milestones && e.milestones.length) cls += (cls ? ' ' : '') + 'commentary-milestone';
    return cls;
  }
  function entryRowHTML(e) {
    var label = e.type === 'ball' ? e.ballLabel : (e.type === 'revision' ? 'Rain' : (e.type === 'impact' ? 'Impact' : (e.type === 'overEnd' ? 'Over ' + e.overNumber : 'End')));
    var score = e.scoreAfter ? e.scoreAfter.runs + '/' + e.scoreAfter.wickets : '';
    // The row already carries the ball label as a chip, so drop the
    // "0.1 — " prefix from the visible text (entry.text keeps it
    // for the latest-line strip and plain-text use).
    var display = e.type === 'ball' ? e.text.replace(/^[^—]+— /, '') : e.text;
    return '<li class="commentary-line ' + entryClass(e) + '">' +
      '<span class="commentary-ball">' + (e.type === 'revision' ? ic('rain', { size: 12 }) + ' ' : (e.type === 'impact' ? ic('swap', { size: 12 }) + ' ' : '')) + esc(label) + '</span>' +
      '<span class="commentary-text">' + esc(display) + '</span>' +
      (score ? '<span class="commentary-score">' + esc(score) + '</span>' : '') + '</li>';
  }

  /*
   * latestCommentaryHTML — one highlighted line for under the live
   * score. '' before the first ball.
   */
  function latestCommentaryHTML(state, playerNames, opts) {
    var e = latestEntry(state, playerNames, opts);
    if (!e) return '';
    return '<div class="commentary-latest ' + entryClass(e) + '" role="status">' +
      '<span class="commentary-latest-label">Latest</span> ' + esc(e.text) +
      ' <span class="commentary-score">' + e.scoreAfter.runs + '/' + e.scoreAfter.wickets + '</span></div>';
  }

  /*
   * commentaryFilterBarHTML(options, filter, labels, key) — the
   * filter bar shown above a scorecard feed (FR-SCO-46…48):
   * All balls / Boundaries / Wickets chips plus Batter… and
   * Bowler… selects. Pure string building; app.js wires the
   * data-cf-* controls. labels: { all, boundaries, wickets,
   * batter, bowler, filterLabel } (English defaults). `key`
   * identifies the innings section for the wiring.
   */
  function commentaryFilterBarHTML(options, filter, labels, key) {
    var L = labels || {};
    var f = normalizeFilter(filter);
    var o = options || { batters: [], bowlers: [] };
    function chip(mode, label, icon) {
      var active = f.mode === mode;
      return '<button type="button" class="btn btn-sm commentary-chip' + (active ? ' commentary-chip-active' : '') +
        '" data-cf-mode="' + mode + '" data-cf-key="' + esc(key || '') + '" aria-pressed="' + (active ? 'true' : 'false') + '">' +
        (icon ? ic(icon, { size: 13 }) + ' ' : '') + esc(label) + '</button>';
    }
    function select(kind, placeholder, list) {
      var active = f.mode === kind;
      var html = '<select class="commentary-filter-select" data-cf-select="' + kind + '" data-cf-key="' + esc(key || '') +
        '" aria-label="' + esc(placeholder) + '"><option value="">' + esc(placeholder) + '</option>';
      (list || []).forEach(function (p) {
        html += '<option value="' + esc(p.id) + '"' + (active && f.playerId === p.id ? ' selected' : '') + '>' +
          esc(p.name) + ' (' + p.balls + ')</option>';
      });
      return html + '</select>';
    }
    return '<div class="commentary-filter no-print" role="group" aria-label="' + esc(L.filterLabel || 'Filter commentary') + '">' +
      '<span class="commentary-filter-label">' + ic('filter', { size: 13 }) + ' ' + esc(L.filterLabel || 'Filter commentary') + '</span>' +
      chip('all', L.all || 'All balls', 'ball') +
      chip('boundaries', L.boundaries || 'Boundaries', 'bolt') +
      chip('wickets', L.wickets || 'Wickets', 'target') +
      select('batter', L.batter || 'Batter…', o.batters) +
      select('bowler', L.bowler || 'Bowler…', o.bowlers) +
      '</div>';
  }

  /*
   * commentaryHTML — the full feed for the scorecard, grouped by
   * over with the latest over first (within an over, ball order).
   * '' before the first ball, so new innings render as before.
   * opts.filter (FR-SCO-46…48) narrows the feed to matching
   * ball entries only: over headers survive only where a match
   * remains, a "Showing X of Y balls" line leads the feed, and
   * a zero-match filter renders the explained empty state
   * (opts.labels.empty) instead of an empty list. opts.labels
   * also carries the showing-count template/function so the
   * app can localize it. Unfiltered output is unchanged.
   */
  function commentaryHTML(state, playerNames, opts) {
    var entries = commentaryEntries(state, playerNames, opts);
    if (!entries.length) return '';
    var filter = normalizeFilter(opts && opts.filter);
    var labels = (opts && opts.labels) || {};
    if (filter.mode !== 'all') {
      var totalBalls = entries.filter(function (e) { return e.type === 'ball'; }).length;
      var shown = filterEntries(entries, filter);
      var fhtml = '<div class="commentary-feed commentary-feed-filtered"><p class="small muted commentary-showing">' +
        esc(filterCountText(labels, shown.length, totalBalls)) + '</p>';
      if (!shown.length) {
        return fhtml + '<p class="commentary-empty">' + esc(labels.empty || 'No balls match this filter.') + '</p></div>';
      }
      var fovers = [], fcur = null;
      shown.forEach(function (e) {
        if (!fcur || fcur.overNumber !== e.overNumber) { fcur = { overNumber: e.overNumber, entries: [] }; fovers.push(fcur); }
        fcur.entries.push(e);
      });
      fhtml += '<div class="commentary-scroll">';
      fovers.slice().reverse().forEach(function (ov) {
        var lastF = ov.entries[ov.entries.length - 1];
        fhtml += '<h4 class="commentary-over-head">Over ' + ov.overNumber +
          (lastF.scoreAfter ? ' <span class="muted">· ' + lastF.scoreAfter.runs + '/' + lastF.scoreAfter.wickets + '</span>' : '') + '</h4>' +
          '<ol class="commentary-list">' + ov.entries.map(entryRowHTML).join('') + '</ol>';
      });
      return fhtml + '</div></div>';
    }
    var overs = [], current = null;
    entries.forEach(function (e) {
      if (e.type === 'inningsEnd') {
        if (current) { overs.push(current); current = null; }
        overs.push({ overNumber: null, entries: [e] });
        return;
      }
      if (!current || current.overNumber !== e.overNumber) {
        current = { overNumber: e.overNumber, entries: [] };
        overs.push(current);
      }
      current.entries.push(e);
    });
    var html = '<div class="commentary-feed"><p class="small muted">Auto-generated from the ball-by-ball record — latest over first.</p><div class="commentary-scroll">';
    overs.slice().reverse().forEach(function (ov) {
      if (ov.overNumber != null) {
        var last = ov.entries[ov.entries.length - 1];
        html += '<h4 class="commentary-over-head">Over ' + ov.overNumber +
          (last.scoreAfter ? ' <span class="muted">· ' + last.scoreAfter.runs + '/' + last.scoreAfter.wickets + '</span>' : '') + '</h4>';
      }
      html += '<ol class="commentary-list">' + ov.entries.map(entryRowHTML).join('') + '</ol>';
    });
    return html + '</div></div>';
  }

  var api = {
    commentaryEntries: commentaryEntries,
    ballEntries: ballEntries,
    latestEntry: latestEntry,
    recentEntries: recentEntries,
    latestCommentaryHTML: latestCommentaryHTML,
    commentaryHTML: commentaryHTML,
    FILTER_MODES: FILTER_MODES,
    normalizeFilter: normalizeFilter,
    isFilterActive: isFilterActive,
    filterEntries: filterEntries,
    commentaryFilterOptions: commentaryFilterOptions,
    commentaryFilterBarHTML: commentaryFilterBarHTML,
    zonePhrase: zonePhrase,
    dismissalText: dismissalText,
    entryClass: entryClass
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Commentary = api;
})(typeof window !== 'undefined' ? window : globalThis);
