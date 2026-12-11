/*
 * awards.js — Tournament awards ceremony: the auto-filled winners
 * list for prize-giving (Champion, Runner-up, Player of the
 * Tournament, Best Batter, Best Bowler, Best Fielder, Most Man of
 * the Match awards, Highest score, Best bowling figures), plus a
 * plain-text ceremony script the organizer can read out or paste
 * into a group chat.
 *
 * Pure module (no DOM): loadable in the browser (window.Awards) and
 * in Node (module.exports). No new stored data — everything derives
 * from the stored results and ball events through the existing
 * aggregates (js/points.js, js/stats.js, js/mvp.js, js/hub.js), so
 * existing tournaments get their awards page immediately.
 *
 * HOW EACH AWARD IS DECIDED
 *   Champion / Runner-up — the winner and loser of the last played
 *     Final (Hub.isFinal). A pure league (no knockout-labelled
 *     match) crowns the points-table top two once every match is
 *     completed. While the tournament runs, the champion slot stays
 *     pending and the points leader is named separately.
 *   Player of the Tournament — the MVP leaderboard leader
 *     (js/mvp.js); null while nobody has points.
 *   Best Batter / Best Bowler — the Stats leaders (most runs /
 *     most wickets, with their documented tie-breaks).
 *   Best Fielder — most dismissals as fielder (catches + stumpings
 *     + run-outs); ties break by catches, then name.
 *   Most Man of the Match awards — highest MoM count; ties break
 *     by MVP points, then name.
 *   Highest score — best single-innings score (a not-out score
 *     beats an equal dismissed one; then more total runs, name).
 *   Best bowling figures — most wickets in an innings, then fewest
 *     runs conceded (the BBI already tracked by Stats).
 * Player awards are "decided" only when every match is completed;
 * before that they are provisional leaders and the page says so.
 * Super-over balls never count (the aggregates exclude them).
 */
(function (global) {
  'use strict';

  var inNode = (typeof module !== 'undefined' && module.exports);
  var Hub = inNode ? require('./hub.js') : global.Hub;
  var Points = inNode ? require('./points.js') : global.Points;
  var Stats = inNode ? require('./stats.js') : global.Stats;
  var Mvp = inNode ? require('./mvp.js') : global.Mvp;

  function fmt(v, digits) {
    return v == null ? '—' : Number(v).toFixed(digits == null ? 2 : digits);
  }

  function playerAward(key, title, row, detail, decided) {
    if (!row) return { key: key, title: title, kind: 'player', playerId: null,
      name: null, teamId: null, teamName: null, detail: null, decided: false };
    return { key: key, title: title, kind: 'player', playerId: row.playerId,
      name: row.name, teamId: row.teamId || null, teamName: row.teamName || null,
      detail: detail, decided: !!decided };
  }

  function teamAward(key, title, team, detail, decided) {
    if (!team) return { key: key, title: title, kind: 'team', teamId: null,
      name: null, detail: null, decided: false };
    return { key: key, title: title, kind: 'team', teamId: team.id,
      name: team.name, detail: detail, decided: !!decided };
  }

  /*
   * computeAwards(tournament, matches, scoresByMatchId, ctx)
   * ctx: { globalSettings, settings } — settings is the tournament's
   * effective settings (points values for the league fallback);
   * aggregates resolve settings per match like Stats does.
   * Returns {
   *   totalMatches, completedMatches, allCompleted, ready,
   *   championBasis: 'final' | 'league' | null,
   *   finalMatch: {id,label,date,venue,text} | null,
   *   leagueLeader: {teamId,name,detail} | null,
   *   awards: [award...] in ceremony order,
   *   shortlists: { batting:[{name,teamName,value}], bowling:[...], mvp:[...] }
   * }
   * ready = every match completed (the ceremony can be final).
   */
  function computeAwards(tournament, matches, scoresByMatchId, ctx) {
    ctx = ctx || {};
    tournament = tournament || {};
    var ms = matches || [];
    var teamsById = {};
    (tournament.teams || []).forEach(function (t) { teamsById[t.id] = t; });

    var completed = ms.filter(function (m) { return m.status === 'completed'; });
    var allCompleted = ms.length > 0 && completed.length === ms.length;

    /* ---- champion / runner-up ---- */
    var finals = ms.filter(function (m) {
      return Hub.isFinal(m) && m.status === 'completed' && m.result && m.result.type === 'win';
    });
    var finalMatch = finals.length ? finals[finals.length - 1] : null;
    var hasKnockouts = ms.some(function (m) { return Hub.isKnockout(m); });

    var pointsRows = Points.computePointsTable(tournament.teams || [], ms, ctx.settings || {});
    function pointsDetail(row) {
      if (!row) return null;
      return row.Pts + ' pts · ' + row.W + 'W ' + row.L + 'L' +
        (row.T ? ' ' + row.T + 'T' : '') + (row.NR ? ' ' + row.NR + 'NR' : '') +
        ' · NRR ' + (row.NRR >= 0 ? '+' : '') + fmt(row.NRR, 3);
    }
    var leagueLeader = null;
    if (pointsRows.length && pointsRows[0].P > 0) {
      leagueLeader = { teamId: pointsRows[0].teamId, name: pointsRows[0].name,
        detail: pointsDetail(pointsRows[0]) };
    }

    var champion = null, runnerUp = null, championBasis = null;
    var championDetail = null, runnerUpDetail = null;
    if (finalMatch) {
      championBasis = 'final';
      champion = teamsById[finalMatch.result.winnerTeamId] || null;
      var loserId = finalMatch.result.loserTeamId ||
        (finalMatch.result.winnerTeamId === finalMatch.teamAId ? finalMatch.teamBId : finalMatch.teamAId);
      runnerUp = teamsById[loserId] || null;
      championDetail = finalMatch.result.text || 'Won the final';
      runnerUpDetail = 'Lost the final' + (finalMatch.result.text ? ' — ' + finalMatch.result.text : '');
    } else if (!hasKnockouts && allCompleted && pointsRows.length) {
      championBasis = 'league';
      champion = teamsById[pointsRows[0].teamId] || null;
      championDetail = 'League champions — ' + pointsDetail(pointsRows[0]);
      if (pointsRows.length > 1) {
        runnerUp = teamsById[pointsRows[1].teamId] || null;
        runnerUpDetail = 'Second in the league — ' + pointsDetail(pointsRows[1]);
      }
    }

    /* ---- player awards ---- */
    var stats = Stats.computeTournamentStats(tournament, ms, scoresByMatchId || {},
      { globalSettings: ctx.globalSettings, settings: ctx.settings });
    var mvp = Mvp.computeTournamentMvp(tournament, ms, scoresByMatchId || {},
      { globalSettings: ctx.globalSettings, settings: ctx.settings });

    var bestBatter = stats.leaders.mostRuns;
    var bestBowler = stats.leaders.mostWickets;
    var pott = mvp.leader;

    var bestFielder = null;
    stats.fielding.forEach(function (r) {
      if (!bestFielder || r.total > bestFielder.total ||
          (r.total === bestFielder.total && r.catches > bestFielder.catches)) bestFielder = r;
    });

    var mostMom = null;
    mvp.rows.forEach(function (r) {
      if (r.momCount <= 0) return;
      if (!mostMom || r.momCount > mostMom.momCount ||
          (r.momCount === mostMom.momCount && r.total > mostMom.total)) mostMom = r;
    });

    var highestScore = null;
    stats.batting.forEach(function (r) {
      if (r.hs <= 0) return;
      if (!highestScore || r.hs > highestScore.hs ||
          (r.hs === highestScore.hs && r.hsNotOut && !highestScore.hsNotOut) ||
          (r.hs === highestScore.hs && r.hsNotOut === highestScore.hsNotOut && r.runs > highestScore.runs)) {
        highestScore = r;
      }
    });

    var bestFigures = null;
    stats.bowling.forEach(function (r) {
      if (r.bbiWkts == null || r.bbiWkts <= 0) return;
      if (!bestFigures || r.bbiWkts > bestFigures.bbiWkts ||
          (r.bbiWkts === bestFigures.bbiWkts && r.bbiRuns < bestFigures.bbiRuns)) bestFigures = r;
    });

    function fielderDetail(r) {
      var parts = [];
      if (r.catches) parts.push(r.catches + (r.catches === 1 ? ' catch' : ' catches'));
      if (r.stumpings) parts.push(r.stumpings + (r.stumpings === 1 ? ' stumping' : ' stumpings'));
      if (r.runouts) parts.push(r.runouts + (r.runouts === 1 ? ' run-out' : ' run-outs'));
      return r.total + (r.total === 1 ? ' dismissal' : ' dismissals') +
        (parts.length ? ' (' + parts.join(', ') + ')' : '');
    }

    // Ceremony order: individual honours first, team prizes last so
    // the champion announcement closes the ceremony.
    var awards = [
      playerAward('bestFielder', 'Best Fielder', bestFielder,
        bestFielder ? fielderDetail(bestFielder) : null, allCompleted),
      playerAward('bestBowler', 'Best Bowler (Purple Cap)', bestBowler,
        bestBowler ? bestBowler.wkts + ' wickets in ' + bestBowler.inns + ' innings · BBI ' +
          (bestBowler.bbi || '—') + ' · Econ ' + fmt(bestBowler.econ) : null, allCompleted),
      playerAward('bestBatter', 'Best Batter (Orange Cap)', bestBatter,
        bestBatter ? bestBatter.runs + ' runs in ' + bestBatter.inns + ' innings · HS ' +
          bestBatter.hs + (bestBatter.hsNotOut ? '*' : '') + ' · SR ' + fmt(bestBatter.sr, 1) : null, allCompleted),
      playerAward('mostMom', 'Most Man of the Match Awards', mostMom,
        mostMom ? mostMom.momCount + (mostMom.momCount === 1 ? ' Man of the Match award' : ' Man of the Match awards') : null, allCompleted),
      playerAward('highestScore', 'Highest Individual Score', highestScore,
        highestScore ? highestScore.hs + (highestScore.hsNotOut ? '*' : '') + ' — highest score of the tournament' : null, allCompleted),
      playerAward('bestFigures', 'Best Bowling Figures', bestFigures,
        bestFigures ? bestFigures.bbiWkts + '/' + bestFigures.bbiRuns + ' — best figures of the tournament' : null, allCompleted),
      playerAward('playerOfTournament', 'Player of the Tournament', pott,
        pott ? pott.total + ' MVP points · ' + pott.runs + ' runs · ' + pott.wickets + ' wickets · ' +
          pott.momCount + '× Man of the Match' : null, allCompleted),
      teamAward('runnerUp', 'Runner-up', runnerUp, runnerUpDetail, !!runnerUp),
      teamAward('champion', 'Champion', champion, championDetail, !!champion)
    ];

    function shortlist(rows, valueOf) {
      return rows.slice(0, 3).map(function (r) {
        return { playerId: r.playerId, name: r.name, teamName: r.teamName || null, value: valueOf(r) };
      });
    }

    return {
      totalMatches: ms.length,
      completedMatches: completed.length,
      allCompleted: allCompleted,
      ready: allCompleted,
      championBasis: championBasis,
      finalMatch: finalMatch ? { id: finalMatch.id, label: finalMatch.label || 'Final',
        date: finalMatch.date || null, venue: finalMatch.venue || null,
        text: finalMatch.result.text || null } : null,
      leagueLeader: leagueLeader,
      awards: awards,
      shortlists: {
        batting: shortlist(stats.batting.filter(function (r) { return r.runs > 0; }),
          function (r) { return r.runs + ' runs'; }),
        bowling: shortlist(stats.bowling.filter(function (r) { return r.wkts > 0; }),
          function (r) { return r.wkts + ' wickets'; }),
        mvp: shortlist(mvp.rows.filter(function (r) { return r.total > 0; }),
          function (r) { return r.total + ' MVP points'; })
      }
    };
  }

  /*
   * ceremonyText(tournament, model) — the plain-text winners list
   * for reading out at prize-giving or pasting into a group chat.
   * Provisional tournaments are labelled "so far".
   */
  function ceremonyText(tournament, model) {
    var lines = [];
    lines.push((tournament && tournament.name ? tournament.name : 'Tournament') + ' — Awards');
    if (!model.allCompleted) {
      lines.push('(Provisional — ' + model.completedMatches + ' of ' + model.totalMatches + ' matches played)');
    }
    lines.push('');
    model.awards.forEach(function (a, i) {
      var who = a.name ? a.name + (a.kind === 'player' && a.teamName ? ' (' + a.teamName + ')' : '') : 'To be decided';
      lines.push((i + 1) + '. ' + a.title + ': ' + who + (a.detail ? ' — ' + a.detail : ''));
    });
    if (model.finalMatch && model.finalMatch.text) {
      lines.push('');
      lines.push('Final: ' + model.finalMatch.text);
    }
    return lines.join('\n');
  }

  var api = { computeAwards: computeAwards, ceremonyText: ceremonyText };
  if (inNode) module.exports = api;
  global.Awards = api;
})(typeof window !== 'undefined' ? window : globalThis);
