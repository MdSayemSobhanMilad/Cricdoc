/*
 * dismissals.js — Dismissal analysis (FR-STA-45…47).
 *
 * Pure module (no DOM): loadable in the browser
 * (window.Dismissals) and in Node (module.exports), following
 * the venueinsights.js / tossinsights.js pattern. Everything
 * derives from replayed ball events — no new stored data, no
 * external service — so existing matches fill the cards
 * immediately.
 *
 * WHAT COUNTS. A dismissal is a batter recorded out in a
 * regulation innings of a COMPLETED match (super-over balls
 * never count, like every other stat). The mode is the final
 * dismissalType on the replayed batting card — bowled, caught,
 * lbw, runout, stumped or hitwicket (anything else, e.g. a
 * legacy record with no type, lands in "other"). Retired hurt
 * is NOT a dismissal: those events are counted separately
 * from the ball log (a batter who retires, returns and is
 * later out counts once, under the final mode, plus one
 * retired-hurt event). Bowler-credited modes are bowled,
 * caught, lbw, stumped and hitwicket — exactly
 * Scoring.BOWLER_WICKET_TYPES; run-outs credit no bowler.
 * A caught dismissal whose fielder is the bowler is also
 * tallied as caught & bowled.
 *
 * FIGURES. Overall: dismissals by mode with shares, the
 * average score (and balls faced) of batters dismissed each
 * way, bowler-credited vs run-out split, dismissals by
 * batting-position band (1–2, 3–5, 6–8, 9+) and by innings
 * (first vs second). Per batter: innings, not-outs,
 * dismissals by mode, ducks, average score when out, and the
 * main mode — flagged dominant at 3+ dismissals with a 50%+
 * share. Per batting team: dismissals by mode, run-out share
 * and bowler-credited share. Per bowler: wickets by mode and
 * caught-&-bowled count. Per fielder: catches, stumpings and
 * run-out involvements. Players and teams match across
 * sources by normalized name (orphan ids never merge, the
 * career rule). Percentages always travel with their counts.
 */
(function (global) {
  'use strict';

  var Scoring = (typeof module !== 'undefined' && module.exports)
    ? require('./scoring.js') : global.Scoring;
  var Settings = (typeof module !== 'undefined' && module.exports)
    ? require('./settings.js') : global.Settings;

  var TYPES = ['bowled', 'caught', 'lbw', 'runout', 'stumped', 'hitwicket', 'other'];
  var BOWLER_TYPES = ['bowled', 'caught', 'lbw', 'stumped', 'hitwicket'];
  var DOMINANT_MIN_DISMISSALS = 3;
  var DOMINANT_MIN_SHARE = 50;
  var POSITION_BANDS = [
    { id: 'openers', min: 1, max: 2 },
    { id: 'topMiddle', min: 3, max: 5 },
    { id: 'lowerMiddle', min: 6, max: 8 },
    { id: 'tail', min: 9, max: Infinity }
  ];

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function normalizeName(name) {
    return String(name == null ? '' : name).replace(/\s+/g, ' ').trim().toLowerCase();
  }
  function displayVariant(v) {
    return String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  }
  function orphanKey(sourceId, id) { return 'id:' + sourceId + ':' + id; }
  function pctOf(n, d) { return d > 0 ? n * 100 / d : null; }
  function fmt1(n) { return n == null ? '—' : Number(n).toFixed(1); }
  function matchOrder(a, b) {
    return String(a.date || '').localeCompare(String(b.date || '')) ||
      String(a.createdAt || '').localeCompare(String(b.createdAt || '')) ||
      String(a.id).localeCompare(String(b.id));
  }
  function emptyByType() {
    var o = {};
    TYPES.forEach(function (t) { o[t] = 0; });
    return o;
  }
  function modeOf(raw) {
    return TYPES.indexOf(raw) !== -1 && raw !== 'other' ? raw : 'other';
  }
  function mainMode(byType, total) {
    var best = null;
    TYPES.forEach(function (t) {
      if (!byType[t]) return;
      if (!best || byType[t] > byType[best]) best = t;
    });
    if (!best) return null;
    var share = pctOf(byType[best], total);
    return { type: best, count: byType[best], share: share,
      dominant: total >= DOMINANT_MIN_DISMISSALS && share >= DOMINANT_MIN_SHARE };
  }
  function sharesOf(byType, total) {
    var o = {};
    TYPES.forEach(function (t) { o[t] = pctOf(byType[t], total); });
    return o;
  }
  function bowlerCreditedOf(byType) {
    var n = 0;
    BOWLER_TYPES.forEach(function (t) { n += byType[t] || 0; });
    return n;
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
   * computeDismissals(sources, scoresByMatchId, ctx) -> {
   *   completedMatches, totalDismissals, retiredHurt,
   *   byType, shares, bowlerCredited, bowlerCreditedShare,
   *   runoutShare, mainMode,
   *   typeDetail: [{type, count, share, avgScore, avgBalls}],
   *   byPositionBand: [{id, dismissals, share}],
   *   byInnings: {first:{dismissals,byType}, second:{...}},
   *   batters: [...], teams: [...], bowlers: [...], fielders: [...],
   *   neverDismissed }
   * sources: [{ id, name, tournament, matches }] — the career /
   * records source shape.
   */
  function computeDismissals(sources, scoresByMatchId, ctx) {
    ctx = ctx || {};
    scoresByMatchId = scoresByMatchId || {};
    var completedMatches = 0, totalDismissals = 0, retiredHurt = 0;
    var byType = emptyByType();
    var typeRuns = {}, typeBalls = {};
    TYPES.forEach(function (t) { typeRuns[t] = 0; typeBalls[t] = 0; });
    var bandCounts = {};
    POSITION_BANDS.forEach(function (b) { bandCounts[b.id] = 0; });
    var byInnings = { first: { dismissals: 0, byType: emptyByType() },
      second: { dismissals: 0, byType: emptyByType() } };
    var batters = {}, teams = {}, bowlers = {}, fielders = {};

    function batterAgg(key, name, teamName) {
      var a = batters[key] || (batters[key] = { key: key, name: name, teamName: teamName,
        inns: 0, notOuts: 0, dismissals: 0, ducks: 0, retiredHurt: 0,
        runsWhenOut: 0, ballsWhenOut: 0, byType: emptyByType() });
      a.name = name; if (teamName) a.teamName = teamName;
      return a;
    }
    function teamAgg(key, name) {
      var a = teams[key] || (teams[key] = { key: key, name: name,
        innings: 0, dismissals: 0, byType: emptyByType() });
      a.name = name;
      return a;
    }
    function bowlerAgg(key, name, teamName) {
      var a = bowlers[key] || (bowlers[key] = { key: key, name: name, teamName: teamName,
        wickets: 0, caughtAndBowled: 0, byType: emptyByType() });
      a.name = name; if (teamName) a.teamName = teamName;
      return a;
    }
    function fielderAgg(key, name, teamName) {
      var a = fielders[key] || (fielders[key] = { key: key, name: name, teamName: teamName,
        catches: 0, stumpings: 0, runouts: 0, total: 0 });
      a.name = name; if (teamName) a.teamName = teamName;
      return a;
    }

    (sources || []).forEach(function (source) {
      var tournament = (source && source.tournament) || {};
      var sourceId = source && source.id != null ? String(source.id) : '';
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

      matches.forEach(function (m) {
        if (m.status !== 'completed') return;
        var score = scoresByMatchId[m.id] || null;
        if (!score || !score.innings) return;
        completedMatches++;
        var settings = effectiveSettings(m, ctx, tournament);
        var regIndex = 0;
        score.innings.forEach(function (inn) {
          if (Scoring.isSuperOverInnings(inn)) return;
          var innSlot = regIndex === 0 ? 'first' : 'second';
          regIndex++;
          var st = inningsState(inn, settings, playerNames);
          var batTeamName = teamNameOf(inn.battingTeamId);
          var bowlTeamName = teamNameOf(inn.bowlingTeamId);
          var team = teamAgg(teamKeyOf(inn.battingTeamId), batTeamName);
          team.innings++;

          // Retired-hurt events come from the ball log (a batter
          // may retire, return, and be dismissed later).
          (inn.balls || []).forEach(function (ball) {
            if (!ball || !ball.wicket || ball.wicket.type !== 'retiredhurt') return;
            retiredHurt++;
            var outId = ball.wicket.outPlayerId ||
              (ball.wicket.outEnd === 'nonstriker' ? ball.nonStrikerId : ball.strikerId);
            if (outId) batterAgg(playerKeyOf(outId), playerNameOf(outId), batTeamName).retiredHurt++;
          });

          Object.keys(st.batting).forEach(function (pid) {
            var b = st.batting[pid];
            if (!b.batted) return;
            var agg = batterAgg(playerKeyOf(pid), playerNameOf(pid), batTeamName);
            agg.inns++;
            if (!b.out) { agg.notOuts++; return; }
            var mode = modeOf(b.dismissalType);
            agg.dismissals++;
            agg.byType[mode]++;
            agg.runsWhenOut += b.runs;
            agg.ballsWhenOut += b.balls;
            if (b.runs === 0) agg.ducks++;
            totalDismissals++;
            byType[mode]++;
            typeRuns[mode] += b.runs;
            typeBalls[mode] += b.balls;
            team.dismissals++;
            team.byType[mode]++;
            byInnings[innSlot].dismissals++;
            byInnings[innSlot].byType[mode]++;
            if (b.battingPos != null) {
              POSITION_BANDS.forEach(function (band) {
                if (b.battingPos >= band.min && b.battingPos <= band.max) bandCounts[band.id]++;
              });
            }
            if (BOWLER_TYPES.indexOf(mode) !== -1 && b.dismissalBowlerId) {
              var bw = bowlerAgg(playerKeyOf(b.dismissalBowlerId), playerNameOf(b.dismissalBowlerId), bowlTeamName);
              bw.wickets++;
              bw.byType[mode]++;
              if (mode === 'caught' && b.dismissalFielderId === b.dismissalBowlerId) bw.caughtAndBowled++;
            }
            if (b.dismissalFielderId && (mode === 'caught' || mode === 'stumped' || mode === 'runout')) {
              var f = fielderAgg(playerKeyOf(b.dismissalFielderId), playerNameOf(b.dismissalFielderId), bowlTeamName);
              if (mode === 'caught') f.catches++;
              else if (mode === 'stumped') f.stumpings++;
              else f.runouts++;
              f.total++;
            }
          });
        });
      });
    });

    var typeDetail = TYPES.map(function (t) {
      return { type: t, count: byType[t], share: pctOf(byType[t], totalDismissals),
        avgScore: byType[t] ? typeRuns[t] / byType[t] : null,
        avgBalls: byType[t] ? typeBalls[t] / byType[t] : null };
    }).filter(function (r) { return r.type !== 'other' || r.count > 0; })
      .sort(function (a, b) {
        if (b.count !== a.count) return b.count - a.count;
        return TYPES.indexOf(a.type) - TYPES.indexOf(b.type);
      });

    var bandTotal = POSITION_BANDS.reduce(function (s, b) { return s + bandCounts[b.id]; }, 0);
    var byPositionBand = POSITION_BANDS.map(function (b) {
      return { id: b.id, dismissals: bandCounts[b.id], share: pctOf(bandCounts[b.id], bandTotal) };
    });

    var batterRows = Object.keys(batters).map(function (k) {
      var a = batters[k];
      a.shares = sharesOf(a.byType, a.dismissals);
      a.mainMode = mainMode(a.byType, a.dismissals);
      a.bowlerCredited = bowlerCreditedOf(a.byType);
      a.avgScoreWhenOut = a.dismissals ? a.runsWhenOut / a.dismissals : null;
      a.avgBallsWhenOut = a.dismissals ? a.ballsWhenOut / a.dismissals : null;
      return a;
    }).sort(function (a, b) {
      if (b.dismissals !== a.dismissals) return b.dismissals - a.dismissals;
      if (b.inns !== a.inns) return b.inns - a.inns;
      return String(a.name).localeCompare(String(b.name));
    });

    var teamRows = Object.keys(teams).map(function (k) {
      var a = teams[k];
      a.shares = sharesOf(a.byType, a.dismissals);
      a.mainMode = mainMode(a.byType, a.dismissals);
      a.bowlerCredited = bowlerCreditedOf(a.byType);
      a.bowlerCreditedShare = pctOf(a.bowlerCredited, a.dismissals);
      a.runoutShare = pctOf(a.byType.runout, a.dismissals);
      a.dismissalsPerInnings = a.innings ? a.dismissals / a.innings : null;
      return a;
    }).sort(function (a, b) {
      if (b.dismissals !== a.dismissals) return b.dismissals - a.dismissals;
      return String(a.name).localeCompare(String(b.name));
    });

    var bowlerRows = Object.keys(bowlers).map(function (k) {
      var a = bowlers[k];
      a.shares = sharesOf(a.byType, a.wickets);
      a.mainMode = mainMode(a.byType, a.wickets);
      return a;
    }).sort(function (a, b) {
      if (b.wickets !== a.wickets) return b.wickets - a.wickets;
      return String(a.name).localeCompare(String(b.name));
    });

    var fielderRows = Object.keys(fielders).map(function (k) { return fielders[k]; })
      .sort(function (a, b) {
        if (b.total !== a.total) return b.total - a.total;
        return String(a.name).localeCompare(String(b.name));
      });

    var credited = bowlerCreditedOf(byType);
    return {
      completedMatches: completedMatches,
      totalDismissals: totalDismissals, retiredHurt: retiredHurt,
      byType: byType, shares: sharesOf(byType, totalDismissals),
      bowlerCredited: credited,
      bowlerCreditedShare: pctOf(credited, totalDismissals),
      runoutShare: pctOf(byType.runout, totalDismissals),
      mainMode: mainMode(byType, totalDismissals),
      typeDetail: typeDetail, byPositionBand: byPositionBand,
      byInnings: byInnings,
      batters: batterRows, teams: teamRows, bowlers: bowlerRows, fielders: fielderRows,
      neverDismissed: batterRows.filter(function (r) { return r.dismissals === 0; }).length
    };
  }

  // One tournament's dismissals (Stats-tab card).
  function tournamentDismissals(tournament, matches, scoresByMatchId, ctx) {
    tournament = tournament || {};
    return computeDismissals(
      [{ id: tournament.id || '', name: tournament.name || '', tournament: tournament, matches: matches || [] }],
      scoresByMatchId, ctx);
  }

  /*
   * Career dismissal profile for one player key (normalized
   * name or orphan id key): their batting dismissals, bowling
   * wicket modes and fielding involvements over all sources.
   * Returns null when the player has no recorded innings.
   */
  function playerDismissals(sources, scoresByMatchId, ctx, playerKey) {
    var all = computeDismissals(sources, scoresByMatchId, ctx);
    function find(rows) {
      for (var i = 0; i < rows.length; i++) if (rows[i].key === playerKey) return rows[i];
      return null;
    }
    var batting = find(all.batters);
    var bowling = find(all.bowlers);
    var fielding = find(all.fielders);
    if (!batting && !bowling) return null;
    return { key: playerKey, name: (batting || bowling).name,
      batting: batting, bowling: bowling, fielding: fielding,
      totalDismissals: all.totalDismissals };
  }

  /* ---------------- HTML ---------------- */

  var FALLBACK = {
    'dismissal.title': 'Dismissal analysis',
    'dismissal.total': 'Dismissals',
    'dismissal.mostCommon': 'Most common',
    'dismissal.bowlerCredited': 'Bowler-credited',
    'dismissal.runouts': 'Run-outs',
    'dismissal.retiredHurt': 'Retired hurt',
    'dismissal.mode': 'Mode',
    'dismissal.share': 'Share',
    'dismissal.avgScore': 'Avg score when out',
    'dismissal.avgBalls': 'Avg balls',
    'dismissal.byMode': 'How wickets fall',
    'dismissal.byTeam': 'Dismissals by batting team',
    'dismissal.byBatter': 'How each batter gets out',
    'dismissal.byBowler': 'How each bowler takes wickets',
    'dismissal.team': 'Team',
    'dismissal.inns': 'Inns',
    'dismissal.out': 'Out',
    'dismissal.mainMode': 'Main mode',
    'dismissal.dominant': 'dominant',
    'dismissal.perInnings': 'Per innings',
    'dismissal.bowler': 'Bowler',
    'dismissal.wickets': 'Wkts',
    'dismissal.caughtAndBowled': 'c & b',
    'dismissal.batter': 'Batter',
    'dismissal.ducks': 'Ducks',
    'dismissal.byPosition': 'Dismissals by batting position',
    'dismissal.byInnings': 'First vs second innings',
    'dismissal.firstInnings': '1st innings',
    'dismissal.secondInnings': '2nd innings',
    'dismissal.bandOpeners': 'Openers (1–2)',
    'dismissal.bandTopMiddle': 'Top / middle order (3–5)',
    'dismissal.bandLowerMiddle': 'Lower middle order (6–8)',
    'dismissal.bandTail': 'Tail (9+)',
    'dismissal.bowled': 'Bowled',
    'dismissal.caught': 'Caught',
    'dismissal.lbw': 'LBW',
    'dismissal.runout': 'Run out',
    'dismissal.stumped': 'Stumped',
    'dismissal.hitwicket': 'Hit wicket',
    'dismissal.other': 'Other',
    'dismissal.shortBowled': 'B',
    'dismissal.shortCaught': 'C',
    'dismissal.shortLbw': 'LBW',
    'dismissal.shortRunout': 'RO',
    'dismissal.shortStumped': 'St',
    'dismissal.shortHitwicket': 'HW',
    'dismissal.shortOther': 'Oth',
    'dismissal.modeLine': '{mode} — {n} of {total} ({pct})',
    'dismissal.neverDismissed': '{n} batter(s) are yet to be dismissed.',
    'dismissal.methodNote': 'Completed matches only; super-over balls never count. Retired hurt is not a dismissal and is counted separately. Bowler-credited modes are bowled, caught, LBW, stumped and hit wicket; run-outs credit no bowler. A main mode is flagged dominant at 3+ dismissals with at least half of them one way.',
    'dismissal.empty': 'Dismissal analysis appears after the first completed match with a wicket.',
    'dismissal.profileTitle': 'Dismissal profile',
    'dismissal.profileBatting': 'How they get out',
    'dismissal.profileBowling': 'How they take wickets',
    'dismissal.profileLine': 'Dismissed {n} time(s) in {inns} innings ({no} not out).',
    'dismissal.profileMain': 'Most often out {mode} — {n} of {total} dismissals ({pct}).',
    'dismissal.profileBowlLine': '{n} wicket(s) taken.',
    'dismissal.profileBowlMain': 'Most wickets {mode} — {n} of {total} ({pct}).',
    'dismissal.profileFielding': 'Fielding involvements: {c} catch(es), {s} stumping(s), {r} run-out(s).',
    'dismissal.profileNone': 'No dismissals or wickets recorded yet — the profile fills in as matches are scored.'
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
  function modeLabel(T, type) { return T('dismissal.' + type); }
  function modeShort(T, type) {
    return T('dismissal.short' + type.charAt(0).toUpperCase() + type.slice(1));
  }

  function shareBarHTML(byType, total, T, num) {
    if (!total) return '';
    var segs = '', legend = [];
    TYPES.forEach(function (t) {
      if (!byType[t]) return;
      var pct = byType[t] * 100 / total;
      segs += '<div class="dis-seg dis-seg-' + t + '" style="width:' + pct.toFixed(1) + '%"></div>';
      legend.push('<span><span class="dis-swatch dis-seg-' + t + '"></span>' +
        esc(modeLabel(T, t)) + ' <strong>' + num(Math.round(pct)) + '% (' +
        num(byType[t]) + '/' + num(total) + ')</strong></span>');
    });
    var aria = TYPES.filter(function (t) { return byType[t]; }).map(function (t) {
      return modeLabel(T, t) + ' ' + num(byType[t]);
    }).join(', ');
    return '<div class="dis-bar" role="img" aria-label="' + esc(aria) + '">' + segs + '</div>' +
      '<div class="dis-legend">' + legend.join('') + '</div>';
  }

  function modeCells(byType, num, includeOther) {
    var types = includeOther ? TYPES : BOWLER_TYPES.concat(['runout']);
    return types.map(function (t) {
      return '<td class="num">' + (byType[t] ? num(byType[t]) : '—') + '</td>';
    }).join('');
  }
  function modeHeads(T, includeOther) {
    var types = includeOther ? TYPES : BOWLER_TYPES.concat(['runout']);
    return types.map(function (t) {
      return '<th class="num" title="' + esc(modeLabel(T, t)) + '">' + esc(modeShort(T, t)) + '</th>';
    }).join('');
  }
  function mainModeCell(mm, T, num) {
    if (!mm) return '—';
    var s = esc(modeLabel(T, mm.type)) + ' ' + num(Math.round(mm.share)) + '%';
    if (mm.dominant) s += ' <span class="badge dis-dominant">' + esc(T('dismissal.dominant')) + '</span>';
    return s;
  }

  /*
   * tournamentHTML(result, opts) — Stats-tab card body.
   * opts: { t(key, vars), num(value), playerLink(key, name) }.
   * '' when no dismissal is recorded.
   */
  function tournamentHTML(result, opts) {
    opts = opts || {};
    if (!result || !result.totalDismissals) return '';
    var T = translator(opts);
    var num = opts.num || function (v) { return String(v == null ? '' : v); };
    var playerLink = opts.playerLink || function (key, name) { return esc(name); };
    function pct(n, d) {
      var p = pctOf(n, d);
      return p == null ? '—' : num(Math.round(p)) + '% (' + num(n) + '/' + num(d) + ')';
    }
    var hasOther = result.byType.other > 0;
    var html = '';

    html += '<div class="toss-env-grid">' +
      '<div class="toss-env"><span class="toss-env-label">' + esc(T('dismissal.total')) + '</span>' +
      '<span class="toss-env-value">' + num(result.totalDismissals) + '</span></div>' +
      '<div class="toss-env"><span class="toss-env-label">' + esc(T('dismissal.mostCommon')) + '</span>' +
      '<span class="toss-env-value">' + esc(result.mainMode ? modeLabel(T, result.mainMode.type) : '—') + '</span></div>' +
      '<div class="toss-env"><span class="toss-env-label">' + esc(T('dismissal.bowlerCredited')) + '</span>' +
      '<span class="toss-env-value">' + pct(result.bowlerCredited, result.totalDismissals) + '</span></div>' +
      '<div class="toss-env"><span class="toss-env-label">' + esc(T('dismissal.runouts')) + '</span>' +
      '<span class="toss-env-value">' + pct(result.byType.runout, result.totalDismissals) + '</span></div>' +
      (result.retiredHurt
        ? '<div class="toss-env"><span class="toss-env-label">' + esc(T('dismissal.retiredHurt')) + '</span>' +
          '<span class="toss-env-value">' + num(result.retiredHurt) + '</span></div>' : '') +
      '</div>';

    html += '<h4>' + esc(T('dismissal.byMode')) + '</h4>' +
      shareBarHTML(result.byType, result.totalDismissals, T, num) +
      '<div class="table-wrap"><table><thead><tr><th>' + esc(T('dismissal.mode')) + '</th>' +
      '<th class="num">' + esc(T('dismissal.total')) + '</th><th class="num">' + esc(T('dismissal.share')) + '</th>' +
      '<th class="num">' + esc(T('dismissal.avgScore')) + '</th><th class="num">' + esc(T('dismissal.avgBalls')) + '</th></tr></thead><tbody>' +
      result.typeDetail.map(function (r) {
        return '<tr><td><span class="dis-swatch dis-seg-' + r.type + '"></span>' + esc(modeLabel(T, r.type)) + '</td>' +
          '<td class="num"><strong>' + num(r.count) + '</strong></td>' +
          '<td class="num">' + (r.share == null ? '—' : num(Math.round(r.share)) + '%') + '</td>' +
          '<td class="num">' + num(fmt1(r.avgScore)) + '</td><td class="num">' + num(fmt1(r.avgBalls)) + '</td></tr>';
      }).join('') + '</tbody></table></div>';

    html += '<h4>' + esc(T('dismissal.byPosition')) + '</h4>' +
      '<div class="table-wrap"><table><thead><tr><th>' + esc(T('dismissal.mode')) + '</th>' +
      '<th class="num">' + esc(T('dismissal.total')) + '</th><th class="num">' + esc(T('dismissal.share')) + '</th></tr></thead><tbody>' +
      result.byPositionBand.map(function (b) {
        var key = 'dismissal.band' + b.id.charAt(0).toUpperCase() + b.id.slice(1);
        return '<tr><td>' + esc(T(key)) + '</td><td class="num">' + num(b.dismissals) + '</td>' +
          '<td class="num">' + (b.share == null ? '—' : num(Math.round(b.share)) + '%') + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<p class="small">' + esc(T('dismissal.byInnings')) + ': ' +
      esc(T('dismissal.firstInnings')) + ' <strong>' + num(result.byInnings.first.dismissals) + '</strong> · ' +
      esc(T('dismissal.secondInnings')) + ' <strong>' + num(result.byInnings.second.dismissals) + '</strong></p>';

    if (result.teams.length) {
      html += '<h4>' + esc(T('dismissal.byTeam')) + '</h4>' +
        '<div class="table-wrap"><table><thead><tr><th>' + esc(T('dismissal.team')) + '</th>' +
        '<th class="num">' + esc(T('dismissal.inns')) + '</th><th class="num">' + esc(T('dismissal.total')) + '</th>' +
        modeHeads(T, hasOther) +
        '<th class="num">' + esc(T('dismissal.runouts')) + '</th><th class="num">' + esc(T('dismissal.bowlerCredited')) + '</th>' +
        '<th class="num">' + esc(T('dismissal.perInnings')) + '</th></tr></thead><tbody>' +
        result.teams.map(function (tm) {
          return '<tr><td><strong>' + esc(tm.name) + '</strong></td>' +
            '<td class="num">' + num(tm.innings) + '</td><td class="num"><strong>' + num(tm.dismissals) + '</strong></td>' +
            modeCells(tm.byType, num, hasOther) +
            '<td class="num">' + (tm.runoutShare == null ? '—' : num(Math.round(tm.runoutShare)) + '%') + '</td>' +
            '<td class="num">' + (tm.bowlerCreditedShare == null ? '—' : num(Math.round(tm.bowlerCreditedShare)) + '%') + '</td>' +
            '<td class="num">' + num(fmt1(tm.dismissalsPerInnings)) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }

    var outBatters = result.batters.filter(function (r) { return r.dismissals > 0; });
    if (outBatters.length) {
      html += '<h4>' + esc(T('dismissal.byBatter')) + '</h4>' +
        '<div class="table-wrap"><table><thead><tr><th>' + esc(T('dismissal.batter')) + '</th>' +
        '<th>' + esc(T('dismissal.team')) + '</th><th class="num">' + esc(T('dismissal.inns')) + '</th>' +
        '<th class="num">' + esc(T('dismissal.out')) + '</th>' + modeHeads(T, hasOther) +
        '<th>' + esc(T('dismissal.mainMode')) + '</th><th class="num">' + esc(T('dismissal.avgScore')) + '</th>' +
        '<th class="num">' + esc(T('dismissal.ducks')) + '</th></tr></thead><tbody>' +
        outBatters.map(function (r) {
          return '<tr><td>' + playerLink(r.key, r.name) + '</td><td>' + esc(r.teamName || '—') + '</td>' +
            '<td class="num">' + num(r.inns) + '</td><td class="num"><strong>' + num(r.dismissals) + '</strong></td>' +
            modeCells(r.byType, num, hasOther) +
            '<td>' + mainModeCell(r.mainMode, T, num) + '</td>' +
            '<td class="num">' + num(fmt1(r.avgScoreWhenOut)) + '</td>' +
            '<td class="num">' + num(r.ducks) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
      if (result.neverDismissed) {
        html += '<p class="small muted">' + esc(T('dismissal.neverDismissed', { n: num(result.neverDismissed) })) + '</p>';
      }
    }

    if (result.bowlers.length) {
      html += '<h4>' + esc(T('dismissal.byBowler')) + '</h4>' +
        '<div class="table-wrap"><table><thead><tr><th>' + esc(T('dismissal.bowler')) + '</th>' +
        '<th>' + esc(T('dismissal.team')) + '</th><th class="num">' + esc(T('dismissal.wickets')) + '</th>' +
        BOWLER_TYPES.map(function (t) {
          return '<th class="num" title="' + esc(modeLabel(T, t)) + '">' + esc(modeShort(T, t)) + '</th>';
        }).join('') +
        '<th class="num">' + esc(T('dismissal.caughtAndBowled')) + '</th><th>' + esc(T('dismissal.mainMode')) + '</th></tr></thead><tbody>' +
        result.bowlers.map(function (r) {
          return '<tr><td>' + playerLink(r.key, r.name) + '</td><td>' + esc(r.teamName || '—') + '</td>' +
            '<td class="num"><strong>' + num(r.wickets) + '</strong></td>' +
            BOWLER_TYPES.map(function (t) {
              return '<td class="num">' + (r.byType[t] ? num(r.byType[t]) : '—') + '</td>';
            }).join('') +
            '<td class="num">' + num(r.caughtAndBowled) + '</td>' +
            '<td>' + mainModeCell(r.mainMode, T, num) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }

    html += '<p class="small muted">' + esc(T('dismissal.methodNote')) + '</p>';
    return html;
  }

  /*
   * profileHTML(profile, opts) — player-profile card body from
   * playerDismissals(). opts like tournamentHTML. '' when the
   * profile is null.
   */
  function profileHTML(profile, opts) {
    opts = opts || {};
    if (!profile) return '';
    var T = translator(opts);
    var num = opts.num || function (v) { return String(v == null ? '' : v); };
    var b = profile.batting, bw = profile.bowling, f = profile.fielding;
    if ((!b || !b.dismissals) && (!bw || !bw.wickets)) {
      return '<p class="small muted">' + esc(T('dismissal.profileNone')) + '</p>';
    }
    var html = '';
    if (b && b.dismissals) {
      html += '<h4>' + esc(T('dismissal.profileBatting')) + '</h4>' +
        '<p>' + esc(T('dismissal.profileLine', { n: num(b.dismissals), inns: num(b.inns), no: num(b.notOuts) })) + '</p>' +
        shareBarHTML(b.byType, b.dismissals, T, num) +
        '<div class="table-wrap"><table><thead><tr><th>' + esc(T('dismissal.mode')) + '</th>' +
        '<th class="num">' + esc(T('dismissal.total')) + '</th><th class="num">' + esc(T('dismissal.share')) + '</th></tr></thead><tbody>' +
        TYPES.filter(function (t) { return b.byType[t] > 0; }).map(function (t) {
          return '<tr><td><span class="dis-swatch dis-seg-' + t + '"></span>' + esc(modeLabel(T, t)) + '</td>' +
            '<td class="num"><strong>' + num(b.byType[t]) + '</strong></td>' +
            '<td class="num">' + num(Math.round(b.shares[t])) + '%</td></tr>';
        }).join('') + '</tbody></table></div>' +
        (b.mainMode ? '<p>' + esc(T('dismissal.profileMain', { mode: modeLabel(T, b.mainMode.type),
          n: num(b.mainMode.count), total: num(b.dismissals),
          pct: num(Math.round(b.mainMode.share)) + '%' })) +
          (b.mainMode.dominant ? ' <span class="badge dis-dominant">' + esc(T('dismissal.dominant')) + '</span>' : '') + '</p>' : '') +
        '<p class="small muted">' + esc(T('dismissal.avgScore')) + ': ' + num(fmt1(b.avgScoreWhenOut)) +
        ' · ' + esc(T('dismissal.ducks')) + ': ' + num(b.ducks) +
        (b.retiredHurt ? ' · ' + esc(T('dismissal.retiredHurt')) + ': ' + num(b.retiredHurt) : '') + '</p>';
    }
    if (bw && bw.wickets) {
      html += '<h4>' + esc(T('dismissal.profileBowling')) + '</h4>' +
        '<p>' + esc(T('dismissal.profileBowlLine', { n: num(bw.wickets) })) + '</p>' +
        shareBarHTML(bw.byType, bw.wickets, T, num) +
        (bw.mainMode ? '<p>' + esc(T('dismissal.profileBowlMain', { mode: modeLabel(T, bw.mainMode.type),
          n: num(bw.mainMode.count), total: num(bw.wickets),
          pct: num(Math.round(bw.mainMode.share)) + '%' })) + '</p>' : '') +
        (bw.caughtAndBowled ? '<p class="small muted">' + esc(T('dismissal.caughtAndBowled')) + ': ' + num(bw.caughtAndBowled) + '</p>' : '');
    }
    if (f && f.total) {
      html += '<p class="small muted">' + esc(T('dismissal.profileFielding',
        { c: num(f.catches), s: num(f.stumpings), r: num(f.runouts) })) + '</p>';
    }
    return html;
  }

  var api = {
    TYPES: TYPES, BOWLER_TYPES: BOWLER_TYPES,
    DOMINANT_MIN_DISMISSALS: DOMINANT_MIN_DISMISSALS,
    DOMINANT_MIN_SHARE: DOMINANT_MIN_SHARE,
    POSITION_BANDS: POSITION_BANDS,
    computeDismissals: computeDismissals,
    tournamentDismissals: tournamentDismissals,
    playerDismissals: playerDismissals,
    tournamentHTML: tournamentHTML, profileHTML: profileHTML,
    pctOf: pctOf
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Dismissals = api;
})(typeof window !== 'undefined' ? window : globalThis);
