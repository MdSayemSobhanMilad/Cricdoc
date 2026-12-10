/*
 * milestones.js — Player milestones: live banners + Stats section
 * (FR-STA-14…16).
 *
 * Pure module (no DOM): loadable in the browser (window.Milestones)
 * and in Node (module.exports), following the partnerships.js /
 * commentary.js pattern. Everything derives from the replayed ball
 * events — no new stored data — so existing matches show their
 * milestones immediately and undo/redo simply re-derive them.
 *
 * Milestone events (per innings, in ball order):
 *   - batting marks 50 / 100 / 150 / 200 crossed by a batter, with
 *     the batter's score and balls faced at the crossing ball;
 *   - a bowler's fifth wicket (five-wicket haul), with the figures
 *     at the crossing ball;
 *   - a hat-trick: three bowler-credited wickets on three
 *     consecutive legal deliveries by the same bowler. The streak
 *     survives over breaks (a hat-trick can span overs) but not a
 *     legal ball by that bowler without a bowler-credited wicket;
 *     wides and no-balls neither extend nor break it, and run-outs
 *     and retired hurt never count (mirroring scoring.js, which
 *     credits only bowled/caught/lbw/stumped/hitwicket).
 *
 * Live banners (liveBanners) are what a spectator should see right
 * now: a celebration banner when the latest ball crossed a
 * milestone, a "hat-trick ball" banner when the bowler who bowled
 * the last legal ball is on two in a row, and "approaching"
 * banners when a batter at the crease is within five runs of a
 * mark or the current bowler is one wicket short of a five-for.
 * Banners only appear while the innings is live.
 *
 * The tournament list covers every match with a score (completed
 * and live), regulation innings only — super-over milestones never
 * count, like all other stats. A batter's innings is listed under
 * its highest mark reached (a hundred is not also listed as a
 * fifty); hat-tricks and five-fors list every occurrence.
 */
(function (global) {
  'use strict';

  var Scoring = (typeof module !== 'undefined' && module.exports)
    ? require('./scoring.js') : global.Scoring;
  var Settings = (typeof module !== 'undefined' && module.exports)
    ? require('./settings.js') : global.Settings;
  var Icons = (typeof module !== 'undefined' && module.exports)
    ? require('./icons.js') : global.Icons;
  function ic(name, opts) { return Icons ? Icons.icon(name, opts) : ''; }

  var BATTING_MARKS = [50, 100, 150, 200];
  var BOWLER_WICKET_TYPES = { bowled: 1, caught: 1, lbw: 1, stumped: 1, hitwicket: 1 };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function nameOf(names, id) { return (names && names[id]) || id || '—'; }
  function oversString(legalBalls) {
    return Scoring ? Scoring.oversString(legalBalls)
      : Math.floor(legalBalls / 6) + '.' + (legalBalls % 6);
  }
  function markLabel(mark) {
    return mark === 50 ? 'Fifty' : mark === 100 ? 'Hundred' : String(mark);
  }
  function markType(mark) {
    return mark === 50 ? 'fifty' : mark === 100 ? 'hundred' : 'battingMark';
  }

  // Fallbacks mirror scoring.js run accounting, so even a raw
  // (non-replayed) ball list still derives sensible milestones.
  function totalRunsOf(b, settings) {
    if (b.computed && typeof b.computed.totalRuns === 'number') return b.computed.totalRuns;
    var bat = b.batRuns || 0, extra = b.extraRuns || 0;
    switch (b.extraType || null) {
      case 'wide': return (settings.widePenaltyRuns == null ? 1 : settings.widePenaltyRuns) + extra;
      case 'noball': return (settings.noBallPenaltyRuns == null ? 1 : settings.noBallPenaltyRuns) + bat + extra;
      case 'bye': case 'legbye': return extra;
      case 'overthrow': return bat + extra;
      default: return bat;
    }
  }
  function batterRunsOf(b) {
    if (b.computed && typeof b.computed.batterRuns === 'number') return b.computed.batterRuns;
    if (Scoring && Scoring.batterRunsOf) return Scoring.batterRunsOf(b);
    var bat = b.batRuns || 0, extra = b.extraRuns || 0;
    switch (b.extraType || null) {
      case 'wide': case 'bye': case 'legbye': return 0;
      case 'overthrow': return bat + extra;
      default: return bat;
    }
  }
  function isLegalOf(b) {
    if (b.computed && typeof b.computed.isLegal === 'boolean') return b.computed.isLegal;
    return !(b.extraType === 'wide' || b.extraType === 'noball');
  }
  // Bowler runs mirror scoring.js: wides and no-ball penalty+bat
  // runs count against the bowler; byes/leg-byes don't.
  function bowlerRunsOf(b, total, batterRuns, settings) {
    switch (b.extraType || null) {
      case 'bye': case 'legbye': return 0;
      case 'noball': {
        var penalty = b.computed && typeof b.computed.penalty === 'number'
          ? b.computed.penalty
          : (settings.noBallPenaltyRuns == null ? 1 : settings.noBallPenaltyRuns);
        return penalty + batterRuns;
      }
      default: return total;
    }
  }
  function isBowlerWicket(b) {
    return !!(b && b.wicket && BOWLER_WICKET_TYPES[b.wicket.type]);
  }

  /*
   * computeInningsMilestones(state, playerNames, opts) -> {
   *   events: [event], batters: {id: rec}, bowlers: {id: rec},
   *   lastBallEvents: [event] }
   * opts: { teamName }. Each event:
   * { type: 'fifty'|'hundred'|'battingMark'|'fiveWickets'|'hatTrick',
   *   mark (batting marks only, else null), playerId, name,
   *   ballIndex (0-based over non-swap balls), ballLabel ('12.3'),
   *   scoreAfter: {runs, wickets, overs}, label, detail,
   *   batterRuns/batterBalls (batting events),
   *   bowlerWickets/bowlerRuns/bowlerOvers (bowling events),
   *   streakBalls: [ballLabels] (hat-trick only) }
   * batter rec: { playerId, name, runs, balls, fours, sixes, out,
   *   retiredHurt, marks: [marks reached], highestMark }
   * bowler rec: { playerId, name, legalBalls, overs, runs, wickets,
   *   streak (current consecutive-wicket run), bestStreak,
   *   hatTricks, fiveWicketHaul (bool) }
   */
  function computeInningsMilestones(state, playerNames, opts) {
    opts = opts || {};
    var names = playerNames || (state && state.config && state.config.playerNames) || {};
    var settings = (state && state.settings) || {};
    var fourVal = settings.boundaryFourRuns == null ? 4 : settings.boundaryFourRuns;
    var sixVal = settings.boundarySixRuns == null ? 6 : settings.boundarySixRuns;

    var events = [];
    var batters = {}, bowlers = {};
    var teamRuns = 0, wickets = 0, legalBalls = 0, ballIndex = -1;
    var lastBallEvents = [];

    function batterRec(id) {
      return batters[id] || (batters[id] = { playerId: id, name: nameOf(names, id),
        runs: 0, balls: 0, fours: 0, sixes: 0, out: false, retiredHurt: false,
        marks: [], highestMark: null });
    }
    function bowlerRec(id) {
      return bowlers[id] || (bowlers[id] = { playerId: id, name: nameOf(names, id),
        legalBalls: 0, overs: '0.0', runs: 0, wickets: 0, streak: 0,
        bestStreak: 0, hatTricks: 0, fiveWicketHaul: false, _streakLabels: [] });
    }

    ((state && state.balls) || []).forEach(function (b) {
      if (!b || b.type === 'swap' || b.type === 'revision' || b.type === 'impact') return;
      ballIndex++;
      var total = totalRunsOf(b, settings);
      var batRuns = batterRunsOf(b);
      var isLegal = isLegalOf(b);
      var ballFaced = b.extraType === 'wide' ? 0 : 1;
      var bat = batterRec(b.strikerId);
      var bowl = bowlerRec(b.bowlerId);
      var prevBatRuns = bat.runs, prevBowlWickets = bowl.wickets;

      // Ball label: the next legal ball's number (extras share the
      // label of the legal ball they precede), as in commentary.js.
      var labelLegal = legalBalls + 1;
      var ballLabel = Math.floor((labelLegal - 1) / 6) + '.' + (((labelLegal - 1) % 6) + 1);

      bat.runs += batRuns;
      bat.balls += ballFaced;
      if ((b.batRuns || 0) === fourVal && (b.extraType == null || b.extraType === 'noball')) bat.fours++;
      if ((b.batRuns || 0) === sixVal && (b.extraType == null || b.extraType === 'noball')) bat.sixes++;
      teamRuns += total;
      bowl.runs += bowlerRunsOf(b, total, batRuns, settings);
      if (isLegal) { legalBalls++; bowl.legalBalls++; bowl.overs = oversString(bowl.legalBalls); }

      var w = b.wicket || null;
      var isWicket = !!(w && w.type !== 'retiredhurt');
      if (w) {
        var outId = w.outPlayerId || (w.outEnd === 'nonstriker' ? b.nonStrikerId : b.strikerId);
        var outRec = batterRec(outId);
        if (w.type === 'retiredhurt') outRec.retiredHurt = true;
        else { outRec.out = true; wickets++; }
        if (BOWLER_WICKET_TYPES[w.type]) bowl.wickets++;
      }

      var scoreAfter = { runs: teamRuns, wickets: wickets, overs: oversString(legalBalls) };
      var ballEvents = [];

      BATTING_MARKS.forEach(function (mark) {
        if (prevBatRuns < mark && bat.runs >= mark) {
          bat.marks.push(mark);
          bat.highestMark = mark;
          ballEvents.push({ type: markType(mark), mark: mark,
            playerId: b.strikerId, name: bat.name,
            ballIndex: ballIndex, ballLabel: ballLabel, scoreAfter: scoreAfter,
            batterRuns: bat.runs, batterBalls: bat.balls,
            bowlerWickets: null, bowlerRuns: null, bowlerOvers: null, streakBalls: null,
            label: markLabel(mark) + ' for ' + bat.name,
            detail: bat.runs + ' off ' + bat.balls + ' balls · ' +
              (opts.teamName ? opts.teamName + ' ' : '') +
              scoreAfter.runs + '/' + scoreAfter.wickets + ' (' + scoreAfter.overs + ' ov)' });
        }
      });

      if (prevBowlWickets < 5 && bowl.wickets >= 5) {
        bowl.fiveWicketHaul = true;
        ballEvents.push({ type: 'fiveWickets', mark: null,
          playerId: b.bowlerId, name: bowl.name,
          ballIndex: ballIndex, ballLabel: ballLabel, scoreAfter: scoreAfter,
          batterRuns: null, batterBalls: null,
          bowlerWickets: bowl.wickets, bowlerRuns: bowl.runs, bowlerOvers: bowl.overs,
          streakBalls: null,
          label: 'Five-wicket haul for ' + bowl.name,
          detail: bowl.overs + '-' + bowl.runs + '-' + bowl.wickets + ' · ' +
            (opts.teamName ? opts.teamName + ' ' : '') +
            scoreAfter.runs + '/' + scoreAfter.wickets + ' (' + scoreAfter.overs + ' ov)' });
      }

      // Hat-trick streak: only legal balls move it. A bowler-credited
      // wicket extends it; any other legal ball by that bowler ends
      // it. Wides/no-balls leave it untouched.
      if (isLegal) {
        if (isBowlerWicket(b)) {
          bowl.streak++;
          bowl._streakLabels.push(ballLabel);
          if (bowl.streak > bowl.bestStreak) bowl.bestStreak = bowl.streak;
          if (bowl.streak === 3) {
            bowl.hatTricks++;
            ballEvents.push({ type: 'hatTrick', mark: null,
              playerId: b.bowlerId, name: bowl.name,
              ballIndex: ballIndex, ballLabel: ballLabel, scoreAfter: scoreAfter,
              batterRuns: null, batterBalls: null,
              bowlerWickets: bowl.wickets, bowlerRuns: bowl.runs, bowlerOvers: bowl.overs,
              streakBalls: bowl._streakLabels.slice(),
              label: 'HAT-TRICK for ' + bowl.name + '!',
              detail: 'Three wickets in three balls (' + bowl._streakLabels.join(', ') + ') · ' +
                bowl.overs + '-' + bowl.runs + '-' + bowl.wickets });
          }
        } else {
          bowl.streak = 0;
          bowl._streakLabels = [];
        }
      }

      ballEvents.forEach(function (e) { events.push(e); });
      lastBallEvents = ballEvents;
    });

    Object.keys(bowlers).forEach(function (id) { delete bowlers[id]._streakLabels; });
    return { events: events, batters: batters, bowlers: bowlers,
      lastBallEvents: lastBallEvents };
  }

  /*
   * liveBanners(state, playerNames, opts) -> [banner]
   * banner: { kind: 'achieved'|'hatTrickBall'|'approaching',
   *   type, playerId, name, label, detail }
   * [] once the innings has ended (the milestones list still shows
   * what was achieved). Order: achieved first, then the hat-trick
   * ball, then approaching marks (closest first).
   */
  function liveBanners(state, playerNames, opts) {
    opts = opts || {};
    if (!state || state.inningsEnded) return [];
    var names = playerNames || (state.config && state.config.playerNames) || {};
    var ms = computeInningsMilestones(state, names, opts);
    var banners = [];

    ms.lastBallEvents.forEach(function (e) {
      banners.push({ kind: 'achieved', type: e.type, playerId: e.playerId,
        name: e.name, label: e.label, detail: e.detail });
    });

    // Hat-trick ball: the bowler of the last legal ball is on two
    // in a row. (The streak is per bowler, so this also fires when
    // his next over is about to start.)
    var balls = (state.balls || []).filter(function (b) { return b && b.type !== 'swap' && b.type !== 'revision'; });
    var lastLegal = null;
    for (var i = balls.length - 1; i >= 0; i--) {
      if (isLegalOf(balls[i])) { lastLegal = balls[i]; break; }
    }
    if (lastLegal) {
      var lb = ms.bowlers[lastLegal.bowlerId];
      if (lb && lb.streak === 2) {
        banners.push({ kind: 'hatTrickBall', type: 'hatTrickBall',
          playerId: lb.playerId, name: lb.name,
          label: lb.name + ' is on a hat-trick!',
          detail: 'Two wickets in two balls — the next legal ball ' +
            (state.pendingBowler ? 'of his next over ' : '') + 'could make it three.' });
      }
    }

    var approaching = [];
    [state.strikerId, state.nonStrikerId].forEach(function (pid) {
      if (!pid) return;
      var rec = ms.batters[pid];
      if (!rec || rec.out) return;
      for (var k = 0; k < BATTING_MARKS.length; k++) {
        var mark = BATTING_MARKS[k];
        if (rec.runs < mark) {
          var needed = mark - rec.runs;
          if (needed <= 5) {
            approaching.push({ kind: 'approaching', type: markType(mark),
              playerId: pid, name: rec.name, needed: needed,
              label: rec.name + ' needs ' + needed + ' for ' +
                (mark === 50 ? 'a fifty' : mark === 100 ? 'a hundred' : mark),
              detail: rec.runs + ' off ' + rec.balls + ' balls' });
          }
          break;
        }
      }
    });
    var currentBowlerId = state.bowlerId || (lastLegal && lastLegal.bowlerId);
    if (currentBowlerId) {
      var cb = ms.bowlers[currentBowlerId];
      if (cb && cb.wickets === 4) {
        approaching.push({ kind: 'approaching', type: 'fiveWickets',
          playerId: cb.playerId, name: cb.name, needed: 1,
          label: cb.name + ' is one wicket from a five-for',
          detail: cb.overs + '-' + cb.runs + '-' + cb.wickets });
      }
    }
    approaching.sort(function (a, b) { return a.needed - b.needed; });
    return banners.concat(approaching);
  }

  function bannerIcon(banner) {
    if (banner.type === 'hatTrick' || banner.type === 'hatTrickBall') return 'hat';
    if (banner.type === 'fiveWickets') return 'ball';
    if (banner.type === 'hundred' || banner.type === 'battingMark') return 'hundred';
    return 'bat';
  }

  /*
   * bannersHTML(state, playerNames, opts) — the live banner strip
   * shown under the score on the public scorecard and the scoring
   * page. '' when there is nothing to celebrate or watch for.
   */
  function bannersHTML(state, playerNames, opts) {
    var banners = liveBanners(state, playerNames, opts);
    if (!banners.length) return '';
    return '<div class="milestone-banners">' + banners.map(function (b) {
      return '<div class="milestone-banner milestone-' + b.kind + '" role="status">' +
        '<span class="milestone-icon" aria-hidden="true">' + ic(bannerIcon(b), bannerIcon(b) === 'ball' ? { color: '#37474F' } : null) + '</span>' +
        '<span><strong>' + esc(b.label) + '</strong>' +
        (b.detail ? ' <span class="milestone-detail">' + esc(b.detail) + '</span>' : '') +
        '</span></div>';
    }).join('') + '</div>';
  }

  /*
   * milestonesHTML(state, playerNames, opts) — the innings
   * milestones list for the scorecard (achieved milestones only).
   * '' when none have been reached yet.
   */
  function milestonesHTML(state, playerNames, opts) {
    var ms = computeInningsMilestones(state, playerNames, opts);
    if (!ms.events.length) return '';
    var rows = ms.events.map(function (e) {
      return '<tr class="milestone-row"><td>' + bannerIcon(e) + ' <strong>' + esc(e.label) + '</strong></td>' +
        '<td class="num">' + esc(e.ballLabel) + '</td>' +
        '<td class="small">' + esc(e.detail) + '</td></tr>';
    }).join('');
    return '<div class="table-wrap"><table><thead><tr><th>Milestone</th>' +
      '<th class="num">Ball</th><th>Detail</th></tr></thead><tbody>' + rows +
      '</tbody></table></div>' +
      '<p class="small muted">Fifties, hundreds, five-wicket hauls and hat-tricks reached in this innings, ' +
      'derived from the ball-by-ball record.</p>';
  }

  function effectiveSettings(match, ctx) {
    ctx = ctx || {};
    if (ctx.settings) return ctx.settings;
    if (Settings) return Settings.effective(ctx.globalSettings || null, ctx.tournament || null, match || null);
    return {};
  }
  function inningsState(innMeta, settings, playerNames) {
    var state = Scoring.replay(Scoring.configForInnings(innMeta, settings, playerNames || {}), innMeta.balls || []);
    if (innMeta.endedManually) {
      state.inningsEnded = true; state.endReason = 'declared';
      state.pendingBatterEnd = null; state.pendingBowler = false;
    }
    return state;
  }

  /*
   * tournamentMilestones(tournament, matches, scoresByMatchId, ctx)
   * -> { batting: [entry], bowling: [entry], hatTricks: [entry],
   *      counts: { fifties, hundreds, fiveFors, hatTricks },
   *      matchesCounted }
   * batting entry (one per innings at its highest mark):
   * { type, mark, playerId, name, teamId, teamName, opponentName,
   *   runs, balls, fours, sixes, notOut, ballsToMark (balls faced
   *   when the mark was crossed), matchId, date, live }
   * bowling entry (five-fors): { ..., overs, runs, wickets,
   *   figuresAtMark } — final innings figures plus the crossing
   *   figures. hatTricks entries carry streakBalls.
   * Lists are newest first (date desc, then match, then ball).
   */
  function tournamentMilestones(tournament, matches, scoresByMatchId, ctx) {
    ctx = ctx || {};
    tournament = tournament || {};
    var playerNames = {}, teamNames = {};
    (tournament.players || []).forEach(function (p) { playerNames[p.id] = p.name; });
    (tournament.teams || []).forEach(function (t) { teamNames[t.id] = t.name; });

    var batting = [], bowling = [], hatTricks = [];
    var matchesCounted = 0;
    (matches || []).forEach(function (m) {
      var score = (scoresByMatchId || {})[m.id] || null;
      if (!score || !score.innings) return;
      matchesCounted++;
      var settings = effectiveSettings(m, {
        globalSettings: ctx.globalSettings, tournament: tournament, settings: ctx.settings
      });
      score.innings.forEach(function (inn) {
        if (Scoring.isSuperOverInnings(inn)) return;
        var st = inningsState(inn, settings, playerNames);
        var oppId = inn.battingTeamId === m.teamAId ? m.teamBId
          : (inn.battingTeamId === m.teamBId ? m.teamAId : inn.bowlingTeamId);
        var base = {
          teamId: inn.battingTeamId,
          teamName: teamNames[inn.battingTeamId] || inn.battingTeamId,
          opponentName: oppId ? (teamNames[oppId] || oppId) : null,
          matchId: m.id, date: m.date || '', live: !st.inningsEnded
        };
        var ms = computeInningsMilestones(st, playerNames, { teamName: base.teamName });

        Object.keys(ms.batters).forEach(function (pid) {
          var rec = ms.batters[pid];
          if (!rec.highestMark) return;
          var crossing = null;
          ms.events.forEach(function (e) {
            if (e.playerId === pid && e.mark === rec.highestMark) crossing = e;
          });
          batting.push(Object.assign({}, base, {
            type: markType(rec.highestMark), mark: rec.highestMark,
            playerId: pid, name: rec.name,
            runs: rec.runs, balls: rec.balls, fours: rec.fours, sixes: rec.sixes,
            notOut: !rec.out, ballsToMark: crossing ? crossing.batterBalls : rec.balls,
            ballIndex: crossing ? crossing.ballIndex : 0
          }));
        });
        // Bowling milestones belong to the bowling team (the side
        // that was not batting), facing the batting team.
        var bowlBase = Object.assign({}, base, {
          teamId: oppId || inn.bowlingTeamId,
          teamName: (oppId && teamNames[oppId]) || teamNames[inn.bowlingTeamId] || oppId || inn.bowlingTeamId,
          opponentName: base.teamName
        });
        ms.events.forEach(function (e) {
          if (e.type === 'fiveWickets') {
            var fin = ms.bowlers[e.playerId];
            bowling.push(Object.assign({}, bowlBase, {
              type: 'fiveWickets', playerId: e.playerId, name: e.name,
              overs: fin ? fin.overs : e.bowlerOvers,
              runs: fin ? fin.runs : e.bowlerRuns,
              wickets: fin ? fin.wickets : e.bowlerWickets,
              figuresAtMark: e.bowlerOvers + '-' + e.bowlerRuns + '-' + e.bowlerWickets,
              ballIndex: e.ballIndex
            }));
          } else if (e.type === 'hatTrick') {
            hatTricks.push(Object.assign({}, bowlBase, {
              type: 'hatTrick', playerId: e.playerId, name: e.name,
              streakBalls: e.streakBalls, ballLabel: e.ballLabel,
              ballIndex: e.ballIndex
            }));
          }
        });
      });
    });

    function newestFirst(a, b) {
      var d = String(b.date || '').localeCompare(String(a.date || ''));
      if (d) return d;
      var mm = String(b.matchId).localeCompare(String(a.matchId));
      if (mm) return mm;
      return (b.ballIndex || 0) - (a.ballIndex || 0);
    }
    batting.sort(newestFirst);
    bowling.sort(newestFirst);
    hatTricks.sort(newestFirst);

    var counts = { fifties: 0, hundreds: 0, fiveFors: bowling.length, hatTricks: hatTricks.length };
    batting.forEach(function (e) {
      if (e.mark >= 100) counts.hundreds++; else counts.fifties++;
    });
    return { batting: batting, bowling: bowling, hatTricks: hatTricks,
      counts: counts, matchesCounted: matchesCounted };
  }

  /*
   * tournamentMilestonesHTML(result, opts) — the Stats-tab
   * milestones section. opts: { titleFor(matchId) }.
   * '' when no milestone has been reached yet.
   */
  function tournamentMilestonesHTML(result, opts) {
    opts = opts || {};
    if (!result || (!result.batting.length && !result.bowling.length && !result.hatTricks.length)) return '';
    var titleFor = opts.titleFor || function () { return 'Match'; };
    function matchLink(e) {
      return '<a href="#/match/' + esc(e.matchId) + '">' + esc(titleFor(e.matchId)) + '</a>' +
        (e.live ? ' <span class="badge badge-live">LIVE</span>' : '');
    }
    var c = result.counts;
    var html = '<div class="milestone-counts">' +
      '<span class="team-pill">' + ic('bat') + c.fifties + ' fift' + (c.fifties === 1 ? 'y' : 'ies') + '</span>' +
      '<span class="team-pill">' + ic('hundred') + c.hundreds + ' hundred' + (c.hundreds === 1 ? '' : 's') + '</span>' +
      '<span class="team-pill">' + ic('ball', { color: '#37474F' }) + c.fiveFors + ' five-for' + (c.fiveFors === 1 ? '' : 's') + '</span>' +
      '<span class="team-pill">' + ic('hat') + c.hatTricks + ' hat-trick' + (c.hatTricks === 1 ? '' : 's') + '</span></div>';

    if (result.batting.length) {
      html += '<h4>Fifties &amp; hundreds</h4><div class="table-wrap"><table><thead><tr>' +
        '<th>Batter</th><th>Team</th><th class="num">Score</th><th class="num">Balls</th>' +
        '<th class="num">4s/6s</th><th class="num">Balls to ' + 'mark</th><th>Match</th><th>Date</th></tr></thead><tbody>' +
        result.batting.map(function (e) {
          return '<tr class="milestone-row"><td>' + (e.mark >= 100 ? ic('hundred') : ic('bat')) + ' <strong>' + esc(e.name) + '</strong>' +
            ' <span class="badge">' + e.mark + '</span></td>' +
            '<td>' + esc(e.teamName || '—') + (e.opponentName ? ' <span class="muted">v ' + esc(e.opponentName) + '</span>' : '') + '</td>' +
            '<td class="num"><strong>' + e.runs + (e.notOut ? '*' : '') + '</strong></td>' +
            '<td class="num">' + e.balls + '</td>' +
            '<td class="num">' + e.fours + '/' + e.sixes + '</td>' +
            '<td class="num">' + e.ballsToMark + '</td>' +
            '<td>' + matchLink(e) + '</td><td>' + esc(e.date || '—') + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    if (result.bowling.length) {
      html += '<h4>Five-wicket hauls</h4><div class="table-wrap"><table><thead><tr>' +
        '<th>Bowler</th><th>Team</th><th class="num">Figures</th><th class="num">At 5th wicket</th>' +
        '<th>Match</th><th>Date</th></tr></thead><tbody>' +
        result.bowling.map(function (e) {
          return '<tr class="milestone-row"><td>' + ic('ball', { color: '#37474F' }) + '<strong>' + esc(e.name) + '</strong></td>' +
            '<td>' + esc(e.teamName || '—') + (e.opponentName ? ' <span class="muted">v ' + esc(e.opponentName) + '</span>' : '') + '</td>' +
            '<td class="num"><strong>' + e.overs + '-' + e.runs + '-' + e.wickets + '</strong></td>' +
            '<td class="num">' + esc(e.figuresAtMark) + '</td>' +
            '<td>' + matchLink(e) + '</td><td>' + esc(e.date || '—') + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    if (result.hatTricks.length) {
      html += '<h4>Hat-tricks</h4><div class="table-wrap"><table><thead><tr>' +
        '<th>Bowler</th><th>Team</th><th>Three in three</th><th>Match</th><th>Date</th></tr></thead><tbody>' +
        result.hatTricks.map(function (e) {
          return '<tr class="milestone-row"><td>' + ic('hat') + '<strong>' + esc(e.name) + '</strong></td>' +
            '<td>' + esc(e.teamName || '—') + (e.opponentName ? ' <span class="muted">v ' + esc(e.opponentName) + '</span>' : '') + '</td>' +
            '<td>Balls ' + esc((e.streakBalls || []).join(', ')) + '</td>' +
            '<td>' + matchLink(e) + '</td><td>' + esc(e.date || '—') + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    html += '<p class="small muted">Milestones from every scored match (live innings included, marked LIVE); ' +
      'each innings counts once at its highest mark, and super-over milestones never count. Newest first.</p>';
    return html;
  }

  var api = {
    BATTING_MARKS: BATTING_MARKS,
    computeInningsMilestones: computeInningsMilestones,
    liveBanners: liveBanners,
    bannersHTML: bannersHTML,
    milestonesHTML: milestonesHTML,
    tournamentMilestones: tournamentMilestones,
    tournamentMilestonesHTML: tournamentMilestonesHTML
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Milestones = api;
})(typeof window !== 'undefined' ? window : globalThis);
