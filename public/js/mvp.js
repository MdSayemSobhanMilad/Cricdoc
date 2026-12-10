/*
 * mvp.js — Tournament MVP (Player of the Tournament) points system:
 * every completed match awards each player their Man-of-the-Match
 * impact points (js/stats.js computeMatchImpact — runs, wickets,
 * catches/stumpings/run-outs, milestones, strike-rate/economy
 * bonuses and the winning-team bonus), plus a flat bonus for the
 * player named Man of the Match. Points add up across the tournament
 * into the MVP leaderboard on the Stats tab.
 *
 * Pure module (no DOM): loadable in the browser (window.Mvp) and in
 * Node (module.exports). No new stored data — everything derives
 * from the stored ball events and the stored result.mom, so existing
 * tournaments get an MVP table immediately.
 *
 * MVP POINTS FORMULA (per completed match)
 *   Impact points  — exactly the MoM impact total from
 *                    Stats.computeMatchImpact (batting + bowling +
 *                    fielding + winning-team bonus; super-over balls
 *                    excluded, like all player stats).
 *   MoM bonus      — +25 to the player stored as the match's Man of
 *                    the Match (result.mom), whether auto-computed or
 *                    an organizer pick.
 *   MVP total      — sum over all completed matches.
 * Leaderboard order: MVP total; ties broken by more MoM awards, then
 * more wickets, then more runs, then fewer matches, then name.
 * Equal totals share a rank (competition ranking: 1, 2, 2, 4).
 */
(function (global) {
  'use strict';

  var Stats = (typeof module !== 'undefined' && module.exports)
    ? require('./stats.js') : global.Stats;

  var MOM_BONUS = 25;

  var FORMULA_NOTE = 'MVP points add up every completed match: each player earns their ' +
    'Man-of-the-Match impact points (1 per run, bonuses for fours/sixes, fifties and ' +
    'hundreds, strike rate, not-out; 25 per wicket plus haul/maiden/economy bonuses; ' +
    '10 per catch, stumping or run-out; +10 for being in the winning team) plus ' +
    MOM_BONUS + ' bonus points for being named Man of the Match. Super-over balls never count.';

  /*
   * computeTournamentMvp(tournament, matches, scoresByMatchId, ctx)
   * ctx: { globalSettings } (settings resolved per match, like stats).
   * Returns { completedMatches, rows, leader } where each row is:
   * { rank, playerId, name, teamId, teamName, mat, batting, bowling,
   *   fielding, bonus, impact, momCount, momBonus, total, runs,
   *   wickets, perMatch: [{matchId, date, opponentName, batting,
   *   bowling, fielding, bonus, momBonus, total, isMom}] }
   * Rows cover every player who appeared in a completed match
   * (playing XI), sorted by the leaderboard order above. leader is
   * the top row when its total is above zero, else null.
   */
  function computeTournamentMvp(tournament, matches, scoresByMatchId, ctx) {
    ctx = ctx || {};
    tournament = tournament || {};
    var playerNames = {}, teamNames = {}, playerTeam = {};
    (tournament.players || []).forEach(function (p) {
      playerNames[p.id] = p.name; playerTeam[p.id] = p.teamId;
    });
    (tournament.teams || []).forEach(function (t) { teamNames[t.id] = t.name; });

    var completed = (matches || []).filter(function (m) { return m && m.status === 'completed'; })
      .slice()
      .sort(function (a, b) {
        return String(a.date || '').localeCompare(String(b.date || '')) ||
          String(a.createdAt || '').localeCompare(String(b.createdAt || '')) ||
          String(a.id).localeCompare(String(b.id));
      });

    var rows = {};
    function row(pid) {
      if (!rows[pid]) {
        rows[pid] = { playerId: pid, mat: 0, batting: 0, bowling: 0, fielding: 0,
          bonus: 0, impact: 0, momCount: 0, momBonus: 0, total: 0,
          runs: 0, wickets: 0, perMatch: [] };
      }
      return rows[pid];
    }

    completed.forEach(function (m) {
      var score = (scoresByMatchId || {})[m.id] || null;
      var impact = Stats.computeMatchImpact(m, score, {
        globalSettings: ctx.globalSettings, tournament: tournament,
        settings: ctx.settings, playerNames: playerNames, teamNames: teamNames
      });
      var momId = (m.result && m.result.mom && m.result.mom.playerId) || null;
      var seen = {};
      impact.ranked.forEach(function (e) {
        var r = row(e.playerId);
        var isMom = momId != null && e.playerId === momId;
        var momBonus = isMom ? MOM_BONUS : 0;
        var oppId = e.teamId === m.teamAId ? m.teamBId : (e.teamId === m.teamBId ? m.teamAId : null);
        r.mat++;
        r.batting += e.batting; r.bowling += e.bowling;
        r.fielding += e.fielding; r.bonus += e.bonus;
        r.impact += e.total;
        r.runs += e.runs || 0; r.wickets += e.wickets || 0;
        if (isMom) { r.momCount++; r.momBonus += momBonus; }
        r.total += e.total + momBonus;
        r.perMatch.push({ matchId: m.id, date: m.date || '',
          opponentName: oppId ? (teamNames[oppId] || oppId) : null,
          batting: e.batting, bowling: e.bowling, fielding: e.fielding,
          bonus: e.bonus, momBonus: momBonus, total: e.total + momBonus, isMom: isMom });
        seen[e.playerId] = true;
      });
      // An organizer-picked MoM who somehow is not in the impact table
      // (e.g. XI edited after completion) still earns the bonus.
      if (momId != null && !seen[momId]) {
        var r2 = row(momId);
        var momTeam = playerTeam[momId] || null;
        var opp2 = momTeam === m.teamAId ? m.teamBId : (momTeam === m.teamBId ? m.teamAId : null);
        r2.mat++; r2.momCount++; r2.momBonus += MOM_BONUS; r2.total += MOM_BONUS;
        r2.perMatch.push({ matchId: m.id, date: m.date || '',
          opponentName: opp2 ? (teamNames[opp2] || opp2) : null,
          batting: 0, bowling: 0, fielding: 0, bonus: 0,
          momBonus: MOM_BONUS, total: MOM_BONUS, isMom: true });
      }
    });

    var list = Object.keys(rows).map(function (pid) {
      var r = rows[pid];
      r.name = playerNames[pid] || pid;
      r.teamId = playerTeam[pid] || null;
      r.teamName = r.teamId ? (teamNames[r.teamId] || r.teamId) : null;
      return r;
    });
    list.sort(function (a, b) {
      if (b.total !== a.total) return b.total - a.total;
      if (b.momCount !== a.momCount) return b.momCount - a.momCount;
      if (b.wickets !== a.wickets) return b.wickets - a.wickets;
      if (b.runs !== a.runs) return b.runs - a.runs;
      if (a.mat !== b.mat) return a.mat - b.mat;
      return String(a.name).localeCompare(String(b.name));
    });
    list.forEach(function (r, i) {
      r.rank = (i > 0 && list[i - 1].total === r.total) ? list[i - 1].rank : i + 1;
    });

    var leader = (list.length && list[0].total > 0) ? list[0] : null;
    return { completedMatches: completed.length, rows: list, leader: leader };
  }

  var api = { computeTournamentMvp: computeTournamentMvp, MOM_BONUS: MOM_BONUS, FORMULA_NOTE: FORMULA_NOTE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Mvp = api;
})(typeof window !== 'undefined' ? window : globalThis);
