/*
 * hub.js — Pure helpers for the World Cup hub design language
 * (v9.13.0): team avatar initials, standings form badges, next-match
 * countdowns, tournament progress stages and knockout bracket
 * grouping. No DOM access; the app renders the returned data.
 * Node-testable (tests/design.test.js).
 */
(function (global) {
  'use strict';

  /* ---------- team avatar initials ---------- */
  // "Dev" -> "DEV", "Fronture Royals" -> "FR", "Sri Lanka A" -> "SLA".
  function teamInitials(name) {
    var words = String(name == null ? '' : name).trim().split(/\s+/).filter(Boolean);
    if (!words.length) return 'TBD';
    if (words.length === 1) {
      var w = words[0].replace(/[^A-Za-z0-9]/g, '');
      return (w || words[0]).slice(0, 3).toUpperCase();
    }
    return words.slice(0, 3).map(function (x) { return x.charAt(0); }).join('').toUpperCase();
  }

  /* ---------- standings form badges ---------- */
  function resultCodeForTeam(teamId, match) {
    if (!match || match.status !== 'completed' || !match.result) return null;
    if (match.teamAId !== teamId && match.teamBId !== teamId) return null;
    var r = match.result;
    if (r.type === 'nr') return 'NR';
    if (r.type === 'tie') return 'T';
    if (r.type === 'win') return r.winnerTeamId === teamId ? 'W' : 'L';
    return null;
  }
  function matchSortKey(m) {
    return String(m.date || '') + '|' + String(m.createdAt || '') + '|' + String(m.updatedAt || '');
  }
  // Last `limit` completed results for a team, oldest -> newest.
  function formForTeam(teamId, matches, limit) {
    var n = limit == null ? 5 : limit;
    var played = (matches || []).filter(function (m) { return resultCodeForTeam(teamId, m); })
      .slice().sort(function (a, b) { return matchSortKey(a) < matchSortKey(b) ? -1 : 1; });
    return played.slice(-n).map(function (m) {
      return { code: resultCodeForTeam(teamId, m), matchId: m.id };
    });
  }

  /* ---------- countdowns ---------- */
  // Match dates are YYYY-MM-DD; a time may exist on newer records
  // (m.time / m.startTime as HH:MM). Date-only matches count down in
  // whole days so "today" reads as match day, never "in the past".
  function matchDateTime(match) {
    if (!match || !match.date) return null;
    var time = match.time || match.startTime || '';
    var d = new Date(String(match.date) + 'T' + (time ? String(time) : '00:00') + ':00');
    if (isNaN(d)) {
      var d2 = new Date(match.date);
      return isNaN(d2) ? null : d2;
    }
    return d;
  }
  function hasTime(match) { return !!(match && (match.time || match.startTime)); }
  function startOfDay(d) { var x = new Date(d); x.setHours(0, 0, 0, 0); return x; }

  function countdown(match, now) {
    var ref = now ? new Date(now) : new Date();
    if (!match) return { state: 'none', label: 'No upcoming match', days: null, hours: null, minutes: null, seconds: null };
    if (match.status === 'live') return { state: 'live', label: 'Live now', days: 0, hours: 0, minutes: 0, seconds: 0 };
    if (match.status === 'completed') return { state: 'completed', label: 'Completed', days: null, hours: null, minutes: null, seconds: null };
    var target = matchDateTime(match);
    if (!target) return { state: 'none', label: 'Date to be confirmed', days: null, hours: null, minutes: null, seconds: null };
    if (!hasTime(match)) {
      var days = Math.round((startOfDay(target) - startOfDay(ref)) / 86400000);
      if (days < 0) return { state: 'awaiting', label: 'Awaiting start', days: days, hours: null, minutes: null, seconds: null };
      if (days === 0) return { state: 'today', label: 'Match day — today', days: 0, hours: null, minutes: null, seconds: null };
      return { state: 'future', label: days === 1 ? 'Tomorrow' : 'in ' + days + ' days', days: days, hours: null, minutes: null, seconds: null };
    }
    var diff = target - ref;
    if (diff <= 0) return { state: 'starting', label: 'Starting soon', days: 0, hours: 0, minutes: 0, seconds: 0 };
    var totalSec = Math.floor(diff / 1000);
    var d = Math.floor(totalSec / 86400);
    var h = Math.floor((totalSec % 86400) / 3600);
    var min = Math.floor((totalSec % 3600) / 60);
    var sec = totalSec % 60;
    var label = d > 0 ? 'in ' + d + 'd ' + h + 'h' : (h > 0 ? 'in ' + h + 'h ' + min + 'm' : 'in ' + min + 'm');
    return { state: 'future', label: label, days: d, hours: h, minutes: min, seconds: sec };
  }

  function nextMatch(matches, now) {
    var upcoming = (matches || []).filter(function (m) { return m.status === 'upcoming'; });
    if (!upcoming.length) return null;
    var ref = now ? new Date(now) : new Date();
    var sorted = upcoming.slice().sort(function (a, b) {
      var da = matchDateTime(a), db = matchDateTime(b);
      if (da && db) return da - db;
      if (da) return -1;
      if (db) return 1;
      return matchSortKey(a) < matchSortKey(b) ? -1 : 1;
    });
    var future = sorted.filter(function (m) {
      var d = matchDateTime(m);
      return d && startOfDay(d) >= startOfDay(ref);
    });
    return future.length ? future[0] : sorted[0];
  }

  /* ---------- tournament progress stepper ---------- */
  function isKnockout(match) {
    return /semi|final|quarter|knockout|eliminator|playoff/i.test((match && match.label) || '');
  }
  function isFinal(match) {
    var label = (match && match.label) || '';
    return /final/i.test(label) && !/semi|quarter/i.test(label);
  }
  function championTeamId(matches) {
    var finals = (matches || []).filter(function (m) {
      return isFinal(m) && m.status === 'completed' && m.result && m.result.type === 'win';
    });
    return finals.length ? finals[finals.length - 1].result.winnerTeamId : null;
  }

  // Stages: Fixtures -> Group stage -> Knockouts -> Completed.
  function progressStages(tournament, matches) {
    var ms = matches || [];
    var group = ms.filter(function (m) { return !isKnockout(m); });
    var ko = ms.filter(isKnockout);
    var groupDone = group.length > 0 && group.every(function (m) { return m.status === 'completed'; });
    var groupPlayed = group.filter(function (m) { return m.status === 'completed'; }).length;
    var koStarted = ko.some(function (m) { return m.status === 'live' || m.status === 'completed'; });
    var allDone = ms.length > 0 && ms.every(function (m) { return m.status === 'completed'; });
    var finished = allDone || (tournament && tournament.status === 'completed');
    var champ = championTeamId(ms);

    function stage(key, label, state, detail) { return { key: key, label: label, state: state, detail: detail }; }
    if (finished) {
      return [
        stage('fixtures', 'Fixtures', 'done', ms.length + ' matches'),
        stage('group', 'Group stage', 'done', groupPlayed + '/' + group.length + ' played'),
        stage('knockouts', 'Knockouts', 'done', ko.length ? ko.length + ' matches' : '—'),
        stage('completed', 'Completed', 'done', champ ? 'Champion decided' : 'All matches played')
      ];
    }
    var koCurrent = koStarted || groupDone;
    return [
      stage('fixtures', 'Fixtures', ms.length ? 'done' : 'current', ms.length ? ms.length + ' matches' : 'No fixtures yet'),
      stage('group', 'Group stage', !ms.length ? 'upcoming' : (groupDone || koStarted ? 'done' : 'current'),
        group.length ? groupPlayed + '/' + group.length + ' played' : '—'),
      stage('knockouts', 'Knockouts', koCurrent ? 'current' : 'upcoming',
        ko.length ? ko.length + ' matches' : 'To be added'),
      stage('completed', 'Completed', 'upcoming', '—')
    ];
  }

  /* ---------- knockout bracket grouping ---------- */
  function bracketRound(match) {
    var label = (match && match.label) || '';
    if (/quarter|qf/i.test(label)) return 'Quarter-finals';
    if (/\bfinal\b/i.test(label) && !/semi/i.test(label)) return 'Final';
    if (/semi|\bsf\d?\b/i.test(label)) return 'Semi-finals';
    if (/eliminator|playoff|knockout/i.test(label)) return 'Playoffs';
    return null;
  }
  // Columns in playing order; only rounds that exist are returned.
  function bracketColumns(matches) {
    var order = ['Quarter-finals', 'Playoffs', 'Semi-finals', 'Final'];
    var byRound = {};
    (matches || []).forEach(function (m) {
      var r = bracketRound(m);
      if (!r) return;
      (byRound[r] = byRound[r] || []).push(m);
    });
    return order.filter(function (r) { return byRound[r] && byRound[r].length; }).map(function (r) {
      return { round: r, matches: byRound[r].slice().sort(function (a, b) {
        return matchSortKey(a) < matchSortKey(b) ? -1 : 1;
      }) };
    });
  }

  var api = {
    teamInitials: teamInitials,
    resultCodeForTeam: resultCodeForTeam,
    formForTeam: formForTeam,
    matchDateTime: matchDateTime,
    countdown: countdown,
    nextMatch: nextMatch,
    isKnockout: isKnockout,
    isFinal: isFinal,
    championTeamId: championTeamId,
    progressStages: progressStages,
    bracketRound: bracketRound,
    bracketColumns: bracketColumns
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Hub = api;
})(typeof window !== 'undefined' ? window : globalThis);
