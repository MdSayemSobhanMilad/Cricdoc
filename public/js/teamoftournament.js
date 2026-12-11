/*
 * teamoftournament.js — Team of the Tournament: the auto-picked
 * best XI (or best team for the tournament's format), balanced by
 * role instead of simply taking the top eleven MVP totals, which
 * would usually name eleven batters and nobody to bowl.
 *
 * Pure module (no DOM): loadable in the browser
 * (window.TeamOfTournament) and in Node (module.exports). No new
 * stored data — everything derives from the completed matches
 * through the existing aggregates (js/stats.js, js/mvp.js), so
 * existing tournaments get their Team of the Tournament immediately.
 * Super-over balls never count (the aggregates exclude them).
 *
 * HOW THE TEAM IS PICKED
 *   Pool — every player who appeared in a completed match (the MVP
 *     rows). The team size follows the tournament format
 *     (playersPerTeam, capped at 11 and at the pool size), so an
 *     8-a-side tournament names a best eight.
 *   Roles — from each player's MVP points split:
 *     all-rounder: batting points >= 20 AND bowling points >= 25
 *       (a wicket is worth 25 bowling points, so both disciplines
 *       made a real contribution);
 *     bowler: bowled, and bowling points at least batting points;
 *     batter: everyone else (including fielding-only contributors).
 *     A wicket-keeper slot goes to the player with the most
 *     stumpings (ties: fielding points, then MVP total) when anyone
 *     has a stumping; stumpings are the only keeping evidence the
 *     scoring records, and the page says so.
 *   Quotas for an XI: 5 batters, 1 wicket-keeper, 2 all-rounders,
 *     3 bowlers (scaled down for smaller formats). Within each
 *     role, places go by MVP total (the leaderboard order, so the
 *     Player of the Tournament always makes the team and captains
 *     it). If a role pool runs dry — say only one specialist bowler
 *     has bowled — the remaining places go to the next-best MVP
 *     players overall and the shortfall is reported, never hidden.
 *   Batting order — batters, keeper and all-rounders first by
 *     batting points (ties: runs, strike rate), then the bowlers;
 *     the captain is the highest-MVP player in the team.
 *   Reserves — the next four unselected players by MVP total.
 * The team is "decided" only when every match is completed; before
 * that it is the team so far and the page labels it provisional.
 */
(function (global) {
  'use strict';

  var inNode = (typeof module !== 'undefined' && module.exports);
  var Stats = inNode ? require('./stats.js') : global.Stats;
  var Mvp = inNode ? require('./mvp.js') : global.Mvp;

  var ALLROUNDER_BATTING_MIN = 20;
  var ALLROUNDER_BOWLING_MIN = 25;
  var MAX_TEAM_SIZE = 11;
  var RESERVE_COUNT = 4;

  var ROLE_LABELS = { batter: 'Batter', bowler: 'Bowler',
    allrounder: 'All-rounder', keeper: 'Wicket-keeper' };

  var SELECTION_NOTE = 'Picked automatically from completed matches: places are balanced by role ' +
    '(batters, wicket-keeper, all-rounders, bowlers) and filled by MVP points within each role, ' +
    'so the Player of the Tournament captains the team. An all-rounder needs at least ' +
    ALLROUNDER_BATTING_MIN + ' batting points and ' + ALLROUNDER_BOWLING_MIN + ' bowling points ' +
    '(one wicket). The wicket-keeper is the player with the most stumpings — the keeping ' +
    'evidence scoring records. Super-over balls never count.';

  function fmt(v, digits) {
    return v == null ? '—' : Number(v).toFixed(digits == null ? 2 : digits);
  }

  /* classifyRole({battingPts, bowlingPts, bowled}) -> role key. */
  function classifyRole(p) {
    p = p || {};
    var bat = p.battingPts || 0, bowl = p.bowlingPts || 0;
    if (p.bowled && bat >= ALLROUNDER_BATTING_MIN && bowl >= ALLROUNDER_BOWLING_MIN) return 'allrounder';
    if (p.bowled && bowl >= bat) return 'bowler';
    return 'batter';
  }

  /*
   * quotasFor(teamSize, hasKeeper) — the role balance for a team of
   * this size. XI: 5 batters + keeper + 2 all-rounders + 3 bowlers.
   * Smaller formats scale the bowling/all-rounder places down but
   * always keep at least one bowler.
   */
  function quotasFor(teamSize, hasKeeper) {
    var n = Math.max(0, teamSize | 0);
    var bowlers = n === 0 ? 0 : Math.min(3, Math.max(1, Math.round(n * 3 / 11)));
    var allrounders = n >= 8 ? 2 : (n >= 5 ? 1 : 0);
    var keeper = (hasKeeper && n >= 3) ? 1 : 0;
    if (bowlers + allrounders + keeper > n) { // tiny teams: trim all-rounders, then keeper
      allrounders = Math.max(0, n - bowlers - keeper);
      if (bowlers + keeper > n) keeper = Math.max(0, n - bowlers);
    }
    return { batter: n - bowlers - allrounders - keeper,
      keeper: keeper, allrounder: allrounders, bowler: bowlers };
  }

  function detailFor(p) {
    var parts = [];
    if (p.batted) parts.push(p.runs + (p.runs === 1 ? ' run' : ' runs') +
      ' · HS ' + p.hs + (p.hsNotOut ? '*' : '') + ' · SR ' + fmt(p.sr, 1));
    if (p.bowled) parts.push(p.wickets + (p.wickets === 1 ? ' wicket' : ' wickets') +
      (p.bbi ? ' · BBI ' + p.bbi : '') + ' · Econ ' + fmt(p.econ));
    if (p.fieldingTotal > 0) {
      var f = [];
      if (p.catches) f.push(p.catches + (p.catches === 1 ? ' catch' : ' catches'));
      if (p.stumpings) f.push(p.stumpings + (p.stumpings === 1 ? ' stumping' : ' stumpings'));
      if (p.runouts) f.push(p.runouts + (p.runouts === 1 ? ' run-out' : ' run-outs'));
      parts.push(f.join(', '));
    }
    if (p.momCount > 0) parts.push(p.momCount + '× Man of the Match');
    parts.push(p.mvpTotal + ' MVP points');
    return parts.join(' · ');
  }

  /*
   * computeTeamOfTournament(tournament, matches, scoresByMatchId, ctx)
   * ctx: { globalSettings, settings } — settings.playersPerTeam sets
   * the team size (effective settings, like the Awards tab passes).
   * Returns { totalMatches, completedMatches, allCompleted, decided,
   *   teamSize, poolSize, quotas, xi, captainId, keeperId, reserves,
   *   balance, countsByTeam, shortfalls, selectionNote }
   * Each xi row: { battingOrder, playerId, name, teamId, teamName,
   *   role, roleLabel, slotRole, reason, detail, mvpTotal, mvpRank,
   *   runs, wickets, isCaptain, isKeeper }
   */
  function computeTeamOfTournament(tournament, matches, scoresByMatchId, ctx) {
    ctx = ctx || {};
    tournament = tournament || {};
    var ms = matches || [];
    var completed = ms.filter(function (m) { return m.status === 'completed'; });
    var allCompleted = ms.length > 0 && completed.length === ms.length;

    var stats = Stats.computeTournamentStats(tournament, ms, scoresByMatchId || {},
      { globalSettings: ctx.globalSettings, settings: ctx.settings });
    var mvp = Mvp.computeTournamentMvp(tournament, ms, scoresByMatchId || {},
      { globalSettings: ctx.globalSettings, settings: ctx.settings });

    var batById = {}, bowlById = {}, fieldById = {};
    stats.batting.forEach(function (r) { batById[r.playerId] = r; });
    stats.bowling.forEach(function (r) { bowlById[r.playerId] = r; });
    stats.fielding.forEach(function (r) { fieldById[r.playerId] = r; });

    // Pool in MVP leaderboard order (mvp.rows is already sorted).
    var pool = mvp.rows.map(function (r) {
      var bat = batById[r.playerId], bowl = bowlById[r.playerId], field = fieldById[r.playerId];
      var p = {
        playerId: r.playerId, name: r.name, teamId: r.teamId, teamName: r.teamName,
        mvpTotal: r.total, mvpRank: r.rank, momCount: r.momCount,
        battingPts: r.batting, bowlingPts: r.bowling, fieldingPts: r.fielding,
        batted: !!bat, runs: bat ? bat.runs : 0, hs: bat ? bat.hs : 0,
        hsNotOut: bat ? bat.hsNotOut : false, sr: bat ? bat.sr : null,
        bowled: !!bowl, wickets: bowl ? bowl.wkts : 0, bbi: bowl ? bowl.bbi : null,
        econ: bowl ? bowl.econ : null,
        catches: field ? field.catches : 0, stumpings: field ? field.stumpings : 0,
        runouts: field ? field.runouts : 0,
        fieldingTotal: field ? field.total : 0
      };
      p.role = classifyRole(p);
      p.detail = detailFor(p);
      return p;
    });

    var formatSize = (ctx.settings && ctx.settings.playersPerTeam) || MAX_TEAM_SIZE;
    var teamSize = Math.min(MAX_TEAM_SIZE, Math.max(0, formatSize | 0), pool.length);
    var hasKeeper = pool.some(function (p) { return p.stumpings > 0; });
    var quotas = quotasFor(teamSize, hasKeeper);

    var picked = {}, xi = [], shortfalls = [];

    function pick(p, slotRole, reason) {
      picked[p.playerId] = true;
      xi.push({ playerId: p.playerId, name: p.name, teamId: p.teamId, teamName: p.teamName,
        role: slotRole === 'keeper' ? 'keeper' : p.role,
        slotRole: slotRole, reason: reason, detail: p.detail,
        mvpTotal: p.mvpTotal, mvpRank: p.mvpRank, runs: p.runs, wickets: p.wickets,
        battingPts: p.battingPts, sr: p.sr, isCaptain: false, isKeeper: slotRole === 'keeper' });
    }

    // 1) Wicket-keeper: most stumpings, then fielding points, then MVP.
    if (quotas.keeper > 0) {
      var keepers = pool.filter(function (p) { return p.stumpings > 0; }).sort(function (a, b) {
        return b.stumpings - a.stumpings || b.fieldingPts - a.fieldingPts || b.mvpTotal - a.mvpTotal ||
          String(a.name).localeCompare(String(b.name));
      });
      if (keepers.length) {
        var k = keepers[0];
        pick(k, 'keeper', 'Wicket-keeper — ' + k.stumpings +
          (k.stumpings === 1 ? ' stumping' : ' stumpings') + ', the most in the tournament');
      }
    }

    // 2) Role quotas by MVP order within each role pool.
    var roleReason = {
      batter: function (p, i) { return (i === 0 ? 'Leading batter' : 'Batter #' + (i + 1)) + ' by MVP points'; },
      allrounder: function (p, i) { return 'All-rounder — ' + p.runs + ' runs and ' + p.wickets +
        (p.wickets === 1 ? ' wicket' : ' wickets'); },
      bowler: function (p, i) { return (i === 0 ? 'Leading bowler' : 'Bowler #' + (i + 1)) + ' by MVP points'; }
    };
    ['bowler', 'allrounder', 'batter'].forEach(function (role) {
      var want = quotas[role] || 0;
      var inRole = pool.filter(function (p) { return p.role === role && !picked[p.playerId]; });
      var got = 0;
      for (var i = 0; i < inRole.length && got < want; i++) {
        pick(inRole[i], role, roleReason[role](inRole[i], got)); got++;
      }
      if (got < want) {
        shortfalls.push('Only ' + got + ' ' + ROLE_LABELS[role].toLowerCase() +
          (got === 1 ? '' : 's') + ' qualified for ' + want + ' place' + (want === 1 ? '' : 's') +
          ' — the remaining places went to the next-best MVP players.');
      }
    });

    // 3) Fill any unfilled places with the next-best MVP players.
    if (xi.length < teamSize) {
      pool.forEach(function (p) {
        if (xi.length < teamSize && !picked[p.playerId]) {
          pick(p, 'flex', 'Next-best MVP player — fills a place no ' +
            'specialist was available for');
        }
      });
    }

    // Captain: the highest-MVP player in the team (MVP order = pool order).
    var captainId = null;
    for (var c = 0; c < pool.length; c++) {
      if (picked[pool[c].playerId]) { captainId = pool[c].playerId; break; }
    }
    xi.forEach(function (r) { r.isCaptain = r.playerId === captainId; });
    var keeperRow = xi.filter(function (r) { return r.isKeeper; })[0] || null;

    // Batting order: batters/keeper/all-rounders by batting points,
    // then bowlers (also by batting points).
    function orderKey(r) {
      return { group: r.role === 'bowler' ? 1 : 0, bat: -(r.battingPts || 0),
        runs: -(r.runs || 0), sr: -(r.sr || 0), name: String(r.name) };
    }
    xi.sort(function (a, b) {
      var ka = orderKey(a), kb = orderKey(b);
      return ka.group - kb.group || ka.bat - kb.bat || ka.runs - kb.runs ||
        ka.sr - kb.sr || ka.name.localeCompare(kb.name);
    });
    xi.forEach(function (r, i) {
      r.battingOrder = i + 1;
      r.roleLabel = ROLE_LABELS[r.role];
      delete r.battingPts; delete r.sr;
    });

    var reserves = pool.filter(function (p) { return !picked[p.playerId]; })
      .slice(0, RESERVE_COUNT).map(function (p, i) {
        return { reserveOrder: i + 1, playerId: p.playerId, name: p.name,
          teamId: p.teamId, teamName: p.teamName, role: p.role,
          roleLabel: ROLE_LABELS[p.role], detail: p.detail,
          mvpTotal: p.mvpTotal, mvpRank: p.mvpRank };
      });

    var balance = { batter: 0, keeper: 0, allrounder: 0, bowler: 0, bowlingOptions: 0 };
    xi.forEach(function (r) {
      balance[r.role]++;
      var src = pool.filter(function (p) { return p.playerId === r.playerId; })[0];
      if (src && src.bowled) balance.bowlingOptions++;
    });
    var byTeam = {};
    xi.forEach(function (r) {
      var key = r.teamId || '—';
      if (!byTeam[key]) byTeam[key] = { teamId: r.teamId, name: r.teamName || '—', count: 0 };
      byTeam[key].count++;
    });
    var countsByTeam = Object.keys(byTeam).map(function (k) { return byTeam[k]; })
      .sort(function (a, b) { return b.count - a.count || String(a.name).localeCompare(String(b.name)); });

    return {
      totalMatches: ms.length, completedMatches: completed.length,
      allCompleted: allCompleted, decided: allCompleted,
      teamSize: teamSize, poolSize: pool.length, quotas: quotas,
      xi: xi, captainId: captainId, keeperId: keeperRow ? keeperRow.playerId : null,
      reserves: reserves, balance: balance, countsByTeam: countsByTeam,
      shortfalls: shortfalls, selectionNote: SELECTION_NOTE
    };
  }

  /*
   * teamText(tournament, model) — the plain-text Team of the
   * Tournament for pasting into a group chat. Provisional teams are
   * labelled "so far".
   */
  function teamText(tournament, model) {
    var lines = [];
    lines.push((tournament && tournament.name ? tournament.name : 'Tournament') + ' — Team of the Tournament');
    if (!model.allCompleted) {
      lines.push('(Provisional — ' + model.completedMatches + ' of ' + model.totalMatches + ' matches played)');
    }
    lines.push('');
    if (!model.xi.length) {
      lines.push('No completed matches yet — the team will fill in automatically.');
      return lines.join('\n');
    }
    model.xi.forEach(function (r) {
      var marks = (r.isCaptain ? ' (C)' : '') + (r.isKeeper ? ' (wk)' : '');
      lines.push(r.battingOrder + '. ' + r.name + marks +
        (r.teamName ? ' (' + r.teamName + ')' : '') + ' — ' + r.roleLabel + ' · ' + r.detail);
    });
    if (model.reserves.length) {
      lines.push('');
      lines.push('Reserves: ' + model.reserves.map(function (r) {
        return r.name + (r.teamName ? ' (' + r.teamName + ')' : '');
      }).join(', '));
    }
    return lines.join('\n');
  }

  var api = { computeTeamOfTournament: computeTeamOfTournament, teamText: teamText,
    classifyRole: classifyRole, quotasFor: quotasFor, SELECTION_NOTE: SELECTION_NOTE,
    ROLE_LABELS: ROLE_LABELS };
  if (inNode) module.exports = api;
  global.TeamOfTournament = api;
})(typeof window !== 'undefined' ? window : globalThis);
