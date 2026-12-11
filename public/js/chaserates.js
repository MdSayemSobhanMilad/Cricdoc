/*
 * chaserates.js — Chase rate tracker: required rate versus
 * current rate, over by over, for a chase innings.
 *
 * Pure module (no DOM): loadable in the browser
 * (window.ChaseRates) and in Node (module.exports). No new
 * stored data and no external service — everything derives
 * from the stored ball log of a replayed chase state
 * (js/scoring.js), so live and completed chases show their
 * rate battle immediately and undo/redo simply recompute it.
 * It complements the win predictor (js/winpredictor.js): the
 * predictor says who is winning; this says at what pace the
 * chase is being won or lost, over by over.
 *
 * Definitions (stated on the scorecard):
 *   current rate (CRR)  = runs scored / overs bowled
 *   required rate (RRR) = runs still needed / overs remaining
 *   gap                 = CRR − RRR (positive: ahead of the
 *                         required pace; negative: behind)
 *   pace difference     = runs scored minus the straight-line
 *                         par score (target × balls bowled /
 *                         total balls) — how many runs ahead
 *                         or behind an even-paced chase the
 *                         side is. This is a pacing aid only;
 *                         the rain par score (FR-SCO-30…32) is
 *                         the resource-based figure and is not
 *                         replaced by this line.
 * Points are taken at the start of the chase (required rate
 * only), at the end of every over, at a rain revision (the
 * required rate jumps to the revised target/overs at the
 * point the revision was recorded — earlier overs are never
 * re-judged), and at the current ball while an over is in
 * progress. Terminal points are exact: target reached reads
 * "Target reached", balls/wickets exhausted on par reads
 * "Tied on par", short of par reads "Fell short".
 * Unlimited-overs chases and first innings have no tracker —
 * the module says why instead of guessing.
 */
(function (global) {
  'use strict';

  var inNode = (typeof module !== 'undefined' && module.exports);
  var Scoring = inNode ? require('./scoring.js') : global.Scoring;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function round2(v) { return Math.round(v * 100) / 100; }
  function oversString(legalBalls) {
    return Math.floor(legalBalls / 6) + '.' + (legalBalls % 6);
  }
  function validColor(v) {
    return (typeof v === 'string' && /^#[0-9A-Fa-f]{6}$/.test(v)) ? v.toUpperCase() : null;
  }
  function translator(opts) {
    var t = opts && opts.t;
    return typeof t === 'function' ? t : function (key, vars) {
      var s = (EN[key] || key);
      Object.keys(vars || {}).forEach(function (k) { s = s.split('{' + k + '}').join(String(vars[k])); });
      return s;
    };
  }

  var EN = {
    'chaserates.title': 'Chase rate tracker',
    'chaserates.finalTitle': 'Chase rate tracker — final',
    'chaserates.currentRate': 'Current rate',
    'chaserates.requiredRate': 'Required rate',
    'chaserates.openingRequired': 'Required at the start',
    'chaserates.peakRequired': 'Highest required rate',
    'chaserates.peakAt': '{rate} after over {over}',
    'chaserates.gapAhead': '{rate} ahead of the required pace',
    'chaserates.gapBehind': '{rate} behind the required pace',
    'chaserates.gapLevel': 'Level with the required pace',
    'chaserates.needLine': '{team} need {runs} off {balls} balls',
    'chaserates.targetReached': 'Target reached with {balls} balls to spare',
    'chaserates.fellShort': 'Fell {runs} runs short of par',
    'chaserates.tiedPar': 'Finished level on par',
    'chaserates.paceAhead': '{runs} runs ahead of even pace',
    'chaserates.paceBehind': '{runs} runs behind even pace',
    'chaserates.paceLevel': 'Exactly on even pace',
    'chaserates.crossovers': 'Rate crossovers',
    'chaserates.crossedAhead': '{team} moved ahead of the required pace after over {over}',
    'chaserates.crossedBehind': '{team} slipped behind the required pace after over {over}',
    'chaserates.noCrossoverAhead': '{team} stayed ahead of the required pace after every over',
    'chaserates.noCrossoverBehind': '{team} stayed behind the required pace after every over',
    'chaserates.biggestSpike': 'Biggest required-rate jump: {from} → {to} after over {over}',
    'chaserates.biggestRelief': 'Biggest relief: {from} → {to} after over {over}',
    'chaserates.oversAhead': 'Overs ahead: {ahead} · behind: {behind} · level: {level}',
    'chaserates.lastFive': 'Last 5 overs: {runs} runs at {rate} an over',
    'chaserates.over': 'Over',
    'chaserates.score': 'Score',
    'chaserates.thisOver': 'This over',
    'chaserates.gap': 'Gap',
    'chaserates.need': 'Need',
    'chaserates.standing': 'Standing',
    'chaserates.ahead': 'Ahead',
    'chaserates.behind': 'Behind',
    'chaserates.level': 'Level',
    'chaserates.won': 'Target reached',
    'chaserates.lost': 'Fell short',
    'chaserates.tied': 'Tied on par',
    'chaserates.start': 'Start',
    'chaserates.revised': 'Rain revision',
    'chaserates.inProgress': 'in progress',
    'chaserates.needOff': '{runs} off {balls}',
    'chaserates.chartAria': 'Required rate versus current rate by over',
    'chaserates.tableSummary': 'Chase rates by over (table)',
    'chaserates.empty': 'The chase rate tracker appears once the chase begins.',
    'chaserates.note': 'Current rate is runs per over scored so far; required rate is runs per over still needed. “Even pace” is the straight-line par score for comparison — the rain par score stays the resource-based figure.'
  };

  function isWicketBall(b) {
    return !!(b && b.wicket && b.wicket.type !== 'retiredhurt');
  }
  function ballRuns(b) {
    if (b && b.computed) return b.computed.totalRuns || 0;
    var r = (b && b.batRuns) || 0;
    r += (b && b.extraRuns) || 0;
    if (b && (b.extraType === 'wide' || b.extraType === 'noball')) r += 1;
    return r;
  }
  function ballLegal(b) {
    if (b && b.computed) return !!b.computed.isLegal;
    return !(b && (b.extraType === 'wide' || b.extraType === 'noball'));
  }

  function initialOversQuota(state, cfg, s) {
    var balls = (state && state.balls) || [];
    var firstRev = null;
    for (var i = 0; i < balls.length; i++) {
      if (balls[i] && balls[i].type === 'revision') { firstRev = balls[i]; break; }
    }
    if (!firstRev) {
      return cfg.oversLimit != null ? Number(cfg.oversLimit) : s.oversQuota;
    }
    if (firstRev.prevOversLimitSet) {
      return firstRev.prevOversLimit == null ? null : Number(firstRev.prevOversLimit);
    }
    var snap = firstRev.revisedTarget;
    if (snap && snap.history && snap.history.length) {
      var h0 = snap.history[0];
      if (h0.appliedAt === 'innings-break') return Number(h0.ballsRemainingAfter) / 6;
      return (Number(h0.ballsBowled) + Number(h0.ballsRemainingBefore)) / 6;
    }
    var settings = (state && state.settings) || cfg.settings || {};
    if (settings.oversPerInnings != null) return Number(settings.oversPerInnings);
    return cfg.oversLimit != null ? Number(cfg.oversLimit) : s.oversQuota;
  }

  /*
   * computeChaseRates(state) — replay a chase state ball by
   * ball and take a rate point at the start, at every over
   * end, at every rain revision, and at the current ball.
   * Returns { available, reason?, target, oversQuota,
   *   totalBalls, points, overs, crossovers, peak, spike,
   *   relief, counts, lastFive, current, status } where
   *   points includes the start point and overs excludes it.
   */
  function computeChaseRates(state) {
    if (!state) return { available: false, reason: 'no-state', points: [], overs: [] };
    var s = Scoring.summary(state);
    var cfg = state.config || {};
    // The replay config carries the pre-revision target (a
    // revision only moves state.target), but applyRevision
    // rewrites cfg.oversLimit to the revised limit, so the
    // opening overs quota is recovered from the first
    // revision event itself: its prev* snapshot when stored,
    // else its revised-target history (an innings-break entry
    // gives the chase's starting overs; a mid-chase entry
    // gives balls bowled + balls remaining before it), else
    // the settings quota the chase started under.
    var target = cfg.target != null ? Number(cfg.target) : s.target;
    var oversQuota = initialOversQuota(state, cfg, s);
    if (target == null || !(target > 0)) {
      return { available: false, reason: 'no-target', points: [], overs: [] };
    }
    if (oversQuota == null || !isFinite(oversQuota) || oversQuota <= 0) {
      return { available: false, reason: 'unlimited-overs', points: [], overs: [] };
    }
    var maxWickets = s.maxWickets == null ? 10 : s.maxWickets;

    var runs = 0, wickets = 0, legalBalls = 0;
    var overRuns = 0, overWickets = 0, overLegal = 0;
    var points = [];
    var recent = []; // {runs, legal} per ball, for the last-5-overs rate

    function snapshot(kind) {
      var totalBalls = Math.round(oversQuota * 6);
      var ballsRemaining = Math.max(0, totalBalls - legalBalls);
      var runsNeeded = target - runs;
      var currentRate = legalBalls > 0 ? runs / (legalBalls / 6) : null;
      var status, requiredRate;
      if (runsNeeded <= 0) {
        status = 'won'; requiredRate = 0;
      } else if (ballsRemaining <= 0 || wickets >= maxWickets) {
        status = runsNeeded === 1 ? 'tied' : 'lost'; requiredRate = null;
      } else {
        requiredRate = runsNeeded / (ballsRemaining / 6);
        status = 'live';
      }
      var gap = (currentRate != null && requiredRate != null)
        ? round2(currentRate - requiredRate) : null;
      var standing = status;
      if (status === 'live') {
        standing = gap == null ? 'start' : (gap > 0.005 ? 'ahead' : (gap < -0.005 ? 'behind' : 'level'));
      }
      var linearPar = totalBalls > 0 ? target * (legalBalls / totalBalls) : 0;
      return {
        kind: kind,
        over: Math.ceil(legalBalls / 6),
        label: kind === 'start' ? 'Start'
          : kind === 'revision' ? 'Rain revision'
          : oversString(legalBalls),
        legalBalls: legalBalls,
        oversFloat: legalBalls / 6,
        runs: runs, wickets: wickets,
        runsInOver: overRuns, wicketsInOver: overWickets,
        overLegalBalls: overLegal,
        complete: kind === 'over',
        currentRate: currentRate == null ? null : round2(currentRate),
        requiredRate: requiredRate == null ? null : round2(requiredRate),
        gap: gap,
        runsNeeded: runsNeeded,
        ballsRemaining: ballsRemaining,
        paceDiff: round2(runs - linearPar),
        target: target, oversQuota: oversQuota, totalBalls: totalBalls,
        status: status, standing: standing
      };
    }

    points.push(snapshot('start'));
    var balls = state.balls || [];
    balls.forEach(function (b) {
      if (!b) return;
      if (b.type === 'revision') {
        if (b.target != null) target = Number(b.target);
        if (b.oversLimit != null) oversQuota = Number(b.oversLimit);
        points.push(snapshot('revision'));
        return;
      }
      if (b.type === 'swap' || b.type === 'impact') return;
      var r = ballRuns(b), legal = ballLegal(b);
      runs += r; overRuns += r;
      if (isWicketBall(b)) { wickets++; overWickets++; }
      if (legal) { legalBalls++; overLegal++; }
      recent.push({ runs: r, legal: legal });
      var terminal = runs >= target || wickets >= maxWickets ||
        legalBalls >= Math.round(oversQuota * 6);
      if (overLegal === 6 || terminal) {
        points.push(snapshot(overLegal === 6 ? 'over' : 'final'));
        overRuns = 0; overWickets = 0; overLegal = 0;
      }
    });
    // In-progress over (or a chase ended by declaration with
    // balls unused): close with a current-ball point.
    var last = points[points.length - 1];
    if (legalBalls > 0 && (last.legalBalls !== legalBalls || last.runs !== runs)) {
      points.push(snapshot(s.inningsEnded ? 'final' : 'live'));
    } else if (s.inningsEnded && last.status === 'live') {
      // Declared / ended early without reaching the target:
      // the innings is over, so judge it against par.
      var fin = snapshot('final');
      fin.status = fin.runsNeeded === 1 ? 'tied' : 'lost';
      fin.standing = fin.status;
      fin.requiredRate = null; fin.gap = null;
      points.push(fin);
    }

    var overs = points.filter(function (p) { return p.kind !== 'start'; });
    var current = points[points.length - 1];

    // Crossovers: the gap's sign flips between over points.
    var crossovers = [];
    var lastSign = 0;
    overs.forEach(function (p) {
      if (p.gap == null) return;
      var sign = p.gap > 0.005 ? 1 : (p.gap < -0.005 ? -1 : 0);
      if (sign !== 0) {
        if (lastSign !== 0 && sign !== lastSign) {
          crossovers.push({ over: p.over, label: p.label, to: sign > 0 ? 'ahead' : 'behind',
            runs: p.runs, wickets: p.wickets });
        }
        lastSign = sign;
      }
    });

    // Peak required rate, biggest jump and biggest relief
    // (terminal drops to 0 / null never count as relief).
    var peak = null, spike = null, relief = null;
    points.forEach(function (p, i) {
      if (p.requiredRate != null && p.status === 'live' || (p.requiredRate != null && p.kind === 'start')) {
        if (!peak || p.requiredRate > peak.requiredRate) {
          peak = { requiredRate: p.requiredRate, over: p.over, label: p.label };
        }
      }
      if (i > 0) {
        var prev = points[i - 1];
        if (prev.requiredRate != null && p.requiredRate != null && p.status === 'live') {
          var delta = round2(p.requiredRate - prev.requiredRate);
          if (delta > 0 && (!spike || delta > spike.delta)) {
            spike = { delta: delta, from: prev.requiredRate, to: p.requiredRate, over: p.over, label: p.label };
          }
          if (delta < 0 && (!relief || delta < relief.delta)) {
            relief = { delta: delta, from: prev.requiredRate, to: p.requiredRate, over: p.over, label: p.label };
          }
        }
      }
    });

    var counts = { ahead: 0, behind: 0, level: 0 };
    overs.forEach(function (p) {
      if (p.standing === 'ahead') counts.ahead++;
      else if (p.standing === 'behind') counts.behind++;
      else if (p.standing === 'level') counts.level++;
    });

    // Last 5 overs (30 legal balls) scoring rate.
    var l5Runs = 0, l5Legal = 0;
    for (var i = recent.length - 1; i >= 0 && l5Legal < 30; i--) {
      l5Runs += recent[i].runs;
      if (recent[i].legal) l5Legal++;
    }
    var lastFive = l5Legal > 0
      ? { runs: l5Runs, legalBalls: l5Legal, rate: round2(l5Runs / (l5Legal / 6)) }
      : null;

    return {
      available: true,
      target: target, oversQuota: oversQuota,
      totalBalls: Math.round(oversQuota * 6),
      openingRequiredRate: points[0].requiredRate,
      points: points, overs: overs, current: current,
      crossovers: crossovers, peak: peak, spike: spike, relief: relief,
      counts: counts, lastFive: lastFive,
      status: current.status,
      inningsEnded: !!s.inningsEnded
    };
  }

  /* Nice axis ticks: smallest 1/2/5 step covering maxValue. */
  function niceTicks(maxValue, targetCount) {
    var target = targetCount || 5;
    if (!(maxValue > 0)) return { max: 1, step: 1, ticks: [0, 1] };
    var rawStep = maxValue / target;
    var mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
    var step = [1, 2, 5, 10].map(function (m) { return m * mag; })
      .filter(function (st) { return st >= rawStep; })[0] || 10 * mag;
    var max = Math.ceil(maxValue / step) * step;
    if (max === maxValue) max += step;
    var ticks = [];
    for (var v = 0; v <= max + 1e-9; v += step) ticks.push(round2(v));
    return { max: max, step: step, ticks: ticks };
  }

  var W = 720, H = 280, M = { left: 40, right: 16, top: 18, bottom: 34 };

  /*
   * rateChartSVG(model, opts) — two lines by over: current
   * rate (chasing team's colour) and required rate (dashed,
   * defending colour / magenta). Wicket overs get a dot on
   * the current-rate line, crossovers a ring, rain revisions
   * a vertical dashed marker. opts: { chaseColor,
   * defendColor, chaseTeam, labels }.
   */
  function rateChartSVG(model, opts) {
    opts = opts || {};
    if (!model || !model.available || !model.overs.length) return '';
    var L = opts.labels || {};
    var chaseColor = validColor(opts.chaseColor) || '#C2185B';
    var defendColor = validColor(opts.defendColor) || '#0A1A33';
    var maxRate = 0;
    model.points.forEach(function (p) {
      if (p.currentRate != null) maxRate = Math.max(maxRate, p.currentRate);
      if (p.requiredRate != null) maxRate = Math.max(maxRate, p.requiredRate);
    });
    var ticks = niceTicks(maxRate, 5);
    var xMax = Math.max(1, Math.ceil(Math.max(model.oversQuota || 0,
      model.current ? model.current.oversFloat : 0)));
    function xOf(ovF) { return M.left + (W - M.left - M.right) * (ovF / xMax); }
    function yOf(v) { return M.top + (H - M.top - M.bottom) * (1 - clamp(v, 0, ticks.max) / ticks.max); }
    function n2(v) { return Math.round(v * 100) / 100; }

    var body = '';
    ticks.ticks.forEach(function (v) {
      var y = n2(yOf(v));
      body += '<line class="chart-grid" x1="' + M.left + '" y1="' + y + '" x2="' + (W - M.right) + '" y2="' + y + '"/>' +
        '<text class="chart-axis-text" x="' + (M.left - 6) + '" y="' + n2(y + 3) + '" text-anchor="end">' + v + '</text>';
    });
    body += '<line class="chart-axis" x1="' + M.left + '" y1="' + (H - M.bottom) + '" x2="' + (W - M.right) + '" y2="' + (H - M.bottom) + '"/>';
    body += '<text class="chart-axis-title" x="' + M.left + '" y="12">' +
      esc(L.rateAxis || 'Runs per over') + '</text>';
    var xEvery = xMax <= 12 ? 1 : (xMax <= 25 ? 2 : 5);
    for (var x = 0; x <= xMax; x += xEvery) {
      body += '<text class="chart-axis-text" x="' + n2(xOf(x)) + '" y="' + (H - M.bottom + 16) + '" text-anchor="middle">' + x + '</text>';
    }
    body += '<text class="chart-axis-title" x="' + n2(M.left + (W - M.left - M.right) / 2) + '" y="' + (H - 4) + '" text-anchor="middle">' +
      esc(L.overAxis || 'Over') + '</text>';

    // Rain-revision markers.
    model.points.forEach(function (p) {
      if (p.kind !== 'revision') return;
      var rx = n2(xOf(p.oversFloat));
      body += '<line class="chaserates-revision" x1="' + rx + '" y1="' + M.top + '" x2="' + rx + '" y2="' + (H - M.bottom) + '"/>' +
        '<text class="chart-axis-text" x="' + rx + '" y="' + (M.top + 8) + '" text-anchor="middle">' +
        esc(L.revisedShort || 'Revised') + '</text>';
    });

    function linePoints(key) {
      return model.points.filter(function (p) { return p[key] != null; })
        .map(function (p) { return n2(xOf(p.oversFloat)) + ',' + n2(yOf(p[key])); }).join(' ');
    }
    var rrrPts = linePoints('requiredRate');
    var crrPts = linePoints('currentRate');
    if (rrrPts) {
      body += '<polyline class="chaserates-line chaserates-rrr" style="stroke:' + defendColor +
        '" points="' + rrrPts + '"><title>' + esc(L.requiredRate || 'Required rate') + '</title></polyline>';
    }
    if (crrPts) {
      body += '<polyline class="chaserates-line chaserates-crr" style="stroke:' + chaseColor +
        '" points="' + crrPts + '"><title>' + esc(L.currentRate || 'Current rate') + '</title></polyline>';
    }
    // Wicket dots + crossover rings on the current-rate line.
    var crossoverOvers = {};
    (model.crossovers || []).forEach(function (c) { crossoverOvers[c.over] = true; });
    model.overs.forEach(function (p) {
      if (p.currentRate == null) return;
      var cx = n2(xOf(p.oversFloat)), cy = n2(yOf(p.currentRate));
      if (p.wicketsInOver > 0) {
        body += '<circle class="chart-wicket-dot" cx="' + cx + '" cy="' + cy + '" r="3.5"><title>' +
          esc('Over ' + p.over + ': ' + p.wicketsInOver + ' wicket' + (p.wicketsInOver === 1 ? '' : 's') +
            ' fell (' + p.runs + '/' + p.wickets + ')') + '</title></circle>';
      }
      if (crossoverOvers[p.over]) {
        body += '<circle class="chaserates-crossover" cx="' + cx + '" cy="' + cy + '" r="6"><title>' +
          esc('Crossover after over ' + p.over) + '</title></circle>';
      }
    });
    // End labels.
    var cur = model.current;
    if (cur) {
      if (cur.currentRate != null) {
        body += '<text class="chart-end-label" style="fill:' + chaseColor + '" x="' +
          n2(Math.min(xOf(cur.oversFloat) + 6, W - M.right - 2)) + '" y="' +
          n2(Math.max(M.top + 10, yOf(cur.currentRate) - 6)) + '" text-anchor="' +
          (xOf(cur.oversFloat) > W - M.right - 90 ? 'end' : 'start') + '">' +
          esc((L.currentShort || 'CRR') + ' ' + cur.currentRate.toFixed(2)) + '</text>';
      }
      if (cur.requiredRate != null && cur.status === 'live') {
        body += '<text class="chart-end-label" style="fill:' + defendColor + '" x="' +
          n2(Math.min(xOf(cur.oversFloat) + 6, W - M.right - 2)) + '" y="' +
          n2(Math.min(H - M.bottom - 4, yOf(cur.requiredRate) + 14)) + '" text-anchor="' +
          (xOf(cur.oversFloat) > W - M.right - 90 ? 'end' : 'start') + '">' +
          esc((L.requiredShort || 'RRR') + ' ' + cur.requiredRate.toFixed(2)) + '</text>';
      }
    }

    var desc = (opts.chaseTeam || 'Chasing team') + ': ' + model.overs.map(function (p) {
      return 'after over ' + p.over + ' ' + p.runs + '/' + p.wickets +
        (p.currentRate != null ? ', scoring at ' + p.currentRate.toFixed(2) : '') +
        (p.requiredRate != null && p.status === 'live' ? ', needing ' + p.requiredRate.toFixed(2) : '');
    }).join('; ') + '.';
    return '<svg class="chart-svg chaserates-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' +
      esc(L.chartAria || 'Required rate versus current rate by over') + '" preserveAspectRatio="xMidYMid meet">' +
      '<title>' + esc(L.chartAria || 'Required rate versus current rate by over') + '</title><desc>' +
      esc(desc) + '</desc>' + body + '</svg>';
  }

  function fmtRate(v, num) {
    return v == null ? '—' : num(v.toFixed(2));
  }

  /*
   * chaseRatesHTML(state, opts) — the scorecard block: verdict
   * hero, rate chart, crossover/spike notes and a per-over
   * table. opts: { chaseTeam, defendTeam, chaseColor,
   * defendColor, t, num }. Returns '' when the innings is not
   * a chase or no ball has been bowled yet.
   */
  function chaseRatesHTML(state, opts) {
    opts = opts || {};
    var model = computeChaseRates(state);
    if (!model.available || !model.overs.length) return '';
    var T = translator(opts);
    var num = opts.num || function (v) { return String(v == null ? '' : v); };
    var chaseTeam = opts.chaseTeam || 'Chasing team';
    var chaseColor = validColor(opts.chaseColor) || '#C2185B';
    var defendColor = validColor(opts.defendColor) || '#0A1A33';
    var cur = model.current;
    var ended = model.inningsEnded || cur.status !== 'live';

    var verdict;
    if (cur.status === 'won') {
      verdict = T('chaserates.targetReached', { balls: num(cur.ballsRemaining) });
    } else if (cur.status === 'tied') {
      verdict = T('chaserates.tiedPar');
    } else if (cur.status === 'lost') {
      verdict = T('chaserates.fellShort', { runs: num(Math.max(0, cur.runsNeeded - 1)) });
    } else {
      verdict = T('chaserates.needLine', { team: chaseTeam, runs: num(cur.runsNeeded), balls: num(cur.ballsRemaining) });
    }
    var gapLine = '';
    if (cur.status === 'live' && cur.gap != null) {
      gapLine = cur.standing === 'ahead'
        ? T('chaserates.gapAhead', { rate: fmtRate(Math.abs(cur.gap), num) })
        : cur.standing === 'behind'
          ? T('chaserates.gapBehind', { rate: fmtRate(Math.abs(cur.gap), num) })
          : T('chaserates.gapLevel');
      var paceAbs = Math.abs(Math.round(cur.paceDiff));
      gapLine += ' · ' + (cur.paceDiff > 0.5
        ? T('chaserates.paceAhead', { runs: num(paceAbs) })
        : cur.paceDiff < -0.5
          ? T('chaserates.paceBehind', { runs: num(paceAbs) })
          : T('chaserates.paceLevel'));
    }

    var html = '<div class="chaserates"><div class="win-head"><strong>' +
      esc(T(ended ? 'chaserates.finalTitle' : 'chaserates.title')) + '</strong>' +
      '<span class="badge">' + esc(verdict) + '</span></div>';
    html += '<div class="chaserates-tiles">' +
      '<span class="chaserates-tile"><span class="chaserates-dot" style="background:' + chaseColor + '"></span>' +
      esc(T('chaserates.currentRate')) + ' <strong>' + fmtRate(cur.currentRate, num) + '</strong></span>' +
      '<span class="chaserates-tile"><span class="chaserates-dot chaserates-dot-rrr" style="background:' + defendColor + '"></span>' +
      esc(T('chaserates.requiredRate')) + ' <strong>' +
      (cur.status === 'live' ? fmtRate(cur.requiredRate, num) : '—') + '</strong></span>' +
      '<span class="chaserates-tile">' + esc(T('chaserates.openingRequired')) + ' <strong>' +
      fmtRate(model.openingRequiredRate, num) + '</strong></span>' +
      (model.peak ? '<span class="chaserates-tile">' + esc(T('chaserates.peakRequired')) + ' <strong>' +
        esc(T('chaserates.peakAt', { rate: fmtRate(model.peak.requiredRate, num), over: num(model.peak.over) })) + '</strong></span>' : '') +
      '</div>';
    if (gapLine) html += '<p class="small" style="margin:.3rem 0">' + esc(gapLine) + '</p>';

    html += rateChartSVG(model, {
      chaseColor: chaseColor, defendColor: defendColor, chaseTeam: chaseTeam,
      labels: {
        chartAria: T('chaserates.chartAria'), currentRate: T('chaserates.currentRate'),
        requiredRate: T('chaserates.requiredRate'), overAxis: T('chaserates.over'),
        revisedShort: T('chaserates.revised')
      }
    });

    var notes = [];
    if (model.spike) {
      notes.push(T('chaserates.biggestSpike', { from: fmtRate(model.spike.from, num),
        to: fmtRate(model.spike.to, num), over: num(model.spike.over) }));
    }
    if (model.relief) {
      notes.push(T('chaserates.biggestRelief', { from: fmtRate(model.relief.from, num),
        to: fmtRate(model.relief.to, num), over: num(model.relief.over) }));
    }
    if (model.lastFive && cur.status === 'live') {
      notes.push(T('chaserates.lastFive', { runs: num(model.lastFive.runs), rate: fmtRate(model.lastFive.rate, num) }));
    }
    notes.push(T('chaserates.oversAhead', { ahead: num(model.counts.ahead),
      behind: num(model.counts.behind), level: num(model.counts.level) }));
    html += '<p class="small">' + notes.map(esc).join(' · ') + '</p>';

    if (model.crossovers.length) {
      html += '<h4>' + esc(T('chaserates.crossovers')) + '</h4><ul class="chaserates-crossovers">' +
        model.crossovers.map(function (c) {
          return '<li>' + esc(T(c.to === 'ahead' ? 'chaserates.crossedAhead' : 'chaserates.crossedBehind',
            { team: chaseTeam, over: num(c.over) })) + ' (' + num(c.runs) + '/' + num(c.wickets) + ')</li>';
        }).join('') + '</ul>';
    } else if (model.counts.ahead > 0 && model.counts.behind === 0) {
      html += '<p class="small muted">' + esc(T('chaserates.noCrossoverAhead', { team: chaseTeam })) + '</p>';
    } else if (model.counts.behind > 0 && model.counts.ahead === 0) {
      html += '<p class="small muted">' + esc(T('chaserates.noCrossoverBehind', { team: chaseTeam })) + '</p>';
    }

    // Per-over table (prints with the scorecard).
    var rows = model.points.map(function (p) {
      var standingLabel = p.kind === 'start' ? T('chaserates.start')
        : p.kind === 'revision' ? T('chaserates.revised')
        : p.standing === 'won' ? T('chaserates.won')
        : p.standing === 'lost' ? T('chaserates.lost')
        : p.standing === 'tied' ? T('chaserates.tied')
        : p.standing === 'ahead' ? T('chaserates.ahead')
        : p.standing === 'behind' ? T('chaserates.behind')
        : T('chaserates.level');
      var need = p.status === 'live'
        ? T('chaserates.needOff', { runs: num(p.runsNeeded), balls: num(p.ballsRemaining) })
        : '—';
      var overLabel = p.kind === 'start' ? T('chaserates.start')
        : p.kind === 'revision' ? num(p.label === 'Rain revision' ? oversString(p.legalBalls) : p.label)
        : num(p.label);
      return '<tr' + (p.standing === 'ahead' ? ' class="chaserates-ahead-row"'
        : p.standing === 'behind' ? ' class="chaserates-behind-row"' : '') + '>' +
        '<td class="num">' + esc(overLabel) +
        (p.kind === 'live' ? ' <span class="small muted">(' + esc(T('chaserates.inProgress')) + ')</span>' : '') + '</td>' +
        '<td class="num">' + num(p.runs) + '/' + num(p.wickets) + '</td>' +
        '<td class="num">' + (p.kind === 'start' ? '—' : num(p.runsInOver) + (p.wicketsInOver ? ' (' + num(p.wicketsInOver) + 'W)' : '')) + '</td>' +
        '<td class="num">' + fmtRate(p.currentRate, num) + '</td>' +
        '<td class="num">' + (p.status === 'live' || p.kind === 'start' ? fmtRate(p.requiredRate, num) : '—') + '</td>' +
        '<td class="num">' + (p.gap == null ? '—' : (p.gap > 0 ? '+' : '') + fmtRate(p.gap, num)) + '</td>' +
        '<td class="num">' + esc(need) + '</td>' +
        '<td><span class="badge chaserates-badge-' + esc(p.standing) + '">' + esc(standingLabel) + '</span></td></tr>';
    }).join('');
    html += '<details class="chart-data" open><summary>' + esc(T('chaserates.tableSummary')) + '</summary>' +
      '<div class="table-wrap"><table><thead><tr>' +
      '<th class="num">' + esc(T('chaserates.over')) + '</th>' +
      '<th class="num">' + esc(T('chaserates.score')) + '</th>' +
      '<th class="num">' + esc(T('chaserates.thisOver')) + '</th>' +
      '<th class="num">' + esc(T('chaserates.currentRate')) + '</th>' +
      '<th class="num">' + esc(T('chaserates.requiredRate')) + '</th>' +
      '<th class="num">' + esc(T('chaserates.gap')) + '</th>' +
      '<th class="num">' + esc(T('chaserates.need')) + '</th>' +
      '<th>' + esc(T('chaserates.standing')) + '</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div></details>';
    html += '<p class="small muted win-note">' + esc(T('chaserates.note')) + '</p></div>';
    return html;
  }

  /* One-line rate summary for share text (live chases only). */
  function chaseRateLine(state, chaseTeam) {
    var model = computeChaseRates(state);
    if (!model.available || !model.overs.length) return '';
    var cur = model.current;
    if (cur.status !== 'live' || cur.currentRate == null || cur.requiredRate == null) return '';
    return 'Chase rates: ' + (chaseTeam || 'Chasing team') + ' scoring at ' +
      cur.currentRate.toFixed(2) + ' an over, need ' + cur.requiredRate.toFixed(2) +
      ' (' + (cur.standing === 'ahead' ? 'ahead of' : cur.standing === 'behind' ? 'behind' : 'level with') +
      ' the required pace)';
  }

  var api = {
    computeChaseRates: computeChaseRates,
    rateChartSVG: rateChartSVG,
    chaseRatesHTML: chaseRatesHTML,
    chaseRateLine: chaseRateLine,
    niceTicks: niceTicks,
    EN: EN
  };
  if (inNode) module.exports = api;
  else global.ChaseRates = api;
})(typeof window !== 'undefined' ? window : this);
