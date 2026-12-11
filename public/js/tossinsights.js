/*
 * tossinsights.js — Toss & chase insights (FR-STA-36…38).
 *
 * Pure module (no DOM): loadable in the browser
 * (window.TossInsights) and in Node (module.exports), following
 * the bowlingspells.js / headtohead.js pattern. Everything derives
 * from stored match records and replayed ball events — no new
 * stored data, no external service — so existing tournaments get
 * toss insights immediately.
 *
 * SCOPE. Completed matches only. A match is DECISIVE when its
 * result is a win (a super-over decider counts as a win for the
 * super-over winner, exactly as headtohead.js reads result.type);
 * ties and no-results are counted separately and never enter a
 * win-percentage denominator. Rain-revised matches count normally,
 * with margins measured from par (the revised target minus one),
 * as scoring.js computes them.
 *
 * BAT FIRST vs CHASE. The team that batted first comes from
 * match.battingFirstTeamId, falling back to the first regulation
 * innings' batting team. A decisive match is a bat-first win when
 * the winner batted first and a chase win otherwise. Matches with
 * no recorded toss (toss.winnerTeamId null) still count here via
 * battingFirstTeamId; they are excluded only from the toss stats,
 * and the coverage counts say so ("based on N of M completed
 * matches with toss recorded").
 *
 * SCORING ENVIRONMENT. Average first-innings total (completed
 * first innings only), average winning margins (runs for defend
 * wins; wickets in hand and balls remaining for chase wins —
 * super-over deciders excluded from margin averages), the highest
 * successful chase (by target chased) and the lowest total
 * defended (by the effective defended score — par when a rain
 * revision set one).
 *
 * SMALL SAMPLES. Percentages always travel with their counts
 * ("64% (7/11)"). When decisive matches number fewer than three,
 * the card leads with counts and a small-sample note instead of a
 * percentage headline.
 */
(function (global) {
  'use strict';

  var Scoring = (typeof module !== 'undefined' && module.exports)
    ? require('./scoring.js') : global.Scoring;
  var Settings = (typeof module !== 'undefined' && module.exports)
    ? require('./settings.js') : global.Settings;

  var SMALL_SAMPLE_DECISIVE = 3;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function pctOf(n, d) { return d > 0 ? n * 100 / d : null; }
  function pctText(n, d) {
    var p = pctOf(n, d);
    return p == null ? '—' : Math.round(p) + '% (' + n + '/' + d + ')';
  }
  function fmt1(n) { return n == null ? '—' : Number(n).toFixed(1); }
  function matchOrder(a, b) {
    return String(a.date || '').localeCompare(String(b.date || '')) ||
      String(a.createdAt || '').localeCompare(String(b.createdAt || '')) ||
      String(a.id).localeCompare(String(b.id));
  }

  function effectiveSettings(match, ctx, tournament) {
    ctx = ctx || {};
    if (ctx.settings) return ctx.settings;
    if (Settings) return Settings.effective(ctx.globalSettings || null, tournament || null, match || null);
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
   * Regulation innings lines for one match: replayed score innings
   * when a score is present, else the stored result.innings
   * summaries (the headtohead.js fallback). Super-over innings
   * never appear. Each line: { teamId, runs, wickets, legalBalls,
   * oversQuota, maxWickets, target, revised, ended, hasBalls }.
   */
  function inningsLines(match, score, settings, playerNames) {
    var lines = [];
    if (score && score.innings && score.innings.length) {
      score.innings.forEach(function (inn) {
        if (Scoring.isSuperOverInnings(inn)) return;
        var st = inningsState(inn, settings, playerNames);
        var sum = Scoring.summary(st);
        lines.push({ teamId: inn.battingTeamId, runs: sum.runs,
          wickets: sum.wickets, legalBalls: sum.legalBalls,
          oversQuota: sum.oversQuota, maxWickets: sum.maxWickets,
          target: inn.target == null ? sum.target : inn.target,
          revised: !!inn.revisedTarget || !!sum.revisedTarget,
          ended: !!st.inningsEnded,
          hasBalls: (inn.balls || []).length > 0 });
      });
    } else if (match.result && match.result.innings) {
      match.result.innings.forEach(function (inn) {
        lines.push({ teamId: inn.teamId, runs: inn.runs || 0,
          wickets: inn.wickets || 0, legalBalls: inn.legalBalls || 0,
          oversQuota: inn.oversQuota == null ? null : inn.oversQuota,
          maxWickets: inn.maxWickets == null ? 10 : inn.maxWickets,
          target: inn.target == null ? null : inn.target,
          revised: !!inn.revisedTarget,
          ended: match.status === 'completed' && match.result.type !== 'nr',
          hasBalls: (inn.legalBalls || 0) > 0 });
      });
    }
    return lines;
  }

  function battingFirstOf(match, lines) {
    var bf = match.battingFirstTeamId;
    if (bf === match.teamAId || bf === match.teamBId) return bf;
    if (lines.length && (lines[0].teamId === match.teamAId || lines[0].teamId === match.teamBId)) {
      return lines[0].teamId;
    }
    return null;
  }

  // Result for one match: the stored result when present (super-
  // over deciders already read as wins there), else derived from
  // the replayed summaries exactly as the app computes it.
  function resultOf(match, lines, teamNames) {
    var r = match.result;
    if (r && r.type) return r;
    if (lines.length >= 2) {
      var s1 = { runs: lines[0].runs, wickets: lines[0].wickets, legalBalls: lines[0].legalBalls, oversQuota: lines[0].oversQuota };
      var s2 = { runs: lines[1].runs, wickets: lines[1].wickets, legalBalls: lines[1].legalBalls, oversQuota: lines[1].oversQuota };
      return Scoring.computeResult(s1, s2, {
        team1Id: lines[0].teamId, team2Id: lines[1].teamId,
        team1Name: teamNames[lines[0].teamId] || lines[0].teamId,
        team2Name: teamNames[lines[1].teamId] || lines[1].teamId,
        maxWickets: lines[1].maxWickets,
        target: lines[1].target, revised: lines[1].revised
      });
    }
    return { type: 'nr', winnerTeamId: null, text: 'No result' };
  }

  /*
   * computeTossInsights(tournament, matches, scoresByMatchId, ctx)
   * ctx: { globalSettings | settings }.
   * Returns {
   *   completed, decisive, ties, nrs, batFirstWins, chaseWins,
   *   batFirstWinPct, chaseWinPct, smallSample,
   *   batFirstKnown, batFirstMissing,
   *   tossRecorded, tossMissing,
   *   toss: { choseBat, choseBowl, winnerWins, winnerDecisive,
   *     winnerWinPct, batWins, batDecisive, batWinPct,
   *     bowlWins, bowlDecisive, bowlWinPct },
   *   environment: { firstInningsCount, avgFirstInnings,
   *     defendCount, avgDefendMarginRuns,
   *     chaseCount, avgChaseMarginWickets, avgChaseBallsRemaining,
   *     superOverWins, highestChase, lowestDefended },
   *   tossLuck: [{ teamId, teamName, played, tossPlayed,
   *     tossesWon, tossWinPct, choseBat, choseBowl,
   *     winsAfterWinningToss, decisiveAfterWinningToss }],
   *   matches: [per-match detail, chronological]
   * }
   * highestChase: { matchId, date, teamId, teamName, target,
   *   runs, wickets, legalBalls, overs, opponentName } | null
   * lowestDefended: { matchId, date, teamId, teamName, runs,
   *   effectiveRuns, revised, opponentName } | null
   */
  function computeTossInsights(tournament, matches, scoresByMatchId, ctx) {
    ctx = ctx || {};
    tournament = tournament || {};
    var playerNames = {}, teamNames = {};
    (tournament.players || []).forEach(function (p) { playerNames[p.id] = p.name; });
    (tournament.teams || []).forEach(function (t) { teamNames[t.id] = t.name; });

    var completedList = (matches || [])
      .filter(function (m) { return m && m.status === 'completed' && m.teamAId && m.teamBId && m.teamAId !== m.teamBId; })
      .slice().sort(matchOrder);

    var out = {
      completed: 0, decisive: 0, ties: 0, nrs: 0,
      batFirstWins: 0, chaseWins: 0,
      batFirstWinPct: null, chaseWinPct: null, smallSample: false,
      batFirstKnown: 0, batFirstMissing: 0,
      tossRecorded: 0, tossMissing: 0,
      toss: { choseBat: 0, choseBowl: 0, winnerWins: 0, winnerDecisive: 0,
        winnerWinPct: null, batWins: 0, batDecisive: 0, batWinPct: null,
        bowlWins: 0, bowlDecisive: 0, bowlWinPct: null },
      environment: { firstInningsCount: 0, avgFirstInnings: null,
        defendCount: 0, avgDefendMarginRuns: null,
        chaseCount: 0, avgChaseMarginWickets: null,
        avgChaseBallsRemaining: null, chaseBallsCount: 0,
        superOverWins: 0, highestChase: null, lowestDefended: null },
      tossLuck: [], matches: []
    };
    var firstRunsTotal = 0, defendMarginTotal = 0,
      chaseWktsTotal = 0, chaseBallsTotal = 0;
    var luck = {};
    (tournament.teams || []).forEach(function (t) {
      luck[t.id] = { teamId: t.id, teamName: t.name, played: 0,
        tossPlayed: 0, tossesWon: 0, tossWinPct: null,
        choseBat: 0, choseBowl: 0,
        winsAfterWinningToss: 0, decisiveAfterWinningToss: 0 };
    });
    function luckOf(teamId) {
      if (!luck[teamId]) {
        luck[teamId] = { teamId: teamId, teamName: teamNames[teamId] || teamId,
          played: 0, tossPlayed: 0, tossesWon: 0, tossWinPct: null,
          choseBat: 0, choseBowl: 0,
          winsAfterWinningToss: 0, decisiveAfterWinningToss: 0 };
      }
      return luck[teamId];
    }

    completedList.forEach(function (m) {
      out.completed++;
      var settings = effectiveSettings(m, ctx, tournament);
      var score = (scoresByMatchId || {})[m.id] || null;
      var lines = inningsLines(m, score, settings, playerNames);
      var batFirst = battingFirstOf(m, lines);
      var result = resultOf(m, lines, teamNames);
      var winner = (result.type === 'win' && (result.winnerTeamId === m.teamAId || result.winnerTeamId === m.teamBId))
        ? result.winnerTeamId : null;
      var isSuperOverWin = !!(winner && result.marginType === 'superOver');
      var first = null, second = null;
      lines.forEach(function (l) {
        if (batFirst && l.teamId === batFirst && !first) first = l;
        else if (!second && l !== first) second = l;
      });
      if (!first && lines.length) first = lines[0];
      if (!second && lines.length > 1) second = lines[1] === first ? lines[0] : lines[1];
      var revised = !!(second && second.revised) || !!result.revisedTarget;
      var target = second && second.target != null ? second.target
        : (first ? first.runs + 1 : null);
      var par = target == null ? null : target - 1;

      var outcome;
      if (winner && batFirst) outcome = winner === batFirst ? 'batFirst' : 'chase';
      else if (winner) outcome = 'winUnknownBatFirst';
      else if (result.type === 'tie') outcome = 'tie';
      else outcome = 'nr';

      var detail = { matchId: m.id, date: m.date || '',
        teamAId: m.teamAId, teamBId: m.teamBId,
        battingFirstTeamId: batFirst, winnerTeamId: winner,
        outcome: outcome, superOver: isSuperOverWin, revised: revised,
        tossWinnerTeamId: null, tossDecision: null,
        firstRuns: first ? first.runs : null,
        secondRuns: second ? second.runs : null,
        marginRuns: null, marginWickets: null, ballsRemaining: null,
        target: target };
      out.matches.push(detail);

      if (batFirst) out.batFirstKnown++; else out.batFirstMissing++;

      // Bat-first vs chase tallies (decisive matches only).
      if (winner && batFirst) {
        out.decisive++;
        if (outcome === 'batFirst') out.batFirstWins++; else out.chaseWins++;
      } else if (winner) {
        out.decisive++;
      } else if (result.type === 'tie') out.ties++;
      else out.nrs++;

      // Scoring environment.
      var firstComplete = first && first.hasBalls &&
        (winner || result.type === 'tie' || first.ended ||
          (first.oversQuota != null && first.legalBalls >= first.oversQuota * 6) ||
          first.wickets >= first.maxWickets);
      if (firstComplete) {
        out.environment.firstInningsCount++;
        firstRunsTotal += first.runs;
      }
      if (isSuperOverWin) out.environment.superOverWins++;
      if (winner && batFirst && !isSuperOverWin && first && second) {
        if (outcome === 'batFirst') {
          var mRuns = (result.marginType === 'runs' && typeof result.margin === 'number')
            ? result.margin : (par != null ? par - second.runs : first.runs - second.runs);
          detail.marginRuns = mRuns;
          out.environment.defendCount++;
          defendMarginTotal += mRuns;
          var eff = revised && par != null ? par : first.runs;
          var cand = { matchId: m.id, date: m.date || '', teamId: batFirst,
            teamName: teamNames[batFirst] || batFirst, runs: first.runs,
            effectiveRuns: eff, revised: revised,
            opponentName: teamNames[second.teamId] || second.teamId };
          var cur = out.environment.lowestDefended;
          if (!cur || cand.effectiveRuns < cur.effectiveRuns ||
              (cand.effectiveRuns === cur.effectiveRuns && cand.runs < cur.runs)) {
            out.environment.lowestDefended = cand;
          }
        } else {
          var wktsHand = (result.marginType === 'wickets' && typeof result.margin === 'number')
            ? result.margin : (second.maxWickets - second.wickets);
          var ballsLeft = (typeof result.ballsRemaining === 'number')
            ? result.ballsRemaining
            : (second.oversQuota != null ? second.oversQuota * 6 - second.legalBalls : null);
          detail.marginWickets = wktsHand;
          detail.ballsRemaining = ballsLeft;
          out.environment.chaseCount++;
          chaseWktsTotal += wktsHand;
          if (ballsLeft != null) {
            out.environment.chaseBallsCount++;
            chaseBallsTotal += ballsLeft;
          }
          var chase = { matchId: m.id, date: m.date || '', teamId: winner,
            teamName: teamNames[winner] || winner, target: target,
            runs: second.runs, wickets: second.wickets,
            legalBalls: second.legalBalls,
            overs: Scoring.oversString(second.legalBalls),
            opponentName: teamNames[batFirst] || batFirst };
          var hc = out.environment.highestChase;
          if (!hc || chase.target > hc.target ||
              (chase.target === hc.target && chase.wickets < hc.wickets)) {
            out.environment.highestChase = chase;
          }
        }
      }

      // Toss stats (recorded tosses only).
      var toss = m.toss || {};
      var tossWinner = (toss.winnerTeamId === m.teamAId || toss.winnerTeamId === m.teamBId)
        ? toss.winnerTeamId : null;
      var decision = (toss.decision === 'bat' || toss.decision === 'bowl') ? toss.decision : null;
      luckOf(m.teamAId).played++;
      luckOf(m.teamBId).played++;
      if (tossWinner && decision) {
        out.tossRecorded++;
        detail.tossWinnerTeamId = tossWinner;
        detail.tossDecision = decision;
        if (decision === 'bat') out.toss.choseBat++; else out.toss.choseBowl++;
        luckOf(m.teamAId).tossPlayed++;
        luckOf(m.teamBId).tossPlayed++;
        var lw = luckOf(tossWinner);
        lw.tossesWon++;
        if (decision === 'bat') lw.choseBat++; else lw.choseBowl++;
        if (winner) {
          out.toss.winnerDecisive++;
          var tossWonMatch = winner === tossWinner;
          if (tossWonMatch) out.toss.winnerWins++;
          if (decision === 'bat') {
            out.toss.batDecisive++;
            if (tossWonMatch) out.toss.batWins++;
          } else {
            out.toss.bowlDecisive++;
            if (tossWonMatch) out.toss.bowlWins++;
          }
          lw.decisiveAfterWinningToss++;
          if (tossWonMatch) lw.winsAfterWinningToss++;
        }
      } else {
        out.tossMissing++;
      }
    });

    out.batFirstWinPct = pctOf(out.batFirstWins, out.decisive);
    out.chaseWinPct = pctOf(out.chaseWins, out.decisive);
    out.smallSample = out.decisive < SMALL_SAMPLE_DECISIVE;
    out.toss.winnerWinPct = pctOf(out.toss.winnerWins, out.toss.winnerDecisive);
    out.toss.batWinPct = pctOf(out.toss.batWins, out.toss.batDecisive);
    out.toss.bowlWinPct = pctOf(out.toss.bowlWins, out.toss.bowlDecisive);
    var env = out.environment;
    env.avgFirstInnings = env.firstInningsCount ? firstRunsTotal / env.firstInningsCount : null;
    env.avgDefendMarginRuns = env.defendCount ? defendMarginTotal / env.defendCount : null;
    env.avgChaseMarginWickets = env.chaseCount ? chaseWktsTotal / env.chaseCount : null;
    env.avgChaseBallsRemaining = env.chaseBallsCount ? chaseBallsTotal / env.chaseBallsCount : null;

    out.tossLuck = Object.keys(luck).map(function (id) {
      var r = luck[id];
      r.tossWinPct = pctOf(r.tossesWon, r.tossPlayed);
      return r;
    }).filter(function (r) { return r.played > 0; })
      .sort(function (a, b) {
        if (b.tossesWon !== a.tossesWon) return b.tossesWon - a.tossesWon;
        var pa = a.tossWinPct == null ? -1 : a.tossWinPct;
        var pb = b.tossWinPct == null ? -1 : b.tossWinPct;
        if (pb !== pa) return pb - pa;
        return String(a.teamName).localeCompare(String(b.teamName));
      });

    return out;
  }

  /* ---------------- HTML ---------------- */

  var FALLBACK = {
    'toss.title': 'Toss & chase insights',
    'toss.batFirst': 'Batting first',
    'toss.chasing': 'Chasing',
    'toss.batFirstWins': 'Won batting first',
    'toss.chaseWins': 'Won chasing',
    'toss.tied': 'Tied',
    'toss.noResult': 'No result',
    'toss.decisive': 'Decisive matches',
    'toss.smallSample': 'Small sample — fewer than 3 decisive matches, so counts lead and percentages follow.',
    'toss.decisions': 'Toss decisions',
    'toss.choseBat': 'Chose to bat',
    'toss.choseBowl': 'Chose to bowl',
    'toss.times': 'Times',
    'toss.tossWinnerWon': 'Toss winner won the match',
    'toss.winRate': 'Win rate',
    'toss.environment': 'Scoring environment',
    'toss.avgFirst': 'Average first-innings total',
    'toss.avgDefend': 'Average defend margin (runs)',
    'toss.avgChase': 'Average chase margin (wickets)',
    'toss.avgBalls': 'Average balls remaining in chases',
    'toss.highestChase': 'Highest successful chase',
    'toss.lowestDefended': 'Lowest total defended',
    'toss.luck': 'Toss luck by team',
    'toss.team': 'Team',
    'toss.won': 'Tosses won',
    'toss.playedRecorded': 'Matches (toss recorded)',
    'toss.coverage': 'Toss figures are based on {n} of {m} completed matches with the toss recorded. Matches without a recorded toss still count toward batting-first and chasing figures.',
    'toss.methodNote': 'Ties and no-results never count in win percentages. A super-over decider counts as a win for its winner but stays out of the margin averages. Rain-revised margins are measured from par.',
    'toss.chased': '{team} chased {target} ({runs}/{wkts} in {overs} ov) vs {opp}',
    'toss.defended': '{team} defended {runs} vs {opp}',
    'toss.defendedRevised': '{team} defended {runs} (par {par} after rain revision) vs {opp}',
    'toss.none': '—'
  };

  function translator(opts) {
    var t = opts && opts.t;
    return function (key, vars) {
      var s;
      if (t) { s = t(key, vars); if (s && s !== key) return s; }
      s = FALLBACK[key] || key;
      if (vars) {
        Object.keys(vars).forEach(function (k) {
          s = s.split('{' + k + '}').join(String(vars[k]));
        });
      }
      return s;
    };
  }

  /*
   * tournamentHTML(result, opts) — Stats-tab card body.
   * opts: { t(key, vars), num(value), titleFor(matchId) }.
   * '' when no completed matches.
   */
  function tournamentHTML(result, opts) {
    opts = opts || {};
    if (!result || !result.completed) return '';
    var T = translator(opts);
    var num = opts.num || function (v) { return String(v == null ? '' : v); };
    var titleFor = opts.titleFor || function () { return 'Match'; };
    function pct(n, d) {
      var p = pctOf(n, d);
      return p == null ? '—' : num(Math.round(p)) + '% (' + num(n) + '/' + num(d) + ')';
    }
    function matchLink(id) {
      return '<a href="#/match/' + esc(id) + '">' + esc(titleFor(id)) + '</a>';
    }

    var html = '';

    // Bat-first vs chase split bar.
    var bfPct = result.batFirstWinPct == null ? 0 : result.batFirstWinPct;
    var chPct = result.chaseWinPct == null ? 0 : result.chaseWinPct;
    html += '<div class="toss-split" role="img" aria-label="' +
      esc(T('toss.batFirstWins')) + ' ' + esc(pct(result.batFirstWins, result.decisive)) + ', ' +
      esc(T('toss.chaseWins')) + ' ' + esc(pct(result.chaseWins, result.decisive)) + '">' +
      '<div class="toss-split-bat" style="width:' + bfPct.toFixed(1) + '%"></div>' +
      '<div class="toss-split-chase" style="width:' + chPct.toFixed(1) + '%"></div></div>';
    html += '<div class="toss-split-labels">' +
      '<span><span class="toss-swatch toss-swatch-bat"></span>' + esc(T('toss.batFirst')) +
      ' <strong>' + (result.smallSample
        ? num(result.batFirstWins) + '/' + num(result.decisive) + ' (' + pct(result.batFirstWins, result.decisive) + ')'
        : pct(result.batFirstWins, result.decisive)) + '</strong></span>' +
      '<span><span class="toss-swatch toss-swatch-chase"></span>' + esc(T('toss.chasing')) +
      ' <strong>' + (result.smallSample
        ? num(result.chaseWins) + '/' + num(result.decisive) + ' (' + pct(result.chaseWins, result.decisive) + ')'
        : pct(result.chaseWins, result.decisive)) + '</strong></span></div>';
    html += '<p class="small muted">' + esc(T('toss.decisive')) + ': ' + num(result.decisive) +
      ' · ' + esc(T('toss.tied')) + ': ' + num(result.ties) +
      ' · ' + esc(T('toss.noResult')) + ': ' + num(result.nrs) + '</p>';
    if (result.smallSample) {
      html += '<p class="small toss-small-note">' + esc(T('toss.smallSample')) + '</p>';
    }

    // Toss decisions.
    html += '<h4>' + esc(T('toss.decisions')) + '</h4>' +
      '<div class="table-wrap"><table><thead><tr><th></th><th class="num">' + esc(T('toss.times')) +
      '</th><th class="num">' + esc(T('toss.tossWinnerWon')) + '</th><th class="num">' + esc(T('toss.winRate')) +
      '</th></tr></thead><tbody>' +
      '<tr><td>' + esc(T('toss.choseBat')) + '</td><td class="num">' + num(result.toss.choseBat) +
      '</td><td class="num">' + num(result.toss.batWins) + '/' + num(result.toss.batDecisive) +
      '</td><td class="num"><strong>' + pct(result.toss.batWins, result.toss.batDecisive) + '</strong></td></tr>' +
      '<tr><td>' + esc(T('toss.choseBowl')) + '</td><td class="num">' + num(result.toss.choseBowl) +
      '</td><td class="num">' + num(result.toss.bowlWins) + '/' + num(result.toss.bowlDecisive) +
      '</td><td class="num"><strong>' + pct(result.toss.bowlWins, result.toss.bowlDecisive) + '</strong></td></tr>' +
      '<tr><td><strong>' + esc(T('toss.tossWinnerWon')) + '</strong></td><td class="num">' + num(result.tossRecorded) +
      '</td><td class="num">' + num(result.toss.winnerWins) + '/' + num(result.toss.winnerDecisive) +
      '</td><td class="num"><strong>' + pct(result.toss.winnerWins, result.toss.winnerDecisive) + '</strong></td></tr>' +
      '</tbody></table></div>';

    // Scoring environment.
    var env = result.environment;
    html += '<h4>' + esc(T('toss.environment')) + '</h4><div class="toss-env-grid">' +
      '<div class="toss-env"><span class="toss-env-label">' + esc(T('toss.avgFirst')) + '</span>' +
      '<span class="toss-env-value">' + num(fmt1(env.avgFirstInnings)) + '</span></div>' +
      '<div class="toss-env"><span class="toss-env-label">' + esc(T('toss.avgDefend')) + '</span>' +
      '<span class="toss-env-value">' + num(fmt1(env.avgDefendMarginRuns)) + '</span></div>' +
      '<div class="toss-env"><span class="toss-env-label">' + esc(T('toss.avgChase')) + '</span>' +
      '<span class="toss-env-value">' + num(fmt1(env.avgChaseMarginWickets)) + '</span></div>' +
      '<div class="toss-env"><span class="toss-env-label">' + esc(T('toss.avgBalls')) + '</span>' +
      '<span class="toss-env-value">' + num(fmt1(env.avgChaseBallsRemaining)) + '</span></div></div>';
    if (env.highestChase) {
      var hc = env.highestChase;
      html += '<p><strong>' + esc(T('toss.highestChase')) + ':</strong> ' +
        esc(T('toss.chased', { team: hc.teamName, target: num(hc.target),
          runs: num(hc.runs), wkts: num(hc.wickets), overs: num(hc.overs), opp: hc.opponentName })) +
        ' — ' + matchLink(hc.matchId) + '</p>';
    }
    if (env.lowestDefended) {
      var ld = env.lowestDefended;
      html += '<p><strong>' + esc(T('toss.lowestDefended')) + ':</strong> ' +
        esc(ld.revised
          ? T('toss.defendedRevised', { team: ld.teamName, runs: num(ld.runs), par: num(ld.effectiveRuns), opp: ld.opponentName })
          : T('toss.defended', { team: ld.teamName, runs: num(ld.runs), opp: ld.opponentName })) +
        ' — ' + matchLink(ld.matchId) + '</p>';
    }

    // Toss luck.
    if (result.tossLuck.length) {
      html += '<h4>' + esc(T('toss.luck')) + '</h4>' +
        '<div class="table-wrap"><table><thead><tr><th>' + esc(T('toss.team')) +
        '</th><th class="num">' + esc(T('toss.won')) + '</th><th class="num">' + esc(T('toss.playedRecorded')) +
        '</th><th class="num">' + esc(T('toss.winRate')) + '</th><th class="num">' + esc(T('toss.choseBat')) +
        '</th><th class="num">' + esc(T('toss.choseBowl')) + '</th></tr></thead><tbody>' +
        result.tossLuck.map(function (r) {
          return '<tr><td>' + esc(r.teamName) + '</td>' +
            '<td class="num"><strong>' + num(r.tossesWon) + '</strong></td>' +
            '<td class="num">' + num(r.tossPlayed) + '</td>' +
            '<td class="num">' + pct(r.tossesWon, r.tossPlayed) + '</td>' +
            '<td class="num">' + num(r.choseBat) + '</td>' +
            '<td class="num">' + num(r.choseBowl) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }

    html += '<p class="small muted">' +
      esc(T('toss.coverage', { n: num(result.tossRecorded), m: num(result.completed) })) + ' ' +
      esc(T('toss.methodNote')) + '</p>';
    return html;
  }

  var api = {
    SMALL_SAMPLE_DECISIVE: SMALL_SAMPLE_DECISIVE,
    computeTossInsights: computeTossInsights,
    tournamentHTML: tournamentHTML,
    pctOf: pctOf, pctText: pctText,
    inningsLines: inningsLines, battingFirstOf: battingFirstOf
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.TossInsights = api;
})(typeof window !== 'undefined' ? window : globalThis);
