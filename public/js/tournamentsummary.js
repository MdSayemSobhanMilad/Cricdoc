/*
 * tournamentsummary.js — Tournament summary PDF model (v9.42.0,
 * FR-PDF-11…13): the printable end-of-tournament pack — cover
 * facts and champion, points table(s), knockout results, the
 * awards list, top batting / bowling / MVP stats, the tournament
 * record book and the Team of the Tournament — assembled as one
 * plain model that js/pdf.js renders into a PDF.
 *
 * Pure module (no DOM): loadable in the browser
 * (window.TournamentSummary) and in Node (module.exports). No new
 * stored data — every figure derives from the stored results and
 * ball events through the existing aggregates (js/points.js,
 * js/awards.js, js/stats.js, js/mvp.js, js/records.js,
 * js/teamoftournament.js), so the PDF can never disagree with the
 * tabs and existing tournaments get their summary immediately.
 * Super-over balls never count (the aggregates exclude them).
 *
 * STATES
 *   Completed tournament — final summary: champion and runner-up
 *     named, awards decided.
 *   In-progress tournament — provisional summary: leaders so far,
 *     labelled with the played/total match count, exactly like
 *     the Awards tab.
 *   No completed matches — the cover and the (all-zero) points
 *     table still print, and every other section explains that
 *     it fills in after the first completed match.
 *   Grouped formats — one points table per group (the Points
 *     tab's grouping: groupNamesOf > 1, matches inside the group).
 *   Pure league — no knockout section entries; the champion is
 *     the league winner once every match is completed.
 */
(function (global) {
  'use strict';

  var inNode = (typeof module !== 'undefined' && module.exports);
  var Points = inNode ? require('./points.js') : global.Points;
  var Groups = inNode ? require('./groups.js') : global.Groups;
  var Hub = inNode ? require('./hub.js') : global.Hub;
  var Awards = inNode ? require('./awards.js') : global.Awards;
  var Stats = inNode ? require('./stats.js') : global.Stats;
  var Mvp = inNode ? require('./mvp.js') : global.Mvp;
  var Records = inNode ? require('./records.js') : global.Records;
  var TeamOfTournament = inNode ? require('./teamoftournament.js') : global.TeamOfTournament;
  var TeamColors = inNode ? require('./teamcolors.js') : global.TeamColors;

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function formatDate(d) {
    if (!d) return '';
    var m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return String(d);
    return Number(m[3]) + ' ' + MONTHS[Number(m[2]) - 1] + ' ' + m[1];
  }
  function fmt(v, digits) {
    return v == null || isNaN(v) ? '—' : Number(v).toFixed(digits == null ? 2 : digits);
  }
  function fmtNrr(n) {
    if (n == null || isNaN(n)) return '—';
    return (n >= 0 ? '+' : '') + Number(n).toFixed(3);
  }
  function matchSortKey(m) {
    return String(m.date || '') + '|' + String(m.createdAt || '') + '|' + String(m.id || '');
  }

  /*
   * buildSummaryModel(tournament, matches, scoresByMatchId, ctx)
   * ctx: { globalSettings, settings, generatedAt } — settings is
   * the tournament's effective settings (points values, team
   * size), resolved by the caller like the Awards tab does.
   * Returns the plain model js/pdf.js renders (see the header of
   * Pdf.buildTournamentSummaryPdf for the shape).
   */
  function buildSummaryModel(tournament, matches, scoresByMatchId, ctx) {
    ctx = ctx || {};
    tournament = tournament || {};
    var ms = (matches || []).slice();
    var teams = tournament.teams || [];
    var settings = ctx.settings || {};
    var aggCtx = { globalSettings: ctx.globalSettings, settings: ctx.settings };

    var teamsById = {};
    teams.forEach(function (t) { teamsById[t.id] = t; });
    function teamNameOf(id) {
      var t = teamsById[id];
      return t ? t.name : (id ? String(id) : 'TBD');
    }
    function colorOf(teamId) {
      if (!TeamColors || !teamId) return null;
      try { return TeamColors.colorForTeamId(teams, teamId); } catch (e) { return null; }
    }
    function playerColorOf(teamId) { return colorOf(teamId); }

    var completed = ms.filter(function (m) { return m.status === 'completed'; });
    var totalMatches = ms.length;
    var completedMatches = completed.length;
    var allCompleted = totalMatches > 0 && completedMatches === totalMatches;
    var hasPlayed = completedMatches > 0;

    /* ---- cover facts ---- */
    var datesLine = '';
    if (tournament.startDate || tournament.endDate) {
      datesLine = [formatDate(tournament.startDate), formatDate(tournament.endDate)]
        .filter(Boolean).join(' – ');
    } else {
      var dated = ms.map(function (m) { return m.date; }).filter(Boolean).sort();
      if (dated.length) {
        datesLine = formatDate(dated[0]) +
          (dated[dated.length - 1] !== dated[0] ? ' – ' + formatDate(dated[dated.length - 1]) : '');
      }
    }

    /* ---- awards (champion, runner-up, honours) ---- */
    var awardsModel = Awards.computeAwards(tournament, ms, scoresByMatchId || {}, aggCtx);
    var byKey = {};
    awardsModel.awards.forEach(function (a) { byKey[a.key] = a; });
    var champ = byKey.champion || {};
    var runner = byKey.runnerUp || {};

    var statusLine;
    if (!hasPlayed) {
      statusLine = 'No matches played yet — this summary fills in automatically after the first completed match.';
    } else if (allCompleted) {
      statusLine = 'Final summary — all ' + totalMatches + (totalMatches === 1 ? ' match' : ' matches') + ' played.';
    } else {
      statusLine = 'Provisional summary — ' + completedMatches + ' of ' + totalMatches +
        ' matches played. Leaders and tables update after every match.';
    }

    /* ---- points table(s) ---- */
    function pointsRowsFor(tableTeams, tableMatches) {
      return Points.computePointsTable(tableTeams, tableMatches, settings).map(function (r) {
        return { position: r.position, teamId: r.teamId, name: r.name,
          color: colorOf(r.teamId), P: r.P, W: r.W, L: r.L, T: r.T, NR: r.NR,
          Pts: r.Pts, nrr: fmtNrr(r.NRR),
          form: Hub ? Hub.formForTeam(r.teamId, tableMatches, 5)
            .map(function (f) { return f.code; }).join(' ') : '' };
      });
    }
    var groupNames = Groups ? Groups.groupNamesOf(teams) : [];
    var grouped = groupNames.length > 1;
    var pointsTables = [];
    if (grouped) {
      groupNames.forEach(function (gname) {
        var gTeams = Groups.teamsInGroup(teams, gname);
        var gIds = {};
        gTeams.forEach(function (x) { gIds[x.id] = true; });
        var gMatches = ms.filter(function (m) { return gIds[m.teamAId] && gIds[m.teamBId]; });
        pointsTables.push({ title: gname, rows: pointsRowsFor(gTeams, gMatches) });
      });
    } else {
      pointsTables.push({ title: groupNames.length === 1 ? groupNames[0] : 'Points table',
        rows: pointsRowsFor(teams, ms) });
    }
    var pointsNote = 'Win ' + (settings.pointsWin == null ? 2 : settings.pointsWin) +
      ' pts · Tie ' + (settings.pointsTie == null ? 1 : settings.pointsTie) +
      ' pts · No result ' + (settings.pointsNoResult == null ? 1 : settings.pointsNoResult) + ' pts' +
      (settings.bonusPointEnabled ? ' · Bonus point for a win at 1.25× the loser’s run rate' : '') +
      '. NRR charges a side bowled out with its full overs quota; no-result matches are excluded from NRR.';

    /* ---- results summary (knockouts + final) ---- */
    var knockouts = ms.filter(function (m) { return Hub && Hub.isKnockout(m); })
      .slice().sort(function (a, b) { return matchSortKey(a) < matchSortKey(b) ? -1 : 1; });
    var knockoutLines = knockouts.map(function (m) {
      var title = teamNameOf(m.teamAId) + ' vs ' + teamNameOf(m.teamBId);
      var bits = [];
      if (m.date) bits.push(formatDate(m.date));
      if (m.venue) bits.push(m.venue);
      var outcome = m.status === 'completed' && m.result && m.result.text
        ? m.result.text
        : (m.status === 'completed' ? 'Completed'
          : m.status === 'live' ? 'Live now' : 'To be played');
      return { round: Hub.bracketRound(m) || m.label || 'Knockout',
        label: m.label || '', title: title, outcome: outcome,
        meta: bits.join(' · '), isFinal: Hub.isFinal(m) };
    });
    var resultsNote = null;
    if (!knockouts.length) {
      resultsNote = allCompleted && awardsModel.championBasis === 'league'
        ? 'Pure league format — no knockout matches. The champion and runner-up are the top two of the points table.'
        : 'No knockout matches in this tournament — a pure league, decided by the points table.';
    }

    /* ---- awards rows (ceremony order) ---- */
    var awardRows = awardsModel.awards.map(function (a) {
      var winner = a.name
        ? a.name + (a.kind === 'player' && a.teamName ? ' (' + a.teamName + ')' : '')
        : 'To be decided';
      return { key: a.key, title: a.title, winner: winner, detail: a.detail || '',
        decided: !!a.decided, kind: a.kind,
        color: a.kind === 'team' ? colorOf(a.teamId) : playerColorOf(a.teamId) };
    });

    /* ---- top stats ---- */
    var stats = Stats.computeTournamentStats(tournament, ms, scoresByMatchId || {}, aggCtx);
    var mvp = Mvp.computeTournamentMvp(tournament, ms, scoresByMatchId || {}, aggCtx);
    var topBatting = stats.batting.filter(function (r) { return r.runs > 0; }).slice(0, 5)
      .map(function (r, i) {
        return { rank: i + 1, name: r.name, teamName: r.teamName || '—',
          color: playerColorOf(r.teamId), runs: r.runs, inns: r.inns,
          hs: r.hs + (r.hsNotOut ? '*' : ''), ave: fmt(r.ave), sr: fmt(r.sr, 1) };
      });
    var topBowling = stats.bowling.filter(function (r) { return r.wkts > 0; }).slice(0, 5)
      .map(function (r, i) {
        return { rank: i + 1, name: r.name, teamName: r.teamName || '—',
          color: playerColorOf(r.teamId), wkts: r.wkts, overs: r.overs,
          bbi: r.bbi || '—', econ: fmt(r.econ), ave: fmt(r.ave) };
      });
    var topMvp = mvp.rows.filter(function (r) { return r.total > 0; }).slice(0, 5)
      .map(function (r) {
        return { rank: r.rank, name: r.name, teamName: r.teamName || '—',
          color: playerColorOf(r.teamId), total: r.total, momCount: r.momCount,
          runs: r.runs, wickets: r.wickets };
      });

    /* ---- tournament records ---- */
    var rec = Records.tournamentRecords(tournament, ms, scoresByMatchId || {}, aggCtx);
    var recordRows = Records.CATEGORIES.map(function (cat) {
      var h = rec.holders[cat.id];
      if (!h) return { title: cat.title, holder: '—', figure: '—', detail: '' };
      var detailBits = [];
      if (h.opponentName) detailBits.push('vs ' + h.opponentName);
      if (cat.kind !== 'team' && h.teamName) detailBits.unshift(h.teamName);
      if (h.label) detailBits.push(h.label);
      if (h.date) detailBits.push(formatDate(h.date));
      return { title: cat.title, holder: Records.holderNameOf(cat.id, h),
        figure: Records.figureOf(cat.id, h), detail: detailBits.join(' · ') };
    });
    var recordCounts = { fifties: rec.counts.fifties, hundreds: rec.counts.hundreds,
      fiveFors: rec.counts.fiveFors, inningsCounted: rec.counts.inningsCounted };

    /* ---- Team of the Tournament ---- */
    var tot = TeamOfTournament.computeTeamOfTournament(tournament, ms, scoresByMatchId || {}, aggCtx);
    var teamOfTournament = {
      decided: tot.decided, teamSize: tot.teamSize,
      xi: tot.xi.map(function (r) {
        return { battingOrder: r.battingOrder, name: r.name,
          teamName: r.teamName || '—', color: playerColorOf(r.teamId),
          roleLabel: r.roleLabel, detail: r.detail, mvpTotal: r.mvpTotal,
          isCaptain: r.isCaptain, isKeeper: r.isKeeper };
      }),
      reserves: tot.reserves.map(function (r) {
        return r.name + (r.teamName ? ' (' + r.teamName + ')' : '');
      }),
      selectionNote: tot.selectionNote
    };

    return {
      tournamentName: tournament.name || 'Tournament',
      format: tournament.format || '',
      datesLine: datesLine,
      statusLine: statusLine,
      provisional: !allCompleted,
      allCompleted: allCompleted,
      hasPlayed: hasPlayed,
      teamsCount: teams.length,
      totalMatches: totalMatches,
      completedMatches: completedMatches,
      champion: champ.name ? { name: champ.name, detail: champ.detail || '',
        color: colorOf(champ.teamId), basis: awardsModel.championBasis } : null,
      runnerUp: runner.name ? { name: runner.name, detail: runner.detail || '',
        color: colorOf(runner.teamId) } : null,
      leagueLeader: awardsModel.leagueLeader
        ? { name: awardsModel.leagueLeader.name, detail: awardsModel.leagueLeader.detail || '' } : null,
      finalLine: awardsModel.finalMatch && awardsModel.finalMatch.text
        ? awardsModel.finalMatch.text : null,
      grouped: grouped,
      pointsTables: pointsTables,
      pointsNote: pointsNote,
      knockoutLines: knockoutLines,
      resultsNote: resultsNote,
      awards: awardRows,
      topBatting: topBatting,
      topBowling: topBowling,
      topMvp: topMvp,
      records: recordRows,
      recordCounts: recordCounts,
      teamOfTournament: teamOfTournament,
      generatedAt: ctx.generatedAt == null ? new Date() : ctx.generatedAt
    };
  }

  var api = { buildSummaryModel: buildSummaryModel };
  if (inNode) module.exports = api;
  global.TournamentSummary = api;
})(typeof window !== 'undefined' ? window : globalThis);
