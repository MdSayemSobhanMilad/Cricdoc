/*
 * wagonwheel.js — Wagon wheels (FR-SCO-24…26): per-batter (and
 * team) shot maps drawn as SVG from the shot directions captured
 * per ball (FR-SCO-21…23).
 *
 * Pure data + SVG/HTML-string builders. No DOM access. Loadable in
 * the browser (window.WagonWheel) and in Node (module.exports) via
 * a UMD-style guard, so tests/wagonwheel.test.js can exercise the
 * exact same code the UI uses.
 *
 * Geometry: the ground is a circle with the pitch vertical and the
 * striker at the centre. A zone's angle is degrees clockwise from
 * straight (Scoring.SHOT_ZONES): 0 = straight (top, past the
 * bowler), 90 = point (right, off side for a right-hander),
 * 270 = square leg (left). Each directed shot is a line from the
 * centre toward its zone; boundaries reach the rope, shorter
 * scoring shots stop proportionally inside it, and repeated shots
 * into one zone fan out deterministically so lines stay readable.
 *
 * No new stored data: wheels derive from ball.shotDirection, so
 * matches scored before v9.8.0 simply show the empty state and
 * wheels appear as soon as directions are recorded. All colours
 * come from CSS classes backed by the hub design tokens;
 * this file contains no hard-coded colours.
 */
(function (global) {
  'use strict';

  var SD = null;
  if (typeof module !== 'undefined' && module.exports) {
    try { SD = require('./shotdirection.js'); } catch (e) { SD = null; }
  }
  if (!SD && global.ShotDirection) SD = global.ShotDirection;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function num(n) { return Math.round(n * 100) / 100; }

  var SIZE = 360, C = SIZE / 2, R = 126;

  // Point at `angleDeg` clockwise from straight (top), at `frac` of
  // the boundary radius from the centre.
  function pointFor(angleDeg, frac) {
    var a = (angleDeg * Math.PI) / 180;
    return { x: num(C + R * frac * Math.sin(a)), y: num(C - R * frac * Math.cos(a)) };
  }

  // How far a shot of `runs` travels: boundaries reach the rope,
  // shorter shots stop inside it, roughly by how far they ran.
  function shotLengthFrac(runs) {
    if (runs >= 4) return 1;
    if (runs === 3) return 0.8;
    if (runs === 2) return 0.64;
    if (runs === 1) return 0.46;
    return 0.3;
  }
  function shotClass(runs) {
    if (runs >= 6) return 'wagon-shot-six';
    if (runs >= 4) return 'wagon-shot-four';
    return 'wagon-shot-run';
  }
  function isBoundary(runs) { return runs >= 4; }

  /*
   * Fan repeated shots into one zone out around the zone angle so
   * they do not draw on top of each other. Deterministic: shot i
   * of n in the zone sits at an even offset within ±13 degrees.
   */
  function fanAngles(shots) {
    var counts = {}, seen = {};
    shots.forEach(function (s) { counts[s.zoneId] = (counts[s.zoneId] || 0) + 1; });
    return shots.map(function (s) {
      var n = counts[s.zoneId];
      var i = seen[s.zoneId] || 0; seen[s.zoneId] = i + 1;
      var offset = n === 1 ? 0 : -13 + (26 * i) / (n - 1);
      var angle = s.angle + offset;
      var frac = shotLengthFrac(s.runs);
      var p = pointFor(angle, frac);
      return { playerId: s.playerId, zoneId: s.zoneId, label: s.label,
        angle: num(angle), baseAngle: s.angle, runs: s.runs, frac: frac,
        x: p.x, y: p.y, cls: shotClass(s.runs), boundary: isBoundary(s.runs) };
    });
  }

  function summarizeShots(shots) {
    var fours = 0, sixes = 0, runs = 0, byZone = {};
    shots.forEach(function (s) {
      runs += s.runs;
      if (s.runs >= 6) sixes++; else if (s.runs >= 4) fours++;
      var z = byZone[s.zoneId] || (byZone[s.zoneId] = { zoneId: s.zoneId, label: s.label, shots: 0, runs: 0 });
      z.shots++; z.runs += s.runs;
    });
    var topZone = Object.keys(byZone).map(function (k) { return byZone[k]; })
      .sort(function (a, b) { return (b.runs - a.runs) || (b.shots - a.shots); })[0] || null;
    return { shots: shots.length, runs: runs, fours: fours, sixes: sixes, topZone: topZone };
  }

  // Batters who faced at least one ball (wides do not count as
  // faced), in first-appearance order — used for the "no directions
  // recorded for …" note.
  function facedBatters(state) {
    var seen = {}, out = [];
    ((state && state.balls) || []).forEach(function (b) {
      if (!b || b.type === 'swap' || b.type === 'revision' || b.type === 'impact' || !b.strikerId) return;
      if (b.extraType === 'wide') return;
      if (!seen[b.strikerId]) { seen[b.strikerId] = true; out.push(b.strikerId); }
    });
    return out;
  }
  function ballsBowled(state) {
    return ((state && state.balls) || []).filter(function (b) { return b && b.type !== 'swap' && b.type !== 'revision'; }).length;
  }

  /*
   * wagonData(state) -> {
   *   totalShots, team: { shots: [drawnShot], summary },
   *   byBatter: [{ playerId, shots: [drawnShot], summary }],
   *   noDirectionBatters: [playerId]  // faced a ball, no direction yet
   * }
   * byBatter is sorted by directed runs desc, then shots desc.
   */
  function wagonData(state) {
    var raw = SD ? SD.directedShots(state) : [];
    var byBatterMap = {};
    raw.forEach(function (s) {
      (byBatterMap[s.playerId] || (byBatterMap[s.playerId] = [])).push(s);
    });
    var byBatter = Object.keys(byBatterMap).map(function (id) {
      var shots = byBatterMap[id];
      return { playerId: id, shots: fanAngles(shots), summary: summarizeShots(shots) };
    }).sort(function (a, b) {
      return (b.summary.runs - a.summary.runs) || (b.summary.shots - a.summary.shots);
    });
    var directed = {};
    raw.forEach(function (s) { directed[s.playerId] = true; });
    return {
      totalShots: raw.length,
      team: { shots: fanAngles(raw), summary: summarizeShots(raw) },
      byBatter: byBatter,
      noDirectionBatters: facedBatters(state).filter(function (id) { return !directed[id]; })
    };
  }

  function groundSVG(shots, title, desc) {
    var body = '';
    body += '<circle class="wagon-boundary" cx="' + C + '" cy="' + C + '" r="' + R + '"/>';
    body += '<circle class="wagon-inner" cx="' + C + '" cy="' + C + '" r="' + num(R * 0.62) + '"/>';
    // Faint dividers midway between neighbouring zones.
    var zones = (SD ? SD.zones() : []).slice().sort(function (a, b) { return a.angle - b.angle; });
    zones.forEach(function (z, i) {
      var next = zones[(i + 1) % zones.length];
      var mid = z.angle + (((next.angle - z.angle + 360) % 360) / 2);
      var p = pointFor(mid, 1);
      body += '<line class="wagon-divider" x1="' + C + '" y1="' + C + '" x2="' + p.x + '" y2="' + p.y + '"/>';
    });
    body += '<rect class="wagon-pitch" x="' + (C - 7) + '" y="' + (C - 30) + '" width="14" height="60"/>';
    body += '<line class="wagon-crease" x1="' + (C - 12) + '" y1="' + (C - 22) + '" x2="' + (C + 12) + '" y2="' + (C - 22) + '"/>';
    body += '<line class="wagon-crease" x1="' + (C - 12) + '" y1="' + (C + 22) + '" x2="' + (C + 12) + '" y2="' + (C + 22) + '"/>';
    zones.forEach(function (z) {
      var p = pointFor(z.angle, 1.17);
      body += '<text class="wagon-zone-label" x="' + p.x + '" y="' + num(p.y + 3) + '" text-anchor="middle">' + esc(z.label) + '</text>';
    });
    (shots || []).forEach(function (s) {
      var tip = s.label + ' · ' + s.runs + ' run' + (s.runs === 1 ? '' : 's');
      body += '<line class="wagon-shot ' + s.cls + '" x1="' + C + '" y1="' + C + '" x2="' + s.x + '" y2="' + s.y + '"><title>' + esc(tip) + '</title></line>';
      if (s.boundary) {
        body += '<circle class="wagon-shot-dot ' + s.cls + '" cx="' + s.x + '" cy="' + s.y + '" r="3"><title>' + esc(tip) + '</title></circle>';
      }
    });
    body += '<circle class="wagon-centre" cx="' + C + '" cy="' + C + '" r="3.5"/>';
    return '<svg class="wagon-svg" viewBox="0 0 ' + SIZE + ' ' + SIZE + '" role="img" aria-label="' + esc(title) + '" preserveAspectRatio="xMidYMid meet">' +
      '<title>' + esc(title) + '</title><desc>' + esc(desc) + '</desc>' + body + '</svg>';
  }

  function summaryLine(summary) {
    var parts = [summary.shots + ' directed shot' + (summary.shots === 1 ? '' : 's'),
      summary.runs + ' run' + (summary.runs === 1 ? '' : 's')];
    if (summary.fours) parts.push(summary.fours + ' four' + (summary.fours === 1 ? '' : 's'));
    if (summary.sixes) parts.push(summary.sixes + ' six' + (summary.sixes === 1 ? '' : 'es'));
    if (summary.topZone) parts.push('most runs: ' + summary.topZone.label + ' (' + summary.topZone.runs + ')');
    return parts.join(' · ');
  }
  function descFor(name, summary) {
    if (!summary.shots) return name + ': no shot directions recorded yet.';
    return name + ': ' + summaryLine(summary) + '.';
  }

  function legendHTML() {
    return '<div class="chart-legend wagon-legend">' +
      '<span class="chart-legend-item"><span class="wagon-swatch wagon-shot-six" aria-hidden="true"></span>Six</span>' +
      '<span class="chart-legend-item"><span class="wagon-swatch wagon-shot-four" aria-hidden="true"></span>Four</span>' +
      '<span class="chart-legend-item"><span class="wagon-swatch wagon-shot-run" aria-hidden="true"></span>Other scoring shot</span></div>';
  }

  /*
   * wagonWheelHTML(state, playerNames) — team wheel + one wheel
   * per batter with a recorded direction. Returns '' before any
   * ball is bowled; once balls exist but no direction has been
   * recorded it returns the empty state (ground outline + how to
   * fill it), so older matches explain themselves instead of
   * silently missing the feature.
   */
  function wagonWheelHTML(state, playerNames) {
    if (!ballsBowled(state)) return '';
    var names = playerNames || (state && state.config && state.config.playerNames) || {};
    function nameOf(id) { return names[id] || id; }
    var data = wagonData(state);
    if (!data.totalShots) {
      return '<div class="wagon-wheels wagon-empty">' +
        groundSVG([], 'Wagon wheel — no shot directions yet',
          'No shot directions have been recorded for this innings yet.') +
        '<p class="small muted">No shot directions recorded yet for this innings. ' +
        'When the scorer taps a direction after a scoring shot, each batter&rsquo;s wagon wheel will appear here.</p></div>';
    }
    var html = '<div class="wagon-wheels"><p class="small"><strong>Wagon wheels:</strong> ' +
      esc(summaryLine(data.team.summary)) + '.</p>' + legendHTML();
    html += '<div class="wagon-team"><h4>Team wagon wheel</h4>' +
      groundSVG(data.team.shots, 'Team wagon wheel', descFor('Team', data.team.summary)) +
      '<p class="small muted">' + esc(summaryLine(data.team.summary)) + '</p></div>';
    html += '<div class="wagon-grid">' + data.byBatter.map(function (rec) {
      var name = nameOf(rec.playerId);
      return '<div class="wagon-card"><h4>' + esc(name) + '</h4>' +
        groundSVG(rec.shots, 'Wagon wheel — ' + name, descFor(name, rec.summary)) +
        '<p class="small muted">' + esc(summaryLine(rec.summary)) + '</p></div>';
    }).join('') + '</div>';
    if (data.noDirectionBatters.length) {
      html += '<p class="small muted">No directions recorded yet for: ' +
        data.noDirectionBatters.map(function (id) { return esc(nameOf(id)); }).join(', ') + '.</p>';
    }
    html += '<p class="small muted">Lines run from the striker toward where the shot went; ' +
      'boundaries reach the rope, shorter shots stop inside it.</p></div>';
    return html;
  }

  var api = { SIZE: SIZE, C: C, R: R, pointFor: pointFor,
    shotLengthFrac: shotLengthFrac, shotClass: shotClass, isBoundary: isBoundary,
    fanAngles: fanAngles, summarizeShots: summarizeShots,
    facedBatters: facedBatters, wagonData: wagonData,
    groundSVG: groundSVG, wagonWheelHTML: wagonWheelHTML };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.WagonWheel = api;
})(typeof window !== 'undefined' ? window : globalThis);
