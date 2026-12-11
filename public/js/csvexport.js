/*
 * csvexport.js — CSV export pack (FR-SHA-07…10).
 *
 * Pure module (no DOM access at load): loadable in the browser
 * (window.CsvExport) and in Node (module.exports), following the
 * shareimage.js pattern. It turns the same aggregates the tabs
 * already show — Points.computePointsTable, the Stats batting /
 * bowling rows, the fixture list, the Career player records and
 * the Scoring batting/bowling cards — into RFC-4180 CSV text, so
 * a downloaded file can never disagree with the screen. Nothing
 * here stores data and nothing recomputes a figure differently:
 * every number is formatted from the model the UI rendered.
 *
 * File format (data interchange, deliberately locale-free):
 *  - UTF-8 with a byte-order mark, so Excel opens Bangla names
 *    correctly instead of mojibake.
 *  - CRLF line endings; fields containing a comma, quote or
 *    newline are quoted and embedded quotes are doubled.
 *  - Headers stay English and numbers always use Western digits
 *    with a dot decimal separator, whatever the UI language —
 *    spreadsheets and scripts parse one stable shape.
 *  - Numbers are plain (no thousands separators); an undefined
 *    average / rate is an empty field, never "—" or "NaN".
 *  - A not-out highest score keeps its "*" exactly as on screen.
 * The app downloads the text as a Blob (same pattern as the
 * share-image and PDF downloads); generation is local string
 * building over stored data — no network, no new packages.
 */
(function (global) {
  'use strict';

  var Points = (typeof module !== 'undefined' && module.exports)
    ? require('./points.js') : global.Points;
  var Hub = (typeof module !== 'undefined' && module.exports)
    ? require('./hub.js') : global.Hub;
  var Groups = (typeof module !== 'undefined' && module.exports)
    ? require('./groups.js') : global.Groups;
  var Scheduling = (typeof module !== 'undefined' && module.exports)
    ? require('./scheduling.js') : global.Scheduling;
  var Career = (typeof module !== 'undefined' && module.exports)
    ? require('./career.js') : global.Career;
  var Mvp = (typeof module !== 'undefined' && module.exports)
    ? require('./mvp.js') : global.Mvp;

  var BOM = '\uFEFF';
  var CRLF = '\r\n';

  /* ---------- CSV primitives ---------- */

  // RFC-4180 field escaping: quote only when needed (comma,
  // quote, CR or LF present); embedded quotes are doubled.
  function escapeField(value) {
    var s = value == null ? '' : String(value);
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  // rows: array of field arrays -> BOM + CRLF-joined CSV text
  // with a trailing CRLF (the final record is terminated too).
  function toCsv(rows) {
    var lines = (rows || []).map(function (row) {
      return (row || []).map(escapeField).join(',');
    });
    return BOM + lines.join(CRLF) + (lines.length ? CRLF : '');
  }

  // Plain-number formatting mirroring the Stats tab's num():
  // undefined (null / NaN) becomes an empty field.
  function fmtNum(v, digits) {
    if (v == null || isNaN(v)) return '';
    return Number(v).toFixed(digits == null ? 2 : digits);
  }
  function fmtInt(v) {
    if (v == null || isNaN(v)) return '';
    return String(Math.round(Number(v)));
  }
  // NRR as a plain signed number to 3 decimals (screen shows the
  // same value with a leading "+"; the plus is dropped here so
  // spreadsheets read a number, the minus is kept).
  function fmtNrr(n) {
    if (n == null || isNaN(n)) return '';
    return Number(n).toFixed(3);
  }
  function fmtHs(hs, notOut) {
    if (hs == null || isNaN(hs)) return '';
    return String(Math.round(Number(hs))) + (notOut ? '*' : '');
  }

  // Filename slugging follows shareimage.js: lower-case ASCII,
  // runs of anything else become one hyphen, never empty.
  function slugify(s) {
    var out = String(s == null ? '' : s).toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return out || 'cricman';
  }
  function dateStamp(now) {
    var d = now ? new Date(now) : new Date();
    if (isNaN(d)) d = new Date();
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  // "<tournament>-points-table-2026-12-11.csv"
  function filename(kind, name, opts) {
    opts = opts || {};
    return slugify(name) + '-' + slugify(kind) + '-' + dateStamp(opts.now) + '.csv';
  }

  function result(csv, kind, name, opts, hasData) {
    return { kind: kind, csv: csv, filename: filename(kind, name, opts), hasData: !!hasData };
  }

  /* ---------- 1. Points table ---------- */

  var POINTS_HEADER = ['Group', 'Pos', 'Team', 'P', 'W', 'L', 'T', 'NR', 'Pts', 'NRR', 'Form'];

  function pointsRowsFor(teams, matches, settings, groupName) {
    return Points.computePointsTable(teams || [], matches || [], settings || {}).map(function (r) {
      var form = Hub ? Hub.formForTeam(r.teamId, matches || [], 5).map(function (f) { return f.code; }) : [];
      return [groupName || '', fmtInt(r.position), r.name || '', fmtInt(r.P), fmtInt(r.W),
        fmtInt(r.L), fmtInt(r.T), fmtInt(r.NR), fmtInt(r.Pts), fmtNrr(r.NRR), form.join(' ')];
    });
  }

  // One header, one row per team; with groups the rows are
  // sectioned by group (Group column set, positions restart per
  // group) exactly like the per-group tables on screen.
  function pointsCsv(tournament, matches, settings, opts) {
    tournament = tournament || {};
    matches = matches || [];
    var teams = tournament.teams || [];
    var rows = [POINTS_HEADER.slice()];
    var groupNames = Groups ? Groups.groupNamesOf(teams) : [];
    if (groupNames.length > 1) {
      groupNames.forEach(function (gname) {
        var gTeams = Groups.teamsInGroup(teams, gname);
        var gIds = {}; gTeams.forEach(function (x) { gIds[x.id] = true; });
        var gMatches = matches.filter(function (m) { return gIds[m.teamAId] && gIds[m.teamBId]; });
        rows = rows.concat(pointsRowsFor(gTeams, gMatches, settings, gname));
      });
    } else {
      rows = rows.concat(pointsRowsFor(teams, matches, settings, groupNames.length === 1 ? groupNames[0] : ''));
    }
    return result(toCsv(rows), 'points-table', tournament.name, opts, teams.length > 0);
  }

  /* ---------- 2 + 3. Tournament batting / bowling stats ---------- */

  // Column-for-column the Stats tab tables (app.js tabStats).
  var BATTING_HEADER = ['Player', 'Team', 'Mat', 'Inns', 'NO', 'Runs', 'HS', 'Ave', 'BF', 'SR', '100s', '50s', '4s', '6s'];
  var BOWLING_HEADER = ['Player', 'Team', 'Mat', 'Inns', 'Overs', 'Mdns', 'Runs', 'Wkts', 'BBI', 'Ave', 'Econ', 'SR'];

  function battingCsv(tournament, stats, opts) {
    tournament = tournament || {};
    var rows = [BATTING_HEADER.slice()];
    ((stats && stats.batting) || []).forEach(function (r) {
      rows.push([r.name || '', r.teamName || '', fmtInt(r.mat), fmtInt(r.inns), fmtInt(r.no),
        fmtInt(r.runs), fmtHs(r.hs, r.hsNotOut), fmtNum(r.ave, 2), fmtInt(r.bf), fmtNum(r.sr, 1),
        fmtInt(r.hundreds), fmtInt(r.fifties), fmtInt(r.fours), fmtInt(r.sixes)]);
    });
    return result(toCsv(rows), 'batting-stats', tournament.name, opts, rows.length > 1);
  }

  function bowlingCsv(tournament, stats, opts) {
    tournament = tournament || {};
    var rows = [BOWLING_HEADER.slice()];
    ((stats && stats.bowling) || []).forEach(function (r) {
      rows.push([r.name || '', r.teamName || '', fmtInt(r.mat), fmtInt(r.inns),
        r.overs == null ? '' : String(r.overs), fmtInt(r.maidens), fmtInt(r.runs),
        fmtInt(r.wkts), r.bbi || '', fmtNum(r.ave, 2), fmtNum(r.econ, 2), fmtNum(r.sr, 1)]);
    });
    return result(toCsv(rows), 'bowling-stats', tournament.name, opts, rows.length > 1);
  }

  /* ---------- 4. Fixtures & results ---------- */

  var FIXTURES_HEADER = ['Match', 'Stage/Group', 'Date', 'Time', 'Venue', 'Team A', 'Team B', 'Result', 'Man of the Match'];

  function teamNameOf(tournament, teamId) {
    if (!teamId) return 'TBD';
    var t = (tournament.teams || []).filter(function (x) { return x.id === teamId; })[0];
    return t ? t.name : 'TBD';
  }
  function playerNameOf(tournament, playerId) {
    if (!playerId) return '';
    var p = (tournament.players || []).filter(function (x) { return x.id === playerId; })[0];
    return p ? p.name : '';
  }

  function fixturesCsv(tournament, matches, opts) {
    tournament = tournament || {};
    var ordered = Scheduling && Scheduling.sortedMatches
      ? Scheduling.sortedMatches(matches || []) : (matches || []).slice();
    var rows = [FIXTURES_HEADER.slice()];
    ordered.forEach(function (m) {
      var a = teamNameOf(tournament, m.teamAId);
      var b = teamNameOf(tournament, m.teamBId);
      var stage = m.label || m.group || '';
      var date = Scheduling ? Scheduling.dateOf(m) : (m.date || '');
      var time = Scheduling ? Scheduling.timeOf(m) : (m.time || '');
      var mom = (m.result && m.result.mom) ? playerNameOf(tournament, m.result.mom.playerId) : '';
      rows.push([a + ' vs ' + b, stage, date || '', time || '', m.venue || '', a, b,
        (m.result && m.result.text) || '', mom]);
    });
    return result(toCsv(rows), 'fixtures-results', tournament.name, opts, rows.length > 1);
  }

  /* ---------- 5. Career (Players page) ---------- */

  var CAREER_HEADER = ['Player', 'Teams', 'Mat', 'Runs', 'HS', 'Ave', 'SR', '50s', '100s',
    'Wkts', 'BBI', 'Bowl Ave', 'Econ', 'Catches', 'Stumpings', 'MoM', 'MVP points'];

  // Career MVP points: the per-tournament MVP totals (Mvp module,
  // the same leaderboard the Stats tab shows) summed per career
  // key, so the career file agrees with every tournament's MVP
  // table. sources/scores are the loadCareerData shapes.
  function careerMvpByKey(sources, scoresByMatchId, ctx) {
    var byKey = {};
    if (!Mvp || !Career) return byKey;
    (sources || []).forEach(function (source) {
      var tournament = (source && source.tournament) || {};
      var mvp = Mvp.computeTournamentMvp(tournament, (source && source.matches) || [],
        scoresByMatchId || {}, { globalSettings: ctx && ctx.globalSettings });
      (mvp.rows || []).forEach(function (r) {
        var key = Career.keyForName(r.name);
        byKey[key] = (byKey[key] || 0) + (r.total || 0);
      });
    });
    return byKey;
  }

  function careerCsv(players, mvpByKey, opts) {
    var rows = [CAREER_HEADER.slice()];
    (players || []).forEach(function (p) {
      var bat = p.bat || {}, bowl = p.bowl || {}, field = p.field || {};
      var teamNames = [];
      (p.teams || []).forEach(function (t) {
        if (t.teamName && teamNames.indexOf(t.teamName) === -1) teamNames.push(t.teamName);
      });
      var mvp = mvpByKey ? mvpByKey[p.key] : null;
      rows.push([p.name || '', teamNames.join('; '), fmtInt(p.mat), fmtInt(bat.runs),
        bat.inns > 0 ? fmtHs(bat.hs, bat.hsNotOut) : '', fmtNum(bat.ave, 2), fmtNum(bat.sr, 1),
        fmtInt(bat.fifties), fmtInt(bat.hundreds), fmtInt(bowl.wkts), bowl.bbi || '',
        fmtNum(bowl.ave, 2), fmtNum(bowl.econ, 2), fmtInt(field.catches), fmtInt(field.stumpings),
        fmtInt(p.moms), mvp == null ? '' : fmtInt(mvp)]);
    });
    return result(toCsv(rows), 'career-stats', 'cricman-players', opts, rows.length > 1);
  }

  /* ---------- 6. Match scorecard ---------- */

  var SCORECARD_BATTING_HEADER = ['Innings', 'Batting Team', 'Batter', 'Dismissal', 'R', 'B', '4s', '6s', 'SR'];
  var SCORECARD_BOWLING_HEADER = ['Innings', 'Bowling Team', 'Bowler', 'O', 'M', 'R', 'W', 'Econ'];
  var SCORECARD_SUMMARY_HEADER = ['Innings', 'Batting Team', 'Total', 'Wickets', 'Overs', 'Extras'];

  // innings: [{ battingTeamName, bowlingTeamName, summary,
  // battingCard, bowlingCard, didNotBat:[names] }] — the exact
  // derived shapes the scorecard screen and PDF already render
  // (Scoring.battingCard / bowlingCard / summary), so the file
  // mirrors the scorecard line for line. Super-over innings are
  // labelled, never merged into the regulation figures.
  function scorecardCsv(tournament, match, innings, opts) {
    tournament = tournament || {};
    match = match || {};
    var list = innings || [];
    var rows = [SCORECARD_BATTING_HEADER.slice()];
    list.forEach(function (inn, i) {
      var label = inn.superOver ? ('Super over ' + (inn.superOverRound || '')) : String(i + 1);
      (inn.battingCard || []).forEach(function (b) {
        rows.push([label, inn.battingTeamName || '', b.name || '', b.dismissal || '',
          fmtInt(b.runs), fmtInt(b.balls), fmtInt(b.fours), fmtInt(b.sixes),
          fmtNum(b.strikeRate, 1)]);
      });
      (inn.didNotBat || []).forEach(function (name) {
        rows.push([label, inn.battingTeamName || '', name || '', 'did not bat', '', '', '', '', '']);
      });
    });
    rows.push([]);
    rows.push(SCORECARD_BOWLING_HEADER.slice());
    list.forEach(function (inn, i) {
      var label = inn.superOver ? ('Super over ' + (inn.superOverRound || '')) : String(i + 1);
      (inn.bowlingCard || []).forEach(function (b) {
        rows.push([label, inn.bowlingTeamName || '', b.name || '',
          b.overs == null ? '' : String(b.overs), fmtInt(b.maidens), fmtInt(b.runs),
          fmtInt(b.wickets), fmtNum(b.economy, 2)]);
      });
    });
    rows.push([]);
    rows.push(SCORECARD_SUMMARY_HEADER.slice());
    list.forEach(function (inn, i) {
      var s = inn.summary || {};
      var label = inn.superOver ? ('Super over ' + (inn.superOverRound || '')) : String(i + 1);
      rows.push([label, inn.battingTeamName || '', fmtInt(s.runs), fmtInt(s.wickets),
        s.overs == null ? '' : String(s.overs),
        s.extras && s.extras.total != null ? fmtInt(s.extras.total) : '']);
    });
    var a = teamNameOf(tournament, match.teamAId);
    var b = teamNameOf(tournament, match.teamBId);
    var name = (tournament.name ? tournament.name + '-' : '') + a + '-vs-' + b;
    var hasData = list.some(function (inn) {
      return (inn.battingCard && inn.battingCard.length) || (inn.bowlingCard && inn.bowlingCard.length);
    });
    return result(toCsv(rows), 'scorecard', name, opts, hasData);
  }

  var api = {
    BOM: BOM, CRLF: CRLF,
    escapeField: escapeField, toCsv: toCsv,
    fmtNum: fmtNum, fmtInt: fmtInt, fmtNrr: fmtNrr, fmtHs: fmtHs,
    slugify: slugify, filename: filename,
    POINTS_HEADER: POINTS_HEADER, BATTING_HEADER: BATTING_HEADER,
    BOWLING_HEADER: BOWLING_HEADER, FIXTURES_HEADER: FIXTURES_HEADER,
    CAREER_HEADER: CAREER_HEADER,
    SCORECARD_BATTING_HEADER: SCORECARD_BATTING_HEADER,
    SCORECARD_BOWLING_HEADER: SCORECARD_BOWLING_HEADER,
    SCORECARD_SUMMARY_HEADER: SCORECARD_SUMMARY_HEADER,
    pointsCsv: pointsCsv, battingCsv: battingCsv, bowlingCsv: bowlingCsv,
    fixturesCsv: fixturesCsv, careerCsv: careerCsv, careerMvpByKey: careerMvpByKey,
    scorecardCsv: scorecardCsv
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.CsvExport = api;
})(typeof window !== 'undefined' ? window : globalThis);
