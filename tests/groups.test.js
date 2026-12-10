/*
 * tests/groups.test.js — Group-stage fixture settings
 * (FR-FIX-07…09): assignment modes, naming, group fixtures.
 * Run: node tests/groups.test.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const Groups = require('../public/js/groups.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok - ' + name); }
  catch (e) { failed++; console.log('  FAIL - ' + name + '\n       ' + e.message); }
}
function eq(a, b, m) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || '') + ' expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a)); }
function ok(c, m) { if (!c) throw new Error(m || 'assertion failed'); }
function has(s, sub, m) { ok(String(s).includes(sub), (m || 'missing') + ': ' + sub); }

const SIX = ['t1', 't2', 't3', 't4', 't5', 't6'];

test('groupName: Group A, B, C… and Pool prefix', () => {
  eq(Groups.groupName(0), 'Group A');
  eq(Groups.groupName(2), 'Group C');
  eq(Groups.groupName(1, 'Pool'), 'Pool B');
  eq(Groups.groupName(26), 'Group AA');
});

test('sequential assignment chunks in listed order, sizes differ by ≤1', () => {
  const g = Groups.assignGroups(SIX, 2, 'sequential');
  eq(g.map(x => x.teamIds), [['t1', 't2', 't3'], ['t4', 't5', 't6']]);
  eq(g.map(x => x.name), ['Group A', 'Group B']);
  const g2 = Groups.assignGroups(['a', 'b', 'c', 'd', 'e'], 2, 'sequential');
  eq(g2.map(x => x.teamIds.length), [3, 2]);
});

test('snake assignment spreads seeds across groups', () => {
  const g = Groups.assignGroups(SIX, 2, 'snake');
  eq(g[0].teamIds, ['t1', 't4', 't5']);
  eq(g[1].teamIds, ['t2', 't3', 't6']);
});

test('random assignment is a permutation (seeded rand is deterministic)', () => {
  let seed = 42;
  const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const g = Groups.assignGroups(SIX, 3, 'random', { rand });
  const flat = g.flatMap(x => x.teamIds).sort();
  eq(flat, SIX.slice().sort());
  eq(g.map(x => x.teamIds.length), [2, 2, 2]);
});

test('count clamps to team count; unknown mode falls back to sequential', () => {
  eq(Groups.assignGroups(['a', 'b'], 9, 'sequential').length, 2);
  eq(Groups.assignGroups(SIX, 2, 'bogus')[0].teamIds, ['t1', 't2', 't3']);
});

test('fixturesForGroups: every in-group pair once, round-ordered, labelled', () => {
  const groups = Groups.assignGroups(SIX, 2, 'sequential');
  const fx = Groups.fixturesForGroups(groups);
  eq(fx.length, 6); // 3 pairs per group of 3
  const keys = fx.map(f => [f.teamAId, f.teamBId].sort().join('|'));
  eq(new Set(keys).size, 6);
  fx.forEach(f => {
    has(f.label, f.group + ' · Round ');
    const grp = groups.find(g => g.name === f.group);
    ok(grp.teamIds.includes(f.teamAId) && grp.teamIds.includes(f.teamBId), 'cross-group fixture');
  });
  eq(fx.map(f => f.round), fx.map(f => f.round).slice().sort((a, b) => a - b));
});

test('groupNamesOf / teamsInGroup read stored team.group', () => {
  const teams = [{ id: '1', group: 'Group B' }, { id: '2' }, { id: '3', group: 'Group A' }, { id: '4', group: 'Group B' }];
  eq(Groups.groupNamesOf(teams), ['Group B', 'Group A']);
  eq(Groups.teamsInGroup(teams, 'Group B').map(t => t.id), ['1', '4']);
  eq(Groups.groupNamesOf([{ id: 'x' }]), []);
});

test('UI wiring: group settings controls, generation and grouped points table', () => {
  const app = fs.readFileSync(path.join(__dirname, '../public/js/app.js'), 'utf8');
  has(app, 'gen-groups');
  has(app, 'gen-group-mode');
  has(app, 'gen-group-prefix');
  has(app, 'Groups.fixturesForGroups');
  has(app, 'Groups.groupNamesOf');
  has(app, 'data-team-group');
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  ok(html.indexOf('js/groups.js') < html.indexOf('js/app.js'), 'groups.js load order');
});

console.log('\ngroups: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
