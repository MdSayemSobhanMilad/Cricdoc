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
 *   Resource remaining R = (ballsLeft / totalBalls)^0.85 ×
 *   (wicketsInHand / maxWickets)^0.35 — the SAME resource model
 *   as the rain revised-target calculator (js/revisedtarget.js),
 *   so the predictor and the par score shown to users agree.
 *   Need share N = (runsNeeded − 0.5) / (target − 0.5): the
 *   midpoint between the tie score and the winning score. The
 *   core logit is 2.4 × ln(R / N). Par relationship: the
 *   revised-target par score is (target − 1) × (1 − R) in the
 *   continuous model, and at exactly that score R = N, so the
 *   resource logit is 0 and chase and defend shares are equal
 *   (apart from the small tie carve-out); whole-run flooring of
 *   par and the capped momentum term can move the shares a few
 *   points either side of par.
 *   Opening prior: a chase does not always open at 50%. Before
 *   a ball is bowled the estimate compares the target with a
 *   par-for-format reference total E0 = oversQuota × refRate,
 *   refRate = clamp(12 − 1.3 × ln(oversQuota), 5, 13) runs per
 *   over (≈162 in 20 overs, ≈41 in 4 overs, 12 in a super
 *   over). The prior logit is 2.4 × ln(E0 / target), weighted
 *   by R⁴ so it fades fast as resource is consumed and
 *   observed scoring takes over (under a tenth of its opening
 *   weight once half the resource is used, so mid-chase par
 *   is governed by the resource term): a par-for-format
 *   target opens near 50%, a steep target opens below, a
 *   small target above.
 *   A capped momentum term (±0.4 logit) nudges the estimate
 *   by the recent scoring rate (last 30 legal balls, or the
 *   current rate early on) versus the par-trajectory rate —
 *   the rate at which the revised-target par score has been
 *   accumulating — so a side scoring exactly at par pace gets
 *   no momentum nudge either way. A small
 *   tie share is carved out when the finish could plausibly
 *   land exactly on par (it peaks late with the scores close),
 *   so chase + tie + defend = 100%. While the result is still
 *   undecided every outcome that remains possible is clamped
 *   to 1–99% (defend is impossible, and stays 0%, when one run
 *   wins and anything less ties). Terminal states are exact:
 *   target reached = 100% chase, all out / balls exhausted
 *   short of par = 100% defend, finishing on par = 100% tie.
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

  var BALLS_EXPONENT = 0.85; // matches js/revisedtarget.js
  var WICKETS_EXPONENT = 0.35; // matches js/revisedtarget.js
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

  /* Par-for-format reference scoring rate (runs per over) and
   * reference total for the opening prior (see header). */
  function referenceRate(oversQuota) {
    return clamp(12 - 1.3 * Math.log(Math.max(oversQuota, 0.5)), 5, 13);
  }
  function referenceTotal(oversQuota) {
    return oversQuota * referenceRate(oversQuota);
  }
  /* Opening-prior logit: target vs the par-for-format total. */
  function priorLogit(target, oversQuota) {
    return LOGIT_SCALE * Math.log(referenceTotal(oversQuota) / target);
  }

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
      // Need share at the tie/win midpoint, so scoring exactly
      // at revised-target par gives resource == needShare (see
      // header). resource > 0 here (balls and wickets remain).
      var needShare = (runsNeeded - 0.5) / (target - 0.5);
      var logit = LOGIT_SCALE * Math.log(resource / needShare);
      // Opening prior (target vs par-for-format total), fading
      // with resource consumed so mid-chase par is governed by
      // the resource term alone.
      var priorWeight = resource * resource * resource * resource; // R^4: opening prior, rapidly superseded
      logit += priorLogit(target, oversQuota) * priorWeight;
      // Momentum: recent rate vs required rate, capped.
      var pace = (input.recentRate != null && input.recentBalls >= 12)
        ? Number(input.recentRate)
        : (legalBalls >= 12 ? currentRate : null);
      if (pace != null && legalBalls > 0) {
        // Par-trajectory rate: par score so far per over bowled.
        // At exactly par pace momentum is zero, keeping the
        // predictor level with revised-target par.
        var parPace = ((target - 1) * (1 - resource)) / (legalBalls / 6);
        logit += clamp(MOMENTUM_WEIGHT * (pace - parPace), -MOMENTUM_CAP, MOMENTUM_CAP);
      }
      var pChaseRaw = logistic(logit);
      var pTie = tieShare(runsNeeded, ballsRemaining);
      tie = round1(pTie * 100);
      chase = round1((1 - pTie) * pChaseRaw * 100);
      defend = round1(100 - tie - chase);
      // Live clamp: no outcome that is still possible reads 0
      // or 100 before the result is decided. Defend is only
      // possible when finishing below par is possible
      // (runsNeeded > 1); with 1 needed, anything less ties.
      var defendPossible = runsNeeded > 1;
      tie = clamp(tie, 1, 99);
      chase = clamp(chase, 1, 99);
      if (defendPossible) {
        defend = round1(100 - tie - chase);
        if (defend < 1) {
          var deficit = round1(1 - defend);
          var fromChase = Math.min(deficit, round1(chase - 1));
          chase = round1(chase - fromChase);
          tie = round1(tie - (deficit - fromChase));
          defend = 1;
        } else if (defend > 99) {
          chase = round1(chase + (defend - 99));
          defend = 99;
        }
      } else {
        defend = 0;
        chase = clamp(round1(100 - tie), 1, 99);
        tie = round1(100 - chase);
      }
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
        Math.round(((runsNeeded - 0.5) / (target - 0.5)) * 100) + '% of the target still to score');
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
    referenceTotal: referenceTotal,
    priorLogit: priorLogit,
    METHOD_NOTE: METHOD_NOTE
  };
  if (inNode) module.exports = api;
  else global.WinPredictor = api;
})(typeof window !== 'undefined' ? window : this);
