/*
 * records.js — The CricMan record book: highest team total, lowest
 * completed total, highest individual score, best bowling figures,
 * fastest fifty and hundred, most sixes / fours in an innings,
 * most sixes by a team in an innings, and most sixes overall
 * (FR-STA-20…22).
 *
 * Pure module (no DOM): loadable in the browser (window.Records)
 * and in Node (module.exports). Everything derives from replaying
 * ball events through Scoring.replay(), exactly like js/stats.js,
 * js/career.js and js/headtohead.js. No new stored data — existing
 * matches fill the record book immediately.
 *
 * RULES
 * Only completed matches count, regulation innings only (super
 * overs never count, like every other stat). Team totals count
 * innings that actually ended; the lowest-total list excludes
 * successful chases (an innings ended by reaching its target is
 * not a collapse). Individual scores, bowling figures, fastest
 * marks and boundary counts come from any innings of a completed
 * match with a ball-by-ball record. When no scorecard is loaded,
 * the stored result.innings summaries still feed the highest team
 * total (they carry no ball detail, so nothing else can use them).
 *
 * IDENTITY
 * Players and teams are keyed by normalized name (trimmed, inner
 * whitespace collapsed, case folded) — the career / head-to-head
 * rule — so records merge across tournaments and player entries
 * link straight to career profiles. An id absent from its
 * tournament's pool never merges across sources.
 *
 * TIE-BREAKS (stated on the page)
 * Lists rank by their headline figure first; equal figures break
 * by the better supporting figure (fewer balls for a score, fewer
 * runs for bowling figures, fewer wickets for a team total), then
 * by the earliest date — the first player or team to reach a mark
 * keeps the record until someone beats it outright. Every list is
 * capped at LIST_LIMIT entries; holders are the first entry.
 */
(function (global) {
  'use strict';

  var Scoring = (typeof module !== 'undefined' && module.exports)
    ? require('./scoring.js') : global.Scoring;
  var Settings = (typeof module !== 'undefined' && module.exports)
    ? require('./settings.js') : global.Settings;

  var LIST_LIMIT = 10;

  function normalizeName(name) {
    return String(name == null ? '' : name).replace(/\s+/g, ' ').trim().toLowerCase();
  }
  function displayVariant(name) {
    return String(name == null ? '' : name).replace(/\s+/g, ' ').trim();
  }
  function orphanKey(sourceId, id) { return 'id:' + sourceId + ':' + id; }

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
  function matchOrder(a, b) {
    return String(a.date || '').localeCompare(String(b.date || '')) ||
      String(a.createdAt || '').localeCompare(String(b.createdAt || '')) ||
      String(a.id).localeCompare(String(b.id));
  }
  // Earliest first: the first to reach a mark holds it.
  function earliestFirst(a, b) {
    return String(a.date || '').localeCompare(String(b.date || '')) ||
      String(a.matchId).localeCompare(String(b.matchId)) ||
      String(a.name || a.teamName || '').localeCompare(String(b.name || b.teamName || ''));
  }

  // Balls faced when each batter crossed 50 / 100, from the replayed
  // ball log (wides never count as balls faced). Returns
  // { playerId: { ballsTo50, runsAt50, ballsTo100, runsAt100 } }.
  function fastestMarks(state) {
    var out = {};
    var runs = {}, balls = {};
    ((state && state.balls) || []).forEach(function (b) {
      if (!b || b.type === 'swap' || b.type === 'revision' || b.type === 'impact') return;
      var pid = b.strikerId;
      if (!pid) return;
      var prev = runs[pid] || 0;
      runs[pid] = prev + (Scoring.batterRunsOf ? Scoring.batterRunsOf(b) : (b.batRuns || 0));
      balls[pid] = (balls[pid] || 0) + (b.extraType === 'wide' ? 0 : 1);
      if (!out[pid]) out[pid] = { ballsTo50: null, runsAt50: null, ballsTo100: null, runsAt100: null };
      if (prev < 50 && runs[pid] >= 50 && out[pid].ballsTo50 == null) {
        out[pid].ballsTo50 = balls[pid]; out[pid].runsAt50 = runs[pid];
      }
      if (prev < 100 && runs[pid] >= 100 && out[pid].ballsTo100 == null) {
        out[pid].ballsTo100 = balls[pid]; out[pid].runsAt100 = runs[pid];
      }
    });
    return out;
  }

  /*
   * computeRecords(sources, scoresByMatchId, ctx) -> {
   *   holders: { highestTeamTotal, lowestTeamTotal, highestScore,
   *     bestBowling, fastestFifty, fastestHundred, mostSixesInnings,
   *     mostFoursInnings, mostTeamSixes, mostSixesOverall },
   *   lists: { teamTotals, lowestTeamTotals, individualScores,
   *     bowlingFigures, fastestFifties, fastestHundreds,
   *     sixesInnings, foursInnings, teamSixes, sixesOverall },
   *   counts: { fifties, hundreds, fiveFors, inningsCounted },
   *   completedMatches, totalMatches }
   * Player entry: { key, name, teamKey, teamName, opponentName,
   *   matchId, sourceId, tournamentName, date, label, ...figures }
   * Team entry: { teamKey, teamName, opponentName, runs, wickets,
   *   overs, legalBalls, runRate, sixes, fours, matchId, ... }
   * Overall-sixes entry: { key, name, teamName (latest), sixes,
   *   fours, runs, inns, matches }
   */
  function computeRecords(sources, scoresByMatchId, ctx) {
    ctx = ctx || {};
    scoresByMatchId = scoresByMatchId || {};
    // Optional filters (v9.28.0): { sourceId, teamKey, playerQuery }.
    // sourceId restricts to one tournament source; teamKey keeps
    // only records involving that team (its batting records from
    // innings it batted, its bowling records from innings it
    // bowled, its team totals); playerQuery narrows player lists
    // by normalized name. Holders and counts always reflect the
    // filtered set, because filtering happens before ranking.
    var filter = normalizeFilter(ctx.filter);
    var teamTotals = [], lowestTotals = [], scoresList = [], bowlingList = [];
    var fifties = [], hundreds = [], sixesInnings = [], foursInnings = [], teamSixes = [];
    var overall = {}; // playerKey -> aggregate
    var completedMatches = 0, totalMatches = 0, inningsCounted = 0;
    var counts = { fifties: 0, hundreds: 0, fiveFors: 0 };

    (sources || []).forEach(function (source) {
      var tournament = (source && source.tournament) || {};
      var sourceId = source && source.id != null ? String(source.id) : '';
      if (filter.sourceId && sourceId !== filter.sourceId) return;
      var sourceName = (source && source.name) || tournament.name || sourceId;
      var playerNames = {}, teamNames = {}, knownPlayer = {}, knownTeam = {};
      (tournament.players || []).forEach(function (pl) { playerNames[pl.id] = pl.name; knownPlayer[pl.id] = true; });
      (tournament.teams || []).forEach(function (t) { teamNames[t.id] = t.name; knownTeam[t.id] = true; });
      function teamKeyOf(tid) { return knownTeam[tid] ? normalizeName(teamNames[tid]) : orphanKey(sourceId, tid); }
      function teamNameOf(tid) { return knownTeam[tid] ? displayVariant(teamNames[tid]) : String(tid); }
      function playerKeyOf(pid) { return knownPlayer[pid] ? normalizeName(playerNames[pid]) : orphanKey(sourceId, pid); }
      function playerNameOf(pid) { return knownPlayer[pid] ? displayVariant(playerNames[pid]) : String(pid); }

      var matches = ((source && source.matches) || [])
        .filter(function (m) { return m && m.teamAId && m.teamBId && m.teamAId !== m.teamBId; })
        .slice().sort(matchOrder);
      totalMatches += matches.length;

      matches.forEach(function (m) {
        if (m.status !== 'completed') return;
        if (filter.teamKey && teamKeyOf(m.teamAId) !== filter.teamKey &&
            teamKeyOf(m.teamBId) !== filter.teamKey) return;
        completedMatches++;
        var settings = effectiveSettings(m, ctx, tournament);
        var score = scoresByMatchId[m.id] || null;
        var base = { matchId: m.id, sourceId: sourceId, tournamentName: sourceName,
          date: m.date || '', label: m.label || '' };
        function oppOf(battingTeamId) {
          return battingTeamId === m.teamAId ? m.teamBId : m.teamAId;
        }

        if (!score || !score.innings || !score.innings.length) {
          // Fallback: stored innings summaries feed team totals only.
          ((m.result && m.result.innings) || []).forEach(function (inn) {
            if (filter.teamKey && teamKeyOf(inn.teamId) !== filter.teamKey) return;
            inningsCounted++;
            teamTotals.push(Object.assign({}, base, {
              teamKey: teamKeyOf(inn.teamId), teamName: teamNameOf(inn.teamId),
              opponentName: teamNameOf(oppOf(inn.teamId)),
              runs: inn.runs || 0, wickets: inn.wickets || 0,
              legalBalls: inn.legalBalls || 0, overs: Scoring.oversString(inn.legalBalls || 0),
              runRate: inn.legalBalls ? (inn.runs || 0) / (inn.legalBalls / 6) : null,
              sixes: null, fours: null, fromSummary: true }));
          });
          return;
        }

        score.innings.forEach(function (inn) {
          if (Scoring.isSuperOverInnings(inn)) return;
          var st = inningsState(m, inn, settings, playerNames);
          var sum = Scoring.summary(st);
          var batKey = teamKeyOf(inn.battingTeamId), bowlKey = teamKeyOf(inn.bowlingTeamId);
          var batIn = !filter.teamKey || batKey === filter.teamKey;
          var bowlIn = !filter.teamKey || bowlKey === filter.teamKey;
          if (!batIn && !bowlIn) return;
          inningsCounted++;
          var batName = teamNameOf(inn.battingTeamId), bowlName = teamNameOf(inn.bowlingTeamId);
          var innSixes = 0, innFours = 0;
          Object.keys(st.batting).forEach(function (pid) {
            var b = st.batting[pid];
            if (b.batted) { innSixes += b.sixes; innFours += b.fours; }
          });

          if (batIn && st.inningsEnded) {
            var total = Object.assign({}, base, {
              teamKey: batKey, teamName: batName, opponentName: bowlName,
              runs: sum.runs, wickets: sum.wickets, legalBalls: sum.legalBalls,
              overs: sum.overs, runRate: sum.legalBalls ? sum.runs / (sum.legalBalls / 6) : null,
              sixes: innSixes, fours: innFours, endReason: st.endReason || null,
              fromSummary: false });
            teamTotals.push(total);
            if (st.endReason !== 'target') lowestTotals.push(total);
          }
          if (batIn && innSixes > 0) {
            teamSixes.push(Object.assign({}, base, {
              teamKey: batKey, teamName: batName, opponentName: bowlName,
              sixes: innSixes, fours: innFours, runs: sum.runs, wickets: sum.wickets,
              overs: sum.overs }));
          }

          var marks = fastestMarks(st);
          Object.keys(st.batting).forEach(function (pid) {
            if (!batIn) return;
            var b = st.batting[pid];
            if (!b.batted) return;
            var entry = Object.assign({}, base, {
              key: playerKeyOf(pid), name: playerNameOf(pid),
              teamKey: batKey, teamName: batName, opponentName: bowlName,
              runs: b.runs, balls: b.balls, out: !!b.out,
              fours: b.fours, sixes: b.sixes,
              sr: b.balls ? b.runs * 100 / b.balls : null });
            scoresList.push(entry);
            if (b.sixes > 0) sixesInnings.push(entry);
            if (b.fours > 0) foursInnings.push(entry);
            var mk = marks[pid] || {};
            if (mk.ballsTo50 != null) {
              counts.fifties++;
              fifties.push(Object.assign({}, entry, { ballsToMark: mk.ballsTo50, runsAtMark: mk.runsAt50, mark: 50 }));
            }
            if (mk.ballsTo100 != null) {
              counts.hundreds++;
              hundreds.push(Object.assign({}, entry, { ballsToMark: mk.ballsTo100, runsAtMark: mk.runsAt100, mark: 100 }));
            }
            var agg = overall[entry.key] || (overall[entry.key] = {
              key: entry.key, name: entry.name, teamName: batName, teamKey: batKey,
              sixes: 0, fours: 0, runs: 0, inns: 0, matchesSet: {} });
            agg.name = entry.name; agg.teamName = batName; agg.teamKey = batKey;
            agg.sixes += b.sixes; agg.fours += b.fours; agg.runs += b.runs; agg.inns++;
            agg.matchesSet[m.id] = true;
          });

          Object.keys(st.bowling).forEach(function (pid) {
            if (!bowlIn) return;
            var bw = st.bowling[pid];
            var bowled = (inn.balls || []).some(function (x) { return x && x.bowlerId === pid; });
            if (!bowled) return;
            if (bw.wickets >= 5) counts.fiveFors++;
            bowlingList.push(Object.assign({}, base, {
              key: playerKeyOf(pid), name: playerNameOf(pid),
              teamKey: bowlKey, teamName: bowlName, opponentName: batName,
              wickets: bw.wickets, runs: bw.runs, legalBalls: bw.legalBalls,
              overs: Scoring.oversString(bw.legalBalls), maidens: bw.maidens,
              econ: bw.legalBalls ? bw.runs / (bw.legalBalls / 6) : null }));
          });
        });
      });
    });

    // Player search narrows the player lists (team records are
    // unaffected). Applied before ranking so holders reflect it.
    if (filter.playerQuery) {
      var pq = filter.playerQuery;
      function playerMatches(e) { return normalizeName(e.name).indexOf(pq) !== -1; }
      scoresList = scoresList.filter(playerMatches);
      bowlingList = bowlingList.filter(playerMatches);
      fifties = fifties.filter(playerMatches);
      hundreds = hundreds.filter(playerMatches);
      sixesInnings = sixesInnings.filter(playerMatches);
      foursInnings = foursInnings.filter(playerMatches);
      Object.keys(overall).forEach(function (k) {
        if (normalizeName(overall[k].name).indexOf(pq) === -1) delete overall[k];
      });
      // Headline counts describe the filtered set too.
      counts.fifties = fifties.length;
      counts.hundreds = hundreds.length;
      counts.fiveFors = bowlingList.filter(function (e) { return e.wickets >= 5; }).length;
    }

    teamTotals.sort(function (a, b) {
      if (b.runs !== a.runs) return b.runs - a.runs;
      if (a.wickets !== b.wickets) return a.wickets - b.wickets;
      if (a.legalBalls !== b.legalBalls) return a.legalBalls - b.legalBalls;
      return earliestFirst(a, b);
    });
    lowestTotals.sort(function (a, b) {
      if (a.runs !== b.runs) return a.runs - b.runs;
      if (b.wickets !== a.wickets) return b.wickets - a.wickets;
      if (a.legalBalls !== b.legalBalls) return a.legalBalls - b.legalBalls;
      return earliestFirst(a, b);
    });
    scoresList.sort(function (a, b) {
      if (b.runs !== a.runs) return b.runs - a.runs;
      if (a.balls !== b.balls) return a.balls - b.balls;
      if (a.out !== b.out) return a.out ? 1 : -1;
      return earliestFirst(a, b);
    });
    bowlingList.sort(function (a, b) {
      if (b.wickets !== a.wickets) return b.wickets - a.wickets;
      if (a.runs !== b.runs) return a.runs - b.runs;
      if (a.legalBalls !== b.legalBalls) return a.legalBalls - b.legalBalls;
      return earliestFirst(a, b);
    });
    function byBallsToMark(a, b) {
      if (a.ballsToMark !== b.ballsToMark) return a.ballsToMark - b.ballsToMark;
      if (b.runs !== a.runs) return b.runs - a.runs;
      return earliestFirst(a, b);
    }
    fifties.sort(byBallsToMark);
    hundreds.sort(byBallsToMark);
    sixesInnings.sort(function (a, b) {
      if (b.sixes !== a.sixes) return b.sixes - a.sixes;
      if (b.runs !== a.runs) return b.runs - a.runs;
      if (a.balls !== b.balls) return a.balls - b.balls;
      return earliestFirst(a, b);
    });
    foursInnings.sort(function (a, b) {
      if (b.fours !== a.fours) return b.fours - a.fours;
      if (b.runs !== a.runs) return b.runs - a.runs;
      if (a.balls !== b.balls) return a.balls - b.balls;
      return earliestFirst(a, b);
    });
    teamSixes.sort(function (a, b) {
      if (b.sixes !== a.sixes) return b.sixes - a.sixes;
      if (b.runs !== a.runs) return b.runs - a.runs;
      return earliestFirst(a, b);
    });
    var sixesOverall = Object.keys(overall).map(function (k) {
      var a = overall[k];
      a.matches = Object.keys(a.matchesSet).length;
      delete a.matchesSet;
      return a;
    }).filter(function (a) { return a.sixes > 0; }).sort(function (a, b) {
      if (b.sixes !== a.sixes) return b.sixes - a.sixes;
      if (a.inns !== b.inns) return a.inns - b.inns;
      if (b.runs !== a.runs) return b.runs - a.runs;
      return String(a.name).localeCompare(String(b.name));
    });

    function top(list) { return list.slice(0, LIST_LIMIT); }
    var lists = { teamTotals: top(teamTotals), lowestTeamTotals: top(lowestTotals),
      individualScores: top(scoresList), bowlingFigures: top(bowlingList),
      fastestFifties: top(fifties), fastestHundreds: top(hundreds),
      sixesInnings: top(sixesInnings), foursInnings: top(foursInnings),
      teamSixes: top(teamSixes), sixesOverall: top(sixesOverall) };
    function holder(list) { return list.length ? list[0] : null; }
    var holders = { highestTeamTotal: holder(lists.teamTotals),
      lowestTeamTotal: holder(lists.lowestTeamTotals),
      highestScore: holder(lists.individualScores),
      bestBowling: holder(lists.bowlingFigures),
      fastestFifty: holder(lists.fastestFifties),
      fastestHundred: holder(lists.fastestHundreds),
      mostSixesInnings: holder(lists.sixesInnings),
      mostFoursInnings: holder(lists.foursInnings),
      mostTeamSixes: holder(lists.teamSixes),
      mostSixesOverall: holder(lists.sixesOverall) };
    counts.inningsCounted = inningsCounted;
    return { holders: holders, lists: lists, counts: counts,
      completedMatches: completedMatches, totalMatches: totalMatches, filter: filter };
  }

  function normalizeFilter(f) {
    f = f || {};
    return {
      sourceId: f.sourceId ? String(f.sourceId) : null,
      teamKey: f.teamKey ? String(f.teamKey) : null,
      playerQuery: f.playerQuery ? normalizeName(f.playerQuery) : null
    };
  }
  function filterActive(f) {
    f = normalizeFilter(f);
    return !!(f.sourceId || f.teamKey || f.playerQuery);
  }
  // Team choices for the filter UI: every team (by normalized
  // name) appearing in the sources, sorted by display name.
  function teamOptions(sources) {
    var byKey = {};
    (sources || []).forEach(function (source) {
      var tournament = (source && source.tournament) || {};
      (tournament.teams || []).forEach(function (t) {
        var key = normalizeName(t.name);
        if (key && !byKey[key]) byKey[key] = { key: key, name: displayVariant(t.name) };
      });
    });
    return Object.keys(byKey).map(function (k) { return byKey[k]; })
      .sort(function (a, b) { return a.name.localeCompare(b.name); });
  }

  // One tournament's record book (Stats-tab card).
  function tournamentRecords(tournament, matches, scoresByMatchId, ctx) {
    tournament = tournament || {};
    ctx = Object.assign({}, ctx || {});
    // The source filter belongs to the all-time page; a single
    // tournament's book is already scoped to its source.
    if (ctx.filter) ctx.filter = Object.assign({}, ctx.filter, { sourceId: null });
    return computeRecords(
      [{ id: tournament.id || '', name: tournament.name || '', tournament: tournament, matches: matches || [] }],
      scoresByMatchId, ctx);
  }

  var CATEGORY_GROUPS = [
    { id: 'all', title: 'All categories' },
    { id: 'batting', title: 'Batting' },
    { id: 'bowling', title: 'Bowling' },
    { id: 'team', title: 'Team' }
  ];
  var CATEGORIES = [
    { id: 'highestTeamTotal', list: 'teamTotals', icon: 'stadium', title: 'Highest team total', kind: 'team', group: 'team' },
    { id: 'highestScore', list: 'individualScores', icon: 'bat', title: 'Highest individual score', kind: 'player', group: 'batting' },
    { id: 'bestBowling', list: 'bowlingFigures', icon: 'target', title: 'Best bowling figures', kind: 'player', group: 'bowling' },
    { id: 'fastestFifty', list: 'fastestFifties', icon: 'bolt', title: 'Fastest fifty', kind: 'player', group: 'batting' },
    { id: 'fastestHundred', list: 'fastestHundreds', icon: 'hundred', title: 'Fastest hundred', kind: 'player', group: 'batting' },
    { id: 'mostSixesInnings', list: 'sixesInnings', icon: 'rocket', title: 'Most sixes in an innings', kind: 'player', group: 'batting' },
    { id: 'mostSixesOverall', list: 'sixesOverall', icon: 'crown', title: 'Most sixes overall', kind: 'overall', group: 'batting' },
    { id: 'mostFoursInnings', list: 'foursInnings', icon: 'target', title: 'Most fours in an innings', kind: 'player', group: 'batting' },
    { id: 'mostTeamSixes', list: 'teamSixes', icon: 'burst', title: 'Most sixes by a team in an innings', kind: 'team', group: 'team' },
    { id: 'lowestTeamTotal', list: 'lowestTeamTotals', icon: 'chartDown', title: 'Lowest completed total', kind: 'team', group: 'team' }
  ];

  function categoryById(id) {
    return CATEGORIES.filter(function (c) { return c.id === id; })[0] || null;
  }
  // The headline figure for an entry, e.g. "210/6", "87*", "5/23", "50 off 18".
  function figureOf(categoryId, e) {
    if (!e) return '—';
    switch (categoryId) {
      case 'highestTeamTotal': case 'lowestTeamTotal':
        return e.runs + '/' + e.wickets + ' (' + e.overs + ' ov)';
      case 'highestScore': return e.runs + (e.out ? '' : '*') + ' off ' + e.balls;
      case 'bestBowling': return e.wickets + '/' + e.runs + ' (' + e.overs + ' ov)';
      case 'fastestFifty': return '50 off ' + e.ballsToMark + ' balls';
      case 'fastestHundred': return '100 off ' + e.ballsToMark + ' balls';
      case 'mostSixesInnings': return e.sixes + ' sixes (' + e.runs + ' off ' + e.balls + ')';
      case 'mostFoursInnings': return e.fours + ' fours (' + e.runs + ' off ' + e.balls + ')';
      case 'mostTeamSixes': return e.sixes + ' sixes (' + e.runs + '/' + e.wickets + ')';
      case 'mostSixesOverall': return e.sixes + ' sixes in ' + e.inns + ' innings';
      default: return '—';
    }
  }
  function holderNameOf(categoryId, e) {
    if (!e) return '—';
    var cat = categoryById(categoryId);
    return cat && cat.kind === 'team' ? e.teamName : e.name;
  }
  // Records a player currently holds (for profile badges).
  function recordsForPlayer(records, playerKey) {
    var out = [];
    if (!records || !playerKey) return out;
    CATEGORIES.forEach(function (cat) {
      if (cat.kind === 'team') return;
      var h = records.holders[cat.id];
      if (h && h.key === playerKey) {
        out.push({ category: cat.id, title: cat.title, icon: cat.icon,
          figure: figureOf(cat.id, h), matchId: h.matchId || null,
          date: h.date || '', tournamentName: h.tournamentName || '' });
      }
    });
    return out;
  }

  var IDENTITY_NOTE = 'Records combine every tournament (and standalone matches) you can view. ' +
    'Players and teams are matched across tournaments by name — spelling, spacing and ' +
    'capitalisation aside — so keep names spelled the same way in every tournament and the ' +
    'record book adds up.';
  var RULES_NOTE = 'Only completed matches count, and super-over balls never count. Team totals ' +
    'count innings that actually ended; the lowest-total list excludes successful chases. ' +
    'Equal figures break by the better supporting figure, then by the earliest date — the ' +
    'first to reach a mark holds the record until someone beats it outright.';

  var api = { computeRecords: computeRecords, tournamentRecords: tournamentRecords,
    fastestMarks: fastestMarks, normalizeName: normalizeName,
    normalizeFilter: normalizeFilter, filterActive: filterActive,
    teamOptions: teamOptions,
    recordsForPlayer: recordsForPlayer, figureOf: figureOf,
    holderNameOf: holderNameOf, categoryById: categoryById,
    CATEGORIES: CATEGORIES, CATEGORY_GROUPS: CATEGORY_GROUPS, LIST_LIMIT: LIST_LIMIT,
    IDENTITY_NOTE: IDENTITY_NOTE, RULES_NOTE: RULES_NOTE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Records = api;
})(typeof window !== 'undefined' ? window : globalThis);
