/*
 * partnerships.js — Partnership (stand) statistics (FR-STA-12…13).
 *
 * Pure module (no DOM): loadable in the browser (window.Partnerships)
 * and in Node (module.exports), following the mvp.js / charts.js
 * pattern. Everything derives from the replayed ball events — no new
 * stored data — so existing matches get partnership tables
 * immediately.
 *
 * A partnership is the pair at the crease from the ball they come
 * together until a wicket falls, a batter retires hurt, or the
 * innings ends. This mirrors scoring.js, which resets its running
 * partnership on any wicket event (retired hurt included), so the
 * live stand below always agrees with Scoring.summary(state).
 * partnership. Swap events (type:'swap') keep the same pair and
 * never break a stand. A stand broken by retired hurt does not use
 * up a wicket number: the next stand carries the same number, and a
 * batter who returns after retiring hurt starts a fresh stand with
 * fresh per-batter figures.
 *
 * Per-batter figures inside a stand credit the striker with the
 * ball's batter runs (wides never count as a ball faced, matching
 * scoring.js); fours/sixes follow the same rule as the batting
 * card, including custom boundary values from the innings settings.
 * Stand extras are total runs minus batter runs (wides, no-ball
 * penalties, byes, leg-byes). Run rate is runs per over of legal
 * balls (null before the first legal ball).
 *
 * An innings with no balls has no partnerships ([]) — the openers
 * have not come together until the first ball is bowled.
 *
 * The tournament list (highestPartnerships) covers every match that
 * has a score — completed and live — regulation innings only
 * (super-over stands excluded, like all other stats). Order: most
 * runs, then fewer balls faced, then earlier match date.
 */
(function (global) {
  'use strict';

  var Scoring = (typeof module !== 'undefined' && module.exports)
    ? require('./scoring.js') : global.Scoring;
  var Settings = (typeof module !== 'undefined' && module.exports)
    ? require('./settings.js') : global.Settings;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function nameOf(names, id) { return (names && names[id]) || id || '—'; }
  function oversString(legalBalls) {
    return Scoring ? Scoring.oversString(legalBalls)
      : Math.floor(legalBalls / 6) + '.' + (legalBalls % 6);
  }
  function fmt2(n) { return n == null ? '—' : Number(n).toFixed(2); }

  var DISMISSAL_LABELS = {
    bowled: 'bowled', caught: 'caught', lbw: 'lbw', runout: 'run out',
    stumped: 'stumped', hitwicket: 'hit wicket', retiredhurt: 'retired hurt'
  };
  function dismissalLabel(type) { return DISMISSAL_LABELS[type] || type || 'out'; }

  // Fallbacks mirror scoring.js run accounting, so even a raw
  // (non-replayed) ball list still derives sensible stands.
  function totalRunsOf(b, settings) {
    if (b.computed && typeof b.computed.totalRuns === 'number') return b.computed.totalRuns;
    var bat = b.batRuns || 0, extra = b.extraRuns || 0;
    switch (b.extraType || null) {
      case 'wide': return (settings.widePenaltyRuns == null ? 1 : settings.widePenaltyRuns) + extra;
      case 'noball': return (settings.noBallPenaltyRuns == null ? 1 : settings.noBallPenaltyRuns) + bat + extra;
      case 'bye': case 'legbye': return extra;
      case 'overthrow': return bat + extra;
      default: return bat;
    }
  }
  function batterRunsOf(b) {
    if (b.computed && typeof b.computed.batterRuns === 'number') return b.computed.batterRuns;
    if (Scoring && Scoring.batterRunsOf) return Scoring.batterRunsOf(b);
    var bat = b.batRuns || 0, extra = b.extraRuns || 0;
    switch (b.extraType || null) {
      case 'wide': case 'bye': case 'legbye': return 0;
      case 'overthrow': return bat + extra;
      default: return bat;
    }
  }
  function isLegalOf(b) {
    if (b.computed && typeof b.computed.isLegal === 'boolean') return b.computed.isLegal;
    return !(b.extraType === 'wide' || b.extraType === 'noball');
  }

  /*
   * computePartnerships(state, playerNames) -> [stand]
   * state is a replayed innings state (Scoring.replay). Each stand:
   * { wicket (stand number), batters: [{playerId, name, runs, balls,
   *   fours, sixes, out}], batterIds, runs, balls (faced), legalBalls,
   *   extras, runRate (null before a legal ball), startScore,
   *   startOvers, endScore, endOvers, wicketsAtEnd, outPlayerId,
   *   outName, dismissalType, dismissal, retiredHurt, unbroken
   *   (innings ended with the pair together), inProgress (live stand),
   *   fifty, hundred, milestone (highest of 50/100 reached, else null) }
   * Batters are listed in batting order. Returns [] before the
   * first ball.
   */
  function computePartnerships(state, playerNames) {
    var names = playerNames || (state && state.config && state.config.playerNames) || {};
    var settings = (state && state.settings) || {};
    var fourVal = settings.boundaryFourRuns == null ? 4 : settings.boundaryFourRuns;
    var sixVal = settings.boundarySixRuns == null ? 6 : settings.boundarySixRuns;
    var battingPos = {};
    Object.keys((state && state.batting) || {}).forEach(function (id) {
      battingPos[id] = state.batting[id].battingPos;
    });

    var stands = [];
    var current = null;
    var totalRuns = 0, wicketsFallen = 0, legalBalls = 0;

    function batterRec(stand, pid) {
      var rec = stand._byId[pid];
      if (!rec) {
        rec = { playerId: pid, name: nameOf(names, pid), runs: 0, balls: 0,
          fours: 0, sixes: 0, out: false };
        stand._byId[pid] = rec;
        stand._order.push(pid);
      }
      return rec;
    }
    function openStand(b) {
      var stand = {
        wicket: wicketsFallen + 1, batters: [], batterIds: [],
        runs: 0, balls: 0, legalBalls: 0, extras: 0, runRate: null,
        startScore: totalRuns, startOvers: oversString(legalBalls),
        endScore: null, endOvers: null, wicketsAtEnd: null,
        outPlayerId: null, outName: null, dismissalType: null, dismissal: null,
        retiredHurt: false, unbroken: false, inProgress: false,
        fifty: false, hundred: false, milestone: null,
        _byId: {}, _order: []
      };
      batterRec(stand, b.strikerId);
      batterRec(stand, b.nonStrikerId);
      return stand;
    }
    function closeStand(stand) {
      stand.endScore = totalRuns;
      stand.endOvers = oversString(legalBalls);
      stand.wicketsAtEnd = wicketsFallen;
      stand.runRate = stand.legalBalls > 0 ? stand.runs / (stand.legalBalls / 6) : null;
      stand.fifty = stand.runs >= 50;
      stand.hundred = stand.runs >= 100;
      stand.milestone = stand.hundred ? 100 : (stand.fifty ? 50 : null);
      stand.batterIds = stand._order.slice();
      stand.batters = stand._order.slice()
        .sort(function (a, b) {
          var pa = battingPos[a] == null ? 99 : battingPos[a];
          var pb = battingPos[b] == null ? 99 : battingPos[b];
          return pa - pb || stand._order.indexOf(a) - stand._order.indexOf(b);
        })
        .map(function (id) { return stand._byId[id]; });
      delete stand._byId; delete stand._order;
      stands.push(stand);
    }

    ((state && state.balls) || []).forEach(function (b) {
      if (!b || b.type === 'swap' || b.type === 'revision' || b.type === 'impact') return; // same pair / rain revision: never breaks a stand
      if (!current) current = openStand(b);
      batterRec(current, b.strikerId);
      batterRec(current, b.nonStrikerId);

      var total = totalRunsOf(b, settings);
      var batRuns = batterRunsOf(b);
      var isLegal = isLegalOf(b);
      var ballFaced = b.extraType === 'wide' ? 0 : 1;

      current.runs += total;
      current.balls += ballFaced;
      if (isLegal) current.legalBalls++;
      current.extras += total - batRuns;

      var striker = batterRec(current, b.strikerId);
      striker.runs += batRuns;
      striker.balls += ballFaced;
      // Mirrors scoring.js: boundary credit on normal / no-ball balls.
      if ((b.batRuns || 0) === fourVal && (b.extraType == null || b.extraType === 'noball')) striker.fours++;
      if ((b.batRuns || 0) === sixVal && (b.extraType == null || b.extraType === 'noball')) striker.sixes++;

      totalRuns += total;
      if (isLegal) legalBalls++;

      if (b.wicket) {
        var w = b.wicket;
        var outId = w.outPlayerId || (w.outEnd === 'nonstriker' ? b.nonStrikerId : b.strikerId);
        var outRec = batterRec(current, outId);
        outRec.out = w.type !== 'retiredhurt';
        current.outPlayerId = outId;
        current.outName = nameOf(names, outId);
        current.dismissalType = w.type;
        current.dismissal = dismissalLabel(w.type);
        if (w.type === 'retiredhurt') current.retiredHurt = true;
        else wicketsFallen++;
        closeStand(current);
        current = null;
      }
    });

    if (current) {
      if (state && state.inningsEnded) current.unbroken = true;
      else current.inProgress = true;
      closeStand(current);
    }
    return stands;
  }

  function effectiveSettings(match, ctx) {
    ctx = ctx || {};
    if (ctx.settings) return ctx.settings;
    if (Settings) return Settings.effective(ctx.globalSettings || null, ctx.tournament || null, match || null);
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

  // Stand ordering for the highest list: runs desc, fewer balls
  // faced, earlier match date, then stable ids.
  function compareStands(a, b) {
    if (b.runs !== a.runs) return b.runs - a.runs;
    if (a.balls !== b.balls) return a.balls - b.balls;
    var d = String(a.date || '').localeCompare(String(b.date || ''));
    if (d) return d;
    var m = String(a.matchId).localeCompare(String(b.matchId));
    if (m) return m;
    return a.wicket - b.wicket;
  }

  /*
   * highestPartnerships(tournament, matches, scoresByMatchId, ctx)
   * ctx: { globalSettings | settings, limit } (settings resolved per
   * match, like stats.js). Covers every match with a score (live
   * stands included, flagged inProgress), regulation innings only.
   * Returns { top: [entry] (best `limit`, default 10),
   *   byWicket: [entry|null × 10] (best stand per wicket number),
   *   totalStands, matchesCounted }.
   * Entry: { runs, balls, legalBalls, runRate, wicket, batters,
   *   batterNames, teamId, teamName, opponentName, matchId, date,
   *   unbroken, inProgress, endScore, milestone }.
   */
  function highestPartnerships(tournament, matches, scoresByMatchId, ctx) {
    ctx = ctx || {};
    tournament = tournament || {};
    var playerNames = {}, teamNames = {};
    (tournament.players || []).forEach(function (p) { playerNames[p.id] = p.name; });
    (tournament.teams || []).forEach(function (t) { teamNames[t.id] = t.name; });
    var limit = ctx.limit == null ? 10 : ctx.limit;

    var entries = [];
    var matchesCounted = 0;
    (matches || []).forEach(function (m) {
      var score = (scoresByMatchId || {})[m.id] || null;
      if (!score || !score.innings) return;
      matchesCounted++;
      var settings = effectiveSettings(m, {
        globalSettings: ctx.globalSettings, tournament: tournament, settings: ctx.settings
      });
      score.innings.forEach(function (inn) {
        if (Scoring.isSuperOverInnings(inn)) return;
        var st = inningsState(inn, settings, playerNames);
        var oppId = inn.battingTeamId === m.teamAId ? m.teamBId
          : (inn.battingTeamId === m.teamBId ? m.teamAId : inn.bowlingTeamId);
        computePartnerships(st, playerNames).forEach(function (s) {
          entries.push({
            runs: s.runs, balls: s.balls, legalBalls: s.legalBalls, runRate: s.runRate,
            wicket: s.wicket,
            batters: s.batters.map(function (b) {
              return { playerId: b.playerId, name: b.name, runs: b.runs, balls: b.balls };
            }),
            batterNames: s.batters.map(function (b) { return b.name; }).join(' & '),
            teamId: inn.battingTeamId,
            teamName: teamNames[inn.battingTeamId] || inn.battingTeamId,
            opponentName: oppId ? (teamNames[oppId] || oppId) : null,
            matchId: m.id, date: m.date || '',
            unbroken: s.unbroken, inProgress: s.inProgress,
            endScore: s.endScore, milestone: s.milestone
          });
        });
      });
    });

    entries.sort(compareStands);
    var byWicket = [];
    for (var w = 1; w <= 10; w++) {
      var best = null;
      entries.forEach(function (e) {
        if (e.wicket === w && (!best || compareStands(e, best) < 0)) best = e;
      });
      byWicket.push(best);
    }
    return { top: entries.slice(0, limit), byWicket: byWicket,
      totalStands: entries.length, matchesCounted: matchesCounted };
  }

  function batterLine(b) {
    return esc(b.name) + ' ' + b.runs + ' (' + b.balls + 'b)';
  }
  function scoreCell(s) {
    var base = s.endScore + '/' + s.wicketsAtEnd + ' (' + s.endOvers + ' ov)';
    if (s.inProgress) return base + ' · batting';
    if (s.unbroken) return base + ' · unbroken*';
    if (s.retiredHurt) return base + ' · ' + esc(s.outName) + ' retired hurt';
    return base + ' · ' + esc(s.outName) + ' ' + esc(s.dismissal);
  }

  /*
   * partnershipsHTML(state, playerNames) — the scorecard table.
   * '' before the first ball, so new innings render as before.
   */
  function partnershipsHTML(state, playerNames) {
    var stands = computePartnerships(state, playerNames);
    if (!stands.length) return '';
    var rows = stands.map(function (s) {
      var badge = s.milestone
        ? ' <span class="badge">' + s.milestone + ' stand</span>' : '';
      return '<tr' + (s.milestone ? ' class="pship-milestone"' : '') + '>' +
        '<td class="num">' + s.wicket + '</td>' +
        '<td>' + s.batters.map(batterLine).join(' · ') + badge + '</td>' +
        '<td class="num"><strong>' + s.runs + (s.unbroken || s.inProgress ? '*' : '') + '</strong></td>' +
        '<td class="num">' + s.balls + '</td>' +
        '<td class="num">' + fmt2(s.runRate) + '</td>' +
        '<td class="small">' + scoreCell(s) + '</td></tr>';
    }).join('');
    return '<div class="table-wrap"><table><thead><tr><th class="num">Wkt</th><th>Batters</th>' +
      '<th class="num">Runs</th><th class="num">Balls</th><th class="num">RR</th><th>Score</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div>' +
      '<p class="small muted">Each row is one stand: runs scored while the pair batted together, ' +
      'with each batter\'s runs and balls in the stand. * = unbroken (or still batting).</p>';
  }

  /*
   * highestPartnershipsHTML(result, opts) — Stats-tab tables.
   * opts: { titleFor(matchId) } names the match link (defaults to
   * "Match"). '' when there are no stands yet.
   */
  function highestPartnershipsHTML(result, opts) {
    opts = opts || {};
    var top = (result && result.top) || [];
    if (!top.length) return '';
    var titleFor = opts.titleFor || function () { return 'Match'; };
    function matchLink(e) {
      return '<a href="#/match/' + esc(e.matchId) + '">' + esc(titleFor(e.matchId)) + '</a>';
    }
    function runsCell(e) {
      return '<strong>' + e.runs + (e.unbroken || e.inProgress ? '*' : '') + '</strong>';
    }
    var html = '<div class="table-wrap"><table><thead><tr><th class="num">#</th><th>Partnership</th>' +
      '<th class="num">Runs</th><th class="num">Balls</th><th class="num">Wkt</th><th>Team</th><th>Match</th><th>Date</th></tr></thead><tbody>' +
      top.map(function (e, i) {
        return '<tr' + (e.milestone ? ' class="pship-milestone"' : '') + '>' +
          '<td class="num">' + (i + 1) + '</td>' +
          '<td>' + e.batters.map(batterLine).join(' · ') +
          (e.milestone ? ' <span class="badge">' + e.milestone + ' stand</span>' : '') + '</td>' +
          '<td class="num">' + runsCell(e) + '</td>' +
          '<td class="num">' + e.balls + '</td>' +
          '<td class="num">' + e.wicket + '</td>' +
          '<td>' + esc(e.teamName || '—') + (e.opponentName ? ' <span class="muted">v ' + esc(e.opponentName) + '</span>' : '') + '</td>' +
          '<td>' + matchLink(e) + '</td>' +
          '<td>' + esc(e.date || '—') + '</td></tr>';
      }).join('') + '</tbody></table></div>';

    var byWicket = ((result && result.byWicket) || []).filter(Boolean);
    if (byWicket.length) {
      html += '<h4>Best partnership by wicket</h4>' +
        '<div class="table-wrap"><table><thead><tr><th class="num">Wkt</th><th>Partnership</th>' +
        '<th class="num">Runs</th><th class="num">Balls</th><th>Match</th></tr></thead><tbody>' +
        byWicket.map(function (e) {
          return '<tr><td class="num">' + e.wicket + '</td>' +
            '<td>' + e.batters.map(batterLine).join(' · ') + '</td>' +
            '<td class="num">' + runsCell(e) + '</td>' +
            '<td class="num">' + e.balls + '</td>' +
            '<td>' + matchLink(e) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    html += '<p class="small muted">Stands from every scored match (live stands included, marked * while ' +
      'unbroken or still batting); super-over stands never count. Ties break by fewer balls, then the earlier match.</p>';
    return html;
  }

  var api = {
    computePartnerships: computePartnerships,
    highestPartnerships: highestPartnerships,
    partnershipsHTML: partnershipsHTML,
    highestPartnershipsHTML: highestPartnershipsHTML,
    dismissalLabel: dismissalLabel
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Partnerships = api;
})(typeof window !== 'undefined' ? window : globalThis);
