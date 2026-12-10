/*
 * shareimage.js — Shareable standings & stats images (FR-SHA-04…06).
 *
 * Pure module (no DOM access at load): loadable in the browser
 * (window.ShareImage) and in Node (module.exports), following the
 * share.js / records.js pattern. It builds standalone SVG artwork
 * for the points table and for the tournament leaders (Orange Cap,
 * Purple Cap, MVP, top batters/bowlers) in the World Cup hub design
 * language (navy-to-maroon gradient header, magenta accent, white
 * cards, team colours, W/L/T/NR form badges). The app rasterises
 * the SVG to a PNG in the browser (canvas) so the image drops
 * straight into WhatsApp/Facebook; the SVG itself is downloadable
 * too. Nothing here stores data — images are derived from the same
 * points/stats aggregates the tabs already show, so existing
 * tournaments can share images immediately.
 */
(function (global) {
  'use strict';

  var Points = (typeof module !== 'undefined' && module.exports)
    ? require('./points.js') : global.Points;
  var Hub = (typeof module !== 'undefined' && module.exports)
    ? require('./hub.js') : global.Hub;
  var TeamColors = (typeof module !== 'undefined' && module.exports)
    ? require('./teamcolors.js') : global.TeamColors;
  var Groups = (typeof module !== 'undefined' && module.exports)
    ? require('./groups.js') : global.Groups;
  var Icons = (typeof module !== 'undefined' && module.exports)
    ? require('./icons.js') : global.Icons;
  function ic(name, opts) { return Icons ? Icons.icon(name, opts) : ''; }

  var WIDTH = 1200;
  var FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";

  // Hub tokens (mirrors styles.css :root; SVG artwork is standalone
  // so it carries its own fills rather than CSS variables).
  var C = {
    navy: '#0A1A33', navy2: '#12315E', maroon: '#7A1233',
    ink: '#12233F', muted: '#52637A', line: '#E3E9F2',
    bg: '#EDF1F7', card: '#FFFFFF', zebra: '#F8FAFD', thBg: '#F4F7FB',
    brand: '#C2185B', brandSoft: '#FCE4EC', heroMuted: '#C7D2E4',
    formW: '#15803D', formL: '#B91C1C', formT: '#64748B',
    formNrBg: '#E2E8F0', formNrText: '#334155',
    orangeCap: '#BF360C', purpleCap: '#7B1FA2'
  };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function truncate(s, max) {
    var t = String(s == null ? '' : s).trim();
    if (t.length <= max) return t;
    return t.slice(0, Math.max(1, max - 1)).trimEnd() + '…';
  }
  function fmtNrr(n) {
    var v = Number(n) || 0;
    return (v >= 0 ? '+' : '') + v.toFixed(3);
  }
  function fmtNum(v, digits) {
    return v == null || isNaN(v) ? '—' : Number(v).toFixed(digits == null ? 2 : digits);
  }
  function slugify(s) {
    var out = String(s == null ? '' : s).toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return out || 'cricman';
  }
  function dateLabel(now) {
    var d = now ? new Date(now) : new Date();
    if (isNaN(d)) d = new Date();
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return d.getDate() + ' ' + months[d.getMonth()] + ' ' + d.getFullYear();
  }

  /* ---------- Standings model ---------- */

  function standingsRows(tournament, teams, matches, settings) {
    var colorMap = TeamColors ? TeamColors.assignColors(teams || []) : {};
    return Points.computePointsTable(teams || [], matches || [], settings || {}).map(function (r) {
      var color = colorMap[r.teamId] ||
        (TeamColors ? TeamColors.fallbackColor(r.name) : C.navy2);
      return {
        position: r.position, teamId: r.teamId, name: r.name,
        initials: Hub ? Hub.teamInitials(r.name) : 'TBD',
        color: color, textOn: TeamColors ? TeamColors.textOn(color) : '#FFFFFF',
        P: r.P, W: r.W, L: r.L, T: r.T, NR: r.NR,
        Pts: r.Pts, NRR: r.NRR,
        form: Hub ? Hub.formForTeam(r.teamId, matches || [], 5).map(function (f) { return f.code; }) : []
      };
    });
  }

  // opts: { now, url }
  function standingsModel(tournament, matches, settings, opts) {
    opts = opts || {};
    tournament = tournament || {};
    matches = matches || [];
    var teams = tournament.teams || [];
    var groupNames = Groups ? Groups.groupNamesOf(teams) : [];
    var groups;
    if (groupNames.length > 1) {
      groups = groupNames.map(function (gname) {
        var gTeams = Groups.teamsInGroup(teams, gname);
        var gIds = {}; gTeams.forEach(function (x) { gIds[x.id] = true; });
        var gMatches = matches.filter(function (m) { return gIds[m.teamAId] && gIds[m.teamBId]; });
        return { name: gname, rows: standingsRows(tournament, gTeams, gMatches, settings) };
      });
    } else {
      groups = [{ name: null, rows: standingsRows(tournament, teams, matches, settings) }];
    }
    var completed = matches.filter(function (m) { return m.status === 'completed'; }).length;
    return {
      kind: 'standings',
      title: tournament.name || 'CricMan tournament',
      subtitle: 'Points table',
      dateLabel: dateLabel(opts.now),
      completed: completed, totalMatches: matches.length,
      teamCount: teams.length,
      groups: groups,
      hasTeams: teams.length > 0,
      url: opts.url || ''
    };
  }

  function standingsCaption(model) {
    var lines = [(model.title || 'CricMan tournament') + ' — Points table'];
    (model.groups || []).forEach(function (g) {
      if (g.name) lines.push(g.name + ':');
      (g.rows || []).slice(0, 4).forEach(function (r) {
        lines.push(r.position + '. ' + r.name + ' — ' + r.Pts + ' pts (NRR ' + fmtNrr(r.NRR) + ')');
      });
    });
    lines.push('Full table on CricMan' + (model.url ? ': ' + model.url : ''));
    return lines.join('\n');
  }

  /* ---------- Stats model ---------- */

  function batterRow(r) {
    return {
      name: r.name || '', teamName: r.teamName || '',
      runs: r.runs || 0, inns: r.inns || 0,
      hs: (r.hs == null ? '—' : r.hs + (r.hsNotOut ? '*' : '')),
      sr: fmtNum(r.sr, 1), ave: fmtNum(r.ave, 2)
    };
  }
  function bowlerRow(r) {
    return {
      name: r.name || '', teamName: r.teamName || '',
      wkts: r.wkts || 0, inns: r.inns || 0,
      bbi: r.bbi || '—', econ: fmtNum(r.econ, 2), ave: fmtNum(r.ave, 2)
    };
  }

  // stats/mvp are the aggregates Stats.computeTournamentStats and
  // Mvp.computeTournamentMvp already return for the Stats tab.
  // opts: { now, url, topN }
  function statsModel(tournament, stats, mvp, opts) {
    opts = opts || {};
    tournament = tournament || {};
    stats = stats || {};
    var topN = opts.topN || 5;
    var mr = stats.leaders && stats.leaders.mostRuns;
    var mw = stats.leaders && stats.leaders.mostWickets;
    var mvpRows = ((mvp && mvp.rows) || []).filter(function (r) { return r.total > 0; }).slice(0, topN);
    return {
      kind: 'stats',
      title: tournament.name || 'CricMan tournament',
      subtitle: 'Tournament stats',
      dateLabel: dateLabel(opts.now),
      completed: stats.completedMatches || 0,
      orangeCap: mr ? { name: mr.name, teamName: mr.teamName || '', runs: mr.runs, inns: mr.inns } : null,
      purpleCap: mw ? { name: mw.name, teamName: mw.teamName || '', wkts: mw.wkts, inns: mw.inns } : null,
      mvpLeader: (mvp && mvp.leader && mvp.leader.total > 0)
        ? { name: mvp.leader.name, teamName: mvp.leader.teamName || '', total: mvp.leader.total, runs: mvp.leader.runs, wickets: mvp.leader.wickets, momCount: mvp.leader.momCount }
        : null,
      batters: (stats.batting || []).slice(0, topN).map(batterRow),
      bowlers: (stats.bowling || []).slice(0, topN).map(bowlerRow),
      mvpRows: mvpRows.map(function (r) {
        return { rank: r.rank, name: r.name, teamName: r.teamName || '', total: r.total, runs: r.runs, wickets: r.wickets, momCount: r.momCount };
      }),
      url: opts.url || ''
    };
  }

  function statsCaption(model) {
    var lines = [(model.title || 'CricMan tournament') + ' — Tournament stats'];
    if (model.orangeCap) lines.push('Orange Cap: ' + model.orangeCap.name + ' — ' + model.orangeCap.runs + ' runs');
    if (model.purpleCap) lines.push('Purple Cap: ' + model.purpleCap.name + ' — ' + model.purpleCap.wkts + ' wickets');
    if (model.mvpLeader) lines.push('MVP leader: ' + model.mvpLeader.name + ' — ' + model.mvpLeader.total + ' pts');
    lines.push('Full stats on CricMan' + (model.url ? ': ' + model.url : ''));
    return lines.join('\n');
  }

  /* ---------- SVG artwork ---------- */

  function text(x, y, str, opts) {
    opts = opts || {};
    return '<text x="' + x + '" y="' + y + '" font-family="' + FONT + '" font-size="' + (opts.size || 24) + '"' +
      ' font-weight="' + (opts.weight || 400) + '" fill="' + (opts.fill || C.ink) + '"' +
      (opts.anchor ? ' text-anchor="' + opts.anchor + '"' : '') +
      (opts.spacing ? ' letter-spacing="' + opts.spacing + '"' : '') + '>' + esc(str) + '</text>';
  }

  function headerSvg(model, metaLine) {
    var s = '<defs><linearGradient id="cm-hero" x1="0" y1="0" x2="1" y2="0">' +
      '<stop offset="0" stop-color="' + C.navy + '"/><stop offset="0.55" stop-color="#10294F"/>' +
      '<stop offset="0.85" stop-color="#57102E"/><stop offset="1" stop-color="' + C.maroon + '"/></linearGradient></defs>';
    s += '<rect width="' + WIDTH + '" height="210" fill="url(#cm-hero)"/>';
    s += '<rect x="56" y="44" width="54" height="54" rx="12" fill="' + C.brand + '"/>';
    s += text(83, 82, 'C', { size: 34, weight: 800, fill: '#FFFFFF', anchor: 'middle' });
    s += text(128, 84, 'CricMan', { size: 36, weight: 800, fill: '#FFFFFF' });
    s += text(WIDTH - 56, 84, model.dateLabel || '', { size: 22, fill: C.heroMuted, anchor: 'end' });
    s += text(56, 148, truncate(model.title, 52), { size: 42, weight: 800, fill: '#FFFFFF' });
    s += text(56, 186, (model.subtitle || '') + (metaLine ? '  ·  ' + metaLine : ''), { size: 23, fill: C.heroMuted });
    return s;
  }

  function footerSvg(model, y) {
    var s = text(56, y, 'Made with CricMan — cricket tournament & live scoring', { size: 20, fill: C.muted });
    if (model.url) s += text(WIDTH - 56, y, truncate(model.url.replace(/^https?:\/\//, ''), 46), { size: 20, fill: C.brand, anchor: 'end' });
    return s;
  }

  function formBadgesSvg(form, x, y) {
    var colors = { W: [C.formW, '#FFFFFF'], L: [C.formL, '#FFFFFF'], T: [C.formT, '#FFFFFF'], NR: [C.formNrBg, C.formNrText] };
    var s = '';
    (form || []).forEach(function (code, i) {
      var pair = colors[code] || colors.NR;
      var bx = x + i * 34;
      s += '<rect x="' + bx + '" y="' + (y - 14) + '" width="30" height="28" rx="14" fill="' + pair[0] + '"/>';
      s += text(bx + 15, y + 6, code, { size: code === 'NR' ? 12 : 15, weight: 700, fill: pair[1], anchor: 'middle' });
    });
    if (!form || !form.length) s += text(x, y + 6, '—', { size: 20, fill: C.muted });
    return s;
  }

  var COLS = [
    { key: 'pos', label: '#', x: 84, anchor: 'middle' },
    { key: 'team', label: 'Team', x: 150 },
    { key: 'P', label: 'P', x: 540, anchor: 'middle' },
    { key: 'W', label: 'W', x: 592, anchor: 'middle' },
    { key: 'L', label: 'L', x: 644, anchor: 'middle' },
    { key: 'T', label: 'T', x: 696, anchor: 'middle' },
    { key: 'NR', label: 'NR', x: 748, anchor: 'middle' },
    { key: 'NRR', label: 'NRR', x: 830, anchor: 'middle' },
    { key: 'Pts', label: 'Pts', x: 905, anchor: 'middle' },
    { key: 'form', label: 'Form', x: 945 }
  ];

  function standingsSvg(model, opts) {
    opts = opts || {};
    model = model || { groups: [] };
    var meta = model.teamCount + ' teams · ' + model.completed + ' of ' + model.totalMatches + ' matches played';
    var rowH = 58, headH = 46, groupH = 52;
    var bodyH = 0;
    (model.groups || []).forEach(function (g) {
      bodyH += (g.name ? groupH : 0) + headH + Math.max(g.rows.length, 1) * rowH + 18;
    });
    if (!model.hasTeams) bodyH = 150;
    var height = 210 + 34 + bodyH + 64;
    var s = '<svg xmlns="http://www.w3.org/2000/svg" width="' + WIDTH + '" height="' + height +
      '" viewBox="0 0 ' + WIDTH + ' ' + height + '" role="img" aria-label="' +
      esc((model.title || 'Tournament') + ' points table') + '">';
    s += '<rect width="' + WIDTH + '" height="' + height + '" fill="' + C.bg + '"/>';
    s += headerSvg(model, meta);
    var y = 244;
    if (!model.hasTeams) {
      s += '<rect x="56" y="' + y + '" width="' + (WIDTH - 112) + '" height="120" rx="16" fill="' + C.card + '"/>';
      s += text(WIDTH / 2, y + 70, 'Add teams to this tournament and the points table will appear here.', { size: 24, fill: C.muted, anchor: 'middle' });
      y += 140;
    } else {
      (model.groups || []).forEach(function (g) {
        var cardH = (g.name ? groupH : 0) + headH + Math.max(g.rows.length, 1) * rowH + 10;
        s += '<rect x="56" y="' + y + '" width="' + (WIDTH - 112) + '" height="' + cardH + '" rx="16" fill="' + C.card + '"/>';
        var cy = y;
        if (g.name) {
          s += text(84, cy + 36, truncate(g.name, 40), { size: 26, weight: 800, fill: C.navy });
          cy += groupH;
        }
        s += '<rect x="72" y="' + (cy + 6) + '" width="' + (WIDTH - 144) + '" height="' + headH + '" rx="8" fill="' + C.thBg + '"/>';
        COLS.forEach(function (col) {
          s += text(col.x, cy + 36, col.label, { size: 20, weight: 700, fill: C.muted, anchor: col.anchor, spacing: '0.04em' });
        });
        cy += headH + 8;
        if (!g.rows.length) {
          s += text(WIDTH / 2, cy + 36, 'No teams in this group yet.', { size: 22, fill: C.muted, anchor: 'middle' });
          cy += rowH;
        }
        g.rows.forEach(function (r, i) {
          var ry = cy + i * rowH;
          if (i % 2 === 1) s += '<rect x="72" y="' + ry + '" width="' + (WIDTH - 144) + '" height="' + rowH + '" fill="' + C.zebra + '"/>';
          if (i === 0) s += '<rect x="72" y="' + ry + '" width="6" height="' + rowH + '" fill="' + C.brand + '"/>';
          var mid = ry + rowH / 2;
          s += text(84, mid + 8, String(r.position), { size: 23, weight: 700, fill: C.ink, anchor: 'middle' });
          s += '<circle cx="168" cy="' + mid + '" r="19" fill="' + esc(r.color) + '"/>';
          s += text(168, mid + 6, r.initials, { size: r.initials.length > 2 ? 13 : 15, weight: 800, fill: r.textOn, anchor: 'middle' });
          s += text(198, mid + 8, truncate(r.name, 26), { size: 25, weight: 700, fill: C.ink });
          ['P', 'W', 'L', 'T', 'NR'].forEach(function (k) {
            var col = COLS.filter(function (c) { return c.key === k; })[0];
            s += text(col.x, mid + 8, String(r[k]), { size: 23, fill: C.ink, anchor: 'middle' });
          });
          s += text(830, mid + 8, fmtNrr(r.NRR), { size: 23, fill: C.ink, anchor: 'middle' });
          s += text(905, mid + 9, String(r.Pts), { size: 27, weight: 800, fill: C.navy, anchor: 'middle' });
          s += formBadgesSvg(r.form, 945, mid);
        });
        y += cardH + 18;
      });
    }
    s += footerSvg(model, height - 26);
    s += '</svg>';
    return s;
  }

  function capCardSvg(x, y, w, label, cap, accent, figure) {
    var s = '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="150" rx="16" fill="' + C.card + '"/>';
    s += '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="8" rx="4" fill="' + accent + '"/>';
    s += text(x + 24, y + 44, label, { size: 19, weight: 700, fill: C.muted, spacing: '0.05em' });
    if (cap) {
      s += text(x + 24, y + 86, truncate(cap.name, 20), { size: 29, weight: 800, fill: C.ink });
      s += text(x + 24, y + 122, figure, { size: 22, fill: accent });
    } else {
      s += text(x + 24, y + 86, '—', { size: 29, weight: 800, fill: C.muted });
      s += text(x + 24, y + 122, 'After the first match', { size: 20, fill: C.muted });
    }
    return s;
  }

  function leaderTableSvg(x, y, w, title, rows, cols) {
    var rowH = 54, headH = 44;
    var h = 64 + headH + Math.max(rows.length, 1) * rowH + 14;
    var s = '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="16" fill="' + C.card + '"/>';
    s += text(x + 24, y + 42, title, { size: 25, weight: 800, fill: C.navy });
    var cy = y + 58;
    s += '<rect x="' + (x + 14) + '" y="' + cy + '" width="' + (w - 28) + '" height="' + headH + '" rx="8" fill="' + C.thBg + '"/>';
    cols.forEach(function (col) {
      s += text(x + col.dx, cy + 30, col.label, { size: 18, weight: 700, fill: C.muted, anchor: col.anchor, spacing: '0.03em' });
    });
    cy += headH + 6;
    if (!rows.length) {
      s += text(x + w / 2, cy + 34, 'No figures yet.', { size: 21, fill: C.muted, anchor: 'middle' });
    }
    rows.forEach(function (r, i) {
      var ry = cy + i * rowH, mid = ry + rowH / 2;
      if (i % 2 === 1) s += '<rect x="' + (x + 14) + '" y="' + ry + '" width="' + (w - 28) + '" height="' + rowH + '" fill="' + C.zebra + '"/>';
      if (i === 0) s += '<rect x="' + (x + 14) + '" y="' + ry + '" width="5" height="' + rowH + '" fill="' + C.brand + '"/>';
      cols.forEach(function (col) {
        var val = col.value(r, i);
        s += text(x + col.dx, mid + 7, String(val), {
          size: col.size || 21, weight: col.weight || 400,
          fill: col.fill || C.ink, anchor: col.anchor
        });
      });
    });
    return { svg: s, height: h };
  }

  function statsSvg(model, opts) {
    opts = opts || {};
    model = model || {};
    var meta = (model.completed || 0) + ' matches played';
    var batCols = [
      { label: '#', dx: 40, anchor: 'middle', value: function (r, i) { return i + 1; }, weight: 700 },
      { label: 'Player', dx: 72, value: function (r) { return truncate(r.name, 17); }, weight: 700, size: 22 },
      { label: 'Runs', dx: 330, anchor: 'middle', value: function (r) { return r.runs; }, weight: 800, size: 24, fill: C.navy },
      { label: 'HS', dx: 408, anchor: 'middle', value: function (r) { return r.hs; } },
      { label: 'SR', dx: 482, anchor: 'middle', value: function (r) { return r.sr; } }
    ];
    var bowlCols = [
      { label: '#', dx: 40, anchor: 'middle', value: function (r, i) { return i + 1; }, weight: 700 },
      { label: 'Player', dx: 72, value: function (r) { return truncate(r.name, 17); }, weight: 700, size: 22 },
      { label: 'Wkts', dx: 330, anchor: 'middle', value: function (r) { return r.wkts; }, weight: 800, size: 24, fill: C.navy },
      { label: 'BBI', dx: 408, anchor: 'middle', value: function (r) { return r.bbi; } },
      { label: 'Econ', dx: 482, anchor: 'middle', value: function (r) { return r.econ; } }
    ];
    var tableH = 64 + 44 + Math.max((model.batters || []).length, (model.bowlers || []).length, 1) * 54 + 14;
    var mvpH = (model.mvpRows && model.mvpRows.length)
      ? 64 + 44 + model.mvpRows.length * 54 + 14 : 0;
    var height = 210 + 34 + 150 + 22 + tableH + (mvpH ? 22 + mvpH : 0) + 64;
    var s = '<svg xmlns="http://www.w3.org/2000/svg" width="' + WIDTH + '" height="' + height +
      '" viewBox="0 0 ' + WIDTH + ' ' + height + '" role="img" aria-label="' +
      esc((model.title || 'Tournament') + ' stats leaders') + '">';
    s += '<rect width="' + WIDTH + '" height="' + height + '" fill="' + C.bg + '"/>';
    s += headerSvg(model, meta);
    var y = 244, cardW = (WIDTH - 112 - 36) / 3;
    s += capCardSvg(56, y, cardW, 'ORANGE CAP · MOST RUNS', model.orangeCap, C.orangeCap,
      model.orangeCap ? model.orangeCap.runs + ' runs · ' + model.orangeCap.inns + ' inns' : '');
    s += capCardSvg(56 + cardW + 18, y, cardW, 'PURPLE CAP · MOST WKTS', model.purpleCap, C.purpleCap,
      model.purpleCap ? model.purpleCap.wkts + ' wickets · ' + model.purpleCap.inns + ' inns' : '');
    s += capCardSvg(56 + (cardW + 18) * 2, y, cardW, 'MVP LEADER', model.mvpLeader, C.brand,
      model.mvpLeader ? model.mvpLeader.total + ' pts · ' + model.mvpLeader.runs + ' runs · ' + model.mvpLeader.wickets + ' wkts' : '');
    y += 172;
    var halfW = (WIDTH - 112 - 18) / 2;
    s += leaderTableSvg(56, y, halfW, 'Top batters', model.batters || [], batCols).svg;
    s += leaderTableSvg(56 + halfW + 18, y, halfW, 'Top bowlers', model.bowlers || [], bowlCols).svg;
    y += tableH + 22;
    if (mvpH) {
      var mvpCols = [
        { label: '#', dx: 48, anchor: 'middle', value: function (r) { return r.rank; }, weight: 700 },
        { label: 'Player', dx: 84, value: function (r) { return truncate(r.name, 30); }, weight: 700, size: 22 },
        { label: 'Team', dx: 470, value: function (r) { return truncate(r.teamName || '—', 22); }, fill: C.muted },
        { label: 'Runs', dx: 742, anchor: 'middle', value: function (r) { return r.runs; } },
        { label: 'Wkts', dx: 830, anchor: 'middle', value: function (r) { return r.wickets; } },
        { label: 'MoM', dx: 918, anchor: 'middle', value: function (r) { return r.momCount || '—'; } },
        { label: 'MVP pts', dx: 1024, anchor: 'middle', value: function (r) { return r.total; }, weight: 800, size: 24, fill: C.navy }
      ];
      s += leaderTableSvg(56, y, WIDTH - 112, 'MVP leaderboard — Player of the Tournament', model.mvpRows, mvpCols).svg;
    }
    s += footerSvg(model, height - 26);
    s += '</svg>';
    return s;
  }

  /* ---------- Share card HTML (app wires the buttons) ---------- */

  // opts: { kind, svg, caption, url }
  function shareImageCardHTML(opts) {
    opts = opts || {};
    var isStats = opts.kind === 'stats';
    var heading = isStats ? 'Share the stats leaders' : 'Share the points table';
    var blurb = isStats
      ? 'Turn the caps, top batters/bowlers and MVP leaderboard into one picture for WhatsApp or Facebook.'
      : 'Turn this table into one picture for WhatsApp or Facebook — team colours and form badges included.';
    return '<div class="card share-card share-image-card no-print" data-shareimg-kind="' + esc(opts.kind || 'standings') + '">' +
      '<h3>' + ic('share') + heading + '</h3>' +
      '<p class="small">' + blurb + ' Download the PNG and attach it to your post, or tap <strong>Share image</strong> on a phone to send the picture directly.</p>' +
      '<div class="share-image-preview">' + (opts.svg || '') + '</div>' +
      '<label class="share-label" for="shareimg-caption-' + esc(opts.kind || 'standings') + '">Caption</label>' +
      '<textarea id="shareimg-caption-' + esc(opts.kind || 'standings') + '" class="share-text" rows="4" readonly>' + esc(opts.caption || '') + '</textarea>' +
      '<div class="share-row share-actions">' +
      '<button class="btn btn-sm btn-primary" type="button" data-shareimg-png>' + ic('download') + 'Download PNG</button>' +
      '<button class="btn btn-sm" type="button" data-shareimg-svg>Download SVG</button>' +
      '<button class="btn btn-sm" type="button" data-shareimg-copy>Copy caption</button>' +
      '<button class="btn btn-sm" type="button" data-shareimg-native>Share image…</button>' +
      '</div></div>';
  }

  var api = {
    WIDTH: WIDTH,
    COLORS: C,
    standingsModel: standingsModel,
    standingsCaption: standingsCaption,
    statsModel: statsModel,
    statsCaption: statsCaption,
    standingsSvg: standingsSvg,
    statsSvg: statsSvg,
    shareImageCardHTML: shareImageCardHTML,
    slugify: slugify,
    fmtNrr: fmtNrr,
    truncate: truncate
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.ShareImage = api;
})(typeof window !== 'undefined' ? window : globalThis);
