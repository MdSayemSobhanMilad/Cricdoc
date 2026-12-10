/*
 * permissions.js — Central permission helper. EVERY action button in the UI
 * is gated through can(action, resource); buttons the viewer cannot use are
 * hidden (or disabled with a reason), never left broken.
 *
 * PERMISSION MATRIX (hierarchy: Admin > Owner = Co-owner > Co-organizer > Scorer > Viewer > Public)
 *
 * Action              Public  Viewer  Scorer  Co-org  Co-owner  Owner  Admin
 * tournament.view*      ✓       ✓       ✓       ✓       ✓         ✓      ✓    (*private: assignees/owner/admin only)
 * match.view*           ✓       ✓       ✓       ✓       ✓         ✓      ✓
 * tournament.create     –       –       ✓†      ✓†      ✓†        ✓†     ✓    (†any logged-in user; becomes owner)
 * tournament.edit       –       –       –       ✓       ✓         ✓      ✓
 * tournament.settings   –       –       –       ✓       ✓         ✓      ✓
 * team/player.manage    –       –       –       ✓       ✓         ✓      ✓
 * fixtures.generate     –       –       –       ✓       ✓         ✓      ✓
 * match.create          –       –       –       ✓       ✓         ✓      ✓
 * match.edit (pre-live) –       –       –       ✓       ✓         ✓      ✓    (live/completed: admin only)
 * match.delete          –       –       –       ✓       ✓         ✓      ✓    (any status; confirm modal required)
 * score.reset           –       –       –       ✓       ✓         ✓      ✓    (clears score, match back to upcoming)
 * match.score           –       –       ✓       ✓       ✓         ✓      ✓    (scorer = tournament scorer OR match scorer list;
 *                                                                       includes unlimited Undo/Redo while live — locked once completed)
 * match.award           –       –       –       ✓       ✓         ✓      ✓    (override Man of the Match on a completed match)
 * tournament.assign     –       –       –       ✓‡      ✓         ✓      ✓    (‡co-organizers manage non-co-owner roles only;
 *                                                                       granting/changing/removing Co-owner is owner-level)
 * match.assignScorer    –       –       –       ✓       ✓         ✓      ✓
 * tournament.export     –       –       –       ✓       ✓         ✓      ✓
 * tournament.delete     –       –       –       –       ✓         ✓      ✓    (typed-name confirm still required)
 * users.manage          –       –       –       –       –         –      ✓
 * settings.global       –       –       –       –       –         –      ✓
 * activity.view         –       –       –       –       –         –      ✓
 * data.export/import    –       –       –       –       –         –      ✓    (full dataset)
 * data.reset            –       –       –       –       –         –      ✓    (factory reset to fresh seed; type RESET)
 *
 * Co-owner is an assignment role with full owner parity for every
 * tournament-scoped action. The original owner (tournament.ownerId) is
 * NOT an assignment row and can never be targeted by assignment
 * add/remove/change operations (see canManageAssignment). Any assignee
 * may remove their own assignment (leave the tournament).
 *
 * ACCOUNT ROLES & BRANCHES (v9.28.0)
 * Account roles: 'admin' | 'moderator' | 'user'. Every user record
 * carries parentId — the id of the user who created the account
 * (null for the seeded admin and legacy users). A user's BRANCH is
 * the user plus every descendant in the parentId tree.
 * - Admin: global powers (unchanged). Sees/manages all users and
 *   content; global settings and data export/import/reset stay
 *   admin-only.
 * - Moderator: admin powers scoped to their branch. In tournaments
 *   owned by branch members the moderator acts with tournament-admin
 *   rights; private tournaments of other branches stay invisible
 *   (public ones remain publicly readable, as for everyone). User
 *   management covers branch users only: a moderator sees only
 *   branch users, creates users as their children (highest role:
 *   moderator — never admin), and edits/resets/deletes descendants
 *   only — never ancestors, never other branches, never themselves.
 *   A moderator created by a moderator treats the parent as their
 *   branch admin and cannot delete or manage them.
 * - Regular user: unchanged (own content only).
 * Deleting a user re-parents their children to the deleted user's
 * parent, so branches never orphan. The last active admin cannot be
 * deleted, demoted, or deactivated.
 * Activity visibility: admin sees all entries; every other logged-in
 * user sees entries by themselves and their descendants only;
 * entries with unknown actors are admin-only.
 *
 * STANDALONE MATCHES (no tournament; match.standalone carries teams/players):
 * any logged-in user may create one ('match.createStandalone') and becomes
 * its owner. Standalone matches are public (match.view for everyone).
 * Owner = organizer-level for that match (edit pre-live, setup, score,
 * assign scorers, MoM override, delete, reset score); assigned scorers
 * score; admin has full control. match.edit locks once live (admin only),
 * exactly like tournament matches.
 *
 * Resource shapes:
 *   can('tournament.create')                       -> logged-in check
 *   can('tournament.edit', { tournament })         -> tournament-scoped
 *   can('match.score', { match, tournament })      -> match-scoped
 *   can('users.manage')                            -> global/admin
 * The current user defaults to Auth.currentUser(); pass user explicitly in tests.
 */
(function (global) {
  'use strict';

  function isAdmin(user) { return !!user && user.role === 'admin' && user.active; }
  function isModerator(user) { return !!user && user.role === 'moderator' && user.active; }

  var ACCOUNT_ROLES = ['admin', 'moderator', 'user'];
  function normalizeAccountRole(role) {
    return ACCOUNT_ROLES.indexOf(role) !== -1 ? role : 'user';
  }
  function accountRoleLabel(role) {
    if (role === 'admin') return 'Admin';
    if (role === 'moderator') return 'Moderator';
    return 'User';
  }

  /* ---------- branches (parentId tree) ---------- */
  // All ids in user's branch: the user plus every descendant.
  // `users` may be omitted in the browser, where the current user
  // list is read from Storage; the server always passes the full
  // list explicitly (or attaches branchIds to the session user).
  // Cycle-safe: a malformed parentId loop terminates.
  function branchIdsOf(user, users) {
    var ids = {};
    if (!user || !user.id) return ids;
    if (Array.isArray(user.branchIds) && !users) {
      user.branchIds.forEach(function (id) { ids[id] = true; });
      ids[user.id] = true;
      return ids;
    }
    var list = users || (global.Storage && global.Storage.loadUsers ? global.Storage.loadUsers() : null);
    ids[user.id] = true;
    if (!list) return ids;
    var childrenOf = {};
    list.forEach(function (u) {
      if (u && u.parentId) {
        if (!childrenOf[u.parentId]) childrenOf[u.parentId] = [];
        childrenOf[u.parentId].push(u.id);
      }
    });
    var queue = [user.id];
    while (queue.length) {
      var cur = queue.shift();
      (childrenOf[cur] || []).forEach(function (cid) {
        if (!ids[cid]) { ids[cid] = true; queue.push(cid); }
      });
    }
    return ids;
  }
  // Ancestor ids of a user (parent, grandparent, ...), cycle-safe.
  function ancestorIdsOf(user, users) {
    var ids = {};
    if (!user || !user.id) return ids;
    var list = users || (global.Storage && global.Storage.loadUsers ? global.Storage.loadUsers() : null);
    if (!list) return ids;
    var byId = {};
    list.forEach(function (u) { if (u && u.id) byId[u.id] = u; });
    var cur = byId[user.id] || user;
    var guard = 0;
    while (cur && cur.parentId && guard++ < 10000) {
      if (ids[cur.parentId]) break; // cycle
      ids[cur.parentId] = true;
      cur = byId[cur.parentId];
    }
    return ids;
  }
  function isInBranch(actor, targetId, users) {
    if (!actor || !targetId) return false;
    if (isAdmin(actor)) return true;
    return !!branchIdsOf(actor, users)[targetId];
  }
  // Branch-admin: a moderator acting on content owned by a branch
  // member gets tournament-admin rights for that content.
  function isBranchAdmin(user, ownerId) {
    if (!isModerator(user) || !ownerId) return false;
    return !!branchIdsOf(user)[ownerId];
  }

  /* ---------- user management (account-level) ---------- */
  function canManageUsers(actor) { return isAdmin(actor) || isModerator(actor); }
  // Highest role an actor may create/assign: admin -> any;
  // moderator -> moderator or user (never admin).
  function canCreateRole(actor, role) {
    role = normalizeAccountRole(role);
    if (isAdmin(actor)) return true;
    if (isModerator(actor)) return role !== 'admin';
    return false;
  }
  function creatableRoles(actor) {
    if (isAdmin(actor)) return ['user', 'moderator', 'admin'];
    if (isModerator(actor)) return ['user', 'moderator'];
    return [];
  }
  // May actor edit / reset-password / deactivate target?
  // Admin: anyone. Moderator: branch descendants only (never self,
  // never ancestors, never other branches). Nobody manages via this
  // path without an account-management role.
  function canManageUserTarget(actor, target, users) {
    if (!actor || !target) return false;
    if (isAdmin(actor)) return true;
    if (!isModerator(actor)) return false;
    if (actor.id === target.id) return false;
    return !!branchIdsOf(actor, users)[target.id];
  }
  function activeAdminCount(users) {
    return (users || []).filter(function (u) { return u && u.role === 'admin' && u.active; }).length;
  }
  // Deletion adds two guards on top of manageability: never delete
  // your own account, never delete the last active admin.
  function canDeleteUserTarget(actor, target, users) {
    if (!actor || !target) return false;
    if (actor.id === target.id) return false;
    if (!canManageUserTarget(actor, target, users)) return false;
    if (target.role === 'admin' && target.active && activeAdminCount(users) <= 1) return false;
    return true;
  }
  // Role/active changes that would remove the last active admin are
  // refused for everyone (including admins).
  function wouldRemoveLastAdmin(target, fields, users) {
    if (!target || target.role !== 'admin' || !target.active) return false;
    if (activeAdminCount(users) > 1) return false;
    if (fields.role != null && normalizeAccountRole(fields.role) !== 'admin') return true;
    if (fields.active != null && !fields.active) return true;
    return false;
  }
  // Users an actor may see in user-management lists: admin all,
  // moderator branch only, regular users the full directory (they
  // need it for assignment pickers; unchanged legacy behaviour).
  function visibleUsersFor(actor, users) {
    var list = users || [];
    if (!actor) return [];
    if (isModerator(actor)) {
      var branch = branchIdsOf(actor, list);
      return list.filter(function (u) { return !!branch[u.id]; });
    }
    return list.slice();
  }
  // Activity entries an actor may see: admin all; any other
  // logged-in user sees their own + descendants' entries only;
  // unknown-actor entries are admin-only.
  function visibleActivityFor(actor, entries, users) {
    var list = entries || [];
    if (!actor || !actor.active) return [];
    if (isAdmin(actor)) return list.slice();
    var branch = branchIdsOf(actor, users);
    return list.filter(function (e) { return !!(e && e.userId && branch[e.userId]); });
  }

  var ASSIGNMENT_ROLES = ['co-owner', 'co-organizer', 'scorer', 'viewer'];
  function normalizeAssignmentRole(role) {
    return ASSIGNMENT_ROLES.indexOf(role) !== -1 ? role : null;
  }
  function assignmentRoleLabel(role) {
    if (role === 'co-owner') return 'Co-owner';
    if (role === 'co-organizer') return 'Co-organizer';
    if (role === 'scorer') return 'Scorer';
    if (role === 'viewer') return 'Viewer';
    return role ? String(role) : '';
  }
  function isOwnerLevelRole(role) { return role === 'admin' || role === 'owner' || role === 'co-owner'; }
  function isOrganizerRole(role) { return isOwnerLevelRole(role) || role === 'co-organizer'; }

  // Role of a user within a tournament:
  // 'admin'|'owner'|'co-owner'|'co-organizer'|'scorer'|'viewer'|null.
  // Unknown legacy assignment roles normalize to null (no access) rather
  // than crashing or accidentally granting organizer rights.
  function tournamentRole(user, tournament) {
    if (!tournament) return null;
    if (isAdmin(user)) return 'admin';
    if (!user || !user.active) return null;
    // Branch admin: a moderator holds tournament-admin rights over
    // tournaments owned by members of their branch.
    if (isBranchAdmin(user, tournament.ownerId)) return 'admin';
    if (tournament.ownerId === user.id) return 'owner';
    var a = (tournament.assignments || []).filter(function (x) { return x.userId === user.id; })[0];
    return a ? normalizeAssignmentRole(a.role) : null;
  }
  function isOwnerLevel(user, tournament) { return isOwnerLevelRole(tournamentRole(user, tournament)); }

  function canViewTournament(user, tournament) {
    if (!tournament) return false;
    if (tournament.visibility === 'public') return true;
    return !!tournamentRole(user, tournament); // private: owner/assignees/admin
  }

  function isMatchScorer(user, match, tournament) {
    if (!user || !match) return false;
    if ((match.scorers || []).indexOf(user.id) !== -1) return true;
    return tournamentRole(user, tournament) === 'scorer';
  }

  function isStandaloneMatch(match) {
    return !!match && !match.tournamentId && !!match.standalone;
  }
  // Role of a user for a standalone match: 'admin'|'owner'|'scorer'|null
  function standaloneRole(user, match) {
    if (!isStandaloneMatch(match)) return null;
    if (isAdmin(user)) return 'admin';
    if (!user) return null;
    if (isBranchAdmin(user, match.standalone.ownerId)) return 'admin';
    if (match.standalone.ownerId === user.id) return 'owner';
    if ((match.scorers || []).indexOf(user.id) !== -1) return 'scorer';
    return null;
  }

  function can(action, resource, user) {
    if (user === undefined) user = global.Auth ? global.Auth.currentUser() : null;
    resource = resource || {};
    var tournament = resource.tournament || null;
    var match = resource.match || null;
    if (match && !tournament && global.Storage) tournament = global.Storage.getTournament(match.tournamentId);
    var role = tournament ? tournamentRole(user, tournament)
      : (match ? standaloneRole(user, match) : null);
    var organizer = isOrganizerRole(role);
    var ownerLevel = isOwnerLevelRole(role);

    switch (action) {
      case 'tournament.view': return canViewTournament(user, tournament);
      case 'match.view':
        if (isStandaloneMatch(match)) return true; // standalone matches are public
        return tournament ? canViewTournament(user, tournament) : false;
      case 'tournament.create': return !!user && user.active;
      case 'match.createStandalone': return !!user && user.active;
      case 'tournament.edit':
      case 'tournament.settings':
      case 'team.manage':
      case 'player.manage':
      case 'fixtures.generate':
      case 'match.create':
      case 'tournament.assign':
      case 'match.assignScorer':
      case 'tournament.export':
        return organizer;
      case 'tournament.delete':
        // Owner parity: co-owners may delete the tournament too (the UI
        // still requires typing the tournament name to confirm).
        return ownerLevel;
      case 'match.edit':
        if (!match) return organizer;
        if (match.status === 'upcoming') return organizer;
        return role === 'admin'; // locked once live, except admin
      case 'match.delete':
        // Organizers (owner / co-organizer / admin) may delete a match in
        // any state — e.g. removing a wrongly-created or demo match. The UI
        // always requires a confirmation first.
        return organizer;
      case 'score.reset':
        // Clear a match's score and send it back to 'upcoming' (toss/XI kept).
        return organizer;
      case 'match.award':
        // Override the auto-computed Man of the Match on a completed match.
        return organizer;
      case 'match.score':
        if (!match) return false;
        if (organizer) return true;
        return isMatchScorer(user, match, tournament);
      case 'match.setup': // toss / XI / start innings: scorers + organizers, pre-live or live setup steps
        if (!match) return false;
        if (organizer) return true;
        return isMatchScorer(user, match, tournament);
      case 'users.manage':
        // Admins manage everyone; moderators manage their branch
        // (target-level checks in canManageUserTarget).
        return canManageUsers(user);
      case 'activity.view':
        // Any logged-in user may open the activity log; entries are
        // scoped to self + descendants (admin sees all).
        return !!user && !!user.active;
      case 'settings.global':
      case 'data.export':
      case 'data.import':
      case 'data.reset':
        return isAdmin(user);
      default:
        return false;
    }
  }

  /*
   * canManageAssignment(actor, tournament, targetUserId, newRole)
   * newRole null = remove the assignment. Returns {ok:true} or
   * {ok:false, reason} with reason 'tournament-not-found' |
   * 'owner-protected' | 'invalid-role' | 'not-assigned' |
   * 'not-allowed' | 'owner-level-required'.
   *
   * Rules:
   * - The original owner (tournament.ownerId) can never be targeted:
   *   the owner is not an assignment row, so there is nothing to add,
   *   change, or remove — for anyone, including co-owners and admins
   *   (ownership transfer is out of scope).
   * - Any assignee may remove their OWN assignment (leave), whatever
   *   their role.
   * - Otherwise the actor needs tournament.assign (co-organizer+).
   * - Granting, changing to/from, or removing the Co-owner role is
   *   owner-level only (owner / co-owner / admin): a co-organizer
   *   cannot escalate anyone (including themselves) to co-owner or
   *   demote/remove an existing co-owner.
   */
  function canManageAssignment(actor, tournament, targetUserId, newRole) {
    if (!tournament) return { ok: false, reason: 'tournament-not-found' };
    if (targetUserId === tournament.ownerId) return { ok: false, reason: 'owner-protected' };
    if (newRole != null && !normalizeAssignmentRole(newRole)) return { ok: false, reason: 'invalid-role' };
    var existing = (tournament.assignments || []).filter(function (x) { return x.userId === targetUserId; })[0];
    var existingRole = existing ? normalizeAssignmentRole(existing.role) : null;
    if (newRole == null && !existing) return { ok: false, reason: 'not-assigned' };
    // Self-removal (leaving) is always allowed for an assignee.
    if (actor && actor.id === targetUserId && newRole == null && existing) return { ok: true, selfRemoval: true };
    // Branch scope: a moderator may only assign/manage users inside
    // their own branch (they cannot see other branches' users).
    if (isModerator(actor) && !branchIdsOf(actor)[targetUserId]) {
      return { ok: false, reason: 'outside-branch' };
    }
    if (!can('tournament.assign', { tournament: tournament }, actor || null)) {
      return { ok: false, reason: 'not-allowed' };
    }
    if ((existingRole === 'co-owner' || newRole === 'co-owner') && !isOwnerLevel(actor, tournament)) {
      return { ok: false, reason: 'owner-level-required' };
    }
    return { ok: true };
  }

  function visibleTournaments(user, tournaments) {
    return (tournaments || []).filter(function (t) { return canViewTournament(user, t); });
  }

  function roleLabel(user, tournament) {
    var r = tournamentRole(user, tournament);
    if (r === 'admin') {
      return isModerator(user) && !isAdmin(user) ? 'Moderator (branch admin)' : 'Admin';
    }
    if (r === 'owner') return 'Owner (creator)';
    if (r === 'co-owner') return 'Co-owner';
    if (r === 'co-organizer') return 'Co-organizer';
    if (r === 'scorer') return 'Scorer';
    if (r === 'viewer') return 'Viewer';
    return user ? 'Public viewer' : 'Visitor';
  }

  function matchRoleLabel(user, match, tournament) {
    if (isStandaloneMatch(match)) {
      var sr = standaloneRole(user, match);
      if (sr === 'admin') return 'Admin';
      if (sr === 'owner') return 'Owner (standalone)';
      if (sr === 'scorer') return 'Scorer';
      return user ? 'Public viewer' : 'Visitor';
    }
    return roleLabel(user, tournament);
  }

  var api = { can: can, isAdmin: isAdmin, isModerator: isModerator,
    ACCOUNT_ROLES: ACCOUNT_ROLES, normalizeAccountRole: normalizeAccountRole,
    accountRoleLabel: accountRoleLabel, branchIdsOf: branchIdsOf,
    ancestorIdsOf: ancestorIdsOf, isInBranch: isInBranch,
    isBranchAdmin: isBranchAdmin, canManageUsers: canManageUsers,
    canCreateRole: canCreateRole, creatableRoles: creatableRoles,
    canManageUserTarget: canManageUserTarget,
    canDeleteUserTarget: canDeleteUserTarget,
    wouldRemoveLastAdmin: wouldRemoveLastAdmin,
    activeAdminCount: activeAdminCount, visibleUsersFor: visibleUsersFor,
    visibleActivityFor: visibleActivityFor,
    tournamentRole: tournamentRole,
    canViewTournament: canViewTournament, isMatchScorer: isMatchScorer,
    isStandaloneMatch: isStandaloneMatch, standaloneRole: standaloneRole,
    visibleTournaments: visibleTournaments, roleLabel: roleLabel, matchRoleLabel: matchRoleLabel,
    ASSIGNMENT_ROLES: ASSIGNMENT_ROLES, normalizeAssignmentRole: normalizeAssignmentRole,
    assignmentRoleLabel: assignmentRoleLabel, isOwnerLevel: isOwnerLevel,
    isOwnerLevelRole: isOwnerLevelRole, isOrganizerRole: isOrganizerRole,
    canManageAssignment: canManageAssignment };
  global.Permissions = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
