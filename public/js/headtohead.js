/*
 * headtohead.js — Head-to-head records between two teams: past
 * meetings, wins/ties/no-results, current streak, team aggregates
 * (runs, average score, highest/lowest totals, wickets taken) and
 * the top performers in the rivalry (most runs, most wickets, most
 * Man of the Match awards, best batting and bowling performances).
 *
 * Pure module (no DOM): loadable in the browser (window.HeadToHead)
 * and in Node (module.exports). Derived innings state comes from
 * replaying ball events through Scoring.replay(), exactly like
 * js/stats.js and js/career.js. No new stored data — existing
 * matches build rivalries immediately.
 *
 * TEAM IDENTITY
 * Teams are per-tournament records (each tournament has its own team
 * ids), so a team is keyed by its NAME, normalized: trimmed, inner
 * whitespace collapsed, case folded — the same rule js/career.js
 * uses for players. "Alpha", " alpha " and "ALPHA" are one team
 * across tournaments (and standalone matches); "Alpha A" is another.
 * A team id that is not in its tournament's team list (orphan data)
 * never merges across sources — it is keyed by source + id. Player
 * identity inside a rivalry follows the career rule too, so top
 * performers link straight to their career profiles.
 *
 * Only completed matches count toward wins and performer stats
 * (super-over innings excluded, like all player stats; a super-over
 * decider still counts as a win for its winner via result.type).
 * Live and upcoming meetings are listed separately so the page can
 * show what is on now and what is next.
 *
 * Input: computeHeadToHead(sources, scoresByMatchId, ctx)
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
  function keyForTeamName(name) { return normalizeName(name); }
  function keyForPlayerName(name) { return normalizeName(name); }
  function orphanKey(sourceId, id) { return 'id:' + sourceId + ':' + id; }
  function isOrphanKey(key) { return String(key || '').indexOf('id:') === 0; }
  function pairKey(keyA, keyB) {
    return keyA < keyB ? keyA + '|' + keyB : keyB + '|' + keyA;
  }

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

  function blankSide() {
    return { played: 0, wins: 0, losses: 0, ties: 0, nrs: 0,
      innings: 0, runs: 0, wicketsLost: 0, ballsFaced: 0, fours: 0, sixes: 0,
      wicketsTaken: 0, runsConceded: 0, ballsBowled: 0,
      highest: null, lowest: null, avgScore: null, runRate: null, winPct: null };
  }
  function blankPerformer(key, name, teamKey) {
    return { key: key, name: name, teamKey: teamKey, mat: 0,
      batInns: 0, no: 0, runs: 0, balls: 0, hs: 0, hsNotOut: false,
      fours: 0, sixes: 0, hundreds: 0, fifties: 0,
      bowlInns: 0, legalBalls: 0, maidens: 0, runsConceded: 0, wkts: 0,
      bbiWkts: -1, bbiRuns: 0, catches: 0, stumpings: 0, runouts: 0,
      moms: 0, momPoints: 0 };
  }

  /*
   * computeHeadToHead(sources, scoresByMatchId, ctx) -> {
   *   teams: [{ key, name, nameVariants, tournaments:[names],
   *             record:{P,W,L,T,NR} }] sorted by name,
   *   pairs: [{ key, aKey, bKey, aName, bName, played, aWins, bWins,
   *             ties, nrs, meetings:[...] (completed, newest first),
   *             otherMeetings:[...] (live/upcoming, soonest first),
   *             stats:{<teamKey>: side}, performers:[...],
   *             bestBatting, bestBowling, lastMeeting, nextMeeting,
   *             liveMeeting, streak:{teamKey,count}|null, summary }],
   *   completedMatches, totalMatches, teamCount }
   * Meeting: { matchId, sourceId, tournamentName, date, label, status,
   *   resultType, winnerKey, resultText, scores:{<teamKey>:
   *   {runs,wickets,overs,legalBalls}}, mom:{key,name,teamKey,points}|null }
   */
  function computeHeadToHead(sources, scoresByMatchId, ctx) {
    ctx = ctx || {};
    scoresByMatchId = scoresByMatchId || {};
    var teams = {};   // key -> record
    var pairs = {};   // pairKey -> record
    var order = 0;
    var completedMatches = 0, totalMatches = 0;

    function teamRecord(key, variant, sourceName) {
      if (!teams[key]) {
        teams[key] = { key: key, name: variant || key, variants: {},
          tournaments: {}, record: { P: 0, W: 0, L: 0, T: 0, NR: 0 } };
      }
      var t = teams[key];
      if (variant) {
        if (!t.variants[variant]) t.variants[variant] = { count: 0, lastOrder: 0 };
        t.variants[variant].count++; t.variants[variant].lastOrder = order;
      }
      if (sourceName) t.tournaments[sourceName] = true;
      return t;
    }
    function pairRecord(keyA, keyB) {
      var pk = pairKey(keyA, keyB);
      if (!pairs[pk]) {
        var aKey = keyA < keyB ? keyA : keyB;
        var bKey = keyA < keyB ? keyB : keyA;
        var stats = {}; stats[aKey] = blankSide(); stats[bKey] = blankSide();
        pairs[pk] = { key: pk, aKey: aKey, bKey: bKey, played: 0,
          aWins: 0, bWins: 0, ties: 0, nrs: 0, meetings: [], otherMeetings: [],
          stats: stats, performers: {}, bestBatting: null, bestBowling: null };
      }
      return pairs[pk];
    }
    function performer(pair, pkey, name, teamKey) {
      var pk = pkey + '|' + teamKey;
      if (!pair.performers[pk]) pair.performers[pk] = blankPerformer(pkey, name, teamKey);
      return pair.performers[pk];
    }

    (sources || []).forEach(function (source) {
      var tournament = (source && source.tournament) || {};
      var sourceId = source && source.id != null ? String(source.id) : '';
      var sourceName = (source && source.name) || tournament.name || sourceId;
      var playerNames = {}, teamNames = {}, playerTeam = {}, knownPlayer = {}, knownTeam = {};
      (tournament.players || []).forEach(function (pl) {
        playerNames[pl.id] = pl.name; playerTeam[pl.id] = pl.teamId; knownPlayer[pl.id] = true;
      });
      (tournament.teams || []).forEach(function (t) { teamNames[t.id] = t.name; knownTeam[t.id] = true; });
      function teamKeyOf(tid) {
        return knownTeam[tid] ? keyForTeamName(teamNames[tid]) : orphanKey(sourceId, tid);
      }
      function teamVariantOf(tid) {
        return knownTeam[tid] ? displayVariant(teamNames[tid]) : String(tid);
      }
      function playerKeyOf(pid) {
        return knownPlayer[pid] ? keyForPlayerName(playerNames[pid]) : orphanKey(sourceId, pid);
      }
      function playerVariantOf(pid) {
        return knownPlayer[pid] ? displayVariant(playerNames[pid]) : String(pid);
      }
      (tournament.teams || []).forEach(function (t) {
        teamRecord(keyForTeamName(t.name), displayVariant(t.name), sourceName);
      });

      var matches = ((source && source.matches) || [])
        .filter(function (m) { return m && m.teamAId && m.teamBId && m.teamAId !== m.teamBId; })
        .slice().sort(matchOrder);
      totalMatches += matches.length;

      matches.forEach(function (m) {
        order++;
        var keyA = teamKeyOf(m.teamAId), keyB = teamKeyOf(m.teamBId);
        if (keyA === keyB) return; // same normalized name both sides: not a rivalry
        teamRecord(keyA, teamVariantOf(m.teamAId), sourceName);
        teamRecord(keyB, teamVariantOf(m.teamBId), sourceName);
        var pair = pairRecord(keyA, keyB);
        var settings = effectiveSettings(m, ctx, tournament);
        var score = scoresByMatchId[m.id] || null;

        var meeting = { matchId: m.id, id: m.id, createdAt: m.createdAt || '',
          sourceId: sourceId, tournamentName: sourceName,
          date: m.date || '', label: m.label || '', status: m.status || '',
          resultType: null, winnerKey: null, resultText: '', scores: {}, mom: null };

        // Innings scores: replayed regulation innings when a score is
        // present, else the stored result.innings summaries.
        var inningsLines = []; // {teamKey, runs, wickets, legalBalls, ended, state|null}
        if (score && score.innings && score.innings.length) {
          score.innings.forEach(function (inn) {
            if (Scoring.isSuperOverInnings(inn)) return;
            var st = inningsState(m, inn, settings, playerNames);
            var sum = Scoring.summary(st);
            inningsLines.push({ teamKey: teamKeyOf(inn.battingTeamId),
              bowlTeamKey: teamKeyOf(inn.bowlingTeamId),
              runs: sum.runs, wickets: sum.wickets, legalBalls: sum.legalBalls,
              ended: !!st.inningsEnded, state: st, inn: inn });
          });
        } else if (m.result && m.result.innings) {
          m.result.innings.forEach(function (inn) {
            inningsLines.push({ teamKey: teamKeyOf(inn.teamId),
              bowlTeamKey: inn.teamId === m.teamAId ? keyB : keyA,
              runs: inn.runs || 0, wickets: inn.wickets || 0,
              legalBalls: inn.legalBalls || 0,
              ended: m.status === 'completed' && m.result.type !== 'nr',
              state: null, inn: null });
          });
        }
        inningsLines.forEach(function (line) {
          meeting.scores[line.teamKey] = { runs: line.runs, wickets: line.wickets,
            overs: Scoring.oversString(line.legalBalls), legalBalls: line.legalBalls };
        });

        if (m.status !== 'completed') {
          pair.otherMeetings.push(meeting);
          return;
        }
        completedMatches++;
        pair.played++;
        var r = m.result || { type: 'nr', winnerTeamId: null, text: 'No result' };
        meeting.resultType = r.type || 'nr';
        meeting.resultText = r.text || (meeting.resultType === 'nr' ? 'No result' : '');
        if (r.type === 'win' && r.winnerTeamId) meeting.winnerKey = teamKeyOf(r.winnerTeamId);

        var sideA = pair.stats[pair.aKey], sideB = pair.stats[pair.bKey];
        sideA.played++; sideB.played++;
        teams[pair.aKey].record.P++; teams[pair.bKey].record.P++;
        if (meeting.resultType === 'win' && meeting.winnerKey) {
          var winnerIsA = meeting.winnerKey === pair.aKey;
          if (winnerIsA) { pair.aWins++; sideA.wins++; sideB.losses++; }
          else { pair.bWins++; sideB.wins++; sideA.losses++; }
          teams[meeting.winnerKey].record.W++;
          teams[winnerIsA ? pair.bKey : pair.aKey].record.L++;
        } else if (meeting.resultType === 'tie') {
          pair.ties++; sideA.ties++; sideB.ties++;
          teams[pair.aKey].record.T++; teams[pair.bKey].record.T++;
        } else {
          pair.nrs++; sideA.nrs++; sideB.nrs++;
          teams[pair.aKey].record.NR++; teams[pair.bKey].record.NR++;
        }

        inningsLines.forEach(function (line) {
          var bat = pair.stats[line.teamKey], bowl = pair.stats[line.bowlTeamKey];
          if (!bat || !bowl) return;
          bat.innings++; bat.runs += line.runs; bat.wicketsLost += line.wickets;
          bat.ballsFaced += line.legalBalls;
          bowl.wicketsTaken += line.wickets; bowl.runsConceded += line.runs;
          bowl.ballsBowled += line.legalBalls;
          if (line.ended) {
            var total = { runs: line.runs, wickets: line.wickets,
              overs: Scoring.oversString(line.legalBalls),
              matchId: m.id, date: m.date || '', tournamentName: sourceName };
            if (!bat.highest || line.runs > bat.highest.runs) bat.highest = total;
            if (!bat.lowest || line.runs < bat.lowest.runs) bat.lowest = total;
          }
        });

        // Performers: appearances from the playing XIs, then the
        // batting / bowling / fielding lines from replayed innings.
        var appeared = {};
        function appear(pid, teamKey) {
          var pkey = playerKeyOf(pid);
          var pk = pkey + '|' + teamKey;
          if (!appeared[pk]) {
            appeared[pk] = true;
            performer(pair, pkey, playerVariantOf(pid), teamKey).mat++;
          }
          return performer(pair, pkey, playerVariantOf(pid), teamKey);
        }
        [m.teamAId, m.teamBId].forEach(function (tid) {
          ((m.playingXI || {})[tid] || []).forEach(function (pid) { appear(pid, teamKeyOf(tid)); });
        });

        if (r.mom && r.mom.playerId) {
          var momPid = r.mom.playerId;
          var momTeamId = playerTeam[momPid] ||
            (((m.playingXI || {})[m.teamAId] || []).indexOf(momPid) !== -1 ? m.teamAId : m.teamBId);
          var momKey = teamKeyOf(momTeamId);
          var mp = appear(momPid, momKey);
          mp.moms++; mp.momPoints += r.mom.points || 0;
          meeting.mom = { key: playerKeyOf(momPid), name: playerVariantOf(momPid),
            teamKey: momKey, points: r.mom.points || 0 };
        }

        inningsLines.forEach(function (line) {
          if (!line.state) return;
          var st = line.state;
          var batSide = pair.stats[line.teamKey];
          Object.keys(st.batting).forEach(function (pid) {
            var b = st.batting[pid];
            if (!b.batted) return;
            var p = appear(pid, line.teamKey);
            p.batInns++; p.runs += b.runs; p.balls += b.balls;
            p.fours += b.fours; p.sixes += b.sixes;
            if (batSide) { batSide.fours += b.fours; batSide.sixes += b.sixes; }
            if (!b.out) p.no++;
            if (b.runs > p.hs || (b.runs === p.hs && !b.out && !p.hsNotOut)) { p.hs = b.runs; p.hsNotOut = !b.out; }
            if (b.runs >= 100) p.hundreds++; else if (b.runs >= 50) p.fifties++;
            var best = pair.bestBatting;
            if (!best || b.runs > best.runs ||
                (b.runs === best.runs && (b.balls < best.balls ||
                  (b.balls === best.balls && !b.out && best.out)))) {
              pair.bestBatting = { key: playerKeyOf(pid), name: playerVariantOf(pid),
                teamKey: line.teamKey, runs: b.runs, balls: b.balls, out: !!b.out,
                fours: b.fours, sixes: b.sixes, matchId: m.id,
                date: m.date || '', tournamentName: sourceName };
            }
          });
          Object.keys(st.bowling).forEach(function (pid) {
            var bw = st.bowling[pid];
            var ballsBowled = (line.inn.balls || []).filter(function (x) { return x.bowlerId === pid; }).length;
            if (!ballsBowled) return;
            var p = appear(pid, line.bowlTeamKey);
            p.bowlInns++; p.legalBalls += bw.legalBalls; p.maidens += bw.maidens;
            p.runsConceded += bw.runs; p.wkts += bw.wickets;
            if (bw.wickets > p.bbiWkts || (bw.wickets === p.bbiWkts && bw.runs < p.bbiRuns)) {
              p.bbiWkts = bw.wickets; p.bbiRuns = bw.runs;
            }
            var best = pair.bestBowling;
            if (!best || bw.wickets > best.wickets ||
                (bw.wickets === best.wickets && bw.runs < best.runs)) {
              pair.bestBowling = { key: playerKeyOf(pid), name: playerVariantOf(pid),
                teamKey: line.bowlTeamKey, wickets: bw.wickets, runs: bw.runs,
                overs: Scoring.oversString(bw.legalBalls), legalBalls: bw.legalBalls,
                matchId: m.id, date: m.date || '', tournamentName: sourceName };
            }
          });
          (line.inn.balls || []).forEach(function (ball) {
            if (!ball.wicket || !ball.wicket.fielderId) return;
            var type = ball.wicket.type;
            if (type !== 'caught' && type !== 'stumped' && type !== 'runout') return;
            var p = appear(ball.wicket.fielderId, line.bowlTeamKey);
            if (type === 'caught') p.catches++;
            else if (type === 'stumped') p.stumpings++;
            else p.runouts++;
          });
        });

        pair.meetings.push(meeting);
      });
    });

    // Finish teams: display names + tournament lists.
    var teamList = Object.keys(teams).map(function (key) {
      var t = teams[key];
      var best = null;
      Object.keys(t.variants).forEach(function (v) {
        var s = t.variants[v];
        if (!best || s.count > best.count || (s.count === best.count && s.lastOrder > best.lastOrder)) {
          best = { name: v, count: s.count, lastOrder: s.lastOrder };
        }
      });
      t.name = best ? best.name : key;
      t.nameVariants = Object.keys(t.variants).sort();
      t.tournaments = Object.keys(t.tournaments).sort();
      delete t.variants;
      return t;
    }).sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
    var nameOf = {};
    teamList.forEach(function (t) { nameOf[t.key] = t.name; });

    // Finish pairs: ordering, derived figures, streak, summary.
    var pairList = Object.keys(pairs).map(function (pk) {
      var pair = pairs[pk];
      pair.aName = nameOf[pair.aKey] || pair.aKey;
      pair.bName = nameOf[pair.bKey] || pair.bKey;
      pair.meetings.sort(function (a, b) { return matchOrder(b, a); }); // newest first
      pair.otherMeetings.sort(matchOrder); // soonest first
      pair.lastMeeting = pair.meetings.length ? pair.meetings[0] : null;
      pair.liveMeeting = pair.otherMeetings.filter(function (x) { return x.status === 'live'; })[0] || null;
      pair.nextMeeting = pair.otherMeetings.filter(function (x) { return x.status === 'upcoming'; })[0] || null;
      [pair.aKey, pair.bKey].forEach(function (k) {
        var s = pair.stats[k];
        s.avgScore = s.innings ? s.runs / s.innings : null;
        s.runRate = s.ballsFaced ? s.runs / (s.ballsFaced / 6) : null;
        s.winPct = s.played ? s.wins * 100 / s.played : null;
      });
      pair.performers = Object.keys(pair.performers).map(function (k) {
        var p = pair.performers[k];
        p.name = p.name; // variant already display form
        p.teamName = nameOf[p.teamKey] || p.teamKey;
        var dismissals = p.batInns - p.no;
        p.ave = dismissals > 0 ? p.runs / dismissals : null;
        p.sr = p.balls > 0 ? p.runs * 100 / p.balls : null;
        p.overs = Scoring.oversString(p.legalBalls);
        p.bbi = p.bbiWkts >= 0 ? (p.bbiWkts + '/' + p.bbiRuns) : null;
        p.bowlAve = p.wkts > 0 ? p.runsConceded / p.wkts : null;
        p.econ = p.legalBalls > 0 ? p.runsConceded / (p.legalBalls / 6) : null;
        p.fielding = p.catches + p.stumpings + p.runouts;
        return p;
      });
      if (pair.bestBatting) pair.bestBatting.teamName = nameOf[pair.bestBatting.teamKey] || pair.bestBatting.teamKey;
      if (pair.bestBowling) pair.bestBowling.teamName = nameOf[pair.bestBowling.teamKey] || pair.bestBowling.teamKey;
      pair.streak = streakOf(pair);
      pair.summary = summaryLine(pair);
      return pair;
    }).sort(function (a, b) {
      if (b.played !== a.played) return b.played - a.played;
      var at = a.played + a.otherMeetings.length, bt = b.played + b.otherMeetings.length;
      if (bt !== at) return bt - at;
      return String(a.aName).localeCompare(String(b.aName)) ||
        String(a.bName).localeCompare(String(b.bName));
    });

    return { teams: teamList, pairs: pairList,
      completedMatches: completedMatches, totalMatches: totalMatches,
      teamCount: teamList.length };
  }

  // Current winning streak: consecutive wins by one team counting
  // back from the latest completed meeting. A tie or no-result as
  // the latest meeting means no streak.
  function streakOf(pair) {
    if (!pair.meetings.length) return null;
    var latest = pair.meetings[0];
    if (latest.resultType !== 'win' || !latest.winnerKey) return null;
    var count = 0;
    for (var i = 0; i < pair.meetings.length; i++) {
      var mt = pair.meetings[i];
      if (mt.resultType === 'win' && mt.winnerKey === latest.winnerKey) count++;
      else break;
    }
    return { teamKey: latest.winnerKey, count: count };
  }

  // "Alpha lead 3–1" / "Level at 2–2" / "Alpha lead 2–1, 1 tied".
  function summaryLine(pair) {
    if (!pair.played) return 'No completed meetings yet';
    var base;
    if (pair.aWins > pair.bWins) base = pair.aName + ' lead ' + pair.aWins + '–' + pair.bWins;
    else if (pair.bWins > pair.aWins) base = pair.bName + ' lead ' + pair.bWins + '–' + pair.aWins;
    else if (pair.aWins > 0) base = 'Level at ' + pair.aWins + '–' + pair.bWins;
    else base = 'No decisive result yet';
    var extras = [];
    if (pair.ties) extras.push(pair.ties + ' tied');
    if (pair.nrs) extras.push(pair.nrs + ' no result' + (pair.nrs === 1 ? '' : 's'));
    return extras.length ? base + ', ' + extras.join(', ') : base;
  }

  function findPair(pairs, keyA, keyB) {
    if (!keyA || !keyB || keyA === keyB) return null;
    var pk = pairKey(keyA, keyB);
    return (pairs || []).filter(function (p) { return p.key === pk; })[0] || null;
  }
  function findTeam(teams, key) {
    return (teams || []).filter(function (t) { return t.key === key; })[0] || null;
  }
  function pairsForTeam(pairs, key) {
    return (pairs || []).filter(function (p) { return p.aKey === key || p.bKey === key; });
  }
  function battingLeaders(pair, limit) {
    var rows = (pair.performers || []).filter(function (p) { return p.batInns > 0; })
      .slice().sort(function (a, b) {
        if (b.runs !== a.runs) return b.runs - a.runs;
        if (b.hs !== a.hs) return b.hs - a.hs;
        var av = a.ave == null ? -1 : a.ave, bv = b.ave == null ? -1 : b.ave;
        if (bv !== av) return bv - av;
        return String(a.name).localeCompare(String(b.name));
      });
    return limit ? rows.slice(0, limit) : rows;
  }
  function bowlingLeaders(pair, limit) {
    var rows = (pair.performers || []).filter(function (p) { return p.bowlInns > 0; })
      .slice().sort(function (a, b) {
        if (b.wkts !== a.wkts) return b.wkts - a.wkts;
        var av = a.bowlAve == null ? Infinity : a.bowlAve, bv = b.bowlAve == null ? Infinity : b.bowlAve;
        if (av !== bv) return av - bv;
        var ae = a.econ == null ? Infinity : a.econ, be = b.econ == null ? Infinity : b.econ;
        if (ae !== be) return ae - be;
        return String(a.name).localeCompare(String(b.name));
      });
    return limit ? rows.slice(0, limit) : rows;
  }
  function momLeaders(pair, limit) {
    var rows = (pair.performers || []).filter(function (p) { return p.moms > 0; })
      .slice().sort(function (a, b) {
        if (b.moms !== a.moms) return b.moms - a.moms;
        if (b.momPoints !== a.momPoints) return b.momPoints - a.momPoints;
        return String(a.name).localeCompare(String(b.name));
      });
    return limit ? rows.slice(0, limit) : rows;
  }

  var IDENTITY_NOTE = 'Teams are matched across tournaments (and standalone matches) by name — ' +
    'spelling, spacing and capitalisation aside — so keep a team\u2019s name spelled the same way ' +
    'in every tournament and its head-to-head record adds up. Only tournaments you can view count.';

  var api = { computeHeadToHead: computeHeadToHead, normalizeName: normalizeName,
    keyForTeamName: keyForTeamName, keyForPlayerName: keyForPlayerName,
    orphanKey: orphanKey, isOrphanKey: isOrphanKey, pairKey: pairKey,
    findPair: findPair, findTeam: findTeam, pairsForTeam: pairsForTeam,
    battingLeaders: battingLeaders, bowlingLeaders: bowlingLeaders,
    momLeaders: momLeaders, summaryLine: summaryLine, streakOf: streakOf,
    IDENTITY_NOTE: IDENTITY_NOTE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.HeadToHead = api;
})(typeof window !== 'undefined' ? window : globalThis);
