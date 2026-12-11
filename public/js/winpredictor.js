/*
 * winpredictor.js — Live win predictor: a transparent chase
 * win-probability estimate that updates after every ball, plus a
 * first-innings projected total.
 *
 * Pure module (no DOM): loadable in the browser
 * (window.WinPredictor) and in Node (module.exports). No new
 * stored data — everything derives from the replayed innings
 * state (js/scoring.js summary + stored balls), so existing live
 * and completed matches get the predictor immediately, and
 * undo/redo simply recompute it. Rain revisions are honoured:
 * the history replays the target/overs changes recorded in the
 * ball log, so earlier balls are never re-judged.
 *
 * HOW THE CHASE ESTIMATE WORKS (stated on the scorecard)
 *   Resource remaining R = (ballsLeft / totalBalls)^0.70 ×
 *   (wicketsInHand / maxWickets)^0.50 — the share of the chase
 *   still available, weighing balls a little more than wickets.
 *   Runs-needed share N = runsNeeded / target.
 *   The core logit is 2.4 × ln(R / N): at the start of a chase
 *   R = N = 1, so the estimate opens at 50%; needing few runs
 *   with plenty of resource pushes it up, a steep required rate
 *   with wickets down pushes it down. A capped momentum term
 *   (±0.4 logit) nudges it by the recent scoring rate (last 30
 *   legal balls, or the current rate early on) versus the
 *   required rate. A small tie share is carved out when the
 *   finish could plausibly land exactly on par (it peaks late
 *   with the scores close), so chase + tie + defend = 100%.
 *   Terminal states are exact: target reached = 100% chase,
 *   all out / balls exhausted short of par = 100% defend,
 *   finishing on par = 100% tie.
 *
 * The projected score blends the par rate (target ÷ overs) with
 * the rate actually being scored at, damped by wickets in hand.
 * The first-innings projection uses the same blend against the
 * current rate and shows a low–high range instead of a single
 * number. Super-over chases (6 balls, 2 wickets) work through
 * the same maths. Unlimited-overs innings have no predictor —
 * the module says why instead of guessing.
 */
(function (global) {
  'use strict';

  var inNode = (typeof module !== 'undefined' && module.exports);
  var Scoring = inNode ? require('./scoring.js') : global.Scoring;

  var BALLS_EXPONENT = 0.70;
  var WICKETS_EXPONENT = 0.50;
  var LOGIT_SCALE = 2.4;
  var MOMENTUM_CAP = 0.4;
  var MOMENTUM_WEIGHT = 0.12;

  var METHOD_NOTE = 'Estimate from runs, wickets and balls remaining, the required rate ' +
    'and recent scoring — it updates after every ball and is a guide, not a guarantee.';

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function round1(v) { return Math.round(v * 10) / 10; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function oversString(legalBalls) {
    return Math.floor(legalBalls / 6) + '.' + (legalBalls % 6);
  }

  /* Resource remaining, 0..1 (see header). */
  function resourceRemaining(ballsLeft, totalBalls, wicketsInHand, maxWickets) {
    if (!totalBalls || totalBalls <= 0 || !maxWickets || maxWickets <= 0) return 0;
    var b = clamp(ballsLeft / totalBalls, 0, 1);
    var w = clamp(wicketsInHand / maxWickets, 0, 1);
    return Math.pow(b, BALLS_EXPONENT) * Math.pow(w, WICKETS_EXPONENT);
  }

  function logistic(x) { return 1 / (1 + Math.exp(-x)); }

  /* Tie share: meaningful only late with the scores close to par. */
  function tieShare(runsNeeded, ballsLeft) {
    var close = Math.exp(-Math.abs(runsNeeded - 1) / 6);
    var late = Math.exp(-Math.max(0, ballsLeft) / 24);
    return clamp(0.005 + 0.09 * close * late, 0, 0.12);
  }

  function verdictFor(chasePct, defendPct, tiePct) {
    if (tiePct >= 99.5) return { favourite: 'tie', label: 'Match tied' };
    var lead = Math.max(chasePct, defendPct);
    var side = chasePct >= defendPct ? 'chase' : 'defend';
    if (lead >= 99.5) return { favourite: side, label: side === 'chase' ? 'Chase complete' : 'Defended' };
    if (lead >= 75) return { favourite: side, label: 'Strong favourites' };
    if (lead >= 60) return { favourite: side, label: 'Favourites' };
    if (lead >= 55) return { favourite: side, label: 'Slight edge' };
    return { favourite: 'even', label: 'Evenly poised' };
  }

  /*
   * chaseWinProbability(input)
   * input: { target, runs, wickets, legalBalls, oversQuota,
   *   maxWickets, recentRate (runs per over over the last ≤30 legal
   *   balls, or null), recentBalls, inningsEnded }
   * Returns { available, reason?, chaseWinPct, defendWinPct,
   *   tiePct, runsNeeded, ballsRemaining, wicketsInHand,
   *   requiredRate, parRate, currentRate, resourceRemainingPct,
   *   projectedScore, projectedMargin, favourite, label, factors,
   *   methodNote }
   */
  function chaseWinProbability(input) {
    input = input || {};
    var target = input.target == null ? null : Number(input.target);
    var oversQuota = input.oversQuota == null ? null : Number(input.oversQuota);
    var maxWickets = input.maxWickets == null ? 10 : Number(input.maxWickets);
    var runs = Number(input.runs) || 0;
    var wickets = Number(input.wickets) || 0;
    var legalBalls = Number(input.legalBalls) || 0;
    if (target == null || !(target > 0)) {
      return { available: false, reason: 'no-target', methodNote: METHOD_NOTE };
    }
    if (oversQuota == null || !isFinite(oversQuota) || oversQuota <= 0) {
      return { available: false, reason: 'unlimited-overs', methodNote: METHOD_NOTE };
    }
    var totalBalls = Math.round(oversQuota * 6);
    var ballsRemaining = Math.max(0, totalBalls - legalBalls);
    var wicketsInHand = Math.max(0, maxWickets - wickets);
    var runsNeeded = target - runs;
    var parRate = target / oversQuota;
    var currentRate = legalBalls > 0 ? runs / (legalBalls / 6) : 0;
    var requiredRate = ballsRemaining > 0 && runsNeeded > 0
      ? runsNeeded / (ballsRemaining / 6) : null;

    var chase = 0, defend = 0, tie = 0;
    var resource = resourceRemaining(ballsRemaining, totalBalls, wicketsInHand, maxWickets);
    if (runsNeeded <= 0) {
      chase = 100;
    } else if (ballsRemaining <= 0 || wicketsInHand <= 0) {
      if (runsNeeded === 1) tie = 100; else defend = 100;
    } else {
      var needShare = runsNeeded / target;
      var logit = LOGIT_SCALE * Math.log(resource / needShare);
      // Momentum: recent rate vs required rate, capped.
      var pace = (input.recentRate != null && input.recentBalls >= 12)
        ? Number(input.recentRate)
        : (legalBalls >= 12 ? currentRate : null);
      if (pace != null && requiredRate != null) {
        logit += clamp(MOMENTUM_WEIGHT * (pace - requiredRate), -MOMENTUM_CAP, MOMENTUM_CAP);
      }
      var pChaseRaw = logistic(logit);
      var pTie = tieShare(runsNeeded, ballsRemaining);
      tie = round1(pTie * 100);
      chase = round1((1 - pTie) * pChaseRaw * 100);
      defend = round1(100 - tie - chase);
      if (defend < 0) { chase = round1(chase + defend); defend = 0; }
    }

    // Projected final score at a blended, wickets-damped rate.
    var projectedScore = runs;
    if (runsNeeded > 0 && ballsRemaining > 0 && wicketsInHand > 0) {
      var pace2 = (input.recentRate != null && input.recentBalls >= 12)
        ? Number(input.recentRate)
        : (legalBalls >= 12 ? currentRate : parRate);
      var blend = legalBalls >= 18 ? parRate + (pace2 - parRate) * 0.35 : parRate;
      blend = clamp(blend, 0.6 * parRate, 1.35 * parRate);
      var wicketsFactor = 0.7 + 0.3 * (wicketsInHand / maxWickets);
      projectedScore = Math.round(runs + blend * wicketsFactor * (ballsRemaining / 6));
    }

    var verdict = verdictFor(chase, defend, tie);
    var factors = [];
    if (runsNeeded > 0 && ballsRemaining > 0 && wicketsInHand > 0) {
      factors.push('Need ' + runsNeeded + ' off ' + ballsRemaining + ' balls' +
        (requiredRate != null ? ' · required rate ' + requiredRate.toFixed(2) : ''));
      factors.push(wicketsInHand + (wicketsInHand === 1 ? ' wicket' : ' wickets') + ' in hand' +
        ' · scoring at ' + currentRate.toFixed(2) + ' an over');
      if (input.recentRate != null && input.recentBalls >= 12 && requiredRate != null) {
        factors.push('Last ' + input.recentBalls + ' balls: ' + Number(input.recentRate).toFixed(2) +
          ' an over (' + (Number(input.recentRate) >= requiredRate ? 'ahead of' : 'behind') + ' the required rate)');
      }
      factors.push('Resource remaining ' + Math.round(resource * 100) + '% for ' +
        Math.round((runsNeeded / target) * 100) + '% of the target still to score');
    } else if (runsNeeded <= 0) {
      factors.push('Target reached with ' + ballsRemaining + ' balls and ' +
        wicketsInHand + (wicketsInHand === 1 ? ' wicket' : ' wickets') + ' to spare');
    } else if (runsNeeded === 1) {
      factors.push('Scores level on par — the match is tied');
    } else {
      factors.push('Fell ' + (runsNeeded - 1) + ' runs short of par');
    }

    return {
      available: true,
      chaseWinPct: chase, defendWinPct: defend, tiePct: tie,
      runsNeeded: runsNeeded, ballsRemaining: ballsRemaining,
      wicketsInHand: wicketsInHand, requiredRate: requiredRate,
      parRate: parRate, currentRate: currentRate,
      resourceRemainingPct: Math.round(resource * 100),
      projectedScore: projectedScore,
      projectedMargin: projectedScore - (target - 1),
      favourite: verdict.favourite, label: verdict.label,
      factors: factors, methodNote: METHOD_NOTE
    };
  }

  /*
   * firstInningsProjection(input) — projected total range while
   * batting first. input: { runs, wickets, legalBalls, oversQuota,
   * maxWickets, recentRate, recentBalls, inningsEnded }
   */
  function firstInningsProjection(input) {
    input = input || {};
    var oversQuota = input.oversQuota == null ? null : Number(input.oversQuota);
    if (oversQuota == null || !isFinite(oversQuota) || oversQuota <= 0) {
      return { available: false, reason: 'unlimited-overs' };
    }
    var maxWickets = input.maxWickets == null ? 10 : Number(input.maxWickets);
    var runs = Number(input.runs) || 0;
    var wickets = Number(input.wickets) || 0;
    var legalBalls = Number(input.legalBalls) || 0;
    var totalBalls = Math.round(oversQuota * 6);
    var ballsRemaining = Math.max(0, totalBalls - legalBalls);
    var wicketsInHand = Math.max(0, maxWickets - wickets);
    var currentRate = legalBalls > 0 ? runs / (legalBalls / 6) : 0;
    if (input.inningsEnded || ballsRemaining <= 0 || wicketsInHand <= 0) {
      return { available: true, projected: runs, low: runs, high: runs,
        currentRate: currentRate, ballsRemaining: ballsRemaining,
        wicketsInHand: wicketsInHand, final: true };
    }
    var pace = (input.recentRate != null && input.recentBalls >= 12)
      ? Number(input.recentRate) : currentRate;
    var blend = legalBalls >= 18 ? 0.6 * pace + 0.4 * currentRate : currentRate;
    var wicketsFactor = 0.7 + 0.3 * (wicketsInHand / maxWickets);
    var expected = blend * wicketsFactor * (ballsRemaining / 6);
    return {
      available: true,
      projected: Math.round(runs + expected),
      low: Math.round(runs + expected * 0.85),
      high: Math.round(runs + expected * 1.15),
      currentRate: currentRate, ballsRemaining: ballsRemaining,
      wicketsInHand: wicketsInHand, final: false
    };
  }

  /* Recent scoring rate over the last ≤30 legal balls of a state. */
  function recentRateOf(state) {
    var balls = (state && state.balls) || [];
    var legalSeen = 0, runs = 0;
    for (var i = balls.length - 1; i >= 0 && legalSeen < 30; i--) {
      var b = balls[i];
      if (!b || b.type === 'revision' || b.type === 'swap' || b.type === 'impact') continue;
      runs += b.computed ? b.computed.totalRuns : 0;
      if (b.computed && b.computed.isLegal) legalSeen++;
    }
    return { recentBalls: legalSeen, recentRate: legalSeen > 0 ? runs / (legalSeen / 6) : null };
  }

  function inputFromState(state) {
    var s = Scoring.summary(state);
    var recent = recentRateOf(state);
    return {
      target: s.target, runs: s.runs, wickets: s.wickets,
      legalBalls: s.legalBalls, oversQuota: s.oversQuota,
      maxWickets: s.maxWickets, inningsEnded: s.inningsEnded,
      recentRate: recent.recentRate, recentBalls: recent.recentBalls,
      summary: s
    };
  }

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

  /*
   * historyFromState(state) — the chase win % after every ball,
   * replaying rain revisions at the point they were recorded.
   * Returns { points: [{ ballIndex, label, runs, wickets,
   *   legalBalls, chaseWinPct, defendWinPct, tiePct, description }],
   *   biggestSwing: { delta, fromPct, toPct, label, description } | null,
   *   startPct }
   */
  function historyFromState(state) {
    var points = [];
    if (!state) return { points: points, biggestSwing: null, startPct: null };
    var s = Scoring.summary(state);
    var cfg = state.config || {};
    // The replay config carries the pre-revision target/overs
    // limit (Scoring.configForInnings); revision events in the
    // log switch them at the recorded point. Fall back to the
    // summary values for hand-built states without a config.
    var target = cfg.target != null ? cfg.target : s.target;
    var oversQuota = cfg.oversLimit != null ? cfg.oversLimit : s.oversQuota;
    var maxWickets = s.maxWickets;
    if (target == null || oversQuota == null) return { points: points, biggestSwing: null, startPct: null };

    var runs = 0, wickets = 0, legalBalls = 0;
    var recentWindow = []; // {runs, legal} per ball for momentum
    function pctNow() {
      var legal = 0, rr = 0;
      for (var i = recentWindow.length - 1; i >= 0 && legal < 30; i--) {
        rr += recentWindow[i].runs;
        if (recentWindow[i].legal) legal++;
      }
      return chaseWinProbability({
        target: target, runs: runs, wickets: wickets, legalBalls: legalBalls,
        oversQuota: oversQuota, maxWickets: maxWickets,
        recentRate: legal > 0 ? rr / (legal / 6) : null, recentBalls: legal
      });
    }
    var start = pctNow();
    var startPct = start.available ? start.chaseWinPct : null;
    var prevPct = startPct;
    var biggestSwing = null;
    var balls = state.balls || [];
    balls.forEach(function (b, idx) {
      if (!b) return;
      if (b.type === 'revision') {
        if (b.target != null) target = Number(b.target);
        if (b.oversLimit != null) oversQuota = Number(b.oversLimit);
        return;
      }
      if (b.type === 'swap' || b.type === 'impact') return;
      var r = ballRuns(b), legal = ballLegal(b);
      runs += r;
      if (legal) legalBalls++;
      if (isWicketBall(b)) wickets++;
      recentWindow.push({ runs: r, legal: legal });
      var p = pctNow();
      if (!p.available) return;
      var desc = b.computed ? b.computed.description : '';
      var point = {
        ballIndex: idx, label: oversString(legalBalls), runs: runs,
        wickets: wickets, legalBalls: legalBalls,
        chaseWinPct: p.chaseWinPct, defendWinPct: p.defendWinPct,
        tiePct: p.tiePct, description: desc
      };
      points.push(point);
      if (prevPct != null) {
        var delta = round1(p.chaseWinPct - prevPct);
        if (!biggestSwing || Math.abs(delta) > Math.abs(biggestSwing.delta)) {
          biggestSwing = { delta: delta, fromPct: prevPct, toPct: p.chaseWinPct,
            label: point.label, description: desc, runs: runs, wickets: wickets };
        }
      }
      prevPct = p.chaseWinPct;
    });
    return { points: points, biggestSwing: biggestSwing, startPct: startPct };
  }

  /* SVG sparkline of the chase % history (50% dashed midline). */
  function sparklineSVG(history, opts) {
    opts = opts || {};
    var pts = (history && history.points) || [];
    if (pts.length < 2) return '';
    var w = 320, h = 64, pad = 4;
    var chaseColor = opts.chaseColor || '#C2185B';
    function x(i) { return pad + (w - pad * 2) * (i / (pts.length - 1)); }
    function y(pct) { return pad + (h - pad * 2) * (1 - clamp(pct, 0, 100) / 100); }
    var line = pts.map(function (p, i) { return x(i).toFixed(1) + ',' + y(p.chaseWinPct).toFixed(1); }).join(' ');
    var last = pts[pts.length - 1];
    return '<svg class="win-spark" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="' +
      esc(opts.ariaLabel || 'Win probability by ball') + '">' +
      '<line x1="' + pad + '" y1="' + y(50).toFixed(1) + '" x2="' + (w - pad) + '" y2="' + y(50).toFixed(1) +
      '" class="win-spark-mid" />' +
      '<polyline points="' + line + '" fill="none" stroke="' + esc(chaseColor) + '" stroke-width="2" />' +
      '<circle cx="' + x(pts.length - 1).toFixed(1) + '" cy="' + y(last.chaseWinPct).toFixed(1) +
      '" r="3" fill="' + esc(chaseColor) + '" /></svg>';
  }

  var DEFAULT_LABELS = {
    title: 'Win predictor', projectedScore: 'Projected score',
    projectedTotal: 'Projected total', tie: 'Tie',
    biggestSwing: 'Biggest swing', ball: 'ball', balls: 'balls',
    toChase: 'to win', chasing: 'chasing', defending: 'defending',
    howSwung: 'How the chase swung', final: 'Final',
    sparkAria: 'Chase win probability after each ball'
  };

  /*
   * predictorHTML(state, opts) — the scorecard / scoring-page
   * block. opts: { chaseTeam, defendTeam, chaseColor, defendColor,
   * labels, ended } — chaseTeam is the batting (chasing) side;
   * for a first innings pass defendTeam = the other side and the
   * projection block renders instead. Returns '' when there is
   * nothing meaningful to show (no balls yet in innings 1, or an
   * unlimited-overs chase).
   */
  function predictorHTML(state, opts) {
    opts = opts || {};
    var L = Object.assign({}, DEFAULT_LABELS, opts.labels || {});
    var input = inputFromState(state);
    var s = input.summary;
    var chaseTeam = opts.chaseTeam || 'Chasing team';
    var defendTeam = opts.defendTeam || 'Defending team';
    var chaseColor = opts.chaseColor || '#C2185B';
    var defendColor = opts.defendColor || '#0A1A33';

    if (s.target == null) {
      // First innings: projected total (only once balls exist).
      if (!s.legalBalls || s.inningsEnded) return '';
      var proj = firstInningsProjection(input);
      if (!proj.available) return '';
      return '<div class="win-predictor win-projection">' +
        '<div class="win-head"><strong>' + esc(L.title) + '</strong>' +
        '<span class="badge">' + esc(L.projectedTotal) + ' ' + proj.low + '–' + proj.high + '</span></div>' +
        '<p class="small" style="margin:.3rem 0">' + esc(chaseTeam) + ' ' + s.runs + '/' + s.wickets +
        ' (' + s.overs + ' ov) · ' + esc(L.projectedTotal.toLowerCase()) + ' <strong>' + proj.projected +
        '</strong> at the current pace with ' + proj.wicketsInHand +
        (proj.wicketsInHand === 1 ? ' wicket' : ' wickets') + ' in hand.</p>' +
        '<p class="small muted win-note">' + esc(METHOD_NOTE) + '</p></div>';
    }

    var p = chaseWinProbability(input);
    if (!p.available) return '';
    var history = historyFromState(state);
    var chaseW = clamp(p.chaseWinPct, 0, 100);
    var tieW = clamp(p.tiePct, 0, 100);
    var defendW = clamp(100 - chaseW - tieW, 0, 100);
    var favouriteTeam = p.favourite === 'chase' ? chaseTeam
      : p.favourite === 'defend' ? defendTeam : null;
    var headRight = p.favourite === 'tie' ? esc(L.tie)
      : favouriteTeam ? esc(favouriteTeam) + ' · ' + esc(p.label) : esc(p.label);
    var aria = chaseTeam + ' ' + Math.round(chaseW) + '%, ' +
      (tieW >= 1 ? L.tie + ' ' + Math.round(tieW) + '%, ' : '') +
      defendTeam + ' ' + Math.round(defendW) + '%';

    var html = '<div class="win-predictor">' +
      '<div class="win-head"><strong>' + esc(L.title) + '</strong>' +
      '<span class="badge">' + headRight + '</span></div>' +
      '<div class="win-bar" role="img" aria-label="' + esc(aria) + '">' +
      '<span class="win-seg win-seg-chase" style="width:' + chaseW + '%;background:' + esc(chaseColor) + '"></span>' +
      (tieW >= 0.5 ? '<span class="win-seg win-seg-tie" style="width:' + tieW + '%"></span>' : '') +
      '<span class="win-seg win-seg-defend" style="width:' + defendW + '%;background:' + esc(defendColor) + '"></span></div>' +
      '<div class="win-labels"><span><span class="win-dot" style="background:' + esc(chaseColor) + '"></span>' +
      esc(chaseTeam) + ' <strong>' + Math.round(chaseW) + '%</strong></span>' +
      (tieW >= 1 ? '<span class="muted">' + esc(L.tie) + ' ' + Math.round(tieW) + '%</span>' : '') +
      '<span><strong>' + Math.round(defendW) + '%</strong> ' + esc(defendTeam) +
      '<span class="win-dot" style="background:' + esc(defendColor) + '"></span></span></div>';
    if (!s.inningsEnded) {
      html += '<p class="small" style="margin:.3rem 0">' + esc(p.factors[0] || '') +
        ' · ' + esc(L.projectedScore) + ' <strong>' + p.projectedScore + '</strong></p>';
    }
    if (history.points.length >= 2) {
      html += sparklineSVG(history, { chaseColor: chaseColor, ariaLabel: L.sparkAria });
      if (history.biggestSwing && Math.abs(history.biggestSwing.delta) >= 5) {
        var sw = history.biggestSwing;
        html += '<p class="small muted" style="margin:.2rem 0">' + esc(L.biggestSwing) + ': ' +
          esc(chaseTeam) + ' ' + Math.round(sw.fromPct) + '% → ' + Math.round(sw.toPct) +
          '% at ' + sw.label + ' ov (' + sw.runs + '/' + sw.wickets +
          (sw.description ? ', ' + esc(sw.description) : '') + ')</p>';
      }
    }
    html += '<p class="small muted win-note">' + esc(METHOD_NOTE) + '</p></div>';
    return html;
  }

  /* One-line predictor text for share messages. */
  function predictorLine(state, chaseTeam, defendTeam) {
    if (!state) return '';
    var input = inputFromState(state);
    if (input.summary.target == null || input.summary.inningsEnded) return '';
    var p = chaseWinProbability(input);
    if (!p.available) return '';
    return 'Win predictor: ' + chaseTeam + ' ' + Math.round(p.chaseWinPct) + '% · ' +
      defendTeam + ' ' + Math.round(p.defendWinPct) + '%' +
      (p.tiePct >= 1 ? ' · Tie ' + Math.round(p.tiePct) + '%' : '');
  }

  var api = {
    chaseWinProbability: chaseWinProbability,
    firstInningsProjection: firstInningsProjection,
    historyFromState: historyFromState,
    predictorHTML: predictorHTML,
    predictorLine: predictorLine,
    sparklineSVG: sparklineSVG,
    resourceRemaining: resourceRemaining,
    METHOD_NOTE: METHOD_NOTE
  };
  if (inNode) module.exports = api;
  else global.WinPredictor = api;
})(typeof window !== 'undefined' ? window : this);
