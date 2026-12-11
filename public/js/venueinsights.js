/*
 * venueinsights.js — Venue insights (FR-STA-39…41).
 *
 * Pure module (no DOM): loadable in the browser
 * (window.VenueInsights) and in Node (module.exports), following
 * the tossinsights.js / records.js pattern. Everything derives
 * from stored match records and replayed ball events — no new
 * stored data, no external service — so existing matches fill
 * the venue cards immediately.
 *
 * VENUE IDENTITY. A match's venue is match.venue (free text set
 * on the match form / fixture generator). Venues group by
 * normalized key — trimmed, inner whitespace collapsed, case
 * folded, exactly like career name keys and Scheduling's
 * normVenue — so "Main  Ground", "main ground" and " Main
 * Ground " are one venue. The display name is the most frequent
 * written variant (ties: the earliest seen). Matches with an
 * empty or missing venue never join a venue card; they are
 * counted in the coverage note ("based on N of M completed
 * matches with a venue recorded"). Venue names are user-entered
 * and are never translated.
 *
 * SCOPE. Completed matches only, regulation innings only (super
 * overs never count, like every other stat). A match is
 * DECISIVE when its result is a win — a super-over decider
 * counts as a win for the super-over winner — and splits into
 * won-batting-first vs won-chasing by the team that batted
 * first (battingFirstTeamId, falling back to the first
 * regulation innings). Ties and no-results are counted
 * separately and never enter a win-percentage denominator.
 * Percentages always travel with their counts; a venue with
 * fewer than three decisive matches leads with counts under a
 * small-sample note (the tossinsights rule).
 *
 * FIGURES PER VENUE. Matches played with decisive/tied/
 * no-result counts; average first-innings total (completed
 * first innings) and average second-innings total (ended
 * second innings); the highest team total; the lowest
 * completed total with successful chases excluded (an innings
 * ended by reaching its target is not a collapse — the
 * records.js rule); the highest successful chase (by target
 * chased); and top performers — most runs, most wickets, best
 * batting score, best bowling figures — with players matched
 * by normalized name (orphan ids never merge across sources,
 * the career rule). When no scorecard is loaded, the stored
 * result.innings summaries still feed totals, averages and
 * splits; performer figures need the ball-by-ball record.
 *
 * ORDER. Venues sort by matches played descending, then by
 * display name — deterministic for identical input.
 */
(function (global) {
  'use strict';

  var Scoring = (typeof module !== 'undefined' && module.exports)
    ? require('./scoring.js') : global.Scoring;
  var Settings = (typeof module !== 'undefined' && module.exports)
    ? require('./settings.js') : global.Settings;

  var SMALL_SAMPLE_DECISIVE = 3;
  var HINT_MIN_MATCHES = 2;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function normalizeVenue(v) {
    return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().toLowerCase();
  }
  function displayVariant(v) {
    return String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  }
  function normalizeName(name) {
    return String(name == null ? '' : name).replace(/\s+/g, ' ').trim().toLowerCase();
  }
  function orphanKey(sourceId, id) { return 'id:' + sourceId + ':' + id; }
  function pctOf(n, d) { return d > 0 ? n * 100 / d : null; }
  function fmt1(n) { return n == null ? '—' : Number(n).toFixed(1); }
  function matchOrder(a, b) {
    return String(a.date || '').localeCompare(String(b.date || '')) ||
      String(a.createdAt || '').localeCompare(String(b.createdAt || '')) ||
      String(a.id).localeCompare(String(b.id));
  }
  function earliestFirst(a, b) {
    return String(a.date || '').localeCompare(String(b.date || '')) ||
      String(a.matchId).localeCompare(String(b.matchId)) ||
      String(a.name || a.teamName || '').localeCompare(String(b.name || b.teamName || ''));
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
   * Regulation innings lines for one match, with the replayed
   * state attached when a score is present (for performer
   * figures), else from the stored result.innings summaries.
   * Each line: { teamId, bowlingTeamId, runs, wickets,
   * legalBalls, overs, oversQuota, maxWickets, target, revised,
   * ended, endReason, hasBalls, state|null }.
   */
  function inningsLines(match, score, settings, playerNames) {
    var lines = [];
    if (score && score.innings && score.innings.length) {
      score.innings.forEach(function (inn) {
        if (Scoring.isSuperOverInnings(inn)) return;
        var st = inningsState(inn, settings, playerNames);
        var sum = Scoring.summary(st);
        lines.push({ teamId: inn.battingTeamId, bowlingTeamId: inn.bowlingTeamId,
          runs: sum.runs, wickets: sum.wickets, legalBalls: sum.legalBalls,
          overs: sum.overs, oversQuota: sum.oversQuota, maxWickets: sum.maxWickets,
          target: inn.target == null ? sum.target : inn.target,
          revised: !!inn.revisedTarget || !!sum.revisedTarget,
          ended: !!st.inningsEnded, endReason: st.endReason || null,
          hasBalls: (inn.balls || []).length > 0, state: st, meta: inn });
      });
    } else if (match.result && match.result.innings) {
      match.result.innings.forEach(function (inn) {
        lines.push({ teamId: inn.teamId,
          bowlingTeamId: inn.teamId === match.teamAId ? match.teamBId : match.teamAId,
          runs: inn.runs || 0, wickets: inn.wickets || 0,
          legalBalls: inn.legalBalls || 0,
          overs: Scoring.oversString(inn.legalBalls || 0),
          oversQuota: inn.oversQuota == null ? null : inn.oversQuota,
          maxWickets: inn.maxWickets == null ? 10 : inn.maxWickets,
          target: inn.target == null ? null : inn.target,
          revised: !!inn.revisedTarget,
          ended: match.status === 'completed' && match.result.type !== 'nr',
          endReason: null, hasBalls: (inn.legalBalls || 0) > 0,
          state: null, meta: null });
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

  function newVenue(key) {
    return { key: key, name: '', variants: {}, variantOrder: [],
      matches: 0, decisive: 0, ties: 0, nrs: 0,
      batFirstWins: 0, chaseWins: 0,
      batFirstWinPct: null, chaseWinPct: null, smallSample: false,
      firstInningsCount: 0, avgFirstInnings: null,
      secondInningsCount: 0, avgSecondInnings: null,
      highestTotal: null, lowestTotal: null, highestChase: null,
      topRuns: null, topWickets: null, bestScore: null, bestBowling: null,
      matchIds: [],
      _firstTotal: 0, _secondTotal: 0, _batAgg: {}, _bowlAgg: {} };
  }

  /*
   * computeVenueInsights(sources, scoresByMatchId, ctx) -> {
   *   venues: [per-venue figures, matches desc then name],
   *   completedMatches, withVenue, withoutVenue }
   * sources: [{ id, name, tournament, matches }] — the career /
   * records source shape, so the all-time view aggregates every
   * visible tournament plus standalone matches.
   */
  function computeVenueInsights(sources, scoresByMatchId, ctx) {
    ctx = ctx || {};
    scoresByMatchId = scoresByMatchId || {};
    var byKey = {};
    var completedMatches = 0, withVenue = 0, withoutVenue = 0;

    (sources || []).forEach(function (source) {
      var tournament = (source && source.tournament) || {};
      var sourceId = source && source.id != null ? String(source.id) : '';
      var sourceName = (source && source.name) || tournament.name || sourceId;
      var playerNames = {}, teamNames = {}, knownPlayer = {}, knownTeam = {};
      (tournament.players || []).forEach(function (pl) { playerNames[pl.id] = pl.name; knownPlayer[pl.id] = true; });
      (tournament.teams || []).forEach(function (t) { teamNames[t.id] = t.name; knownTeam[t.id] = true; });
      function teamNameOf(tid) { return knownTeam[tid] ? displayVariant(teamNames[tid]) : String(tid); }
      function playerKeyOf(pid) { return knownPlayer[pid] ? normalizeName(playerNames[pid]) : orphanKey(sourceId, pid); }
      function playerNameOf(pid) { return knownPlayer[pid] ? displayVariant(playerNames[pid]) : String(pid); }

      var matches = ((source && source.matches) || [])
        .filter(function (m) { return m && m.teamAId && m.teamBId && m.teamAId !== m.teamBId; })
        .slice().sort(matchOrder);

      matches.forEach(function (m) {
        if (m.status !== 'completed') return;
        completedMatches++;
        var vkey = normalizeVenue(m.venue);
        if (!vkey) { withoutVenue++; return; }
        withVenue++;
        var v = byKey[vkey] || (byKey[vkey] = newVenue(vkey));
        var variant = displayVariant(m.venue);
        if (!v.variants[variant]) { v.variants[variant] = 0; v.variantOrder.push(variant); }
        v.variants[variant]++;
        v.matches++;
        v.matchIds.push(m.id);

        var settings = effectiveSettings(m, ctx, tournament);
        var score = scoresByMatchId[m.id] || null;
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
        var target = second && second.target != null ? second.target
          : (first ? first.runs + 1 : null);

        if (winner && batFirst) {
          v.decisive++;
          if (winner === batFirst) v.batFirstWins++; else v.chaseWins++;
        } else if (winner) {
          v.decisive++;
        } else if (result.type === 'tie') v.ties++;
        else v.nrs++;

        // Averages: completed first innings (the tossinsights
        // rule) and ended second innings.
        var firstComplete = first && first.hasBalls &&
          (winner || result.type === 'tie' || first.ended ||
            (first.oversQuota != null && first.legalBalls >= first.oversQuota * 6) ||
            first.wickets >= first.maxWickets);
        if (firstComplete) { v.firstInningsCount++; v._firstTotal += first.runs; }
        var secondComplete = second && second.hasBalls &&
          (second.ended || winner || result.type === 'tie');
        if (secondComplete) { v.secondInningsCount++; v._secondTotal += second.runs; }

        // Team totals: ended innings only; the lowest-total
        // figure excludes successful chases (records.js rule).
        lines.forEach(function (l) {
          var ended = l.state ? l.ended
            : (m.status === 'completed' && result.type !== 'nr' && l.hasBalls);
          if (!ended) return;
          var entry = { runs: l.runs, wickets: l.wickets, legalBalls: l.legalBalls,
            overs: l.overs, teamId: l.teamId, teamName: teamNameOf(l.teamId),
            opponentName: teamNameOf(l.bowlingTeamId),
            matchId: m.id, date: m.date || '', tournamentName: sourceName,
            label: m.label || '' };
          var hc = v.highestTotal;
          if (!hc || entry.runs > hc.runs ||
              (entry.runs === hc.runs && (entry.wickets < hc.wickets ||
                (entry.wickets === hc.wickets && earliestFirst(entry, hc) < 0)))) {
            v.highestTotal = entry;
          }
          var successfulChase = l.state
            ? l.endReason === 'target'
            : (!!winner && !isSuperOverWin && second === l && winner === l.teamId);
          if (!successfulChase) {
            var lc = v.lowestTotal;
            if (!lc || entry.runs < lc.runs ||
                (entry.runs === lc.runs && (entry.wickets > lc.wickets ||
                  (entry.wickets === lc.wickets && earliestFirst(entry, lc) < 0)))) {
              v.lowestTotal = entry;
            }
          }
        });

        // Highest successful chase (super-over deciders excluded:
        // the regulation chase did not reach its target).
        if (winner && batFirst && winner !== batFirst && !isSuperOverWin && second && target != null) {
          var chase = { target: target, runs: second.runs, wickets: second.wickets,
            legalBalls: second.legalBalls, overs: second.overs,
            teamId: winner, teamName: teamNameOf(winner),
            opponentName: teamNameOf(batFirst),
            matchId: m.id, date: m.date || '', tournamentName: sourceName,
            label: m.label || '' };
          var cur = v.highestChase;
          if (!cur || chase.target > cur.target ||
              (chase.target === cur.target && (chase.wickets < cur.wickets ||
                (chase.wickets === cur.wickets && earliestFirst(chase, cur) < 0)))) {
            v.highestChase = chase;
          }
        }

        // Performers (ball-by-ball record required).
        lines.forEach(function (l) {
          if (!l.state) return;
          var batName = teamNameOf(l.teamId), bowlName = teamNameOf(l.bowlingTeamId);
          Object.keys(l.state.batting).forEach(function (pid) {
            var b = l.state.batting[pid];
            if (!b.batted) return;
            var key = playerKeyOf(pid), name = playerNameOf(pid);
            var agg = v._batAgg[key] || (v._batAgg[key] = {
              key: key, name: name, teamName: batName, runs: 0, inns: 0, matchesSet: {} });
            agg.name = name; agg.teamName = batName;
            agg.runs += b.runs; agg.inns++; agg.matchesSet[m.id] = true;
            var cand = { key: key, name: name, teamName: batName, opponentName: bowlName,
              runs: b.runs, balls: b.balls, out: !!b.out,
              matchId: m.id, date: m.date || '', tournamentName: sourceName, label: m.label || '' };
            var bs = v.bestScore;
            if (!bs || cand.runs > bs.runs ||
                (cand.runs === bs.runs && (cand.balls < bs.balls ||
                  (cand.balls === bs.balls && ((cand.out !== bs.out && !cand.out) ||
                    (cand.out === bs.out && earliestFirst(cand, bs) < 0)))))) {
              v.bestScore = cand;
            }
          });
          Object.keys(l.state.bowling).forEach(function (pid) {
            var bw = l.state.bowling[pid];
            var bowled = (l.meta.balls || []).some(function (x) { return x && x.bowlerId === pid; });
            if (!bowled) return;
            var key = playerKeyOf(pid), name = playerNameOf(pid);
            var agg = v._bowlAgg[key] || (v._bowlAgg[key] = {
              key: key, name: name, teamName: bowlName, wickets: 0, runs: 0, inns: 0, matchesSet: {} });
            agg.name = name; agg.teamName = bowlName;
            agg.wickets += bw.wickets; agg.runs += bw.runs; agg.inns++; agg.matchesSet[m.id] = true;
            var cand = { key: key, name: name, teamName: bowlName, opponentName: batName,
              wickets: bw.wickets, runs: bw.runs, legalBalls: bw.legalBalls,
              overs: Scoring.oversString(bw.legalBalls),
              matchId: m.id, date: m.date || '', tournamentName: sourceName, label: m.label || '' };
            var bb = v.bestBowling;
            if (!bb || cand.wickets > bb.wickets ||
                (cand.wickets === bb.wickets && (cand.runs < bb.runs ||
                  (cand.runs === bb.runs && (cand.legalBalls < bb.legalBalls ||
                    (cand.legalBalls === bb.legalBalls && earliestFirst(cand, bb) < 0)))))) {
              v.bestBowling = cand;
            }
          });
        });
      });
    });

    var venues = Object.keys(byKey).map(function (k) {
      var v = byKey[k];
      // Display name: most frequent variant, earliest on ties.
      var best = v.variantOrder[0] || k;
      v.variantOrder.forEach(function (variant) {
        if (v.variants[variant] > v.variants[best]) best = variant;
      });
      v.name = best;
      delete v.variants; delete v.variantOrder;
      v.batFirstWinPct = pctOf(v.batFirstWins, v.decisive);
      v.chaseWinPct = pctOf(v.chaseWins, v.decisive);
      v.smallSample = v.decisive < SMALL_SAMPLE_DECISIVE;
      v.avgFirstInnings = v.firstInningsCount ? v._firstTotal / v.firstInningsCount : null;
      v.avgSecondInnings = v.secondInningsCount ? v._secondTotal / v.secondInningsCount : null;
      delete v._firstTotal; delete v._secondTotal;
      var batAgg = Object.keys(v._batAgg).map(function (key) {
        var a = v._batAgg[key]; a.matches = Object.keys(a.matchesSet).length; delete a.matchesSet; return a;
      }).sort(function (a, b) {
        if (b.runs !== a.runs) return b.runs - a.runs;
        if (a.inns !== b.inns) return a.inns - b.inns;
        return String(a.name).localeCompare(String(b.name));
      });
      v.topRuns = batAgg.length ? batAgg[0] : null;
      var bowlAgg = Object.keys(v._bowlAgg).map(function (key) {
        var a = v._bowlAgg[key]; a.matches = Object.keys(a.matchesSet).length; delete a.matchesSet; return a;
      }).sort(function (a, b) {
        if (b.wickets !== a.wickets) return b.wickets - a.wickets;
        if (a.runs !== b.runs) return a.runs - b.runs;
        if (a.inns !== b.inns) return a.inns - b.inns;
        return String(a.name).localeCompare(String(b.name));
      });
      v.topWickets = bowlAgg.length ? bowlAgg[0] : null;
      delete v._batAgg; delete v._bowlAgg;
      return v;
    }).sort(function (a, b) {
      if (b.matches !== a.matches) return b.matches - a.matches;
      return String(a.name).localeCompare(String(b.name)) ||
        String(a.key).localeCompare(String(b.key));
    });

    return { venues: venues, completedMatches: completedMatches,
      withVenue: withVenue, withoutVenue: withoutVenue };
  }

  // One tournament's venues (Stats-tab card).
  function tournamentVenueInsights(tournament, matches, scoresByMatchId, ctx) {
    tournament = tournament || {};
    return computeVenueInsights(
      [{ id: tournament.id || '', name: tournament.name || '', tournament: tournament, matches: matches || [] }],
      scoresByMatchId, ctx);
  }

  function findVenue(result, rawVenue) {
    var key = normalizeVenue(rawVenue);
    if (!key || !result || !result.venues) return null;
    for (var i = 0; i < result.venues.length; i++) {
      if (result.venues[i].key === key) return result.venues[i];
    }
    return null;
  }

  /* ---------------- HTML ---------------- */

  var FALLBACK = {
    'venue.title': 'Venue insights',
    'venue.matches': 'Matches',
    'venue.decisive': 'Decisive',
    'venue.tied': 'Tied',
    'venue.noResult': 'No result',
    'venue.batFirst': 'Batting first',
    'venue.chasing': 'Chasing',
    'venue.batFirstWins': 'Won batting first',
    'venue.chaseWins': 'Won chasing',
    'venue.smallSample': 'Small sample — fewer than 3 decisive matches here, so counts lead and percentages follow.',
    'venue.avgFirst': 'Average 1st innings',
    'venue.avgSecond': 'Average 2nd innings',
    'venue.highestTotal': 'Highest team total',
    'venue.lowestTotal': 'Lowest completed total',
    'venue.highestChase': 'Highest successful chase',
    'venue.topPerformers': 'Top performers here',
    'venue.mostRuns': 'Most runs',
    'venue.mostWickets': 'Most wickets',
    'venue.bestScore': 'Best batting score',
    'venue.bestBowling': 'Best bowling figures',
    'venue.coverage': 'Venue figures are based on {n} of {m} completed matches with a venue recorded.',
    'venue.methodNote': 'Venues are grouped by name — spelling case and extra spaces aside — so keep a ground spelled the same way and its figures add up. Ties and no-results never count in win percentages; a super-over decider counts as a win. The lowest total excludes successful chases. Super-over balls never count in performer figures.',
    'venue.totalLine': '{team} {runs}/{wkts} ({overs} ov) vs {opp}',
    'venue.chased': '{team} chased {target} ({runs}/{wkts} in {overs} ov) vs {opp}',
    'venue.runsLine': '{runs} runs in {inns} innings',
    'venue.wicketsLine': '{wkts} wickets in {inns} innings',
    'venue.scoreLine': '{score} off {balls} vs {opp}',
    'venue.bowlingLine': '{wkts}/{runs} ({overs} ov) vs {opp}',
    'venue.hint': 'At this venue: avg 1st innings {avg} · chase wins {chase}',
    'venue.empty': 'Venue insights appear after the first completed match with a venue recorded.'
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
   * venuesHTML(result, opts) — venue cards for the Stats tab
   * (tournament scope) and the Records page (all-time scope).
   * opts: { t(key, vars), num(value), titleFor(matchId),
   *   playerLink(key, name) -> html }.
   * '' when no venue has a completed match.
   */
  function venuesHTML(result, opts) {
    opts = opts || {};
    if (!result || !result.venues || !result.venues.length) return '';
    var T = translator(opts);
    var num = opts.num || function (v) { return String(v == null ? '' : v); };
    var titleFor = opts.titleFor || function () { return 'Match'; };
    var playerLink = opts.playerLink || function (key, name) { return esc(name); };
    function pct(n, d) {
      var p = pctOf(n, d);
      return p == null ? '—' : num(Math.round(p)) + '% (' + num(n) + '/' + num(d) + ')';
    }
    function splitStrong(n, d, small) {
      return small ? num(n) + '/' + num(d) + ' (' + pct(n, d) + ')' : pct(n, d);
    }
    function matchLink(id) {
      return '<a href="#/match/' + esc(id) + '">' + esc(titleFor(id)) + '</a>';
    }
    function totalLine(e) {
      return esc(T('venue.totalLine', { team: e.teamName, runs: num(e.runs),
        wkts: num(e.wickets), overs: num(e.overs), opp: e.opponentName }));
    }

    var html = result.venues.map(function (v) {
      var bfPct = v.batFirstWinPct == null ? 0 : v.batFirstWinPct;
      var chPct = v.chaseWinPct == null ? 0 : v.chaseWinPct;
      var s = '<div class="venue-card"><div class="venue-head">' +
        '<h4 class="venue-name">' + esc(v.name) + '</h4>' +
        '<span class="venue-matches">' + num(v.matches) + ' ' + esc(T('venue.matches')) + '</span></div>';
      s += '<div class="toss-split" role="img" aria-label="' +
        esc(T('venue.batFirstWins')) + ' ' + esc(pct(v.batFirstWins, v.decisive)) + ', ' +
        esc(T('venue.chaseWins')) + ' ' + esc(pct(v.chaseWins, v.decisive)) + '">' +
        '<div class="toss-split-bat" style="width:' + bfPct.toFixed(1) + '%"></div>' +
        '<div class="toss-split-chase" style="width:' + chPct.toFixed(1) + '%"></div></div>';
      s += '<div class="toss-split-labels">' +
        '<span><span class="toss-swatch toss-swatch-bat"></span>' + esc(T('venue.batFirst')) +
        ' <strong>' + splitStrong(v.batFirstWins, v.decisive, v.smallSample) + '</strong></span>' +
        '<span><span class="toss-swatch toss-swatch-chase"></span>' + esc(T('venue.chasing')) +
        ' <strong>' + splitStrong(v.chaseWins, v.decisive, v.smallSample) + '</strong></span></div>';
      s += '<p class="small muted">' + esc(T('venue.decisive')) + ': ' + num(v.decisive) +
        ' · ' + esc(T('venue.tied')) + ': ' + num(v.ties) +
        ' · ' + esc(T('venue.noResult')) + ': ' + num(v.nrs) + '</p>';
      if (v.smallSample) {
        s += '<p class="small toss-small-note">' + esc(T('venue.smallSample')) + '</p>';
      }
      s += '<div class="toss-env-grid">' +
        '<div class="toss-env"><span class="toss-env-label">' + esc(T('venue.avgFirst')) + '</span>' +
        '<span class="toss-env-value">' + num(fmt1(v.avgFirstInnings)) + '</span></div>' +
        '<div class="toss-env"><span class="toss-env-label">' + esc(T('venue.avgSecond')) + '</span>' +
        '<span class="toss-env-value">' + num(fmt1(v.avgSecondInnings)) + '</span></div></div>';
      if (v.highestTotal) {
        s += '<p><strong>' + esc(T('venue.highestTotal')) + ':</strong> ' + totalLine(v.highestTotal) +
          ' — ' + matchLink(v.highestTotal.matchId) + '</p>';
      }
      if (v.lowestTotal) {
        s += '<p><strong>' + esc(T('venue.lowestTotal')) + ':</strong> ' + totalLine(v.lowestTotal) +
          ' — ' + matchLink(v.lowestTotal.matchId) + '</p>';
      }
      if (v.highestChase) {
        var hc = v.highestChase;
        s += '<p><strong>' + esc(T('venue.highestChase')) + ':</strong> ' +
          esc(T('venue.chased', { team: hc.teamName, target: num(hc.target),
            runs: num(hc.runs), wkts: num(hc.wickets), overs: num(hc.overs), opp: hc.opponentName })) +
          ' — ' + matchLink(hc.matchId) + '</p>';
      }
      var perf = [];
      if (v.topRuns) {
        perf.push('<li><strong>' + esc(T('venue.mostRuns')) + ':</strong> ' +
          playerLink(v.topRuns.key, v.topRuns.name) + ' — ' +
          esc(T('venue.runsLine', { runs: num(v.topRuns.runs), inns: num(v.topRuns.inns) })) + '</li>');
      }
      if (v.topWickets) {
        perf.push('<li><strong>' + esc(T('venue.mostWickets')) + ':</strong> ' +
          playerLink(v.topWickets.key, v.topWickets.name) + ' — ' +
          esc(T('venue.wicketsLine', { wkts: num(v.topWickets.wickets), inns: num(v.topWickets.inns) })) + '</li>');
      }
      if (v.bestScore) {
        var bs = v.bestScore;
        perf.push('<li><strong>' + esc(T('venue.bestScore')) + ':</strong> ' +
          playerLink(bs.key, bs.name) + ' — ' +
          esc(T('venue.scoreLine', { score: num(bs.runs) + (bs.out ? '' : '*'),
            balls: num(bs.balls), opp: bs.opponentName })) +
          ' — ' + matchLink(bs.matchId) + '</li>');
      }
      if (v.bestBowling) {
        var bb = v.bestBowling;
        perf.push('<li><strong>' + esc(T('venue.bestBowling')) + ':</strong> ' +
          playerLink(bb.key, bb.name) + ' — ' +
          esc(T('venue.bowlingLine', { wkts: num(bb.wickets), runs: num(bb.runs),
            overs: num(bb.overs), opp: bb.opponentName })) +
          ' — ' + matchLink(bb.matchId) + '</li>');
      }
      if (perf.length) {
        s += '<h5 class="venue-perf-title">' + esc(T('venue.topPerformers')) + '</h5>' +
          '<ul class="venue-perf">' + perf.join('') + '</ul>';
      }
      s += '</div>';
      return s;
    }).join('');

    html = '<div class="venue-grid">' + html + '</div>' +
      '<p class="small muted">' +
      esc(T('venue.coverage', { n: num(result.withVenue), m: num(result.completedMatches) })) + ' ' +
      esc(T('venue.methodNote')) + '</p>';
    return html;
  }

  /*
   * Match-page hint: "At this venue: avg 1st innings X · chase
   * wins Y%" when the venue has at least HINT_MIN_MATCHES
   * completed matches in the supplied (all-time) result.
   * Returns '' otherwise. opts like venuesHTML.
   */
  function hintHTML(result, rawVenue, opts) {
    opts = opts || {};
    var v = findVenue(result, rawVenue);
    if (!v || v.matches < HINT_MIN_MATCHES) return '';
    var T = translator(opts);
    var num = opts.num || function (x) { return String(x == null ? '' : x); };
    var p = pctOf(v.chaseWins, v.decisive);
    var chase = p == null ? '—' : num(Math.round(p)) + '% (' + num(v.chaseWins) + '/' + num(v.decisive) + ')';
    return esc(T('venue.hint', { avg: num(fmt1(v.avgFirstInnings)), chase: chase }));
  }

  var api = {
    SMALL_SAMPLE_DECISIVE: SMALL_SAMPLE_DECISIVE,
    HINT_MIN_MATCHES: HINT_MIN_MATCHES,
    computeVenueInsights: computeVenueInsights,
    tournamentVenueInsights: tournamentVenueInsights,
    findVenue: findVenue, hintHTML: hintHTML, venuesHTML: venuesHTML,
    normalizeVenue: normalizeVenue, pctOf: pctOf
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.VenueInsights = api;
})(typeof window !== 'undefined' ? window : globalThis);
