/*
 * tests/xiselect.test.js — Playing-XI selection rules
 * (FR-SCO-36 + FR-SCO-37 + FR-SCO-39): Select-all may exceed the
 * XI size while editing; over-limit hard-blocks Save and Start;
 * a short XI (but at least 2) may start only after confirmation;
 * the alert and Start state always derive from the CURRENT
 * selection (regression: over-limit → Save attempted → selection
 * corrected → alert cleared, Start enabled).
 * Run: node tests/xiselect.test.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const XiSelect = require('../public/js/xiselect.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok - ' + name); }
  catch (e) { failed++; console.log('  FAIL - ' + name + '\n       ' + e.message); }
}
function eq(a, b, m) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || '') + ' expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a)); }
function ok(c, m) { if (!c) throw new Error(m || 'assertion failed'); }
function has(s, sub, m) { ok(String(s).includes(sub), (m || 'missing') + ': ' + sub); }
function ids(n, p) { return Array.from({ length: n }, (_, i) => (p || 'p') + i); }

test('assess: over-selection reports the excess and blocks start', () => {
  const a = XiSelect.assess(['a', 'b', 'c', 'd'], 3);
  eq(a.count, 4); eq(a.over, 1); eq(a.under, 0);
  eq(a.exact, false); eq(a.canStart, false);
});

test('assess: exact selection can start; short selection cannot (assess level)', () => {
  eq(XiSelect.assess(['a', 'b'], 2).canStart, true);
  const u = XiSelect.assess(['a'], 3);
  eq(u.under, 2); eq(u.canStart, false);
});

test('selectAllIds returns the whole squad in order (a copy)', () => {
  const squad = ['p1', 'p2', 'p3'];
  const all = XiSelect.selectAllIds(squad);
  eq(all, squad);
  all.push('x');
  eq(squad.length, 3);
});

test('orderSelection keeps previous batting order, appends new picks', () => {
  eq(XiSelect.orderSelection(['b', 'a', 'c'], ['a', 'c', 'd']), ['a', 'c', 'd']);
  eq(XiSelect.orderSelection([], ['x', 'y']), ['x', 'y']);
});

test('swapOrder swaps neighbours and refuses impossible moves', () => {
  eq(XiSelect.swapOrder(['a', 'b', 'c'], 'b', -1), ['b', 'a', 'c']);
  eq(XiSelect.swapOrder(['a', 'b', 'c'], 'b', 1), ['a', 'c', 'b']);
  eq(XiSelect.swapOrder(['a', 'b', 'c'], 'a', -1), null);
  eq(XiSelect.swapOrder(['a', 'b', 'c'], 'c', 1), null);
  eq(XiSelect.swapOrder(['a', 'b', 'c'], 'zz', 1), null);
  const orig = ['a', 'b'];
  XiSelect.swapOrder(orig, 'a', 1);
  eq(orig, ['a', 'b']); // input untouched
});

test('selectionState: over-limit hard-blocks Save and Start with counts', () => {
  const st = XiSelect.selectionState([
    { name: 'Dev Strikers', selectedIds: ids(12, 'd') },
    { name: 'QA Knights', selectedIds: ids(11, 'q') }
  ], 11, true);
  eq(st.anyOver, true);
  eq(st.canSave, false);
  eq(st.canStart, false);
  eq(st.needsConfirm, false);
  has(st.alertText, 'Dev Strikers: 12 selected, max 11 — remove 1');
});

test('selectionState: short XI can start only with confirmation', () => {
  const st = XiSelect.selectionState([
    { name: 'Dev Strikers', selectedIds: ids(8, 'd') },
    { name: 'QA Knights', selectedIds: ids(11, 'q') }
  ], 11, true);
  eq(st.anyOver, false);
  eq(st.canSave, true);
  eq(st.canStart, true);
  eq(st.needsConfirm, true);
  eq(st.alertText, '');
  eq(st.shortTeams.length, 1);
  eq(st.shortTeams[0].name, 'Dev Strikers');
  eq(st.shortTeams[0].count, 8);
  eq(st.shortTeams[0].under, 3);
  has(XiSelect.shortConfirmLines(st)[0], 'Dev Strikers: 8 of 11 selected');
  has(XiSelect.shortConfirmLines(st)[0], '3 fewer players');
});

test('selectionState: both teams short are both named for confirmation', () => {
  const st = XiSelect.selectionState([
    { name: 'A', selectedIds: ids(9, 'a') },
    { name: 'B', selectedIds: ids(10, 'b') }
  ], 11, true);
  eq(st.needsConfirm, true);
  eq(st.shortTeams.map(t => t.name), ['A', 'B']);
});

test('selectionState: exact XIs start without confirmation', () => {
  const st = XiSelect.selectionState([
    { name: 'A', selectedIds: ids(11, 'a') },
    { name: 'B', selectedIds: ids(11, 'b') }
  ], 11, true);
  eq(st.canStart, true);
  eq(st.needsConfirm, false);
  eq(st.hardBlockers, []);
  eq(st.alertText, '');
});

test('selectionState: fewer than 2 players hard-blocks even with confirmation', () => {
  const st = XiSelect.selectionState([
    { name: 'A', selectedIds: ids(1, 'a') },
    { name: 'B', selectedIds: ids(11, 'b') }
  ], 11, true);
  eq(st.canStart, false);
  eq(st.needsConfirm, false);
  has(st.alertText, 'at least 2 players are needed');
});

test('selectionState: missing toss blocks start but not save', () => {
  const st = XiSelect.selectionState([
    { name: 'A', selectedIds: ids(11, 'a') },
    { name: 'B', selectedIds: ids(11, 'b') }
  ], 11, false);
  eq(st.canStart, false);
  eq(st.canSave, true);
  has(st.alertText, 'Record the toss first');
});

test('regression (Milad 2026-12-10): over-limit → Save attempted → corrected → alert cleared, Start enabled', () => {
  // 1. Select more players than the squad size.
  let st = XiSelect.selectionState([
    { name: 'Dev Strikers', selectedIds: ids(12, 'd') },
    { name: 'QA Knights', selectedIds: ids(11, 'q') }
  ], 11, true);
  eq(st.canSave, false);
  ok(st.alertText.length > 0, 'alert shows while over');
  // 2. Press Update/Save while over: rejected (canSave false), and
  //    the state is a pure function of the selection — re-deriving
  //    it after the attempted save changes nothing (no latch).
  const afterSaveAttempt = XiSelect.selectionState([
    { name: 'Dev Strikers', selectedIds: ids(12, 'd') },
    { name: 'QA Knights', selectedIds: ids(11, 'q') }
  ], 11, true);
  eq(afterSaveAttempt.canSave, false);
  eq(afterSaveAttempt.alertText, st.alertText);
  // 3. Fix the selection back within the limit: the alert clears
  //    and Start enables (exact XI — no confirmation needed).
  st = XiSelect.selectionState([
    { name: 'Dev Strikers', selectedIds: ids(11, 'd') },
    { name: 'QA Knights', selectedIds: ids(11, 'q') }
  ], 11, true);
  eq(st.alertText, '');
  eq(st.hardBlockers, []);
  eq(st.canSave, true);
  eq(st.canStart, true);
  eq(st.needsConfirm, false);
  // 3b. Correcting to a short XI also clears the alert and
  //     enables Start (behind the confirmation).
  st = XiSelect.selectionState([
    { name: 'Dev Strikers', selectedIds: ids(10, 'd') },
    { name: 'QA Knights', selectedIds: ids(11, 'q') }
  ], 11, true);
  eq(st.alertText, '');
  eq(st.canStart, true);
  eq(st.needsConfirm, true);
});

test('startBlockers: hard blockers only (over + toss + too few)', () => {
  const over = XiSelect.startBlockers([
    { name: 'Dev Strikers', selectedIds: ids(12, 'd') },
    { name: 'QA Knights', selectedIds: ids(11, 'q') }
  ], 11, true);
  eq(over.length, 1);
  has(over[0], 'Dev Strikers: 12 selected, max 11 — remove 1');
  const ready = XiSelect.startBlockers([
    { name: 'A', selectedIds: ['1', '2'] }, { name: 'B', selectedIds: ['3', '4'] }
  ], 2, true);
  eq(ready, []);
  // Short but startable: no hard blocker (confirmation instead).
  eq(XiSelect.startBlockers([{ name: 'A', selectedIds: ids(8, 'a') }], 11, true), []);
  const noToss = XiSelect.startBlockers([{ name: 'A', selectedIds: ids(11, 'a') }], 11, false);
  eq(noToss.length, 1);
  has(noToss[0], 'toss');
});

test('statusText reads plainly for over / short / exact', () => {
  has(XiSelect.statusText(['a', 'b', 'c'], 2), 'over by 1');
  has(XiSelect.statusText(ids(8, 'a'), 11), '3 short of a full XI');
  has(XiSelect.statusText(['a', 'b'], 2), 'ready');
});

test('UI wiring: live state, short-XI confirmation, impact naming, FLIP reorder', () => {
  const app = fs.readFileSync(path.join(__dirname, '../public/js/app.js'), 'utf8');
  has(app, 'data-xi-all');
  has(app, 'Select all');
  has(app, 'xi-add-form');
  has(app, 'XiSelect.selectionState');
  has(app, 'refreshXIState');
  has(app, 'renderStartCard');
  has(app, 'openShortConfirm');
  has(app, "T('setup.shortLine'");
  has(app, 'data-impact-team');
  has(app, 'impactChoice');
  has(app, "can('team.manage'");
  // The stale-alert latch is gone: no conditional-only update of
  // the start blockers text, and Save rejects over-limit without
  // mutating the saved XIs.
  ok(!app.includes("if (sb && blockers.length)"), 'stale start-blockers latch removed');
  has(app, 'if (state.anyOver)');
  // Reorder animation: FLIP helper with reduced-motion guard.
  has(app, 'function flipSwapRows');
  has(app, 'prefers-reduced-motion');
  has(app, 'XiSelect.swapOrder');
  has(app, 'data-xi-row');
  has(app, 'data-inn2-row');
});

console.log('\nxiselect: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
