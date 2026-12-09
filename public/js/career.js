/*
 * career.js — Player career statistics across every tournament (and
 * standalone matches): career batting / bowling / fielding aggregates,
 * per-tournament breakdowns and match-by-match performances, plus the
 * search / sort helpers behind the Players page.
 *
 * Pure module (no DOM): loadable in the browser (window.Career) and in
 * Node (module.exports). Derived innings state comes from replaying
 * ball events through Scoring.replay(), exactly like js/stats.js, and
 * the aggregate rules mirror Stats.computeTournamentStats (completed
 * matches only; super-over innings excluded), so a single-tournament
 * career agrees with that tournament's Stats tab.
 *
 * PLAYER IDENTITY
 * Players are per-tournament records (each tournament has its own
 * player ids), so a career is keyed by the player's NAME, normalized:
 * trimmed, inner whitespace collapsed, case folded. "Karim", " karim "
 * and "KARIM" are one career; "Karim Rahman" is another. Keep a
 * player's name spelled the same way in every tournament and the
 * career combines. A player id that is not in its tournament's player
 * list (orphan data) never merges across sources — it is keyed by
 * source + id.
 *
 * Input: computeCareerStats(sources, scoresByMatchId, ctx)
 *   sources: [{ id, name, tournament: {players, teams, ...},
 *               matches: [...] }]  (one per tournament; standalone
 *               matches arrive as one combined source)
 *   ctx: { globalSettings } (settings resolved per match, like stats)
 */
(function (global) {
  'use strict';

  var Scoring = (typeof module !== 'undefined' && module.exports)
    ? require('./scoring.js') : global.Scoring;
  var Settings = (typeof module !== 'undefined' && module.exports)
    ? require('./settings.js') : global.Settings;

  function normalizeName(name) {
    return String(name == null ? '' : name).replace(/\s+/g, ' ').trim().toLowerCase();
  }
  function displayVariant(name) {
    return String(name == null ? '' : name).replace(/\s+/g, ' ').trim();
  }
  // Career key for a known player name; orphan ids use orphanKey().
  function keyForName(name) { return normalizeName(name); }
  function orphanKey(sourceId, playerId) { return 'id:' + sourceId + ':' + playerId; }
  function isOrphanKey(key) { return String(key || '').indexOf('id:') === 0; }

  function effectiveSettings(match, ctx, tournament) {
    ctx = ctx || {};
    if (ctx.settings) return ctx.settings;
    if (Settings) return Settings.effective(ctx.globalSettings || null, tournament || null, match || null);
    return {};
  }
  function inningsState(match, innMeta, settings, playerNames) {
    var state = Scoring.replay(Scoring.configForInnings(innMeta, settings, playerNames || {}), innMeta.balls || []);
    if (innMeta.endedManually) {
      state.inningsEnded = true; state.endReason = 'declared';
      state.pendingBatterEnd = null; state.pendingBowler = false;
    }
    return state;
  }

  function blankBat() {
    return { mat: 0, inns: 0, no: 0, runs: 0, hs: 0, hsNotOut: false, bf: 0,
      hundreds: 0, fifties: 0, fours: 0, sixes: 0, ducks: 0 };
  }
  function blankBowl() {
    return { inns: 0, legalBalls: 0, maidens: 0, runs: 0, wkts: 0,
      bbiWkts: -1, bbiRuns: 0, fiveWicketHauls: 0 };
  }
  function blankField() { return { catches: 0, stumpings: 0, runouts: 0 }; }
  function blankBreakdown(sourceId, sourceName) {
    return { sourceId: sourceId, tournamentName: sourceName, teamName: null,
      bat: blankBat(), bowl: blankBowl(), field: blankField(), moms: 0 };
  }
  function finishBat(b) {
    var dismissals = b.inns - b.no;
    b.ave = dismissals > 0 ? b.runs / dismissals : null;
    b.sr = b.bf > 0 ? b.runs * 100 / b.bf : null;
    return b;
  }
  function finishBowl(b) {
    b.overs = Scoring.oversString(b.legalBalls);
    b.bbi = b.bbiWkts >= 0 ? (b.bbiWkts + '/' + b.bbiRuns) : null;
    b.ave = b.wkts > 0 ? b.runs / b.wkts : null;
    b.econ = b.legalBalls > 0 ? b.runs / (b.legalBalls / 6) : null;
    b.sr = b.wkts > 0 ? b.legalBalls / b.wkts : null;
    return b;
  }
  function addBatting(b, inn) {
    b.inns++; b.runs += inn.runs; b.bf += inn.balls;
    b.fours += inn.fours; b.sixes += inn.sixes;
    if (!inn.out) b.no++;
    if (inn.out && inn.runs === 0) b.ducks++;
    if (inn.runs > b.hs || (inn.runs === b.hs && !inn.out && !b.hsNotOut)) { b.hs = inn.runs; b.hsNotOut = !inn.out; }
    if (inn.runs >= 100) b.hundreds++;
    else if (inn.runs >= 50) b.fifties++;
  }
  function addBowling(b, inn) {
    b.inns++; b.legalBalls += inn.legalBalls; b.maidens += inn.maidens;
    b.runs += inn.runs; b.wkts += inn.wickets;
    if (inn.wickets >= 5) b.fiveWicketHauls++;
    if (inn.wickets > b.bbiWkts || (inn.wickets === b.bbiWkts && inn.runs < b.bbiRuns)) {
      b.bbiWkts = inn.wickets; b.bbiRuns = inn.runs;
    }
  }

  /*
   * computeCareerStats(sources, scoresByMatchId, ctx) -> {
   *   players: [{ key, name, nameVariants, playerIds, teams:[{teamName,
   *     tournamentName, sourceId}], tournamentNames, mat, bat, bowl,
   *     field (+total), moms, momPoints, breakdown:[...],
   *     matches:[{matchId, date, sourceId, tournamentName, teamName,
   *       opponentName, batting|null, bowling|null, field, mom,
   *       momPoints, resultText}], firstDate, lastDate }],
   *   leaders: { mostRuns, mostWickets, mostMoms, mostMatches },
   *   completedMatches, tournamentCount, playerCount }
   * Players are returned sorted by runs (then wickets, then name).
   */
  function computeCareerStats(sources, scoresByMatchId, ctx) {
    ctx = ctx || {};
    scoresByMatchId = scoresByMatchId || {};
    var players = {};   // key -> record
    var order = 0;      // appearance order, for display-name choice
    var completedMatches = 0;

    function record(key, variant, playerId) {
      if (!players[key]) {
        players[key] = { key: key, name: variant || key, variants: {},
          playerIds: {}, teams: {}, mat: 0, bat: blankBat(), bowl: blankBowl(),
          field: blankField(), moms: 0, momPoints: 0, breakdown: {}, matches: [] };
      }
      var p = players[key];
      if (variant) {
        if (!p.variants[variant]) p.variants[variant] = { count: 0, lastOrder: 0 };
        p.variants[variant].count++; p.variants[variant].lastOrder = order;
      }
      if (playerId) p.playerIds[playerId] = true;
      return p;
    }
    function breakdown(p, sourceId, sourceName) {
      if (!p.breakdown[sourceId]) p.breakdown[sourceId] = blankBreakdown(sourceId, sourceName);
      return p.breakdown[sourceId];
    }

    (sources || []).forEach(function (source) {
      var tournament = (source && source.tournament) || {};
      var sourceId = source && source.id != null ? String(source.id) : '';
      var sourceName = (source && source.name) || tournament.name || sourceId;
      var playerNames = {}, teamNames = {}, playerTeam = {}, known = {};
      (tournament.players || []).forEach(function (pl) {
        playerNames[pl.id] = pl.name; playerTeam[pl.id] = pl.teamId; known[pl.id] = true;
      });
      (tournament.teams || []).forEach(function (t) { teamNames[t.id] = t.name; });
      function keyOf(pid) {
        return known[pid] ? keyForName(playerNames[pid]) : orphanKey(sourceId, pid);
      }
      function variantOf(pid) {
        return known[pid] ? displayVariant(playerNames[pid]) : String(pid);
      }
      function teamLabel(tid) { return tid ? (teamNames[tid] || tid) : null; }

      var completed = ((source && source.matches) || [])
        .filter(function (m) { return m && m.status === 'completed'; })
        .slice()
        .sort(function (a, b) {
          return String(a.date || '').localeCompare(String(b.date || '')) ||
            String(a.createdAt || '').localeCompare(String(b.createdAt || '')) ||
            String(a.id).localeCompare(String(b.id));
        });
      completedMatches += completed.length;

      completed.forEach(function (m) {
        order++;
        var settings = effectiveSettings(m, ctx, tournament);
        var appearances = {};   // key -> match line being built
        function appearance(pid, teamId) {
          var key = keyOf(pid);
          var p = record(key, variantOf(pid), pid);
          if (!appearances[key]) {
            var oppId = teamId === m.teamAId ? m.teamBId : (teamId === m.teamBId ? m.teamAId : null);
            appearances[key] = { matchId: m.id, date: m.date || '', sourceId: sourceId,
              tournamentName: sourceName, teamName: teamLabel(teamId),
              opponentName: teamLabel(oppId), batting: null, bowling: null,
              field: blankField(), mom: false, momPoints: 0,
              resultText: m.result ? (m.result.text || '') : '' };
            p.matches.push(appearances[key]);
            p.mat++; breakdown(p, sourceId, sourceName).bat.mat++;
            var bd = breakdown(p, sourceId, sourceName);
            if (!bd.teamName) bd.teamName = teamLabel(playerTeam[pid]) || teamLabel(teamId);
            var teamKey = sourceId + '|' + (teamLabel(teamId) || '');
            p.teams[teamKey] = { teamName: teamLabel(teamId), tournamentName: sourceName, sourceId: sourceId };
          }
          return { p: p, line: appearances[key] };
        }

        [m.teamAId, m.teamBId].forEach(function (tid) {
          if (!tid) return;
          ((m.playingXI || {})[tid] || []).forEach(function (pid) { appearance(pid, tid); });
        });

        if (m.result && m.result.mom && m.result.mom.playerId) {
          var momPid = m.result.mom.playerId;
          var momTeam = playerTeam[momPid] ||
            (((m.playingXI || {})[m.teamAId] || []).indexOf(momPid) !== -1 ? m.teamAId : m.teamBId);
          var a = appearance(momPid, momTeam);
          a.p.moms++; a.p.momPoints += m.result.mom.points || 0;
          breakdown(a.p, sourceId, sourceName).moms++;
          a.line.mom = true; a.line.momPoints = m.result.mom.points || 0;
        }

        var score = scoresByMatchId[m.id] || null;
        if (!score || !score.innings) return;
        score.innings.forEach(function (inn) {
          // Super-over innings never count toward career statistics.
          if (Scoring.isSuperOverInnings(inn)) return;
          var st = inningsState(m, inn, settings, playerNames);
          Object.keys(st.batting).forEach(function (pid) {
            var b = st.batting[pid];
            if (!b.batted) return;
            var line = { runs: b.runs, balls: b.balls, fours: b.fours, sixes: b.sixes, out: !!b.out };
            var a = appearance(pid, inn.battingTeamId);
            addBatting(a.p.bat, line);
            addBatting(breakdown(a.p, sourceId, sourceName).bat, line);
            a.line.batting = line;
          });
          Object.keys(st.bowling).forEach(function (pid) {
            var bw = st.bowling[pid];
            var ballsBowled = (inn.balls || []).filter(function (x) { return x.bowlerId === pid; }).length;
            if (!ballsBowled) return;
            var line = { legalBalls: bw.legalBalls, overs: Scoring.oversString(bw.legalBalls),
              maidens: bw.maidens, runs: bw.runs, wickets: bw.wickets };
            var a = appearance(pid, inn.bowlingTeamId);
            addBowling(a.p.bowl, line);
            addBowling(breakdown(a.p, sourceId, sourceName).bowl, line);
            a.line.bowling = line;
          });
          (inn.balls || []).forEach(function (ball) {
            if (!ball.wicket || !ball.wicket.fielderId) return;
            var type = ball.wicket.type;
            if (type !== 'caught' && type !== 'stumped' && type !== 'runout') return;
            var a = appearance(ball.wicket.fielderId, inn.bowlingTeamId);
            var bucket = type === 'caught' ? 'catches' : (type === 'stumped' ? 'stumpings' : 'runouts');
            a.p.field[bucket]++;
            breakdown(a.p, sourceId, sourceName).field[bucket]++;
            a.line.field[bucket]++;
          });
        });
      });
    });

    var list = Object.keys(players).map(function (key) {
      var p = players[key];
      // Display name: most frequent variant; ties go to the most
      // recently seen spelling.
      var best = null;
      Object.keys(p.variants).forEach(function (v) {
        var s = p.variants[v];
        if (!best || s.count > best.count || (s.count === best.count && s.lastOrder > best.lastOrder)) {
          best = { name: v, count: s.count, lastOrder: s.lastOrder };
        }
      });
      p.name = best ? best.name : key;
      p.nameVariants = Object.keys(p.variants).sort();
      p.playerIds = Object.keys(p.playerIds);
      p.teams = Object.keys(p.teams).map(function (k) { return p.teams[k]; })
        .sort(function (a, b) {
          return String(a.tournamentName).localeCompare(String(b.tournamentName)) ||
            String(a.teamName || '').localeCompare(String(b.teamName || ''));
        });
      p.tournamentNames = [];
      p.teams.forEach(function (t) {
        if (p.tournamentNames.indexOf(t.tournamentName) === -1) p.tournamentNames.push(t.tournamentName);
      });
      p.breakdown = Object.keys(p.breakdown).map(function (sid) {
        var bd = p.breakdown[sid];
        finishBat(bd.bat); finishBowl(bd.bowl);
        bd.field.total = bd.field.catches + bd.field.stumpings + bd.field.runouts;
        return bd;
      }).sort(function (a, b) { return String(a.tournamentName).localeCompare(String(b.tournamentName)); });
      finishBat(p.bat); finishBowl(p.bowl);
      p.field.total = p.field.catches + p.field.stumpings + p.field.runouts;
      p.matches.sort(function (a, b) {
        return String(b.date || '').localeCompare(String(a.date || '')) ||
          String(b.matchId).localeCompare(String(a.matchId));
      });
      var dates = p.matches.map(function (x) { return x.date; }).filter(Boolean).sort();
      p.firstDate = dates.length ? dates[0] : '';
      p.lastDate = dates.length ? dates[dates.length - 1] : '';
      delete p.variants;
      return p;
    });

    list.sort(compareRuns);
    return { players: list, leaders: leaders(list),
      completedMatches: completedMatches,
      tournamentCount: (sources || []).length, playerCount: list.length };
  }

  function compareRuns(a, b) {
    if (b.bat.runs !== a.bat.runs) return b.bat.runs - a.bat.runs;
    if (b.bowl.wkts !== a.bowl.wkts) return b.bowl.wkts - a.bowl.wkts;
    return String(a.name).localeCompare(String(b.name));
  }
  function compareWickets(a, b) {
    if (b.bowl.wkts !== a.bowl.wkts) return b.bowl.wkts - a.bowl.wkts;
    var av = a.bowl.ave == null ? Infinity : a.bowl.ave, bv = b.bowl.ave == null ? Infinity : b.bowl.ave;
    if (av !== bv) return av - bv;
    var ae = a.bowl.econ == null ? Infinity : a.bowl.econ, be = b.bowl.econ == null ? Infinity : b.bowl.econ;
    if (ae !== be) return ae - be;
    return String(a.name).localeCompare(String(b.name));
  }
  function compareMatches(a, b) {
    if (b.mat !== a.mat) return b.mat - a.mat;
    return compareRuns(a, b);
  }
  function compareMoms(a, b) {
    if (b.moms !== a.moms) return b.moms - a.moms;
    if (b.momPoints !== a.momPoints) return b.momPoints - a.momPoints;
    return compareRuns(a, b);
  }
  function compareFielding(a, b) {
    if (b.field.total !== a.field.total) return b.field.total - a.field.total;
    return String(a.name).localeCompare(String(b.name));
  }
  function compareName(a, b) { return String(a.name).localeCompare(String(b.name)); }

  var SORTERS = { runs: compareRuns, wickets: compareWickets, matches: compareMatches,
    moms: compareMoms, fielding: compareFielding, name: compareName };
  function sortPlayers(players, mode) {
    return (players || []).slice().sort(SORTERS[mode] || compareRuns);
  }
  function battingTable(players) {
    return sortPlayers((players || []).filter(function (p) { return p.bat.inns > 0; }), 'runs');
  }
  function bowlingTable(players) {
    return sortPlayers((players || []).filter(function (p) { return p.bowl.inns > 0; }), 'wickets');
  }
  function fieldingTable(players) {
    return sortPlayers((players || []).filter(function (p) { return p.field.total > 0; }), 'fielding');
  }
  function filterPlayers(players, query) {
    var q = normalizeName(query);
    if (!q) return (players || []).slice();
    return (players || []).filter(function (p) {
      if (normalizeName(p.name).indexOf(q) !== -1) return true;
      if ((p.nameVariants || []).some(function (v) { return normalizeName(v).indexOf(q) !== -1; })) return true;
      if ((p.tournamentNames || []).some(function (t) { return normalizeName(t).indexOf(q) !== -1; })) return true;
      return (p.teams || []).some(function (t) { return normalizeName(t.teamName).indexOf(q) !== -1; });
    });
  }
  function findPlayer(players, key) {
    var found = (players || []).filter(function (p) { return p.key === key; })[0];
    return found || null;
  }

  function leaders(list) {
    var mostRuns = null, mostWickets = null, mostMoms = null, mostMatches = null;
    (list || []).forEach(function (p) {
      if (p.bat.runs > 0) {
        if (!mostRuns || p.bat.runs > mostRuns.bat.runs ||
            (p.bat.runs === mostRuns.bat.runs && (p.bat.inns < mostRuns.bat.inns ||
              (p.bat.inns === mostRuns.bat.inns && (p.bat.sr || 0) > (mostRuns.bat.sr || 0))))) mostRuns = p;
      }
      if (p.bowl.wkts > 0 && (!mostWickets || compareWickets(p, mostWickets) < 0)) mostWickets = p;
      if (p.moms > 0 && (!mostMoms || compareMoms(p, mostMoms) < 0)) mostMoms = p;
      if (p.mat > 0 && (!mostMatches || compareMatches(p, mostMatches) < 0)) mostMatches = p;
    });
    return { mostRuns: mostRuns, mostWickets: mostWickets, mostMoms: mostMoms, mostMatches: mostMatches };
  }

  var api = { computeCareerStats: computeCareerStats, normalizeName: normalizeName,
    keyForName: keyForName, orphanKey: orphanKey, isOrphanKey: isOrphanKey,
    sortPlayers: sortPlayers, battingTable: battingTable, bowlingTable: bowlingTable,
    fieldingTable: fieldingTable, filterPlayers: filterPlayers, findPlayer: findPlayer };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Career = api;
})(typeof window !== 'undefined' ? window : globalThis);
