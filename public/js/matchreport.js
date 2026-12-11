/*
 * matchreport.js — Auto match report (FR-STA-30…32).
 *
 * Pure module (no DOM): loadable in the browser (window.MatchReport)
 * and in Node (module.exports), following the milestones.js /
 * partnerships.js pattern. Everything derives from the replayed ball
 * events — no new stored data, no external service — so every
 * completed match gets its report immediately and undo/redo simply
 * re-derive it. The report is deterministic local templating over
 * the stored balls: the same match always produces the same text.
 *
 * A report is built only for a completed match. Live and upcoming
 * matches return an explained unavailable state; no-result matches
 * get a short factual report (scores so far, no turning points
 * invented); a zero-ball completed match still reports cleanly.
 *
 * The report model:
 *   { available, status, kind ('result'|'no-result'), title,
 *     headline, subhead, result, innings: [inningsSummary],
 *     turningPoints: [turningPoint], performers: { mom, top },
 *     milestones: [entry], records: [line],
 *     special: { superOver, revised, impact: [line] }, text }
 * inningsSummary: { index, teamId, teamName, runs, wickets, overs,
 *   legalBalls, scoreLine, topScorer, bestBowler,
 *   highestPartnership, tempoNote, paragraph }
 * turningPoint: { kind ('biggestOver'|'wicketCluster'|
 *   'winningMoment'|'chaseTurn'|'tieMoment'|'milestone'),
 *   inningsIndex, teamName, ballLabel ('12.3'), ballIndex,
 *   sentence, scoreLine, rankScore } — up to three, chosen by rank
 *   and presented in ball order.
 *
 * Turning points are derived from the ball log: the biggest over,
 * a cluster of 3+ wickets within 12 legal balls, the chase equation
 * moment (the winning ball, or the ball where the required rate
 * climbed past the scoring rate for good), and milestone moments
 * from milestones.js. Top performers reuse Stats.computeMatchImpact
 * (flat batting/bowling/fielding/bonus/total fields) with the
 * stored Man of the Match honoured when present.
 *
 * The plain-text rendering is emoji-free and paste-ready for
 * WhatsApp/Facebook. Card labels come from i18n; the report body
 * stays English, like the auto-commentary.
 */
(function (global) {
  'use strict';

  var Scoring = (typeof module !== 'undefined' && module.exports)
    ? require('./scoring.js') : global.Scoring;
  var Settings = (typeof module !== 'undefined' && module.exports)
    ? require('./settings.js') : global.Settings;
  var Stats = (typeof module !== 'undefined' && module.exports)
    ? require('./stats.js') : global.Stats;
  var Partnerships = (typeof module !== 'undefined' && module.exports)
    ? require('./partnerships.js') : global.Partnerships;
  var Milestones = (typeof module !== 'undefined' && module.exports)
    ? require('./milestones.js') : global.Milestones;
  var ImpactPlayer = (typeof module !== 'undefined' && module.exports)
    ? require('./impactplayer.js') : global.ImpactPlayer;
  var Share = (typeof module !== 'undefined' && module.exports)
    ? require('./share.js') : global.Share;
  var Icons = (typeof module !== 'undefined' && module.exports)
    ? require('./icons.js') : global.Icons;
  function ic(name, opts) { return Icons ? Icons.icon(name, opts) : ''; }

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
  function fmt2(n) { return n == null || !isFinite(n) ? '—' : Number(n).toFixed(2); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function ordinal(n) {
    var v = n % 100;
    if (v >= 11 && v <= 13) return n + 'th';
    switch (n % 10) { case 1: return n + 'st'; case 2: return n + 'nd'; case 3: return n + 'rd'; default: return n + 'th'; }
  }
  function scoreText(teamName, runs, wickets, overs) {
    return teamName + ' ' + runs + '/' + wickets + ' (' + overs + ' ov)';
  }

  // Fallbacks mirror scoring.js run accounting, so even a raw
  // (non-replayed) ball list still derives a sensible report.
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
  function isLegalOf(b) {
    if (b.computed && typeof b.computed.isLegal === 'boolean') return b.computed.isLegal;
    return !(b.extraType === 'wide' || b.extraType === 'noball');
  }
  function isWicketBall(b) { return !!(b && b.wicket && b.wicket.type !== 'retiredhurt'); }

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
  function ballCountOf(score) {
    var n = 0;
    ((score && score.innings) || []).forEach(function (inn) {
      (inn.balls || []).forEach(function (b) {
        if (b && b.type !== 'swap' && b.type !== 'revision' && b.type !== 'impact') n++;
      });
    });
    return n;
  }

  /* ---------- result derivation (mirrors the app) ---------- */

  function superOverSummariesOf(score, settings, playerNames, teamNames) {
    return ((score && score.innings) || []).filter(function (inn) { return Scoring.isSuperOverInnings(inn); })
      .map(function (inn) {
        var s = Scoring.summary(inningsState(inn, settings, playerNames));
        return { teamId: inn.battingTeamId, teamName: nameOf(teamNames, inn.battingTeamId),
          runs: s.runs, wickets: s.wickets, legalBalls: s.legalBalls,
          round: inn.superOverRound || 1, part: inn.superOverPart || 1, ended: s.inningsEnded };
      });
  }

  function deriveResult(match, reg, settings, playerNames, teamNames, score) {
    if (match.result && match.result.text) return match.result;
    if (reg.length < 2) return { type: 'nr', winnerTeamId: null, marginType: null, margin: null, text: 'No result' };
    var s1 = reg[0].summary, s2 = reg[1].summary;
    var result = Scoring.computeResult(s1, s2, {
      team1Id: reg[0].meta.battingTeamId, team2Id: reg[1].meta.battingTeamId,
      team1Name: nameOf(teamNames, reg[0].meta.battingTeamId),
      team2Name: nameOf(teamNames, reg[1].meta.battingTeamId),
      maxWickets: Scoring.maxWicketsOf(reg[1].state),
      target: s2.target == null ? null : s2.target,
      revised: !!s2.revisedTarget
    });
    if (s2.revisedTarget) result.revisedTarget = s2.revisedTarget;
    if (result.type === 'tie') {
      var so = Scoring.computeSuperOverOutcome(superOverSummariesOf(score, settings, playerNames, teamNames));
      if (so.decided) {
        var winRound = so.rounds.filter(function (r) { return r.round === so.winningRound; })[0];
        var wSum = winRound.first.teamId === so.winnerTeamId ? winRound.first : winRound.second;
        var lSum = winRound.first.teamId === so.winnerTeamId ? winRound.second : winRound.first;
        result = { type: 'win', winnerTeamId: so.winnerTeamId, loserTeamId: so.loserTeamId,
          marginType: 'superOver', margin: so.marginRuns,
          text: nameOf(teamNames, so.winnerTeamId) + ' won the super over ' + wSum.runs + '–' + lSum.runs +
            ' (match tied ' + s1.runs + '–' + s2.runs + ')',
          superOver: { rounds: so.rounds, winningRound: so.winningRound,
            winnerTeamId: so.winnerTeamId, marginRuns: so.marginRuns } };
        if (s2.revisedTarget) result.revisedTarget = s2.revisedTarget;
      } else if (so.rounds.length) {
        result.superOver = { rounds: so.rounds, decided: false };
        result.text = 'Match tied (super over unfinished)';
      }
    }
    return result;
  }

  /* ---------- per-innings ball walk ---------- */

  /*
   * walkInnings(state, innMeta, playerNames) — one pass over the
   * ball log collecting what the turning-point rules need: per-ball
   * labels and running scores, over buckets, wicket positions and
   * the chase series (target/overs track rain revisions).
   */
  function walkInnings(state, innMeta, playerNames) {
    var settings = (state && state.settings) || {};
    var names = playerNames || {};
    var target = state && state.config ? state.config.target : null;
    var oversLimit = state && state.config ? state.config.oversLimit : null;
    // config.target/oversLimit are the FINAL values after replay;
    // the walk needs the starting ones, which the meta snapshots.
    target = innMeta && innMeta.originalTarget != null ? innMeta.originalTarget
      : (innMeta && innMeta.target != null ? innMeta.target : target);
    oversLimit = innMeta && Object.prototype.hasOwnProperty.call(innMeta, 'originalOversLimit')
      ? innMeta.originalOversLimit
      : (innMeta && innMeta.oversLimit != null ? innMeta.oversLimit
        : (settings.oversPerInnings == null ? oversLimit : settings.oversPerInnings));

    var balls = [], overs = {}, wicketAt = [], chase = [];
    var runs = 0, wickets = 0, legalBalls = 0, ballIndex = -1;
    var winning = null;

    ((state && state.balls) || []).forEach(function (b) {
      if (!b || b.type === 'swap' || b.type === 'impact') return;
      if (b.type === 'revision') {
        target = b.target != null ? Number(b.target) : target;
        oversLimit = b.oversLimit != null ? Number(b.oversLimit) : oversLimit;
        if (target != null && runs >= target && !winning) {
          winning = { ballIndex: ballIndex, ballLabel: oversString(legalBalls),
            runs: runs, wickets: wickets, legalBalls: legalBalls, viaRevision: true,
            strikerId: null, ball: null, target: target,
            ballsRemaining: oversLimit != null ? Math.max(0, oversLimit * 6 - legalBalls) : null };
        }
        return;
      }
      ballIndex++;
      var total = totalRunsOf(b, settings);
      var isLegal = isLegalOf(b);
      var labelLegal = legalBalls + 1;
      var ballLabel = Math.floor((labelLegal - 1) / 6) + '.' + (((labelLegal - 1) % 6) + 1);
      var overIndex = Math.floor(legalBalls / 6);
      var before = { runs: runs, wickets: wickets, legalBalls: legalBalls };
      runs += total;
      if (isLegal) legalBalls++;
      if (isWicketBall(b)) wickets++;
      var rec = { ballIndex: ballIndex, ballLabel: ballLabel, overNumber: overIndex + 1,
        ball: b, totalRuns: total, isLegal: isLegal, isWicket: isWicketBall(b),
        before: before, runs: runs, wickets: wickets, legalBalls: legalBalls,
        overs: oversString(legalBalls), bowlerId: b.bowlerId, strikerId: b.strikerId,
        target: target, oversLimit: oversLimit };
      balls.push(rec);

      var ov = overs[overIndex] || (overs[overIndex] = { overNumber: overIndex + 1,
        runs: 0, legalBalls: 0, bowlerId: b.bowlerId, lastBallIndex: ballIndex,
        lastLabel: ballLabel, endRuns: runs, endWickets: wickets, endLegalBalls: legalBalls });
      ov.runs += total;
      if (isLegal) ov.legalBalls++;
      ov.lastBallIndex = ballIndex; ov.lastLabel = ballLabel;
      ov.endRuns = runs; ov.endWickets = wickets; ov.endLegalBalls = legalBalls;

      if (rec.isWicket) {
        wicketAt.push({ pos: legalBalls, ballIndex: ballIndex, ballLabel: ballLabel,
          bowlerId: b.bowlerId, before: before,
          runs: runs, wickets: wickets, legalBalls: legalBalls, overs: rec.overs });
      }
      if (target != null && oversLimit != null && isFinite(oversLimit)) {
        var ballsRemaining = oversLimit * 6 - legalBalls;
        var runsNeeded = target - runs;
        if (ballsRemaining > 0 && runsNeeded > 0 && legalBalls > 0) {
          var crr = runs / (legalBalls / 6);
          var rrr = runsNeeded / (ballsRemaining / 6);
          chase.push({ ballIndex: ballIndex, ballLabel: ballLabel, runs: runs,
            wickets: wickets, legalBalls: legalBalls, overs: rec.overs,
            runsNeeded: runsNeeded, ballsRemaining: ballsRemaining,
            crr: crr, rrr: rrr, gap: rrr - crr });
        }
      }
      if (target != null && runs >= target && !winning) {
        winning = { ballIndex: ballIndex, ballLabel: ballLabel, runs: runs,
          wickets: wickets, legalBalls: legalBalls, viaRevision: false,
          strikerId: b.strikerId, ball: b, target: target,
          ballsRemaining: oversLimit != null && isFinite(oversLimit)
            ? Math.max(0, oversLimit * 6 - legalBalls) : null };
      }
    });

    return { balls: balls, overs: Object.keys(overs).map(function (k) { return overs[k]; }),
      wicketAt: wicketAt, chase: chase, winning: winning,
      finalTarget: target, finalOversLimit: oversLimit, names: names };
  }

  function outcomePhrase(b, names, settings) {
    if (!b) return 'scored the winning runs';
    var fourVal = settings.boundaryFourRuns == null ? 4 : settings.boundaryFourRuns;
    var sixVal = settings.boundarySixRuns == null ? 6 : settings.boundarySixRuns;
    if (b.extraType === 'wide') return 'the winning run came from a wide';
    if ((b.batRuns || 0) === sixVal && (b.extraType == null || b.extraType === 'noball')) return 'hit a six';
    if ((b.batRuns || 0) === fourVal && (b.extraType == null || b.extraType === 'noball')) return 'hit a four';
    if (b.extraType === 'noball') return 'the winning runs came off a no-ball';
    if (b.extraType === 'bye' || b.extraType === 'legbye') return 'the winning run came from a ' + (b.extraType === 'bye' ? 'bye' : 'leg-bye');
    var bat = b.batRuns || 0;
    if (bat === 1) return 'took the winning single';
    if (bat > 1) return 'scored ' + bat + ' runs';
    return 'scored the winning runs';
  }

  /* ---------- turning points ---------- */

  function inningsCandidates(inn, walk, milestones, names, ctx) {
    var teamName = inn.teamName;
    var settings = inn.state.settings || {};
    var out = [];
    function scoreLine(runs, wickets, legalBalls) {
      return scoreText(teamName, runs, wickets, oversString(legalBalls));
    }

    // Biggest over (at least 10 runs, so a quiet match invents none).
    var big = null;
    walk.overs.forEach(function (ov) {
      if (ov.runs < 10 || ov.legalBalls === 0) return;
      if (!big || ov.runs > big.runs) big = ov;
    });
    if (big) {
      out.push({ kind: 'biggestOver', inningsIndex: inn.index, teamName: teamName,
        ballLabel: big.lastLabel, ballIndex: big.lastBallIndex,
        overNumber: big.overNumber, overRuns: big.runs, bowlerId: big.bowlerId,
        sentence: 'Over ' + big.overNumber + ' was the biggest of the innings — ' +
          big.runs + ' runs off ' + nameOf(names, big.bowlerId) + ' took ' + teamName +
          ' to ' + big.endRuns + '/' + big.endWickets + '.',
        scoreLine: scoreLine(big.endRuns, big.endWickets, big.endLegalBalls),
        rankScore: 55 + Math.min(big.runs, 30) });
    }

    // Wicket cluster: the tightest window of 3+ wickets inside 12
    // legal balls (most wickets, then shortest span, then earliest).
    var w = walk.wicketAt, bestCluster = null;
    for (var i = 0; i < w.length; i++) {
      for (var j = i + 2; j < w.length; j++) {
        var span = w[j].pos - w[i].pos;
        if (span > 11) break;
        var cand = { i: i, j: j, count: j - i + 1, span: span + 1 };
        if (!bestCluster || cand.count > bestCluster.count ||
            (cand.count === bestCluster.count && cand.span < bestCluster.span)) bestCluster = cand;
      }
    }
    if (bestCluster) {
      var first = w[bestCluster.i], last = w[bestCluster.j];
      var bowlerNames = [];
      for (var k = bestCluster.i; k <= bestCluster.j; k++) {
        var bn = nameOf(names, w[k].bowlerId);
        if (bowlerNames.indexOf(bn) === -1) bowlerNames.push(bn);
      }
      out.push({ kind: 'wicketCluster', inningsIndex: inn.index, teamName: teamName,
        ballLabel: last.ballLabel, ballIndex: last.ballIndex,
        wickets: bestCluster.count, spanBalls: bestCluster.span, bowlerNames: bowlerNames,
        sentence: bestCluster.count + ' wickets fell in ' + bestCluster.span + ' balls — ' +
          teamName + ' slid from ' + first.before.runs + '/' + first.before.wickets + ' to ' +
          last.runs + '/' + last.wickets + ', with ' + bowlerNames.join(' and ') + ' doing the damage.',
        scoreLine: scoreLine(last.runs, last.wickets, last.legalBalls),
        rankScore: 88 + 2 * bestCluster.count });
    }

    // Chase moments.
    if (walk.winning) {
      var win = walk.winning;
      var spare = win.ballsRemaining != null
        ? ', winning with ' + plural(win.ballsRemaining, 'ball', 'balls') + ' to spare' : '';
      var sentence;
      if (win.viaRevision) {
        sentence = 'The rain revision settled the chase at ' + win.ballLabel + ' — ' + teamName +
          ' had already passed the revised target of ' + win.target + ' on ' + win.runs + '/' + win.wickets + '.';
      } else {
        var phrase = outcomePhrase(win.ball, names, settings);
        var who = phrase.indexOf('the winning') === 0
          ? phrase.charAt(0).toUpperCase() + phrase.slice(1)
          : nameOf(names, win.strikerId) + ' ' + phrase;
        sentence = teamName + ' sealed the chase at ' + win.ballLabel + ' as ' +
          who.charAt(0).toLowerCase() + who.slice(1) + ' to finish on ' +
          win.runs + '/' + win.wickets + spare + '.';
        if (phrase.indexOf('the winning') === 0) {
          sentence = teamName + ' sealed the chase at ' + win.ballLabel + ' — ' + phrase +
            ', finishing on ' + win.runs + '/' + win.wickets + spare + '.';
        }
      }
      out.push({ kind: 'winningMoment', inningsIndex: inn.index, teamName: teamName,
        ballLabel: win.ballLabel, ballIndex: win.ballIndex, target: win.target,
        ballsRemaining: win.ballsRemaining, sentence: sentence,
        scoreLine: scoreLine(win.runs, win.wickets, win.legalBalls), rankScore: 100 });
    } else if (walk.chase.length) {
      // The decisive crossing: the last ball where the required rate
      // climbed past the scoring rate; failing that, the first ball
      // (after 12 legal balls) where it led by 4+ an over.
      var turn = null;
      for (var c = 1; c < walk.chase.length; c++) {
        if (walk.chase[c - 1].gap <= 0 && walk.chase[c].gap > 0) turn = walk.chase[c];
      }
      if (!turn) {
        for (var c2 = 0; c2 < walk.chase.length; c2++) {
          if (walk.chase[c2].legalBalls >= 12 && walk.chase[c2].gap >= 4) { turn = walk.chase[c2]; break; }
        }
      }
      if (turn) {
        out.push({ kind: 'chaseTurn', inningsIndex: inn.index, teamName: teamName,
          ballLabel: turn.ballLabel, ballIndex: turn.ballIndex,
          runsNeeded: turn.runsNeeded, ballsRemaining: turn.ballsRemaining,
          sentence: 'The chase turned at ' + turn.ballLabel + ': ' + teamName + ' needed ' +
            turn.runsNeeded + ' off ' + turn.ballsRemaining + ' balls (' + fmt2(turn.rrr) +
            ' an over) and the required rate had climbed past their scoring rate of ' + fmt2(turn.crr) + '.',
          scoreLine: scoreLine(turn.runs, turn.wickets, turn.legalBalls), rankScore: 82 });
      }
    }

    // A tied finish (no super-over decider): the levelling ball.
    if (ctx && ctx.tiedFinish && inn.index === ctx.lastRegIndex && walk.balls.length) {
      var lastBall = walk.balls[walk.balls.length - 1];
      out.push({ kind: 'tieMoment', inningsIndex: inn.index, teamName: teamName,
        ballLabel: lastBall.ballLabel, ballIndex: lastBall.ballIndex,
        sentence: 'The scores finished level at ' + lastBall.ballLabel + ' — ' + teamName +
          ' closed on ' + lastBall.runs + '/' + lastBall.wickets + ' and the match was tied.',
        scoreLine: scoreLine(lastBall.runs, lastBall.wickets, lastBall.legalBalls), rankScore: 90 });
    }

    // Milestone moments.
    (milestones || []).forEach(function (e) {
      var rank = e.type === 'hatTrick' ? 96
        : e.type === 'hundred' ? 86
        : e.type === 'fiveWickets' ? 85
        : e.type === 'battingMark' ? 90
        : 60 + Math.min(10, Math.max(0, (40 - (e.batterBalls || 40)) / 2));
      var sentence;
      if (e.type === 'hatTrick') {
        sentence = e.name + ' completed a hat-trick at ' + e.ballLabel + ' — three wickets in three balls (' +
          (e.streakBalls || []).join(', ') + ').';
      } else if (e.type === 'fiveWickets') {
        sentence = e.name + ' took a five-wicket haul at ' + e.ballLabel + ' (' +
          e.bowlerOvers + '-' + e.bowlerRuns + '-' + e.bowlerWickets + ').';
      } else {
        sentence = e.name + ' reached ' + (e.mark === 50 ? 'a fifty' : e.mark === 100 ? 'a hundred' : e.mark) +
          ' at ' + e.ballLabel + ' (' + e.batterRuns + ' off ' + e.batterBalls + ' balls).';
      }
      out.push({ kind: 'milestone', milestoneType: e.type, inningsIndex: inn.index,
        teamName: teamName, ballLabel: e.ballLabel, ballIndex: e.ballIndex,
        playerId: e.playerId, sentence: sentence,
        scoreLine: scoreText(teamName, e.scoreAfter.runs, e.scoreAfter.wickets, e.scoreAfter.overs),
        rankScore: rank });
    });

    return out;
  }

  function selectTurningPoints(candidates) {
    var byBall = {};
    (candidates || []).forEach(function (c) {
      var key = c.inningsIndex + ':' + c.ballIndex;
      if (!byBall[key] || c.rankScore > byBall[key].rankScore) byBall[key] = c;
    });
    var pool = Object.keys(byBall).map(function (k) { return byBall[k]; });
    pool.sort(function (a, b) {
      if (b.rankScore !== a.rankScore) return b.rankScore - a.rankScore;
      if (a.inningsIndex !== b.inningsIndex) return a.inningsIndex - b.inningsIndex;
      return a.ballIndex - b.ballIndex;
    });
    var picked = pool.slice(0, 3);
    picked.sort(function (a, b) {
      if (a.inningsIndex !== b.inningsIndex) return a.inningsIndex - b.inningsIndex;
      return a.ballIndex - b.ballIndex;
    });
    return picked;
  }

  /* ---------- innings summaries ---------- */

  function tempoNoteOf(inn, milestones, walk) {
    var fifties = (milestones || []).filter(function (e) { return e.mark === 50; });
    if (fifties.length) {
      var fastest = fifties.slice().sort(function (a, b) { return a.batterBalls - b.batterBalls; })[0];
      return { kind: 'fastestFifty', playerId: fastest.playerId, name: fastest.name,
        balls: fastest.batterBalls,
        sentence: 'The fastest fifty came from ' + fastest.name + ', off ' + fastest.batterBalls + ' balls.' };
    }
    var s = inn.summary;
    if (s.legalBalls >= 24 && walk.balls.length) {
      var half = Math.floor(s.legalBalls / 2);
      var firstRuns = 0, secondRuns = 0;
      walk.balls.forEach(function (b) {
        if (b.legalBalls <= half) firstRuns += b.totalRuns; else secondRuns += b.totalRuns;
      });
      var rpo1 = firstRuns / (half / 6), rpo2 = secondRuns / ((s.legalBalls - half) / 6);
      if (Math.abs(rpo2 - rpo1) >= 1) {
        return { kind: rpo2 > rpo1 ? 'accelerated' : 'slowed',
          sentence: 'Scoring ' + (rpo2 > rpo1 ? 'sped up' : 'slowed') + ' from ' + fmt2(rpo1) +
            ' to ' + fmt2(rpo2) + ' runs per over across the innings.' };
      }
    }
    return null;
  }

  function inningsSummaryOf(inn, walk, milestones, names, opts) {
    opts = opts || {};
    var s = inn.summary, teamName = inn.teamName;
    var batting = Scoring.battingCard(inn.state).filter(function (b) { return b.balls > 0 || b.runs > 0 || b.out; });
    var topScorer = null;
    batting.forEach(function (b) {
      if (!topScorer || b.runs > topScorer.runs ||
          (b.runs === topScorer.runs && b.balls < topScorer.balls)) topScorer = b;
    });
    var bestBowler = null;
    Scoring.bowlingCard(inn.state).forEach(function (b) {
      if (!bestBowler || b.wickets > bestBowler.wickets ||
          (b.wickets === bestBowler.wickets && b.runs < bestBowler.runs) ||
          (b.wickets === bestBowler.wickets && b.runs === bestBowler.runs && b.legalBalls < bestBowler.legalBalls)) bestBowler = b;
    });
    var highestPartnership = null;
    if (Partnerships) {
      Partnerships.computePartnerships(inn.state, names).forEach(function (st) {
        if (!highestPartnership || st.runs > highestPartnership.runs ||
            (st.runs === highestPartnership.runs && st.balls < highestPartnership.balls)) highestPartnership = st;
      });
    }
    var tempo = tempoNoteOf(inn, milestones, walk);

    var sentences = [];
    var target = s.target;
    if (s.legalBalls === 0 && walk.balls.length === 0) {
      sentences.push(teamName + "'s innings never got started — no balls were bowled.");
    } else if (target != null && inn.index > 0) {
      if (s.runs >= target) {
        sentences.push(teamName + ' chased down ' + target + ' to finish on ' + s.runs + '/' + s.wickets +
          ' in ' + s.overs + ' overs.');
      } else if (s.runs === target - 1 && s.inningsEnded) {
        sentences.push(teamName + ' finished level on ' + s.runs + '/' + s.wickets + ' in ' + s.overs +
          ' overs, one short of the target of ' + target + '.');
      } else if (s.inningsEnded && s.allOut) {
        sentences.push(teamName + ' were bowled out for ' + s.runs + ' in ' + s.overs + ' overs, ' +
          plural((target - 1) - s.runs, 'run', 'runs') + ' short of the target of ' + target + '.');
      } else if (s.inningsEnded) {
        sentences.push(teamName + ' finished on ' + s.runs + '/' + s.wickets + ' in ' + s.overs + ' overs, ' +
          plural((target - 1) - s.runs, 'run', 'runs') + ' short of the target of ' + target + '.');
      } else {
        sentences.push(teamName + ' were ' + s.runs + '/' + s.wickets + ' after ' + s.overs +
          ' overs chasing ' + target + ' when the match ended.');
      }
    } else if (s.allOut) {
      sentences.push(teamName + ' were bowled out for ' + s.runs + ' in ' + s.overs + ' overs.');
    } else if (inn.state.endReason === 'declared') {
      sentences.push(teamName + ' declared on ' + s.runs + '/' + s.wickets + ' after ' + s.overs + ' overs.');
    } else if (s.inningsEnded) {
      sentences.push(teamName + ' made ' + s.runs + '/' + s.wickets + ' in ' + s.overs + ' overs.');
    } else {
      sentences.push(teamName + ' were ' + s.runs + '/' + s.wickets + ' after ' + s.overs +
        ' overs when the match ended.');
    }
    if (topScorer && topScorer.runs > 0) {
      sentences.push(topScorer.name + ' top-scored with ' + topScorer.runs + (topScorer.out ? '' : '*') +
        ' off ' + topScorer.balls + ' balls (' + plural(topScorer.fours, 'four', 'fours') + ', ' +
        plural(topScorer.sixes, 'six', 'sixes') + ').');
    }
    if (!opts.short) {
      if (highestPartnership && highestPartnership.runs > 0) {
        var pair = highestPartnership.batters.map(function (b) { return b.name; }).join(' and ');
        sentences.push('The best stand was ' + highestPartnership.runs + ' for the ' +
          ordinal(highestPartnership.wicket) + ' wicket between ' + pair + '.');
      }
      if (bestBowler && bestBowler.wickets > 0) {
        sentences.push(bestBowler.name + ' was the pick of the bowlers with ' +
          bestBowler.wickets + ' for ' + bestBowler.runs + '.');
      }
      if (tempo) sentences.push(tempo.sentence);
    }

    return { index: inn.index, teamId: inn.meta.battingTeamId, teamName: teamName,
      runs: s.runs, wickets: s.wickets, overs: s.overs, legalBalls: s.legalBalls,
      scoreLine: scoreText(teamName, s.runs, s.wickets, s.overs),
      topScorer: topScorer ? { playerId: topScorer.playerId, name: topScorer.name,
        runs: topScorer.runs, balls: topScorer.balls, fours: topScorer.fours,
        sixes: topScorer.sixes, notOut: !topScorer.out } : null,
      bestBowler: bestBowler ? { playerId: bestBowler.playerId, name: bestBowler.name,
        overs: bestBowler.overs, maidens: bestBowler.maidens, runs: bestBowler.runs,
        wickets: bestBowler.wickets, figures: bestBowler.wickets + '/' + bestBowler.runs } : null,
      highestPartnership: highestPartnership ? { runs: highestPartnership.runs,
        wicket: highestPartnership.wicket, balls: highestPartnership.balls,
        batters: highestPartnership.batters.map(function (b) {
          return { playerId: b.playerId, name: b.name, runs: b.runs, balls: b.balls };
        }), unbroken: highestPartnership.unbroken } : null,
      tempoNote: tempo, paragraph: sentences.join(' ') };
  }

  /* ---------- special lines ---------- */

  function superOverSpecial(score, settings, playerNames, teamNames) {
    var sums = superOverSummariesOf(score, settings, playerNames, teamNames);
    if (!sums.length) return null;
    var outcome = Scoring.computeSuperOverOutcome(sums);
    var lines = outcome.rounds.map(function (r) {
      var parts = [];
      if (r.first) parts.push(r.first.teamName + ' ' + r.first.runs + '/' + r.first.wickets);
      if (r.second) parts.push(r.second.teamName + ' ' + r.second.runs + '/' + r.second.wickets);
      return 'Round ' + r.round + ': ' + parts.join(', ') + '.';
    });
    var decider = outcome.decided
      ? nameOf(teamNames, outcome.winnerTeamId) + ' won the super over by ' +
        plural(outcome.marginRuns, 'run', 'runs') + '.'
      : 'The super over did not produce a winner.';
    return { rounds: outcome.rounds, decided: outcome.decided,
      winnerTeamId: outcome.winnerTeamId, marginRuns: outcome.marginRuns,
      lines: lines, decider: decider,
      text: 'Super over: ' + lines.join(' ') + ' ' + decider };
  }

  function revisedSpecial(reg, result, teamNames) {
    if (reg.length < 2) return null;
    var s2 = reg[1].summary;
    var snap = s2.revisedTarget || (result && result.revisedTarget) || null;
    if (!snap) return null;
    var team2 = nameOf(teamNames, reg[1].meta.battingTeamId);
    var target = snap && snap.target != null ? snap.target : s2.target;
    var par = snap && snap.par != null ? snap.par : (target != null ? target - 1 : null);
    var overs = snap && snap.revisedOvers != null ? snap.revisedOvers : s2.oversQuota;
    var outcome;
    if (s2.runs >= target) {
      outcome = team2 + ' reached the revised target' +
        (s2.ballsRemaining != null ? ' with ' + plural(s2.ballsRemaining, 'ball', 'balls') + ' to spare' : '') + '.';
    } else if (s2.runs === par) {
      outcome = team2 + ' finished level on par, so the match was tied.';
    } else {
      outcome = team2 + ' finished ' + plural(par - s2.runs, 'run', 'runs') + ' short of par.';
    }
    var revisions = snap && snap.history ? snap.history.length : 1;
    var text = 'Rain-revised target: ' + team2 + ' needed ' + target +
      (overs != null ? ' in ' + overs + ' overs' : '') + ' (par ' + par +
      (snap && snap.originalTarget != null ? ', originally ' + snap.originalTarget +
        (snap.originalOvers != null ? ' in ' + snap.originalOvers + ' overs' : '') : '') +
      (revisions > 1 ? '; revised ' + revisions + ' times' : '') + '). ' +
      team2 + ' finished on ' + s2.runs + '/' + s2.wickets + ' — ' + outcome;
    return { target: target, par: par, overs: overs, revisions: revisions,
      method: snap ? snap.method : null, text: text };
  }

  function impactSpecial(score, playerNames, teamNames) {
    if (!ImpactPlayer) return [];
    return ImpactPlayer.collectSubs(score).map(function (sub) {
      return { teamId: sub.teamId, inId: sub.inId, outId: sub.outId,
        inningsIndex: sub.inningsIndex, betweenInnings: sub.betweenInnings,
        text: 'Impact player: ' + nameOf(playerNames, sub.inId) + ' replaced ' +
          nameOf(playerNames, sub.outId) + ' for ' + nameOf(teamNames, sub.teamId) +
          (sub.betweenInnings ? ' at the innings break' : ' in innings ' + (sub.inningsIndex + 1)) + '.' };
    });
  }

  var RECORD_LABELS = {
    highestScore: 'Highest individual score', bestBowling: 'Best bowling figures',
    highestTeamTotal: 'Highest team total', fastestFifty: 'Fastest fifty',
    fastestHundred: 'Fastest hundred', mostSixesInnings: 'Most sixes in an innings',
    mostFoursInnings: 'Most fours in an innings', mostTeamSixes: 'Most team sixes in an innings'
  };
  function recordLines(match, recordsResult) {
    var holders = recordsResult && recordsResult.holders;
    if (!holders || !match) return [];
    var lines = [];
    Object.keys(RECORD_LABELS).forEach(function (key) {
      var h = holders[key];
      if (!h || h.matchId !== match.id) return;
      var figure = '';
      if (key === 'highestScore') figure = h.name + ' ' + h.runs;
      else if (key === 'bestBowling') figure = h.name + ' ' + h.wickets + '/' + h.runs;
      else if (key === 'highestTeamTotal') figure = h.teamName + ' ' + h.runs + '/' + h.wickets;
      else if (key === 'fastestFifty' || key === 'fastestHundred') figure = h.name + ' (' + h.ballsToMark + ' balls)';
      else if (key === 'mostSixesInnings') figure = h.name + ' (' + h.sixes + ' sixes)';
      else if (key === 'mostFoursInnings') figure = h.name + ' (' + h.fours + ' fours)';
      else if (key === 'mostTeamSixes') figure = h.teamName + ' (' + h.sixes + ' sixes)';
      lines.push({ key: key, label: RECORD_LABELS[key], figure: figure,
        text: 'All-time record — ' + RECORD_LABELS[key] + ': ' + figure + '.' });
    });
    return lines;
  }

  /* ---------- performers ---------- */

  function performersOf(match, score, ctx, settings, playerNames, teamNames) {
    var impact = Stats ? Stats.computeMatchImpact(match, score, {
      settings: settings, playerNames: playerNames, teamNames: teamNames }) : { mom: null, ranked: [] };
    var ranked = impact.ranked || [];
    var balls = ballCountOf(score);
    var top = balls > 0 ? ranked.slice(0, 3).map(function (e, i) {
      return { rank: i + 1, playerId: e.playerId, name: e.name, teamId: e.teamId,
        teamName: e.teamName, batting: e.batting, bowling: e.bowling,
        fielding: e.fielding, bonus: e.bonus, total: e.total,
        runs: e.runs, wickets: e.wickets };
    }) : [];
    var mom = null;
    var stored = match.result && match.result.mom;
    if (stored && stored.playerId) {
      var entry = ranked.filter(function (r) { return r.playerId === stored.playerId; })[0];
      var teamId = entry ? entry.teamId : null;
      if (!teamId) {
        [match.teamAId, match.teamBId].forEach(function (tid) {
          if (((match.playingXI || {})[tid] || []).indexOf(stored.playerId) !== -1) teamId = tid;
        });
      }
      mom = { playerId: stored.playerId,
        name: nameOf(playerNames, stored.playerId),
        teamId: teamId, teamName: teamId ? nameOf(teamNames, teamId) : null,
        points: entry ? entry.total : stored.points, auto: stored.auto !== false };
    } else if (impact.mom) {
      var topEntry = ranked[0];
      mom = { playerId: impact.mom.playerId, name: nameOf(playerNames, impact.mom.playerId),
        teamId: topEntry ? topEntry.teamId : null,
        teamName: topEntry ? topEntry.teamName : null,
        points: impact.mom.points, auto: true };
    }
    return { mom: mom, top: top };
  }

  /* ---------- build ---------- */

  function unavailable(match, reason, message) {
    return { available: false, status: match ? match.status : null,
      reason: reason, message: message, text: '' };
  }

  /*
   * buildMatchReport(match, score, ctx) -> model
   * ctx: { settings | globalSettings + tournament, playerNames,
   *   teamNames, tournamentName, title, dateLabel, recordsResult }
   */
  function buildMatchReport(match, score, ctx) {
    ctx = ctx || {};
    if (!match) return unavailable(null, 'no-match', 'Match report unavailable.');
    if (match.status === 'live') {
      return unavailable(match, 'live', 'The match report will be available after the match is completed.');
    }
    if (match.status !== 'completed') {
      return unavailable(match, 'upcoming', 'The match report will be available after the match is completed.');
    }
    if (!score) return unavailable(match, 'score-loading', 'Loading scorecard…');

    var settings = effectiveSettings(match, ctx);
    var playerNames = ctx.playerNames || {};
    var teamNames = ctx.teamNames || {};
    if (ctx.tournament) {
      (ctx.tournament.players || []).forEach(function (p) { if (!playerNames[p.id]) playerNames[p.id] = p.name; });
      (ctx.tournament.teams || []).forEach(function (t) { if (!teamNames[t.id]) teamNames[t.id] = t.name; });
    }
    var tournamentName = ctx.tournamentName || (ctx.tournament && ctx.tournament.name) || null;
    var title = ctx.title || (match.teamAId && match.teamBId
      ? nameOf(teamNames, match.teamAId) + ' vs ' + nameOf(teamNames, match.teamBId)
      : (match.label || 'Match'));

    var reg = [];
    ((score && score.innings) || []).forEach(function (inn) {
      if (Scoring.isSuperOverInnings(inn)) return;
      var state = inningsState(inn, settings, playerNames);
      reg.push({ index: reg.length, meta: inn, state: state,
        summary: Scoring.summary(state), teamName: nameOf(teamNames, inn.battingTeamId) });
    });

    var result = deriveResult(match, reg, settings, playerNames, teamNames, score);
    var isNoResult = result.type === 'nr';

    var walks = [], inningsMilestones = [], milestoneEntries = [];
    reg.forEach(function (inn) {
      var walk = walkInnings(inn.state, inn.meta, playerNames);
      walks.push(walk);
      var ms = Milestones ? Milestones.computeInningsMilestones(inn.state, playerNames, { teamName: inn.teamName }) : { events: [] };
      inningsMilestones.push(ms.events);
      ms.events.forEach(function (e) {
        var bowlingEvent = e.type === 'fiveWickets' || e.type === 'hatTrick';
        milestoneEntries.push({ type: e.type, mark: e.mark, playerId: e.playerId, name: e.name,
          teamName: bowlingEvent ? nameOf(teamNames, inn.meta.bowlingTeamId) : inn.teamName,
          inningsIndex: inn.index, ballLabel: e.ballLabel, ballIndex: e.ballIndex,
          label: e.label, detail: e.detail,
          scoreLine: scoreText(inn.teamName, e.scoreAfter.runs, e.scoreAfter.wickets, e.scoreAfter.overs) });
      });
    });

    var innings = reg.map(function (inn, i) {
      return inningsSummaryOf(inn, walks[i], inningsMilestones[i], playerNames, { short: isNoResult });
    });

    var turningPoints = [];
    if (!isNoResult) {
      var candidates = [];
      var tiedFinish = result.type === 'tie';
      reg.forEach(function (inn, i) {
        candidates = candidates.concat(inningsCandidates(inn, walks[i], inningsMilestones[i], playerNames,
          { tiedFinish: tiedFinish, lastRegIndex: reg.length - 1 }));
      });
      turningPoints = selectTurningPoints(candidates);
    }

    var performers = performersOf(match, score, ctx, settings, playerNames, teamNames);
    var special = {
      superOver: superOverSpecial(score, settings, playerNames, teamNames),
      revised: revisedSpecial(reg, result, teamNames),
      impact: impactSpecial(score, playerNames, teamNames)
    };
    var records = recordLines(match, ctx.recordsResult);

    var subParts = [tournamentName, match.label || null,
      ctx.dateLabel || (match.date ? match.date + (match.startTime ? ' ' + match.startTime : '') : null),
      match.venue || null].filter(Boolean);

    var model = { available: true, status: match.status,
      kind: isNoResult ? 'no-result' : 'result',
      title: title, headline: result.text, subhead: subParts.join(' · '),
      subParts: subParts, result: result, innings: innings,
      turningPoints: turningPoints, performers: performers,
      milestones: milestoneEntries, records: records, special: special,
      ballsBowled: ballCountOf(score) };
    model.text = reportText(model);
    return model;
  }

  /* ---------- plain text ---------- */

  function reportText(model) {
    if (!model || !model.available) return '';
    var lines = [];
    lines.push(model.title + ' — Match report');
    lines.push(model.headline);
    if (model.subhead) lines.push(model.subhead);
    lines.push('');
    model.innings.forEach(function (inn) {
      lines.push(inn.paragraph);
      lines.push('');
    });
    if (model.innings.length === 0) {
      lines.push('No innings were played.');
      lines.push('');
    }
    if (model.special.superOver) lines.push(model.special.superOver.text);
    if (model.special.revised) lines.push(model.special.revised.text);
    model.special.impact.forEach(function (s) { lines.push(s.text); });
    if (model.special.superOver || model.special.revised || model.special.impact.length) lines.push('');
    if (model.turningPoints.length) {
      lines.push('Turning points:');
      model.turningPoints.forEach(function (tp) {
        lines.push('- ' + tp.ballLabel + ' — ' + tp.sentence + ' (' + tp.scoreLine + ')');
      });
      lines.push('');
    }
    if (model.performers.mom || model.performers.top.length) {
      lines.push('Top performers:');
      if (model.performers.mom) {
        var mom = model.performers.mom;
        lines.push('Man of the Match: ' + mom.name + (mom.teamName ? ' (' + mom.teamName + ')' : '') +
          ' — ' + mom.points + ' pts');
      }
      model.performers.top.forEach(function (p) {
        lines.push(p.rank + '. ' + p.name + (p.teamName ? ' (' + p.teamName + ')' : '') +
          ' — ' + p.total + ' pts (bat ' + p.batting + ', bowl ' + p.bowling +
          ', field ' + p.fielding + ', bonus ' + p.bonus + ')');
      });
      lines.push('');
    }
    if (model.milestones.length) {
      lines.push('Milestones:');
      model.milestones.forEach(function (m) {
        lines.push('- ' + m.label + ' (' + m.ballLabel + ' ov, ' + m.scoreLine + ')');
      });
      lines.push('');
    }
    model.records.forEach(function (r) { lines.push(r.text); });
    while (lines.length && lines[lines.length - 1] === '') lines.pop();
    return lines.join('\n');
  }

  /* ---------- HTML ---------- */

  var DEFAULT_LABELS = {
    title: 'Match report',
    afterMatch: 'The match report will be available after the match is completed.',
    loading: 'Loading scorecard…',
    turningPoints: 'Turning points', topPerformers: 'Top performers',
    milestones: 'Milestones', records: 'Records',
    copy: 'Copy report', share: 'Share…', print: 'Print report',
    note: 'Generated automatically from the ball-by-ball record. The report text is in English.',
    mom: 'Man of the Match', player: 'Player', team: 'Team',
    bat: 'Bat', bowl: 'Bowl', field: 'Field', bonus: 'Bonus', total: 'Total', pts: 'pts'
  };

  /*
   * reportHTML(model, opts) — the scorecard card. opts: { labels
   * (i18n strings), url (match share URL for the share intents) }.
   * The app wires [data-report-copy], [data-report-native] and
   * [data-report-print]; the textarea holds the plain text.
   */
  function reportHTML(model, opts) {
    opts = opts || {};
    var L = Object.assign({}, DEFAULT_LABELS, opts.labels || {});
    if (!model || !model.available) {
      var msg = model && model.reason === 'score-loading' ? L.loading : L.afterMatch;
      return '<div class="card match-report" id="match-report"><h3>' + ic('book') + esc(L.title) + '</h3>' +
        '<p class="muted">' + esc(msg) + '</p></div>';
    }
    var html = '<div class="card match-report" id="match-report"><h3>' + ic('book') + esc(L.title) + '</h3>' +
      '<div class="report-hero"><div class="report-headline">' + ic('trophy') + esc(model.headline) + '</div>' +
      (model.subhead ? '<div class="report-sub">' + esc(model.subhead) + '</div>' : '') + '</div>';
    model.innings.forEach(function (inn) {
      html += '<p class="report-para">' + esc(inn.paragraph) + '</p>';
    });
    if (model.innings.length === 0) html += '<p class="report-para">No innings were played.</p>';
    if (model.special.superOver) html += '<p class="report-special">' + ic('bolt') + esc(model.special.superOver.text) + '</p>';
    if (model.special.revised) html += '<p class="report-special">' + ic('rain') + esc(model.special.revised.text) + '</p>';
    model.special.impact.forEach(function (s) {
      html += '<p class="report-special">' + ic('swap') + esc(s.text) + '</p>';
    });
    if (model.turningPoints.length) {
      html += '<h4>' + ic('bolt') + esc(L.turningPoints) + '</h4><ol class="report-turns">' +
        model.turningPoints.map(function (tp) {
          return '<li><span class="report-ball">' + esc(tp.ballLabel) + '</span> ' + esc(tp.sentence) +
            ' <span class="muted">(' + esc(tp.scoreLine) + ')</span></li>';
        }).join('') + '</ol>';
    }
    if (model.performers.mom || model.performers.top.length) {
      html += '<h4>' + ic('star') + esc(L.topPerformers) + '</h4>';
      if (model.performers.mom) {
        var mom = model.performers.mom;
        html += '<p class="report-mom">' + ic('trophy') + '<strong>' + esc(L.mom) + ': ' + esc(mom.name) + '</strong>' +
          (mom.teamName ? ' (' + esc(mom.teamName) + ')' : '') + ' — ' + mom.points + ' ' + esc(L.pts) + '</p>';
      }
      if (model.performers.top.length) {
        html += '<div class="table-wrap"><table><thead><tr><th>#</th><th>' + esc(L.player) + '</th><th>' + esc(L.team) +
          '</th><th class="num">' + esc(L.bat) + '</th><th class="num">' + esc(L.bowl) + '</th><th class="num">' +
          esc(L.field) + '</th><th class="num">' + esc(L.bonus) + '</th><th class="num">' + esc(L.total) +
          '</th></tr></thead><tbody>' + model.performers.top.map(function (p) {
            return '<tr' + (model.performers.mom && p.playerId === model.performers.mom.playerId ? ' class="striker-row"' : '') +
              '><td>' + p.rank + '</td><td><strong>' + esc(p.name) + '</strong></td><td>' + esc(p.teamName || '—') +
              '</td><td class="num">' + p.batting + '</td><td class="num">' + p.bowling + '</td><td class="num">' +
              p.fielding + '</td><td class="num">' + p.bonus + '</td><td class="num"><strong>' + p.total +
              '</strong></td></tr>';
          }).join('') + '</tbody></table></div>';
      }
    }
    if (model.milestones.length) {
      html += '<h4>' + ic('bat') + esc(L.milestones) + '</h4><ul class="report-milestones">' +
        model.milestones.map(function (m) {
          return '<li><strong>' + esc(m.label) + '</strong> <span class="muted">(' + esc(m.ballLabel) +
            ' ov, ' + esc(m.scoreLine) + ')</span></li>';
        }).join('') + '</ul>';
    }
    if (model.records.length) {
      html += '<h4>' + ic('crown') + esc(L.records) + '</h4><ul class="report-milestones">' +
        model.records.map(function (r) { return '<li>' + esc(r.text) + '</li>'; }).join('') + '</ul>';
    }
    var links = (opts.url && Share) ? Share.shareLinks(opts.url, model.text) : null;
    html += '<div class="row no-print report-actions">' +
      '<button class="btn btn-sm btn-primary" type="button" data-report-copy>' + ic('share') + esc(L.copy) + '</button>' +
      '<button class="btn btn-sm" type="button" data-report-native>' + ic('share') + esc(L.share) + '</button>' +
      (links ? '<a class="btn btn-sm" href="' + esc(links.whatsapp) + '" target="_blank" rel="noopener">WhatsApp</a>' +
        '<a class="btn btn-sm" href="' + esc(links.facebook) + '" target="_blank" rel="noopener">Facebook</a>' +
        '<a class="btn btn-sm" href="' + esc(links.x) + '" target="_blank" rel="noopener">X</a>' : '') +
      '<button class="btn btn-sm" type="button" data-report-print>' + ic('print') + esc(L.print) + '</button></div>' +
      '<textarea class="report-text no-print" rows="8" readonly aria-label="' + esc(L.title) + '">' +
      esc(model.text) + '</textarea>' +
      '<p class="small muted">' + esc(L.note) + '</p></div>';
    return html;
  }

  var api = {
    buildMatchReport: buildMatchReport,
    reportText: reportText,
    reportHTML: reportHTML,
    // Exposed for tests: the derivation pieces.
    _walkInnings: walkInnings,
    _inningsCandidates: inningsCandidates,
    _selectTurningPoints: selectTurningPoints,
    _deriveResult: deriveResult
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.MatchReport = api;
})(typeof window !== 'undefined' ? window : globalThis);
