/*
 * playerform.js — Player form graph (v9.34.0): recent-form series,
 * Hot / Steady / Cold / New badges and streaks derived purely from
 * a Career player record (js/career.js).
 *
 * Pure module (no DOM, no network, no new stored data): loadable in
 * the browser (window.PlayerForm) and in Node (module.exports).
 * Input is a player object from Career.computeCareerStats(), whose
 * `matches` lines are latest-first and already restricted to
 * completed matches with super-over innings excluded, under the
 * same normalized-name identity and visibility scope as careers.
 * This module only re-orders those lines chronologically and
 * aggregates them, so form can never disagree with the career.
 *
 * FORM RULES (deterministic; tests pin every threshold)
 * Batting (career = all innings in scope; last3 = most recent 3
 *   batting innings, DNB excluded):
 *   - New:    fewer than 3 career batting innings.
 *   - Hot:    last-3 average >= 1.5 x career average AND last-3
 *             runs >= 30 (tiny-sample guard). A last-3 with no
 *             dismissal and >= 30 runs is also Hot (not out and
 *             scoring; the ratio is unbounded).
 *   - Cold:   last-3 average <= 0.5 x career average with >= 3
 *             dismissals in the last 3.
 *   - Steady: everything else.
 * Bowling (last3 = most recent 3 bowling innings):
 *   - New:    fewer than 3 career bowling innings.
 *   - Hot:    last-3 wickets >= 5, OR last-3 economy <= 0.75 x
 *             career economy with >= 5 overs (30 legal balls)
 *             bowled in the last 3.
 *   - Cold:   last-3 economy >= 1.4 x career economy with >= 5
 *             overs in the last 3 AND <= 1 wicket in the last 3.
 *   - Steady: everything else.
 * Overall: the stronger signal wins (Hot > Steady > Cold). A Hot
 *   in one discipline against a Cold in the other cancels to
 *   Steady (both discipline badges are still shown). A discipline
 *   judged New does not vote; if both are New the overall is New.
 * Averages are runs per dismissal (null when never dismissed);
 * economy is runs per 6 legal balls (null with no legal balls).
 * Streaks count backwards from the most recent innings: batting =
 * consecutive innings scoring 30+, bowling = consecutive innings
 * taking at least one wicket.
 */
(function (global) {
  'use strict';

  var TeamColors = (typeof module !== 'undefined' && module.exports)
    ? require('./teamcolors.js') : global.TeamColors;

  var THRESHOLDS = {
    minInnings: 3,
    batHotRatio: 1.5, batHotRuns: 30, batColdRatio: 0.5, batColdDismissals: 3,
    bowlHotWickets: 5, bowlHotEconRatio: 0.75, bowlMinLegalBalls: 30,
    bowlColdEconRatio: 1.4, bowlColdMaxWickets: 1,
    streakScore: 30
  };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function num(n) { return Math.round(n * 100) / 100; }
  function validColor(v) {
    if (TeamColors && TeamColors.resolveColor) return TeamColors.resolveColor(v);
    return (typeof v === 'string' && /^#[0-9A-Fa-f]{6}$/.test(v)) ? v.toUpperCase() : null;
  }
  function oversString(legalBalls) {
    var l = legalBalls || 0;
    return Math.floor(l / 6) + '.' + (l % 6);
  }
  function average(runs, dismissals) { return dismissals > 0 ? runs / dismissals : null; }
  function economy(runs, legalBalls) { return legalBalls > 0 ? runs / (legalBalls / 6) : null; }

  /* ---------- series extraction ---------- */
  // Career match lines are latest-first; reversing gives the
  // chronological order form is read in (oldest -> newest).
  function chronological(player, sourceId) {
    var lines = ((player && player.matches) || []).slice().reverse();
    if (sourceId != null) {
      lines = lines.filter(function (l) { return String(l.sourceId) === String(sourceId); });
    }
    return lines;
  }
  function battingSeries(player, sourceId) {
    return chronological(player, sourceId).filter(function (l) { return !!l.batting; })
      .map(function (l) {
        return { matchId: l.matchId, date: l.date || '', sourceId: l.sourceId,
          tournamentName: l.tournamentName || '', teamName: l.teamName || null,
          opponentName: l.opponentName || null,
          runs: l.batting.runs || 0, balls: l.batting.balls || 0,
          fours: l.batting.fours || 0, sixes: l.batting.sixes || 0,
          out: !!l.batting.out, notOut: !l.batting.out };
      });
  }
  function bowlingSeries(player, sourceId) {
    return chronological(player, sourceId).filter(function (l) { return !!l.bowling; })
      .map(function (l) {
        var legal = l.bowling.legalBalls || 0, runs = l.bowling.runs || 0;
        return { matchId: l.matchId, date: l.date || '', sourceId: l.sourceId,
          tournamentName: l.tournamentName || '', teamName: l.teamName || null,
          opponentName: l.opponentName || null,
          wickets: l.bowling.wickets || 0, runs: runs, legalBalls: legal,
          overs: l.bowling.overs || oversString(legal),
          maidens: l.bowling.maidens || 0, econ: economy(runs, legal) };
      });
  }
  function dnbCount(player, sourceId) {
    return chronological(player, sourceId).filter(function (l) { return !l.batting; }).length;
  }

  /* ---------- aggregates ---------- */
  function batAgg(series) {
    var runs = 0, dismissals = 0, balls = 0;
    series.forEach(function (s) { runs += s.runs; balls += s.balls; if (s.out) dismissals++; });
    return { inns: series.length, runs: runs, balls: balls,
      dismissals: dismissals, notOuts: series.length - dismissals,
      ave: average(runs, dismissals) };
  }
  function bowlAgg(series) {
    var wkts = 0, runs = 0, legal = 0, maidens = 0;
    series.forEach(function (s) {
      wkts += s.wickets; runs += s.runs; legal += s.legalBalls; maidens += s.maidens;
    });
    return { inns: series.length, wickets: wkts, runs: runs, legalBalls: legal,
      overs: oversString(legal), maidens: maidens, econ: economy(runs, legal) };
  }
  function lastN(series, n) { return series.slice(Math.max(0, series.length - n)); }

  /* ---------- badges ---------- */
  function battingBadge(career, last3) {
    if (!career || career.inns < THRESHOLDS.minInnings) return 'new';
    if (last3.dismissals === 0 && last3.runs >= THRESHOLDS.batHotRuns) return 'hot';
    if (career.ave != null && last3.ave != null &&
        last3.ave >= THRESHOLDS.batHotRatio * career.ave &&
        last3.runs >= THRESHOLDS.batHotRuns) return 'hot';
    if (career.ave != null && last3.ave != null &&
        last3.dismissals >= THRESHOLDS.batColdDismissals &&
        last3.ave <= THRESHOLDS.batColdRatio * career.ave) return 'cold';
    return 'steady';
  }
  function bowlingBadge(career, last3) {
    if (!career || career.inns < THRESHOLDS.minInnings) return 'new';
    if (last3.wickets >= THRESHOLDS.bowlHotWickets) return 'hot';
    if (career.econ != null && last3.econ != null &&
        last3.legalBalls >= THRESHOLDS.bowlMinLegalBalls &&
        last3.econ <= THRESHOLDS.bowlHotEconRatio * career.econ) return 'hot';
    if (career.econ != null && last3.econ != null &&
        last3.legalBalls >= THRESHOLDS.bowlMinLegalBalls &&
        last3.wickets <= THRESHOLDS.bowlColdMaxWickets &&
        last3.econ >= THRESHOLDS.bowlColdEconRatio * career.econ) return 'cold';
    return 'steady';
  }
  var RANK = { hot: 2, steady: 1, cold: 0 };
  function overallBadge(bat, bowl) {
    var judged = [bat, bowl].filter(function (b) { return b && b !== 'new'; });
    if (!judged.length) return 'new';
    if (judged.length === 2 &&
        ((judged[0] === 'hot' && judged[1] === 'cold') ||
         (judged[0] === 'cold' && judged[1] === 'hot'))) return 'steady';
    return judged.reduce(function (best, b) { return RANK[b] > RANK[best] ? b : best; }, judged[0]);
  }

  /* ---------- streaks ---------- */
  function battingStreak(series) {
    var n = 0;
    for (var i = series.length - 1; i >= 0; i--) {
      if (series[i].runs >= THRESHOLDS.streakScore) n++; else break;
    }
    return n;
  }
  function bowlingStreak(series) {
    var n = 0;
    for (var i = series.length - 1; i >= 0; i--) {
      if (series[i].wickets >= 1) n++; else break;
    }
    return n;
  }

  /*
   * formForPlayer(player, opts) -> {
   *   key, name, sourceId,
   *   batting: { series, last5, last3, dnbCount, career, last5Agg,
   *     last3Agg, badge, streak },
   *   bowling: { series, last5, last3, career, last5Agg, last3Agg,
   *     badge, streak },
   *   overall }
   * opts.sourceId scopes every figure to one tournament (the Stats
   * "In form" card); without it the scope is the whole career.
   * In a scoped form, "career" aggregates are that scope's totals.
   */
  function formForPlayer(player, opts) {
    opts = opts || {};
    var sourceId = opts.sourceId == null ? null : opts.sourceId;
    var bat = battingSeries(player, sourceId);
    var bowl = bowlingSeries(player, sourceId);
    var batCareer = batAgg(bat), batLast3 = batAgg(lastN(bat, 3)), batLast5 = batAgg(lastN(bat, 5));
    var bowlCareer = bowlAgg(bowl), bowlLast3 = bowlAgg(lastN(bowl, 3)), bowlLast5 = bowlAgg(lastN(bowl, 5));
    var bBadge = battingBadge(batCareer, batLast3);
    var wBadge = bowlingBadge(bowlCareer, bowlLast3);
    return {
      key: player ? player.key : null, name: player ? player.name : '',
      sourceId: sourceId,
      batting: { series: bat, last5: lastN(bat, 5), last3: lastN(bat, 3),
        dnbCount: dnbCount(player, sourceId),
        career: batCareer, last5Agg: batLast5, last3Agg: batLast3,
        badge: bBadge, streak: battingStreak(bat) },
      bowling: { series: bowl, last5: lastN(bowl, 5), last3: lastN(bowl, 3),
        career: bowlCareer, last5Agg: bowlLast5, last3Agg: bowlLast3,
        badge: wBadge, streak: bowlingStreak(bowl) },
      overall: overallBadge(bBadge, wBadge)
    };
  }
  function formForPlayers(players, opts) {
    return (players || []).map(function (p) { return formForPlayer(p, opts); });
  }
  function findForm(forms, key) {
    var found = (forms || []).filter(function (f) { return f.key === key; })[0];
    return found || null;
  }

  /*
   * tournamentInForm(players, sourceId, limit) -> { batters, bowlers }
   * Tournament-scoped leaders: batters ranked by last-5 runs within
   * the tournament (ties: better last-5 average, then name), bowlers
   * by last-5 wickets (ties: better last-5 economy, then name).
   * Each row carries the scoped badge so the UI can show it.
   */
  function tournamentInForm(players, sourceId, limit) {
    var n = limit || 5;
    var forms = formForPlayers(players, { sourceId: sourceId });
    var batters = forms.filter(function (f) { return f.batting.series.length > 0; })
      .sort(function (a, b) {
        if (b.batting.last5Agg.runs !== a.batting.last5Agg.runs) return b.batting.last5Agg.runs - a.batting.last5Agg.runs;
        var av = a.batting.last5Agg.ave == null ? Infinity : a.batting.last5Agg.ave;
        var bv = b.batting.last5Agg.ave == null ? Infinity : b.batting.last5Agg.ave;
        if (bv !== av) return bv - av;
        return String(a.name).localeCompare(String(b.name));
      }).slice(0, n);
    var bowlers = forms.filter(function (f) { return f.bowling.series.length > 0; })
      .sort(function (a, b) {
        if (b.bowling.last5Agg.wickets !== a.bowling.last5Agg.wickets) return b.bowling.last5Agg.wickets - a.bowling.last5Agg.wickets;
        var ae = a.bowling.last5Agg.econ == null ? Infinity : a.bowling.last5Agg.econ;
        var be = b.bowling.last5Agg.econ == null ? Infinity : b.bowling.last5Agg.econ;
        if (ae !== be) return ae - be;
        return String(a.name).localeCompare(String(b.name));
      }).slice(0, n);
    return { batters: batters, bowlers: bowlers };
  }

  /* ---------- SVG sparklines (pure strings, charts.js style) ---------- */
  function sparkFrame(cls, w, h, title, desc, body) {
    return '<svg class="form-spark ' + cls + '" viewBox="0 0 ' + w + ' ' + h +
      '" width="' + w + '" height="' + h + '" role="img" aria-label="' + esc(title) +
      '" preserveAspectRatio="xMidYMid meet"><title>' + esc(title) + '</title><desc>' +
      esc(desc) + '</desc>' + body + '</svg>';
  }
  function sparkDims(opts) {
    opts = opts || {};
    return { w: opts.width || 260, h: opts.height || 64, color: validColor(opts.color),
      title: opts.title || null, emptyText: opts.emptyText || 'No innings yet' };
  }
  function emptySpark(cls, d, title) {
    var y = num(d.h / 2);
    var body = '<line class="form-spark-empty-line" x1="4" y1="' + y + '" x2="' + (d.w - 4) + '" y2="' + y + '"/>' +
      (d.h >= 28 ? '<text class="form-spark-empty-text" x="' + num(d.w / 2) + '" y="' + num(y - 6) +
        '" text-anchor="middle">' + esc(d.emptyText) + '</text>' : '');
    return sparkFrame(cls + ' form-spark-empty', d.w, d.h, title, d.emptyText + '.', body);
  }
  function scoreText(s) { return s.runs + (s.notOut ? '*' : ''); }
  function figureText(s) { return s.wickets + '/' + s.runs; }

  /*
   * battingSparklineSVG(series, opts) — line/area sparkline of the
   * given batting innings (oldest -> newest). Not-out innings get a
   * distinct hollow marker (class form-spark-notout). opts.color is
   * a team colour (#RRGGBB via teamcolors); without one the hub
   * chart tokens apply through CSS.
   */
  function battingSparklineSVG(series, opts) {
    var d = sparkDims(opts);
    series = series || [];
    var title = d.title || ('Batting form: ' + series.map(scoreText).join(', '));
    if (!series.length) return emptySpark('form-spark-bat', d, title);
    var padX = 8, padTop = 8, padBot = 8;
    var plotW = d.w - padX * 2, plotH = d.h - padTop - padBot;
    var maxRuns = Math.max(10, series.reduce(function (a, s) { return Math.max(a, s.runs); }, 0));
    var xOf = function (i) {
      return series.length === 1 ? num(padX + plotW / 2) : num(padX + plotW * (i / (series.length - 1)));
    };
    var yOf = function (runs) { return num(padTop + plotH * (1 - runs / maxRuns)); };
    var baseY = num(padTop + plotH);
    var pts = series.map(function (s, i) { return xOf(i) + ',' + yOf(s.runs); });
    var styleStroke = d.color ? ' style="stroke:' + d.color + '"' : '';
    var styleFill = d.color ? ' style="fill:' + d.color + '"' : '';
    var body = '<line class="form-spark-axis" x1="' + padX + '" y1="' + baseY + '" x2="' + num(d.w - padX) + '" y2="' + baseY + '"/>';
    if (series.length > 1) {
      body += '<polygon class="form-spark-area"' + styleFill + ' points="' +
        padX + ',' + baseY + ' ' + pts.join(' ') + ' ' + num(d.w - padX) + ',' + baseY + '"/>' +
        '<polyline class="form-spark-line"' + styleStroke + ' points="' + pts.join(' ') + '"/>';
    }
    series.forEach(function (s, i) {
      var label = scoreText(s) + ' (' + s.balls + 'b)' + (s.opponentName ? ' vs ' + s.opponentName : '') +
        (s.date ? ', ' + s.date : '');
      body += '<circle class="form-spark-point' + (s.notOut ? ' form-spark-notout' : '') + '"' +
        (s.notOut ? '' : styleFill) + ' cx="' + xOf(i) + '" cy="' + yOf(s.runs) +
        '" r="' + (s.notOut ? 4 : 3) + '"><title>' + esc(label) + '</title></circle>';
      if (d.h >= 40) {
        body += '<text class="form-spark-value" x="' + xOf(i) + '" y="' + num(Math.max(9, yOf(s.runs) - 7)) +
          '" text-anchor="middle">' + esc(scoreText(s)) + '</text>';
      }
    });
    var desc = 'Last ' + series.length + ' innings: ' + series.map(scoreText).join(', ') +
      '. Starred scores were not out.';
    return sparkFrame('form-spark-bat', d.w, d.h, title, desc, body);
  }

  /*
   * bowlingSparklineSVG(series, opts) — one wickets bar per bowling
   * innings (oldest -> newest); bar height is wickets, the title of
   * each bar carries the full figure and economy.
   */
  function bowlingSparklineSVG(series, opts) {
    var d = sparkDims(opts);
    series = series || [];
    var title = d.title || ('Bowling form: ' + series.map(figureText).join(', '));
    if (!series.length) return emptySpark('form-spark-bowl', d, title);
    var padX = 8, padTop = 8, padBot = 8;
    var plotW = d.w - padX * 2, plotH = d.h - padTop - padBot;
    var maxWkts = Math.max(3, series.reduce(function (a, s) { return Math.max(a, s.wickets); }, 0));
    var slot = plotW / series.length;
    var barW = Math.max(3, Math.min(28, slot * 0.62));
    var baseY = num(padTop + plotH);
    var styleFill = d.color ? ' style="fill:' + d.color + '"' : '';
    var body = '<line class="form-spark-axis" x1="' + padX + '" y1="' + baseY + '" x2="' + num(d.w - padX) + '" y2="' + baseY + '"/>';
    series.forEach(function (s, i) {
      var x = num(padX + slot * i + (slot - barW) / 2);
      var h = num(plotH * (s.wickets / maxWkts));
      var y = num(padTop + plotH - h);
      var label = figureText(s) + ' (' + s.overs + ' ov' +
        (s.econ != null ? ', econ ' + s.econ.toFixed(2) : '') + ')' +
        (s.opponentName ? ' vs ' + s.opponentName : '') + (s.date ? ', ' + s.date : '');
      body += '<rect class="form-spark-bar' + (s.wickets === 0 ? ' form-spark-bar-zero' : '') + '"' +
        styleFill + ' x="' + x + '" y="' + (s.wickets === 0 ? num(baseY - 2) : y) +
        '" width="' + num(barW) + '" height="' + (s.wickets === 0 ? 2 : Math.max(h, 2)) +
        '"><title>' + esc(label) + '</title></rect>';
      if (d.h >= 40) {
        body += '<text class="form-spark-value" x="' + num(x + barW / 2) + '" y="' +
          num(Math.max(9, (s.wickets === 0 ? baseY : y) - 4)) + '" text-anchor="middle">' + s.wickets + '</text>';
      }
    });
    var desc = 'Last ' + series.length + ' bowling innings: ' + series.map(figureText).join(', ') + '.';
    return sparkFrame('form-spark-bowl', d.w, d.h, title, desc, body);
  }

  var api = { THRESHOLDS: THRESHOLDS,
    battingSeries: battingSeries, bowlingSeries: bowlingSeries, dnbCount: dnbCount,
    batAgg: batAgg, bowlAgg: bowlAgg, lastN: lastN,
    battingBadge: battingBadge, bowlingBadge: bowlingBadge, overallBadge: overallBadge,
    battingStreak: battingStreak, bowlingStreak: bowlingStreak,
    formForPlayer: formForPlayer, formForPlayers: formForPlayers, findForm: findForm,
    tournamentInForm: tournamentInForm,
    battingSparklineSVG: battingSparklineSVG, bowlingSparklineSVG: bowlingSparklineSVG,
    scoreText: scoreText, figureText: figureText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PlayerForm = api;
})(typeof window !== 'undefined' ? window : globalThis);
