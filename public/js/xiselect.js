/*
 * xiselect.js — Playing-XI selection rules (v9.24.0 FR-SCO-36,
 * v9.26.0 FR-SCO-37).
 *
 * Pure module (no DOM): loadable in the browser (window.XiSelect)
 * and in Node (module.exports).
 *
 * The match-setup squad picker lets a scorer tick the whole squad
 * with one "Select all" tap, even when the squad is bigger than
 * the playing-XI size. Selection rules (FR-SCO-37):
 *   - OVER the limit: proceeding is hard-blocked — Save and Start
 *     both stay disabled with the counts in plain language.
 *   - UNDER the limit (but at least MIN_START players): the match
 *     may start with fewer players, but only after the scorer
 *     confirms the short XI in a dialog naming the short team(s).
 *   - Fewer than MIN_START players: hard-blocked (a side needs at
 *     least two players to bat).
 * selectionState() derives EVERYTHING from the current selection
 * counts — alert text, Save/Start gating, confirmation need — so
 * the UI can recompute it on every checkbox change. Nothing is
 * latched from a previous save attempt: correcting an over-limit
 * selection clears the alert and re-enables Start immediately.
 */
(function (global) {
  'use strict';

  // A side needs at least two players to start (striker +
  // non-striker when it bats).
  var MIN_START = 2;

  function assess(selectedIds, limit) {
    var count = (selectedIds || []).length;
    var lim = limit == null ? count : limit;
    return {
      count: count,
      limit: lim,
      over: Math.max(0, count - lim),
      under: Math.max(0, lim - count),
      exact: count === lim,
      canStart: count === lim
    };
  }

  // "Select all" = every squad member, in squad order.
  function selectAllIds(squadIds) {
    return (squadIds || []).slice();
  }

  // Keep the previous batting order for players who stay selected;
  // newly ticked players append in tick order.
  function orderSelection(prevOrder, checkedIds) {
    var prev = prevOrder || [], checked = checkedIds || [];
    return prev.filter(function (pid) { return checked.indexOf(pid) !== -1; })
      .concat(checked.filter(function (pid) { return prev.indexOf(pid) === -1; }));
  }

  // Swap a player one step up/down in the batting order. Returns a
  // NEW order array, or null when the move is impossible (unknown
  // player or already at the edge) so callers can skip the save.
  function swapOrder(order, playerId, dir) {
    var list = (order || []).slice();
    var i = list.indexOf(playerId);
    var j = i + (dir < 0 ? -1 : 1);
    if (i === -1 || j < 0 || j >= list.length) return null;
    var tmp = list[i]; list[i] = list[j]; list[j] = tmp;
    return list;
  }

  /*
   * selectionState(teams, limit, tossDone)
   * teams: [{ name, selectedIds }] in display order.
   * Returns the full derived state the setup UI renders from:
   *   teams        per-team assessments (+ name)
   *   anyOver      any team over the limit (hard block)
   *   anyUnder     any team under the limit
   *   hardBlockers reasons Save/Start must stay blocked (toss,
   *                over-limit, fewer than MIN_START)
   *   alertText    "Cannot start yet: ..." or '' when clear —
   *                always derived from the CURRENT counts
   *   canSave      Save enabled (no team over the limit)
   *   canStart     Start may proceed (toss done, nothing hard-
   *                blocking); short XIs still need confirmation
   *   needsConfirm canStart && anyUnder — ask before starting
   *   shortTeams   [{name, count, limit, under}] for the dialog
   */
  function selectionState(teams, limit, tossDone) {
    var assessed = (teams || []).map(function (t) {
      var a = assess(t.selectedIds, limit);
      a.name = t.name;
      return a;
    });
    var hardBlockers = [];
    if (!tossDone) hardBlockers.push('Record the toss first.');
    assessed.forEach(function (a) {
      if (a.over > 0) {
        hardBlockers.push(a.name + ': ' + a.count + ' selected, max ' + a.limit +
          ' — remove ' + a.over + ' to start.');
      } else if (a.count < MIN_START) {
        hardBlockers.push(a.name + ': only ' + a.count + ' selected — at least ' +
          MIN_START + ' players are needed to start.');
      }
    });
    var anyOver = assessed.some(function (a) { return a.over > 0; });
    var shortTeams = assessed.filter(function (a) { return a.under > 0 && a.count >= MIN_START; })
      .map(function (a) { return { name: a.name, count: a.count, limit: a.limit, under: a.under }; });
    var anyUnder = assessed.some(function (a) { return a.under > 0; });
    var canStart = hardBlockers.length === 0;
    return {
      teams: assessed,
      anyOver: anyOver,
      anyUnder: anyUnder,
      hardBlockers: hardBlockers,
      alertText: hardBlockers.length ? 'Cannot start yet: ' + hardBlockers.join(' ') : '',
      canSave: !anyOver,
      canStart: canStart,
      needsConfirm: canStart && shortTeams.length > 0,
      shortTeams: shortTeams
    };
  }

  // Plain-language lines for the short-XI confirmation dialog.
  function shortConfirmLines(state) {
    return ((state && state.shortTeams) || []).map(function (t) {
      return t.name + ': ' + t.count + ' of ' + t.limit + ' selected — playing with ' +
        t.under + ' fewer player' + (t.under === 1 ? '' : 's') + ' than a full XI.';
    });
  }

  /*
   * startBlockers(teams, limit, tossDone) -> [string]
   * Hard blockers only (toss, over-limit, too few to bat). A short
   * XI is no longer a blocker — it needs confirmation instead
   * (selectionState().needsConfirm). Empty means Start may proceed.
   */
  function startBlockers(teams, limit, tossDone) {
    return selectionState(teams, limit, tossDone).hardBlockers;
  }

  // Per-team status line for the picker ("12/11 selected — over by 1").
  function statusText(selectedIds, limit) {
    var a = assess(selectedIds, limit);
    var base = a.count + '/' + a.limit + ' selected';
    if (a.over > 0) return base + ' — over by ' + a.over + ', remove ' + a.over + ' to start';
    if (a.count < MIN_START) return base + ' — at least ' + MIN_START + ' players are needed to start';
    if (a.under > 0) return base + ' — ' + a.under + ' short of a full XI (starting will ask to confirm)';
    return base + ' — ready';
  }

  var api = {
    MIN_START: MIN_START,
    assess: assess,
    selectAllIds: selectAllIds,
    orderSelection: orderSelection,
    swapOrder: swapOrder,
    selectionState: selectionState,
    shortConfirmLines: shortConfirmLines,
    startBlockers: startBlockers,
    statusText: statusText
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.XiSelect = api;
})(typeof window !== 'undefined' ? window : globalThis);
