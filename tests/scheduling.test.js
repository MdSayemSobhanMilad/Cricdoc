/* scheduling.test.js — Fixture scheduling (FR-FIX-04…06, v9.18.0):
 * start-time validation/formatting, schedule ordering, calendar
 * grouping, next-match selection, countdown labels, clash
 * detection, UI wiring. */
'use strict';
const fs = require('fs');
const path = require('path');
const S = require('../public/js/scheduling.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok - ' + name); }
  catch (e) { failed++; console.log('  FAIL - ' + name + ': ' + e.message); }
}
function ok(cond, msg) { if (!cond) throw new Error(msg || 'expected truthy'); }
function eq(a, b, msg) { if (a !== b) throw new Error((msg || 'eq') + ': ' + JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }
function has(hay, needle, msg) { ok(String(hay).indexOf(needle) !== -1, (msg || 'has') + ': missing ' + JSON.stringify(needle)); }

// Fixed "now": Thursday 2026-12-10 10:00 local.
const NOW = new Date(2026, 11, 10, 10, 0, 0);
function mk(over) {
  return Object.assign({ id: 'm1', status: 'upcoming', date: '', time: '', venue: '',
    teamAId: 'A', teamBId: 'B', createdAt: '2026-12-01T00:00:00Z' }, over || {});
}

/* ---------- time validation / formatting ---------- */
test('normalizeTime canonicalizes and rejects junk', () => {
  eq(S.normalizeTime('9:05'), '09:05');
  eq(S.normalizeTime('14:30'), '14:30');
  eq(S.normalizeTime('14:30:00'), '14:30');
  eq(S.normalizeTime(' 07:00 '), '07:00');
  eq(S.normalizeTime('24:00'), '');
  eq(S.normalizeTime('12:60'), '');
  eq(S.normalizeTime('noon'), '');
  eq(S.normalizeTime(''), '');
  eq(S.normalizeTime(null), '');
  ok(S.isValidTime('23:59'));
  ok(!S.isValidTime('9:5'));
});

test('formatTime renders 12-hour labels', () => {
  eq(S.formatTime('00:00'), '12:00 AM');
  eq(S.formatTime('09:05'), '9:05 AM');
  eq(S.formatTime('12:00'), '12:00 PM');
  eq(S.formatTime('14:30'), '2:30 PM');
  eq(S.formatTime('23:59'), '11:59 PM');
  eq(S.formatTime(''), '');
  eq(S.formatTime(mk({ time: '18:15' })), '6:15 PM');
  eq(S.formatTime(mk({ startTime: '08:00' })), '8:00 AM', 'legacy startTime honoured');
});

test('timeOf/hasTime treat legacy records as time-TBC', () => {
  eq(S.timeOf(mk({})), '');
  eq(S.timeOf({ id: 'old', date: '2026-12-10' }), '');
  eq(S.timeOf(mk({ time: '25:00' })), '');
  ok(!S.hasTime(mk({})));
  ok(S.hasTime(mk({ time: '10:00' })));
});

/* ---------- dates ---------- */
test('validDate rejects impossible dates', () => {
  ok(S.validDate('2026-12-10'));
  ok(S.validDate('2028-02-29'), 'leap day');
  ok(!S.validDate('2026-02-29'));
  ok(!S.validDate('2026-13-01'));
  ok(!S.validDate('10-12-2026'));
  ok(!S.validDate(''));
  eq(S.dateOf(mk({ date: '2026-02-30' })), '');
});

test('formatDateLabel uses the true weekday', () => {
  eq(S.formatDateLabel('2026-12-10'), 'Thu, 10 Dec 2026');
  eq(S.formatDateLabel('2026-12-13'), 'Sun, 13 Dec 2026');
  eq(S.formatDateLabel('2026-12-16'), 'Wed, 16 Dec 2026');
  eq(S.formatDateLabel('junk'), '');
});

test('dayLabel prefixes today/tomorrow/yesterday only', () => {
  eq(S.dayLabel('2026-12-10', NOW), 'Today · Thu, 10 Dec 2026');
  eq(S.dayLabel('2026-12-11', NOW), 'Tomorrow · Fri, 11 Dec 2026');
  eq(S.dayLabel('2026-12-09', NOW), 'Yesterday · Wed, 9 Dec 2026');
  eq(S.dayLabel('2026-12-16', NOW), 'Wed, 16 Dec 2026');
  eq(S.dayLabel('', NOW), 'Date to be confirmed');
  eq(S.relativeDayLabel('2026-12-13', NOW), 'in 3 days');
  eq(S.daysUntil('2026-12-08', NOW), -2);
});

test('addDays crosses month and year boundaries', () => {
  eq(S.addDays('2026-12-10', 1), '2026-12-11');
  eq(S.addDays('2026-12-31', 1), '2027-01-01');
  eq(S.addDays('2026-03-01', -1), '2026-02-28');
  eq(S.addDays('junk', 1), '');
});

/* ---------- labels ---------- */
test('scheduleLabel composes date, time and venue', () => {
  eq(S.scheduleLabel(mk({ date: '2026-12-11', time: '14:30', venue: 'Main Ground' }), NOW),
    'Tomorrow · Fri, 11 Dec 2026 · 2:30 PM · Main Ground');
  eq(S.scheduleLabel(mk({ date: '2026-12-11' }), NOW), 'Tomorrow · Fri, 11 Dec 2026 · Time TBC');
  eq(S.scheduleLabel(mk({}), NOW), 'Date to be confirmed');
  eq(S.scheduleLabel(mk({ date: '2026-12-10', time: '18:00' }), NOW), 'Today · Thu, 10 Dec 2026 · 6:00 PM');
});

/* ---------- ordering ---------- */
test('sortedMatches: dated first, by date then time, undated last', () => {
  const list = [
    mk({ id: 'undated' }),
    mk({ id: 'late', date: '2026-12-11', time: '18:00' }),
    mk({ id: 'early', date: '2026-12-11', time: '09:00' }),
    mk({ id: 'tbc', date: '2026-12-11' }),
    mk({ id: 'first-day', date: '2026-12-10', time: '20:00' }),
    mk({ id: 'legacy', date: '2026-12-10', startTime: '08:00' })
  ];
  eq(S.sortedMatches(list).map(m => m.id).join(','),
    'legacy,first-day,early,late,tbc,undated');
  eq(list[0].id, 'undated', 'input not mutated');
});

test('compareMatches is a stable total order (createdAt, then id)', () => {
  const a = mk({ id: 'b', date: '2026-12-10', createdAt: '2026-12-01T00:00:00Z' });
  const b = mk({ id: 'a', date: '2026-12-10', createdAt: '2026-12-01T00:00:00Z' });
  ok(S.compareMatches(a, b) > 0);
  ok(S.compareMatches(b, a) < 0);
  eq(S.compareMatches(a, a), 0);
});

/* ---------- next match & countdown ---------- */
test('nextUpcoming prefers the earliest future fixture', () => {
  const list = [
    mk({ id: 'overdue', date: '2026-12-08', time: '10:00' }),
    mk({ id: 'tomorrow', date: '2026-12-11', time: '09:00' }),
    mk({ id: 'today-late', date: '2026-12-10', time: '18:00' }),
    mk({ id: 'done', date: '2026-12-10', time: '08:00', status: 'completed' }),
    mk({ id: 'undated' })
  ];
  eq(S.nextUpcoming(list, NOW).id, 'today-late');
});

test('nextUpcoming surfaces overdue fixtures when nothing is future', () => {
  const list = [mk({ id: 'undated' }), mk({ id: 'overdue', date: '2026-12-08' })];
  eq(S.nextUpcoming(list, NOW).id, 'overdue');
  eq(S.nextUpcoming([mk({ id: 'u' })], NOW).id, 'u');
  eq(S.nextUpcoming([], NOW), null);
  eq(S.nextUpcoming([mk({ status: 'live', date: '2026-12-10' })], NOW), null);
});

test('scheduleStatus: timed countdowns today', () => {
  const soon = S.scheduleStatus(mk({ date: '2026-12-10', time: '10:45' }), NOW);
  eq(soon.state, 'today'); eq(soon.label, 'Starts in 45 minutes'); eq(soon.minutesUntil, 45);
  eq(S.scheduleStatus(mk({ date: '2026-12-10', time: '10:01' }), NOW).label, 'Starts in 1 minute');
  eq(S.scheduleStatus(mk({ date: '2026-12-10', time: '12:15' }), NOW).label, 'Starts in 2h 15m');
  eq(S.scheduleStatus(mk({ date: '2026-12-10', time: '12:00' }), NOW).label, 'Starts in 2h');
  const started = S.scheduleStatus(mk({ date: '2026-12-10', time: '09:30' }), NOW);
  eq(started.state, 'starting'); eq(started.label, 'Starting soon');
});

test('scheduleStatus: future, awaiting, TBC, live, completed', () => {
  eq(S.scheduleStatus(mk({ date: '2026-12-11', time: '14:30' }), NOW).label, 'Tomorrow · 2:30 PM');
  eq(S.scheduleStatus(mk({ date: '2026-12-13', time: '14:30' }), NOW).label, 'in 3 days · 2:30 PM');
  const past = S.scheduleStatus(mk({ date: '2026-12-09', time: '14:30' }), NOW);
  eq(past.state, 'awaiting'); eq(past.label, 'Awaiting start (was 2:30 PM)');
  eq(S.scheduleStatus(mk({ date: '2026-12-10' }), NOW).label, 'Match day — today');
  eq(S.scheduleStatus(mk({ date: '2026-12-11' }), NOW).label, 'Tomorrow');
  eq(S.scheduleStatus(mk({ date: '2026-12-12' }), NOW).label, 'in 2 days');
  eq(S.scheduleStatus(mk({ date: '2026-12-09' }), NOW).state, 'awaiting');
  eq(S.scheduleStatus(mk({}), NOW).state, 'tbc');
  eq(S.scheduleStatus(mk({ status: 'live', date: '2026-12-10' }), NOW).label, 'Live now');
  eq(S.scheduleStatus(mk({ status: 'completed', date: '2026-12-10' }), NOW).state, 'completed');
});

/* ---------- calendar grouping ---------- */
test('groupByDay buckets in order with counts and undated last', () => {
  const groups = S.groupByDay([
    mk({ id: 'u1' }),
    mk({ id: 'b', date: '2026-12-11', time: '18:00' }),
    mk({ id: 'a', date: '2026-12-11', time: '09:00', status: 'completed' }),
    mk({ id: 'today', date: '2026-12-10', status: 'live' })
  ], NOW);
  eq(groups.length, 3);
  eq(groups[0].date, '2026-12-10'); ok(groups[0].isToday); eq(groups[0].counts.live, 1);
  eq(groups[1].matches.map(m => m.id).join(','), 'a,b');
  eq(groups[1].counts.total, 2); eq(groups[1].counts.completed, 1); eq(groups[1].counts.upcoming, 1);
  eq(groups[2].date, ''); eq(groups[2].label, 'Date to be confirmed');
  eq(S.groupByDay([], NOW).length, 0);
});

test('weekAhead counts the next seven days from today', () => {
  const week = S.weekAhead([
    mk({ id: 'a', date: '2026-12-10' }),
    mk({ id: 'b', date: '2026-12-16', time: '09:00' }),
    mk({ id: 'c', date: '2026-12-20' }),
    mk({ id: 'd' })
  ], NOW);
  eq(week.length, 7);
  eq(week[0].date, '2026-12-10'); ok(week[0].isToday); eq(week[0].count, 1);
  eq(week[6].date, '2026-12-16'); eq(week[6].count, 1);
  eq(week.reduce((n, d) => n + d.count, 0), 2, 'day 8+ and undated excluded');
});

/* ---------- clashes ---------- */
test('findConflicts flags same-venue same-start clashes', () => {
  const c = S.findConflicts([
    mk({ id: 'a', date: '2026-12-11', time: '10:00', venue: 'Main Ground', teamAId: 'A', teamBId: 'B' }),
    mk({ id: 'b', date: '2026-12-11', time: '10:00', venue: ' main  ground ', teamAId: 'C', teamBId: 'D' })
  ]);
  eq(c.length, 1);
  eq(c[0].type, 'venue');
  eq(c[0].matchIds.join(','), 'a,b');
  has(c[0].label, 'Main Ground');
  has(c[0].label, '10:00 AM');
});

test('findConflicts flags a team double-booked at one start time', () => {
  const c = S.findConflicts([
    mk({ id: 'a', date: '2026-12-11', time: '10:00', venue: 'Ground 1', teamAId: 'A', teamBId: 'B' }),
    mk({ id: 'b', date: '2026-12-11', time: '10:00', venue: 'Ground 2', teamAId: 'C', teamBId: 'A' })
  ]);
  eq(c.length, 1);
  eq(c[0].type, 'team');
  eq(c[0].teamId, 'A');
});

test('findConflicts ignores double-headers, TBD teams and finished matches', () => {
  eq(S.findConflicts([
    mk({ id: 'a', date: '2026-12-11', time: '09:00', venue: 'Main Ground', teamAId: 'A', teamBId: 'B' }),
    mk({ id: 'b', date: '2026-12-11', time: '14:00', venue: 'Main Ground', teamAId: 'A', teamBId: 'C' })
  ]).length, 0, 'same day, different starts = fine');
  eq(S.findConflicts([
    mk({ id: 'a', date: '2026-12-11', time: '10:00', venue: 'Main Ground', teamAId: null, teamBId: null }),
    mk({ id: 'b', date: '2026-12-11', time: '10:00', venue: 'Other', teamAId: null, teamBId: null })
  ]).length, 0, 'TBD teams never clash');
  eq(S.findConflicts([
    mk({ id: 'a', date: '2026-12-11', time: '10:00', venue: 'Main Ground', status: 'completed' }),
    mk({ id: 'b', date: '2026-12-11', time: '10:00', venue: 'Main Ground', teamAId: 'C', teamBId: 'D' })
  ]).length, 0, 'completed matches excluded');
  eq(S.findConflicts([
    mk({ id: 'a', date: '2026-12-11', venue: 'Main Ground' }),
    mk({ id: 'b', date: '2026-12-11', venue: 'Main Ground', teamAId: 'C', teamBId: 'D' })
  ]).length, 0, 'untimed same-day fixtures are not assumed to clash');
});

/* ---------- UI wiring ---------- */
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

test('index loads scheduling.js before storage and app', () => {
  const idx = read('public/index.html');
  has(idx, 'js/scheduling.js');
  ok(idx.indexOf('js/scheduling.js') < idx.indexOf('js/storage.js'), 'before storage');
  ok(idx.indexOf('js/scheduling.js') < idx.indexOf('js/app.js'), 'before app');
});

test('app wires calendar, clashes, next-up and schedule labels', () => {
  const app = read('public/js/app.js');
  has(app, 'Scheduling.groupByDay(matches)');
  has(app, 'Scheduling.findConflicts(matches)');
  has(app, 'Scheduling.nextUpcoming(allMatches)');
  has(app, "T('home.nextMatch')");
  has(app, 'data-fixtures-view="calendar"');
  has(app, 'Schedule clashes');
  has(app, 'Scheduling.scheduleStatus(m)');
  has(app, 'Scheduling.sortedMatches');
});

test('match forms capture a start time and require its date', () => {
  const app = read('public/js/app.js');
  has(app, 'id="mf-time"');
  has(app, 'id="sa-time"');
  has(app, 'id="sae-time"');
  has(app, 'Add a date for the start time');
  has(app, 'm.time = Scheduling.normalizeTime');
  has(app, 'id="gen-time"');
  has(app, 'Scheduling.addDays(t.startDate, ri * dflt.gap)');
  const storage = read('public/js/storage.js');
  has(storage, 'time: /^\\d{1,2}:\\d{2}$/');
});

test('styles cover the calendar with hub tokens only', () => {
  const css = read('public/css/styles.css');
  has(css, '.cal-day');
  has(css, '.cal-time');
  has(css, '.conflict-card');
  has(css, '.next-up-card');
  ok(css.indexOf('data-theme') === -1, 'no theme switching reintroduced');
});

test('version, docs and test script are bumped together', () => {
  const pkg = JSON.parse(read('package.json'));
  eq(pkg.version, '9.40.0');
  has(pkg.scripts.test, 'tests/scheduling.test.js');
  const readme = read('README.md');
  has(readme, "**What's new in v9.18.0:**");
  has(readme, 'Fixture scheduling');
  const srs = read('docs/SRS.md');
  has(srs, 'FR-FIX-04');
  has(srs, 'FR-FIX-06');
  has(srs, '| Document version | 2.39.0 |');
  has(srs, 'v9.18.0');
});

console.log('\nscheduling.test.js: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
