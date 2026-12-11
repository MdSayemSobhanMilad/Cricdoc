/*
 * pdf.js — Hand-written PDF scorecard generator (no libraries).
 *
 * Produces a valid PDF 1.4 document with a correct xref table using
 * only the standard Helvetica / Helvetica-Bold fonts (no embedding),
 * so the app can offer a direct "Download PDF scorecard" that works
 * offline from file:// without the browser print dialog.
 *
 * UMD: browser global `Pdf`, Node `module.exports` (tests/pdf.test.js).
 *
 * Public API:
 *   assembleScorecardModel(opts) -> plain model (see below)
 *   buildScorecardPdf(model)     -> Uint8Array (PDF bytes)
 *   scorecardFilename(model)     -> "scorecard-a-vs-b-2026-12-16.pdf"
 *   buildTournamentSummaryPdf(model) -> Uint8Array (PDF bytes)
 *   tournamentSummaryFilename(model) -> "<tournament>-summary.pdf"
 *   sanitize(str)                -> WinAnsi-safe string
 *
 * The tournament summary model is assembled by
 * js/tournamentsummary.js (cover facts, points table(s), knockout
 * results, awards, top stats, records, Team of the Tournament);
 * layoutTournamentSummary renders it with the same Builder
 * primitives as the scorecard.
 *
 * Model shape:
 * {
 *   tournamentName, matchTitle, teamAName, teamBName, venue, date,
 *   metaLine, statusLine, momLine (nullable),
 *   innings: [{ title, scoreLine, batting: [{name, dismissal, runs,
 *     balls, fours, sixes, sr}], extrasLine, totalLine, didNotBatLine,
 *     fowLine, bowling: [{name, overs, maidens, runs, wickets, econ}] }],
 *   playingXIs: [{teamName, players:[names]}] (optional),
 *   generatedAt (Date | ISO string | display string)
 * }
 *
 * assembleScorecardModel accepts derived data in the shapes produced
 * by scoring.js: innings entries { battingTeamName, summary,
 * battingCard, bowlingCard, didNotBat:[names] } where summary is
 * Scoring.summary() output. It formats every line the PDF prints.
 */
(function (global) {
  'use strict';

  /* ---------- WinAnsi sanitization ---------- */

  // Unicode -> WinAnsi byte (as a latin1 char) for the punctuation the
  // app actually emits. Anything else outside latin1 falls back safely.
  var WINANSI_MAP = {
    '—': '\x97', // em dash
    '–': '\x96', // en dash
    '•': '\x95', // bullet
    '·': '\xB7', // middle dot
    '×': '\xD7', // multiplication sign
    '‘': '\x91', '’': '\x92', // curly single quotes
    '“': '\x93', '”': '\x94', // curly double quotes
    '…': '\x85', // ellipsis
    '৳': 'Tk', // taka sign -> text fallback
    '↩': '<-', '↪': '->', '↑': '^', '↓': 'v',
    '★': '*', '☆': '*'
  };

  function sanitize(str) {
    var s = String(str == null ? '' : str);
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      var code = s.charCodeAt(i);
      if (Object.prototype.hasOwnProperty.call(WINANSI_MAP, ch)) { out += WINANSI_MAP[ch]; continue; }
      if (code < 0x20) { out += (ch === '\n' || ch === '\r' || ch === '\t') ? ' ' : ''; continue; }
      // Idempotency: chars already mapped into the WinAnsi 0x80-0x9F
      // range (ellipsis, curly quotes, bullet, dashes) pass through,
      // so sanitize(sanitize(s)) === sanitize(s).
      if (code === 0x85 || (code >= 0x91 && code <= 0x97)) { out += ch; continue; }
      if (code <= 0x7E) { out += ch; continue; }              // printable ASCII
      if (code >= 0xA0 && code <= 0xFF) { out += ch; continue; } // latin1 == WinAnsi here
      // Surrogate pairs (emoji etc.): skip the pair entirely.
      if (code >= 0xD800 && code <= 0xDBFF) { i++; continue; }
      out += '?';
    }
    return out;
  }

  function escapePdfText(str) {
    return String(str).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  }

  /* ---------- team colours + avatar initials (v9.20.0) ---------- */
  // Self-contained copies of the teamcolors.js rules so pdf.js stays
  // loadable on its own: validated #RRGGBB, white-or-ink text by
  // contrast, first+last player initials, team initial codes.
  function normalizeHexPdf(v) {
    if (v == null) return null;
    var m = String(v).trim().match(/^#?([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/);
    if (!m) return null;
    var h = m[1];
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    return '#' + h.toUpperCase();
  }
  function rgb01(hex) {
    var h = normalizeHexPdf(hex) || '#12315E';
    return [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
  }
  function luminancePdf(hex) {
    var c = rgb01(hex);
    function lin(v) { return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
    return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  }
  function textOnPdf(hex) {
    var l = luminancePdf(hex);
    var white = 1.05 / (l + 0.05);
    var ink = (l + 0.05) / (luminancePdf('#12233F') + 0.05);
    return white >= ink ? '#FFFFFF' : '#12233F';
  }
  function initialsPdf(name) {
    var words = String(name == null ? '' : name).replace(/\s*\*\s*$/, '').trim().split(/\s+/)
      .map(function (w) { return w.replace(/[^A-Za-z0-9]/g, ''); }).filter(Boolean);
    if (!words.length) return '?';
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return (words[0].charAt(0) + words[words.length - 1].charAt(0)).toUpperCase();
  }
  function teamInitialsPdf(name) {
    var words = String(name == null ? '' : name).trim().split(/\s+/).filter(Boolean);
    if (!words.length) return 'TBD';
    if (words.length === 1) return (words[0].replace(/[^A-Za-z0-9]/g, '') || words[0]).slice(0, 3).toUpperCase();
    return words.slice(0, 3).map(function (x) { return x.charAt(0); }).join('').toUpperCase();
  }

  /* ---------- Helvetica width estimation (units per 1000 em) ---------- */

  var CHAR_UNITS = {
    ' ': 278, '!': 278, '"': 355, '#': 556, '$': 556, '%': 889, '&': 667,
    "'": 222, '(': 333, ')': 333, '*': 389, '+': 584, ',': 278, '-': 333,
    '.': 278, '/': 278, ':': 278, ';': 278, '<': 584, '=': 584, '>': 584,
    '?': 556, '@': 1015, '[': 278, ']': 278, '_': 556,
    'I': 278, 'M': 833, 'W': 944,
    'f': 278, 'i': 222, 'j': 222, 'l': 222, 'm': 833, 'r': 333, 't': 278, 'w': 722,
    '\x95': 350, '\x96': 556, '\x97': 1000, '\xB7': 278, '\xD7': 584, '\x85': 1000
  };
  function charUnits(ch) {
    if (Object.prototype.hasOwnProperty.call(CHAR_UNITS, ch)) return CHAR_UNITS[ch];
    var c = ch.charCodeAt(0);
    if (c >= 48 && c <= 57) return 556;        // digits
    if (c >= 65 && c <= 90) return 667;        // uppercase (approx)
    if (c >= 97 && c <= 122) return 556;       // lowercase (approx)
    return 556;
  }
  function textWidth(str, size) {
    var s = sanitize(str), units = 0;
    for (var i = 0; i < s.length; i++) units += charUnits(s[i]);
    return units * size / 1000;
  }
  function truncateToWidth(str, maxWidth, size) {
    var s = sanitize(str);
    if (textWidth(s, size) <= maxWidth) return s;
    var suffix = '...';
    while (s.length && textWidth(s + suffix, size) > maxWidth) s = s.slice(0, -1);
    return s + suffix;
  }
  function wrapText(str, maxWidth, size) {
    var words = sanitize(str).split(/\s+/).filter(Boolean);
    var lines = [], cur = '';
    words.forEach(function (w) {
      var trial = cur ? cur + ' ' + w : w;
      if (textWidth(trial, size) <= maxWidth || !cur) cur = trial;
      else { lines.push(cur); cur = w; }
    });
    if (cur) lines.push(cur);
    return lines.length ? lines : [''];
  }

  /* ---------- model assembly ---------- */

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function formatMatchDate(d) {
    if (!d) return '';
    var m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return String(d);
    return Number(m[3]) + ' ' + MONTHS[Number(m[2]) - 1] + ' ' + m[1];
  }
  function formatGeneratedAt(g) {
    if (g == null) g = new Date();
    if (typeof g === 'string' && g.indexOf('T') === -1) return g; // display string passthrough
    var d = (g instanceof Date) ? g : new Date(g);
    if (isNaN(d)) return String(g);
    var hh = d.getHours(), mm = d.getMinutes();
    var ampm = hh >= 12 ? 'PM' : 'AM';
    var h12 = hh % 12; if (h12 === 0) h12 = 12;
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear() + ', ' +
      h12 + ':' + (mm < 10 ? '0' : '') + mm + ' ' + ampm;
  }
  function ordinal(n) { return n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : n + 'th'; }
  function num(v, digits) {
    if (v == null || v === '') return '';
    var n = Number(v);
    return isNaN(n) ? String(v) : n.toFixed(digits == null ? 0 : digits);
  }

  function extrasLineOf(ex) {
    if (!ex) return null;
    var parts = 'w ' + (ex.wides ? ex.wides.runs : 0) + ', nb ' + (ex.noballs ? ex.noballs.runs : 0) +
      ', b ' + (ex.byes ? ex.byes.runs : 0) + ', lb ' + (ex.legbyes ? ex.legbyes.runs : 0);
    if (ex.overthrows && ex.overthrows.runs) parts += ', overthrow runs ' + ex.overthrows.runs + ' in batter runs';
    return 'Extras: ' + (ex.total || 0) + ' (' + parts + ')';
  }
  function fowLineOf(fow, playerNames) {
    if (!fow || !fow.length) return null;
    var names = playerNames || {};
    return 'Fall of wickets: ' + fow.map(function (f) {
      var nm = f.playerName || names[f.playerId] || f.playerId || '';
      return f.wicket + '-' + f.score + ' (' + nm + ', ' + f.overs + ' ov)';
    }).join(' · ');
  }
  function scoreOf(s) { return s.runs + '/' + s.wickets + ' (' + s.overs + ' ov)'; }

  function statusLineOf(opts, inningsModels) {
    if (opts.statusLine) return opts.statusLine;
    if (opts.resultText) return opts.resultText;
    if (!inningsModels.length) return 'Match not started';
    var last = inningsModels[inningsModels.length - 1];
    var s = last._summary;
    if (!s) return 'Live';
    if (s.inningsEnded && inningsModels.length === 1) {
      return 'Innings break — ' + last._teamName + ' ' + scoreOf(s);
    }
    var line = 'Live — ' + last._teamName + ' ' + scoreOf(s);
    if (s.runsNeeded != null && s.ballsRemaining != null && !s.inningsEnded) {
      line += ', need ' + s.runsNeeded + ' off ' + s.ballsRemaining + ' balls';
    }
    return line;
  }

  /* ---------- analysis sections (v9.24.0) ---------- */
  // The app passes derived analysis per innings (partnerships,
  // milestones, over series, wagon data, commentary entries);
  // these mappers shape them into plain PDF rows. Every section
  // is optional: legacy matches without the data omit it.
  function revisedNoteOf(s) {
    var rt = s && s.revisedTarget;
    if (!rt) return null;
    var bits = [];
    if (rt.target != null) bits.push('target ' + rt.target);
    else if (s.target != null) bits.push('target ' + s.target);
    if (rt.oversLimit != null) bits.push(rt.oversLimit + ' overs');
    if (rt.par != null) bits.push('par ' + rt.par);
    return 'Rain-revised chase' + (bits.length ? ': ' + bits.join(' · ') : '') + '.';
  }
  function partnershipRowsOf(stands) {
    if (!stands || !stands.length) return null;
    return stands.map(function (st) {
      var pair = (st.batters || []).map(function (b) {
        return b.name + ' ' + b.runs + ' (' + b.balls + ')';
      }).join(' & ');
      var endScore = st.endScore != null ? st.endScore : (st.startScore + st.runs);
      var endOvers = st.endOvers || st.startOvers || '';
      return {
        wicket: ordinal(st.wicket) + ' wkt',
        pair: pair,
        runs: String(st.runs) + (st.unbroken || st.inProgress ? '*' : ''),
        balls: String(st.balls),
        rr: st.runRate != null ? num(st.runRate, 2) : '—',
        score: endScore + '/' + (st.wicketsAtEnd != null ? st.wicketsAtEnd : st.wicket - 1) +
          (endOvers ? ' (' + endOvers + ' ov)' : '')
      };
    });
  }
  function bowlingSpellsOf(a) {
    if (!a || !a.ballsBowled || !a.bowlers || !a.bowlers.length) return null;
    function phaseText(f) {
      if (!f) return '—';
      return f.figures + ' (' + num(f.economy, 2) + ')';
    }
    function range(from, to) {
      return from === to ? 'Over ' + from : 'Overs ' + from + '–' + to;
    }
    var ord = ['th', 'st', 'nd', 'rd'];
    function ordinalPdf(n) {
      var v = n % 100;
      return n + (ord[(v - 20) % 10] || ord[v] || ord[0]);
    }
    return {
      phases: (a.phases || []).map(function (p) {
        return { phase: p.label + ' (' + range(p.fromOver, p.toOver) + ')',
          overs: p.bowled ? p.oversBowled : '—',
          runs: p.bowled ? num(p.runs) : '—',
          wkts: p.bowled ? num(p.wickets) : '—',
          rr: num(p.runRate, 2) };
      }),
      spells: (a.spells || []).map(function (sp) {
        return { bowler: sp.name || '',
          spell: ordinalPdf(sp.spellIndex) + ' · ' + range(sp.fromOver, sp.toOver),
          overs: String(sp.overs), maidens: num(sp.maidens), runs: num(sp.runs),
          wkts: num(sp.wickets), econ: num(sp.economy, 2),
          dots: num(sp.dots) + (sp.dotPct != null ? ' (' + num(sp.dotPct, 1) + '%)' : '') };
      }),
      bowlers: (a.bowlers || []).map(function (b) {
        return { bowler: b.name || '',
          powerplay: phaseText(b.phases && b.phases.powerplay),
          middle: phaseText(b.phases && b.phases.middle),
          death: phaseText(b.phases && b.phases.death),
          overall: phaseText(b) };
      }),
      note: 'Figures read overs–maidens–runs–wickets (economy in brackets). ' +
        'Phases scale with the overs quota: first 30% powerplay, last 25% death overs. ' +
        'A spell is a bowler\u2019s run of overs at alternate ends; returning after missing ' +
        'two or more overs starts a new spell.'
    };
  }
  function milestoneLinesOf(events) {
    if (!events || !events.length) return null;
    return events.map(function (e) {
      var line = String(e.label || '');
      if (e.detail) line += ' — ' + e.detail;
      if (e.ballLabel) line += ' (' + e.ballLabel + ' ov)';
      return line;
    });
  }
  function manhattanOf(series) {
    if (!series || !series.overs || !series.overs.length) return null;
    return {
      overs: series.overs.map(function (o) { return { over: o.over, runs: o.runs, wickets: o.wickets }; }),
      maxRuns: series.maxOverRuns || series.overs.reduce(function (a, o) { return Math.max(a, o.runs); }, 0)
    };
  }
  function wagonShotsOf(shots) {
    return (shots || []).map(function (sh) {
      return { angle: sh.angle, frac: sh.frac != null ? sh.frac : (sh.runs >= 4 ? 1 : 0.5),
        runs: sh.runs, boundary: !!sh.boundary || sh.runs >= 4 };
    });
  }
  function wagonSummaryText(sum) {
    if (!sum) return '';
    var bits = [sum.shots + ' directed shots', sum.runs + ' runs', sum.fours + ' fours', sum.sixes + ' sixes'];
    if (sum.topZone) bits.push('most to ' + sum.topZone.label + ' (' + sum.topZone.runs + ')');
    return bits.join(' · ');
  }
  function wagonOf(w) {
    if (!w || !w.totalShots) return null;
    return {
      team: { shots: wagonShotsOf(w.team && w.team.shots), summary: wagonSummaryText(w.team && w.team.summary) },
      batters: (w.byBatter || []).map(function (b) {
        return { name: b.name || b.playerId || '', shots: wagonShotsOf(b.shots), summary: wagonSummaryText(b.summary) };
      }).filter(function (b) { return b.shots.length; })
    };
  }
  function commentaryRowsOf(entries) {
    if (!entries || !entries.length) return null;
    return entries.map(function (e) {
      var label = e.type === 'ball' ? (e.ballLabel || '')
        : e.type === 'overEnd' ? 'Over ' + e.overNumber
        : e.type === 'revision' ? 'Rain' : e.type === 'impact' ? 'Impact' : 'End';
      var text = e.type === 'ball' ? String(e.text || '').replace(/^[^—]+— /, '') : String(e.text || '');
      return { kind: e.type || 'ball', label: label, text: text,
        score: e.scoreAfter ? e.scoreAfter.runs + '/' + e.scoreAfter.wickets : '' };
    });
  }
  function wormOf(w) {
    if (!w || !w.series || !w.series.length) return null;
    return {
      target: w.target != null ? w.target : null,
      series: w.series.map(function (sr) {
        return { name: sr.name || '', color: normalizeHexPdf(sr.color),
          points: (sr.points || []).map(function (pt) { return { x: pt.x, y: pt.y }; }),
          wickets: (sr.wickets || []).map(function (pt) { return { x: pt.x, y: pt.y }; }) };
      })
    };
  }
  function mvpRowsOf(rows) {
    if (!rows || !rows.length) return null;
    return rows.map(function (r, i) {
      return { rank: String(i + 1), name: r.name || '', team: r.teamName || '',
        bat: num(r.batting), bowl: num(r.bowling), field: num(r.fielding),
        bonus: num(r.bonus), total: num(r.total) };
    });
  }

  // Map Stats.computeMatchImpact ranked entries to mvpRows input.
  // Ranked entries carry FLAT batting/bowling/fielding/bonus/total
  // fields (plus a breakdown mirror) — there is no `points` object
  // on them. Reading e.points.* here was the v9.24.0 regression
  // that made every real scorecard PDF fail with "Could not
  // generate PDF"; keep this mapping in one tested place.
  function mvpRowsFromRanked(ranked, teamNameFn, limit) {
    if (!ranked || !ranked.length) return null;
    var cap = limit == null ? 12 : limit;
    return ranked.slice(0, cap).map(function (e) {
      var p = (e && e.breakdown) || e || {};
      return { name: e ? e.name : '',
        teamName: (e && e.teamName) || (teamNameFn && e ? teamNameFn(e.teamId) : '') || '',
        batting: p.batting, bowling: p.bowling,
        fielding: p.fielding, bonus: p.bonus, total: p.total };
    });
  }

  function assembleScorecardModel(opts) {
    opts = opts || {};
    var playerNames = opts.playerNames || {};
    var inningsModels = (opts.innings || []).map(function (inn, i) {
      var s = inn.summary || {};
      var batting = (inn.battingCard || []).map(function (b) {
        return {
          name: String(b.name || '') + (b.isStriker ? ' *' : '') + (b.isImpactIn ? ' (Impact)' : ''),
          initials: initialsPdf(b.name || ''),
          color: normalizeHexPdf(inn.battingTeamColor),
          dismissal: (b.dismissal ? String(b.dismissal) : (b.out ? 'out' : 'not out')) +
            (b.replacedByImpact ? ' · replaced by impact player' : ''),
          runs: num(b.runs), balls: num(b.balls), fours: num(b.fours), sixes: num(b.sixes),
          sr: num(b.strikeRate != null ? b.strikeRate : b.sr, 1)
        };
      });
      var bowling = (inn.bowlingCard || []).map(function (b) {
        return { name: String(b.name || '') + (b.isImpactIn ? ' (Impact)' : '') +
            (b.replacedByImpact ? ' (replaced)' : ''), initials: initialsPdf(b.name || ''),
          color: normalizeHexPdf(inn.bowlingTeamColor),
          overs: String(b.overs == null ? '' : b.overs),
          maidens: num(b.maidens), runs: num(b.runs), wickets: num(b.wickets),
          econ: num(b.economy != null ? b.economy : b.econ, 2) };
      });
      var totalLine = 'Total: ' + scoreOf(s);
      if (s.crr != null) totalLine += '  ·  CRR ' + num(s.crr, 2);
      if (s.target != null) totalLine += '  ·  Target ' + s.target +
        (s.revisedTarget ? ' (revised, par ' + s.revisedTarget.par + ')' : '');
      return {
        title: inn.superOver
          ? (inn.battingTeamName || 'Team') + ' — Super over ' + (inn.superOverRound || 1)
          : (inn.battingTeamName || 'Team') + ' — ' + ordinal(i + 1) + ' innings',
        scoreLine: scoreOf(s),
        color: normalizeHexPdf(inn.battingTeamColor),
        bowlingColor: normalizeHexPdf(inn.bowlingTeamColor),
        superOver: !!inn.superOver,
        batting: batting,
        extrasLine: extrasLineOf(s.extras),
        totalLine: totalLine,
        revisedNote: revisedNoteOf(s),
        didNotBatLine: (inn.didNotBat && inn.didNotBat.length) ? 'Did not bat: ' + inn.didNotBat.join(', ') : null,
        fowLine: fowLineOf(s.fallOfWickets, playerNames),
        bowling: bowling,
        partnerships: partnershipRowsOf(inn.partnerships),
        bowlingSpells: bowlingSpellsOf(inn.bowlingSpells),
        milestones: milestoneLinesOf(inn.milestones),
        manhattan: manhattanOf(inn.manhattan),
        wagon: wagonOf(inn.wagon),
        commentary: commentaryRowsOf(inn.commentary),
        _summary: s, _teamName: inn.battingTeamName || 'Team'
      };
    });
    var momLine = null;
    if (opts.momLine) momLine = opts.momLine;
    else if (opts.mom && opts.mom.name) {
      momLine = 'Man of the Match: ' + opts.mom.name +
        (opts.mom.teamName ? ' (' + opts.mom.teamName + ')' : '') +
        (opts.mom.points != null ? ' — ' + opts.mom.points + ' pts' : '') +
        (opts.mom.auto === false ? ' (organizer pick)' : '');
    }
    var metaParts = [];
    var fd = formatMatchDate(opts.date);
    if (fd) metaParts.push(fd);
    if (opts.venue) metaParts.push(String(opts.venue));
    var model = {
      tournamentName: opts.tournamentName || '',
      matchTitle: opts.matchTitle || '',
      teamAName: opts.teamAName || '', teamBName: opts.teamBName || '',
      teamAColor: normalizeHexPdf(opts.teamAColor), teamBColor: normalizeHexPdf(opts.teamBColor),
      venue: opts.venue || '', date: opts.date || '',
      metaLine: opts.metaLine || metaParts.join(' · '),
      statusLine: statusLineOf(opts, inningsModels),
      momLine: momLine,
      innings: inningsModels.map(function (m) {
        var copy = {}; Object.keys(m).forEach(function (k) { if (k[0] !== '_') copy[k] = m[k]; }); return copy;
      }),
      playingXIs: opts.playingXIs || null,
      worm: wormOf(opts.worm),
      mvpRows: mvpRowsOf(opts.mvpRows),
      superOverLines: inningsModels.filter(function (m) { return m.superOver; })
        .map(function (m) { return m.title + ': ' + m.scoreLine; }),
      generatedAt: formatGeneratedAt(opts.generatedAt)
    };
    return model;
  }

  function slugPart(s) {
    return sanitize(String(s || '')).toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'team';
  }
  function scorecardFilename(model) {
    model = model || {};
    var a = model.teamAName, b = model.teamBName;
    if ((!a || !b) && model.matchTitle && model.matchTitle.indexOf(' vs ') !== -1) {
      var parts = model.matchTitle.split(' vs '); a = parts[0]; b = parts[1];
    }
    var date = '';
    var dm = String(model.date || '').match(/^(\d{4}-\d{2}-\d{2})/);
    if (dm) date = dm[1];
    else {
      var d = new Date();
      date = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    return 'scorecard-' + slugPart(a || 'team-a') + '-vs-' + slugPart(b || 'team-b') + '-' + date + '.pdf';
  }

  /* ---------- PDF layout ---------- */

  var PAGE_W = 595, PAGE_H = 842, MARGIN = 36;
  var LEFT = MARGIN, RIGHT = PAGE_W - MARGIN, CONTENT_W = RIGHT - LEFT;
  var TOP = PAGE_H - MARGIN, BOTTOM = 52;

  function fmt(n) { return String(Math.round(n * 100) / 100); }

  function Builder() { this.pages = [[]]; this.y = TOP; }
  Builder.prototype.ops = function () { return this.pages[this.pages.length - 1]; };
  Builder.prototype.newPage = function () { this.pages.push([]); this.y = TOP; };
  Builder.prototype.ensure = function (h) { if (this.y - h < BOTTOM) this.newPage(); };
  Builder.prototype.text = function (x, y, str, size, bold) {
    this.ops().push('BT /F' + (bold ? '2' : '1') + ' ' + size + ' Tf ' + fmt(x) + ' ' + fmt(y) +
      ' Td (' + escapePdfText(sanitize(str)) + ') Tj ET');
  };
  Builder.prototype.textRight = function (rightX, y, str, size, bold) {
    this.text(rightX - textWidth(str, size), y, str, size, bold);
  };
  // Team-colour drawing (v9.20.0): filled rects + coloured text.
  Builder.prototype.fillRect = function (x, yTop, w, h, hex) {
    var c = rgb01(hex);
    this.ops().push(fmt(c[0]) + ' ' + fmt(c[1]) + ' ' + fmt(c[2]) + ' rg ' +
      fmt(x) + ' ' + fmt(yTop - h) + ' ' + fmt(w) + ' ' + fmt(h) + ' re f 0 0 0 rg');
  };
  Builder.prototype.textFill = function (x, y, str, size, bold, hex) {
    var c = rgb01(hex);
    this.ops().push(fmt(c[0]) + ' ' + fmt(c[1]) + ' ' + fmt(c[2]) + ' rg');
    this.text(x, y, str, size, bold);
    this.ops().push('0 0 0 rg');
  };
  // Avatar chip: colour block with initials, baseline-aligned to a
  // text row whose baseline is `baseline`.
  Builder.prototype.avatarChip = function (x, baseline, initials, hex, w) {
    var chipW = w || 14, chipH = 11;
    var bg = normalizeHexPdf(hex) || '#12315E';
    this.fillRect(x, baseline + 8.5, chipW, chipH, bg);
    var size = chipW > 16 ? 7.5 : 6.5;
    var tx = x + (chipW - textWidth(initials, size)) / 2;
    this.textFill(tx, baseline + 1.2, initials, size, true, textOnPdf(bg));
  };
  // Vector drawing for charts (v9.24.0). PDF y grows upward;
  // callers pass absolute page coordinates.
  Builder.prototype.strokeColor = function (hex) {
    var c = rgb01(hex);
    this.ops().push(fmt(c[0]) + ' ' + fmt(c[1]) + ' ' + fmt(c[2]) + ' RG');
  };
  Builder.prototype.resetStroke = function () { this.ops().push('0 0 0 RG 0 0 0 rg'); };
  Builder.prototype.segment = function (x1, y1, x2, y2, hex, width, dash) {
    this.strokeColor(hex);
    this.ops().push(fmt(width || 1) + ' w' + (dash ? ' [' + dash + '] 0 d' : ' [] 0 d') +
      ' ' + fmt(x1) + ' ' + fmt(y1) + ' m ' + fmt(x2) + ' ' + fmt(y2) + ' l S');
    this.resetStroke();
  };
  Builder.prototype.polyline = function (pts, hex, width) {
    if (!pts || pts.length < 2) return;
    this.strokeColor(hex);
    var d = fmt(width || 1.4) + ' w [] 0 d ' + fmt(pts[0].x) + ' ' + fmt(pts[0].y) + ' m';
    for (var i = 1; i < pts.length; i++) d += ' ' + fmt(pts[i].x) + ' ' + fmt(pts[i].y) + ' l';
    this.ops().push(d + ' S');
    this.resetStroke();
  };
  Builder.prototype.circle = function (cx, cy, r, strokeHex, fillHex, width) {
    var k = 0.5523 * r;
    var d = fmt(cx - r) + ' ' + fmt(cy) + ' m ' +
      fmt(cx - r) + ' ' + fmt(cy + k) + ' ' + fmt(cx - k) + ' ' + fmt(cy + r) + ' ' + fmt(cx) + ' ' + fmt(cy + r) + ' c ' +
      fmt(cx + k) + ' ' + fmt(cy + r) + ' ' + fmt(cx + r) + ' ' + fmt(cy + k) + ' ' + fmt(cx + r) + ' ' + fmt(cy) + ' c ' +
      fmt(cx + r) + ' ' + fmt(cy - k) + ' ' + fmt(cx + k) + ' ' + fmt(cy - r) + ' ' + fmt(cx) + ' ' + fmt(cy - r) + ' c ' +
      fmt(cx - k) + ' ' + fmt(cy - r) + ' ' + fmt(cx - r) + ' ' + fmt(cy - k) + ' ' + fmt(cx - r) + ' ' + fmt(cy) + ' c';
    if (fillHex) { var f = rgb01(fillHex); this.ops().push(fmt(f[0]) + ' ' + fmt(f[1]) + ' ' + fmt(f[2]) + ' rg'); }
    if (strokeHex) this.strokeColor(strokeHex);
    this.ops().push(fmt(width || 1) + ' w [] 0 d ' + d + (fillHex && strokeHex ? ' B' : fillHex ? ' f' : ' S'));
    this.resetStroke();
  };
  // Navy -> maroon hero band: vertical strips interpolating the
  // hub gradient (PDF has no cheap gradient without shadings).
  Builder.prototype.heroBand = function (yTop, h) {
    var from = rgb01('#0A1A33'), to = rgb01('#6D0F2E'), strips = 28, w = CONTENT_W / strips;
    for (var i = 0; i < strips; i++) {
      var t = i / (strips - 1);
      var c = [0, 1, 2].map(function (k) { return from[k] + (to[k] - from[k]) * t; });
      this.ops().push(fmt(c[0]) + ' ' + fmt(c[1]) + ' ' + fmt(c[2]) + ' rg ' +
        fmt(LEFT + i * w) + ' ' + fmt(yTop - h) + ' ' + fmt(w + 0.6) + ' ' + fmt(h) + ' re f');
    }
    this.ops().push('0 0 0 rg');
  };
  // Section heading with a colour bar.
  Builder.prototype.section = function (title, hex) {
    this.spacer(7);
    this.ensure(20);
    this.fillRect(LEFT, this.y - 1, 4, 14, hex || '#0A1A33');
    this.text(LEFT + 9, this.y - 11.5, title, 11.5, true);
    this.y -= 20;
  };
  Builder.prototype.rule = function (y, width) {
    this.ops().push((width || 0.7) + ' w ' + fmt(LEFT) + ' ' + fmt(y) + ' m ' + fmt(RIGHT) + ' ' + fmt(y) + ' l S');
  };
  Builder.prototype.line = function (str, size, bold, gapAfter) {
    var leading = size * 1.4;
    this.ensure(leading);
    this.text(LEFT, this.y - size, str, size, bold);
    this.y -= leading + (gapAfter || 0);
  };
  Builder.prototype.wrapped = function (str, size, bold, gapAfter) {
    var self = this;
    wrapText(str, CONTENT_W, size).forEach(function (ln) { self.line(ln, size, bold, 0); });
    this.y -= (gapAfter || 0);
  };
  Builder.prototype.spacer = function (h) { this.ensure(h); this.y -= h; };

  // columns: [{title, x, w, align}] x/w relative to LEFT. rows: array of cell strings.
  // chips (optional): per-row {initials, color} avatar chips drawn
  // before the first column, which shifts right to make room.
  Builder.prototype.table = function (columns, rows, chips, opts) {
    var self = this, size = 8.5, rowH = 12.5;
    opts = opts || {};
    var headerColor = normalizeHexPdf(opts.headerColor) || '#0A1A33';
    var chipShift = (chips && chips.some(Boolean)) ? 17 : 0;
    function colX(c, i) { return LEFT + c.x + (i === 0 ? chipShift : 0); }
    function header() {
      self.ensure(rowH + 4);
      self.fillRect(LEFT, self.y + 2.5, CONTENT_W, rowH + 2, headerColor);
      var ink = textOnPdf(headerColor);
      columns.forEach(function (c, i) {
        if (c.align === 'right') {
          var tx = LEFT + c.x + c.w - 2 - textWidth(c.title, size);
          self.textFill(tx, self.y - size, c.title, size, true, ink);
        } else self.textFill(colX(c, i), self.y - size, c.title, size, true, ink);
      });
      self.y -= rowH + 2;
    }
    header();
    if (!rows.length) {
      self.line('—', size, false, 2);
      return;
    }
    rows.forEach(function (row, ri) {
      if (self.y - rowH < BOTTOM) { self.newPage(); header(); }
      if (opts.zebra !== false && ri % 2 === 1) self.fillRect(LEFT, self.y + 2.5, CONTENT_W, rowH, '#EEF2F8');
      var chip = chips && chips[ri];
      if (chip && chip.initials) self.avatarChip(LEFT, self.y - size, chip.initials, chip.color);
      columns.forEach(function (c, i) {
        var w = c.w - 3 - (i === 0 ? chipShift : 0);
        var cell = truncateToWidth(row[i] == null ? '' : row[i], w, size);
        if (c.align === 'right') self.textRight(LEFT + c.x + c.w - 2, self.y - size, cell, size, false);
        else self.text(colX(c, i), self.y - size, cell, size, false);
      });
      self.y -= rowH;
    });
    this.rule(this.y + 3, 0.4);
    this.y -= 4;
  };

  var BATTING_COLS = [
    { title: 'Batter', x: 0, w: 168, align: 'left' },
    { title: 'Dismissal', x: 172, w: 172, align: 'left' },
    { title: 'R', x: 348, w: 32, align: 'right' },
    { title: 'B', x: 384, w: 32, align: 'right' },
    { title: '4s', x: 420, w: 26, align: 'right' },
    { title: '6s', x: 450, w: 26, align: 'right' },
    { title: 'SR', x: 480, w: 43, align: 'right' }
  ];
  var BOWLING_COLS = [
    { title: 'Bowler', x: 0, w: 232, align: 'left' },
    { title: 'O', x: 238, w: 48, align: 'right' },
    { title: 'M', x: 290, w: 36, align: 'right' },
    { title: 'R', x: 330, w: 48, align: 'right' },
    { title: 'W', x: 382, w: 36, align: 'right' },
    { title: 'Econ', x: 422, w: 101, align: 'right' }
  ];

  /* ---------- charts + wagon wheels (v9.24.0) ---------- */
  var MAGENTA = '#C2185B', NAVY = '#0A1A33', GREY = '#78909C', LIGHT_LINE = '#D5DCE8';

  function niceMax(v) {
    if (!v || v <= 0) return 10;
    var mag = Math.pow(10, Math.floor(Math.log10(v)));
    var steps = [1, 1.5, 2, 2.5, 5, 10];
    for (var i = 0; i < steps.length; i++) if (steps[i] * mag >= v) return steps[i] * mag;
    return 10 * mag;
  }

  function drawManhattan(b, man, color, teamName) {
    if (!man || !man.overs.length) return;
    var plotH = 104, labelH = 26;
    b.ensure(plotH + labelH + 34);
    b.section('Manhattan — runs per over (' + teamName + ')', color);
    var x0 = LEFT + 26, x1 = RIGHT - 4, baseY = b.y - plotH;
    var maxV = niceMax(man.maxRuns);
    [0, 0.5, 1].forEach(function (f) {
      var gy = baseY + plotH * f, val = Math.round(maxV * f);
      b.segment(x0, gy, x1, gy, f === 0 ? GREY : LIGHT_LINE, f === 0 ? 0.9 : 0.5);
      b.textRight(x0 - 4, gy - 2.5, String(val), 7.5, false);
    });
    var n = man.overs.length;
    var slot = (x1 - x0) / n, barW = Math.min(18, slot * 0.62);
    man.overs.forEach(function (o, i) {
      var cx = x0 + slot * i + slot / 2;
      var h = maxV ? (o.runs / maxV) * plotH : 0;
      if (h > 0) b.fillRect(cx - barW / 2, baseY + h, barW, h, color || NAVY);
      for (var w = 0; w < o.wickets; w++) {
        b.circle(cx, baseY + h + 6 + w * 8, 2.6, null, MAGENTA, 1);
      }
      if (n <= 22 || (i + 1) % 2 === 0 || i === n - 1) {
        b.text(cx - textWidth(String(o.over), 7) / 2, baseY - 10, String(o.over), 7, false);
      }
    });
    b.text(x0, baseY - 21, 'Over', 7.5, false);
    b.text(x1 - textWidth('dot = wicket', 7.5), baseY - 21, 'dot = wicket', 7.5, false);
    b.y = baseY - labelH;
  }

  function drawWorm(b, worm) {
    if (!worm || !worm.series.length) return;
    var hasPoints = worm.series.some(function (sr) { return sr.points.length > 1; });
    if (!hasPoints) return;
    var plotH = 122, labelH = 30;
    b.ensure(plotH + labelH + 36);
    b.section('Worm — cumulative runs', NAVY);
    var x0 = LEFT + 30, x1 = RIGHT - 6, baseY = b.y - plotH;
    var maxX = 0, maxY = worm.target || 0;
    worm.series.forEach(function (sr) {
      sr.points.forEach(function (pt) { maxX = Math.max(maxX, pt.x); maxY = Math.max(maxY, pt.y); });
    });
    maxX = Math.max(1, Math.ceil(maxX));
    var yMax = niceMax(maxY * 1.05);
    [0, 0.5, 1].forEach(function (f) {
      var gy = baseY + plotH * f;
      b.segment(x0, gy, x1, gy, f === 0 ? GREY : LIGHT_LINE, f === 0 ? 0.9 : 0.5);
      b.textRight(x0 - 4, gy - 2.5, String(Math.round(yMax * f)), 7.5, false);
    });
    function X(v) { return x0 + (v / maxX) * (x1 - x0); }
    function Y(v) { return baseY + (v / yMax) * plotH; }
    if (worm.target != null && worm.target <= yMax) {
      b.segment(x0, Y(worm.target), x1, Y(worm.target), MAGENTA, 1, '4 3');
      b.textFill(x0 + 3, Y(worm.target) + 3, 'Target ' + worm.target, 7.5, true, MAGENTA);
    }
    worm.series.forEach(function (sr) {
      var col = sr.color || NAVY;
      b.polyline(sr.points.map(function (pt) { return { x: X(pt.x), y: Y(pt.y) }; }), col, 1.7);
      (sr.wickets || []).forEach(function (pt) { b.circle(X(pt.x), Y(pt.y), 2.4, null, MAGENTA, 1); });
    });
    for (var ov = 0; ov <= maxX; ov += (maxX > 24 ? 5 : maxX > 12 ? 2 : 1)) {
      b.text(X(ov) - textWidth(String(ov), 7) / 2, baseY - 10, String(ov), 7, false);
    }
    b.text(x0, baseY - 21, 'Overs', 7.5, false);
    var lx = x0 + 40;
    worm.series.forEach(function (sr) {
      var col = sr.color || NAVY;
      b.fillRect(lx, baseY - 17, 12, 4, col);
      var nm = truncateToWidth(sr.name, 130, 7.5);
      b.text(lx + 15, baseY - 20, nm, 7.5, false);
      lx += 15 + textWidth(nm, 7.5) + 16;
    });
    b.y = baseY - labelH;
  }

  function drawWheel(b, cx, cy, R, shots, color) {
    b.circle(cx, cy, R, '#90A4AE', '#F7FAF5', 1);
    b.circle(cx, cy, R * 0.62, LIGHT_LINE, null, 0.6);
    b.fillRect(cx - R * 0.07, cy + R * 0.26, R * 0.14, R * 0.52, '#EDE3C8');
    (shots || []).forEach(function (sh) {
      var a = (sh.angle * Math.PI) / 180;
      var ex = cx + R * sh.frac * Math.sin(a), ey = cy + R * sh.frac * Math.cos(a);
      var col = sh.runs >= 6 ? MAGENTA : sh.runs >= 4 ? (color || NAVY) : GREY;
      b.segment(cx, cy, ex, ey, col, sh.boundary ? 1.5 : 0.9);
      b.circle(ex, ey, 1.7, null, col, 1);
    });
    b.circle(cx, cy, 2, null, NAVY, 1);
  }

  function drawWagon(b, wagon, color, teamName) {
    if (!wagon) return;
    var R = 88;
    b.ensure(R * 2 + 60);
    b.section('Wagon wheels — ' + teamName, color);
    // Team wheel + summary
    var cy = b.y - R - 6;
    drawWheel(b, LEFT + R + 8, cy, R, wagon.team.shots, color);
    var tx = LEFT + R * 2 + 26;
    b.textFill(tx, cy + R - 14, truncateToWidth(teamName + ' — all batters', RIGHT - tx, 10), 10, true, NAVY);
    wrapText(wagon.team.summary, RIGHT - tx, 8.5).forEach(function (ln, i) {
      b.text(tx, cy + R - 28 - i * 11, ln, 8.5, false);
    });
    b.text(tx, cy + R - 28 - 3 * 11 - 6, 'Magenta = six · team colour = four · grey = runs', 7.5, false);
    b.y = cy - R - 10;
    // Per-batter wheels, two per row
    var batters = wagon.batters || [];
    for (var i = 0; i < batters.length; i += 2) {
      var r2 = 56;
      b.ensure(r2 * 2 + 40);
      var rowCy = b.y - r2 - 4;
      [0, 1].forEach(function (k) {
        var bt = batters[i + k];
        if (!bt) return;
        var cx = LEFT + (k === 0 ? 70 : 330);
        drawWheel(b, cx, rowCy, r2, bt.shots, color);
        var cap = truncateToWidth(bt.name, 170, 8.5);
        b.text(cx - textWidth(cap, 8.5) / 2, rowCy - r2 - 12, cap, 8.5, true);
        var sum = truncateToWidth(bt.summary, 240, 7);
        b.text(cx - textWidth(sum, 7) / 2, rowCy - r2 - 22, sum, 7, false);
      });
      b.y = rowCy - r2 - 28;
    }
  }

  function drawCommentary(b, rows, color) {
    if (!rows || !rows.length) return;
    b.section('Ball-by-ball commentary', color);
    rows.forEach(function (r) {
      if (r.kind === 'overEnd') {
        b.ensure(14);
        b.fillRect(LEFT, b.y + 2, CONTENT_W, 12.5, '#EEF2F8');
        b.text(LEFT + 4, b.y - 7.5, truncateToWidth(r.text, CONTENT_W - 60, 8), 8, true);
        if (r.score) b.textRight(RIGHT - 4, b.y - 7.5, r.score, 8, true);
        b.y -= 14;
        return;
      }
      var label = r.label || '';
      var lines = wrapText(r.text, CONTENT_W - 74, 8);
      lines.forEach(function (ln, li) {
        b.ensure(10.5);
        if (li === 0) {
          if (r.kind === 'revision') b.textFill(LEFT, b.y - 8, label, 8, true, MAGENTA);
          else b.text(LEFT, b.y - 8, label, 8, true);
        }
        if (r.kind === 'revision') b.textFill(LEFT + 34, b.y - 8, ln, 8, true, MAGENTA);
        else b.text(LEFT + 34, b.y - 8, ln, 8, false);
        if (li === 0 && r.score) b.textRight(RIGHT, b.y - 8, r.score, 8, false);
        b.y -= 10.5;
      });
    });
  }

  var PHASE_COLS = [
    { title: 'Phase', x: 0, w: 232, align: 'left' },
    { title: 'Overs', x: 238, w: 70, align: 'right' },
    { title: 'Runs', x: 312, w: 60, align: 'right' },
    { title: 'Wkts', x: 376, w: 60, align: 'right' },
    { title: 'RR', x: 440, w: 83, align: 'right' }
  ];
  var SPELL_COLS = [
    { title: 'Bowler', x: 0, w: 150, align: 'left' },
    { title: 'Spell', x: 154, w: 128, align: 'left' },
    { title: 'O', x: 286, w: 36, align: 'right' },
    { title: 'M', x: 326, w: 28, align: 'right' },
    { title: 'R', x: 358, w: 36, align: 'right' },
    { title: 'W', x: 398, w: 28, align: 'right' },
    { title: 'Econ', x: 430, w: 44, align: 'right' },
    { title: 'Dots', x: 478, w: 45, align: 'right' }
  ];
  var BOWLER_PHASE_COLS = [
    { title: 'Bowler', x: 0, w: 140, align: 'left' },
    { title: 'Powerplay', x: 144, w: 100, align: 'right' },
    { title: 'Middle', x: 248, w: 100, align: 'right' },
    { title: 'Death', x: 352, w: 100, align: 'right' },
    { title: 'Overall', x: 456, w: 67, align: 'right' }
  ];
  var PARTNERSHIP_COLS = [
    { title: 'Wicket', x: 0, w: 62, align: 'left' },
    { title: 'Pair', x: 66, w: 232, align: 'left' },
    { title: 'Runs', x: 302, w: 44, align: 'right' },
    { title: 'Balls', x: 350, w: 44, align: 'right' },
    { title: 'RR', x: 398, w: 44, align: 'right' },
    { title: 'Score', x: 446, w: 77, align: 'right' }
  ];
  var MVP_COLS = [
    { title: '#', x: 0, w: 24, align: 'left' },
    { title: 'Player', x: 28, w: 150, align: 'left' },
    { title: 'Team', x: 182, w: 118, align: 'left' },
    { title: 'Bat', x: 304, w: 34, align: 'right' },
    { title: 'Bowl', x: 342, w: 38, align: 'right' },
    { title: 'Field', x: 384, w: 38, align: 'right' },
    { title: 'Bonus', x: 426, w: 44, align: 'right' },
    { title: 'Total', x: 474, w: 49, align: 'right' }
  ];

  function layoutScorecard(model) {
    var b = new Builder();
    // Hero band: hub gradient with white text.
    var heroH = 92;
    b.ensure(heroH + 10);
    b.heroBand(b.y, heroH);
    var hy = b.y - 22;
    if (model.tournamentName) { b.textFill(LEFT + 14, hy, truncateToWidth(model.tournamentName, CONTENT_W - 28, 15), 15, true, '#FFFFFF'); hy -= 19; }
    if (model.matchTitle) { b.textFill(LEFT + 14, hy, truncateToWidth(model.matchTitle, CONTENT_W - 28, 12.5), 12.5, true, '#FFFFFF'); hy -= 16; }
    if (model.metaLine) { b.textFill(LEFT + 14, hy, truncateToWidth(model.metaLine, CONTENT_W - 28, 9), 9, false, '#DCE6F5'); hy -= 14; }
    // Team chips inside the hero
    var halfW = CONTENT_W / 2;
    if (model.teamAName) {
      b.avatarChip(LEFT + 14, hy - 2, teamInitialsPdf(model.teamAName), model.teamAColor, 22);
      b.textFill(LEFT + 41, hy - 2, truncateToWidth(model.teamAName, halfW - 48, 10), 10, true, '#FFFFFF');
    }
    if (model.teamBName) {
      b.avatarChip(LEFT + halfW, hy - 2, teamInitialsPdf(model.teamBName), model.teamBColor, 22);
      b.textFill(LEFT + halfW + 27, hy - 2, truncateToWidth(model.teamBName, halfW - 34, 10), 10, true, '#FFFFFF');
    }
    b.y -= heroH + 8;
    // Result banner
    if (model.statusLine) {
      b.ensure(24);
      b.fillRect(LEFT, b.y + 3, CONTENT_W, 21, '#FCE4EC');
      b.fillRect(LEFT, b.y + 3, 4, 21, MAGENTA);
      b.textFill(LEFT + 10, b.y - 11, truncateToWidth(model.statusLine, CONTENT_W - 18, 10.5), 10.5, true, '#880E4F');
      b.y -= 24;
    }
    if (model.momLine) {
      b.ensure(16);
      b.avatarChip(LEFT, b.y - 9, 'MoM', MAGENTA, 26);
      b.text(LEFT + 31, b.y - 9, truncateToWidth(model.momLine, CONTENT_W - 31, 10), 10, true);
      b.y -= 16;
    }

    if (!model.innings || !model.innings.length) {
      b.line('This match has not started yet.', 10.5, false, 4);
    }
    (model.innings || []).forEach(function (inn) {
      b.section(inn.title + '  —  ' + (inn.scoreLine || ''), inn.color);
      if (inn.revisedNote) {
        b.ensure(13);
        b.textFill(LEFT, b.y - 9, truncateToWidth(inn.revisedNote, CONTENT_W, 9), 9, true, MAGENTA);
        b.y -= 13;
      }
      b.line('Batting', 10, true, 1);
      b.table(BATTING_COLS, (inn.batting || []).map(function (r) {
        return [r.name, r.dismissal, r.runs, r.balls, r.fours, r.sixes, r.sr];
      }), (inn.batting || []).map(function (r) {
        return r.initials ? { initials: r.initials, color: r.color || inn.color } : null;
      }), { headerColor: inn.color });
      if (inn.extrasLine) b.wrapped(inn.extrasLine, 9.5, false, 1);
      if (inn.totalLine) b.line(inn.totalLine, 10, true, 1);
      if (inn.didNotBatLine) b.wrapped(inn.didNotBatLine, 9, false, 2);
      if (inn.fowLine) b.wrapped(inn.fowLine, 9, false, 2);
      b.line('Bowling', 10, true, 1);
      b.table(BOWLING_COLS, (inn.bowling || []).map(function (r) {
        return [r.name, r.overs, r.maidens, r.runs, r.wickets, r.econ];
      }), (inn.bowling || []).map(function (r) {
        return r.initials ? { initials: r.initials, color: r.color } : null;
      }), { headerColor: inn.bowlingColor || inn.color });

      if (inn.bowlingSpells) {
        b.section('Bowling spells & phases', inn.bowlingColor || inn.color);
        b.line('Phases', 10, true, 1);
        b.table(PHASE_COLS, inn.bowlingSpells.phases.map(function (r) {
          return [r.phase, r.overs, r.runs, r.wkts, r.rr];
        }), null, { headerColor: inn.bowlingColor || inn.color });
        b.line('Spells', 10, true, 1);
        b.table(SPELL_COLS, inn.bowlingSpells.spells.map(function (r) {
          return [r.bowler, r.spell, r.overs, r.maidens, r.runs, r.wkts, r.econ, r.dots];
        }), null, { headerColor: inn.bowlingColor || inn.color });
        b.line('Bowlers by phase', 10, true, 1);
        b.table(BOWLER_PHASE_COLS, inn.bowlingSpells.bowlers.map(function (r) {
          return [r.bowler, r.powerplay, r.middle, r.death, r.overall];
        }), null, { headerColor: inn.bowlingColor || inn.color });
        b.wrapped(inn.bowlingSpells.note, 8, false, 2);
      }

      if (inn.partnerships) {
        b.section('Partnerships', inn.color);
        b.table(PARTNERSHIP_COLS, inn.partnerships.map(function (r) {
          return [r.wicket, r.pair, r.runs, r.balls, r.rr, r.score];
        }), null, { headerColor: inn.color });
      }
      if (inn.milestones) {
        b.section('Milestones', inn.color);
        inn.milestones.forEach(function (line) {
          var lines = wrapText(line, CONTENT_W - 16, 9);
          lines.forEach(function (ln, li) {
            b.ensure(12);
            if (li === 0) b.circle(LEFT + 4, b.y - 6, 2.6, null, MAGENTA, 1);
            b.text(LEFT + 13, b.y - 9, ln, 9, false);
            b.y -= 12;
          });
        });
      }
      drawManhattan(b, inn.manhattan, inn.color, inn.title.split(' — ')[0]);
      drawWagon(b, inn.wagon, inn.color, inn.title.split(' — ')[0]);
      drawCommentary(b, inn.commentary, inn.color);
    });

    drawWorm(b, model.worm);

    if (model.superOverLines && model.superOverLines.length) {
      b.section('Super over', MAGENTA);
      model.superOverLines.forEach(function (line) { b.wrapped(line, 9.5, true, 1); });
      if (model.statusLine) b.wrapped(model.statusLine, 9.5, false, 2);
    }

    if (model.mvpRows) {
      b.section('Impact points — MVP table', NAVY);
      b.table(MVP_COLS, model.mvpRows.map(function (r) {
        return [r.rank, r.name, r.team, r.bat, r.bowl, r.field, r.bonus, r.total];
      }), null, { headerColor: NAVY });
      b.wrapped('Impact points: batting + bowling + fielding + bonus, the same scoring that picks the Man of the Match. Super-over balls never count.', 8, false, 2);
    }

    if (model.playingXIs && model.playingXIs.length) {
      b.section('Playing XIs', NAVY);
      model.playingXIs.forEach(function (xi) {
        var xiColor = normalizeHexPdf(xi.color);
        if (xiColor) {
          b.ensure(14);
          b.fillRect(LEFT, b.y - 1, 4, 12, xiColor);
          b.text(LEFT + 9, b.y - 10, truncateToWidth(xi.teamName, CONTENT_W - 9, 10), 10, true);
          b.y -= 14;
        } else {
          b.line(xi.teamName, 10, true, 0);
        }
        b.wrapped((xi.players || []).join(', ') || 'Not selected', 9, false, 3);
        if (xi.impact) {
          b.wrapped(xi.impact.used
            ? 'Impact player: ' + xi.impact.name + ' replaced ' + xi.impact.replacedName + ' (who took no further part).'
            : 'Impact player: ' + xi.impact.name + ' (named, not used).', 9, true, 3);
        }
      });
    }

    addFooters(b, model.generatedAt || '');
    return b.pages;
  }

  // Footers (second pass: total page count now known).
  function addFooters(b, generatedText) {
    var total = b.pages.length;
    b.pages.forEach(function (ops, i) {
      var left = 'Generated ' + generatedText + ' · CricMan';
      ops.push('0.4 w ' + fmt(LEFT) + ' 40 m ' + fmt(RIGHT) + ' 40 l S');
      ops.push('BT /F1 7.5 Tf ' + fmt(LEFT) + ' 28 Td (' + escapePdfText(sanitize(left)) + ') Tj ET');
      var pg = 'Page ' + (i + 1) + ' of ' + total;
      ops.push('BT /F1 7.5 Tf ' + fmt(RIGHT - textWidth(pg, 7.5)) + ' 28 Td (' + escapePdfText(pg) + ') Tj ET');
    });
  }

  /* ---------- tournament summary layout (v9.42.0) ---------- */

  // Rank rides in the name cell ("1. Red Tigers") so the avatar
  // chip shift lands on the name column, like the scorecard tables.
  var SUMMARY_POINTS_COLS = [
    { title: 'Team', x: 0, w: 210, align: 'left' },
    { title: 'P', x: 212, w: 28, align: 'right' },
    { title: 'W', x: 242, w: 28, align: 'right' },
    { title: 'L', x: 272, w: 28, align: 'right' },
    { title: 'T', x: 302, w: 28, align: 'right' },
    { title: 'NR', x: 332, w: 32, align: 'right' },
    { title: 'Pts', x: 366, w: 36, align: 'right' },
    { title: 'NRR', x: 404, w: 58, align: 'right' },
    { title: 'Form', x: 464, w: 59, align: 'right' }
  ];
  var SUMMARY_BATTING_COLS = [
    { title: 'Player', x: 0, w: 174, align: 'left' },
    { title: 'Team', x: 176, w: 110, align: 'left' },
    { title: 'Runs', x: 288, w: 44, align: 'right' },
    { title: 'Inns', x: 334, w: 36, align: 'right' },
    { title: 'HS', x: 372, w: 40, align: 'right' },
    { title: 'Ave', x: 414, w: 48, align: 'right' },
    { title: 'SR', x: 464, w: 59, align: 'right' }
  ];
  var SUMMARY_BOWLING_COLS = [
    { title: 'Player', x: 0, w: 174, align: 'left' },
    { title: 'Team', x: 176, w: 110, align: 'left' },
    { title: 'Wkts', x: 288, w: 44, align: 'right' },
    { title: 'Overs', x: 334, w: 48, align: 'right' },
    { title: 'BBI', x: 384, w: 44, align: 'right' },
    { title: 'Econ', x: 430, w: 44, align: 'right' },
    { title: 'Ave', x: 476, w: 47, align: 'right' }
  ];
  var SUMMARY_MVP_COLS = [
    { title: 'Player', x: 0, w: 174, align: 'left' },
    { title: 'Team', x: 176, w: 110, align: 'left' },
    { title: 'MVP pts', x: 288, w: 56, align: 'right' },
    { title: 'MoM', x: 346, w: 44, align: 'right' },
    { title: 'Runs', x: 392, w: 48, align: 'right' },
    { title: 'Wkts', x: 442, w: 81, align: 'right' }
  ];

  function playerChips(rows) {
    return (rows || []).map(function (r) {
      return { initials: initialsPdf(r.name || ''), color: r.color };
    });
  }

  function layoutTournamentSummary(model) {
    model = model || {};
    var b = new Builder();
    // Hero band: hub gradient with white text.
    var heroH = 104;
    b.ensure(heroH + 10);
    b.heroBand(b.y, heroH);
    var hy = b.y - 20;
    b.textFill(LEFT + 14, hy, 'TOURNAMENT SUMMARY', 8.5, true, '#FFC1D9');
    hy -= 20;
    b.textFill(LEFT + 14, hy, truncateToWidth(model.tournamentName || 'Tournament', CONTENT_W - 28, 16), 16, true, '#FFFFFF');
    hy -= 17;
    var metaBits = [];
    if (model.datesLine) metaBits.push(model.datesLine);
    if (model.format) metaBits.push(model.format);
    if (metaBits.length) {
      b.textFill(LEFT + 14, hy, truncateToWidth(metaBits.join(' · '), CONTENT_W - 28, 9), 9, false, '#DCE6F5');
      hy -= 16;
    }
    if (model.champion && model.champion.name) {
      b.avatarChip(LEFT + 14, hy - 2, teamInitialsPdf(model.champion.name), model.champion.color, 22);
      b.textFill(LEFT + 41, hy - 2, truncateToWidth('Champion: ' + model.champion.name, CONTENT_W - 55, 11.5), 11.5, true, '#FFFFFF');
    } else if (!model.hasPlayed) {
      b.textFill(LEFT + 14, hy - 2, 'No matches played yet', 11, true, '#FFFFFF');
    } else if (model.leagueLeader && model.leagueLeader.name) {
      b.textFill(LEFT + 14, hy - 2, truncateToWidth('League leader so far: ' + model.leagueLeader.name, CONTENT_W - 28, 11), 11, true, '#FFFFFF');
    } else {
      b.textFill(LEFT + 14, hy - 2, 'Champion to be decided', 11, true, '#FFFFFF');
    }
    b.y -= heroH + 8;

    // Status banner (final / provisional / not started).
    if (model.statusLine) {
      var bannerLines = wrapText(model.statusLine, CONTENT_W - 20, 10);
      var bannerH = bannerLines.length * 13 + 10;
      b.ensure(bannerH + 4);
      b.fillRect(LEFT, b.y + 3, CONTENT_W, bannerH, '#FCE4EC');
      b.fillRect(LEFT, b.y + 3, 4, bannerH, MAGENTA);
      bannerLines.forEach(function (ln, i) {
        b.textFill(LEFT + 10, b.y - 11 - i * 13, ln, 10, true, '#880E4F');
      });
      b.y -= bannerH + 4;
    }

    // Cover facts.
    var facts = 'Teams: ' + (model.teamsCount || 0) + ' · Matches played: ' +
      (model.completedMatches || 0) + ' of ' + (model.totalMatches || 0);
    b.line(facts, 10, true, 1);
    if (model.champion && model.champion.detail) {
      b.wrapped('Champion — ' + model.champion.name + ': ' + model.champion.detail, 9.5, false, 1);
    }
    if (model.runnerUp && model.runnerUp.name) {
      b.wrapped('Runner-up: ' + model.runnerUp.name +
        (model.runnerUp.detail ? ' — ' + model.runnerUp.detail : ''), 9.5, false, 1);
    }
    if (model.finalLine) b.wrapped('Final: ' + model.finalLine, 9.5, true, 1);

    if (!model.hasPlayed) {
      b.section('Tournament summary', NAVY);
      b.wrapped('No matches played yet. The points table below lists every team; the awards, ' +
        'top stats, tournament records and Team of the Tournament sections fill in automatically ' +
        'once matches are completed. Download this summary again at any time — it always reflects ' +
        'the matches scored so far.', 9.5, false, 2);
    }

    // Points table(s).
    b.section('Points table', NAVY);
    (model.pointsTables || []).forEach(function (table) {
      if (model.grouped || (table.title && table.title !== 'Points table')) {
        b.line(table.title, 10.5, true, 1);
      }
      if (!table.rows || !table.rows.length) {
        b.line('No teams in this tournament yet.', 9.5, false, 2);
        return;
      }
      b.table(SUMMARY_POINTS_COLS, table.rows.map(function (r) {
        return [r.position + '. ' + r.name, String(r.P), String(r.W), String(r.L),
          String(r.T), String(r.NR), String(r.Pts), r.nrr, r.form || '—'];
      }), table.rows.map(function (r) {
        return { initials: teamInitialsPdf(r.name || ''), color: r.color };
      }), { headerColor: NAVY });
    });
    if (model.pointsNote) b.wrapped(model.pointsNote, 8, false, 2);

    // Results summary: knockouts and the final.
    b.section('Results summary', NAVY);
    var koLines = model.knockoutLines || [];
    if (koLines.length) {
      var lastRound = null;
      koLines.forEach(function (k) {
        if (k.round !== lastRound) { b.line(k.round, 10.5, true, 1); lastRound = k.round; }
        var text = (k.label && k.label !== k.round ? k.label + ': ' : '') + k.title +
          ' — ' + k.outcome + (k.meta ? ' (' + k.meta + ')' : '');
        b.wrapped(text, 9.5, !!k.isFinal, 1);
      });
    }
    if (model.resultsNote) b.wrapped(model.resultsNote, 9.5, false, 2);
    if (!koLines.length && !model.resultsNote) {
      b.wrapped('No knockout matches played yet.', 9.5, false, 2);
    }

    // Awards.
    b.section('Awards', MAGENTA);
    if (!model.hasPlayed) {
      b.wrapped('No awards yet — the Champion, Player of the Tournament, Best Batter, Best Bowler ' +
        'and the other honours fill in automatically after the first completed match.', 9.5, false, 2);
    } else {
      if (model.provisional) {
        b.wrapped('Provisional — leaders so far; every award becomes final when all matches are completed.', 9, true, 2);
      }
      (model.awards || []).forEach(function (a, i) {
        b.wrapped((i + 1) + '. ' + a.title + ' — ' + a.winner, 10, true, 0);
        if (a.detail) b.wrapped(a.detail, 9, false, 2);
      });
    }

    // Top stats.
    b.section('Top stats', NAVY);
    b.ensure(52);
    b.line('Top batters — most runs', 10.5, true, 1);
    if (model.topBatting && model.topBatting.length) {
      b.table(SUMMARY_BATTING_COLS, model.topBatting.map(function (r) {
        return [r.rank + '. ' + r.name, r.teamName, String(r.runs), String(r.inns), r.hs, r.ave, r.sr];
      }), playerChips(model.topBatting), { headerColor: NAVY });
    } else {
      b.line('No batting figures yet — this fills in after the first completed match.', 9.5, false, 2);
    }
    b.ensure(52);
    b.line('Top bowlers — most wickets', 10.5, true, 1);
    if (model.topBowling && model.topBowling.length) {
      b.table(SUMMARY_BOWLING_COLS, model.topBowling.map(function (r) {
        return [r.rank + '. ' + r.name, r.teamName, String(r.wkts), String(r.overs), r.bbi, r.econ, r.ave];
      }), playerChips(model.topBowling), { headerColor: NAVY });
    } else {
      b.line('No bowling figures yet — this fills in after the first completed match.', 9.5, false, 2);
    }
    b.ensure(52);
    b.line('MVP leaderboard — Player of the Tournament race', 10.5, true, 1);
    if (model.topMvp && model.topMvp.length) {
      b.table(SUMMARY_MVP_COLS, model.topMvp.map(function (r) {
        return [r.rank + '. ' + r.name, r.teamName, String(r.total), String(r.momCount),
          String(r.runs), String(r.wickets)];
      }), playerChips(model.topMvp), { headerColor: NAVY });
      b.wrapped('MVP points add up every completed match: Man-of-the-Match impact points plus a ' +
        'bonus for being named Man of the Match. Super-over balls never count.', 8, false, 2);
    } else {
      b.line('No MVP points yet — this fills in after the first completed match.', 9.5, false, 2);
    }

    // Tournament records.
    b.section('Tournament records', NAVY);
    if (!model.hasPlayed) {
      b.wrapped('No records yet — the record book fills in from completed matches.', 9.5, false, 2);
    } else {
      var counts = model.recordCounts || {};
      b.line('Fifties: ' + (counts.fifties || 0) + ' · Hundreds: ' + (counts.hundreds || 0) +
        ' · Five-wicket hauls: ' + (counts.fiveFors || 0), 9.5, true, 2);
      (model.records || []).forEach(function (r) {
        if (!r.holder || r.holder === '—') {
          b.wrapped(r.title + ' — not set yet', 9.5, false, 1);
          return;
        }
        b.wrapped(r.title + ' — ' + r.holder, 10, true, 0);
        b.wrapped(r.figure + (r.detail ? ' · ' + r.detail : ''), 9, false, 2);
      });
      b.wrapped('Only completed matches count, and super-over balls never count. Equal figures ' +
        'break by the better supporting figure, then by the earliest date.', 8, false, 2);
    }

    // Team of the Tournament.
    b.section('Team of the Tournament', MAGENTA);
    var tot = model.teamOfTournament || {};
    if (!tot.xi || !tot.xi.length) {
      b.wrapped('No Team of the Tournament yet — the best team so far is picked automatically ' +
        'once matches are completed.', 9.5, false, 2);
    } else {
      if (!tot.decided) {
        b.wrapped('Provisional — the team so far; it is decided when every match is completed.', 9, true, 2);
      }
      tot.xi.forEach(function (r) {
        var marks = (r.isCaptain ? ' (C)' : '') + (r.isKeeper ? ' (wk)' : '');
        b.wrapped(r.battingOrder + '. ' + r.name + marks + ' — ' + r.teamName + ' · ' +
          r.roleLabel + ' · ' + r.mvpTotal + ' MVP points', 9.5, true, 0);
        if (r.detail) b.wrapped(r.detail, 8.5, false, 2);
      });
      if (tot.reserves && tot.reserves.length) {
        b.wrapped('Reserves: ' + tot.reserves.join(', '), 9, false, 2);
      }
      if (tot.selectionNote) b.wrapped(tot.selectionNote, 8, false, 2);
    }

    addFooters(b, formatGeneratedAt(model.generatedAt));
    return b.pages;
  }

  function tournamentSummaryFilename(model) {
    model = model || {};
    // A name with no Latin letters/digits (e.g. Bangla only) slugs
    // to nothing; fall back to a plain "tournament" prefix.
    var s = sanitize(String(model.tournamentName || '')).toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
    return (s || 'tournament') + '-summary.pdf';
  }

  /* ---------- PDF serialization ---------- */

  function stringToBytes(str) {
    var bytes = new Uint8Array(str.length);
    for (var i = 0; i < str.length; i++) bytes[i] = str.charCodeAt(i) & 0xFF;
    return bytes;
  }
  function concatBytes(parts) {
    var len = 0;
    parts.forEach(function (p) { len += p.length; });
    var out = new Uint8Array(len), off = 0;
    parts.forEach(function (p) { out.set(p, off); off += p.length; });
    return out;
  }

  function buildPdfFromPages(pages) {
    var objects = []; // index 0 unused; objects[n] = latin1 string body
    var pageObjNums = pages.map(function (_, i) { return 5 + i * 2; });
    objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
    objects[2] = '<< /Type /Pages /Kids [' + pageObjNums.map(function (n) { return n + ' 0 R'; }).join(' ') +
      '] /Count ' + pages.length + ' >>';
    objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
    objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
    pages.forEach(function (ops, i) {
      var pageNum = 5 + i * 2, contentNum = 6 + i * 2;
      var stream = ops.join('\n');
      objects[pageNum] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PAGE_W + ' ' + PAGE_H +
        '] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + contentNum + ' 0 R >>';
      objects[contentNum] = '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream';
    });
    var maxObj = 4 + pages.length * 2;
    var parts = [], offsets = [0], pos = 0;
    function push(str) { var by = stringToBytes(str); parts.push(by); pos += by.length; }
    push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    for (var n = 1; n <= maxObj; n++) {
      offsets[n] = pos;
      push(n + ' 0 obj\n' + objects[n] + '\nendobj\n');
    }
    var xrefPos = pos;
    var xref = 'xref\n0 ' + (maxObj + 1) + '\n0000000000 65535 f \n';
    for (var k = 1; k <= maxObj; k++) {
      xref += String(offsets[k]).padStart(10, '0') + ' 00000 n \n';
    }
    push(xref);
    push('trailer\n<< /Size ' + (maxObj + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefPos + '\n%%EOF\n');
    return concatBytes(parts);
  }

  function buildScorecardPdf(model) {
    return buildPdfFromPages(layoutScorecard(model || {}));
  }

  function buildTournamentSummaryPdf(model) {
    return buildPdfFromPages(layoutTournamentSummary(model || {}));
  }

  var api = {
    assembleScorecardModel: assembleScorecardModel,
    buildScorecardPdf: buildScorecardPdf,
    scorecardFilename: scorecardFilename,
    buildTournamentSummaryPdf: buildTournamentSummaryPdf,
    tournamentSummaryFilename: tournamentSummaryFilename,
    sanitize: sanitize,
    mvpRowsFromRanked: mvpRowsFromRanked,
    _initials: initialsPdf,
    _teamInitials: teamInitialsPdf,
    _textOn: textOnPdf,
    _normalizeHex: normalizeHexPdf,
    _textWidth: textWidth,
    _truncateToWidth: truncateToWidth,
    _partnershipRowsOf: partnershipRowsOf,
    _bowlingSpellsOf: bowlingSpellsOf,
    _milestoneLinesOf: milestoneLinesOf,
    _commentaryRowsOf: commentaryRowsOf,
    _wagonOf: wagonOf
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Pdf = api;
})(typeof window !== 'undefined' ? window : globalThis);
