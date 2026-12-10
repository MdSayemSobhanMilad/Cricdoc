/*
 * tests/xiselect.test.js — Playing-XI selection rules (FR-SCO-36):
 * Select-all may exceed the XI size while editing; Start stays
 * blocked until the selection is trimmed to exactly the limit.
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

test('assess: over-selection reports the excess and blocks start', () => {
  const a = XiSelect.assess(['a', 'b', 'c', 'd'], 3);
  eq(a.count, 4); eq(a.over, 1); eq(a.under, 0);
  eq(a.exact, false); eq(a.canStart, false);
});

test('assess: exact selection can start; short selection cannot', () => {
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

test('startBlockers names the over-selected team with counts', () => {
  const blockers = XiSelect.startBlockers([
    { name: 'Dev Strikers', selectedIds: new Array(12).fill('x') },
    { name: 'QA Knights', selectedIds: new Array(11).fill('y') }
  ], 11, true);
  eq(blockers.length, 1);
  has(blockers[0], 'Dev Strikers: 12 selected, max 11 — remove 1');
});

test('startBlockers covers toss and under-selection; empty when ready', () => {
  const ready = XiSelect.startBlockers([
    { name: 'A', selectedIds: ['1', '2'] }, { name: 'B', selectedIds: ['3', '4'] }
  ], 2, true);
  eq(ready, []);
  const notReady = XiSelect.startBlockers([{ name: 'A', selectedIds: ['1'] }], 2, false);
  eq(notReady.length, 2);
  has(notReady[0], 'toss');
  has(notReady[1], 'pick 1 more');
});

test('statusText reads plainly for over / under / exact', () => {
  has(XiSelect.statusText(['a', 'b', 'c'], 2), 'over by 1');
  has(XiSelect.statusText(['a'], 2), 'pick 1 more');
  has(XiSelect.statusText(['a', 'b'], 2), 'ready');
});

test('UI wiring: select-all, inline add-player and live blockers in setup view', () => {
  const app = fs.readFileSync(path.join(__dirname, '../public/js/app.js'), 'utf8');
  has(app, 'data-xi-all');
  has(app, 'Select all');
  has(app, 'xi-add-form');
  has(app, 'XiSelect.startBlockers');
  has(app, 'refreshXIState');
  has(app, "can('team.manage'");
});

console.log('\nxiselect: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
