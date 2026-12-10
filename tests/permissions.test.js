/*
 * tests/permissions.test.js — Moderator branch hierarchy (v9.28.0):
 * branch computation from parentId chains (cycle-safe), role-creation
 * caps, manage/delete target rules incl. last-admin guard, branch
 * visibility for users and activity, branch-admin tournament roles,
 * outside-branch assignment rejection, and local-mode Auth
 * enforcement of the same rules.
 * Run: node tests/permissions.test.js
 */
'use strict';

function makeStorage() {
  const map = new Map();
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k),
    key: i => { const keys = [...map.keys()]; return i < keys.length ? keys[i] : null; },
    get length() { return map.size; },
    _map: map
  };
}
global.localStorage = makeStorage();
global.sessionStorage = makeStorage();

const P = require('../public/js/permissions.js');
require('../public/js/settings.js');
const Storage = require('../public/js/storage.js');
global.Storage = Storage;
require('../public/js/auth.js');
const Auth = global.Auth;

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok - ' + name); }
  catch (e) { failed++; console.log('  FAIL - ' + name + '\n       ' + e.message); }
}
function eq(actual, expected, msg) {
  if (actual !== expected) throw new Error((msg || '') + ' expected ' + JSON.stringify(expected) + ' got ' + JSON.stringify(actual));
}
function ok(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }

// admin -> mod -> submod -> leaf ; admin -> other ; legacy (no parentId)
const admin = { id: 'u_admin', username: 'admin', role: 'admin', active: true, parentId: null };
const mod = { id: 'u_mod', username: 'mod', role: 'moderator', active: true, parentId: 'u_admin' };
const submod = { id: 'u_sub', username: 'sub', role: 'moderator', active: true, parentId: 'u_mod' };
const leaf = { id: 'u_leaf', username: 'leaf', role: 'user', active: true, parentId: 'u_sub' };
const other = { id: 'u_other', username: 'other', role: 'user', active: true, parentId: 'u_admin' };
const legacy = { id: 'u_legacy', username: 'legacy', role: 'user', active: true };
const USERS = [admin, mod, submod, leaf, other, legacy];

test('branch computation follows parentId chains', () => {
  const b = P.branchIdsOf(mod, USERS);
  ok(b.u_mod && b.u_sub && b.u_leaf, 'self + descendants');
  ok(!b.u_admin && !b.u_other && !b.u_legacy, 'no ancestors or other branches');
  const b2 = P.branchIdsOf(submod, USERS);
  ok(b2.u_sub && b2.u_leaf && !b2.u_mod, 'sub-branch only');
  eq(Object.keys(P.branchIdsOf(leaf, USERS)).length, 1, 'leaf branch is self');
  eq(Object.keys(P.branchIdsOf(legacy, USERS)).length, 1, 'legacy user branch is self');
});

test('branch computation is cycle-safe', () => {
  const a = { id: 'a', role: 'moderator', active: true, parentId: 'b' };
  const b = { id: 'b', role: 'moderator', active: true, parentId: 'a' };
  const ids = P.branchIdsOf(a, [a, b]);
  ok(ids.a && ids.b, 'cycle terminates with both ids');
  const anc = P.ancestorIdsOf(a, [a, b]);
  ok(anc.b, 'ancestor walk terminates');
});

test('server-attached branchIds are honoured without a users list', () => {
  const withBranch = Object.assign({}, mod, { branchIds: ['u_mod', 'u_sub', 'u_leaf'] });
  ok(P.isInBranch(withBranch, 'u_leaf'));
  ok(!P.isInBranch(withBranch, 'u_other'));
  ok(P.isBranchAdmin(withBranch, 'u_leaf'), 'branch admin over descendant content');
  ok(P.isBranchAdmin(withBranch, 'u_mod'), 'branch includes self (owner rules also apply)');
  ok(!P.isBranchAdmin(withBranch, 'u_other'));
  ok(!P.isBranchAdmin(leaf, 'u_leaf'), 'regular user is not branch admin');
});

test('role creation caps', () => {
  ok(P.canCreateRole(admin, 'admin'));
  ok(P.canCreateRole(admin, 'moderator'));
  ok(P.canCreateRole(mod, 'moderator'));
  ok(P.canCreateRole(mod, 'user'));
  ok(!P.canCreateRole(mod, 'admin'), 'moderator cannot create admin');
  ok(!P.canCreateRole(leaf, 'user'), 'regular user cannot create anyone');
  eq(P.creatableRoles(mod).slice().sort().join(','), 'moderator,user');
  eq(P.creatableRoles(admin).slice().sort().join(','), 'admin,moderator,user');
  eq(P.normalizeAccountRole('moderator'), 'moderator');
  eq(P.normalizeAccountRole('bogus'), 'user');
  eq(P.normalizeAccountRole(undefined), 'user');
});

test('manage/delete target rules', () => {
  ok(P.canManageUserTarget(admin, other, USERS), 'admin manages anyone');
  ok(P.canManageUserTarget(mod, leaf, USERS), 'moderator manages descendant');
  ok(!P.canManageUserTarget(mod, admin, USERS), 'never an ancestor');
  ok(!P.canManageUserTarget(mod, other, USERS), 'never another branch');
  ok(!P.canManageUserTarget(mod, mod, USERS), 'never self via users endpoint');
  ok(!P.canManageUserTarget(submod, mod, USERS), 'child moderator cannot manage parent');
  ok(P.canManageUserTarget(admin, admin, USERS), 'admin may manage self');
  ok(P.canDeleteUserTarget(mod, submod, USERS));
  ok(!P.canDeleteUserTarget(mod, mod, USERS), 'no self-delete');
  ok(!P.canDeleteUserTarget(admin, admin, USERS), 'last admin cannot be deleted');
  const admin2 = { id: 'u_admin2', role: 'admin', active: true, parentId: null };
  ok(P.canDeleteUserTarget(admin, admin2, USERS.concat([admin2])), 'second admin deletable');
  ok(P.wouldRemoveLastAdmin(admin, { role: 'user' }, USERS), 'demoting last admin blocked');
  ok(P.wouldRemoveLastAdmin(admin, { active: false }, USERS), 'deactivating last admin blocked');
  ok(!P.wouldRemoveLastAdmin(admin, { displayName: 'X' }, USERS));
  ok(!P.wouldRemoveLastAdmin(admin, { role: 'user' }, USERS.concat([admin2])), 'not last when another admin exists');
});

test('visible users per actor', () => {
  eq(P.visibleUsersFor(admin, USERS).length, USERS.length, 'admin sees all');
  const seen = P.visibleUsersFor(mod, USERS).map(u => u.id).sort().join(',');
  eq(seen, 'u_leaf,u_mod,u_sub', 'moderator sees branch only');
  eq(P.visibleUsersFor(leaf, USERS).length, USERS.length, 'regular user keeps full directory for pickers');
  eq(P.visibleUsersFor(null, USERS).length, 0, 'anonymous sees no user directory');
});

test('visible activity per actor', () => {
  const entries = [
    { userId: 'u_admin', action: 'user.create' },
    { userId: 'u_mod', action: 'tournament.create' },
    { userId: 'u_leaf', action: 'score.ball' },
    { userId: 'u_other', action: 'score.ball' },
    { userId: 'ghost', action: 'score.ball' },
    { userId: null, action: 'system' }
  ];
  eq(P.visibleActivityFor(admin, entries, USERS).length, entries.length, 'admin sees all incl. unknown actors');
  const modSeen = P.visibleActivityFor(mod, entries, USERS).map(e => e.userId).sort().join(',');
  eq(modSeen, 'u_leaf,u_mod', 'parent sees own + descendants');
  const leafSeen = P.visibleActivityFor(leaf, entries, USERS).map(e => e.userId).join(',');
  eq(leafSeen, 'u_leaf', 'regular user sees own only');
  eq(P.visibleActivityFor(null, entries, USERS).length, 0, 'anonymous sees none');
  const otherSeen = P.visibleActivityFor(other, entries, USERS).map(e => e.userId).join(',');
  eq(otherSeen, 'u_other', 'other branch isolated');
});

test('branch admin gets admin tournament role within branch only', () => {
  // Production attaches branchIds server-side (or Storage provides
  // the user list in local mode); mirror that here.
  const modB = Object.assign({}, mod, { branchIds: ['u_mod', 'u_sub', 'u_leaf'] });
  const subB = Object.assign({}, submod, { branchIds: ['u_sub', 'u_leaf'] });
  const leafT = { id: 't_leaf', ownerId: 'u_leaf', visibility: 'private', assignments: [] };
  const otherT = { id: 't_other', ownerId: 'u_other', visibility: 'private', assignments: [] };
  eq(P.tournamentRole(modB, leafT), 'admin', 'branch admin over leaf tournament');
  eq(P.tournamentRole(modB, otherT), null, 'no role over other branch');
  eq(P.tournamentRole(subB, leafT), 'admin');
  eq(P.tournamentRole(admin, otherT), 'admin', 'global admin everywhere');
  ok(P.can('tournament.edit', { tournament: leafT }, modB));
  ok(!P.can('tournament.edit', { tournament: otherT }, modB));
  ok(P.can('tournament.view', { tournament: leafT }, modB), 'branch admin views private branch tournament');
  ok(!P.can('tournament.view', { tournament: otherT }, modB), 'private other-branch hidden');
  const pubT = { id: 't_pub', ownerId: 'u_other', visibility: 'public', assignments: [] };
  ok(P.can('tournament.view', { tournament: pubT }, modB), 'public stays public');
});

test('can(): users.manage, activity.view, global settings stay admin-only', () => {
  ok(P.can('users.manage', {}, mod));
  ok(P.can('users.manage', {}, admin));
  ok(!P.can('users.manage', {}, leaf));
  ok(P.can('activity.view', {}, mod));
  ok(P.can('activity.view', {}, leaf), 'own activity page for any logged-in user');
  ok(!P.can('activity.view', {}, null));
  ok(P.can('settings.global', {}, admin));
  ok(!P.can('settings.global', {}, mod), 'global settings admin-only');
  ok(!P.can('data.export', {}, mod));
  ok(P.can('data.export', {}, admin));
  ok(P.canManageUsers(mod) && !P.canManageUsers(leaf));
});

test('assignments cannot cross branches', () => {
  const modB = Object.assign({}, mod, { branchIds: ['u_mod', 'u_sub', 'u_leaf'] });
  const leafT = { id: 't_leaf', ownerId: 'u_leaf', visibility: 'private', assignments: [] };
  const r1 = P.canManageAssignment(modB, leafT, 'u_other', 'scorer');
  eq(r1.ok, false); eq(r1.reason, 'outside-branch');
  const r2 = P.canManageAssignment(modB, leafT, 'u_sub', 'scorer');
  eq(r2.ok, true, 'branch assignment allowed');
  const r3 = P.canManageAssignment(admin, leafT, 'u_other', 'scorer');
  eq(r3.ok, true, 'admin assigns anyone');
});

test('local-mode Auth enforces branch rules', () => {
  Storage.seedFresh();
  const users0 = Storage.loadUsers();
  const root = users0[0];
  eq(root.role, 'admin');
  eq(root.parentId, null, 'seed admin is root');
  const mkMod = Auth.createUser(root, { username: 'lmod', displayName: 'Local Mod', password: 'modpass1', role: 'moderator' });
  ok(mkMod.ok, 'admin creates moderator locally');
  eq(mkMod.user.parentId, root.id, 'parent recorded');
  const lmod = Storage.loadUsers().filter(u => u.username === 'lmod')[0];
  const bad = Auth.createUser(lmod, { username: 'ladmin', password: 'adminpass', role: 'admin' });
  ok(!bad.ok, 'moderator cannot create admin locally');
  const mkLeaf = Auth.createUser(lmod, { username: 'lleaf', password: 'leafpass', role: 'user' });
  ok(mkLeaf.ok && mkLeaf.user.parentId === lmod.id, 'moderator creates child user');
  const lleaf = Storage.loadUsers().filter(u => u.username === 'lleaf')[0];
  const delAncestor = Auth.deleteUser(lmod, root.id);
  ok(!delAncestor.ok, 'moderator cannot delete ancestor locally');
  const delSelf = Auth.deleteUser(lmod, lmod.id);
  ok(!delSelf.ok, 'no self-delete locally');
  const promo = Auth.updateUser(lmod, lleaf.id, { role: 'admin' });
  ok(!promo.ok, 'moderator cannot promote to admin locally');
  const edit = Auth.updateUser(lmod, lleaf.id, { displayName: 'Leafy' });
  ok(edit.ok && edit.user.displayName === 'Leafy', 'moderator edits descendant locally');
  const del = Auth.deleteUser(lmod, lleaf.id);
  ok(del.ok, 'moderator deletes descendant locally');
  ok(!Storage.loadUsers().some(u => u.id === lleaf.id), 'user gone');
  const demote = Auth.updateUser(root, root.id, { role: 'user' });
  ok(!demote.ok, 'last admin demotion blocked locally');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
