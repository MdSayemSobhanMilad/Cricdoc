/*
 * scheduling.js — Pure fixture-scheduling helpers (v9.18.0):
 * start-time validation/formatting, schedule ordering, calendar
 * grouping by day, next-match selection, countdown labels and
 * same-start-time clash detection (venue / team). No DOM access;
 * the app renders the returned data. Node-testable
 * (tests/scheduling.test.js).
 *
 * Data model: a match may carry `date` (YYYY-MM-DD) and the new
 * optional `time` (HH:MM, 24-hour, local). Legacy records without
 * `time` (or with the older `startTime`) keep loading unchanged:
 * they simply read as "time to be confirmed".
 */
(function (global) {
  'use strict';

  var WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  /* ---------- time validation / formatting ---------- */
  // Accepts "9:05", "09:05", "09:05:00"; returns canonical "HH:MM"
  // or '' for anything else (empty, out of range, non-numeric).
  function normalizeTime(input) {
    if (input == null) return '';
    var m = String(input).trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    if (!m) return '';
    var h = Number(m[1]), min = Number(m[2]);
    if (h < 0 || h > 23 || min < 0 || min > 59) return '';
    return (h < 10 ? '0' : '') + h + ':' + (min < 10 ? '0' : '') + min;
  }
  function isValidTime(input) { return normalizeTime(input) !== ''; }
  // The match's canonical start time ('' when unset/invalid).
  function timeOf(match) {
    if (!match) return '';
    return normalizeTime(match.time || match.startTime || '');
  }
  function hasTime(match) { return timeOf(match) !== ''; }
  // "14:30" -> "2:30 PM"; accepts a match or a raw time string.
  function formatTime(matchOrTime) {
    var t = (matchOrTime && typeof matchOrTime === 'object') ? timeOf(matchOrTime) : normalizeTime(matchOrTime);
    if (!t) return '';
    var h = Number(t.slice(0, 2)), min = t.slice(3, 5);
    var suffix = h < 12 ? 'AM' : 'PM';
    var h12 = h % 12; if (h12 === 0) h12 = 12;
    return h12 + ':' + min + ' ' + suffix;
  }

  /* ---------- dates ---------- */
  // Validates YYYY-MM-DD as a real calendar date; '' otherwise.
  function dateOf(match) {
    if (!match || !match.date) return '';
    return validDate(String(match.date).trim()) ? String(match.date).trim() : '';
  }
  function validDate(s) {
    var m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return false;
    var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
    var dt = new Date(Date.UTC(y, mo - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
  }
  // "2026-12-10" -> "Thu, 10 Dec 2026" (UTC-parsed, so the weekday
  // never shifts with the viewer's timezone).
  function formatDateLabel(dateStr) {
    if (!validDate(dateStr)) return '';
    var p = dateStr.split('-');
    var dt = new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2])));
    return WEEKDAYS[dt.getUTCDay()] + ', ' + Number(p[2]) + ' ' + MONTHS[Number(p[1]) - 1] + ' ' + p[0];
  }
  // Local YYYY-MM-DD for a Date (matches the stored date format).
  function localDateKey(d) {
    var x = new Date(d);
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    return x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate());
  }
  function addDays(dateStr, n) {
    if (!validDate(dateStr)) return '';
    var p = dateStr.split('-');
    var dt = new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]) + Number(n || 0)));
    function pad(x) { return (x < 10 ? '0' : '') + x; }
    return dt.getUTCFullYear() + '-' + pad(dt.getUTCMonth() + 1) + '-' + pad(dt.getUTCDate());
  }
  // Whole days from `now`'s local date to dateStr (negative = past).
  function daysUntil(dateStr, now) {
    if (!validDate(dateStr)) return null;
    var ref = now ? new Date(now) : new Date();
    var a = Date.parse(localDateKey(ref) + 'T00:00:00Z');
    var b = Date.parse(dateStr + 'T00:00:00Z');
    return Math.round((b - a) / 86400000);
  }
  function relativeDayLabel(dateStr, now) {
    var d = daysUntil(dateStr, now);
    if (d == null) return '';
    if (d === 0) return 'Today';
    if (d === 1) return 'Tomorrow';
    if (d === -1) return 'Yesterday';
    if (d > 1) return 'in ' + d + ' days';
    return Math.abs(d) + ' days ago';
  }
  // "Today · Thu, 10 Dec 2026" / "Fri, 11 Dec 2026" (relative prefix
  // only for today/tomorrow/yesterday).
  function dayLabel(dateStr, now) {
    var base = formatDateLabel(dateStr);
    if (!base) return 'Date to be confirmed';
    var d = daysUntil(dateStr, now);
    if (d === 0) return 'Today · ' + base;
    if (d === 1) return 'Tomorrow · ' + base;
    if (d === -1) return 'Yesterday · ' + base;
    return base;
  }

  // Local start Date for a match, or null when undated.
  function matchDateTime(match) {
    var date = dateOf(match);
    if (!date) return null;
    var t = timeOf(match) || '00:00';
    var d = new Date(date + 'T' + t + ':00');
    return isNaN(d) ? null : d;
  }

  /* ---------- one-line schedule text ---------- */
  // "Thu, 10 Dec 2026 · 2:30 PM · Main Ground" (parts omitted when
  // unset); undated matches read "Date to be confirmed".
  function scheduleLabel(match, now) {
    var date = dateOf(match);
    if (!date) return 'Date to be confirmed';
    var parts = [dayLabel(date, now)];
    var ft = formatTime(match);
    parts.push(ft || 'Time TBC');
    if (match && match.venue) parts.push(String(match.venue).trim());
    return parts.filter(Boolean).join(' · ');
  }

  /* ---------- ordering ---------- */
  // Dated before undated; by date, then start time (timed before
  // time-TBC within a day), then creation, then id — a stable,
  // total order the calendar and lists share.
  function compareMatches(a, b) {
    var da = dateOf(a), db = dateOf(b);
    if (da && !db) return -1;
    if (!da && db) return 1;
    if (da !== db) return da < db ? -1 : 1;
    var ta = timeOf(a), tb = timeOf(b);
    if (ta && !tb) return -1;
    if (!ta && tb) return 1;
    if (ta !== tb) return ta < tb ? -1 : 1;
    var ca = String((a && a.createdAt) || ''), cb = String((b && b.createdAt) || '');
    if (ca !== cb) return ca < cb ? -1 : 1;
    var ia = String((a && a.id) || ''), ib = String((b && b.id) || '');
    return ia < ib ? -1 : (ia > ib ? 1 : 0);
  }
  function sortedMatches(matches) {
    return (matches || []).slice().sort(compareMatches);
  }

  /* ---------- next match & countdown ---------- */
  // Earliest upcoming match still to come (today or later); when
  // every upcoming match is overdue, the earliest overdue one (it
  // is awaiting a start and should surface first); undated last.
  function nextUpcoming(matches, now) {
    var ref = now ? new Date(now) : new Date();
    var today = localDateKey(ref);
    var upcoming = sortedMatches((matches || []).filter(function (m) { return m && m.status === 'upcoming'; }));
    if (!upcoming.length) return null;
    var future = upcoming.filter(function (m) { var d = dateOf(m); return d && d >= today; });
    if (future.length) return future[0];
    var dated = upcoming.filter(function (m) { return dateOf(m); });
    return dated.length ? dated[0] : upcoming[0];
  }

  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }
  // Countdown/status for one match:
  // {state, label, days, minutesUntil} — state one of
  // live | completed | tbc | awaiting | starting | today | future.
  function scheduleStatus(match, now) {
    var ref = now ? new Date(now) : new Date();
    if (!match) return { state: 'tbc', label: 'No match', days: null, minutesUntil: null };
    if (match.status === 'live') return { state: 'live', label: 'Live now', days: 0, minutesUntil: 0 };
    if (match.status === 'completed') return { state: 'completed', label: 'Completed', days: null, minutesUntil: null };
    var date = dateOf(match);
    if (!date) return { state: 'tbc', label: 'Date to be confirmed', days: null, minutesUntil: null };
    var days = daysUntil(date, ref);
    var ft = formatTime(match);
    if (!hasTime(match)) {
      if (days < 0) return { state: 'awaiting', label: 'Awaiting start', days: days, minutesUntil: null };
      if (days === 0) return { state: 'today', label: 'Match day — today', days: 0, minutesUntil: null };
      return { state: 'future', label: days === 1 ? 'Tomorrow' : 'in ' + plural(days, 'day'), days: days, minutesUntil: null };
    }
    var target = matchDateTime(match);
    var mins = Math.round((target - ref) / 60000);
    if (mins <= 0) {
      if (days === 0) return { state: 'starting', label: 'Starting soon', days: 0, minutesUntil: mins };
      return { state: 'awaiting', label: 'Awaiting start (was ' + ft + ')', days: days, minutesUntil: mins };
    }
    if (days === 0) {
      if (mins < 60) return { state: 'today', label: 'Starts in ' + plural(mins, 'minute'), days: 0, minutesUntil: mins };
      var h = Math.floor(mins / 60), rem = mins % 60;
      return { state: 'today', label: 'Starts in ' + h + 'h' + (rem ? ' ' + rem + 'm' : ''), days: 0, minutesUntil: mins };
    }
    if (days === 1) return { state: 'future', label: 'Tomorrow · ' + ft, days: 1, minutesUntil: mins };
    return { state: 'future', label: 'in ' + plural(days, 'day') + ' · ' + ft, days: days, minutesUntil: mins };
  }

  /* ---------- calendar grouping ---------- */
  // Groups matches into day buckets in schedule order; the
  // undated bucket (date '') always comes last.
  function groupByDay(matches, now) {
    var sorted = sortedMatches(matches);
    var groups = [], byDate = {};
    sorted.forEach(function (m) {
      var d = dateOf(m);
      if (!byDate[d]) {
        byDate[d] = { date: d, label: dayLabel(d, now), relative: d ? relativeDayLabel(d, now) : '',
          isToday: d !== '' && daysUntil(d, now) === 0, matches: [],
          counts: { total: 0, upcoming: 0, live: 0, completed: 0 } };
        groups.push(byDate[d]);
      }
      var g = byDate[d];
      g.matches.push(m);
      g.counts.total++;
      if (m.status === 'live') g.counts.live++;
      else if (m.status === 'completed') g.counts.completed++;
      else g.counts.upcoming++;
    });
    return groups;
  }

  // Per-day counts for the next `days` days starting today.
  function weekAhead(matches, now, days) {
    var n = days == null ? 7 : days;
    var ref = now ? new Date(now) : new Date();
    var today = localDateKey(ref);
    var out = [];
    for (var i = 0; i < n; i++) {
      var d = addDays(today, i);
      var dayMatches = sortedMatches((matches || []).filter(function (m) { return dateOf(m) === d; }));
      out.push({ date: d, label: dayLabel(d, ref), isToday: i === 0,
        count: dayMatches.length, matchIds: dayMatches.map(function (m) { return m.id; }) });
    }
    return out;
  }

  /* ---------- clash detection ---------- */
  function normVenue(v) { return String(v || '').trim().toLowerCase().replace(/\s+/g, ' '); }
  // Same-start-time clashes among not-yet-completed matches:
  // two matches at the same venue starting at the same time, or
  // one team in two matches starting at the same time. Different
  // start times on one day (a double-header) are not clashes, and
  // TBD teams never clash. Returns [{type, date, time, venue,
  // teamId, matchIds:[a,b], label}].
  function findConflicts(matches) {
    var live = (matches || []).filter(function (m) {
      return m && m.status !== 'completed' && dateOf(m) && hasTime(m);
    });
    var out = [];
    for (var i = 0; i < live.length; i++) {
      for (var j = i + 1; j < live.length; j++) {
        var a = live[i], b = live[j];
        if (dateOf(a) !== dateOf(b) || timeOf(a) !== timeOf(b)) continue;
        var when = formatDateLabel(dateOf(a)) + ' at ' + formatTime(a);
        if (normVenue(a.venue) && normVenue(a.venue) === normVenue(b.venue)) {
          out.push({ type: 'venue', date: dateOf(a), time: timeOf(a), venue: String(a.venue).trim(),
            teamId: null, matchIds: [a.id, b.id],
            label: 'Venue clash: two matches at ' + String(a.venue).trim() + ' start ' + when + '.' });
        }
        var aTeams = [a.teamAId, a.teamBId].filter(Boolean);
        var bTeams = [b.teamAId, b.teamBId].filter(Boolean);
        aTeams.forEach(function (tid) {
          if (bTeams.indexOf(tid) !== -1) {
            out.push({ type: 'team', date: dateOf(a), time: timeOf(a), venue: '',
              teamId: tid, matchIds: [a.id, b.id],
              label: 'Team clash: one team has two matches starting ' + when + '.' });
          }
        });
      }
    }
    return out.sort(function (x, y) {
      var kx = x.date + '|' + x.time + '|' + x.type, ky = y.date + '|' + y.time + '|' + y.type;
      return kx < ky ? -1 : (kx > ky ? 1 : 0);
    });
  }

  var api = {
    normalizeTime: normalizeTime,
    isValidTime: isValidTime,
    timeOf: timeOf,
    hasTime: hasTime,
    formatTime: formatTime,
    dateOf: dateOf,
    validDate: validDate,
    formatDateLabel: formatDateLabel,
    localDateKey: localDateKey,
    addDays: addDays,
    daysUntil: daysUntil,
    relativeDayLabel: relativeDayLabel,
    dayLabel: dayLabel,
    matchDateTime: matchDateTime,
    scheduleLabel: scheduleLabel,
    compareMatches: compareMatches,
    sortedMatches: sortedMatches,
    nextUpcoming: nextUpcoming,
    scheduleStatus: scheduleStatus,
    groupByDay: groupByDay,
    weekAhead: weekAhead,
    findConflicts: findConflicts
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Scheduling = api;
})(typeof window !== 'undefined' ? window : globalThis);
