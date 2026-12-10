/*
 * charts.js — Match charts: Manhattan (runs per over) and worm
 * (cumulative runs) for the match page.
 *
 * Pure data + SVG-string builders. No DOM access. Loadable in the
 * browser (window.Charts) and in Node (module.exports) via a
 * UMD-style guard, so tests/charts.test.js can exercise the exact
 * same code the UI uses.
 *
 * Input is a replayed scoring state (see scoring.js): charts derive
 * everything from state.balls' computed blocks, so no new stored
 * data is needed and every existing saved match charts correctly.
 * Swap events (computed.totalRuns 0, not legal) and retired-hurt
 * "wickets" never distort the series. Callers pass regulation
 * innings only — super-over innings are excluded by the caller,
 * matching stats/NRR treatment.
 *
 * All colours come from CSS classes backed by theme tokens
 * (--chart-1, --chart-2, --chart-wicket, --line, --muted), so the
 * Navy, Dark and Green themes all render correctly, including
 * print (which forces the light Navy tokens).
 */
(function (global) {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function num(n) { return Math.round(n * 100) / 100; }

  /*
   * overSeries(state) -> {
   *   overs: [{ over, runs, wickets, legalBalls, complete,
   *             cumulativeRuns, cumulativeWickets, cumulativeLegalBalls }],
   *   wicketFalls: [{ oversFloat, cumulativeRuns, wicket }],
   *   totalRuns, totalWickets, legalBalls, maxOverRuns, ballsBowled
   * }
   * The in-progress over is included (complete:false) once it has a
   * legal ball, a run, or a wicket, so live charts move ball by ball.
   */
  function overSeries(state) {
    var balls = (state && state.balls) || [];
    var overs = [], wicketFalls = [];
    var cur = null, cumRuns = 0, cumWkts = 0, cumLegal = 0, ballsBowled = 0;
    function fresh(overNo) {
      return { over: overNo, runs: 0, wickets: 0, legalBalls: 0, complete: false,
        cumulativeRuns: cumRuns, cumulativeWickets: cumWkts, cumulativeLegalBalls: cumLegal };
    }
    balls.forEach(function (b) {
      if (!b || b.type === 'swap' || b.type === 'revision' || b.type === 'impact') return; // swap/revision events are not balls bowled
      ballsBowled++;
      if (!cur) cur = fresh(overs.length + 1);
      var c = b.computed || {};
      var runs = c.totalRuns || 0;
      var isWicket = !!(b.wicket && b.wicket.type !== 'retiredhurt');
      cur.runs += runs; cumRuns += runs;
      if (isWicket) { cur.wickets++; cumWkts++; }
      if (c.isLegal) { cur.legalBalls++; cumLegal++; }
      cur.cumulativeRuns = cumRuns; cur.cumulativeWickets = cumWkts;
      cur.cumulativeLegalBalls = cumLegal;
      if (isWicket) {
        wicketFalls.push({ oversFloat: cumLegal / 6, cumulativeRuns: cumRuns, wicket: cumWkts });
      }
      if (cur.legalBalls === 6) { cur.complete = true; overs.push(cur); cur = null; }
    });
    if (cur && (cur.legalBalls > 0 || cur.runs > 0 || cur.wickets > 0)) overs.push(cur);
    var maxOverRuns = overs.reduce(function (a, o) { return Math.max(a, o.runs); }, 0);
    return { overs: overs, wicketFalls: wicketFalls, totalRuns: cumRuns,
      totalWickets: cumWkts, legalBalls: cumLegal, maxOverRuns: maxOverRuns,
      ballsBowled: ballsBowled };
  }

  // Nice axis ticks: smallest 1/2/5 step covering maxValue.
  function niceTicks(maxValue, targetCount) {
    var target = targetCount || 5;
    if (!(maxValue > 0)) return { max: 1, step: 1, ticks: [0, 1] };
    var rawStep = maxValue / target;
    var mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
    var step = [1, 2, 5, 10].map(function (m) { return m * mag; })
      .filter(function (s) { return s >= rawStep; })[0] || 10 * mag;
    var max = Math.ceil(maxValue / step) * step;
    if (max === maxValue) max += step; // headroom so the top mark is not clipped
    var ticks = [];
    for (var v = 0; v <= max; v += step) ticks.push(v);
    return { max: max, step: step, ticks: ticks };
  }

  function seriesClass(i) { return 'chart-series-' + ((i % 2) + 1); }

  // Team colours (v9.20.0): a series may carry a validated #RRGGBB
  // team colour, applied inline so the chart wears the teams'
  // colours; anything else falls back to the chart tokens.
  function validColor(v) {
    return (typeof v === 'string' && /^#[0-9A-Fa-f]{6}$/.test(v)) ? v.toUpperCase() : null;
  }
  function seriesStyle(s, prop) {
    var c = s && validColor(s.color);
    return c ? ' style="' + prop + ':' + c + '"' : '';
  }

  function legendHTML(series) {
    if (series.length < 2) return '';
    return '<div class="chart-legend">' + series.map(function (s, i) {
      return '<span class="chart-legend-item"><span class="chart-swatch ' + seriesClass(i) + '"' + seriesStyle(s, 'background') + ' aria-hidden="true"></span>' + esc(s.label) + '</span>';
    }).join('') + '</div>';
  }

  function chartFrame(title, desc, body) {
    return '<svg class="chart-svg" viewBox="0 0 720 280" role="img" aria-label="' + esc(title) + '" preserveAspectRatio="xMidYMid meet">' +
      '<title>' + esc(title) + '</title><desc>' + esc(desc) + '</desc>' + body + '</svg>';
  }

  var W = 720, H = 280, M = { left: 40, right: 16, top: 18, bottom: 34 };
  function plotW() { return W - M.left - M.right; }
  function plotH() { return H - M.top - M.bottom; }

  function gridAndYAxis(ticks, yOf) {
    var out = '';
    ticks.ticks.forEach(function (v) {
      var y = num(yOf(v));
      out += '<line class="chart-grid" x1="' + M.left + '" y1="' + y + '" x2="' + (W - M.right) + '" y2="' + y + '"/>' +
        '<text class="chart-axis-text" x="' + (M.left - 6) + '" y="' + num(y + 3) + '" text-anchor="end">' + v + '</text>';
    });
    out += '<line class="chart-axis" x1="' + M.left + '" y1="' + (H - M.bottom) + '" x2="' + (W - M.right) + '" y2="' + (H - M.bottom) + '"/>';
    return out;
  }

  /*
   * manhattanSVG(series, opts)
   * series: [{ label, data: overSeries(state) }] — one bar group per
   * over, one bar per innings. Wickets in an over get a marker above
   * the bar; the in-progress over's bar is drawn lighter.
   */
  function manhattanSVG(series, opts) {
    opts = opts || {};
    var maxOvers = series.reduce(function (a, s) { return Math.max(a, s.data.overs.length); }, 0);
    var maxRuns = series.reduce(function (a, s) { return Math.max(a, s.data.maxOverRuns); }, 0);
    if (!maxOvers) return '';
    var ticks = niceTicks(maxRuns, 5);
    var yOf = function (v) { return M.top + plotH() * (1 - v / ticks.max); };
    var groupW = plotW() / maxOvers;
    var barW = Math.max(2, Math.min(26, (groupW * 0.72) / series.length));
    var body = gridAndYAxis(ticks, yOf);
    body += '<text class="chart-axis-title" x="' + M.left + '" y="12">Runs per over</text>';
    for (var o = 0; o < maxOvers; o++) {
      var gx = M.left + o * groupW;
      var innerW = barW * series.length + (series.length - 1) * 2;
      var startX = gx + (groupW - innerW) / 2;
      series.forEach(function (s, si) {
        var ov = s.data.overs[o];
        if (!ov) return;
        var x = num(startX + si * (barW + 2));
        var y = num(yOf(ov.runs));
        var h = num((H - M.bottom) - y);
        var cls = 'chart-bar ' + seriesClass(si) + (ov.complete ? '' : ' chart-bar-partial');
        var title = 'Over ' + ov.over + ' · ' + s.label + ': ' + ov.runs + ' run' + (ov.runs === 1 ? '' : 's') +
          (ov.wickets ? ', ' + ov.wickets + ' wicket' + (ov.wickets === 1 ? '' : 's') : '') +
          (ov.complete ? '' : ' (over in progress)');
        body += '<rect class="' + cls + '"' + seriesStyle(s, 'fill') + ' x="' + x + '" y="' + y + '" width="' + num(barW) + '" height="' + Math.max(h, ov.runs > 0 ? 1 : 0) + '"><title>' + esc(title) + '</title></rect>';
        if (ov.wickets > 0) {
          var wy = num(Math.max(M.top + 6, y - 8));
          body += '<circle class="chart-wicket-dot" cx="' + num(x + barW / 2) + '" cy="' + wy + '" r="3.5"><title>' + esc(title) + '</title></circle>' +
            (ov.wickets > 1 ? '<text class="chart-wicket-text" x="' + num(x + barW / 2) + '" y="' + num(wy - 6) + '" text-anchor="middle">' + ov.wickets + 'W</text>' : '');
        }
        if (groupW >= 22 && ov.runs > 0) {
          body += '<text class="chart-bar-value" x="' + num(x + barW / 2) + '" y="' + num(y - (ov.wickets > 0 ? 16 : 4)) + '" text-anchor="middle">' + ov.runs + '</text>';
        }
      });
      var labelEvery = maxOvers <= 12 ? 1 : (maxOvers <= 25 ? 2 : 5);
      if ((o + 1) % labelEvery === 0 || o === 0) {
        body += '<text class="chart-axis-text" x="' + num(gx + groupW / 2) + '" y="' + (H - M.bottom + 16) + '" text-anchor="middle">' + (o + 1) + '</text>';
      }
    }
    body += '<text class="chart-axis-title" x="' + num(M.left + plotW() / 2) + '" y="' + (H - 4) + '" text-anchor="middle">Over</text>';
    var desc = series.map(function (s) {
      return s.label + ': ' + s.data.overs.map(function (ov) { return ov.runs; }).join(', ') + ' runs by over.';
    }).join(' ');
    return chartFrame('Manhattan chart — runs per over', desc, body);
  }

  /*
   * wormSVG(series, opts) — cumulative runs by over for each innings,
   * with a dot where each wicket fell and an optional dashed target
   * line (opts.target). The in-progress over extends the line to its
   * current fraction (legal balls / 6).
   */
  function wormSVG(series, opts) {
    opts = opts || {};
    var maxOversF = 0, maxRuns = 0;
    series.forEach(function (s) {
      maxOversF = Math.max(maxOversF, s.data.legalBalls / 6);
      maxRuns = Math.max(maxRuns, s.data.totalRuns);
    });
    if (opts.target != null) maxRuns = Math.max(maxRuns, opts.target);
    if (!(maxOversF > 0)) return '';
    var ticks = niceTicks(maxRuns, 5);
    var xMax = Math.max(1, Math.ceil(maxOversF));
    var xOf = function (ovF) { return M.left + plotW() * (ovF / xMax); };
    var yOf = function (v) { return M.top + plotH() * (1 - v / ticks.max); };
    var body = gridAndYAxis(ticks, yOf);
    body += '<text class="chart-axis-title" x="' + M.left + '" y="12">Cumulative runs</text>';
    var xEvery = xMax <= 12 ? 1 : (xMax <= 25 ? 2 : 5);
    for (var x = 0; x <= xMax; x += xEvery) {
      body += '<text class="chart-axis-text" x="' + num(xOf(x)) + '" y="' + (H - M.bottom + 16) + '" text-anchor="middle">' + x + '</text>';
    }
    body += '<text class="chart-axis-title" x="' + num(M.left + plotW() / 2) + '" y="' + (H - 4) + '" text-anchor="middle">Over</text>';
    if (opts.target != null && opts.target > 0) {
      var ty = num(yOf(opts.target));
      body += '<line class="chart-target-line" x1="' + M.left + '" y1="' + ty + '" x2="' + (W - M.right) + '" y2="' + ty + '"/>' +
        '<text class="chart-target-text" x="' + (W - M.right - 2) + '" y="' + num(ty - 4) + '" text-anchor="end">Target ' + opts.target + '</text>';
    }
    series.forEach(function (s, si) {
      var pts = ['0,0'];
      var coords = [num(xOf(0)) + ',' + num(yOf(0))];
      s.data.overs.forEach(function (ov) {
        coords.push(num(xOf(ov.cumulativeLegalBalls / 6)) + ',' + num(yOf(ov.cumulativeRuns)));
        pts.push(ov.cumulativeRuns + ' after ' + (ov.cumulativeLegalBalls / 6).toFixed(1) + ' overs');
      });
      body += '<polyline class="chart-worm-line ' + seriesClass(si) + '"' + seriesStyle(s, 'stroke') + ' points="' + coords.join(' ') + '"><title>' + esc(s.label + ': ' + pts.join(', ')) + '</title></polyline>';
      s.data.wicketFalls.forEach(function (w) {
        body += '<circle class="chart-wicket-dot" cx="' + num(xOf(w.oversFloat)) + '" cy="' + num(yOf(w.cumulativeRuns)) + '" r="3.5"><title>' +
          esc(s.label + ': wicket ' + w.wicket + ' fell at ' + w.cumulativeRuns + ' runs') + '</title></circle>';
      });
      if (s.data.overs.length) {
        var last = s.data.overs[s.data.overs.length - 1];
        var lx = num(xOf(last.cumulativeLegalBalls / 6)), ly = num(yOf(last.cumulativeRuns));
        var anchor = lx > W - M.right - 90 ? 'end' : 'start';
        var tx = anchor === 'end' ? num(lx - 6) : num(lx + 6);
        body += '<text class="chart-end-label ' + seriesClass(si) + '"' + seriesStyle(s, 'fill') + ' x="' + tx + '" y="' + num(Math.max(M.top + 10, ly - 6)) + '" text-anchor="' + anchor + '">' +
          esc(s.label) + ' ' + s.data.totalRuns + '/' + s.data.totalWickets + '</text>';
      }
    });
    var desc = series.map(function (s) {
      return s.label + ' reached ' + s.data.totalRuns + '/' + s.data.totalWickets + '.';
    }).join(' ') + (opts.target != null ? ' Target ' + opts.target + '.' : '');
    return chartFrame('Worm chart — cumulative runs by over', desc, body);
  }

  /*
   * matchChartsHTML(innings, opts)
   * innings: [{ label, state }] regulation innings in batting order.
   * Returns '' when no ball has been bowled yet. opts.target draws
   * the chase target on the worm (innings 2 target).
   */
  function matchChartsHTML(innings, opts) {
    opts = opts || {};
    var series = (innings || []).filter(function (inn) { return inn && inn.state; })
      .map(function (inn) { return { label: inn.label || 'Innings', color: validColor(inn.color), data: overSeries(inn.state) }; })
      .filter(function (s) { return s.data.ballsBowled > 0; });
    if (!series.length) return '';
    var manhattan = manhattanSVG(series, opts);
    var worm = wormSVG(series, opts);
    if (!manhattan && !worm) return '';
    var maxOvers = series.reduce(function (a, s) { return Math.max(a, s.data.overs.length); }, 0);
    var rows = '';
    for (var o = 0; o < maxOvers; o++) {
      rows += '<tr><td class="num">' + (o + 1) + '</td>' + series.map(function (s) {
        var ov = s.data.overs[o];
        if (!ov) return '<td class="num muted">—</td>';
        return '<td class="num">' + ov.runs + (ov.wickets ? ' (' + ov.wickets + 'W)' : '') + (ov.complete ? '' : '*') + '</td>';
      }).join('') + '</tr>';
    }
    var html = '<div class="card charts-card"><h3>Match charts</h3>' + legendHTML(series);
    if (manhattan) html += '<h4>Manhattan — runs per over</h4>' + manhattan +
      '<p class="small muted">Dots mark overs where a wicket fell; a lighter bar is the over in progress.</p>';
    if (worm) html += '<h4>Worm — cumulative runs</h4>' + worm +
      '<p class="small muted">Dots mark where wickets fell' + (opts.target != null ? '; the dashed line is the target' : '') + '.</p>';
    html += '<details class="chart-data"><summary>Runs per over (table)</summary><div class="table-wrap"><table><thead><tr><th class="num">Over</th>' +
      series.map(function (s) { return '<th class="num">' + esc(s.label) + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<p class="small muted">* over in progress. W = wickets in that over.</p></details></div>';
    return html;
  }

  var api = { overSeries: overSeries, niceTicks: niceTicks,
    manhattanSVG: manhattanSVG, wormSVG: wormSVG, matchChartsHTML: matchChartsHTML };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Charts = api;
})(typeof window !== 'undefined' ? window : globalThis);
