/*
 * xiselect.js — Playing-XI selection rules (v9.24.0, FR-SCO-36).
 *
 * Pure module (no DOM): loadable in the browser (window.XiSelect)
 * and in Node (module.exports).
 *
 * The match-setup squad picker lets a scorer tick the whole squad
 * with one "Select all" tap, even when the squad is bigger than
 * the playing-XI size. The selection may exceed the limit while
 * editing, but the match can only start at exactly the limit:
 * assess() reports the over/under counts and startBlockers()
 * turns them into the plain-language reasons the Start card
 * shows ("Dev Strikers: 12 selected, max 11 — remove 1").
 */
(function (global) {
  'use strict';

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

  /*
   * startBlockers(teams, limit, tossDone) -> [string]
   * teams: [{ name, selectedIds }] in display order.
   * Empty array means the XIs are start-ready (toss aside).
   */
  function startBlockers(teams, limit, tossDone) {
    var out = [];
    if (!tossDone) out.push('Record the toss first.');
    (teams || []).forEach(function (t) {
      var a = assess(t.selectedIds, limit);
      if (a.over > 0) {
        out.push(t.name + ': ' + a.count + ' selected, max ' + a.limit +
          ' — remove ' + a.over + ' to start.');
      } else if (a.under > 0) {
        out.push(t.name + ': ' + a.count + ' of ' + a.limit +
          ' selected — pick ' + a.under + ' more.');
      }
    });
    return out;
  }

  // Per-team status line for the picker ("12/11 selected — over by 1").
  function statusText(selectedIds, limit) {
    var a = assess(selectedIds, limit);
    var base = a.count + '/' + a.limit + ' selected';
    if (a.over > 0) return base + ' — over by ' + a.over + ', remove ' + a.over + ' to start';
    if (a.under > 0) return base + ' — pick ' + a.under + ' more';
    return base + ' — ready';
  }

  var api = {
    assess: assess,
    selectAllIds: selectAllIds,
    orderSelection: orderSelection,
    startBlockers: startBlockers,
    statusText: statusText
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.XiSelect = api;
})(typeof window !== 'undefined' ? window : globalThis);
