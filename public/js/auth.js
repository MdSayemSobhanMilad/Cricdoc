/*
 * auth.js — Users, login/logout, sessionStorage session.
 *
 * There is NO public sign-up: only an admin creates users. The session is
 * {userId} in sessionStorage under 'cricket_session' (cleared when the tab
 * session ends). Passwords use Storage.hashPassword (demo-grade; see README).
 * Deactivated users cannot log in.
 */
(function (global) {
  'use strict';
  var Storage = global.Storage;

  function getSession() {
    try {
      var raw = sessionStorage.getItem(Storage.KEYS.session);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function setSession(userId) {
    try { sessionStorage.setItem(Storage.KEYS.session, JSON.stringify({ userId: userId })); } catch (e) {}
  }
  function clearSession() { try { sessionStorage.removeItem(Storage.KEYS.session); } catch (e) {} }

  function findUser(userId) {
    return Storage.loadUsers().filter(function (u) { return u.id === userId; })[0] || null;
  }
  function findByUsername(username) {
    var un = String(username || '').trim().toLowerCase();
    return Storage.loadUsers().filter(function (u) { return u.username.toLowerCase() === un; })[0] || null;
  }
  function currentUser() {
    var s = getSession();
    if (!s || !s.userId) return null;
    var u = findUser(s.userId);
    if (!u || !u.active) return null;
    return u;
  }

  function login(username, password) {
    var u = findByUsername(username);
    if (!u) return { ok: false, error: 'User not found.' };
    if (!u.active) return { ok: false, error: 'This account is deactivated. Contact the admin.' };
    if (u.passwordHash !== Storage.hashPassword(password)) return { ok: false, error: 'Incorrect password.' };
    setSession(u.id);
    Storage.logActivity(u.id, 'login', u.username + ' logged in');
    return { ok: true, user: u };
  }
  function logout() {
    var u = currentUser();
    clearSession();
    if (u) Storage.logActivity(u.id, 'logout', u.username + ' logged out');
  }

  /* User management (admin: everyone; moderator: own branch).
   * The same Permissions helpers the server enforces run here so
   * local mode behaves identically. */
  function perms() { return global.Permissions || null; }
  function createUser(actor, data) {
    var P = perms();
    if (!P || !P.canManageUsers(actor)) return { ok: false, error: 'Not allowed.' };
    var role = P.normalizeAccountRole(data.role);
    if (!P.canCreateRole(actor, role)) return { ok: false, error: 'Moderators cannot create admin accounts.' };
    var username = String(data.username || '').trim();
    if (!username) return { ok: false, error: 'Username is required.' };
    if (findByUsername(username)) return { ok: false, error: 'Username already exists.' };
    if (!data.password || String(data.password).length < 6) return { ok: false, error: 'Password must be at least 6 characters.' };
    var user = { id: Storage.uid('u'), username: username,
      displayName: String(data.displayName || username).trim() || username,
      passwordHash: Storage.hashPassword(data.password),
      role: role, parentId: actor ? actor.id : null, active: true, createdAt: Storage.nowISO() };
    var users = Storage.loadUsers(); users.push(user); Storage.saveUsers(users);
    Storage.logActivity(actor && actor.id, 'user.create', 'Created user ' + username);
    return { ok: true, user: user };
  }
  function updateUser(actor, userId, patch) {
    var P = perms();
    if (!P || !P.canManageUsers(actor)) return { ok: false, error: 'Not allowed.' };
    var users = Storage.loadUsers();
    var i = users.findIndex(function (u) { return u.id === userId; });
    if (i === -1) return { ok: false, error: 'User not found.' };
    if (!P.canManageUserTarget(actor, users[i], users)) {
      return { ok: false, error: 'You can only manage users in your own branch.' };
    }
    if (patch.role != null && !P.canCreateRole(actor, patch.role)) {
      return { ok: false, error: 'Moderators cannot grant the admin role.' };
    }
    if (P.wouldRemoveLastAdmin(users[i], patch, users)) {
      return { ok: false, error: 'Cannot demote or deactivate the last active admin.' };
    }
    if (patch.displayName != null) users[i].displayName = String(patch.displayName).trim() || users[i].displayName;
    if (patch.role != null) users[i].role = P.normalizeAccountRole(patch.role);
    if (patch.active != null) users[i].active = !!patch.active;
    Storage.saveUsers(users);
    Storage.logActivity(actor && actor.id, 'user.update', 'Updated user ' + users[i].username);
    return { ok: true, user: users[i] };
  }
  function resetPassword(actor, userId, newPassword) {
    var P = perms();
    // Own-password changes go through changeOwnPassword; resetting
    // someone else's password needs branch manage rights.
    if (!actor || actor.id !== userId) {
      var all = Storage.loadUsers();
      var target = all.filter(function (u) { return u.id === userId; })[0];
      if (!P || !target || !P.canManageUserTarget(actor, target, all)) {
        return { ok: false, error: 'You can only reset passwords for users in your own branch.' };
      }
    }
    if (!newPassword || String(newPassword).length < 6) return { ok: false, error: 'Password must be at least 6 characters.' };
    var users = Storage.loadUsers();
    var i = users.findIndex(function (u) { return u.id === userId; });
    if (i === -1) return { ok: false, error: 'User not found.' };
    users[i].passwordHash = Storage.hashPassword(newPassword);
    Storage.saveUsers(users);
    Storage.logActivity(actor && actor.id, 'user.resetPassword', 'Reset password for ' + users[i].username);
    return { ok: true };
  }
  function deleteUser(actor, userId) {
    var P = perms();
    if (!P || !P.canManageUsers(actor)) return { ok: false, error: 'Not allowed.' };
    var users = Storage.loadUsers();
    var target = users.filter(function (u) { return u.id === userId; })[0];
    if (!target) return { ok: false, error: 'User not found.' };
    if (actor && actor.id === userId) return { ok: false, error: 'You cannot delete your own account.' };
    if (!P.canManageUserTarget(actor, target, users)) {
      return { ok: false, error: 'You can only delete users in your own branch.' };
    }
    if (!P.canDeleteUserTarget(actor, target, users)) {
      return { ok: false, error: 'Cannot delete the last active admin.' };
    }
    // Re-parent children to the deleted user's parent.
    users.forEach(function (u) { if (u.parentId === userId) u.parentId = target.parentId || null; });
    Storage.saveUsers(users.filter(function (u) { return u.id !== userId; }));
    Storage.logActivity(actor && actor.id, 'user.delete', 'Deleted user ' + target.username);
    return { ok: true };
  }
  function changeOwnPassword(user, currentPassword, newPassword) {
    if (!user) return { ok: false, error: 'Not logged in.' };
    if (user.passwordHash !== Storage.hashPassword(currentPassword)) return { ok: false, error: 'Current password is incorrect.' };
    return resetPassword(user, user.id, newPassword);
  }

  global.Auth = { getSession: getSession, currentUser: currentUser, findUser: findUser,
    findByUsername: findByUsername, login: login, logout: logout,
    createUser: createUser, updateUser: updateUser, resetPassword: resetPassword,
    deleteUser: deleteUser, changeOwnPassword: changeOwnPassword };
})(typeof window !== 'undefined' ? window : globalThis);
