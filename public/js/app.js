/*
 * app.js — Hash router + all views + UI wiring.
 *
 * Permission rule: every action button is rendered only when
 * Permissions.can(action, resource) allows it (see permissions.js matrix).
 * Write handlers re-check can() before mutating, so hiding a button is
 * never the only line of defence.
 *
 * Data access goes through the Backend facades (js/backend.js):
 * Storage/Auth below are Backend.storage/Backend.auth. Reads are
 * synchronous (localStorage in local mode, an in-memory cache in
 * server mode); mutations return promises and handlers await them.
 *
 * Live updates: in local mode, public scorecards re-render on the
 * `storage` event (other tabs) and poll every 2s as a fallback. In
 * server mode the backend polls /api/changes and calls back into
 * handleRemoteChange(). Scoring persists each ball immediately.
 */
(function () {
  'use strict';
  var Backend = window.Backend;
  var Storage = Backend.storage, Auth = Backend.auth, Permissions = window.Permissions,
      Settings = window.Settings, Scoring = window.Scoring, Points = window.Points,
      Hub = window.Hub, TeamColors = window.TeamColors, ScorerPad = window.ScorerPad, I18n = window.I18n,
      Stats = window.Stats, Career = window.Career, PlayerCompare = window.PlayerCompare,
      ScrollKeeper = window.ScrollKeeper, Pdf = window.Pdf;
  var can = Permissions.can;
  // Language (FR-UI-11): per-device Bangla/English preference.
  // Stored names (teams/players/tournaments) are never translated.
  function langStorage() { try { return window.localStorage; } catch (e) { return null; } }
  var lang = I18n ? I18n.loadLang(langStorage()) : 'en';
  function T(key, vars) { return I18n ? I18n.t(lang, key, vars) : key; }
  function ic(name, opts) { return Icons.icon(name, opts); }
  function num(v) { return I18n ? I18n.digits(v, lang) : String(v == null ? '' : v); }
  function applyLangAttrs() {
    if (!I18n) return;
    var a = I18n.htmlAttrs(lang);
    document.documentElement.lang = a.lang;
    document.documentElement.dir = a.dir;
    document.title = a.title;
    var nav = $('#main-nav');
    if (nav) nav.setAttribute('aria-label', T('nav.main'));
  }
  var renderToken = 0;          // guards async score loads against stale renders
  var pendingRemoteRender = false; // a remote update arrived while a modal was open
  // Commentary filter (FR-SCO-46…48, v9.43.0): per-innings view
  // state kept across live re-renders, keyed by match + innings.
  // commentaryRenderers[key] rebuilds that innings' filter bar +
  // feed in place, so changing a filter never re-renders (or
  // scrolls) the whole page; a full re-render re-registers the
  // renderer with fresh state and the same chosen filter.
  var commentaryFilters = {};
  var commentaryRenderers = {};

  /* ---------- small helpers ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function user() { return Auth.currentUser(); }
  function fmtDate(d) { return d ? esc(d) : '—'; }
  // Fixture scheduling (v9.18.0): date + optional start time + venue.
  function schedTime(m) { return Scheduling.formatTime(m); }
  function schedLabel(m) { return I18n ? I18n.scheduleLabel(lang, m, Scheduling) : Scheduling.scheduleLabel(m); }
  function schedWhen(m) {
    var d = Scheduling.dateOf(m);
    if (!d) return T('common.dateTbc');
    return (I18n ? esc(I18n.formatDateLabel(lang, d)) : fmtDate(d)) + (schedTime(m) ? ' · ' + esc(num(schedTime(m))) : ' · ' + T('common.timeTbc'));
  }
  function countdownText(m) {
    var cd = Scheduling.scheduleStatus(m);
    return I18n ? I18n.countdownLabel(lang, cd, m, Scheduling) : cd.label;
  }
  function fmtTime(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    return isNaN(d) ? esc(iso) : d.toLocaleString();
  }
  function userName(userId) {
    if (!userId) return '—';
    var u = Auth.findUser(userId);
    if (u) return u.displayName;
    return Backend.userNameHint(userId) || userId;
  }
  // Shared failure handling for awaited mutations: a 409 means someone
  // else saved first (cache already refreshed) — ask for a redo.
  function saveFailed(res) {
    if (res && res.conflict) {
      toast('Updated by someone else — refreshed. Please redo your change.', 'error');
      render();
      return true;
    }
    if (res && res.ok === false) {
      toast(res.error || res.reason || 'Not allowed.', 'error');
      return true;
    }
    return false;
  }
  function updateModeBadge() {
    var el = $('#mode-badge');
    if (el) el.textContent = Backend.isServer() ? Backend.modeLabel() : T('app.modeLocal');
    var foot = $('#footer-note');
    if (foot) {
      foot.textContent = Backend.isServer()
        ? T('app.footerServer')
        : Backend.isUnsetup()
          ? T('app.footerUnsetup')
          : T('app.footerLocal');
    }
  }
  function teamName(t, teamId) {
    if (!teamId) return T('common.tbd');
    var team = (t.teams || []).filter(function (x) { return x.id === teamId; })[0];
    return team ? team.name : T('common.unknownTeam');
  }
  function playerName(t, playerId) {
    var p = (t.players || []).filter(function (x) { return x.id === playerId; })[0];
    return p ? p.name : (playerId || '—');
  }
  function playerNamesMap(t) {
    var map = {}; (t.players || []).forEach(function (p) { map[p.id] = p.name; }); return map;
  }
  function matchTitle(t, m) {
    if (m.teamAId && m.teamBId) return teamName(t, m.teamAId) + ' vs ' + teamName(t, m.teamBId);
    return m.label || T('common.tbd') + ' ' + T('common.vs').toLowerCase() + ' ' + T('common.tbd');
  }
  function playerRole(t, playerId) {
    var p = (t.players || []).filter(function (x) { return x.id === playerId; })[0];
    return p ? (p.role || '') : '';
  }
  function teamNamesMap(t) {
    var map = {}; (t.teams || []).forEach(function (x) { map[x.id] = x.name; }); return map;
  }
  function effSettings(t, m) { return Settings.effective(Storage.loadSettings(), t, m || null); }
  // Match context: tournament matches read teams/players from their
  // tournament; standalone matches (tournamentId null) carry their own.
  // tLike() returns the tournament, or a tournament-shaped view of the
  // standalone data so every existing helper (teamName, playerName,
  // effSettings, statsCtx, PDF model) works unchanged. Never save a
  // tLike object — mutate the match (standalone) or real tournament.
  function ctxOf(m) { return Storage.resolveMatchContext(m); }
  function tLike(m) {
    var ctx = ctxOf(m);
    if (ctx.tournament) return ctx.tournament;
    return { id: null, name: 'Standalone match', format: 'Custom', visibility: 'public',
      status: 'ongoing', ownerId: ctx.ownerId, settings: {}, teams: ctx.teams,
      players: ctx.players, assignments: [], startDate: '', endDate: '' };
  }
  function statsCtx(t, m) {
    return { settings: effSettings(t, m), playerNames: playerNamesMap(t), teamNames: teamNamesMap(t) };
  }
  function resolved(t, m) { return Settings.resolveSettings(Storage.loadSettings(), t, m || null); }
  function matchesOf(tournamentId) {
    return Scheduling.sortedMatches(Storage.loadMatches().filter(function (m) { return m.tournamentId === tournamentId; }));
  }
  function statusBadge(status) {
    return '<span class="badge badge-' + esc(status) + '">' + esc(I18n ? I18n.statusLabel(lang, status) : status) + '</span>';
  }
  function ballTypeIcon(bt) { return ic('ball', { size: 13, color: bt === 'red' ? '#C62828' : bt === 'pink' ? '#EC407A' : '#FAFAFA', label: (bt || 'white') + ' ball' }); }

  function toast(msg, type) {
    var root = $('#toast-root');
    var el = document.createElement('div');
    el.className = 'toast' + (type === 'error' ? ' toast-error' : '');
    el.textContent = msg;
    root.appendChild(el);
    setTimeout(function () { el.remove(); }, 4200);
  }
  function openModal(html) {
    $('#modal-root').innerHTML = '<div class="modal-backdrop" id="modal-backdrop"><div class="modal" role="dialog" aria-modal="true">' + html + '</div></div>';
    $('#modal-backdrop').addEventListener('click', function (e) { if (e.target.id === 'modal-backdrop') closeModal(); });
  }
  function closeModal() {
    $('#modal-root').innerHTML = '';
    if (pendingRemoteRender) { pendingRemoteRender = false; render(); }
  }
  // FLIP row-swap animation (FR-SCO-39): swap two sibling rows in
  // the DOM, then animate each from its old offset to its new one
  // (~200ms). Reduced-motion users and browsers without WAAPI get
  // the instant swap. Order state itself is unchanged by this.
  function flipSwapRows(a, b) {
    var parent = a.parentNode;
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var aTop = a.getBoundingClientRect().top, bTop = b.getBoundingClientRect().top;
    if (a.nextSibling === b) parent.insertBefore(b, a); else parent.insertBefore(a, b);
    if (reduce || !a.animate) return;
    var aNew = a.getBoundingClientRect().top, bNew = b.getBoundingClientRect().top;
    a.animate([{ transform: 'translateY(' + (aTop - aNew) + 'px)' }, { transform: 'translateY(0)' }],
      { duration: 200, easing: 'ease-out' });
    b.animate([{ transform: 'translateY(' + (bTop - bNew) + 'px)' }, { transform: 'translateY(0)' }],
      { duration: 200, easing: 'ease-out' });
  }
  function confirmModal(title, message, okLabel, onOk) {
    openModal('<h3>' + esc(title) + '</h3><p>' + esc(message) + '</p>' +
      '<div class="row" style="justify-content:flex-end;margin-top:1rem">' +
      '<button class="btn" id="cm-cancel">Cancel</button>' +
      '<button class="btn btn-danger" id="cm-ok">' + esc(okLabel || 'Confirm') + '</button></div>');
    $('#cm-cancel').onclick = closeModal;
    $('#cm-ok').onclick = function () { closeModal(); onOk(); };
  }
  // Stronger confirmation for irreversible deletes: the confirm button stays
  // disabled until the user types `expected` exactly.
  function typedConfirmModal(title, message, expected, okLabel, onOk) {
    openModal('<h3>' + esc(title) + '</h3><p>' + esc(message) + '</p>' +
      '<label for="tc-input">Type <strong>' + esc(expected) + '</strong> to confirm</label>' +
      '<input type="text" id="tc-input" autocomplete="off">' +
      '<div class="row" style="justify-content:flex-end;margin-top:1rem">' +
      '<button class="btn" id="tc-cancel">Cancel</button>' +
      '<button class="btn btn-danger" id="tc-ok" disabled>' + esc(okLabel || 'Delete') + '</button></div>');
    var input = $('#tc-input'), okBtn = $('#tc-ok');
    input.addEventListener('input', function () { okBtn.disabled = input.value.trim() !== expected; });
    $('#tc-cancel').onclick = closeModal;
    okBtn.onclick = function () { if (input.value.trim() !== expected) return; closeModal(); onOk(); };
    try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
  }

  /* ---------- destructive-action flows (shared by every delete/reset button) ---------- */
  function deleteTournamentFlow(t) {
    var ms = matchesOf(t.id);
    var scoreCount = ms.filter(function (m) { return Storage.hasScore(m.id); }).length;
    typedConfirmModal('Delete tournament?',
      'This permanently deletes "' + t.name + '", its ' + ms.length + ' match(es), and ' +
      scoreCount + ' score record(s). This cannot be undone.',
      t.name, 'Delete tournament', async function () {
        if (!can('tournament.delete', { tournament: t })) return toast('Not allowed.', 'error');
        var res = await Storage.deleteTournamentAs(t.id, user());
        if (!res.ok) return toast('Not allowed.', 'error');
        Storage.logActivity(user().id, 'tournament.delete', t.name + ' (' + ms.length + ' matches)');
        toast('Tournament deleted.'); navigate('#/tournaments'); render();
      });
  }
  function deleteMatchFlow(t, m, after) {
    var warning = m.status === 'live'
      ? 'Delete "' + matchTitle(t, m) + '"? This match is LIVE — its in-progress score will be permanently removed. This cannot be undone.'
      : 'Delete "' + matchTitle(t, m) + '"? Its score data will be removed' +
        (Storage.isStandalone(m) ? '.' : ' and the points table updated.') + ' This cannot be undone.';
    confirmModal('Delete match?', warning,
      'Delete match', async function () {
        if (!can('match.delete', { match: m, tournament: t })) return toast('Not allowed.', 'error');
        var res = await Storage.deleteMatch(m.id);
        if (saveFailed(res)) return;
        Storage.logActivity(user().id, 'match.delete', matchTitle(t, m));
        toast('Match deleted.'); if (after) after(); else render();
      });
  }
  function resetScoreFlow(t, m, after) {
    confirmModal('Reset score?',
      'Clear all scoring for "' + matchTitle(t, m) + '"? The match returns to upcoming — toss and playing XIs are kept, any result is removed. This cannot be undone.',
      'Reset score', async function () {
        if (!can('score.reset', { match: m, tournament: t })) return toast('Not allowed.', 'error');
        var res = await Storage.resetScoreAs(m.id, user());
        if (!res.ok) return toast('Not allowed.', 'error');
        Storage.logActivity(user().id, 'score.reset', matchTitle(t, m));
        toast('Score reset — match is upcoming again.'); if (after) after(); else render();
      });
  }
  function downloadJSON(filename, obj) {
    var blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 400);
  }

  /* ---------- PDF scorecard download ---------- */
  // Builds the plain model pdf.js renders, from the current derived
  // scorecard state (replayed innings), then downloads the generated
  // PDF directly — no print dialog. Works live and completed, for
  // every viewer (read-only action, like Print was).
  function buildScorecardPdfModel(t, m) {
    var score = Storage.loadScore(m.id);
    var innings = [];
    var names = playerNamesMap(t);
    var wormSeries = [];
    if (score && score.innings) {
      score.innings.forEach(function (inn) {
        var state = replayInnings(t, m, inn);
        var batCard = Scoring.battingCard(state);
        var didNotBat = (state.config.battingOrder || []).filter(function (pid) {
          return !batCard.some(function (b) { return b.playerId === pid; });
        }).map(function (pid) { return playerName(t, pid); });
        var bowlTeamId = inn.battingTeamId === m.teamAId ? m.teamBId : m.teamAId;
        var isSO = Scoring.isSuperOverInnings(inn);
        var series = Charts.overSeries(state);
        var wagon = WagonWheel.wagonData(state);
        wagon.byBatter.forEach(function (b) { b.name = playerName(t, b.playerId); });
        innings.push({ battingTeamName: teamName(t, inn.battingTeamId),
          battingTeamColor: teamColor(t, inn.battingTeamId),
          bowlingTeamColor: teamColor(t, bowlTeamId),
          superOver: isSO, superOverRound: inn.superOverRound || null,
          summary: Scoring.summary(state), battingCard: batCard,
          bowlingCard: Scoring.bowlingCard(state), didNotBat: didNotBat,
          partnerships: Partnerships.computePartnerships(state, names),
          bowlingSpells: BowlingSpells.analyseInnings(state, names),
          milestones: Milestones.computeInningsMilestones(state, names, { teamName: teamName(t, inn.battingTeamId) }).events,
          manhattan: series,
          wagon: wagon,
          commentary: Commentary.commentaryEntries(state, names, { teamName: teamName(t, inn.battingTeamId), teamNames: teamNamesMap(t) }) });
        if (!isSO) {
          var pts = [{ x: 0, y: 0 }];
          series.overs.forEach(function (o) { pts.push({ x: o.cumulativeLegalBalls / 6, y: o.cumulativeRuns }); });
          wormSeries.push({ name: teamName(t, inn.battingTeamId), color: teamColor(t, inn.battingTeamId),
            points: pts, wickets: series.wicketFalls.map(function (w) { return { x: w.oversFloat, y: w.cumulativeRuns }; }) });
        }
      });
    }
    var wormTarget = null;
    if (score && score.innings && score.innings[1]) {
      var s2 = Scoring.summary(replayInnings(t, m, score.innings[1]));
      wormTarget = s2.target != null ? s2.target : null;
    }
    var mvpRows = null;
    if (score) {
      var impact = Stats.computeMatchImpact(m, score, statsCtx(t, m));
      // Ranked entries carry flat batting/bowling/... fields (no
      // `points` object) — map via the tested pdf.js helper.
      mvpRows = Pdf.mvpRowsFromRanked(impact.ranked, function (tid) { return teamName(t, tid); }, 12);
    }
    var mom = null;
    if (m.result && m.result.mom) {
      var pl = (t.players || []).filter(function (p) { return p.id === m.result.mom.playerId; })[0];
      mom = { name: playerName(t, m.result.mom.playerId),
        teamName: pl ? teamName(t, pl.teamId) : null,
        points: m.result.mom.points, auto: m.result.mom.auto };
    }
    var xis = null;
    if (m.teamAId && m.teamBId && m.playingXI && (m.playingXI[m.teamAId] || m.playingXI[m.teamBId])) {
      xis = [m.teamAId, m.teamBId].map(function (tid) {
        var sub = (typeof ImpactPlayer !== 'undefined' && score) ? ImpactPlayer.subForTeam(score, tid) : null;
        var named = (typeof ImpactPlayer !== 'undefined') ? ImpactPlayer.namedFor(m, tid) : null;
        return { teamName: teamName(t, tid), color: teamColor(t, tid),
          players: (m.playingXI[tid] || []).map(function (pid) { return playerName(t, pid); }),
          impact: sub
            ? { name: playerName(t, sub.inId), replacedName: playerName(t, sub.outId), used: true }
            : (named ? { name: playerName(t, named), replacedName: null, used: false } : null) };
      });
    }
    return Pdf.assembleScorecardModel({
      tournamentName: t.name, matchTitle: matchTitle(t, m),
      teamAName: teamName(t, m.teamAId), teamBName: teamName(t, m.teamBId),
      teamAColor: teamColor(t, m.teamAId), teamBColor: teamColor(t, m.teamBId),
      venue: m.venue || '', date: (m.date || '') + (schedTime(m) ? ' · ' + schedTime(m) : ''), status: m.status,
      resultText: m.result ? m.result.text : null, mom: mom,
      innings: innings, playingXIs: xis, playerNames: names,
      worm: wormSeries.length ? { series: wormSeries, target: wormTarget } : null,
      mvpRows: mvpRows,
      generatedAt: new Date()
    });
  }
  async function downloadScorecardPdf(t, m) {
    try {
      if (!Pdf) throw new Error('PDF module unavailable');
      await Storage.ensureScore(m.id); // server mode: completed scorecards load on demand
      var model = buildScorecardPdfModel(t, Storage.getMatch(m.id) || m);
      var bytes = Pdf.buildScorecardPdf(model);
      var blob = new Blob([bytes], { type: 'application/pdf' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = Pdf.scorecardFilename(model);
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 400);
      toast('PDF scorecard downloaded.');
    } catch (e) {
      // Genuine unexpected failure only: keep the print fallback,
      // but leave a diagnosable trace in the console.
      if (typeof console !== 'undefined' && console.error) {
        console.error('CricMan: PDF scorecard generation failed for match ' + (m && m.id), e);
      }
      toast('Could not generate PDF — try Print instead.', 'error');
    }
  }

  /* ---------- Tournament summary PDF download (FR-PDF-11…13) ---------- */
  // The Awards tab passes its already-loaded matches and scores;
  // the summary model derives everything from them locally.
  function downloadTournamentSummaryPdf(t, matches, scores) {
    try {
      if (!Pdf || typeof TournamentSummary === 'undefined') throw new Error('Summary PDF module unavailable');
      var model = TournamentSummary.buildSummaryModel(t, matches, scores || {},
        { globalSettings: Storage.loadSettings(), settings: effSettings(t, null), generatedAt: new Date() });
      var bytes = Pdf.buildTournamentSummaryPdf(model);
      var blob = new Blob([bytes], { type: 'application/pdf' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = Pdf.tournamentSummaryFilename(model);
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 400);
      toast(T('summary.downloaded'));
    } catch (e) {
      if (typeof console !== 'undefined' && console.error) {
        console.error('CricMan: tournament summary PDF generation failed for tournament ' + (t && t.id), e);
      }
      toast(T('summary.failed'), 'error');
    }
  }

  /* ---------- scoring state helpers ---------- */
  function inningsConfig(t, m, innMeta) {
    return Scoring.configForInnings(innMeta, effSettings(t, m), playerNamesMap(t));
  }
  // Display title for an innings entry: regulation innings are numbered,
  // super-over parts are labelled by round ("Super over 1 — Team A").
  function inningsTitle(t, innMeta, index) {
    if (Scoring.isSuperOverInnings(innMeta)) {
      return 'Super over ' + (innMeta.superOverRound || 1) + ' — ' + teamName(t, innMeta.battingTeamId);
    }
    return T('match.innings') + ' ' + num(index + 1);
  }
  function replayInnings(t, m, innMeta) {
    var state = Scoring.replay(inningsConfig(t, m, innMeta), innMeta.balls || []);
    if (innMeta.endedManually) { state.inningsEnded = true; state.endReason = 'declared'; state.pendingBatterEnd = null; state.pendingBowler = false; }
    return state;
  }
  // Regulation innings only — result.innings feeds points/NRR, and
  // super-over runs must never enter NRR.
  function inningsSummaries(t, m, score) {
    var reg = (score.innings || []).filter(function (inn) { return !Scoring.isSuperOverInnings(inn); });
    var sums = reg.map(function (inn) {
      var s = Scoring.summary(replayInnings(t, m, inn));
      return { teamId: inn.battingTeamId, runs: s.runs, wickets: s.wickets,
        legalBalls: s.legalBalls, allOut: s.allOut, oversQuota: s.oversQuota };
    });
    // Rain revisions (FR-SCO-31/32): record the chase target and, for
    // NRR, credit Team 1 with the par score over the revised quota
    // (points.js prefers nrrRuns/nrrOversQuota when present). The
    // real runs stay in `runs` for display and head-to-head.
    if (sums.length >= 2 && reg[1].target != null) {
      sums[1].target = reg[1].target;
      if (reg[1].revisedTarget) {
        sums[1].revisedTarget = true;
        sums[0].nrrRuns = reg[1].target - 1;
        sums[0].nrrOversQuota = sums[1].oversQuota;
      }
    }
    return sums;
  }
  function superOverSummaries(t, m, score) {
    return (score.innings || []).filter(function (inn) { return Scoring.isSuperOverInnings(inn); })
      .map(function (inn) {
        var s = Scoring.summary(replayInnings(t, m, inn));
        return { teamId: inn.battingTeamId, teamName: teamName(t, inn.battingTeamId),
          runs: s.runs, wickets: s.wickets, legalBalls: s.legalBalls,
          round: inn.superOverRound || 1, part: inn.superOverPart || 1, ended: s.inningsEnded };
      });
  }
  function superOverOutcome(t, m, score) {
    return Scoring.computeSuperOverOutcome(superOverSummaries(t, m, score));
  }
  // Pure result computation (no persistence): Storage.finishMatch
  // persists score+match, recomputing via this callback against fresh
  // state if another scorer saved first in server mode.
  function computeFinalResult(t, m, score) {
    var sums = inningsSummaries(t, m, score);
    var result;
    if (sums.length >= 2) {
      var st1 = replayInnings(t, m, score.innings[0]);
      var st2 = replayInnings(t, m, score.innings[1]);
      result = Scoring.computeResult(Scoring.summary(st1), Scoring.summary(st2), {
        team1Id: score.innings[0].battingTeamId, team2Id: score.innings[1].battingTeamId,
        team1Name: teamName(t, score.innings[0].battingTeamId),
        team2Name: teamName(t, score.innings[1].battingTeamId),
        maxWickets: Scoring.maxWicketsOf(st2),
        target: score.innings[1].target == null ? null : score.innings[1].target,
        revised: !!score.innings[1].revisedTarget
      });
      if (score.innings[1].revisedTarget) {
        result.revisedTarget = score.innings[1].revisedTarget;
      }
    } else {
      result = { type: 'nr', winnerTeamId: null, text: 'No result' };
    }
    // Tied match decided by a super over: the super-over winner wins
    // the match. Regulation innings stay in result.innings (NRR basis);
    // super-over detail is recorded separately and never feeds stats.
    if (result.type === 'tie') {
      var so = superOverOutcome(t, m, score);
      if (so.decided) {
        var winRound = so.rounds.filter(function (r) { return r.round === so.winningRound; })[0];
        var wSum = winRound.first.teamId === so.winnerTeamId ? winRound.first : winRound.second;
        var lSum = winRound.first.teamId === so.winnerTeamId ? winRound.second : winRound.first;
        result = { type: 'win', winnerTeamId: so.winnerTeamId, loserTeamId: so.loserTeamId,
          marginType: 'superOver', margin: so.marginRuns,
          text: teamName(t, so.winnerTeamId) + ' won the super over ' + wSum.runs + '–' + lSum.runs +
            ' (match tied ' + sums[0].runs + '–' + sums[1].runs + ')',
          superOver: { rounds: so.rounds, winningRound: so.winningRound,
            winnerTeamId: so.winnerTeamId, marginRuns: so.marginRuns } };
      } else if (so.rounds.length) {
        result.superOver = { rounds: so.rounds, decided: false };
        result.text = 'Match tied (super over unfinished)';
      }
    }
    result.innings = sums;
    m.result = result; // attachMoM needs the winner for the team bonus
    attachMoM(t, m, score, result);
    return result;
  }
  function computeNoResult(t, m, score) {
    var result = { type: 'nr', winnerTeamId: null, text: 'No result', innings: inningsSummaries(t, m, score) };
    m.result = result;
    attachMoM(t, m, score, result);
    return result;
  }

  // Compute Man of the Match from the impact-points formula (stats.js)
  // and store it on the result. m.result must already be set so the
  // winning-team bonus can apply. No balls bowled -> no MoM (null).
  function attachMoM(t, m, score, result) {
    var impact = Stats.computeMatchImpact(m, score, statsCtx(t, m));
    if (impact.mom) {
      result.mom = { playerId: impact.mom.playerId, points: impact.mom.points,
        breakdown: impact.mom.breakdown, auto: true };
    }
    return impact;
  }

  function momCardHTML(t, m) {
    if (!m.result || !m.result.mom) return '';
    var mom = m.result.mom;
    var score = Storage.loadScore(m.id);
    var impact = score ? Stats.computeMatchImpact(m, score, statsCtx(t, m)) : null;
    var entry = impact ? impact.ranked.filter(function (r) { return r.playerId === mom.playerId; })[0] : null;
    var pts = entry ? entry.total : mom.points;
    var detail = entry ? entry.detail : ((mom.breakdown && mom.breakdown.detail) || []);
    var teamId = entry ? entry.teamId : null;
    var html = '<div class="card"><h2>' + ic('trophy') + 'Man of the Match</h2>' +
      '<p>' + playerAvatarFor(t, mom.playerId, null, 'lg') + '<strong>' + esc(playerName(t, mom.playerId)) + '</strong>' +
      (teamId ? ' (' + esc(teamName(t, teamId)) + ')' : '') + ' — ' + pts + ' pts ' +
      '<span class="badge">' + (mom.auto === false ? 'organizer pick' : 'auto pick') + '</span></p>' +
      (detail.length ? '<p class="small">' + detail.map(esc).join(' · ') + '</p>' : '');
    if (impact && impact.ranked.length) {
      html += '<h3>Top impact</h3><div class="table-wrap"><table><thead><tr><th>Player</th><th>Team</th>' +
        '<th class="num">Bat</th><th class="num">Bowl</th><th class="num">Field</th><th class="num">Bonus</th><th class="num">Total</th></tr></thead><tbody>' +
        impact.ranked.slice(0, 3).map(function (r) {
          return '<tr' + (r.playerId === mom.playerId ? ' class="striker-row"' : '') + '><td>' + playerAvatarFor(t, r.playerId, r.name, 'sm') + esc(r.name) + '</td>' +
            '<td>' + esc(r.teamName || '—') + '</td><td class="num">' + r.batting + '</td><td class="num">' + r.bowling + '</td>' +
            '<td class="num">' + r.fielding + '</td><td class="num">' + r.bonus + '</td><td class="num"><strong>' + r.total + '</strong></td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    if (can('match.award', { match: m, tournament: t })) {
      var xiPlayers = [];
      [m.teamAId, m.teamBId].forEach(function (tid) {
        ((m.playingXI || {})[tid] || []).forEach(function (pid) { xiPlayers.push(pid); });
      });
      if (xiPlayers.length) {
        html += '<div class="no-print" style="margin-top:.8rem"><label for="mom-override">Override Man of the Match</label>' +
          '<div class="row"><select id="mom-override" style="width:auto;flex:1">' +
          xiPlayers.map(function (pid) {
            return '<option value="' + pid + '"' + (pid === mom.playerId ? ' selected' : '') + '>' + esc(playerName(t, pid)) + '</option>';
          }).join('') + '</select>' +
          '<button class="btn btn-sm btn-primary" type="button" id="btn-mom-set">Set MoM</button>' +
          (mom.auto === false ? '<button class="btn btn-sm" type="button" id="btn-mom-auto">Restore auto pick</button>' : '') +
          '</div><p class="small muted">Points shown are the computed impact points; overriding changes the award recipient only.</p></div>';
      }
    }
    return html + '</div>';
  }

  function wireMoMCard(t, m) {
    var setBtn = $('#btn-mom-set');
    if (setBtn) setBtn.onclick = async function () {
      if (!can('match.award', { match: m, tournament: t })) return toast('Not allowed.', 'error');
      var pid = $('#mom-override').value;
      var m2 = Storage.getMatch(m.id);
      var score = Storage.loadScore(m.id);
      var impact = score ? Stats.computeMatchImpact(m2, score, statsCtx(t, m2)) : null;
      var e = impact ? impact.ranked.filter(function (r) { return r.playerId === pid; })[0] : null;
      m2.result.mom = { playerId: pid, points: e ? e.total : 0,
        breakdown: e ? e.breakdown : { batting: 0, bowling: 0, fielding: 0, bonus: 0, total: 0, detail: [] },
        auto: false };
      var res = await Storage.saveMatch(m2);
      if (saveFailed(res)) return;
      Storage.logActivity(user().id, 'match.momOverride', matchTitle(t, m2) + ' · MoM -> ' + playerName(t, pid));
      toast('Man of the Match updated.'); render();
    };
    var autoBtn = $('#btn-mom-auto');
    if (autoBtn) autoBtn.onclick = async function () {
      if (!can('match.award', { match: m, tournament: t })) return toast('Not allowed.', 'error');
      var m2 = Storage.getMatch(m.id);
      var score = Storage.loadScore(m.id);
      var impact = score ? Stats.computeMatchImpact(m2, score, statsCtx(t, m2)) : null;
      if (!impact || !impact.mom) return toast('No computed MoM available.', 'error');
      m2.result.mom = { playerId: impact.mom.playerId, points: impact.mom.points,
        breakdown: impact.mom.breakdown, auto: true };
      var res = await Storage.saveMatch(m2);
      if (saveFailed(res)) return;
      Storage.logActivity(user().id, 'match.momOverride', matchTitle(t, m2) + ' · MoM restored to auto pick');
      toast('Auto MoM restored.'); render();
    };
  }

  /* ---------- router ---------- */
  var currentRoute = { path: '/', params: {}, query: {} };
  var pollTimer = null;
  function parseHash() {
    var hash = location.hash.replace(/^#/, '') || '/';
    var qIndex = hash.indexOf('?');
    var path = qIndex === -1 ? hash : hash.slice(0, qIndex);
    var query = {};
    if (qIndex !== -1) {
      hash.slice(qIndex + 1).split('&').forEach(function (kv) {
        var parts = kv.split('='); query[decodeURIComponent(parts[0])] = decodeURIComponent(parts[1] || '');
      });
    }
    var segments = path.split('/').filter(Boolean);
    return { path: path, segments: segments, query: query };
  }
  function navigate(hash) { location.hash = hash; }
  // The CricMan logo (hub design since v9.13.0).
  function logoSrc() { return 'logo.svg'; }

  function renderNav() {
    var u = user();
    var seg = parseHash().segments;
    var activeKey = seg.length === 0 ? 'home'
      : (seg[0] === 'tournaments' || seg[0] === 'tournament') ? 'tournaments'
      : (seg[0] === 'players' || seg[0] === 'player') ? 'players'
      : seg[0] === 'compare' ? 'compare'
      : seg[0] === 'headtohead' ? 'headtohead'
      : seg[0] === 'records' ? 'records'
      : seg[0] === 'dashboard' ? 'dashboard'
      : seg[0] === 'settings' ? 'settings'
      : seg[0] === 'admin' ? 'admin-' + (seg[1] || '')
      : '';
    function navLink(href, label, key) {
      var on = key === activeKey;
      return '<a href="' + href + '"' + (on ? ' class="nav-active" aria-current="page"' : '') + '>' + label + '</a>';
    }
    var html = navLink('#/', T('nav.home'), 'home') + navLink('#/tournaments', T('nav.tournaments'), 'tournaments') +
      navLink('#/players', T('nav.players'), 'players') + navLink('#/compare', T('nav.compare'), 'compare') +
      navLink('#/headtohead', T('nav.headtohead'), 'headtohead') +
      navLink('#/records', T('nav.records'), 'records');
    if (u) {
      html += navLink('#/dashboard', T('nav.dashboard'), 'dashboard');
      if (can('tournament.create')) html += navLink('#/tournament/new', T('nav.newTournament'), 'tournaments');
      html += navLink('#/settings', T('nav.settings'), 'settings');
    }
    if (Permissions.isAdmin(u)) {
      html += navLink('#/admin/users', T('nav.users'), 'admin-users') + navLink('#/admin/settings', T('nav.globalSettings'), 'admin-settings') +
        navLink('#/admin/activity', T('nav.activity'), 'admin-activity') + navLink('#/admin/data', T('nav.data'), 'admin-data');
    } else if (Permissions.isModerator(u)) {
      // Moderators manage their branch's users and see branch
      // activity; global settings and data stay admin-only.
      html += navLink('#/admin/users', T('nav.users'), 'admin-users') +
        navLink('#/admin/activity', T('nav.activity'), 'admin-activity');
    } else if (u) {
      html += navLink('#/admin/activity', T('nav.activity'), 'admin-activity');
    }
    if (I18n) html += I18n.toggleHTML(lang);
    if (u) {
      html += '<span class="user-chip">' + esc(u.displayName) +
        (u.role === 'admin' ? ' · ' + T('nav.admin') : u.role === 'moderator' ? ' · ' + T('nav.moderator') : '') + '</span>' +
        '<button class="btn-nav" id="nav-logout">' + T('nav.logout') + '</button>';
    } else {
      html += '<a class="btn-nav" href="#/login" style="text-decoration:none">' + T('nav.login') + '</a>';
    }
    $('#main-nav').innerHTML = html;
    var lt = $('#btn-lang-toggle');
    if (lt) lt.onclick = function () {
      lang = I18n.saveLang(langStorage(), I18n.nextLang(lang));
      applyLangAttrs();
      render();
    };
    var lo = $('#nav-logout');
    if (lo) lo.onclick = async function () { await Auth.logout(); toast(T('nav.loggedOut')); navigate('#/'); render(); };
  }

  // Scroll preservation: re-rendering the SAME view (ball entry, undo,
  // redo, live polling/storage refreshes) keeps the viewport exactly
  // where it is; navigating to a different route starts at the top.
  var scrollKeeper = ScrollKeeper.create(window);
  var lastRouteKey = null;

  function viewServerUnsetup(app) {
    var d = (Backend.setupDiagnosis && Backend.setupDiagnosis()) || null;
    var reason = d && d.reason;
    var dbLine = d && d.database
      ? '<p>Connected database: <strong>' + esc(d.database) + '</strong></p>'
      : (reason === 'no-database-selected'
        ? '<p>Connected database: <strong>none selected</strong></p>' : '');
    var problem = d && d.message
      ? '<p><strong>What is wrong:</strong> ' + esc(d.message) + '</p>'
      : '<p>The server database is connected but has not been initialized yet.</p>';
    var hint = d && d.hint ? '<p>' + esc(d.hint) + '</p>' : '';
    var setupLink = '<code>/api/setup?token=' + 'YOUR' + '_TOKEN</code>';
    var steps;
    if (reason === 'no-database-selected') {
      steps = '<ol><li>Open <code>.env</code> and add the database name at the end of <code>DATABASE_URL</code> \u2014 it must end with <code>/&lt;dbname&gt;</code>, for example <code>/cricdoc</code>.</li>' +
        '<li>Stop the old server process first, then start again (<code>npm start</code>). Pulling or building new code does <strong>not</strong> restart a running server, and a running server keeps the <code>.env</code> values it read at startup.</li>' +
        '<li>Come back here and press <strong>Retry</strong>. Do <strong>not</strong> run the one-time setup link for this problem \u2014 your existing tables are probably fine.</li></ol>';
    } else if (reason === 'unreachable') {
      steps = '<ol><li>Make sure <strong>MySQL</strong> is running and the env vars <code>DATABASE_URL</code>, <code>JWT_SECRET</code> and <code>SETUP_TOKEN</code> are set correctly in <code>.env</code> (see DEPLOYMENT.md).</li>' +
        '<li>Stop the old server process, then start again (<code>npm start</code>) so the new settings are read.</li>' +
        '<li>Press <strong>Retry</strong>. Do not run the one-time setup link until this check passes.</li></ol>';
    } else if (reason === 'meta-missing') {
      steps = '<ol><li>If your CricMan tables already exist in another database, fix the database name at the end of <code>DATABASE_URL</code> in <code>.env</code>, stop the old server process, start again (<code>npm start</code>), and press <strong>Retry</strong> \u2014 pulling or building does not restart a running server.</li>' +
        '<li>Only if this database really is a fresh install: visit ' + setupLink + ' once in your browser \u2014 it creates the tables and the admin account.</li>' +
        '<li>Then log in as <strong>admin / admin123</strong> and change the password.</li></ol>';
    } else {
      steps = '<ol><li>Make sure the <strong>MySQL</strong> database is reachable and the env vars <code>DATABASE_URL</code>, <code>JWT_SECRET</code> and <code>SETUP_TOKEN</code> are set (see DEPLOYMENT.md), then restart the app \u2014 stop the old server process first; pulling or building does not restart it.</li>' +
        '<li>Visit ' + setupLink + ' once in your browser \u2014 it creates the tables and the admin account.</li>' +
        '<li>Come back here and log in as <strong>admin / admin123</strong>, then change the password.</li></ol>';
    }
    app.innerHTML = '<h1>Server setup needed</h1><div class="card">' +
      dbLine + problem + hint + steps +
      '<p class="small muted">Tip: <code>/api/health</code> shows the same diagnosis as JSON (<code>database</code>, <code>setupReason</code>, <code>setupMessage</code>).</p>' +
      '<div class="row"><button class="btn btn-primary" id="btn-retry-setup">Retry</button></div>' +
      '<p class="small muted">Full instructions are in DEPLOYMENT.md (Step 11).</p></div>';
    $('#btn-retry-setup').onclick = async function () {
      await Backend.retryInit();
      render();
    };
  }

  function render() {
    applyLangAttrs();
    document.body.classList.remove('pad-big-active'); // scoring view re-adds it in big-pad mode
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    renderToken++;
    renderNav();
    updateModeBadge();
    var route = parseHash();
    currentRoute = route;
    var seg = route.segments;
    var app = $('#app');
    if (Backend.isUnsetup()) { viewServerUnsetup(app); return; }
    // Server mode: completed scorecards load on demand. Match/scoring/setup
    // routes need their score present before rendering.
    if (Backend.isServer() && seg[0] === 'match' && seg[1] && seg[1] !== 'new' && seg[1] !== 'new-standalone' &&
        seg[2] !== 'edit' && !Storage.scoreLoaded(seg[1])) {
      app.innerHTML = '<div class="empty">' + T('match.loadingScorecard') + '</div>';
      var tok = renderToken;
      Storage.ensureScore(seg[1]).then(function () { if (tok === renderToken) render(); });
      return;
    }
    var key = ScrollKeeper.routeKey(seg, route.query.tab || '');
    var preserve = ScrollKeeper.shouldPreserve(lastRouteKey, key);
    var savedY = preserve ? scrollKeeper.capture() : 0;
    function dispatch() {
      if (seg.length === 0) return viewHome(app);
      if (seg[0] === 'tournaments') return viewTournaments(app);
      if (seg[0] === 'players') return viewPlayers(app);
      if (seg[0] === 'compare' && seg[1] && seg[2]) { var ckA = seg[1], ckB = seg[2]; try { ckA = decodeURIComponent(seg[1]); ckB = decodeURIComponent(seg[2]); } catch (e) { /* keep raw keys */ } return viewComparePair(app, ckA, ckB); }
      if (seg[0] === 'compare' && seg[1]) { var ckP = seg[1]; try { ckP = decodeURIComponent(seg[1]); } catch (e) { /* keep raw key */ } return viewCompare(app, ckP); }
      if (seg[0] === 'compare') return viewCompare(app, null);
      if (seg[0] === 'player' && seg[1]) { var pkey = seg[1]; try { pkey = decodeURIComponent(seg[1]); } catch (e) { /* keep raw key */ } return viewPlayer(app, pkey); }
      if (seg[0] === 'headtohead' && seg[1] && seg[2]) { var hkA = seg[1], hkB = seg[2]; try { hkA = decodeURIComponent(seg[1]); hkB = decodeURIComponent(seg[2]); } catch (e) { /* keep raw keys */ } return viewHeadToHeadPair(app, hkA, hkB); }
      if (seg[0] === 'headtohead') return viewHeadToHead(app);
      if (seg[0] === 'records') return viewRecords(app);
      if (seg[0] === 'tournament' && seg[1] === 'new') return viewTournamentForm(app, null);
      if (seg[0] === 'tournament' && seg[2] === 'edit') return viewTournamentForm(app, seg[1]);
      if (seg[0] === 'tournament' && seg[1]) return viewTournament(app, seg[1], route.query.tab || 'overview');
      if (seg[0] === 'match' && seg[1] === 'new') return viewMatchForm(app, null, route.query.tournament);
      if (seg[0] === 'match' && seg[1] === 'new-standalone') return viewStandaloneMatchForm(app);
      if (seg[0] === 'match' && seg[2] === 'edit') return viewMatchForm(app, seg[1]);
      if (seg[0] === 'match' && seg[2] === 'setup') return viewMatchSetup(app, seg[1]);
      if (seg[0] === 'match' && seg[2] === 'score') return viewScoring(app, seg[1]);
      if (seg[0] === 'match' && seg[1]) return viewMatch(app, seg[1]);
      if (seg[0] === 'login') return viewLogin(app);
      if (seg[0] === 'dashboard') return viewDashboard(app);
      if (seg[0] === 'settings') return viewUserSettings(app);
      if (seg[0] === 'admin' && seg[1] === 'users') return viewAdminUsers(app);
      if (seg[0] === 'admin' && seg[1] === 'settings') return viewAdminSettings(app);
      if (seg[0] === 'admin' && seg[1] === 'activity') return viewAdminActivity(app);
      if (seg[0] === 'admin' && seg[1] === 'data') return viewAdminData(app);
      app.innerHTML = '<div class="empty"><h2>' + T('match.pageNotFound') + '</h2><p><a href="#/">' + T('match.goHome') + '</a></p></div>';
    }
    try {
      dispatch();
    } catch (err) {
      app.innerHTML = '<div class="empty"><h2>' + T('match.somethingWrong') + '</h2><p>' + esc(err.message) + '</p><p><a href="#/">' + T('match.goHome') + '</a></p></div>';
    }
    lastRouteKey = key;
    if (preserve) scrollKeeper.restore(savedY);
    else window.scrollTo(0, 0);
  }

  /* ---------- hub design components (v9.13.0) ---------- */
  /* ---------- team colours + player avatars (v9.20.0) ---------- */
  function teamColorMap(t) { return TeamColors.assignColors((t && t.teams) || []); }
  function teamColor(t, teamId) {
    if (!teamId) return TeamColors.fallbackColor('TBD');
    return TeamColors.colorForTeamId((t && t.teams) || [], teamId);
  }
  function playerTeamColor(t, playerId) {
    var p = ((t && t.players) || []).filter(function (x) { return x.id === playerId; })[0];
    return p ? teamColor(t, p.teamId) : TeamColors.fallbackColor(playerName(t, playerId));
  }
  function avatarStyle(bg) {
    return ' style="background:' + bg + ';color:' + TeamColors.textOn(bg) + '"';
  }
  function teamAvatar(t, teamId, small) {
    var name = teamName(t, teamId);
    return '<span class="team-avatar' + (small ? ' team-avatar-sm' : '') + '"' +
      avatarStyle(teamColor(t, teamId)) + ' aria-hidden="true">' +
      esc(Hub.teamInitials(name)) + '</span>';
  }
  function playerAvatarHTML(name, bg, size) {
    var av = TeamColors.avatarForPlayer(name, bg);
    var cls = 'player-avatar' + (size === 'sm' ? ' player-avatar-sm' : size === 'lg' ? ' player-avatar-lg' : '');
    return '<span class="' + cls + '"' + avatarStyle(av.bg) + ' aria-hidden="true">' + esc(av.initials) + '</span>';
  }
  function playerAvatarFor(t, playerId, name, size) {
    return playerAvatarHTML(name || playerName(t, playerId), playerTeamColor(t, playerId), size || 'sm');
  }
  // Avatar + career-linked name, for stats tables.
  function playerCellHTML(t, playerId, name) {
    return playerAvatarFor(t, playerId, name, 'sm') + careerLink(t, playerId, name);
  }
  // Colour picker for one team: palette swatches, a custom colour
  // input, and Auto (clear the explicit colour). `scope` namespaces
  // the data attributes ('team' tournament teams, 'sa' standalone).
  function colorPickerHTML(team, currentHex, scope) {
    var explicit = TeamColors.explicitColor(team);
    var swatches = TeamColors.PALETTE.map(function (p) {
      var sel = explicit === p.hex;
      return '<button type="button" class="color-swatch' + (sel ? ' color-swatch-sel' : '') +
        '" data-color-' + scope + '="' + team.id + '" data-color-value="' + p.hex + '"' +
        ' style="background:' + p.hex + '" title="' + esc(p.name) + '" aria-label="' + esc(team.name) + ' colour ' + esc(p.name) + '"' +
        (sel ? ' aria-pressed="true"' : '') + '></button>';
    }).join('');
    return '<div class="color-picker no-print"><span class="small muted">Team colour</span>' +
      '<span class="color-swatches">' + swatches + '</span>' +
      '<label class="color-custom">Custom <input type="color" data-color-custom-' + scope + '="' + team.id +
      '" value="' + currentHex + '" aria-label="' + esc(team.name) + ' custom colour"></label>' +
      (explicit ? '<button type="button" class="btn btn-sm" data-color-auto-' + scope + '="' + team.id + '">Auto</button>' : '') +
      '</div>';
  }
  function wireColorPicker(root, scope, onPick) {
    $all('[data-color-' + scope + ']', root).forEach(function (btn) {
      btn.onclick = function () { onPick(btn.getAttribute('data-color-' + scope), btn.getAttribute('data-color-value')); };
    });
    $all('[data-color-custom-' + scope + ']', root).forEach(function (input) {
      input.onchange = function () { onPick(input.getAttribute('data-color-custom-' + scope), input.value); };
    });
    $all('[data-color-auto-' + scope + ']', root).forEach(function (btn) {
      btn.onclick = function () { onPick(btn.getAttribute('data-color-auto-' + scope), null); };
    });
  }
  function formBadgesHTML(t, teamId) {
    var form = Hub.formForTeam(teamId, matchesOf(t.id), 5);
    if (!form.length) return '<span class="muted small">—</span>';
    return '<span class="form-badges" title="' + esc(T('points.formTitle', { n: form.length })) + '">' +
      form.map(function (f) {
        return '<span class="form-badge form-' + f.code.toLowerCase() + '" title="' + f.code + '">' + f.code + '</span>';
      }).join('') + '</span>';
  }
  function countdownPillHTML(m) {
    var cd = Scheduling.scheduleStatus(m);
    if (cd.state === 'live') return '<span class="countdown-pill"><span class="cd-main">' + T('common.liveNow') + '</span></span>';
    if (cd.state === 'completed') return '';
    var sub = Scheduling.dateOf(m) ? schedWhen(m) : '';
    return '<span class="countdown-pill"><span class="cd-main">' + esc(countdownText(m)) + '</span>' +
      (sub ? '<span class="cd-sub">' + sub + '</span>' : '') + '</span>';
  }
  function stageLabel(s) {
    var key = { fixtures: 'hub.stageFixtures', group: 'hub.stageGroup', knockouts: 'hub.stageKnockouts', completed: 'hub.stageCompleted' }[s.key];
    return key ? T(key) : s.label;
  }
  function stageDetail(s, matches) {
    var ms = matches || [];
    var group = ms.filter(function (m) { return !Hub.isKnockout(m); });
    var ko = ms.filter(Hub.isKnockout);
    var groupPlayed = group.filter(function (m) { return m.status === 'completed'; }).length;
    if (s.key === 'fixtures') return ms.length ? T('common.matchesCount', { n: ms.length }) : T('hub.noFixturesYet');
    if (s.key === 'group') return group.length ? T('hub.playedCount', { a: groupPlayed, b: group.length }) : '—';
    if (s.key === 'knockouts') return ko.length ? T('common.matchesCount', { n: ko.length }) : (s.state === 'done' ? '—' : T('hub.toBeAdded'));
    if (s.key === 'completed' && s.state === 'done') return Hub.championTeamId(ms) ? T('hub.championDecided') : T('hub.allMatchesPlayed');
    return '—';
  }
  function progressStepperHTML(t, matches) {
    var stages = Hub.progressStages(t, matches);
    return '<div class="stepper" role="list" aria-label="' + esc(T('hub.progress')) + '">' + stages.map(function (s) {
      return '<div class="step ' + s.state + '" role="listitem"><div class="step-dot"></div>' +
        '<div class="step-label">' + esc(stageLabel(s)) + '</div><div class="step-detail">' + esc(stageDetail(s, matches)) + '</div></div>';
    }).join('') + '</div>';
  }
  function countdownCardHTML(t, matches) {
    var live = (matches || []).filter(function (m) { return m.status === 'live'; })[0];
    if (live) {
      return '<div class="hero-card"><h3>' + T('hub.liveNow') + '</h3><div class="countdown-teams">' +
        '<a href="#/match/' + live.id + '" style="color:#fff">' + esc(matchTitle(t, live)) + '</a></div>' +
        '<div class="countdown-label">' + T('hub.matchInProgress') + '</div>' +
        '<div class="small">' + esc(live.label || T('hub.liveMatch')) + (live.venue ? ' · ' + esc(live.venue) : '') + '</div></div>';
    }
    var next = Hub.nextMatch(matches);
    if (!next) {
      return '<div class="hero-card"><h3>' + T('hub.nextMatch') + '</h3><div class="countdown-label">' + T('hub.noUpcomingMatch') + '</div>' +
        '<div class="small">' + T('hub.fixturesWillAppear') + '</div></div>';
    }
    var cd = Hub.countdown(next);
    var boxes = '';
    if (cd.days != null && (cd.hours != null)) {
      boxes = '<div class="countdown-digits">' +
        '<div class="countdown-box"><div class="countdown-num">' + num(cd.days) + '</div><div class="countdown-unit">' + T('hub.days') + '</div></div>' +
        '<div class="countdown-box"><div class="countdown-num">' + num(cd.hours) + '</div><div class="countdown-unit">' + T('hub.hrs') + '</div></div>' +
        '<div class="countdown-box"><div class="countdown-num">' + num(cd.minutes) + '</div><div class="countdown-unit">' + T('hub.min') + '</div></div></div>';
    } else if (cd.days != null) {
      boxes = '<div class="countdown-digits"><div class="countdown-box"><div class="countdown-num">' + num(Math.max(cd.days, 0)) +
        '</div><div class="countdown-unit">' + (cd.days === 1 ? T('hub.day') : T('hub.days')) + '</div></div></div>';
    }
    return '<div class="hero-card"><h3>' + T('hub.nextMatch') + '</h3>' + boxes +
      '<div class="countdown-label">' + esc(I18n ? I18n.hubCountdownLabel(lang, cd) : cd.label) + '</div>' +
      '<div class="countdown-teams"><a href="#/match/' + next.id + '" style="color:#fff">' + esc(matchTitle(t, next)) + '</a></div>' +
      '<div class="small">' + (next.label ? esc(next.label) + ' · ' : '') + esc(schedLabel(next)) + '</div></div>';
  }
  function hubHeroHTML(opts) {
    return '<section class="hub-hero"><div class="hub-hero-grid">' +
      '<div><div class="hero-kicker">' + esc(opts.kicker || T('home.heroKicker')) + '</div>' +
      '<h1>' + esc(opts.title) + '</h1><p class="hero-sub">' + esc(opts.sub || '') + '</p>' +
      (opts.stats ? '<div class="hero-stats">' + opts.stats.map(function (s) {
        return '<div class="hero-stat"><div class="hero-stat-num">' + esc(num(s[0])) + '</div><div class="hero-stat-label">' + esc(s[1]) + '</div></div>';
      }).join('') + '</div>' : '') +
      (opts.actions || '') + '</div>' +
      '<div class="hero-card"><h3>' + T('hub.progress') + '</h3>' + progressStepperHTML(opts.tournament, opts.matches) + '</div>' +
      countdownCardHTML(opts.tournament, opts.matches) +
      '</div></section>';
  }
  function bracketHTML(t, matches) {
    var cols = Hub.bracketColumns(matches);
    if (!cols.length) return '';
    function teamRow(teamId, winnerId) {
      var won = winnerId && winnerId === teamId;
      return '<div class="team-row">' + teamAvatar(t, teamId, true) +
        '<span class="team-row-name' + (won ? ' bracket-winner' : '') + '">' + esc(teamName(t, teamId)) + '</span></div>';
    }
    return '<div class="card"><div class="section-head"><h2>' + T('hub.brackets') + '</h2>' +
      '<a class="view-all" href="#/tournament/' + t.id + '?tab=fixtures">' + T('common.viewAll') + '</a></div>' +
      '<div class="bracket">' + cols.map(function (col) {
        var roundKey = { 'Quarter-finals': 'hub.roundQuarter', 'Playoffs': 'hub.roundPlayoffs', 'Semi-finals': 'hub.roundSemi', 'Final': 'hub.roundFinal' }[col.round];
        return '<div class="bracket-col"><h4>' + esc(roundKey ? T(roundKey) : col.round) + '</h4>' + col.matches.map(function (m) {
          var winnerId = m.result && m.result.type === 'win' ? m.result.winnerTeamId : null;
          return '<div class="bracket-match"><a href="#/match/' + m.id + '" style="color:inherit">' +
            teamRow(m.teamAId, winnerId) + teamRow(m.teamBId, winnerId) + '</a>' +
            '<div class="bracket-result">' + esc(m.label || (roundKey ? T(roundKey) : col.round)) + ' · ' +
            (m.result ? esc(m.result.text) : esc(I18n ? I18n.statusLabel(lang, m.status) : m.status)) + '</div></div>';
        }).join('') + '</div>';
      }).join('') + '</div></div>';
  }
  function sectionHeadHTML(title, href, linkLabel, iconName) {
    return '<div class="section-head"><h2>' + (iconName ? ic(iconName) : '') + esc(title) + '</h2>' +
      (href ? '<a class="view-all" href="' + href + '">' + esc(linkLabel || T('common.viewAll')) + '</a>' : '') + '</div>';
  }

  /* ---------- shared components ---------- */
  function matchCard(t, m) {
    var score = Storage.loadScore(m.id);
    var liveScore = {};
    if (m.status === 'live' && score && score.innings.length) {
      var inn = score.innings[score.currentInnings] || score.innings[score.innings.length - 1];
      var s = Scoring.summary(replayInnings(t, m, inn));
      liveScore[inn.battingTeamId] = num(s.runs) + '/' + num(s.wickets) + ' (' + num(s.overs) + ' ' + T('common.ov') + ')';
    }
    function teamRow(teamId) {
      return '<div class="team-row">' + teamAvatar(t, teamId) +
        '<span class="team-row-name">' + esc(teamName(t, teamId)) + '</span>' +
        (liveScore[teamId] ? '<span class="team-row-score">' + esc(liveScore[teamId]) + '</span>' : '') + '</div>';
    }
    var teamsHTML = (m.teamAId || m.teamBId)
      ? teamRow(m.teamAId) + '<div class="vs-badge">VS</div>' + teamRow(m.teamBId)
      : '<div class="team-row"><span class="team-row-name">' + esc(m.label || T('common.tbd') + ' ' + T('common.vs').toLowerCase() + ' ' + T('common.tbd')) + '</span></div>';
    var resultLine = m.result ? '<div class="match-result-line">' + esc(m.result.text) + '</div>' : '';
    if (m.result && m.result.mom) {
      resultLine += '<div class="small muted">' + ic('trophy') + T('common.mom') + ': ' + playerAvatarFor(t, m.result.mom.playerId, null, 'sm') + esc(playerName(t, m.result.mom.playerId)) + ' (' + num(m.result.mom.points) + ' ' + T('common.pts') + ')</div>';
    }
    return '<article class="card match-card"><div class="match-card-top"><div class="match-card-comp">' +
      esc(t.name) + (m.label && m.teamAId ? ' · ' + esc(m.label) : '') +
      (Storage.isStandalone(m) ? ' <span class="badge badge-standalone">' + T('common.standalone') + '</span>' : '') + '</div>' +
      (m.status === 'live' ? '<span class="badge badge-live">' + ic('live', { size: 11 }) + T('common.live') + '</span>' : statusBadge(m.status)) + '</div>' +
      '<a href="#/match/' + m.id + '" style="color:inherit"><div class="match-teams">' + teamsHTML + '</div></a>' +
      '<div class="match-meta">' + ic('calendar') + esc(schedLabel(m)) + '</div>' + resultLine +
      '<div class="match-card-foot"><a class="btn btn-sm" href="#/match/' + m.id + '">' + T('common.scorecard') + '</a>' +
      (can('match.score', { match: m, tournament: t }) && m.status !== 'completed'
        ? '<a class="btn btn-sm btn-primary" href="#/match/' + m.id + '/score">' + T('common.score') + '</a>' : '') +
      (can('match.setup', { match: m, tournament: t }) && m.status === 'upcoming'
        ? '<a class="btn btn-sm" href="#/match/' + m.id + '/setup">' + T('common.setup') + '</a>' : '') +
      countdownPillHTML(m) + '</div></article>';
  }

  function tournamentCard(t) {
    var matches = matchesOf(t.id);
    var live = matches.filter(function (m) { return m.status === 'live'; }).length;
    var done = matches.filter(function (m) { return m.status === 'completed'; }).length;
    var pct = matches.length ? Math.round(done * 100 / matches.length) : 0;
    var myRole = Permissions.tournamentRole(user(), t);
    var roleBadge = myRole === 'co-owner' ? ' <span class="badge">' + T('common.coOwner') + '</span>'
      : (myRole === 'owner' ? ' <span class="badge">' + T('common.ownerCreator') + '</span>' : '');
    return '<article class="card tournament-card"><div class="row spread"><strong><a href="#/tournament/' + t.id + '">' + esc(t.name) + '</a></strong>' +
      statusBadge(t.status) + '</div>' + roleBadge +
      '<div class="small muted">' + esc(t.format) + ' · ' + T('common.teamsCount', { n: (t.teams || []).length }) + ' · ' + T('common.matchesCount', { n: matches.length }) +
      (live ? ' · <span style="color:var(--brand);font-weight:700">' + T('common.liveCount', { n: live }) + '</span>' : '') +
      ' · ' + esc(t.visibility) + '</div>' +
      '<div class="progress-track" aria-hidden="true"><div class="progress-fill" style="width:' + pct + '%"></div></div>' +
      '<div class="small muted">' + T('common.matchesPlayed', { done: done, total: matches.length }) + ' · ' + (I18n && t.startDate ? esc(I18n.formatDateLabel(lang, t.startDate)) : fmtDate(t.startDate)) + ' → ' + (I18n && t.endDate ? esc(I18n.formatDateLabel(lang, t.endDate)) : fmtDate(t.endDate)) + '</div>' +
      '<div class="row" style="margin-top:.5rem"><a class="btn btn-sm btn-primary" href="#/tournament/' + t.id + '">' + T('common.openHub') + '</a>' +
      '<a class="btn btn-sm" href="#/tournament/' + t.id + '?tab=points">' + T('common.pointsTable') + '</a></div></article>';
  }

  function pointsTableHTML(t, limit) {
    var matches = matchesOf(t.id);
    var settings = effSettings(t, null);
    var groupNames = Groups.groupNamesOf(t.teams || []);
    if (groupNames.length > 1 && !limit) {
      return groupNames.map(function (gname) {
        var gTeams = Groups.teamsInGroup(t.teams || [], gname);
        var gIds = {}; gTeams.forEach(function (x) { gIds[x.id] = true; });
        var gMatches = matches.filter(function (m) { return gIds[m.teamAId] && gIds[m.teamBId]; });
        return '<h3>' + ic('layers') + esc(gname) + '</h3>' +
          pointsTableRowsHTML(t, gTeams, gMatches, settings, -1);
      }).join('') + '<p class="small muted">' + esc(T('points.note', {
        win: settings.pointsWin, tie: settings.pointsTie, nr: settings.pointsNoResult,
        bonus: settings.bonusPointEnabled ? T('points.bonusNote') : '',
        tiebreakers: (settings.tiebreakers || []).join(' → ')
      })) + '</p>';
    }
    return pointsTableRowsHTML(t, t.teams || [], matches, settings, limit);
  }
  function pointsTableRowsHTML(t, teams, matches, settings, limit) {
    var rows = Points.computePointsTable(teams, matches, settings);
    if (!rows.length) return '<div class="empty">' + T('points.noTeams') + '</div>';
    var shown = (limit && limit > 0) ? rows.slice(0, limit) : rows;
    var html = '<div class="table-wrap"><table><thead><tr><th>#</th><th>' + T('points.team') + '</th><th class="num">' + T('points.played') + '</th><th class="num">' + T('points.won') + '</th>' +
      '<th class="num">' + T('points.lost') + '</th><th class="num">' + T('points.tied') + '</th><th class="num">' + T('points.nr') + '</th><th class="num">' + T('points.nrr') + '</th><th class="num">' + T('points.points') + '</th><th>' + T('points.form') + '</th></tr></thead><tbody>';
    shown.forEach(function (r) {
      html += '<tr><td>' + num(r.position) + '</td><td>' + teamAvatar(t, r.teamId, true) + '<strong>' + esc(r.name) + '</strong></td>' +
        '<td class="num">' + num(r.P) + '</td><td class="num">' + num(r.W) + '</td><td class="num">' + num(r.L) + '</td>' +
        '<td class="num">' + num(r.T) + '</td><td class="num">' + num(r.NR) + '</td>' +
        '<td class="num">' + num((r.NRR >= 0 ? '+' : '') + r.NRR.toFixed(3)) + '</td>' +
        '<td class="num"><strong>' + num(r.Pts) + '</strong></td><td>' + formBadgesHTML(t, r.teamId) + '</td></tr>';
    });
    html += '</tbody></table></div>' + (limit === -1 ? '' : '<p class="small muted">' + esc(T('points.note', {
      win: settings.pointsWin, tie: settings.pointsTie, nr: settings.pointsNoResult,
      bonus: settings.bonusPointEnabled ? T('points.bonusNote') : '',
      tiebreakers: (settings.tiebreakers || []).join(' → ')
    })) + '</p>');
    return html;
  }

  /* ---------- Home / public ---------- */
  function viewHome(app) {
    var u = user();
    var tournaments = Permissions.visibleTournaments(u, Storage.loadTournaments());
    var tById = {}; tournaments.forEach(function (t) { tById[t.id] = t; });
    // Standalone matches are public and listed alongside tournament ones.
    var allMatches = Storage.loadMatches().filter(function (m) { return tById[m.tournamentId] || Storage.isStandalone(m); });
    function cardT(m) { return tById[m.tournamentId] || tLike(m); }
    var live = allMatches.filter(function (m) { return m.status === 'live'; });
    var upcoming = Scheduling.sortedMatches(allMatches.filter(function (m) { return m.status === 'upcoming'; })).slice(0, 6);
    var recent = allMatches.filter(function (m) { return m.status === 'completed'; })
      .sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); }).slice(0, 6);
    var ongoing = tournaments.filter(function (t) { return t.status === 'ongoing' || t.status === 'draft'; });

    var heroTournament = ongoing[0] || tournaments[0] || { name: 'CricMan', teams: [], status: 'draft' };
    var heroMatches = heroTournament.id ? matchesOf(heroTournament.id) : allMatches;
    var completedCount = allMatches.filter(function (m) { return m.status === 'completed'; }).length;
    var html = hubHeroHTML({
      kicker: T('home.heroKicker'),
      title: 'CricMan',
      sub: T('home.heroSub'),
      stats: [[live.length, T('home.statLive')], [tournaments.length, T('home.statTournaments')], [completedCount, T('home.statResults')]],
      actions: u ? '<div class="row"><a class="btn btn-primary" href="#/tournament/new">' + T('home.newTournament') + '</a>' +
        '<a class="btn" href="#/match/new-standalone">' + T('home.standaloneMatch') + '</a></div>'
        : '<div class="row"><a class="btn btn-primary" href="#/login">' + T('home.signInToScore') + '</a></div>',
      tournament: heroTournament, matches: heroMatches
    });
    html += '<p class="muted">' + T('home.watchNote') +
      (u ? esc(T('home.loggedInAs', { name: u.displayName })) : T('home.loginToCreate')) + '</p>';
    html += sectionHeadHTML(T('home.liveNow'), '#/tournaments', T('home.allTournaments'), 'live');
    html += live.length ? '<div class="grid grid-2">' + live.map(function (m) { return matchCard(cardT(m), m); }).join('') + '</div>'
      : '<div class="empty">' + T('home.noLive') + '</div>';
    var nextUp = Scheduling.nextUpcoming(allMatches);
    if (nextUp) {
      var ncd = Scheduling.scheduleStatus(nextUp);
      html += '<div class="card next-up-card"><div class="row spread"><h2>' + T('home.nextMatch') + '</h2>' + countdownPillHTML(nextUp) + '</div>' +
        '<p><strong><a href="#/match/' + nextUp.id + '">' + esc(matchTitle(cardT(nextUp), nextUp)) + '</a></strong>' +
        ' <span class="muted">· ' + esc(cardT(nextUp).name) + (nextUp.label ? ' · ' + esc(nextUp.label) : '') + '</span></p>' +
        '<p class="small muted">' + ic('calendar') + esc(schedLabel(nextUp)) + ' — ' + esc(countdownText(nextUp)) + '</p></div>';
    }
    html += '<div class="dashboard-grid"><div>';
    html += sectionHeadHTML(T('home.upcomingMatches'), '#/tournaments', T('common.viewAll'));
    html += upcoming.length ? upcoming.map(function (m) { return matchCard(cardT(m), m); }).join('')
      : '<div class="empty">' + T('home.noUpcoming') + '</div>';
    html += sectionHeadHTML(T('home.recentResults'), '#/tournaments', T('common.viewAll'));
    html += recent.length ? recent.map(function (m) { return matchCard(cardT(m), m); }).join('')
      : '<div class="empty">' + T('home.noCompleted') + '</div>';
    html += '</div><div>';
    if (heroTournament.id && (heroTournament.teams || []).length) {
      html += '<div class="card">' + sectionHeadHTML(T('home.groupStandings'), '#/tournament/' + heroTournament.id + '?tab=points', T('common.viewAll')) +
        pointsTableHTML(heroTournament, 6) + '</div>';
      html += bracketHTML(heroTournament, heroMatches);
    }
    html += sectionHeadHTML(T('home.tournaments'), '#/tournaments', T('common.viewAll'));
    html += ongoing.length ? ongoing.map(tournamentCard).join('')
      : '<div class="empty"><h3>' + T('home.noTournamentsYet') + '</h3><p>' + T('home.noTournamentsBody') +
        (u ? T('home.createFirst') + '</p><p><a class="btn btn-primary" href="#/tournament/new">' + T('home.createTournament') + '</a></p>'
           : T('home.loginAsAdmin') + '</p><p><a class="btn btn-primary" href="#/login">' + T('home.login') + '</a></p>') + '</div>';
    html += '</div></div>';
    app.innerHTML = html;
    if (Backend.isServer()) return; // server polling re-renders on remote changes
    // Live home refresh: re-render if any live score changes
    var snapshot = JSON.stringify(live.map(function (m) { var s = Storage.loadScore(m.id); return s ? s.updatedAt : ''; }));
    pollTimer = setInterval(function () {
      if ($('#modal-backdrop')) return; // never refresh under an open modal
      var now = JSON.stringify(Storage.loadMatches().filter(function (m) { return m.status === 'live'; })
        .map(function (m) { var s = Storage.loadScore(m.id); return s ? s.updatedAt : ''; }));
      if (now !== snapshot) render();
    }, 3000);
  }

  function viewTournaments(app) {
    var u = user();
    var tournaments = Permissions.visibleTournaments(u, Storage.loadTournaments());
    var html = '<div class="row spread"><h1>' + T('tournaments.title') + '</h1>' +
      (can('tournament.create') ? '<a class="btn btn-primary" href="#/tournament/new">' + T('home.newTournament') + '</a>' : '') + '</div>';
    html += tournaments.length ? '<div class="grid grid-2">' + tournaments.map(tournamentCard).join('') + '</div>'
      : '<div class="empty"><h3>' + T('home.noTournamentsYet') + '</h3><p>' + (u ? T('home.createFirst') : T('home.loginAsAdmin')) + '</p>' +
        (u ? '<p><a class="btn btn-primary" href="#/tournament/new">' + T('home.createTournament') + '</a></p>' : '<p><a class="btn btn-primary" href="#/login">' + T('home.login') + '</a></p>') + '</div>';
    app.innerHTML = html;
  }

  /* ---------- Players (career stats across tournaments) ---------- */
  // Career sources: every tournament the viewer may see, plus all
  // standalone matches combined into one source. Private tournaments
  // never leak into a public career.
  function careerSources() {
    var tournaments = Permissions.visibleTournaments(user(), Storage.loadTournaments());
    var sources = tournaments.map(function (t) {
      return { id: t.id, name: t.name, tournament: t, matches: matchesOf(t.id) };
    });
    var standalone = Storage.loadMatches().filter(function (m) { return Storage.isStandalone(m); });
    if (standalone.length) {
      var players = [], teams = [], seenP = {}, seenT = {};
      standalone.forEach(function (m) {
        var ctx = ctxOf(m);
        (ctx.players || []).forEach(function (pl) { if (!seenP[pl.id]) { seenP[pl.id] = true; players.push(pl); } });
        (ctx.teams || []).forEach(function (tm) { if (!seenT[tm.id]) { seenT[tm.id] = true; teams.push(tm); } });
      });
      sources.push({ id: '__standalone__', name: 'Standalone matches',
        tournament: { id: '__standalone__', name: 'Standalone matches', players: players, teams: teams, settings: {} },
        matches: standalone });
    }
    return sources;
  }
  // Returns { sources, scores, career }, or null after scheduling a
  // re-render once the missing completed scorecards have loaded
  // (server mode). The comparison page reuses the same loaded data
  // for its matchup and MVP sums.
  function loadCareerData(app) {
    var sources = careerSources();
    var missing = [];
    sources.forEach(function (src) {
      src.matches.forEach(function (m) {
        if (m.status === 'completed' && !Storage.scoreLoaded(m.id)) missing.push(m.id);
      });
    });
    if (missing.length) {
      app.innerHTML = '<div class="empty">Loading player careers…</div>';
      var tok = renderToken;
      Storage.ensureScores(missing).then(function () { if (tok === renderToken) render(); });
      return null;
    }
    var scores = {};
    sources.forEach(function (src) {
      src.matches.forEach(function (m) { var sc = Storage.loadScore(m.id); if (sc) scores[m.id] = sc; });
    });
    return { sources: sources, scores: scores,
      career: Career.computeCareerStats(sources, scores, { globalSettings: Storage.loadSettings() }) };
  }
  function loadCareer(app) {
    var data = loadCareerData(app);
    return data ? data.career : null;
  }
  function playerHref(p) { return '#/player/' + encodeURIComponent(p.key); }
  function playerLink(p) { return '<a href="' + playerHref(p) + '">' + esc(p.name) + '</a>'; }
  // Career avatar: the player's first team's colour (name-matched,
  // like careers), else a stable colour from their own name.
  function careerAvatar(p, size) {
    var teamName0 = p.teams && p.teams[0] && p.teams[0].teamName;
    return playerAvatarHTML(p.name, teamName0 ? TeamColors.fallbackColor(teamName0) : null, size || 'sm');
  }
  // Tournament Stats rows link to the career profile when the player is
  // a known member of that tournament's player pool.
  function careerLink(t, playerId, name) {
    var known = (t.players || []).some(function (pl) { return pl.id === playerId; });
    if (!known) return esc(name);
    return '<a href="#/player/' + encodeURIComponent(Career.keyForName(name)) + '">' + esc(name) + '</a>';
  }
  function cnum(v, digits) { return v == null ? '—' : Number(v).toFixed(digits == null ? 2 : digits); }

  /* ---------- Player form graph (v9.34.0) ---------- */
  // All form figures come from js/playerform.js over the loaded
  // career data (same visible scope as the Players page).
  function formBadgeHTML(badge) {
    var icons = { hot: 'fire', steady: 'target', cold: 'chartDown', new: 'sparkles' };
    var b = icons[badge] ? badge : 'new';
    return '<span class="badge form-badge form-badge-' + b + '">' + ic(icons[b]) + T('form.' + b) + '</span>';
  }
  function formColorFor(p) {
    var teamName0 = p.teams && p.teams[0] && p.teams[0].teamName;
    return teamName0 ? TeamColors.fallbackColor(teamName0) : null;
  }
  function fnum(v, digits) { return v == null ? '—' : num(Number(v).toFixed(digits == null ? 2 : digits)); }
  function formBatSpark(p, form, small) {
    var scores = form.batting.last5.map(function (x) { return PlayerForm.scoreText(x); }).join(', ');
    return PlayerForm.battingSparklineSVG(form.batting.last5, {
      width: small ? 64 : 260, height: small ? 20 : 64, color: formColorFor(p),
      title: T('form.sparkBatTitle', { name: p.name, scores: scores || T('form.emptySpark') }),
      emptyText: T('form.emptySpark') });
  }
  function formCardHTML(p) {
    if (typeof PlayerForm === 'undefined') return '';
    var form = PlayerForm.formForPlayer(p);
    var color = formColorFor(p);
    var batScores = form.batting.last5.map(function (x) { return PlayerForm.scoreText(x); });
    var bowlFigures = form.bowling.last5.map(function (x) { return PlayerForm.figureText(x); });
    var html = '<div class="card form-card"><h3>' + ic('bolt') + T('form.title') + '</h3>' +
      '<div class="form-badges"><span>' + T('form.overall') + ' ' + formBadgeHTML(form.overall) + '</span>' +
      '<span>' + T('form.batting') + ' ' + formBadgeHTML(form.batting.badge) + '</span>' +
      '<span>' + T('form.bowling') + ' ' + formBadgeHTML(form.bowling.badge) + '</span></div>' +
      '<div class="grid grid-2">' +
      '<div><h4>' + ic('bat') + T('form.batting') + '</h4>' + formBatSpark(p, form, false) +
      (batScores.length
        ? '<p class="form-scores">' + esc(num(batScores.join(' · '))) + '</p>' +
          '<p class="small muted">' + T('form.last5Runs', { n: form.batting.last5Agg.runs }) + ' · ' +
          T('form.notOutNote') + '</p>'
        : '<p class="small muted">' + T('form.noBatting') + '</p>') +
      (form.batting.dnbCount ? '<p class="small muted">' + T('form.dnbNote', { n: form.batting.dnbCount }) + '</p>' : '') +
      (form.batting.streak ? '<p class="small">' + ic('bolt') + T('form.streakBat', { n: form.batting.streak }) + '</p>' : '') +
      '</div>' +
      '<div><h4>' + ic('ball') + T('form.bowling') + '</h4>' +
      PlayerForm.bowlingSparklineSVG(form.bowling.last5, { color: color,
        title: T('form.sparkBowlTitle', { name: p.name, scores: bowlFigures.join(', ') || T('form.emptySpark') }),
        emptyText: T('form.emptySpark') }) +
      (bowlFigures.length
        ? '<p class="form-scores">' + esc(num(bowlFigures.join(' · '))) + '</p>' +
          '<p class="small muted">' + T('form.last5Wkts', { n: form.bowling.last5Agg.wickets }) + '</p>'
        : '<p class="small muted">' + T('form.noBowling') + '</p>') +
      (form.bowling.streak ? '<p class="small">' + ic('bolt') + T('form.streakBowl', { n: form.bowling.streak }) + '</p>' : '') +
      '</div></div>' +
      '<h4>' + T('form.last5VsCareer') + '</h4><div class="table-wrap"><table><thead><tr><th></th>' +
      '<th class="num">' + T('form.last5') + '</th><th class="num">' + T('form.career') + '</th></tr></thead><tbody>' +
      '<tr><td>' + T('form.batting') + ' — ' + T('form.runs') + '</td><td class="num"><strong>' + num(form.batting.last5Agg.runs) + '</strong></td>' +
      '<td class="num">' + num(form.batting.career.runs) + '</td></tr>' +
      '<tr><td>' + T('form.batting') + ' — ' + T('form.average') + '</td><td class="num"><strong>' + fnum(form.batting.last5Agg.ave) + '</strong></td>' +
      '<td class="num">' + fnum(form.batting.career.ave) + '</td></tr>' +
      '<tr><td>' + T('form.bowling') + ' — ' + T('form.wickets') + '</td><td class="num"><strong>' + num(form.bowling.last5Agg.wickets) + '</strong></td>' +
      '<td class="num">' + num(form.bowling.career.wickets) + '</td></tr>' +
      '<tr><td>' + T('form.bowling') + ' — ' + T('form.economy') + '</td><td class="num"><strong>' + fnum(form.bowling.last5Agg.econ) + '</strong></td>' +
      '<td class="num">' + fnum(form.bowling.career.econ) + '</td></tr>' +
      '</tbody></table></div>' +
      '<p class="small muted">' + T('form.badgeNote') + '</p></div>';
    return html;
  }
  var CAREER_IDENTITY_NOTE = 'Careers combine every tournament (and standalone matches) you can see. ' +
    'Players are matched across tournaments by name — spelling, spacing and capitalisation aside — ' +
    'so keep a player\u2019s name spelled the same way in every tournament and their career adds up.';

  function viewPlayers(app) {
    var careerData = loadCareerData(app);
    if (!careerData) return;
    var career = careerData.career;
    var careerHasData = career.completedMatches > 0 && career.players.length > 0;
    var html = '<div class="row spread"><h1>Players</h1><span class="csv-actions">' +
      csvButtonHTML('career', 'csv.career', careerHasData) +
      '<a class="btn btn-primary no-print" href="#/compare">' + ic('swap') + T('compare.compareBtn') + '</a></span></div>' +
      '<p class="muted">Career statistics across all tournaments. ' +
      esc(CAREER_IDENTITY_NOTE) + '</p>';
    function wireCareerCsv() {
      wireCsvButtons(app, { career: function () {
        return CsvExport.careerCsv(career.players,
          CsvExport.careerMvpByKey(careerData.sources, careerData.scores,
            { globalSettings: Storage.loadSettings() }));
      } });
    }
    if (!career.completedMatches || !career.players.length) {
      app.innerHTML = html + '<div class="empty"><h3>No careers yet</h3>' +
        '<p>Player careers appear after the first completed match. Score a match to the end and every player\u2019s career starts here.</p></div>';
      wireCareerCsv();
      return;
    }
    var L = career.leaders;
    function leaderCard(title, p, line) {
      return '<div class="card"><h3>' + title + '</h3>' +
        (p ? '<p>' + careerAvatar(p, 'lg') + '<strong>' + playerLink(p) + '</strong> — ' + esc(line) + '</p>' : '<p class="muted">Not yet.</p>') + '</div>';
    }
    html += '<div class="grid grid-2">' +
      leaderCard(ic('cap', { color: '#E65100' }) + 'Most career runs', L.mostRuns, L.mostRuns ? L.mostRuns.bat.runs + ' runs in ' + L.mostRuns.bat.inns + ' innings' : '') +
      leaderCard(ic('cap', { color: '#7B1FA2' }) + 'Most career wickets', L.mostWickets, L.mostWickets ? L.mostWickets.bowl.wkts + ' wickets, best ' + (L.mostWickets.bowl.bbi || '—') : '') +
      leaderCard(ic('trophy') + 'Most Man of the Match awards', L.mostMoms, L.mostMoms ? L.mostMoms.moms + ' awards (' + L.mostMoms.momPoints + ' pts)' : '') +
      leaderCard(ic('jersey') + 'Most matches', L.mostMatches, L.mostMatches ? L.mostMatches.mat + ' matches in ' + L.mostMatches.tournamentNames.length + ' tournament(s)' : '') +
      '</div>';
    html += '<p class="small muted">' + career.playerCount + ' players · ' + career.completedMatches +
      ' completed matches · ' + career.tournamentCount + ' tournament(s) including standalone matches. ' +
      'Tap a player for their full career.</p>';
    html += '<div class="player-tools no-print">' +
      '<input type="text" id="player-search" placeholder="Search player, team or tournament…" aria-label="Search players">' +
      '<select id="player-sort" aria-label="Sort players">' +
      '<option value="runs">Sort: most runs</option><option value="wickets">Sort: most wickets</option>' +
      '<option value="matches">Sort: most matches</option><option value="moms">Sort: most MoM awards</option>' +
      '<option value="fielding">Sort: most fielding dismissals</option><option value="name">Sort: name A–Z</option>' +
      '</select></div><div id="players-body"></div>';
    app.innerHTML = html;
    wireCareerCsv();

    var formByKey = {};
    if (typeof PlayerForm !== 'undefined') {
      career.players.forEach(function (p) { formByKey[p.key] = PlayerForm.formForPlayer(p); });
    }
    function teamList(p) {
      var names = [];
      p.teams.forEach(function (t) { if (t.teamName && names.indexOf(t.teamName) === -1) names.push(t.teamName); });
      return names.join(', ') || '—';
    }
    function renderBody() {
      var q = $('#player-search').value;
      var mode = $('#player-sort').value;
      var filtered = Career.filterPlayers(career.players, q);
      var body = $('#players-body');
      if (!filtered.length) {
        body.innerHTML = '<div class="empty">No players match \u201C' + esc(q) + '\u201D. Try a player, team or tournament name.</div>';
        return;
      }
      var directory = Career.sortPlayers(filtered, mode);
      var out = '<div class="card"><h3>All players</h3><div class="table-wrap"><table><thead><tr>' +
        '<th>Player</th><th>' + T('form.formCol') + '</th><th>' + T('form.trendCol') + '</th><th>Teams</th><th class="num">Tournaments</th><th class="num">Mat</th><th class="num">Runs</th>' +
        '<th class="num">Wkts</th><th class="num">Fielding</th><th class="num">MoM</th></tr></thead><tbody>' +
        directory.map(function (p) {
          var pf = formByKey[p.key];
          return '<tr><td>' + careerAvatar(p) + '<strong>' + playerLink(p) + '</strong></td>' +
            '<td>' + (pf ? formBadgeHTML(pf.overall) : '—') + '</td>' +
            '<td class="form-trend-cell">' + (pf ? formBatSpark(p, pf, true) : '—') + '</td><td>' + esc(teamList(p)) + '</td>' +
            '<td class="num">' + p.tournamentNames.length + '</td><td class="num">' + p.mat + '</td>' +
            '<td class="num"><strong>' + p.bat.runs + '</strong></td><td class="num"><strong>' + p.bowl.wkts + '</strong></td>' +
            '<td class="num">' + p.field.total + '</td><td class="num">' + p.moms + '</td></tr>';
        }).join('') + '</tbody></table></div></div>';

      var batting = Career.battingTable(filtered);
      out += '<div class="card"><h3>Career batting</h3>';
      out += batting.length ? '<div class="table-wrap"><table><thead><tr><th>Player</th><th class="num">Mat</th><th class="num">Inns</th>' +
        '<th class="num">NO</th><th class="num">Runs</th><th class="num">HS</th><th class="num">Ave</th><th class="num">BF</th><th class="num">SR</th>' +
        '<th class="num">100s</th><th class="num">50s</th><th class="num">4s</th><th class="num">6s</th><th class="num">Ducks</th></tr></thead><tbody>' +
        batting.map(function (p) {
          var b = p.bat;
          return '<tr><td>' + careerAvatar(p) + playerLink(p) + (L.mostRuns && p.key === L.mostRuns.key ? ' ' + ic('cap', { color: '#E65100' }) : '') + '</td>' +
            '<td class="num">' + p.mat + '</td><td class="num">' + b.inns + '</td><td class="num">' + b.no + '</td>' +
            '<td class="num"><strong>' + b.runs + '</strong></td><td class="num">' + b.hs + (b.hsNotOut ? '*' : '') + '</td>' +
            '<td class="num">' + cnum(b.ave) + '</td><td class="num">' + b.bf + '</td><td class="num">' + cnum(b.sr, 1) + '</td>' +
            '<td class="num">' + b.hundreds + '</td><td class="num">' + b.fifties + '</td><td class="num">' + b.fours + '</td>' +
            '<td class="num">' + b.sixes + '</td><td class="num">' + b.ducks + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<div class="empty">No batting yet.</div>';
      out += '</div>';

      var bowling = Career.bowlingTable(filtered);
      out += '<div class="card"><h3>Career bowling</h3>';
      out += bowling.length ? '<div class="table-wrap"><table><thead><tr><th>Player</th><th class="num">Mat</th><th class="num">Inns</th>' +
        '<th class="num">Overs</th><th class="num">Mdns</th><th class="num">Runs</th><th class="num">Wkts</th><th class="num">BBI</th>' +
        '<th class="num">Ave</th><th class="num">Econ</th><th class="num">SR</th><th class="num">5w</th></tr></thead><tbody>' +
        bowling.map(function (p) {
          var b = p.bowl;
          return '<tr><td>' + careerAvatar(p) + playerLink(p) + (L.mostWickets && p.key === L.mostWickets.key ? ' ' + ic('cap', { color: '#7B1FA2' }) : '') + '</td>' +
            '<td class="num">' + p.mat + '</td><td class="num">' + b.inns + '</td><td class="num">' + b.overs + '</td>' +
            '<td class="num">' + b.maidens + '</td><td class="num">' + b.runs + '</td><td class="num"><strong>' + b.wkts + '</strong></td>' +
            '<td class="num">' + esc(b.bbi || '—') + '</td><td class="num">' + cnum(b.ave) + '</td><td class="num">' + cnum(b.econ) + '</td>' +
            '<td class="num">' + cnum(b.sr, 1) + '</td><td class="num">' + b.fiveWicketHauls + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<div class="empty">No bowling yet.</div>';
      out += '</div>';

      var fielding = Career.fieldingTable(filtered);
      if (fielding.length) {
        out += '<div class="card"><h3>Career fielding</h3><div class="table-wrap"><table><thead><tr><th>Player</th>' +
          '<th class="num">Catches</th><th class="num">Stumpings</th><th class="num">Run-outs</th><th class="num">Total</th></tr></thead><tbody>' +
          fielding.map(function (p) {
            return '<tr><td>' + careerAvatar(p) + playerLink(p) + '</td><td class="num">' + p.field.catches + '</td>' +
              '<td class="num">' + p.field.stumpings + '</td><td class="num">' + p.field.runouts + '</td>' +
              '<td class="num"><strong>' + p.field.total + '</strong></td></tr>';
          }).join('') + '</tbody></table></div></div>';
      }
      body.innerHTML = out;
    }
    $('#player-search').addEventListener('input', renderBody);
    $('#player-sort').addEventListener('change', renderBody);
    renderBody();
  }

  function viewPlayer(app, key) {
    var careerData = loadCareerData(app);
    if (!careerData) return;
    var career = careerData.career;
    var p = Career.findPlayer(career.players, key);
    if (!p) {
      app.innerHTML = '<div class="empty"><h2>Player not found</h2>' +
        '<p>No career matches this player in the tournaments you can see. Careers start after a completed match.</p>' +
        '<p><a href="#/players">All players</a></p></div>';
      return;
    }
    var b = p.bat, bw = p.bowl;
    var html = '<p class="small"><a href="#/players">← All players</a></p>' +
      '<div class="card"><h1>' + careerAvatar(p, 'xl') + esc(p.name) + '</h1>' +
      '<div class="team-pills">' + p.teams.map(function (t) {
        var tc = TeamColors.fallbackColor(t.teamName || '');
        return '<span class="team-pill"><span class="team-dot" style="background:' + tc + '" aria-hidden="true"></span>' +
          esc(t.teamName || '—') + ' · ' + esc(t.tournamentName) + '</span>';
      }).join('') + '</div>' +
      '<p class="player-meta">' + p.mat + ' matches · ' + p.tournamentNames.length + ' tournament(s)' +
      (p.firstDate ? ' · ' + fmtDate(p.firstDate) + ' → ' + fmtDate(p.lastDate) : '') +
      ' · ' + ic('trophy') + p.moms + ' Man of the Match award(s)' + (p.moms ? ' (' + p.momPoints + ' pts)' : '') + '</p>' +
      '<p class="no-print"><a class="btn" href="#/compare/' + encodeURIComponent(p.key) + '">' + ic('swap') + T('compare.compareBtn') + '</a></p>' +
      (p.nameVariants.length > 1
        ? '<p class="small muted">Also recorded as: ' + esc(p.nameVariants.join(', ')) + ' — matched as one career.</p>' : '') +
      '</div>';
    html += '<div class="grid grid-2">' +
      '<div class="card"><h3>Batting</h3><p><strong>' + b.runs + ' runs</strong> · HS ' + b.hs + (b.hsNotOut ? '*' : '') +
      ' · Ave ' + cnum(b.ave) + ' · SR ' + cnum(b.sr, 1) + '</p><p class="small muted">' + b.inns + ' innings, ' + b.no +
      ' not out, ' + b.hundreds + ' hundred(s), ' + b.fifties + ' fifty(ies), ' + b.fours + ' fours, ' + b.sixes + ' sixes, ' + b.ducks + ' duck(s)</p></div>' +
      '<div class="card"><h3>Bowling</h3><p><strong>' + bw.wkts + ' wickets</strong> · BBI ' + esc(bw.bbi || '—') +
      ' · Ave ' + cnum(bw.ave) + ' · Econ ' + cnum(bw.econ) + '</p><p class="small muted">' + bw.overs + ' overs, ' + bw.maidens +
      ' maiden(s), ' + bw.fiveWicketHauls + ' five-wicket haul(s) · Fielding: ' + p.field.catches + ' catch(es), ' +
      p.field.stumpings + ' stumping(s), ' + p.field.runouts + ' run-out(s)</p></div></div>';

    html += formCardHTML(p);

    if (typeof Dismissals !== 'undefined') {
      var disProfile = Dismissals.playerDismissals(careerData.sources, careerData.scores,
        { globalSettings: Storage.loadSettings() }, p.key);
      var disProfileHTML = Dismissals.profileHTML(disProfile, { t: T, num: num });
      if (disProfileHTML) {
        html += '<div class="card dismissal-card"><h3>' + ic('target') + T('dismissal.profileTitle') + '</h3>' +
          disProfileHTML + '</div>';
      }
    }

    if (typeof Records !== 'undefined') {
      var held = Records.recordsForPlayer(computeRecordsNow(), p.key);
      if (held.length) {
        html += '<div class="card"><h3>' + ic('book') + 'Records held</h3><div class="record-held">' +
          held.map(function (r) {
            return '<span class="team-pill">' + ic(r.icon) + ' ' + esc(r.title) + ': <strong>' + esc(r.figure) + '</strong>' +
              (r.matchId ? ' · <a href="#/match/' + r.matchId + '">' + fmtDate(r.date) + '</a>' : '') + '</span>';
          }).join('') + '</div><p class="small muted">All-time records across every tournament you can view — see the <a href="#/records">record book</a>.</p></div>';
      }
    }
    html += '<div class="card"><h3>By tournament</h3><div class="table-wrap"><table><thead><tr><th>Tournament</th><th>Team</th>' +
      '<th class="num">Mat</th><th class="num">Inns</th><th class="num">Runs</th><th class="num">HS</th><th class="num">Ave</th>' +
      '<th class="num">Wkts</th><th class="num">BBI</th><th class="num">Econ</th><th class="num">Fielding</th><th class="num">MoM</th></tr></thead><tbody>' +
      p.breakdown.map(function (bd) {
        var tCell = bd.sourceId && bd.sourceId !== '__standalone__'
          ? '<a href="#/tournament/' + bd.sourceId + '?tab=stats">' + esc(bd.tournamentName) + '</a>' : esc(bd.tournamentName);
        return '<tr><td>' + tCell + '</td><td>' + esc(bd.teamName || '—') + '</td>' +
          '<td class="num">' + bd.bat.mat + '</td><td class="num">' + bd.bat.inns + '</td>' +
          '<td class="num"><strong>' + bd.bat.runs + '</strong></td><td class="num">' + bd.bat.hs + (bd.bat.hsNotOut ? '*' : '') + '</td>' +
          '<td class="num">' + cnum(bd.bat.ave) + '</td><td class="num"><strong>' + bd.bowl.wkts + '</strong></td>' +
          '<td class="num">' + esc(bd.bowl.bbi || '—') + '</td><td class="num">' + cnum(bd.bowl.econ) + '</td>' +
          '<td class="num">' + bd.field.total + '</td><td class="num">' + bd.moms + '</td></tr>';
      }).join('') + '</tbody></table></div></div>';

    function batCell(line) {
      if (!line.batting) return 'DNB';
      var x = line.batting;
      return '<strong>' + x.runs + (x.out ? '' : '*') + '</strong> (' + x.balls + 'b' +
        (x.fours || x.sixes ? ', ' + x.fours + '×4 ' + x.sixes + '×6' : '') + ')';
    }
    function bowlCell(line) {
      if (!line.bowling) return '—';
      var x = line.bowling;
      return '<strong>' + x.wickets + '/' + x.runs + '</strong> (' + x.overs + ' ov' +
        (x.maidens ? ', ' + x.maidens + ' mdn' : '') + ')';
    }
    function fieldCell(line) {
      var parts = [];
      if (line.field.catches) parts.push(line.field.catches + ' ct');
      if (line.field.stumpings) parts.push(line.field.stumpings + ' st');
      if (line.field.runouts) parts.push(line.field.runouts + ' ro');
      return parts.length ? parts.join(', ') : '—';
    }
    html += '<div class="card"><h3>Match by match</h3>';
    html += p.matches.length ? '<div class="table-wrap"><table><thead><tr><th>Date</th><th>Match</th><th>Tournament</th>' +
      '<th>Batting</th><th>Bowling</th><th>Fielding</th><th>MoM</th></tr></thead><tbody>' +
      p.matches.map(function (line) {
        var title = (line.teamName || '—') + ' vs ' + (line.opponentName || '—');
        return '<tr><td>' + fmtDate(line.date) + '</td>' +
          '<td><a href="#/match/' + line.matchId + '">' + esc(title) + '</a>' +
          (line.resultText ? '<div class="small muted">' + esc(line.resultText) + '</div>' : '') + '</td>' +
          '<td>' + esc(line.tournamentName) + '</td><td>' + batCell(line) + '</td><td>' + bowlCell(line) + '</td>' +
          '<td>' + fieldCell(line) + '</td><td>' + (line.mom ? '<span class="badge">' + ic('trophy') + line.momPoints + ' pts</span>' : '—') + '</td></tr>';
      }).join('') + '</tbody></table></div>'
      : '<div class="empty">No completed matches yet.</div>';
    html += '</div><p class="small muted">' + esc(CAREER_IDENTITY_NOTE) + ' Super-over balls never count in careers, matching tournament stats.</p>';
    app.innerHTML = html;
  }

  /* ---------- Player comparison (v9.32.0) ---------- */
  // Two careers side by side over the same visible scope as the
  // Players page (careerSources): tournaments the viewer can see
  // plus standalone matches. All figures come from
  // js/playercompare.js over the loaded career data.
  function compareTeamNames(p) {
    var names = [];
    (p.teams || []).forEach(function (t) { if (t.teamName && names.indexOf(t.teamName) === -1) names.push(t.teamName); });
    return names;
  }
  function compareAvatar(p, bg) {
    var av = TeamColors.avatarForPlayer(p.name, bg);
    return '<span class="compare-avatar"' + avatarStyle(av.bg) + ' aria-hidden="true">' + esc(av.initials) + '</span>';
  }
  function compareDefaults(career, presetKey) {
    var players = career.players || [];
    var preset = presetKey ? Career.findPlayer(players, PlayerCompare.resolveKey(presetKey)) : null;
    var a = preset || players[0] || null;
    var b = null;
    players.forEach(function (p) { if (!b && a && p.key !== a.key) b = p; });
    return { aKey: a ? a.key : null, bKey: b ? b.key : null };
  }
  function compareOptionsHTML(players, selectedKey) {
    return players.map(function (p) {
      var teams = compareTeamNames(p).join(', ');
      return '<option value="' + esc(p.key) + '"' + (p.key === selectedKey ? ' selected' : '') + '>' +
        esc(p.name) + (teams ? ' — ' + esc(teams) : '') + '</option>';
    }).join('');
  }
  function comparePickerHTML(career, selA, selB, withPrint) {
    var dir = PlayerCompare.directory(career);
    function picker(side, label, sel) {
      return '<div class="compare-picker-side"><label for="compare-player-' + side + '">' + esc(label) + '</label>' +
        '<input type="search" id="compare-search-' + side + '" class="compare-search" placeholder="' +
        esc(T('compare.searchPlaceholder')) + '" aria-label="' + esc(label) + '">' +
        '<select id="compare-player-' + side + '" aria-label="' + esc(label) + '">' +
        compareOptionsHTML(dir, sel) + '</select></div>';
    }
    return '<div class="card no-print"><h3>' + ic('swap') + T('compare.pickTitle') + '</h3>' +
      '<div class="compare-picker">' +
      picker('a', T('compare.playerA'), selA) +
      '<span class="h2h-vs-label">' + esc(T('common.vs')) + '</span>' +
      picker('b', T('compare.playerB'), selB) +
      '<div class="compare-picker-actions">' +
      '<button class="btn btn-primary" id="compare-go" type="button">' + T('compare.compareBtn') + '</button>' +
      '<button class="btn" id="compare-swap" type="button">' + ic('swap') + T('compare.swapBtn') + '</button>' +
      (withPrint ? '<button class="btn" id="compare-print" type="button">' + ic('print') + T('compare.printBtn') + '</button>' : '') +
      '</div></div>' +
      '<p class="small muted">' + T('compare.pickHint') + '</p></div>';
  }
  function wireComparePicker(career) {
    var dir = PlayerCompare.directory(career);
    function fill(side) {
      var search = $('#compare-search-' + side), select = $('#compare-player-' + side);
      if (!search || !select) return;
      var current = select.value;
      var filtered = Career.filterPlayers(dir, search.value);
      select.innerHTML = compareOptionsHTML(filtered, current);
      if (filtered.some(function (p) { return p.key === current; })) select.value = current;
      else if (filtered.length) select.value = filtered[0].key;
    }
    ['a', 'b'].forEach(function (side) {
      var search = $('#compare-search-' + side);
      if (search) search.addEventListener('input', function () { fill(side); });
    });
    function go() {
      var ka = $('#compare-player-a').value, kb = $('#compare-player-b').value;
      if (!ka || !kb || ka === kb) { toast(T('compare.pickDifferent'), 'error'); return; }
      navigate(PlayerCompare.compareHref(ka, kb));
    }
    var goBtn = $('#compare-go');
    if (goBtn) goBtn.onclick = go;
    var swapBtn = $('#compare-swap');
    if (swapBtn) swapBtn.onclick = function () {
      var sa = $('#compare-player-a'), sb = $('#compare-player-b');
      var tmp = sa.value; sa.value = sb.value; sb.value = tmp;
      go();
    };
    var printBtn = $('#compare-print');
    if (printBtn) printBtn.onclick = function () { window.print(); };
  }

  function viewCompare(app, presetKey) {
    var data = loadCareerData(app);
    if (!data) return;
    var career = data.career;
    var html = '<h1>' + T('compare.title') + '</h1><p class="muted">' + T('compare.sub') + '</p>';
    if (!career.completedMatches || career.players.length < 2) {
      app.innerHTML = html + '<div class="empty"><h3>' + T('compare.needTwoTitle') + '</h3><p>' +
        T('compare.needTwoBody') + '</p><p><a href="#/players">' + T('compare.allPlayers') + '</a></p></div>';
      return;
    }
    var defs = compareDefaults(career, presetKey);
    html += comparePickerHTML(career, defs.aKey, defs.bKey, false);
    html += '<div class="card"><h3>' + ic('users') + T('compare.allPlayers') + '</h3><div class="compare-chips">' +
      career.players.slice(0, 12).map(function (p) {
        return '<span class="team-pill">' + careerAvatar(p) + playerLink(p) +
          ' <a href="#/compare/' + encodeURIComponent(p.key) + '">' + T('compare.compareBtn') + '</a></span>';
      }).join('') + '</div>' +
      '<p class="small muted">' + T('compare.identityNote') + '</p></div>';
    app.innerHTML = html;
    wireComparePicker(career);
  }

  function compareSectionHTML(section, a, b) {
    var icons = { batting: 'bat', bowling: 'target', fielding: 'shield', impact: 'trophy' };
    function cell(text, isBetter) {
      return '<td class="num' + (isBetter ? ' compare-better' : '') + '"' +
        (isBetter ? ' title="' + esc(T('compare.better')) + '"' : '') + '>' +
        '<span class="compare-value">' + num(text) + '</span>' +
        (isBetter ? ic('check', { size: 13 }) : '') + '</td>';
    }
    var html = '<div class="card compare-section"><h3>' + ic(icons[section.id] || 'star') +
      T('compare.section.' + section.id) + '</h3>' +
      '<div class="table-wrap"><table class="compare-table"><thead><tr>' +
      '<th class="num">' + esc(a.name) + '</th><th></th><th class="num">' + esc(b.name) + '</th>' +
      '</tr></thead><tbody>' +
      section.rows.map(function (r) {
        return '<tr>' + cell(r.aText, r.better === 'a') +
          '<th scope="row"' + (r.lowerBetter ? ' title="' + esc(T('compare.lowerBetterNote')) + '"' : '') + '>' +
          T('compare.row.' + r.id) + '</th>' + cell(r.bText, r.better === 'b') + '</tr>';
      }).join('') + '</tbody></table></div>';
    if (section.id === 'batting') html += '<p class="small muted">' + T('compare.averageNote') + '</p>';
    if (section.id === 'bowling') html += '<p class="small muted">' + T('compare.lowerBetterNote') + ' ' + T('compare.averageNote') + '</p>';
    if (section.id === 'impact') html += '<p class="small muted">' + T('compare.mvpNote') + '</p>';
    return html + '</div>';
  }
  function compareDirectionHTML(bowler, batter, dir) {
    function line(label, v) {
      return '<tr><th scope="row">' + esc(label) + '</th><td class="num">' + num(v) + '</td></tr>';
    }
    return '<div class="compare-direction"><h4>' +
      esc(T('compare.bowlingTo', { bowler: bowler.name, batter: batter.name })) + '</h4>' +
      '<div class="table-wrap"><table class="compare-matchup-table"><tbody>' +
      line(T('compare.ballsFaced'), dir.balls) +
      line(T('compare.runsScored'), dir.runs) +
      line(T('compare.runsConceded'), dir.conceded) +
      line(T('compare.wicketsTaken'), dir.wickets) +
      (dir.runOuts ? line(T('compare.runOuts'), dir.runOuts) : '') +
      line(T('compare.fours'), dir.fours) +
      line(T('compare.sixes'), dir.sixes) +
      line(T('compare.dots'), dir.dots) +
      '</tbody></table></div></div>';
  }
  function compareMatchupHTML(model) {
    var a = model.a, b = model.b, mu = model.matchup;
    var html = '<div class="card compare-matchup"><h3>' + ic('swords') + T('compare.matchupTitle') + '</h3>' +
      '<p class="small muted">' + T('compare.matchupSub') + '</p>';
    if (!mu || !mu.faced) {
      return html + '<div class="empty"><h3>' + T('compare.matchupNeverTitle') + '</h3><p>' +
        esc(T('compare.matchupNeverBody', { a: a.name, b: b.name })) + '</p></div></div>';
    }
    html += '<div class="grid grid-2">' +
      compareDirectionHTML(a, b, mu.aBowlingToB) +
      compareDirectionHTML(b, a, mu.bBowlingToA) + '</div>';
    if (mu.meetings.length) {
      html += '<h4>' + T('compare.meetings') + '</h4><div class="table-wrap"><table><thead><tr>' +
        '<th>' + esc(T('activity.when')) + '</th><th></th></tr></thead><tbody>' +
        mu.meetings.map(function (mt) {
          var lines = [];
          if (mt.aBowlingToB.balls) lines.push(esc(a.name) + ' → ' + esc(b.name) + ': ' +
            esc(T('compare.meetingBalls', { balls: mt.aBowlingToB.balls, runs: mt.aBowlingToB.runs, wkts: mt.aBowlingToB.wickets })));
          if (mt.bBowlingToA.balls) lines.push(esc(b.name) + ' → ' + esc(a.name) + ': ' +
            esc(T('compare.meetingBalls', { balls: mt.bBowlingToA.balls, runs: mt.bBowlingToA.runs, wkts: mt.bBowlingToA.wickets })));
          return '<tr><td>' + fmtDate(mt.date) + '</td><td><a href="#/match/' + mt.matchId + '">' +
            esc(mt.tournamentName) + '</a><div class="small muted">' + lines.join('<br>') + '</div></td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    return html + '</div>';
  }

  function viewComparePair(app, rawA, rawB) {
    var data = loadCareerData(app);
    if (!data) return;
    var career = data.career;
    var model = PlayerCompare.buildFromCareer(career, data.sources, data.scores,
      { globalSettings: Storage.loadSettings() }, rawA, rawB);
    var back = '<p class="small"><a href="#/compare">← ' + T('compare.backToCompare') + '</a>' +
      ' · <a href="#/players">' + T('compare.allPlayers') + '</a></p>';

    if (model.state === 'same') {
      var defs = compareDefaults(career, model.keyA);
      app.innerHTML = back + '<div class="empty"><h2>' + T('compare.sameTitle') + '</h2>' +
        '<p>' + careerAvatar(model.a, 'lg') + '<strong>' + esc(model.a.name) + '</strong></p>' +
        '<p>' + esc(T('compare.sameBody', { name: model.a.name })) + '</p>' +
        '<p><a class="btn" href="' + playerHref(model.a) + '">' + esc(T('compare.viewProfile', { name: model.a.name })) + '</a></p></div>' +
        (career.players.length >= 2 ? comparePickerHTML(career, defs.aKey, defs.bKey, false) : '');
      if (career.players.length >= 2) wireComparePicker(career);
      return;
    }
    if (model.state === 'unknown') {
      var known = model.a || model.b;
      var unknownNames = model.unknownKeys.map(function (k) { return k === model.keyA ? rawA : rawB; });
      var html = back + '<div class="empty"><h2>' + T('compare.unknownTitle') + '</h2>' +
        unknownNames.map(function (n) {
          return '<p>' + esc(T('compare.unknownBody', { name: n })) + '</p>';
        }).join('') +
        (known ? '<p>' + careerAvatar(known, 'lg') + '<strong>' + playerLink(known) + '</strong> — ' +
          esc(T('compare.heroSub', { mat: known.mat, tournaments: known.tournamentNames.length })) + '</p>' +
          '<p><a class="btn" href="#/compare/' + encodeURIComponent(known.key) + '">' + T('compare.chooseAnother') + '</a></p>' : '') +
        '<p><a href="#/players">' + T('compare.allPlayers') + '</a></p></div>';
      if (career.players.length >= 2) {
        var udefs = compareDefaults(career, known ? known.key : null);
        html += comparePickerHTML(career, udefs.aKey, udefs.bKey, false);
      }
      app.innerHTML = html;
      if (career.players.length >= 2) wireComparePicker(career);
      return;
    }

    var a = model.a, b = model.b, wins = model.wins;
    var pairCols = TeamColors.pairColors(compareTeamNames(a)[0] || a.name, compareTeamNames(b)[0] || b.name);
    var leadsText = model.leader
      ? T('compare.leadsLine', { a: model.leader === 'a' ? a.name : b.name, b: model.leader === 'a' ? b.name : a.name,
          aw: Math.max(wins.a, wins.b), bw: Math.min(wins.a, wins.b) })
      : T('compare.levelLine', { aw: wins.a, bw: wins.b });
    function heroSide(p, bg) {
      var teams = compareTeamNames(p).join(', ');
      return '<div class="compare-side">' + compareAvatar(p, bg) +
        '<div class="compare-name"><a href="' + playerHref(p) + '">' + esc(p.name) + '</a></div>' +
        '<div class="compare-sub">' + esc(T('compare.heroSub', { mat: p.mat, tournaments: p.tournamentNames.length })) +
        (teams ? '<br>' + esc(teams) : '') + '</div></div>';
    }
    var html2 = back + comparePickerHTML(career, model.keyA, model.keyB, true) +
      '<div class="compare-hero">' + heroSide(a, pairCols.a) +
      '<div class="compare-center"><div class="compare-score">' + num(wins.a) + ' – ' + num(wins.b) + '</div>' +
      '<div class="compare-summary">' + esc(leadsText) + '</div>' +
      '<div class="compare-sub">' + esc(T('compare.rowsWon')) + ' · ' + esc(T('compare.tiedRows', { n: wins.tied })) + '</div></div>' +
      heroSide(b, pairCols.b) + '</div>';

    var pct = function (n) { return wins.total ? Math.round(n * 1000 / wins.total) / 10 : 0; };
    html2 += '<div class="card"><h3>' + T('compare.whoLeads') + '</h3>' +
      '<div class="h2h-bar" role="img" aria-label="' + esc(leadsText) + '">' +
      '<span class="h2h-bar-a" style="width:' + pct(wins.a) + '%;background:' + pairCols.a + '"></span>' +
      '<span class="h2h-bar-drawn" style="width:' + pct(wins.tied) + '%"></span>' +
      '<span class="h2h-bar-b" style="width:' + pct(wins.b) + '%;background:' + pairCols.b + '"></span></div>' +
      '<div class="h2h-legend"><span><span class="chart-swatch chart-series-1" style="background:' + pairCols.a + '"></span> ' +
      esc(a.name) + ' ' + num(wins.a) + '</span>' +
      (wins.tied ? '<span><span class="chart-swatch h2h-swatch-drawn"></span> ' + esc(T('compare.tiedRows', { n: wins.tied })) + '</span>' : '') +
      '<span><span class="chart-swatch chart-series-2" style="background:' + pairCols.b + '"></span> ' +
      esc(b.name) + ' ' + num(wins.b) + '</span></div></div>';

    model.sections.forEach(function (sec) { html2 += compareSectionHTML(sec, a, b); });
    html2 += compareMatchupHTML(model);
    html2 += '<div class="row no-print"><a class="btn" href="' + playerHref(a) + '">' +
      esc(T('compare.viewProfile', { name: a.name })) + '</a>' +
      '<a class="btn" href="' + playerHref(b) + '">' + esc(T('compare.viewProfile', { name: b.name })) + '</a></div>' +
      '<p class="small muted">' + T('compare.identityNote') + '</p>';
    app.innerHTML = html2;
    wireComparePicker(career);
  }

  /* ---------- Head-to-head (team rivalries) ---------- */
  // Returns the computed rivalries, or null after scheduling a
  // re-render once missing scorecards have loaded (server mode).
  // Completed scores feed the records; live scores show the current
  // meeting's score, so both are preloaded.
  function loadHeadToHead(app) {
    var sources = careerSources();
    var missing = [];
    sources.forEach(function (src) {
      src.matches.forEach(function (m) {
        if ((m.status === 'completed' || m.status === 'live') && !Storage.scoreLoaded(m.id)) missing.push(m.id);
      });
    });
    if (missing.length) {
      app.innerHTML = '<div class="empty">Loading head-to-head records…</div>';
      var tok = renderToken;
      Storage.ensureScores(missing).then(function () { if (tok === renderToken) render(); });
      return null;
    }
    var scores = {};
    sources.forEach(function (src) {
      src.matches.forEach(function (m) { var sc = Storage.loadScore(m.id); if (sc) scores[m.id] = sc; });
    });
    return HeadToHead.computeHeadToHead(sources, scores, { globalSettings: Storage.loadSettings() });
  }
  function h2hHref(keyA, keyB) {
    return '#/headtohead/' + encodeURIComponent(keyA) + '/' + encodeURIComponent(keyB);
  }
  // Head-to-head link for a match's two teams, or null when either
  // team is not a known team record (orphan data has no stable key).
  function headToHeadHref(t, m) {
    if (!m.teamAId || !m.teamBId) return null;
    var knownA = (t.teams || []).some(function (x) { return x.id === m.teamAId; });
    var knownB = (t.teams || []).some(function (x) { return x.id === m.teamBId; });
    if (!knownA || !knownB) return null;
    var ka = HeadToHead.keyForTeamName(teamName(t, m.teamAId));
    var kb = HeadToHead.keyForTeamName(teamName(t, m.teamBId));
    if (!ka || !kb || ka === kb) return null;
    return h2hHref(ka, kb);
  }
  function h2hAvatar(name, large, color) {
    return '<span class="team-avatar' + (large ? ' team-avatar-lg' : '') + '"' +
      avatarStyle(color || TeamColors.fallbackColor(name)) + ' aria-hidden="true">' +
      esc(Hub.teamInitials(name)) + '</span>';
  }
  function h2hScoreText(meeting, key, name) {
    var s = meeting.scores[key];
    return s ? esc(name) + ' ' + s.runs + '/' + s.wickets + ' (' + s.overs + ' ov)' : null;
  }
  function h2hMeetingScores(meeting, keyA, nameA, keyB, nameB) {
    var parts = [h2hScoreText(meeting, keyA, nameA), h2hScoreText(meeting, keyB, nameB)]
      .filter(function (x) { return x; });
    return parts.length ? parts.join(' · ') : '—';
  }

  function viewHeadToHead(app) {
    var h2h = loadHeadToHead(app);
    if (!h2h) return;
    var html = '<h1>Head-to-Head</h1><p class="muted">Team rivalries across every tournament you can view: ' +
      'past meetings, who leads, and the players who shine in the fixture. ' + esc(HeadToHead.IDENTITY_NOTE) + '</p>';
    if (h2h.teamCount < 2) {
      app.innerHTML = html + '<div class="empty"><h3>No rivalries yet</h3>' +
        '<p>Head-to-head records appear once at least two teams exist. Create a tournament with two teams and score their first match.</p></div>';
      return;
    }
    var topPair = h2h.pairs[0] || null;
    function teamOptions(selectedKey) {
      return h2h.teams.map(function (t) {
        return '<option value="' + esc(t.key) + '"' + (t.key === selectedKey ? ' selected' : '') + '>' + esc(t.name) + '</option>';
      }).join('');
    }
    html += '<div class="card no-print"><h3>Compare two teams</h3>' +
      '<div class="h2h-picker">' +
      '<select id="h2h-team-a" aria-label="First team">' + teamOptions(topPair ? topPair.aKey : h2h.teams[0].key) + '</select>' +
      '<span class="h2h-vs-label">vs</span>' +
      '<select id="h2h-team-b" aria-label="Second team">' + teamOptions(topPair ? topPair.bKey : h2h.teams[1].key) + '</select>' +
      '<button class="btn btn-primary" id="h2h-go" type="button">View head-to-head</button></div>' +
      '<p class="small muted">Any two teams work — even if they have never met, you will see both records side by side.</p></div>';

    html += '<div class="card"><h3>' + ic('swords') + 'Rivalries</h3>';
    if (!h2h.pairs.length) {
      html += '<div class="empty">No fixtures between any two teams yet. Add a match and the rivalry starts here.</div>';
    } else {
      html += '<div class="table-wrap"><table><thead><tr><th>Matchup</th><th class="num">Played</th><th>Record</th><th>Last meeting</th><th>Next</th></tr></thead><tbody>' +
        h2h.pairs.map(function (p) {
          var last = p.lastMeeting
            ? fmtDate(p.lastMeeting.date) + '<div class="small muted">' + esc(p.lastMeeting.resultText || '') + '</div>'
            : '—';
          var next = p.liveMeeting
            ? '<span class="badge badge-live">' + ic('live', { size: 11 }) + 'LIVE</span> <a href="#/match/' + p.liveMeeting.matchId + '">Watch</a>'
            : (p.nextMeeting ? fmtDate(p.nextMeeting.date) : '—');
          return '<tr><td>' + h2hAvatar(p.aName) + ' <a href="' + h2hHref(p.aKey, p.bKey) + '"><strong>' +
            esc(p.aName) + ' vs ' + esc(p.bName) + '</strong></a></td>' +
            '<td class="num">' + p.played + '</td><td>' + esc(p.summary) + '</td>' +
            '<td>' + last + '</td><td>' + next + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    html += '</div>';

    html += '<div class="card"><h3>Teams</h3><div class="table-wrap"><table><thead><tr><th>Team</th><th>Tournaments</th>' +
      '<th class="num">P</th><th class="num">W</th><th class="num">L</th><th class="num">T</th><th class="num">NR</th><th class="num">Win %</th></tr></thead><tbody>' +
      h2h.teams.map(function (t) {
        var r = t.record;
        return '<tr><td>' + h2hAvatar(t.name) + ' <strong>' + esc(t.name) + '</strong>' +
          (t.nameVariants.length > 1 ? '<div class="small muted">also: ' + esc(t.nameVariants.join(', ')) + '</div>' : '') + '</td>' +
          '<td>' + esc(t.tournaments.join(', ')) + '</td>' +
          '<td class="num">' + r.P + '</td><td class="num"><strong>' + r.W + '</strong></td><td class="num">' + r.L + '</td>' +
          '<td class="num">' + r.T + '</td><td class="num">' + r.NR + '</td>' +
          '<td class="num">' + (r.P ? Math.round(r.W * 100 / r.P) + '%' : '—') + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<p class="small muted">' + h2h.completedMatches + ' completed matches across ' + h2h.teamCount +
      ' teams. Wins count completed matches only; a super-over decider counts as a win, super-over runs never count.</p></div>';
    app.innerHTML = html;
    $('#h2h-go').onclick = function () {
      var ka = $('#h2h-team-a').value, kb = $('#h2h-team-b').value;
      if (ka === kb) { toast('Pick two different teams.', 'error'); return; }
      navigate(h2hHref(ka, kb));
    };
  }

  function viewHeadToHeadPair(app, keyA, keyB) {
    var h2h = loadHeadToHead(app);
    if (!h2h) return;
    var teamA = HeadToHead.findTeam(h2h.teams, keyA);
    var teamB = HeadToHead.findTeam(h2h.teams, keyB);
    if (!teamA || !teamB || keyA === keyB) {
      app.innerHTML = '<div class="empty"><h2>Head-to-head not found</h2>' +
        '<p>Pick two different teams from the tournaments you can view.</p>' +
        '<p><a href="#/headtohead">All rivalries</a></p></div>';
      return;
    }
    var pair = HeadToHead.findPair(h2h.pairs, keyA, keyB);
    var nameA = teamA.name, nameB = teamB.name;
    var pairCols = TeamColors.pairColors(nameA, nameB);
    var statsA = pair ? pair.stats[keyA] : null;
    var statsB = pair ? pair.stats[keyB] : null;
    var winsA = statsA ? statsA.wins : 0, winsB = statsB ? statsB.wins : 0;
    var played = pair ? pair.played : 0;

    var streakLine = '';
    if (pair && pair.streak) {
      var streakName = pair.streak.teamKey === keyA ? nameA : nameB;
      streakLine = ' · ' + ic('fire') + esc(streakName) + ' won the last ' + pair.streak.count +
        (pair.streak.count === 1 ? ' meeting' : ' meetings in a row');
    } else if (pair && pair.lastMeeting && pair.lastMeeting.resultType !== 'win') {
      streakLine = ' · Last meeting: ' + (pair.lastMeeting.resultType === 'tie' ? 'tied' : 'no result');
    }
    var html = '<p class="small"><a href="#/headtohead">← All rivalries</a></p>' +
      '<div class="h2h-hero">' +
      '<div class="h2h-team">' + h2hAvatar(nameA, true, pairCols.a) + '<div class="h2h-team-name">' + esc(nameA) + '</div>' +
      '<div class="h2h-team-sub">' + (statsA ? statsA.wins + ' won · ' + statsA.losses + ' lost' : 'No meetings yet') + '</div></div>' +
      '<div class="h2h-center"><div class="h2h-record">' + winsA + ' – ' + winsB + '</div>' +
      '<div class="h2h-summary">' + esc(pair ? pair.summary : 'These teams have not met yet') + '</div>' +
      '<div class="h2h-sub">' + played + ' completed meeting' + (played === 1 ? '' : 's') + streakLine + '</div></div>' +
      '<div class="h2h-team">' + h2hAvatar(nameB, true, pairCols.b) + '<div class="h2h-team-name">' + esc(nameB) + '</div>' +
      '<div class="h2h-team-sub">' + (statsB ? statsB.wins + ' won · ' + statsB.losses + ' lost' : 'No meetings yet') + '</div></div></div>';

    if (!pair || (!pair.played && !pair.otherMeetings.length)) {
      html += '<div class="empty"><h3>Never met</h3><p>' + esc(nameA) + ' and ' + esc(nameB) +
        ' have no fixtures against each other in the tournaments you can view. Their first meeting will start this record.</p></div>';
      html += '<div class="grid grid-2">' + [teamA, teamB].map(function (t) {
        var r = t.record;
        return '<div class="card"><h3>' + h2hAvatar(t.name) + ' ' + esc(t.name) + '</h3>' +
          '<p>' + r.P + ' played · ' + r.W + ' won · ' + r.L + ' lost · ' + r.T + ' tied · ' + r.NR + ' no result</p>' +
          '<p class="small muted">' + esc(t.tournaments.join(', ')) + '</p></div>';
      }).join('') + '</div>';
      app.innerHTML = html;
      return;
    }

    // Win-share bar (decisive + drawn shares of completed meetings).
    if (played) {
      var drawn = pair.ties + pair.nrs;
      var pct = function (n) { return Math.round(n * 1000 / played) / 10; };
      html += '<div class="card"><h3>Who leads?</h3><div class="h2h-bar" role="img" aria-label="' + esc(pair.summary) + '">' +
        '<span class="h2h-bar-a" style="width:' + pct(winsA) + '%;background:' + pairCols.a + '"></span>' +
        '<span class="h2h-bar-drawn" style="width:' + pct(drawn) + '%"></span>' +
        '<span class="h2h-bar-b" style="width:' + pct(winsB) + '%;background:' + pairCols.b + '"></span></div>' +
        '<div class="h2h-legend"><span><span class="chart-swatch chart-series-1" style="background:' + pairCols.a + '"></span> ' + esc(nameA) + ' ' + winsA + '</span>' +
        (drawn ? '<span><span class="chart-swatch h2h-swatch-drawn"></span> Tied / no result ' + drawn + '</span>' : '') +
        '<span><span class="chart-swatch chart-series-2" style="background:' + pairCols.b + '"></span> ' + esc(nameB) + ' ' + winsB + '</span></div></div>';
    }

    function totalCell(total) {
      if (!total) return '—';
      return '<strong>' + total.runs + '/' + total.wickets + '</strong> (' + total.overs + ' ov)' +
        '<div class="small muted"><a href="#/match/' + total.matchId + '">' + fmtDate(total.date) + '</a> · ' + esc(total.tournamentName) + '</div>';
    }
    function cmpRow(label, a, b) {
      return '<tr><td class="num">' + a + '</td><th scope="row">' + label + '</th><td class="num">' + b + '</td></tr>';
    }
    html += '<div class="card"><h3>Team comparison</h3><div class="table-wrap"><table class="h2h-compare">' +
      '<thead><tr><th class="num">' + esc(nameA) + '</th><th></th><th class="num">' + esc(nameB) + '</th></tr></thead><tbody>' +
      cmpRow('Played', statsA.played, statsB.played) +
      cmpRow('Won', '<strong>' + statsA.wins + '</strong>', '<strong>' + statsB.wins + '</strong>') +
      cmpRow('Win %', statsA.winPct == null ? '—' : Math.round(statsA.winPct) + '%', statsB.winPct == null ? '—' : Math.round(statsB.winPct) + '%') +
      cmpRow('Innings', statsA.innings, statsB.innings) +
      cmpRow('Total runs', statsA.runs, statsB.runs) +
      cmpRow('Average score', cnum(statsA.avgScore, 1), cnum(statsB.avgScore, 1)) +
      cmpRow('Run rate', cnum(statsA.runRate), cnum(statsB.runRate)) +
      cmpRow('Highest total', totalCell(statsA.highest), totalCell(statsB.highest)) +
      cmpRow('Lowest total', totalCell(statsA.lowest), totalCell(statsB.lowest)) +
      cmpRow('Wickets taken', statsA.wicketsTaken, statsB.wicketsTaken) +
      cmpRow('Fours', statsA.fours, statsB.fours) +
      cmpRow('Sixes', statsA.sixes, statsB.sixes) +
      '</tbody></table></div>' +
      '<p class="small muted">Tied: ' + pair.ties + ' · No result: ' + pair.nrs +
      '. Highest/lowest count completed innings only; super-over runs never count.</p></div>';

    if (pair.liveMeeting || pair.nextMeeting) {
      html += '<div class="card"><h3>Coming up</h3>';
      if (pair.liveMeeting) {
        html += '<p><span class="badge badge-live">' + ic('live', { size: 11 }) + 'LIVE</span> <a href="#/match/' + pair.liveMeeting.matchId + '"><strong>' +
          esc(nameA) + ' vs ' + esc(nameB) + '</strong></a> — ' +
          h2hMeetingScores(pair.liveMeeting, keyA, nameA, keyB, nameB) +
          ' <span class="small muted">(' + esc(pair.liveMeeting.tournamentName) + ')</span></p>';
      }
      if (pair.nextMeeting) {
        html += '<p>Next meeting: <a href="#/match/' + pair.nextMeeting.matchId + '"><strong>' + fmtDate(pair.nextMeeting.date) +
          '</strong></a> <span class="small muted">(' + esc(pair.nextMeeting.tournamentName) +
          (pair.nextMeeting.label ? ' · ' + esc(pair.nextMeeting.label) : '') + ')</span></p>';
      }
      html += '</div>';
    }

    html += '<div class="card"><h3>Past meetings</h3>';
    html += pair.meetings.length
      ? '<div class="table-wrap"><table><thead><tr><th>Date</th><th>Match</th><th>Scores</th><th>Result</th><th>MoM</th></tr></thead><tbody>' +
        pair.meetings.map(function (mt) {
          return '<tr><td>' + fmtDate(mt.date) + '</td>' +
            '<td><a href="#/match/' + mt.matchId + '">' + esc(mt.tournamentName) + (mt.label ? ' · ' + esc(mt.label) : '') + '</a></td>' +
            '<td>' + h2hMeetingScores(mt, keyA, nameA, keyB, nameB) + '</td>' +
            '<td>' + (mt.winnerKey ? '<strong>' : '') + esc(mt.resultText || '—') + (mt.winnerKey ? '</strong>' : '') + '</td>' +
            '<td>' + (mt.mom ? '<a href="#/player/' + encodeURIComponent(mt.mom.key) + '">' + esc(mt.mom.name) + '</a> <span class="small muted">(' + mt.mom.points + ' pts)</span>' : '—') + '</td></tr>';
        }).join('') + '</tbody></table></div>'
      : '<div class="empty">No completed meetings yet — the record starts with their first result.</div>';
    html += '</div>';

    function perfLink(p) {
      return '<a href="#/player/' + encodeURIComponent(p.key) + '">' + esc(p.name) + '</a>';
    }
    var bat = HeadToHead.battingLeaders(pair, 8);
    var bowl = HeadToHead.bowlingLeaders(pair, 8);
    var moms = HeadToHead.momLeaders(pair, 5);
    html += '<div class="grid grid-2">' +
      '<div class="card"><h3>' + ic('bat') + 'Best batting in this fixture</h3>' +
      (pair.bestBatting
        ? '<p><strong>' + perfLink(pair.bestBatting) + '</strong> (' + esc(pair.bestBatting.teamName) + ') — <strong>' +
          pair.bestBatting.runs + (pair.bestBatting.out ? '' : '*') + '</strong> off ' + pair.bestBatting.balls +
          ' balls (' + pair.bestBatting.fours + '×4, ' + pair.bestBatting.sixes + '×6)</p>' +
          '<p class="small muted"><a href="#/match/' + pair.bestBatting.matchId + '">' + fmtDate(pair.bestBatting.date) + '</a> · ' + esc(pair.bestBatting.tournamentName) + '</p>'
        : '<p class="muted">No batting yet.</p>') + '</div>' +
      '<div class="card"><h3>' + ic('target') + 'Best bowling in this fixture</h3>' +
      (pair.bestBowling
        ? '<p><strong>' + perfLink(pair.bestBowling) + '</strong> (' + esc(pair.bestBowling.teamName) + ') — <strong>' +
          pair.bestBowling.wickets + '/' + pair.bestBowling.runs + '</strong> (' + pair.bestBowling.overs + ' ov)</p>' +
          '<p class="small muted"><a href="#/match/' + pair.bestBowling.matchId + '">' + fmtDate(pair.bestBowling.date) + '</a> · ' + esc(pair.bestBowling.tournamentName) + '</p>'
        : '<p class="muted">No bowling yet.</p>') + '</div></div>';

    html += '<div class="card"><h3>Most runs in this fixture</h3>';
    html += bat.length
      ? '<div class="table-wrap"><table><thead><tr><th>Player</th><th>Team</th><th class="num">Mat</th><th class="num">Inns</th><th class="num">Runs</th><th class="num">HS</th><th class="num">Ave</th><th class="num">SR</th><th class="num">50s/100s</th></tr></thead><tbody>' +
        bat.map(function (p) {
          return '<tr><td>' + perfLink(p) + '</td><td>' + esc(p.teamName) + '</td>' +
            '<td class="num">' + p.mat + '</td><td class="num">' + p.batInns + '</td>' +
            '<td class="num"><strong>' + p.runs + '</strong></td><td class="num">' + p.hs + (p.hsNotOut ? '*' : '') + '</td>' +
            '<td class="num">' + cnum(p.ave) + '</td><td class="num">' + cnum(p.sr, 1) + '</td>' +
            '<td class="num">' + p.fifties + '/' + p.hundreds + '</td></tr>';
        }).join('') + '</tbody></table></div>'
      : '<div class="empty">No batting yet.</div>';
    html += '</div>';

    html += '<div class="card"><h3>Most wickets in this fixture</h3>';
    html += bowl.length
      ? '<div class="table-wrap"><table><thead><tr><th>Player</th><th>Team</th><th class="num">Mat</th><th class="num">Overs</th><th class="num">Wkts</th><th class="num">BBI</th><th class="num">Ave</th><th class="num">Econ</th></tr></thead><tbody>' +
        bowl.map(function (p) {
          return '<tr><td>' + perfLink(p) + '</td><td>' + esc(p.teamName) + '</td>' +
            '<td class="num">' + p.mat + '</td><td class="num">' + p.overs + '</td>' +
            '<td class="num"><strong>' + p.wkts + '</strong></td><td class="num">' + esc(p.bbi || '—') + '</td>' +
            '<td class="num">' + cnum(p.bowlAve) + '</td><td class="num">' + cnum(p.econ) + '</td></tr>';
        }).join('') + '</tbody></table></div>'
      : '<div class="empty">No bowling yet.</div>';
    html += '</div>';

    if (moms.length) {
      html += '<div class="card"><h3>' + ic('trophy') + 'Man of the Match in this fixture</h3>' +
        '<div class="table-wrap"><table><thead><tr><th>Player</th><th>Team</th><th class="num">Awards</th><th class="num">Points</th></tr></thead><tbody>' +
        moms.map(function (p) {
          return '<tr><td>' + perfLink(p) + '</td><td>' + esc(p.teamName) + '</td>' +
            '<td class="num"><strong>' + p.moms + '</strong></td><td class="num">' + p.momPoints + '</td></tr>';
        }).join('') + '</tbody></table></div></div>';
    }
    html += '<p class="small muted">' + esc(HeadToHead.IDENTITY_NOTE) +
      ' Performer stats count completed meetings only and exclude super-over balls, matching tournament stats. ' +
      'Player names open their career profile.</p>';
    app.innerHTML = html;
  }


  /* ---------- Records (the record book) ---------- */
  // Records over the same sources as careers/rivalries. Completed
  // scorecards preload in server mode; computeRecordsNow assumes
  // they are present (used on the player profile, where loadCareer
  // has already ensured them).
  // Records page filter state (per page visit; not persisted).
  var recordsFilter = { sourceId: null, teamKey: null, playerQuery: '', group: 'all' };
  function computeRecordsNow(filter) {
    var sources = careerSources();
    var scores = {};
    sources.forEach(function (src) {
      src.matches.forEach(function (m) { var sc = Storage.loadScore(m.id); if (sc) scores[m.id] = sc; });
    });
    return Records.computeRecords(sources, scores, {
      globalSettings: Storage.loadSettings(),
      filter: filter ? { sourceId: filter.sourceId, teamKey: filter.teamKey, playerQuery: filter.playerQuery } : null
    });
  }
  function loadRecords(app, filter) {
    var sources = careerSources();
    var missing = [];
    sources.forEach(function (src) {
      src.matches.forEach(function (m) {
        if (m.status === 'completed' && !Storage.scoreLoaded(m.id)) missing.push(m.id);
      });
    });
    if (missing.length) {
      app.innerHTML = '<div class="empty">Loading the record book…</div>';
      var tok = renderToken;
      Storage.ensureScores(missing).then(function () { if (tok === renderToken) render(); });
      return null;
    }
    return computeRecordsNow(filter);
  }
  function recordsFilterHTML(sources) {
    var f = recordsFilter;
    var teamOpts = Records.teamOptions(sources);
    var groupLabel = { all: T('records.filterAllCategories'), batting: T('records.groupBatting'),
      bowling: T('records.groupBowling'), team: T('records.groupTeam') };
    var active = Records.filterActive(f) || f.group !== 'all';
    return '<div class="card records-filters"><h3>' + ic('filter') + ' ' + esc(T('records.filtersTitle')) + '</h3>' +
      '<div class="form-grid">' +
      '<div><label for="rf-source">' + esc(T('records.filterTournament')) + '</label><select id="rf-source">' +
      '<option value="">' + esc(T('records.filterAllTournaments')) + '</option>' +
      sources.map(function (s) {
        return '<option value="' + esc(s.id) + '"' + (f.sourceId === s.id ? ' selected' : '') + '>' + esc(s.name) + '</option>';
      }).join('') + '</select></div>' +
      '<div><label for="rf-team">' + esc(T('records.filterTeam')) + '</label><select id="rf-team">' +
      '<option value="">' + esc(T('records.filterAllTeams')) + '</option>' +
      teamOpts.map(function (t) {
        return '<option value="' + esc(t.key) + '"' + (f.teamKey === t.key ? ' selected' : '') + '>' + esc(t.name) + '</option>';
      }).join('') + '</select></div>' +
      '<div><label for="rf-player">' + esc(T('records.filterPlayer')) + '</label>' +
      '<input type="search" id="rf-player" value="' + esc(f.playerQuery) + '" placeholder="' + esc(T('records.filterPlayerPlaceholder')) + '"></div>' +
      '<div><label for="rf-group">' + esc(T('records.filterCategory')) + '</label><select id="rf-group">' +
      Records.CATEGORY_GROUPS.map(function (g) {
        return '<option value="' + g.id + '"' + (f.group === g.id ? ' selected' : '') + '>' + esc(groupLabel[g.id] || g.title) + '</option>';
      }).join('') + '</select></div></div>' +
      (active ? '<p class="small muted">' + esc(T('records.filteredNote')) + '</p>' +
        '<button class="btn btn-sm" id="rf-clear">' + esc(T('records.clearFilters')) + '</button>' : '') +
      '</div>';
  }
  function wireRecordsFilters(app) {
    var src = $('#rf-source', app), team = $('#rf-team', app),
      player = $('#rf-player', app), group = $('#rf-group', app), clear = $('#rf-clear', app);
    if (src) src.onchange = function () { recordsFilter.sourceId = src.value || null; render(); };
    if (team) team.onchange = function () { recordsFilter.teamKey = team.value || null; render(); };
    if (group) group.onchange = function () { recordsFilter.group = group.value || 'all'; render(); };
    if (player) {
      var timer = null;
      player.oninput = function () {
        clearTimeout(timer);
        timer = setTimeout(function () {
          recordsFilter.playerQuery = player.value;
          render();
          var again = $('#rf-player');
          if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); }
        }, 250);
      };
    }
    if (clear) clear.onclick = function () {
      recordsFilter = { sourceId: null, teamKey: null, playerQuery: '', group: 'all' };
      render();
    };
  }
  function recordPlayerLink(e) {
    if (!e || !e.key || e.key.indexOf('id:') === 0) return esc(e ? e.name : '—');
    return '<a href="#/player/' + encodeURIComponent(e.key) + '">' + esc(e.name) + '</a>';
  }
  function recordMatchLink(e) {
    if (!e || !e.matchId) return '—';
    return '<a href="#/match/' + e.matchId + '">' + esc(e.tournamentName || 'Match') +
      (e.label ? ' · ' + esc(e.label) : '') + '</a>';
  }
  function recordContext(cat, e) {
    var parts = [];
    if (cat.kind === 'team') parts.push(esc(e.teamName) + (e.opponentName ? ' v ' + esc(e.opponentName) : ''));
    else if (cat.kind === 'player') parts.push(esc(e.teamName || '—') + (e.opponentName ? ' v ' + esc(e.opponentName) : ''));
    else parts.push(esc(e.teamName || '—'));
    if (e.tournamentName) parts.push(esc(e.tournamentName));
    if (e.date) parts.push(fmtDate(e.date));
    return parts.join(' · ');
  }

  function viewRecords(app) {
    var sources = careerSources();
    var rec = loadRecords(app, recordsFilter);
    if (!rec) return;
    var filtersOn = Records.filterActive(recordsFilter) || recordsFilter.group !== 'all';
    var cats = Records.CATEGORIES.filter(function (cat) {
      return recordsFilter.group === 'all' || cat.group === recordsFilter.group;
    });
    var html = '<h1>Records</h1><p class="muted">The CricMan record book — the best team totals, scores, ' +
      'bowling figures and fastest marks across every tournament you can view. ' + esc(Records.IDENTITY_NOTE) + '</p>' +
      recordsFilterHTML(sources);
    if (!rec.completedMatches) {
      app.innerHTML = html + (filtersOn
        ? '<div class="empty"><h3>' + esc(T('records.noMatchTitle')) + '</h3><p>' + esc(T('records.noMatchBody')) + '</p></div>'
        : '<div class="empty"><h3>No records yet</h3>' +
          '<p>Records appear after the first completed match. Score a match to the end and the record book opens here.</p></div>');
      wireRecordsFilters(app);
      return;
    }
    var c = rec.counts;
    html += '<div class="hub-hero records-hero"><div class="hero-kicker">CricMan record book</div>' +
      '<h1>All-time records</h1><p class="hero-sub">From ' + rec.completedMatches + ' completed match' +
      (rec.completedMatches === 1 ? '' : 'es') + ' and ' + c.inningsCounted + ' innings. ' + esc(Records.RULES_NOTE) + '</p>' +
      '<div class="hero-stats">' +
      '<div class="hero-stat"><div class="hero-stat-num">' + c.fifties + '</div><div class="hero-stat-label">Fifties</div></div>' +
      '<div class="hero-stat"><div class="hero-stat-num">' + c.hundreds + '</div><div class="hero-stat-label">Hundreds</div></div>' +
      '<div class="hero-stat"><div class="hero-stat-num">' + c.fiveFors + '</div><div class="hero-stat-label">Five-wicket hauls</div></div>' +
      '<div class="hero-stat"><div class="hero-stat-num">' + rec.completedMatches + '</div><div class="hero-stat-label">Matches counted</div></div>' +
      '</div></div>';

    // Holder cards
    html += '<div class="record-holders">' + cats.map(function (cat) {
      var h = rec.holders[cat.id];
      var who = !h ? '<p class="muted">Not yet set.</p>'
        : cat.kind === 'team'
          ? '<p class="record-who">' + h2hAvatar(h.teamName) + ' <strong>' + esc(h.teamName) + '</strong></p>'
          : '<p class="record-who">' + playerAvatarHTML(h.name, TeamColors.fallbackColor(h.teamName || h.name), 'sm') +
            '<strong>' + recordPlayerLink(h) + '</strong></p>';
      return '<div class="card record-card"><h3>' + ic(cat.icon) + ' ' + esc(cat.title) + '</h3>' +
        (h ? '<p class="record-figure">' + esc(Records.figureOf(cat.id, h)) + '</p>' + who +
          '<p class="small muted">' + recordContext(cat, h) + '<br>' + recordMatchLink(h) + '</p>'
          : who) + '</div>';
    }).join('') + '</div>';

    // Top-10 lists
    cats.forEach(function (cat) {
      var list = rec.lists[cat.list] || [];
      html += '<div class="card"><h3>' + ic(cat.icon) + ' ' + esc(cat.title) + ' — top ' + Records.LIST_LIMIT + '</h3>';
      if (!list.length) {
        html += '<div class="empty">No entry yet — this record is waiting for its first holder.</div></div>';
        return;
      }
      var head, rowFn;
      if (cat.kind === 'team') {
        head = '<th class="num">#</th><th>Team</th><th class="num">Figure</th><th class="num">RR</th><th class="num">4s/6s</th><th>Match</th><th>Date</th>';
        rowFn = function (e, i) {
          return '<tr' + (i === 0 ? ' class="record-row-top"' : '') + '><td class="num">' + (i + 1) + '</td>' +
            '<td>' + h2hAvatar(e.teamName) + ' <strong>' + esc(e.teamName) + '</strong>' +
            (e.opponentName ? ' <span class="small muted">v ' + esc(e.opponentName) + '</span>' : '') + '</td>' +
            '<td class="num"><strong>' + esc(Records.figureOf(cat.id, e)) + '</strong></td>' +
            '<td class="num">' + (e.runRate == null ? '—' : cnum(e.runRate)) + '</td>' +
            '<td class="num">' + (e.fours == null ? '—' : e.fours + '/' + e.sixes) + '</td>' +
            '<td>' + recordMatchLink(e) + '</td><td>' + fmtDate(e.date) + '</td></tr>';
        };
      } else if (cat.kind === 'overall') {
        head = '<th class="num">#</th><th>Player</th><th>Team</th><th class="num">Sixes</th><th class="num">Inns</th><th class="num">Runs</th><th class="num">Matches</th>';
        rowFn = function (e, i) {
          return '<tr' + (i === 0 ? ' class="record-row-top"' : '') + '><td class="num">' + (i + 1) + '</td>' +
            '<td>' + playerAvatarHTML(e.name, TeamColors.fallbackColor(e.teamName || e.name), 'sm') + '<strong>' + recordPlayerLink(e) + '</strong></td>' +
            '<td>' + esc(e.teamName || '—') + '</td><td class="num"><strong>' + e.sixes + '</strong></td>' +
            '<td class="num">' + e.inns + '</td><td class="num">' + e.runs + '</td><td class="num">' + e.matches + '</td></tr>';
        };
      } else {
        head = '<th class="num">#</th><th>Player</th><th>Team</th><th class="num">Figure</th><th>Match</th><th>Date</th>';
        rowFn = function (e, i) {
          return '<tr' + (i === 0 ? ' class="record-row-top"' : '') + '><td class="num">' + (i + 1) + '</td>' +
            '<td>' + playerAvatarHTML(e.name, TeamColors.fallbackColor(e.teamName || e.name), 'sm') + '<strong>' + recordPlayerLink(e) + '</strong></td>' +
            '<td>' + esc(e.teamName || '—') + (e.opponentName ? ' <span class="small muted">v ' + esc(e.opponentName) + '</span>' : '') + '</td>' +
            '<td class="num"><strong>' + esc(Records.figureOf(cat.id, e)) + '</strong></td>' +
            '<td>' + recordMatchLink(e) + '</td><td>' + fmtDate(e.date) + '</td></tr>';
        };
      }
      html += '<div class="table-wrap"><table><thead><tr>' + head + '</tr></thead><tbody>' +
        list.map(rowFn).join('') + '</tbody></table></div></div>';
    });

    if (typeof VenueInsights !== 'undefined') {
      var venueScores = {};
      var venueTitles = {};
      sources.forEach(function (src) {
        src.matches.forEach(function (mm) {
          var sc = Storage.loadScore(mm.id); if (sc) venueScores[mm.id] = sc;
          venueTitles[mm.id] = src.name + (mm.label ? ' · ' + mm.label : '');
        });
      });
      var allVenues = VenueInsights.computeVenueInsights(sources, venueScores, { globalSettings: Storage.loadSettings() });
      html += '<div class="card venue-card-wrap"><h3>' + ic('stadium') + ' ' + esc(T('venue.title')) + '</h3>';
      var allVenueHTML = VenueInsights.venuesHTML(allVenues, {
        t: T, num: num,
        titleFor: function (mid) { return venueTitles[mid] || 'Match'; },
        playerLink: function (key, name) {
          if (!key || key.indexOf('id:') === 0) return esc(name);
          return '<a href="#/player/' + encodeURIComponent(key) + '">' + esc(name) + '</a>';
        }
      });
      html += allVenueHTML || '<div class="empty">' + T('venue.empty') + '</div>';
      html += '</div>';
    }

    html += '<p class="small muted">' + esc(Records.RULES_NOTE) + ' ' + esc(Records.IDENTITY_NOTE) +
      ' Player names open their career profile, where records they hold are badged.</p>';
    app.innerHTML = html;
    wireRecordsFilters(app);
  }

  /* ---------- Tournament detail ---------- */
  function viewTournament(app, id, tab) {
    var t = Storage.getTournament(id);
    if (!t || !can('tournament.view', { tournament: t })) {
      app.innerHTML = '<div class="empty"><h2>Tournament not found</h2><p>It may be private or no longer exist.</p><p><a href="#/tournaments">All tournaments</a></p></div>';
      return;
    }
    var matches = matchesOf(t.id);
    var settings = effSettings(t, null);
    var tabs = [['overview', T('tabs.overview')], ['fixtures', T('tabs.fixtures')], ['points', T('tabs.points')],
      ['stats', T('tabs.stats')], ['awards', T('tabs.awards')], ['teams', T('tabs.teams')], ['settings', T('tabs.settings')], ['assignments', T('tabs.assignments')]];
    var liveCount = matches.filter(function (m) { return m.status === 'live'; }).length;
    var playedCount = matches.filter(function (m) { return m.status === 'completed'; }).length;
    var html = hubHeroHTML({
      kicker: T('home.heroKicker'),
      title: t.name,
      sub: t.format + ' · ' + settings.oversPerInnings + ' overs · squad ' + settings.squadSize + ' · ' +
        settings.ballType + ' ball · ' + t.visibility + ' · Your role: ' + Permissions.roleLabel(user(), t) +
        ' · Owner: ' + userName(t.ownerId),
      stats: [[(t.teams || []).length, T('hub.teams')], [playedCount + '/' + matches.length, T('hub.played')], [liveCount, T('home.statLive')]],
      tournament: t, matches: matches
    }) +
      '<div class="row spread"><span>' + statusBadge(t.status) + '</span>' +
      '<span class="small muted">' + ballTypeIcon(settings.ballType) + ' ' + esc(settings.ballType) + ' ball · ' +
      fmtDate(t.startDate) + ' → ' + fmtDate(t.endDate) + '</span></div>' +
      '<div class="tabs no-print">' + tabs.map(function (x) {
        return '<a href="#/tournament/' + t.id + '?tab=' + x[0] + '" class="' + (tab === x[0] ? 'active' : '') + '">' + x[1] + '</a>';
      }).join('') + '</div><div id="tab-body"></div>';
    app.innerHTML = html;
    var body = $('#tab-body');
    if (tab === 'fixtures') return tabFixtures(body, t, matches);
    if (tab === 'points') {
      var sInfo = standingsShareInfo(t);
      var pointsExp = typeof CsvExport !== 'undefined'
        ? CsvExport.pointsCsv(t, matches, settings) : null;
      body.innerHTML = '<div class="card"><h2>' + T('common.pointsTable') + '</h2>' +
        '<div class="csv-actions">' + csvButtonHTML('points', 'csv.points', pointsExp && pointsExp.hasData) + '</div>' +
        pointsTableHTML(t) + '</div>' +
        (sInfo ? ShareImage.shareImageCardHTML(sInfo) : '');
      wireCsvButtons(body, { points: pointsExp });
      if (sInfo) wireShareImageCard(body, sInfo);
      return;
    }
    if (tab === 'stats') return tabStats(body, t);
    if (tab === 'awards') return tabAwards(body, t);
    if (tab === 'teams') return tabTeams(body, t);
    if (tab === 'settings') return tabTournamentSettings(body, t);
    if (tab === 'assignments') return tabAssignments(body, t);
    // Overview
    var live = matches.filter(function (m) { return m.status === 'live'; });
    var next = matches.filter(function (m) { return m.status === 'upcoming'; }).slice(0, 4);
    var done = matches.filter(function (m) { return m.status === 'completed'; }).slice(-4).reverse();
    var oh = '';
    if (can('tournament.edit', { tournament: t })) {
      oh += '<div class="card no-print"><h3>Organizer actions</h3><div class="row">' +
        '<a class="btn btn-sm" href="#/tournament/' + t.id + '/edit">Edit tournament</a>' +
        '<a class="btn btn-sm" href="#/match/new?tournament=' + t.id + '">+ New match</a>' +
        '<button class="btn btn-sm" id="btn-clone">Clone settings…</button>' +
        (can('tournament.export', { tournament: t }) ? '<button class="btn btn-sm" id="btn-export-t">Export tournament JSON</button>' : '') +
        (can('tournament.delete', { tournament: t }) ? '<button class="btn btn-sm btn-danger" id="btn-delete-t">Delete tournament</button>' : '') +
        '</div><label for="status-select">Tournament status</label><div class="row">' +
        '<select id="status-select" style="width:auto">' + ['draft', 'ongoing', 'completed', 'archived'].map(function (s) {
          return '<option value="' + s + '"' + (t.status === s ? ' selected' : '') + '>' + s + '</option>';
        }).join('') + '</select><button class="btn btn-sm btn-primary" id="btn-status">Update status</button></div></div>';
    }
    oh += '<div class="dashboard-grid"><div>';
    oh += sectionHeadHTML('Live', '#/tournament/' + t.id + '?tab=fixtures', 'Fixtures');
    oh += live.length ? live.map(function (m) { return matchCard(t, m); }).join('') : '<div class="empty">No live matches in this tournament.</div>';
    oh += sectionHeadHTML('Upcoming Matches', '#/tournament/' + t.id + '?tab=fixtures', 'View all');
    oh += next.length ? next.map(function (m) { return matchCard(t, m); }).join('') : '<div class="empty">No upcoming matches. Generate fixtures or add a match.</div>';
    oh += sectionHeadHTML('Latest results', '#/tournament/' + t.id + '?tab=fixtures', 'View all');
    oh += done.length ? done.map(function (m) { return matchCard(t, m); }).join('') : '<div class="empty">No completed matches yet.</div>';
    oh += '</div><div>';
    oh += '<div class="card">' + sectionHeadHTML('Group Standings', '#/tournament/' + t.id + '?tab=points', 'View all') + pointsTableHTML(t) + '</div>';
    oh += bracketHTML(t, matches);
    oh += '</div></div>';
    body.innerHTML = oh;
    var bs = $('#btn-status');
    if (bs) bs.onclick = async function () {
      if (!can('tournament.edit', { tournament: t })) return toast('Not allowed.', 'error');
      t.status = $('#status-select').value;
      var res = await Storage.saveTournament(t);
      if (saveFailed(res)) return;
      Storage.logActivity(user().id, 'tournament.status', t.name + ' -> ' + t.status);
      toast('Status updated.'); render();
    };
    var be = $('#btn-export-t');
    if (be) be.onclick = async function () {
      if (!can('tournament.export', { tournament: t })) return toast('Not allowed.', 'error');
      try {
        downloadJSON('tournament-' + t.id + '.json', await Storage.exportTournament(t.id));
        toast('Tournament exported.');
      } catch (e) { toast(e.message || 'Export failed.', 'error'); }
    };
    var bc = $('#btn-clone');
    if (bc) bc.onclick = function () { cloneTournamentModal(t); };
    var bdt = $('#btn-delete-t');
    if (bdt) bdt.onclick = function () { deleteTournamentFlow(t); };
  }

  function cloneTournamentModal(t) {
    openModal('<h3>Clone tournament settings</h3>' +
      '<label for="clone-name">New tournament name</label><input type="text" id="clone-name" value="' + esc(t.name + ' (copy)') + '">' +
      '<label class="check-line" style="margin-top:.8rem"><input type="checkbox" id="clone-teams"> Also copy teams &amp; players</label>' +
      '<div class="row" style="justify-content:flex-end;margin-top:1rem"><button class="btn" id="clone-cancel">Cancel</button>' +
      '<button class="btn btn-primary" id="clone-ok">Clone</button></div>');
    $('#clone-cancel').onclick = closeModal;
    $('#clone-ok').onclick = async function () {
      if (!can('tournament.edit', { tournament: t }) || !can('tournament.create')) return toast('Not allowed.', 'error');
      var copyTeams = $('#clone-teams').checked;
      var nt = { id: Storage.uid('t'), name: $('#clone-name').value.trim() || (t.name + ' (copy)'),
        format: t.format, visibility: t.visibility, status: 'draft', ownerId: user().id,
        settings: JSON.parse(JSON.stringify(t.settings || {})), teams: [], players: [], assignments: [],
        startDate: t.startDate, endDate: t.endDate, createdAt: Storage.nowISO(), updatedAt: Storage.nowISO() };
      if (copyTeams) {
        var idMap = {};
        nt.teams = (t.teams || []).map(function (team) { var nid = Storage.uid('team'); idMap[team.id] = nid; return team.color ? { id: nid, name: team.name, color: team.color } : { id: nid, name: team.name }; });
        nt.players = (t.players || []).map(function (p) { return { id: Storage.uid('p'), name: p.name, teamId: idMap[p.teamId], role: p.role }; });
      }
      var res = await Storage.saveTournament(nt);
      if (saveFailed(res)) return;
      Storage.logActivity(user().id, 'tournament.clone', 'Cloned ' + t.name + ' -> ' + nt.name);
      closeModal(); toast('Tournament cloned.'); navigate('#/tournament/' + nt.id);
    };
  }

  function tabStats(body, t) {
    var matches = matchesOf(t.id);
    // Server mode: scorecards load on demand — fetch them first.
    // Live matches are included so their stands reach the Highest
    // partnerships card (FR-STA-13); scoreLoaded is true for a match
    // with no score yet, so this never fetches in vain.
    var missing = matches.filter(function (m) { return (m.status === 'completed' || m.status === 'live') && !Storage.scoreLoaded(m.id); });
    if (missing.length) {
      body.innerHTML = '<div class="empty">Loading stats…</div>';
      var tok = renderToken;
      Storage.ensureScores(missing.map(function (m) { return m.id; }))
        .then(function () { if (tok === renderToken) render(); });
      return;
    }
    var scores = {};
    matches.forEach(function (m) { var s = Storage.loadScore(m.id); if (s) scores[m.id] = s; });
    var stats = Stats.computeTournamentStats(t, matches, scores, { globalSettings: Storage.loadSettings() });
    var html = '<h2>Stats</h2>';
    if (!stats.completedMatches) {
      body.innerHTML = html + '<div class="csv-actions">' +
        csvButtonHTML('batting', 'csv.batting', false) + csvButtonHTML('bowling', 'csv.bowling', false) + '</div>' +
        '<div class="empty">Stats appear after the first completed match.</div>';
      return;
    }
    function num(v, digits) { return v == null ? '—' : Number(v).toFixed(digits == null ? 2 : digits); }
    var mr = stats.leaders.mostRuns, mw = stats.leaders.mostWickets;
    html += '<div class="grid grid-2">' +
      '<div class="card"><h3>' + ic('cap', { color: '#E65100' }) + 'Orange Cap — most runs</h3>' +
      (mr ? '<p>' + playerAvatarFor(t, mr.playerId, mr.name, 'lg') + '<strong>' + careerLink(t, mr.playerId, mr.name) + '</strong> (' + esc(mr.teamName || '—') + ') — ' + mr.runs + ' runs in ' + mr.inns + ' innings</p>'
          : '<p class="muted">No runs scored yet.</p>') + '</div>' +
      '<div class="card"><h3>' + ic('cap', { color: '#7B1FA2' }) + 'Purple Cap — most wickets</h3>' +
      (mw ? '<p>' + playerAvatarFor(t, mw.playerId, mw.name, 'lg') + '<strong>' + careerLink(t, mw.playerId, mw.name) + '</strong> (' + esc(mw.teamName || '—') + ') — ' + mw.wkts + ' wickets in ' + mw.inns + ' innings</p>'
          : '<p class="muted">No wickets taken yet.</p>') + '</div></div>';

    var mvp = Mvp.computeTournamentMvp(t, matches, scores, { globalSettings: Storage.loadSettings() });
    var statsImgInfo = statsShareInfo(t, stats, mvp);
    if (statsImgInfo) html += ShareImage.shareImageCardHTML(statsImgInfo);
    html += '<div class="card"><h3>' + ic('star') + 'MVP leaderboard — Player of the Tournament</h3>';
    if (!mvp.rows.length) html += '<div class="empty">MVP points appear after the first completed match.</div>';
    else {
      if (mvp.leader) {
        html += '<div class="mvp-leader">' + playerAvatarFor(t, mvp.leader.playerId, mvp.leader.name, 'lg') + '<strong>' + careerLink(t, mvp.leader.playerId, mvp.leader.name) + '</strong> (' +
          esc(mvp.leader.teamName || '—') + ') leads with <span class="mvp-points">' + mvp.leader.total + '</span> MVP points' +
          ' — ' + mvp.leader.runs + ' runs, ' + mvp.leader.wickets + ' wickets, ' +
          mvp.leader.momCount + ' Man of the Match award' + (mvp.leader.momCount === 1 ? '' : 's') +
          ' in ' + mvp.leader.mat + ' match' + (mvp.leader.mat === 1 ? '' : 'es') + '.</div>';
      }
      html += '<div class="table-wrap"><table><thead><tr><th class="num">#</th><th>Player</th><th>Team</th><th class="num">Mat</th><th class="num">Batting pts</th><th class="num">Bowling pts</th><th class="num">Fielding pts</th><th class="num">Win bonus</th><th class="num">MoM</th><th class="num">MVP pts</th></tr></thead><tbody>' +
        mvp.rows.map(function (r) {
          return '<tr><td class="num">' + r.rank + '</td><td>' + playerCellHTML(t, r.playerId, r.name) + (mvp.leader && r.playerId === mvp.leader.playerId ? ' ' + ic('star') : '') + '</td><td>' + esc(r.teamName || '—') + '</td>' +
            '<td class="num">' + r.mat + '</td><td class="num">' + r.batting + '</td><td class="num">' + r.bowling + '</td>' +
            '<td class="num">' + r.fielding + '</td><td class="num">' + r.bonus + '</td>' +
            '<td class="num">' + (r.momCount ? r.momCount + ' (+' + r.momBonus + ')' : '—') + '</td>' +
            '<td class="num"><strong>' + r.total + '</strong></td></tr>';
        }).join('') + '</tbody></table></div>';
      var topBreak = mvp.rows.filter(function (r) { return r.total > 0; }).slice(0, 5);
      if (topBreak.length) {
        html += topBreak.map(function (r) {
          return '<details class="mvp-breakdown"><summary>' + esc(r.name) + ' — match by match (' + r.total + ' pts)</summary>' +
            '<div class="table-wrap"><table><thead><tr><th>Match</th><th>Date</th><th class="num">Batting</th><th class="num">Bowling</th><th class="num">Fielding</th><th class="num">Win</th><th class="num">MoM bonus</th><th class="num">Total</th></tr></thead><tbody>' +
            r.perMatch.map(function (x) {
              var m = matches.filter(function (y) { return y.id === x.matchId; })[0];
              return '<tr><td><a href="#/match/' + x.matchId + '">' + esc(m ? matchTitle(t, m) : x.matchId) + '</a>' + (x.isMom ? ' ' + ic('trophy') : '') + '</td>' +
                '<td>' + fmtDate(x.date) + '</td><td class="num">' + x.batting + '</td><td class="num">' + x.bowling + '</td>' +
                '<td class="num">' + x.fielding + '</td><td class="num">' + x.bonus + '</td>' +
                '<td class="num">' + (x.momBonus || '—') + '</td><td class="num"><strong>' + x.total + '</strong></td></tr>';
            }).join('') + '</tbody></table></div></details>';
        }).join('');
      }
      html += '<p class="small muted">' + esc(Mvp.FORMULA_NOTE) + ' Ties break by more Man of the Match awards, then more wickets, then more runs.</p>';
    }
    html += '</div>';

    if (typeof PlayerForm !== 'undefined' && typeof Career !== 'undefined') {
      var tCareer = Career.computeCareerStats(
        [{ id: t.id, name: t.name, tournament: t, matches: matches }], scores,
        { globalSettings: Storage.loadSettings() });
      var inForm = PlayerForm.tournamentInForm(tCareer.players, t.id, 5);
      var tPlayerByKey = {};
      tCareer.players.forEach(function (p) { tPlayerByKey[p.key] = p; });
      function inFormRow(f, bowling) {
        var cp = tPlayerByKey[f.key];
        var pid = cp && cp.playerIds && cp.playerIds[0];
        var pl = (t.players || []).filter(function (x) { return x.id === pid; })[0];
        var color = pl ? TeamColors.colorForTeamId(t.teams, pl.teamId) : null;
        var spark = bowling
          ? PlayerForm.bowlingSparklineSVG(f.bowling.last5, { width: 64, height: 20, color: color,
              title: T('form.sparkBowlTitle', { name: f.name, scores: f.bowling.last5.map(function (x) { return PlayerForm.figureText(x); }).join(', ') }),
              emptyText: T('form.emptySpark') })
          : PlayerForm.battingSparklineSVG(f.batting.last5, { width: 64, height: 20, color: color,
              title: T('form.sparkBatTitle', { name: f.name, scores: f.batting.last5.map(function (x) { return PlayerForm.scoreText(x); }).join(', ') }),
              emptyText: T('form.emptySpark') });
        var metric = bowling ? T('form.last5Wkts', { n: f.bowling.last5Agg.wickets })
          : T('form.last5Runs', { n: f.batting.last5Agg.runs });
        var badge = bowling ? f.bowling.badge : f.batting.badge;
        return '<li>' + (pid ? playerAvatarFor(t, pid, f.name, 'sm') : '') + '<strong>' +
          (pid ? careerLink(t, pid, f.name) : esc(f.name)) + '</strong> ' + formBadgeHTML(badge) +
          ' — ' + esc(metric) + ' ' + spark + '</li>';
      }
      html += '<div class="card form-inform-card"><h3>' + ic('fire') + T('form.inFormTitle') + '</h3>';
      if (!inForm.batters.length && !inForm.bowlers.length) {
        html += '<div class="empty">' + T('form.noInForm') + '</div>';
      } else {
        html += '<div class="grid grid-2">' +
          '<div><h4>' + ic('bat') + T('form.hotBatters') + '</h4>' +
          (inForm.batters.length ? '<ol class="form-inform-list">' + inForm.batters.map(function (f) { return inFormRow(f, false); }).join('') + '</ol>'
            : '<p class="small muted">' + T('form.noBatting') + '</p>') + '</div>' +
          '<div><h4>' + ic('ball') + T('form.hotBowlers') + '</h4>' +
          (inForm.bowlers.length ? '<ol class="form-inform-list">' + inForm.bowlers.map(function (f) { return inFormRow(f, true); }).join('') + '</ol>'
            : '<p class="small muted">' + T('form.noBowling') + '</p>') + '</div></div>' +
          '<p class="small muted">' + T('form.scopeNote') + '</p>';
      }
      html += '</div>';
    }

    if (typeof TeamOfTournament !== 'undefined') {
      var totStats = TeamOfTournament.computeTeamOfTournament(t, matches, scores,
        { globalSettings: Storage.loadSettings(), settings: effSettings(t, null) });
      if (totStats.xi.length) {
        var totCaptain = totStats.xi.filter(function (r) { return r.isCaptain; })[0];
        html += '<div class="card tot-card"><h3>' + ic('trophy') + 'Team of the Tournament' +
          (totStats.decided ? '' : ' <span class="badge">provisional</span>') + '</h3>' +
          '<p>' + totStats.xi.map(function (r) {
            return careerLink(t, r.playerId, r.name) + (r.isCaptain ? ' (C)' : '') + (r.isKeeper ? ' (wk)' : '');
          }).join(' · ') + '</p>' +
          '<p class="small muted">Balanced by role from MVP points' +
          (totCaptain ? ' — captained by ' + esc(totCaptain.name) : '') +
          '. Full batting order, reasons and reserves on the <a href="#/tournament/' + t.id +
          '?tab=awards">Awards tab</a>.</p></div>';
      }
    }

    if (typeof Partnerships !== 'undefined') {
      var hp = Partnerships.highestPartnerships(t, matches, scores, { globalSettings: Storage.loadSettings() });
      html += '<div class="card"><h3>' + ic('users') + 'Highest partnerships</h3>';
      var hpHTML = Partnerships.highestPartnershipsHTML(hp, { titleFor: function (mid) {
        var mm = matches.filter(function (y) { return y.id === mid; })[0];
        return mm ? matchTitle(t, mm) : mid;
      } });
      html += hpHTML || '<div class="empty">Partnerships appear once matches are scored.</div>';
      html += '</div>';
    }

    if (typeof Milestones !== 'undefined') {
      var tms = Milestones.tournamentMilestones(t, matches, scores, { globalSettings: Storage.loadSettings() });
      html += '<div class="card"><h3>' + ic('sparkles') + 'Milestones</h3>';
      var tmsHTML = Milestones.tournamentMilestonesHTML(tms, { titleFor: function (mid) {
        var mm = matches.filter(function (y) { return y.id === mid; })[0];
        return mm ? matchTitle(t, mm) : mid;
      } });
      html += tmsHTML || '<div class="empty">Milestones appear when a batter reaches fifty, a bowler takes five wickets, or someone claims a hat-trick.</div>';
      html += '</div>';
    }

    if (typeof BowlingSpells !== 'undefined') {
      var tbs = BowlingSpells.tournamentBowlingAnalysis(t, matches, scores, { globalSettings: Storage.loadSettings() });
      html += '<div class="card"><h3>' + ic('target') + 'Bowling spells & phases</h3>';
      var tbsHTML = BowlingSpells.tournamentHTML(tbs, {
        titleFor: function (mid) {
          var mm = matches.filter(function (y) { return y.id === mid; })[0];
          return mm ? matchTitle(t, mm) : mid;
        },
        linkFor: function (pid, name) { return careerLink(t, pid, name); }
      });
      html += tbsHTML || '<div class="empty">Spell and phase analysis appears once matches are scored.</div>';
      html += '</div>';
    }

    if (typeof TossInsights !== 'undefined') {
      var tossRes = TossInsights.computeTossInsights(t, matches, scores, { globalSettings: Storage.loadSettings() });
      html += '<div class="card toss-card"><h3>' + ic('coin') + T('toss.title') + '</h3>';
      var tossHTML = TossInsights.tournamentHTML(tossRes, {
        t: T, num: num,
        titleFor: function (mid) {
          var mm = matches.filter(function (y) { return y.id === mid; })[0];
          return mm ? matchTitle(t, mm) : mid;
        }
      });
      html += tossHTML || '<div class="empty">' + T('toss.empty') + '</div>';
      html += '</div>';
    }

    if (typeof VenueInsights !== 'undefined') {
      var venueRes = VenueInsights.tournamentVenueInsights(t, matches, scores, { globalSettings: Storage.loadSettings() });
      html += '<div class="card venue-card-wrap"><h3>' + ic('stadium') + T('venue.title') + '</h3>';
      var venueHTML = VenueInsights.venuesHTML(venueRes, {
        t: T, num: num,
        titleFor: function (mid) {
          var mm = matches.filter(function (y) { return y.id === mid; })[0];
          return mm ? matchTitle(t, mm) : mid;
        },
        playerLink: function (key, name) {
          if (!key || key.indexOf('id:') === 0) return esc(name);
          return '<a href="#/player/' + encodeURIComponent(key) + '">' + esc(name) + '</a>';
        }
      });
      html += venueHTML || '<div class="empty">' + T('venue.empty') + '</div>';
      html += '</div>';
    }

    if (typeof Dismissals !== 'undefined') {
      var disRes = Dismissals.tournamentDismissals(t, matches, scores, { globalSettings: Storage.loadSettings() });
      html += '<div class="card dismissal-card"><h3>' + ic('target') + T('dismissal.title') + '</h3>';
      var disHTML = Dismissals.tournamentHTML(disRes, {
        t: T, num: num,
        playerLink: function (key, name) {
          if (!key || key.indexOf('id:') === 0) return esc(name);
          return '<a href="#/player/' + encodeURIComponent(key) + '">' + esc(name) + '</a>';
        }
      });
      html += disHTML || '<div class="empty">' + T('dismissal.empty') + '</div>';
      html += '</div>';
    }

    if (typeof Records !== 'undefined') {
      var trec = Records.tournamentRecords(t, matches, scores, { globalSettings: Storage.loadSettings() });
      html += '<div class="card"><h3>' + ic('book') + 'Tournament records</h3>';
      var holderRows = Records.CATEGORIES.map(function (cat) {
        var h = trec.holders[cat.id];
        if (!h) return '';
        var who = cat.kind === 'team' ? esc(h.teamName) : careerLink(t, null, h.name);
        // careerLink needs a playerId; fall back to a direct profile link by key.
        if (cat.kind !== 'team' && h.key && h.key.indexOf('id:') !== 0) who = '<a href="#/player/' + encodeURIComponent(h.key) + '">' + esc(h.name) + '</a>';
        var mm = h.matchId ? matches.filter(function (y) { return y.id === h.matchId; })[0] : null;
        return '<tr><td>' + ic(cat.icon) + ' ' + esc(cat.title) + '</td><td><strong>' + esc(Records.figureOf(cat.id, h)) + '</strong></td>' +
          '<td>' + who + (cat.kind !== 'team' && h.teamName ? ' <span class="small muted">(' + esc(h.teamName) + ')</span>' : '') + '</td>' +
          '<td>' + (h.matchId ? '<a href="#/match/' + h.matchId + '">' + esc(mm ? matchTitle(t, mm) : h.matchId) + '</a>' : '—') + '</td>' +
          '<td>' + fmtDate(h.date) + '</td></tr>';
      }).filter(function (x) { return x; }).join('');
      html += holderRows
        ? '<div class="table-wrap"><table><thead><tr><th>Record</th><th>Figure</th><th>Holder</th><th>Match</th><th>Date</th></tr></thead><tbody>' + holderRows + '</tbody></table></div>' +
          '<p class="small muted">This tournament’s record holders. The all-time <a href="#/records">record book</a> combines every tournament you can view, with top-10 lists per record.</p>'
        : '<div class="empty">Records appear after the first completed match.</div>';
      html += '</div>';
    }

    if (typeof HeadToHead !== 'undefined') {
      var h2hT = HeadToHead.computeHeadToHead(
        [{ id: t.id, name: t.name, tournament: t, matches: matches }], scores,
        { globalSettings: Storage.loadSettings() });
      var playedPairs = h2hT.pairs.filter(function (p) { return p.played > 0; });
      html += '<div class="card"><h3>' + ic('swords') + 'Rivalries — head-to-head</h3>';
      if (!playedPairs.length) {
        html += '<div class="empty">Rivalries appear after the first completed match.</div>';
      } else {
        html += '<div class="table-wrap"><table><thead><tr><th>Matchup</th><th class="num">Played</th><th>Record</th><th>Last meeting</th></tr></thead><tbody>' +
          playedPairs.map(function (p) {
            return '<tr><td><a href="' + h2hHref(p.aKey, p.bKey) + '"><strong>' + esc(p.aName) + ' vs ' + esc(p.bName) + '</strong></a></td>' +
              '<td class="num">' + p.played + '</td><td>' + esc(p.summary) + '</td>' +
              '<td>' + (p.lastMeeting ? fmtDate(p.lastMeeting.date) : '—') + '</td></tr>';
          }).join('') + '</tbody></table></div>' +
          '<p class="small muted">Open a matchup for past meetings, team comparison and top performers. ' +
          'Records there combine every tournament you can view, matched by team name.</p>';
      }
      html += '</div>';
    }

    html += '<div class="card"><div class="card-head-row"><h3>Batting</h3>' +
      '<span class="csv-actions">' + csvButtonHTML('batting', 'csv.batting', stats.batting.length > 0) + '</span></div>';
    if (!stats.batting.length) html += '<div class="empty">No batting yet.</div>';
    else {
      html += '<div class="table-wrap"><table><thead><tr><th>Player</th><th>Team</th><th class="num">Mat</th><th class="num">Inns</th><th class="num">NO</th><th class="num">Runs</th><th class="num">HS</th><th class="num">Ave</th><th class="num">BF</th><th class="num">SR</th><th class="num">100s</th><th class="num">50s</th><th class="num">4s</th><th class="num">6s</th></tr></thead><tbody>' +
        stats.batting.map(function (r) {
          return '<tr><td>' + playerCellHTML(t, r.playerId, r.name) + (mr && r.playerId === mr.playerId ? ' ' + ic('cap', { color: '#E65100' }) : '') + '</td><td>' + esc(r.teamName || '—') + '</td>' +
            '<td class="num">' + r.mat + '</td><td class="num">' + r.inns + '</td><td class="num">' + r.no + '</td>' +
            '<td class="num"><strong>' + r.runs + '</strong></td><td class="num">' + r.hs + (r.hsNotOut ? '*' : '') + '</td>' +
            '<td class="num">' + num(r.ave) + '</td><td class="num">' + r.bf + '</td><td class="num">' + num(r.sr, 1) + '</td>' +
            '<td class="num">' + r.hundreds + '</td><td class="num">' + r.fifties + '</td><td class="num">' + r.fours + '</td><td class="num">' + r.sixes + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    html += '</div><div class="card"><div class="card-head-row"><h3>Bowling</h3>' +
      '<span class="csv-actions">' + csvButtonHTML('bowling', 'csv.bowling', stats.bowling.length > 0) + '</span></div>';
    if (!stats.bowling.length) html += '<div class="empty">No bowling yet.</div>';
    else {
      html += '<div class="table-wrap"><table><thead><tr><th>Player</th><th>Team</th><th class="num">Mat</th><th class="num">Inns</th><th class="num">Overs</th><th class="num">Mdns</th><th class="num">Runs</th><th class="num">Wkts</th><th class="num">BBI</th><th class="num">Ave</th><th class="num">Econ</th><th class="num">SR</th></tr></thead><tbody>' +
        stats.bowling.map(function (r) {
          return '<tr><td>' + playerCellHTML(t, r.playerId, r.name) + (mw && r.playerId === mw.playerId ? ' ' + ic('cap', { color: '#7B1FA2' }) : '') + '</td><td>' + esc(r.teamName || '—') + '</td>' +
            '<td class="num">' + r.mat + '</td><td class="num">' + r.inns + '</td><td class="num">' + r.overs + '</td>' +
            '<td class="num">' + r.maidens + '</td><td class="num">' + r.runs + '</td><td class="num"><strong>' + r.wkts + '</strong></td>' +
            '<td class="num">' + esc(r.bbi || '—') + '</td><td class="num">' + num(r.ave) + '</td><td class="num">' + num(r.econ) + '</td><td class="num">' + num(r.sr, 1) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    html += '</div>';
    if (stats.fielding.length) {
      html += '<div class="card"><h3>Fielding</h3><div class="table-wrap"><table><thead><tr><th>Player</th><th>Team</th><th class="num">Catches</th><th class="num">Stumpings</th><th class="num">Run-outs</th><th class="num">Total</th></tr></thead><tbody>' +
        stats.fielding.map(function (r) {
          return '<tr><td>' + playerCellHTML(t, r.playerId, r.name) + '</td><td>' + esc(r.teamName || '—') + '</td><td class="num">' + r.catches + '</td>' +
            '<td class="num">' + r.stumpings + '</td><td class="num">' + r.runouts + '</td><td class="num"><strong>' + r.total + '</strong></td></tr>';
        }).join('') + '</tbody></table></div></div>';
    }
    html += '<div class="card"><h3>' + ic('trophy') + 'Man of the Match awards</h3>';
    if (!stats.momAwards.length) html += '<div class="empty">No Man of the Match awards yet.</div>';
    else {
      html += '<div class="table-wrap"><table><thead><tr><th>Match</th><th>Date</th><th>Player</th><th class="num">Points</th><th></th></tr></thead><tbody>' +
        stats.momAwards.map(function (a) {
          var m = matches.filter(function (x) { return x.id === a.matchId; })[0];
          return '<tr><td><a href="#/match/' + a.matchId + '">' + esc(m ? matchTitle(t, m) : a.matchId) + '</a></td>' +
            '<td>' + fmtDate(m && m.date) + '</td><td>' + playerAvatarFor(t, a.playerId, null, 'sm') + '<strong>' + careerLink(t, a.playerId, playerName(t, a.playerId)) + '</strong></td>' +
            '<td class="num">' + a.points + '</td><td>' + (a.auto ? '<span class="badge">auto</span>' : '<span class="badge">organizer pick</span>') + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    html += '</div>';
    body.innerHTML = html;
    wireCsvButtons(body, {
      batting: function () { return CsvExport.battingCsv(t, stats); },
      bowling: function () { return CsvExport.bowlingCsv(t, stats); }
    });
    if (typeof statsImgInfo !== 'undefined' && statsImgInfo) wireShareImageCard(body, statsImgInfo);
  }

  /* ---------- Awards ceremony (FR-AWD-01…03) ---------- */
  function tabAwards(body, t) {
    var matches = matchesOf(t.id);
    // Same score loading as the Stats tab: completed matches only.
    var missing = matches.filter(function (m) { return m.status === 'completed' && !Storage.scoreLoaded(m.id); });
    if (missing.length) {
      body.innerHTML = '<div class="empty">Loading awards…</div>';
      var tok = renderToken;
      Storage.ensureScores(missing.map(function (m) { return m.id; }))
        .then(function () { if (tok === renderToken) render(); });
      return;
    }
    var scores = {};
    matches.forEach(function (m) { var s = Storage.loadScore(m.id); if (s) scores[m.id] = s; });
    var model = Awards.computeAwards(t, matches, scores,
      { globalSettings: Storage.loadSettings(), settings: effSettings(t, null) });
    var byKey = {};
    model.awards.forEach(function (a) { byKey[a.key] = a; });
    var champ = byKey.champion, runner = byKey.runnerUp, pott = byKey.playerOfTournament;

    var summaryCard = '<div class="card summary-pdf-card"><h3>' + ic('book') + T('summary.pdfTitle') + '</h3>' +
      '<p class="small muted">' + T('summary.pdfNote') + '</p>' +
      '<div class="row no-print"><button class="btn btn-primary" id="btn-summary-pdf">' + ic('download') +
      T('summary.pdfBtn') + '</button></div></div>';
    function wireSummaryPdf() {
      var btn = $('#btn-summary-pdf', body);
      if (btn) btn.onclick = function () { downloadTournamentSummaryPdf(t, matches, scores); };
    }

    var html = '<h2>' + ic('trophy') + 'Awards ceremony</h2>' + summaryCard;
    if (!model.completedMatches) {
      body.innerHTML = html + '<div class="empty">Awards appear after the first completed match. ' +
        'The Champion, Player of the Tournament, Best Batter, Best Bowler and more will fill in automatically.</div>';
      wireSummaryPdf();
      return;
    }
    if (!model.ready) {
      html += '<div class="card awards-provisional"><p>' + ic('clock') + '<strong>Awards so far</strong> — ' +
        model.completedMatches + ' of ' + model.totalMatches + ' matches played. ' +
        'Leaders update automatically after every match; the ceremony list becomes final when the tournament ends.</p></div>';
    }

    // Champion hero (hub gradient), or the pending state.
    html += '<div class="awards-hero">';
    if (champ.name) {
      html += '<div class="hero-kicker">' + ic('crown') + ' Champion' +
        (model.championBasis === 'league' ? ' — league winners' : '') + '</div>' +
        '<div class="awards-hero-team">' + teamAvatar(t, champ.teamId) +
        '<span class="awards-hero-name">' + esc(champ.name) + '</span></div>' +
        (champ.detail ? '<p class="hero-sub">' + esc(champ.detail) + '</p>' : '') +
        (runner.name ? '<p class="awards-hero-runner">Runner-up: ' + teamAvatar(t, runner.teamId, true) +
          '<strong>' + esc(runner.name) + '</strong></p>' : '') +
        (model.finalMatch ? '<p class="awards-hero-final"><a href="#/match/' + model.finalMatch.id + '">View the final</a>' +
          (model.finalMatch.venue ? ' · ' + esc(model.finalMatch.venue) : '') + '</p>' : '');
    } else {
      html += '<div class="hero-kicker">' + ic('trophy') + ' Champion</div>' +
        '<div class="awards-hero-name">To be decided</div>' +
        '<p class="hero-sub">' + (model.championBasis === null && matches.some(function (m) { return Hub.isKnockout(m); })
          ? 'The champion will be the winner of the final.'
          : 'The champion will be decided when every match is completed.') + '</p>' +
        (model.leagueLeader ? '<p class="awards-hero-runner">League leader so far: ' +
          teamAvatar(t, model.leagueLeader.teamId, true) + '<strong>' + esc(model.leagueLeader.name) + '</strong> — ' +
          esc(model.leagueLeader.detail) + '</p>' : '');
    }
    html += '</div>';

    // Player of the Tournament spotlight.
    if (pott.name) {
      html += '<div class="card awards-pott"><h3>' + ic('star') + 'Player of the Tournament' +
        (pott.decided ? '' : ' <span class="badge">provisional</span>') + '</h3>' +
        '<p>' + playerAvatarFor(t, pott.playerId, pott.name, 'lg') + '<strong>' +
        careerLink(t, pott.playerId, pott.name) + '</strong> (' + esc(pott.teamName || '—') + ') — ' +
        esc(pott.detail) + '</p></div>';
    }

    // Award cards for the remaining individual honours.
    var cardIcons = { bestBatter: 'bat', bestBowler: 'ball', bestFielder: 'shield',
      mostMom: 'star', highestScore: 'hundred', bestFigures: 'target' };
    html += '<div class="grid grid-2">' + model.awards.filter(function (a) {
      return a.kind === 'player' && a.key !== 'playerOfTournament';
    }).map(function (a) {
      return '<div class="card award-card"><h3>' + ic(cardIcons[a.key] || 'trophy') + esc(a.title) +
        (a.name && !a.decided ? ' <span class="badge">provisional</span>' : '') + '</h3>' +
        (a.name
          ? '<p>' + playerAvatarFor(t, a.playerId, a.name, 'lg') + '<strong>' + careerLink(t, a.playerId, a.name) +
            '</strong> (' + esc(a.teamName || '—') + ')</p><p class="small muted">' + esc(a.detail) + '</p>'
          : '<p class="muted">Not yet — no qualifying performance so far.</p>') + '</div>';
    }).join('') + '</div>';

    // Shortlists (top three) for the ceremony build-up.
    function shortlistCard(title, icon, rows) {
      if (!rows.length) return '';
      return '<div class="card"><h3>' + ic(icon) + title + '</h3><ol class="awards-shortlist">' +
        rows.map(function (r) {
          return '<li>' + playerAvatarFor(t, r.playerId, r.name, 'sm') + '<strong>' +
            careerLink(t, r.playerId, r.name) + '</strong> <span class="small muted">(' +
            esc(r.teamName || '—') + ')</span> — ' + esc(r.value) + '</li>';
        }).join('') + '</ol></div>';
    }
    html += '<div class="grid grid-2">' +
      shortlistCard('Most runs — top three', 'bat', model.shortlists.batting) +
      shortlistCard('Most wickets — top three', 'ball', model.shortlists.bowling) +
      shortlistCard('MVP points — top three', 'star', model.shortlists.mvp) + '</div>';

    // Team of the Tournament (FR-AWD-04…06): role-balanced best XI.
    var tot = TeamOfTournament.computeTeamOfTournament(t, matches, scores,
      { globalSettings: Storage.loadSettings(), settings: effSettings(t, null) });
    if (tot.xi.length) {
      var captain = tot.xi.filter(function (r) { return r.isCaptain; })[0];
      var keeper = tot.xi.filter(function (r) { return r.isKeeper; })[0];
      var bal = tot.balance;
      var balParts = [];
      if (bal.batter) balParts.push(bal.batter + (bal.batter === 1 ? ' batter' : ' batters'));
      if (bal.keeper) balParts.push('1 wicket-keeper');
      if (bal.allrounder) balParts.push(bal.allrounder + (bal.allrounder === 1 ? ' all-rounder' : ' all-rounders'));
      if (bal.bowler) balParts.push(bal.bowler + (bal.bowler === 1 ? ' bowler' : ' bowlers'));
      html += '<div class="card tot-card"><h3>' + ic('trophy') + 'Team of the Tournament' +
        (tot.decided ? '' : ' <span class="badge">provisional</span>') + '</h3>' +
        '<p class="small muted">The best ' + tot.xi.length + ' of the tournament so far, balanced by role — ' +
        esc(balParts.join(' · ')) + ' · ' + bal.bowlingOptions + ' bowling options · players from ' +
        tot.countsByTeam.length + (tot.countsByTeam.length === 1 ? ' team' : ' teams') +
        (tot.countsByTeam.length ? ' (' + tot.countsByTeam.map(function (c) {
          return esc(c.name) + ' ' + c.count; }).join(', ') + ')' : '') + '.</p>' +
        (captain ? '<p>' + playerAvatarFor(t, captain.playerId, captain.name, 'lg') +
          '<strong>Captain: ' + careerLink(t, captain.playerId, captain.name) + '</strong> (' +
          esc(captain.teamName || '—') + ') — the highest MVP points in the team.' +
          (keeper ? ' <strong>Wicket-keeper: ' + careerLink(t, keeper.playerId, keeper.name) + '</strong>.' : '') +
          '</p>' : '') +
        '<div class="table-wrap"><table><thead><tr><th>#</th><th>Player</th><th>Team</th><th>Role</th>' +
        '<th>Why picked</th><th class="num">MVP pts</th></tr></thead><tbody>' +
        tot.xi.map(function (r) {
          return '<tr' + (r.isCaptain ? ' class="tot-captain"' : '') + '><td class="num">' + r.battingOrder +
            '</td><td>' + playerAvatarFor(t, r.playerId, r.name, 'sm') + '<strong>' +
            careerLink(t, r.playerId, r.name) + '</strong>' +
            (r.isCaptain ? ' <span class="badge tot-badge">C</span>' : '') +
            (r.isKeeper ? ' <span class="badge">wk</span>' : '') +
            '</td><td>' + esc(r.teamName || '—') + '</td><td>' + esc(r.roleLabel) + '</td><td>' +
            esc(r.reason) + '<br><span class="small muted">' + esc(r.detail) + '</span></td>' +
            '<td class="num">' + r.mvpTotal + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
        (tot.shortfalls.length ? '<p class="small muted">' + esc(tot.shortfalls.join(' ')) + '</p>' : '') +
        (tot.reserves.length ? '<p class="small"><strong>Reserves:</strong> ' + tot.reserves.map(function (r) {
          return careerLink(t, r.playerId, r.name) + ' <span class="small muted">(' + esc(r.teamName || '—') +
            ', ' + esc(r.roleLabel) + ')</span>'; }).join(' · ') + '</p>' : '') +
        '<p class="small muted">' + esc(tot.selectionNote) + '</p>' +
        '<div class="row no-print"><button class="btn" id="btn-tot-copy">' + ic('share') +
        'Copy Team of the Tournament</button></div></div>';
    }

    // Printable ceremony sheet: numbered announcement order.
    html += '<div class="card awards-sheet"><h3>' + ic('trophy') + 'Ceremony announcement order</h3>' +
      '<p class="small muted no-print">Read these out in order at prize-giving, or print this page for the presenter. ' +
      'The champion is announced last.</p>' +
      '<div class="table-wrap"><table><thead><tr><th>#</th><th>Award</th><th>Winner</th><th>Detail</th></tr></thead><tbody>' +
      model.awards.map(function (a, i) {
        var who = a.name
          ? (a.kind === 'team' ? teamAvatar(t, a.teamId, true) + '<strong>' + esc(a.name) + '</strong>'
            : playerAvatarFor(t, a.playerId, a.name, 'sm') + '<strong>' + careerLink(t, a.playerId, a.name) + '</strong>' +
              (a.teamName ? ' <span class="small muted">(' + esc(a.teamName) + ')</span>' : ''))
          : '<span class="muted">To be decided</span>';
        return '<tr><td class="num">' + (i + 1) + '</td><td>' + esc(a.title) + '</td><td>' + who + '</td><td>' +
          esc(a.detail || '—') + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<div class="row no-print" style="margin-top:.6rem">' +
      '<button class="btn btn-primary" id="btn-awards-print">' + ic('print') + 'Print awards sheet</button>' +
      '<button class="btn" id="btn-awards-copy">' + ic('share') + 'Copy winners list</button></div></div>';

    body.innerHTML = html;
    wireSummaryPdf();
    var printBtn = $('#btn-awards-print', body);
    if (printBtn) printBtn.onclick = function () { window.print(); };
    var totBtn = $('#btn-tot-copy', body);
    if (totBtn) totBtn.onclick = function () {
      var text = TeamOfTournament.teamText(t, tot);
      function totFallback() {
        var ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        var okCopy = false;
        try { okCopy = document.execCommand('copy'); } catch (e) { okCopy = false; }
        document.body.removeChild(ta);
        toast(okCopy ? 'Team of the Tournament copied — paste it into your group chat.' : 'Copy failed — select the text and copy it manually.', okCopy ? undefined : 'error');
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { toast('Team of the Tournament copied — paste it into your group chat.'); }, totFallback);
      } else totFallback();
    };
    var copyBtn = $('#btn-awards-copy', body);
    if (copyBtn) copyBtn.onclick = function () {
      var text = Awards.ceremonyText(t, model);
      function fallback() {
        var ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        var okCopy = false;
        try { okCopy = document.execCommand('copy'); } catch (e) { okCopy = false; }
        document.body.removeChild(ta);
        toast(okCopy ? 'Winners list copied — paste it into your group chat.' : 'Copy failed — select the text and copy it manually.', okCopy ? undefined : 'error');
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { toast('Winners list copied — paste it into your group chat.'); }, fallback);
      } else fallback();
    };
  }

  function tabFixtures(body, t, matches) {
    var canGen = can('fixtures.generate', { tournament: t });
    var viewMode = 'calendar'; // calendar list first; table keeps every action
    function actionsHTML(m) {
      return '<div class="row">' +
        (can('match.setup', { match: m, tournament: t }) && m.status === 'upcoming' ? '<a class="btn btn-sm" href="#/match/' + m.id + '/setup">Setup</a>' : '') +
        (can('match.score', { match: m, tournament: t }) && m.status !== 'completed' ? '<a class="btn btn-sm btn-primary" href="#/match/' + m.id + '/score">Score</a>' : '') +
        (can('match.edit', { match: m, tournament: t }) ? '<a class="btn btn-sm" href="#/match/' + m.id + '/edit">Edit</a>' : '') +
        (can('score.reset', { match: m, tournament: t }) && Storage.hasScore(m.id) ? '<button class="btn btn-sm" data-reset-score="' + m.id + '">Reset score</button>' : '') +
        (can('match.delete', { match: m, tournament: t }) ? '<button class="btn btn-sm btn-danger" data-del-match="' + m.id + '">Delete match</button>' : '') +
        '</div>';
    }
    function calendarHTML() {
      var groups = Scheduling.groupByDay(matches);
      var html = '';
      groups.forEach(function (g) {
        html += '<section class="cal-day' + (g.isToday ? ' cal-today' : '') + '"><div class="cal-day-head">' +
          '<h3>' + esc(g.label) + '</h3>' +
          '<span class="small muted">' + g.counts.total + (g.counts.total === 1 ? ' match' : ' matches') +
          (g.counts.live ? ' · ' + g.counts.live + ' live' : '') +
          (g.counts.completed ? ' · ' + g.counts.completed + ' completed' : '') + '</span></div>';
        g.matches.forEach(function (m) {
          html += '<div class="cal-match"><div class="cal-time">' +
            (schedTime(m) ? esc(schedTime(m)) : '<span class="muted">Time TBC</span>') + '</div>' +
            '<div class="cal-main"><a href="#/match/' + m.id + '"><strong>' + esc(matchTitle(t, m)) + '</strong></a>' +
            (m.label && m.teamAId ? ' <span class="small muted">· ' + esc(m.label) + '</span>' : '') +
            '<div class="small muted">' + (m.venue ? ic('pin') + esc(m.venue) + ' · ' : '') +
            (m.result ? esc(m.result.text) : esc(Scheduling.scheduleStatus(m).label)) + '</div></div>' +
            '<div class="cal-side">' + (m.status === 'live' ? '<span class="badge badge-live">' + ic('live', { size: 11 }) + 'LIVE</span>' : statusBadge(m.status)) +
            countdownPillHTML(m) + '</div>' +
            '<div class="cal-actions no-print">' + actionsHTML(m) + '</div></div>';
        });
        html += '</section>';
      });
      var undated = matches.filter(function (m) { return !Scheduling.dateOf(m); }).length;
      if (undated) html += '<p class="small muted">' + undated + ' match' + (undated === 1 ? ' has' : 'es have') +
        ' no date yet — use <strong>Edit</strong> on a match to set its date, start time and venue.</p>';
      return html;
    }
    function tableHTML() {
      var html = '<div class="card"><div class="table-wrap"><table><thead><tr><th>Match</th><th>Date &amp; time</th><th>Venue</th><th>Status</th><th>Result</th><th class="no-print"></th></tr></thead><tbody>';
      Scheduling.sortedMatches(matches).forEach(function (m) {
        html += '<tr><td><a href="#/match/' + m.id + '">' + esc(matchTitle(t, m)) + '</a>' +
          (m.label && m.teamAId ? '<div class="small muted">' + esc(m.label) + '</div>' : '') + '</td>' +
          '<td>' + schedWhen(m) + '</td><td>' + esc(m.venue || '—') + '</td>' +
          '<td>' + (m.status === 'live' ? '<span class="badge badge-live">' + ic('live', { size: 11 }) + 'LIVE</span>' : statusBadge(m.status)) + '</td>' +
          '<td>' + esc(m.result ? m.result.text : '—') + '</td>' +
          '<td class="no-print">' + actionsHTML(m) + '</td></tr>';
      });
      return html + '</tbody></table></div></div>';
    }
    function renderFixtures() {
      var html = bracketHTML(t, matches);
      html += '<div class="row spread"><h2>Fixtures</h2><span class="csv-actions">' +
        csvButtonHTML('fixtures', 'csv.fixtures', matches.length > 0) +
        (can('match.create', { tournament: t }) ? '<a class="btn btn-sm btn-primary no-print" href="#/match/new?tournament=' + t.id + '">+ Add match</a>' : '') + '</span></div>';
      if (matches.length) {
        var next = Scheduling.nextUpcoming(matches);
        var scheduled = matches.filter(function (m) { return Scheduling.dateOf(m); }).length;
        html += '<div class="card sched-summary"><p class="small" style="margin:0">' + ic('calendar') + '<strong>' + scheduled + ' of ' + matches.length +
          '</strong> matches scheduled' + (next ? ' · Next: <a href="#/match/' + next.id + '">' + esc(matchTitle(t, next)) + '</a> — ' +
          esc(schedLabel(next)) + ' (' + esc(Scheduling.scheduleStatus(next).label) + ')' : '') + '</p></div>';
        var conflicts = Scheduling.findConflicts(matches);
        if (conflicts.length) {
          html += '<div class="card conflict-card" role="alert"><h3>' + ic('warning') + 'Schedule clashes</h3><ul>' +
            conflicts.map(function (c) {
              var names = c.matchIds.map(function (id) {
                var mm = matches.filter(function (x) { return x.id === id; })[0];
                return mm ? '<a href="#/match/' + mm.id + '">' + esc(matchTitle(t, mm)) + '</a>' : '';
              }).filter(Boolean).join(' and ');
              return '<li>' + esc(c.label) + (names ? ' (' + names + ')' : '') + '</li>';
            }).join('') + '</ul><p class="small muted">Edit a match to move its date, start time or venue.</p></div>';
        }
        html += '<div class="row no-print sched-toggle" role="group" aria-label="Fixtures view">' +
          '<button class="btn btn-sm' + (viewMode === 'calendar' ? ' btn-primary' : '') + '" data-fixtures-view="calendar">' + ic('calendar') + 'Calendar</button>' +
          '<button class="btn btn-sm' + (viewMode === 'table' ? ' btn-primary' : '') + '" data-fixtures-view="table">Table</button></div>';
      }
      if (canGen) {
        var teamCount = (t.teams || []).length;
        var maxGroups = Math.max(2, Math.floor(teamCount / 2));
        var groupOpts = '<option value="0">No groups — single league</option>';
        for (var gi = 2; gi <= maxGroups; gi++) groupOpts += '<option value="' + gi + '">' + gi + ' groups</option>';
        html += '<div class="card no-print"><h3>Generate fixtures</h3>' +
          '<div class="form-grid"><div><label for="gen-venue">Default venue</label><input type="text" id="gen-venue" placeholder="e.g. Main Ground"></div>' +
          '<div><label for="gen-time">Start time</label><input type="time" id="gen-time"></div>' +
          '<div><label for="gen-gap">Days between rounds</label><input type="number" id="gen-gap" min="0" value="1"></div></div>' +
          '<h4 style="margin:.8rem 0 .3rem">' + ic('layers') + 'Group settings</h4>' +
          '<div class="form-grid"><div><label for="gen-groups">Groups</label><select id="gen-groups">' + groupOpts + '</select></div>' +
          '<div><label for="gen-group-mode">Team assignment</label><select id="gen-group-mode">' +
          '<option value="sequential">Sequential — in listed order</option>' +
          '<option value="snake">Snake — seeded, spreads strength</option>' +
          '<option value="random">Random draw</option></select></div>' +
          '<div><label for="gen-group-prefix">Group naming</label><select id="gen-group-prefix">' +
          '<option value="Group">Group A, B, C…</option><option value="Pool">Pool A, B, C…</option></select></div></div>' +
          '<p class="small" id="gen-group-preview" role="status"></p>' +
          '<div class="row" style="margin-top:.6rem">' +
          '<button class="btn btn-sm" id="gen-rr">Round-robin (all pairs)</button>' +
          '<button class="btn btn-sm" id="gen-groups-btn" disabled>Generate group fixtures</button>' +
          '<button class="btn btn-sm" id="gen-ko">Knockout bracket (SF + Final, TBD)</button></div>' +
          '<p class="small muted">Round-robin adds only missing pairings, one round per day-step from the tournament start date. ' +
          'Group fixtures split the teams as previewed above, save each team\'s group, and add a round-robin inside every group (the points table then shows one table per group). ' +
          'Knockout adds TBD semi-finals and a final you fill in by editing each match. Venue, time and gap apply to the fixtures you generate; edit any match later to change its own.</p></div>';
      }
      if (!matches.length) html += '<div class="empty">No fixtures yet. ' + (canGen ? 'Generate a round-robin or add matches manually.' : '') + '</div>';
      else html += viewMode === 'calendar' ? calendarHTML() : tableHTML();
      body.innerHTML = html;
      wireCsvButtons(body, { fixtures: function () { return CsvExport.fixturesCsv(t, matches); } });
      $all('[data-fixtures-view]', body).forEach(function (btn) {
        btn.onclick = function () { viewMode = btn.getAttribute('data-fixtures-view'); renderFixtures(); };
      });
      $all('[data-del-match]', body).forEach(function (btn) {
        btn.onclick = function () {
          var m = Storage.getMatch(btn.getAttribute('data-del-match'));
          if (m) deleteMatchFlow(t, m);
        };
      });
      $all('[data-reset-score]', body).forEach(function (btn) {
        btn.onclick = function () {
          var m = Storage.getMatch(btn.getAttribute('data-reset-score'));
          if (m) resetScoreFlow(t, m);
        };
      });
      function genDefaults() {
        var gapRaw = $('#gen-gap') ? Number($('#gen-gap').value) : 1;
        return { venue: $('#gen-venue') ? $('#gen-venue').value.trim() : '',
          time: Scheduling.normalizeTime($('#gen-time') ? $('#gen-time').value : ''),
          gap: isNaN(gapRaw) || gapRaw < 0 ? 1 : Math.floor(gapRaw) };
      }
      // Group settings: preview the assignment live; Generate
      // uses the previewed assignment so what you see is drawn.
      var groupAssignment = null;
      function refreshGroupPreview() {
        var sel = $('#gen-groups');
        var btn = $('#gen-groups-btn');
        var prev = $('#gen-group-preview');
        if (!sel || !btn || !prev) return;
        var count = Number(sel.value) || 0;
        if (count < 2) {
          groupAssignment = null;
          btn.disabled = true;
          prev.textContent = 'Single league: every team plays every other team.';
          return;
        }
        groupAssignment = Groups.assignGroups((t.teams || []).map(function (x) { return x.id; }),
          count, $('#gen-group-mode').value, { prefix: $('#gen-group-prefix').value });
        btn.disabled = false;
        prev.innerHTML = groupAssignment.map(function (g) {
          return '<strong>' + esc(g.name) + ':</strong> ' +
            g.teamIds.map(function (id) { return esc(teamName(t, id)); }).join(', ');
        }).join(' · ');
      }
      ['gen-groups', 'gen-group-mode', 'gen-group-prefix'].forEach(function (id) {
        var el = $('#' + id);
        if (el) el.onchange = refreshGroupPreview;
      });
      refreshGroupPreview();
      var gbtn = $('#gen-groups-btn');
      if (gbtn) gbtn.onclick = async function () {
        if ((t.teams || []).length < 4) return toast('Add at least 4 teams for group fixtures.', 'error');
        if (!groupAssignment) return toast('Choose 2 or more groups first.', 'error');
        var dflt = genDefaults();
        // Save group membership on the teams first.
        var groupOf = {};
        groupAssignment.forEach(function (g) { g.teamIds.forEach(function (id) { groupOf[id] = g.name; }); });
        (t.teams || []).forEach(function (team) { team.group = groupOf[team.id] || team.group; });
        var resT = await Storage.saveTournament(t);
        if (saveFailed(resT)) return;
        var existing = {};
        matchesOf(t.id).forEach(function (m) { if (m.teamAId && m.teamBId) existing[[m.teamAId, m.teamBId].sort().join('|')] = 1; });
        var toAdd = [];
        Groups.fixturesForGroups(groupAssignment).forEach(function (f) {
          var key = [f.teamAId, f.teamBId].sort().join('|');
          if (existing[key]) return;
          existing[key] = 1;
          var roundDate = Scheduling.validDate(t.startDate || '') ? Scheduling.addDays(t.startDate, (f.round - 1) * dflt.gap) : '';
          toAdd.push({ id: Storage.uid('m'), tournamentId: t.id, teamAId: f.teamAId, teamBId: f.teamBId,
            label: f.label, group: f.group, venue: dflt.venue, date: roundDate, time: dflt.time, overs: null, status: 'upcoming',
            toss: { winnerTeamId: null, decision: null }, playingXI: {}, battingFirstTeamId: null,
            scorers: [], settings: {}, result: null, createdAt: Storage.nowISO(), updatedAt: Storage.nowISO() });
        });
        for (var i = 0; i < toAdd.length; i++) {
          var res = await Storage.saveMatch(toAdd[i]);
          if (saveFailed(res)) return;
        }
        Storage.logActivity(user().id, 'fixtures.groups', t.name + ': ' + groupAssignment.length +
          ' groups (' + groupAssignment.map(function (g) { return g.name; }).join(', ') + '), added ' + toAdd.length + ' matches');
        toast('Groups saved. Added ' + toAdd.length + ' group matches.');
        render();
      };
      var rr = $('#gen-rr');
      if (rr) rr.onclick = async function () {
        if ((t.teams || []).length < 2) return toast('Add at least 2 teams first.', 'error');
        var dflt = genDefaults();
        var existing = {};
        matchesOf(t.id).forEach(function (m) { if (m.teamAId && m.teamBId) existing[[m.teamAId, m.teamBId].sort().join('|')] = 1; });
        var toAdd = [];
        Storage.roundRobinPairs(t.teams.map(function (x) { return x.id; })).forEach(function (pairs, ri) {
          var roundDate = Scheduling.validDate(t.startDate || '') ? Scheduling.addDays(t.startDate, ri * dflt.gap) : '';
          pairs.forEach(function (pair) {
            var key = pair.slice().sort().join('|');
            if (existing[key]) return;
            existing[key] = 1;
            toAdd.push({ id: Storage.uid('m'), tournamentId: t.id, teamAId: pair[0], teamBId: pair[1],
              label: 'Round ' + (ri + 1), venue: dflt.venue, date: roundDate, time: dflt.time, overs: null, status: 'upcoming',
              toss: { winnerTeamId: null, decision: null }, playingXI: {}, battingFirstTeamId: null,
              scorers: [], settings: {}, result: null, createdAt: Storage.nowISO(), updatedAt: Storage.nowISO() });
          });
        });
        for (var i = 0; i < toAdd.length; i++) {
          var res = await Storage.saveMatch(toAdd[i]);
          if (saveFailed(res)) return;
        }
        Storage.logActivity(user().id, 'fixtures.roundRobin', t.name + ': added ' + toAdd.length + ' matches');
        toast(toAdd.length ? ('Added ' + toAdd.length + ' round-robin matches.') : 'All pairings already exist.');
        render();
      };
      var ko = $('#gen-ko');
      if (ko) ko.onclick = async function () {
        var dflt = genDefaults();
        var labels = ['Semi-final 1 (1st vs 4th)', 'Semi-final 2 (2nd vs 3rd)', 'Final (Winner SF1 vs Winner SF2)'];
        for (var i = 0; i < labels.length; i++) {
          var koDate = Scheduling.validDate(t.endDate || '')
            ? Scheduling.addDays(t.endDate, i === 2 ? dflt.gap : 0) : '';
          var res = await Storage.saveMatch({ id: Storage.uid('m'), tournamentId: t.id, teamAId: null, teamBId: null,
            label: labels[i], venue: dflt.venue, date: koDate, time: dflt.time, overs: null, status: 'upcoming',
            toss: { winnerTeamId: null, decision: null }, playingXI: {}, battingFirstTeamId: null,
            scorers: [], settings: {}, result: null, createdAt: Storage.nowISO(), updatedAt: Storage.nowISO() });
          if (saveFailed(res)) return;
        }
        Storage.logActivity(user().id, 'fixtures.knockout', t.name + ': added SF + Final TBD matches');
        toast('Knockout bracket added. Edit each match to fill in teams.'); render();
      };
    }
    renderFixtures();
  }

  function tabTeams(body, t) {
    var canManage = can('team.manage', { tournament: t });
    var settings = effSettings(t, null);
    var html = '<h2>Teams &amp; players</h2><p class="small muted">Squad size limit: ' + settings.squadSize + ' per team (from settings).</p>';
    if (canManage) {
      html += '<div class="card no-print"><h3>Add team</h3><form id="team-form"><div class="row">' +
        '<input type="text" id="team-name" placeholder="Team name" required style="flex:1">' +
        '<button class="btn btn-primary" type="submit">Add team</button></div></form></div>';
    }
    if (canManage && (t.teams || []).length) {
      html += '<div class="card no-print"><h3>Add multiple players</h3>' +
        '<p class="small muted">Paste player names separated by commas or new lines — they are added all at once. ' +
        'Bulk-added players are set as <strong>All-rounder</strong>; edit individual roles later. ' +
        'Prefer one by one? Use the Add player form under each team.</p>' +
        '<form id="bulk-form"><div class="form-grid"><div><label for="bulk-team">Team</label><select id="bulk-team">' +
        (t.teams || []).map(function (team) { return '<option value="' + team.id + '">' + esc(team.name) + '</option>'; }).join('') +
        '</select></div></div>' +
        '<label for="bulk-names">Player names (comma or new line separated)</label>' +
        '<textarea id="bulk-names" rows="4" placeholder="Rahim, Karim, Jamal&#10;Sakib, Tamim"></textarea>' +
        '<button class="btn btn-primary" type="submit" style="margin-top:.6rem">Add players</button></form></div>';
    }
    if (!(t.teams || []).length) html += '<div class="empty">No teams yet.</div>';
    (t.teams || []).forEach(function (team) {
      var players = (t.players || []).filter(function (p) { return p.teamId === team.id; });
      html += '<div class="card" style="border-top:4px solid ' + teamColor(t, team.id) + '"><div class="row spread"><h3>' + teamAvatar(t, team.id) + esc(team.name) + ' <span class="badge">' + players.length + '/' + settings.squadSize + '</span>' +
        (team.group ? ' <span class="badge group-badge">' + esc(team.group) + '</span>' : '') + '</h3>' +
        (canManage ? '<div class="row no-print"><button class="btn btn-sm" data-rename-team="' + team.id + '">Rename</button>' +
          '<button class="btn btn-sm btn-danger" data-del-team="' + team.id + '">Delete team</button></div>' : '') + '</div>' +
        (canManage ? colorPickerHTML(team, teamColor(t, team.id), 'team') : '') +
        (canManage ? '<div class="row no-print" style="margin:.3rem 0"><label class="small muted" for="group-' + team.id + '">Group</label>' +
          '<select id="group-' + team.id + '" data-team-group="' + team.id + '" style="width:auto">' +
          '<option value="">No group</option>' +
          ['Group', 'Pool'].map(function (pfx) {
            return [0, 1, 2, 3, 4, 5].map(function (i) {
              var gn = Groups.groupName(i, pfx);
              return '<option value="' + gn + '"' + (team.group === gn ? ' selected' : '') + '>' + gn + '</option>';
            }).join('');
          }).join('') + '</select></div>' : '');
      if (!players.length) html += '<div class="empty">No players in this team yet.</div>';
      else {
        html += '<div class="table-wrap"><table><thead><tr><th>Player</th><th>Role</th><th class="no-print"></th></tr></thead><tbody>';
        players.forEach(function (p) {
          html += '<tr><td>' + playerAvatarHTML(p.name, teamColor(t, team.id), 'sm') + esc(p.name) + '</td><td>' + esc(p.role || 'Player') + '</td>' +
            '<td class="no-print">' + (canManage
              ? '<button class="btn btn-sm" data-edit-player="' + p.id + '">Edit</button> <button class="btn btn-sm btn-danger" data-del-player="' + p.id + '">Remove</button>' : '') + '</td></tr>';
        });
        html += '</tbody></table></div>';
      }
      if (canManage) {
        html += '<form class="player-form no-print" data-team="' + team.id + '"><div class="row" style="margin-top:.6rem">' +
          '<input type="text" name="pname" placeholder="Player name" required style="flex:2">' +
          '<select name="prole" style="flex:1;width:auto"><option>Batter</option><option>Bowler</option><option>All-rounder</option><option>Wicket-keeper</option><option>Player</option></select>' +
          '<button class="btn btn-sm btn-primary" type="submit">Add player</button></div></form>';
      }
      html += '</div>';
    });
    body.innerHTML = html;
    $all('[data-team-group]', body).forEach(function (sel) {
      sel.onchange = async function () {
        if (!canManage) return toast('Not allowed.', 'error');
        var team = t.teams.filter(function (x) { return x.id === sel.getAttribute('data-team-group'); })[0];
        if (!team) return;
        if (sel.value) team.group = sel.value; else delete team.group;
        var res = await Storage.saveTournament(t);
        if (saveFailed(res)) return;
        Storage.logActivity(user().id, 'team.group', t.name + ': ' + team.name + ' group ' + (team.group || 'none'));
        toast('Team group updated.'); render();
      };
    });
    if (canManage) wireColorPicker(body, 'team', async function (teamId, value) {
      var team = t.teams.filter(function (x) { return x.id === teamId; })[0];
      if (!team) return;
      if (value == null) delete team.color;
      else {
        var hex = TeamColors.resolveColor(value);
        if (!hex) return toast('That colour is not valid.', 'error');
        team.color = hex;
      }
      var res = await Storage.saveTournament(t);
      if (saveFailed(res)) return;
      Storage.logActivity(user().id, 'team.color', t.name + ': ' + team.name + ' colour ' + (team.color || 'auto'));
      toast('Team colour updated.'); render();
    });
    var tf = $('#team-form');
    if (tf) tf.onsubmit = async function (e) {
      e.preventDefault();
      if (!canManage) return toast('Not allowed.', 'error');
      var name = $('#team-name').value.trim(); if (!name) return;
      t.teams.push({ id: Storage.uid('team'), name: name, color: TeamColors.nextUnusedColor(t.teams, name) });
      var res = await Storage.saveTournament(t);
      if (saveFailed(res)) return;
      Storage.logActivity(user().id, 'team.add', t.name + ': ' + name);
      toast('Team added.'); render();
    };
    var bulkForm = $('#bulk-form');
    if (bulkForm) bulkForm.onsubmit = async function (e) {
      e.preventDefault();
      if (!canManage) return toast('Not allowed.', 'error');
      var teamId = $('#bulk-team').value;
      var report = Storage.bulkAddPlayers(t, teamId, $('#bulk-names').value, settings.squadSize);
      if (!report.added.length && !report.notAdded.length && !report.duplicatesSkipped) {
        return toast('No names found — paste names separated by commas or new lines.', 'error');
      }
      if (report.added.length) {
        var res = await Storage.saveTournament(t);
        if (saveFailed(res)) return;
        Storage.logActivity(user().id, 'player.bulkAdd', t.name + ': added ' + report.added.length +
          ' player(s) to ' + teamName(t, teamId));
      }
      var msg = 'Added ' + report.added.length + ' player' + (report.added.length === 1 ? '' : 's') + '.';
      if (report.duplicatesSkipped) msg += ' ' + report.duplicatesSkipped + ' duplicate' + (report.duplicatesSkipped === 1 ? '' : 's') + ' skipped.';
      if (report.notAdded.length) msg += ' ' + report.notAdded.length + ' not added — squad full (max ' + settings.squadSize + '): ' + report.notAdded.join(', ') + '.';
      toast(msg, report.added.length ? undefined : 'error');
      render();
    };
    $all('.player-form', body).forEach(function (form) {
      form.onsubmit = async function (e) {
        e.preventDefault();
        if (!canManage) return toast('Not allowed.', 'error');
        var teamId = form.getAttribute('data-team');
        var count = (t.players || []).filter(function (p) { return p.teamId === teamId; }).length;
        if (count >= settings.squadSize) return toast('Squad is full (' + settings.squadSize + '). Increase squad size in Settings to add more.', 'error');
        var name = form.pname.value.trim(); if (!name) return;
        t.players.push({ id: Storage.uid('p'), name: name, teamId: teamId, role: form.prole.value });
        var res = await Storage.saveTournament(t);
        if (saveFailed(res)) return;
        Storage.logActivity(user().id, 'player.add', t.name + ': ' + name);
        toast('Player added.'); render();
      };
    });
    $all('[data-del-team]', body).forEach(function (btn) {
      btn.onclick = function () {
        var team = t.teams.filter(function (x) { return x.id === btn.getAttribute('data-del-team'); })[0];
        confirmModal('Delete team?', 'Delete "' + team.name + '" and its players?', 'Delete', async function () {
          if (!canManage) return toast('Not allowed.', 'error');
          t.teams = t.teams.filter(function (x) { return x.id !== team.id; });
          t.players = t.players.filter(function (p) { return p.teamId !== team.id; });
          var res = await Storage.saveTournament(t);
          if (saveFailed(res)) return;
          toast('Team deleted.'); render();
        });
      };
    });
    $all('[data-rename-team]', body).forEach(function (btn) {
      btn.onclick = function () {
        var team = t.teams.filter(function (x) { return x.id === btn.getAttribute('data-rename-team'); })[0];
        openModal('<h3>Rename team</h3><label for="rn-name">Team name</label><input type="text" id="rn-name" value="' + esc(team.name) + '">' +
          '<div class="row" style="justify-content:flex-end;margin-top:1rem"><button class="btn" id="rn-cancel">Cancel</button><button class="btn btn-primary" id="rn-ok">Save</button></div>');
        $('#rn-cancel').onclick = closeModal;
        $('#rn-ok').onclick = async function () {
          team.name = $('#rn-name').value.trim() || team.name;
          var res = await Storage.saveTournament(t);
          if (saveFailed(res)) return;
          closeModal(); toast('Team renamed.'); render();
        };
      };
    });
    $all('[data-edit-player]', body).forEach(function (btn) {
      btn.onclick = function () {
        var p = t.players.filter(function (x) { return x.id === btn.getAttribute('data-edit-player'); })[0];
        openModal('<h3>Edit player</h3><label for="ep-name">Name</label><input type="text" id="ep-name" value="' + esc(p.name) + '">' +
          '<label for="ep-role">Role</label><select id="ep-role">' + ['Batter', 'Bowler', 'All-rounder', 'Wicket-keeper', 'Player'].map(function (r) {
            return '<option' + (p.role === r ? ' selected' : '') + '>' + r + '</option>';
          }).join('') + '</select>' +
          '<label for="ep-team">Team</label><select id="ep-team">' + t.teams.map(function (team) {
            return '<option value="' + team.id + '"' + (p.teamId === team.id ? ' selected' : '') + '>' + esc(team.name) + '</option>';
          }).join('') + '</select>' +
          '<div class="row" style="justify-content:flex-end;margin-top:1rem"><button class="btn" id="ep-cancel">Cancel</button><button class="btn btn-primary" id="ep-ok">Save</button></div>');
        $('#ep-cancel').onclick = closeModal;
        $('#ep-ok').onclick = async function () {
          var newTeam = $('#ep-team').value;
          if (newTeam !== p.teamId) {
            var count = t.players.filter(function (x) { return x.teamId === newTeam; }).length;
            if (count >= settings.squadSize) return toast('Target squad is full.', 'error');
          }
          p.name = $('#ep-name').value.trim() || p.name; p.role = $('#ep-role').value; p.teamId = newTeam;
          var res = await Storage.saveTournament(t);
          if (saveFailed(res)) return;
          closeModal(); toast('Player updated.'); render();
        };
      };
    });
    $all('[data-del-player]', body).forEach(function (btn) {
      btn.onclick = function () {
        var p = t.players.filter(function (x) { return x.id === btn.getAttribute('data-del-player'); })[0];
        confirmModal('Remove player?', 'Remove "' + p.name + '" from the squad?', 'Remove', async function () {
          if (!canManage) return toast('Not allowed.', 'error');
          t.players = t.players.filter(function (x) { return x.id !== p.id; });
          var res = await Storage.saveTournament(t);
          if (saveFailed(res)) return;
          toast('Player removed.'); render();
        });
      };
    });
  }

  /* Settings editor — shared by global / tournament / match scopes.
   * scope: 'global' | 'tournament' | 'match'. Shows source badge per value;
   * "Set" writes an override at this scope, "Reset" clears it (inherit). */
  function settingsEditorHTML(scope, t, m) {
    var res = resolved(t, m);
    var overrides = scope === 'global' ? Storage.loadSettings() : (scope === 'tournament' ? (t.settings || {}) : (m.settings || {}));
    var defs = Settings.SETTING_DEFS.filter(function (d) {
      return scope !== 'match' || Settings.MATCH_ALLOWED.indexOf(d.key) !== -1;
    });
    var html = '';
    defs.forEach(function (def) {
      var hasOverride = Object.prototype.hasOwnProperty.call(overrides, def.key);
      var effVal = res.values[def.key];
      var inputVal = hasOverride ? overrides[def.key] : effVal;
      var input = '';
      if (def.type === 'checkbox') {
        input = '<select id="set-' + def.key + '" style="width:auto"><option value="true"' + (inputVal ? ' selected' : '') + '>Enabled</option><option value="false"' + (!inputVal ? ' selected' : '') + '>Disabled</option></select>';
      } else if (def.type === 'select') {
        input = '<select id="set-' + def.key + '" style="width:auto">' + def.options.map(function (o) {
          return '<option value="' + o + '"' + (inputVal === o ? ' selected' : '') + '>' + o + '</option>';
        }).join('') + '</select>';
      } else if (def.type === 'extras') {
        var ex = inputVal || {};
        input = ['byes', 'legByes', 'overthrows'].map(function (k) {
          return '<label class="check-line"><input type="checkbox" id="set-extras-' + k + '"' + (ex[k] ? ' checked' : '') + '> ' + k + '</label>';
        }).join(' ');
      } else if (def.type === 'tiebreakers') {
        input = '<input type="text" id="set-' + def.key + '" value="' + esc((inputVal || []).join(', ')) + '" style="max-width:320px">';
      } else {
        input = '<input type="number" id="set-' + def.key + '" value="' + (inputVal == null ? '' : inputVal) + '" placeholder="' + (def.type === 'numberOrNull' ? 'inherit' : '') + '" style="max-width:160px">';
      }
      html += '<div class="setting-row"><div class="setting-head"><strong>' + esc(def.label) + '</strong>' +
        '<span class="badge badge-src-' + res.sources[def.key] + '">' + esc(res.sources[def.key]) + '</span>' +
        (hasOverride && scope !== 'global' ? '<span class="badge badge-src-' + scope + '">override set</span>' : '') + '</div>' +
        (def.help ? '<div class="small muted">' + esc(def.help) + '</div>' : '') +
        '<div class="row" style="margin-top:.35rem">' + input +
        '<button class="btn btn-sm btn-primary" data-set-key="' + def.key + '">Set</button>' +
        (scope !== 'global' && hasOverride ? '<button class="btn btn-sm" data-reset-key="' + def.key + '">Reset to global</button>' : '') +
        (scope === 'global' ? '<button class="btn btn-sm" data-reset-key="' + def.key + '">Restore default</button>' : '') +
        '</div></div>';
    });
    return html;
  }
  function wireSettingsEditor(root, scope, t, m, canEdit) {
    if (!canEdit) return;
    $all('[data-set-key]', root).forEach(function (btn) {
      btn.onclick = async function () {
        var key = btn.getAttribute('data-set-key');
        var def = Settings.SETTING_DEFS.filter(function (d) { return d.key === key; })[0];
        var value;
        if (def.type === 'extras') {
          value = { byes: $('#set-extras-byes').checked, legByes: $('#set-extras-legByes').checked, overthrows: $('#set-extras-overthrows').checked };
        } else if (def.type === 'checkbox') {
          value = $('#set-' + key).value === 'true';
        } else {
          var parsed = Settings.parseValue(def, $('#set-' + key).value);
          if (!parsed.ok) return toast(parsed.error, 'error');
          value = parsed.value;
        }
        var res;
        if (scope === 'global') {
          if (!can('settings.global')) return toast('Admin only.', 'error');
          var g = Storage.loadSettings(); g[key] = value; res = await Storage.saveSettings(g);
          if (saveFailed(res)) return;
          Storage.logActivity(user().id, 'settings.global', key + ' = ' + JSON.stringify(value));
        } else if (scope === 'tournament') {
          if (!can('tournament.settings', { tournament: t })) return toast('Not allowed.', 'error');
          t.settings = t.settings || {}; t.settings[key] = value; res = await Storage.saveTournament(t);
          if (saveFailed(res)) return;
          Storage.logActivity(user().id, 'settings.tournament', t.name + ': ' + key + ' = ' + JSON.stringify(value));
        } else {
          if (!can('match.edit', { match: m, tournament: t })) return toast('Not allowed.', 'error');
          m.settings = m.settings || {}; m.settings[key] = value; res = await Storage.saveMatch(m);
          if (saveFailed(res)) return;
          Storage.logActivity(user().id, 'settings.match', matchTitle(t, m) + ': ' + key + ' = ' + JSON.stringify(value));
        }
        toast('Setting saved.'); render();
      };
    });
    $all('[data-reset-key]', root).forEach(function (btn) {
      btn.onclick = async function () {
        var key = btn.getAttribute('data-reset-key');
        var res;
        if (scope === 'global') {
          var g = Storage.loadSettings(); g[key] = JSON.parse(JSON.stringify(Settings.DEFAULT_SETTINGS[key])); res = await Storage.saveSettings(g);
        } else if (scope === 'tournament') { delete (t.settings || {})[key]; res = await Storage.saveTournament(t); }
        else { delete (m.settings || {})[key]; res = await Storage.saveMatch(m); }
        if (saveFailed(res)) return;
        toast('Reset.'); render();
      };
    });
  }

  function tabTournamentSettings(body, t) {
    var canEdit = can('tournament.settings', { tournament: t });
    var html = '<div class="card"><h2>Tournament settings</h2>' +
      '<p class="small muted">Values inherit Global → Tournament → Match. Badges show where each effective value comes from. ' +
      (canEdit ? 'Use Set to override at tournament level, Reset to go back to the global value.' : 'Only the owner, co-owners, co-organizers, or an admin can change these.') + '</p>' +
      settingsEditorHTML('tournament', t, null) + '</div>';
    if (can('tournament.delete', { tournament: t })) {
      var ms = matchesOf(t.id);
      var scoreCount = ms.filter(function (m) { return Storage.hasScore(m.id); }).length;
      html += '<div class="card card-danger"><h2>Danger zone</h2>' +
        '<p class="small muted">Deleting this tournament permanently removes it, its ' + ms.length +
        ' match(es), and ' + scoreCount + ' score record(s). This cannot be undone. ' +
        'Export the tournament JSON first if you might need it later.</p>' +
        '<button class="btn btn-danger" id="btn-delete-t-settings">Delete tournament</button></div>';
    }
    body.innerHTML = html;
    wireSettingsEditor(body, 'tournament', t, null, canEdit);
    var bd = $('#btn-delete-t-settings');
    if (bd) bd.onclick = function () { deleteTournamentFlow(t); };
  }

  function tabAssignments(body, t) {
    var me = user();
    var canAssign = can('tournament.assign', { tournament: t });
    var ownerLevel = Permissions.isOwnerLevel(me, t);
    var users = Storage.loadUsers();
    function roleOptions(selected) {
      var roles = ownerLevel ? Permissions.ASSIGNMENT_ROLES : ['co-organizer', 'scorer', 'viewer'];
      return roles.map(function (r) {
        var label = r === 'co-owner' ? 'Co-owner — full owner access' : Permissions.assignmentRoleLabel(r);
        return '<option value="' + r + '"' + (r === selected ? ' selected' : '') + '>' + esc(label) + '</option>';
      }).join('');
    }
    function reasonText(reason) {
      if (reason === 'owner-protected') return 'The tournament owner (creator) cannot be removed or demoted.';
      if (reason === 'owner-level-required') return 'Only the owner, a co-owner, or an admin can grant or change the Co-owner role.';
      if (reason === 'outside-branch') return 'Moderators can only assign users from their own branch.';
      if (reason === 'user-not-found') return 'That user does not exist.';
      if (reason === 'user-inactive') return 'That user account is deactivated.';
      if (reason === 'not-assigned') return 'That user is not assigned.';
      return 'Not allowed.';
    }
    var html = '<div class="card"><h2>Assigned to</h2>' +
      '<p class="small muted">The <strong>Owner (creator)</strong> always keeps full control and cannot be removed or demoted. ' +
      '<strong>Co-owners</strong> can do everything the owner can — score, edit, assign people, and delete the tournament. ' +
      'Co-organizers can edit and assign scorers/viewers; scorers can score any match; viewers can read private details. ' +
      'Only existing (admin-created) users can be assigned. Anyone assigned can leave the tournament.</p>';
    html += '<div class="table-wrap"><table><thead><tr><th>User</th><th>Role</th><th class="no-print"></th></tr></thead><tbody>';
    // Owner row pinned first, no controls.
    html += '<tr><td>' + esc(userName(t.ownerId)) + ' <span class="muted small">(' + esc((Auth.findUser(t.ownerId) || {}).username || '') + ')</span></td>' +
      '<td><span class="badge">Owner (creator)</span></td><td class="no-print"><span class="small muted">Creator</span></td></tr>';
    (t.assignments || []).forEach(function (a) {
      var canChange = Permissions.canManageAssignment(me, t, a.userId, a.role).ok && canAssign;
      var canRemove = Permissions.canManageAssignment(me, t, a.userId, null).ok;
      var isSelf = me && me.id === a.userId;
      html += '<tr><td>' + esc(userName(a.userId)) + ' <span class="muted small">(' + esc((Auth.findUser(a.userId) || {}).username || '') + ')</span></td><td>' +
        (canChange
          ? '<select data-role-for="' + a.userId + '" style="width:auto">' + roleOptions(a.role) + '</select>'
          : '<span class="badge">' + esc(Permissions.assignmentRoleLabel(a.role)) + '</span>') +
        '</td><td class="no-print">' +
        (canRemove ? '<button class="btn btn-sm btn-danger" data-unassign="' + a.userId + '">' + (isSelf ? 'Leave tournament' : 'Remove') + '</button>' : '') +
        '</td></tr>';
    });
    html += '</tbody></table></div>';
    if (!(t.assignments || []).length) html += '<div class="empty">No other assignments yet.</div>';
    if (canAssign) {
      var assignedIds = (t.assignments || []).map(function (a) { return a.userId; });
      // Moderators only ever see (and assign) their branch users.
      var candidatePool = Permissions.visibleUsersFor(me, users);
      var candidates = candidatePool.filter(function (u) { return u.active && u.id !== t.ownerId && assignedIds.indexOf(u.id) === -1; });
      html += '<h3>Add assignment</h3>' + (candidates.length
        ? '<form id="assign-form"><div class="row"><select id="assign-user" style="width:auto">' +
          candidates.map(function (u) { return '<option value="' + u.id + '">' + esc(u.displayName) + ' (' + esc(u.username) + ')</option>'; }).join('') +
          '</select><select id="assign-role" style="width:auto">' + roleOptions('scorer') + '</select>' +
          '<button class="btn btn-primary btn-sm" type="submit">Assign</button></div>' +
          '<p class="small muted" id="assign-role-hint"></p></form>'
        : '<div class="empty">No unassigned users available. An admin can create users under Admin → Users.</div>');
    }
    html += '</div>';
    body.innerHTML = html;
    function updateHint() {
      var sel = $('#assign-role'), hint = $('#assign-role-hint');
      if (!sel || !hint) return;
      hint.textContent = sel.value === 'co-owner'
        ? 'Co-owner — full owner access: can do everything the owner can, including deleting the tournament.'
        : (sel.value === 'co-organizer' ? 'Co-organizer: can edit the tournament and assign scorers/viewers, but cannot delete the tournament.'
          : (sel.value === 'scorer' ? 'Scorer: can score any match in this tournament.' : 'Viewer: read-only, including private tournament details.'));
    }
    var roleSel = $('#assign-role');
    if (roleSel) { roleSel.onchange = updateHint; updateHint(); }
    var form = $('#assign-form');
    if (form) form.onsubmit = async function (e) {
      e.preventDefault();
      var res = await Storage.setTournamentAssignment(t.id, me, $('#assign-user').value, $('#assign-role').value);
      if (!res.ok) return toast(reasonText(res.reason), 'error');
      toast('Assigned.'); render();
    };
    $all('[data-role-for]', body).forEach(function (sel) {
      sel.onchange = async function () {
        var res = await Storage.setTournamentAssignment(t.id, me, sel.getAttribute('data-role-for'), sel.value);
        if (!res.ok) { toast(reasonText(res.reason), 'error'); render(); return; }
        toast('Role updated.'); render();
      };
    });
    $all('[data-unassign]', body).forEach(function (btn) {
      btn.onclick = function () {
        var targetId = btn.getAttribute('data-unassign');
        var isSelf = me && me.id === targetId;
        var doRemove = async function () {
          var res = await Storage.removeTournamentAssignment(t.id, me, targetId);
          if (!res.ok) return toast(reasonText(res.reason), 'error');
          toast(isSelf ? 'You left the tournament.' : 'Assignment removed.');
          if (isSelf && !can('tournament.view', { tournament: Storage.getTournament(t.id) })) navigate('#/tournaments');
          render();
        };
        if (isSelf) {
          confirmModal('Leave tournament?', 'You will immediately lose your access to "' + t.name + '".', 'Leave tournament', doRemove);
        } else doRemove();
      };
    });
  }

  /* ---------- Tournament form ---------- */
  function viewTournamentForm(app, id) {
    var t = id ? Storage.getTournament(id) : null;
    if (id && (!t || !can('tournament.edit', { tournament: t }))) {
      app.innerHTML = '<div class="empty"><h2>Not allowed</h2><p>You cannot edit this tournament.</p></div>'; return;
    }
    if (!id && !can('tournament.create')) {
      app.innerHTML = '<div class="empty"><h2>Login required</h2><p>Log in to create a tournament.</p><p><a class="btn btn-primary" href="#/login">Login</a></p></div>'; return;
    }
    var s = t ? (t.settings || {}) : {};
    app.innerHTML = '<h1>' + (t ? 'Edit tournament' : 'Create tournament') + '</h1><div class="card"><form id="t-form">' +
      '<div class="form-grid"><div><label for="f-name">Name *</label><input type="text" id="f-name" required value="' + esc(t ? t.name : '') + '"></div>' +
      '<div><label for="f-format">Format</label><select id="f-format">' + ['T20', 'ODI', 'Test', 'Custom'].map(function (f) {
        return '<option' + (t && t.format === f ? ' selected' : '') + '>' + f + '</option>';
      }).join('') + '</select></div>' +
      '<div><label for="f-overs">Overs per innings (blank = unlimited)</label><input type="number" id="f-overs" min="1" value="' + (s.oversPerInnings == null ? '' : s.oversPerInnings) + '"></div>' +
      '<div><label for="f-squad">Squad size</label><input type="number" id="f-squad" min="2" value="' + (s.squadSize || 11) + '"></div>' +
      '<div><label for="f-ball">Ball type</label><select id="f-ball">' + ['white', 'red', 'pink'].map(function (b) {
        return '<option' + (s.ballType === b ? ' selected' : '') + '>' + b + '</option>';
      }).join('') + '</select></div>' +
      '<div><label for="f-vis">Visibility</label><select id="f-vis"><option value="public"' + (!t || t.visibility === 'public' ? ' selected' : '') + '>Public (anyone can watch)</option><option value="private"' + (t && t.visibility === 'private' ? ' selected' : '') + '>Private (assignees only)</option></select></div>' +
      '<div><label for="f-start">Start date</label><input type="date" id="f-start" value="' + esc(t ? t.startDate : '') + '"></div>' +
      '<div><label for="f-end">End date</label><input type="date" id="f-end" value="' + esc(t ? t.endDate : '') + '"></div>' +
      '<div><label for="f-pw">Points: win</label><input type="number" id="f-pw" min="0" value="' + (s.pointsWin == null ? 2 : s.pointsWin) + '"></div>' +
      '<div><label for="f-pt">Points: tie / no-result</label><input type="number" id="f-pt" min="0" value="' + (s.pointsTie == null ? 1 : s.pointsTie) + '"></div></div>' +
      (!t ? '<label for="f-teams">Teams (one per line, optional)</label><textarea id="f-teams" rows="4" placeholder="Team A&#10;Team B"></textarea>' : '') +
      '<div class="row" style="margin-top:1rem"><button class="btn btn-primary" type="submit">' + (t ? 'Save changes' : 'Create tournament') + '</button>' +
      '<a class="btn" href="' + (t ? '#/tournament/' + t.id : '#/tournaments') + '">Cancel</a>' +
      (t && can('tournament.delete', { tournament: t }) ? '<button class="btn btn-danger" type="button" id="f-delete">Delete tournament</button>' : '') +
      '</div><p class="small muted">More rules (extras, free hit, bonus points, tiebreakers…) live in the tournament Settings tab after creation.</p></form></div>';
    $('#f-format').onchange = function () {
      var preset = Settings.FORMAT_PRESETS[this.value];
      if (preset && preset.oversPerInnings !== undefined) $('#f-overs').value = preset.oversPerInnings == null ? '' : preset.oversPerInnings;
    };
    $('#t-form').onsubmit = async function (e) {
      e.preventDefault();
      var name = $('#f-name').value.trim(); if (!name) return toast('Name is required.', 'error');
      var oversRaw = $('#f-overs').value;
      var settings = t ? JSON.parse(JSON.stringify(t.settings || {})) : {};
      settings.oversPerInnings = oversRaw === '' ? null : Number(oversRaw);
      settings.squadSize = Number($('#f-squad').value) || 11;
      settings.ballType = $('#f-ball').value;
      settings.pointsWin = Number($('#f-pw').value);
      settings.pointsTie = Number($('#f-pt').value);
      settings.pointsNoResult = Number($('#f-pt').value);
      if (t) {
        t.name = name; t.format = $('#f-format').value; t.visibility = $('#f-vis').value;
        t.startDate = $('#f-start').value; t.endDate = $('#f-end').value; t.settings = settings;
        var res = await Storage.saveTournament(t);
        if (saveFailed(res)) return;
        Storage.logActivity(user().id, 'tournament.edit', name);
        toast('Tournament saved.'); navigate('#/tournament/' + t.id);
      } else {
        var nt = { id: Storage.uid('t'), name: name, format: $('#f-format').value, visibility: $('#f-vis').value,
          status: 'draft', ownerId: user().id, settings: settings, teams: [], players: [], assignments: [],
          startDate: $('#f-start').value, endDate: $('#f-end').value, createdAt: Storage.nowISO(), updatedAt: Storage.nowISO() };
        $('#f-teams').value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean)
          .forEach(function (tn) { nt.teams.push({ id: Storage.uid('team'), name: tn, color: TeamColors.nextUnusedColor(nt.teams, tn) }); });
        var res2 = await Storage.saveTournament(nt);
        if (saveFailed(res2)) return;
        Storage.logActivity(user().id, 'tournament.create', name);
        toast('Tournament created. Add players, then generate fixtures.'); navigate('#/tournament/' + nt.id + '?tab=teams');
      }
    };
    var del = $('#f-delete');
    if (del) del.onclick = function () { deleteTournamentFlow(t); };
  }

  /* ---------- Standalone match form ---------- */
  // Arrange a one-off match without creating a tournament. The match
  // carries its own two teams + player pool; setup/scoring/result/MoM/
  // PDF then work exactly like tournament matches.
  function viewStandaloneMatchForm(app) {
    if (!can('match.createStandalone')) {
      app.innerHTML = '<div class="empty"><h2>Login required</h2><p>Log in to arrange a standalone match.</p><p><a class="btn btn-primary" href="#/login">Login</a></p></div>';
      return;
    }
    var g = Storage.loadSettings();
    app.innerHTML = '<h1>New standalone match</h1>' +
      '<p class="muted">A one-off match with its own teams and players — no tournament needed. ' +
      'You become the match owner; standalone matches are public for spectators.</p>' +
      '<div class="card"><form id="sa-form"><div class="form-grid">' +
      '<div><label for="sa-a">Team A name *</label><input type="text" id="sa-a" required placeholder="e.g. Alpha"></div>' +
      '<div><label for="sa-b">Team B name *</label><input type="text" id="sa-b" required placeholder="e.g. Beta"></div>' +
      '<div><label for="sa-venue">Venue</label><input type="text" id="sa-venue"></div>' +
      '<div><label for="sa-date">Date</label><input type="date" id="sa-date"></div>' +
      '<div><label for="sa-time">Start time</label><input type="time" id="sa-time"></div>' +
      '<div><label for="sa-overs">Overs per innings (blank = global default ' + (g.oversPerInnings == null ? 'unlimited' : g.oversPerInnings) + ')</label><input type="number" id="sa-overs" min="1"></div>' +
      '<div><label for="sa-ppt">Players per team (blank = global default)</label><input type="number" id="sa-ppt" min="2"></div>' +
      '<div><label for="sa-ball">Ball type</label><select id="sa-ball">' + ['white', 'red', 'pink'].map(function (b) {
        return '<option' + (g.ballType === b ? ' selected' : '') + '>' + b + '</option>';
      }).join('') + '</select></div></div>' +
      '<div class="row" style="margin-top:1rem"><button class="btn btn-primary" type="submit">Create standalone match</button>' +
      '<a class="btn" href="#/">Cancel</a></div>' +
      '<p class="small muted">Next: add players for both teams, then toss and playing XIs in setup.</p></form></div>';
    $('#sa-form').onsubmit = async function (e) {
      e.preventDefault();
      if (!can('match.createStandalone')) return toast('Not allowed.', 'error');
      var a = $('#sa-a').value.trim(), b = $('#sa-b').value.trim();
      if (!a || !b) return toast('Both team names are required.', 'error');
      if (a.toLowerCase() === b.toLowerCase()) return toast('Team names must differ.', 'error');
      if ($('#sa-time').value && !$('#sa-date').value) return toast('Add a date for the start time, or clear the time.', 'error');
      var res = await Storage.createStandaloneMatch(user(), {
        teamAName: a, teamBName: b, venue: $('#sa-venue').value,
        date: $('#sa-date').value, time: Scheduling.normalizeTime($('#sa-time').value), overs: $('#sa-overs').value,
        playersPerTeam: $('#sa-ppt').value, ballType: $('#sa-ball').value
      });
      if (saveFailed(res)) return;
      var m = res.match;
      toast('Standalone match created. Add players, then set up the match.');
      navigate('#/match/' + m.id + '/setup');
    };
  }

  function viewStandaloneMatchEdit(app, m) {
    var t = tLike(m);
    var teamA = m.standalone.teams.filter(function (x) { return x.id === m.teamAId; })[0] || m.standalone.teams[0];
    var teamB = m.standalone.teams.filter(function (x) { return x.id === m.teamBId; })[0] || m.standalone.teams[1];
    app.innerHTML = '<h1>Edit standalone match</h1><div class="card"><form id="sa-edit-form"><div class="form-grid">' +
      '<div><label for="sae-a">Team A name</label><input type="text" id="sae-a" value="' + esc(teamA.name) + '"></div>' +
      '<div><label for="sae-b">Team B name</label><input type="text" id="sae-b" value="' + esc(teamB.name) + '"></div>' +
      '<div><label for="sae-venue">Venue</label><input type="text" id="sae-venue" value="' + esc(m.venue || '') + '"></div>' +
      '<div><label for="sae-date">Date</label><input type="date" id="sae-date" value="' + esc(m.date || '') + '"></div>' +
      '<div><label for="sae-time">Start time</label><input type="time" id="sae-time" value="' + esc(Scheduling.timeOf(m)) + '"></div>' +
      '<div><label for="sae-overs">Overs override (blank = inherit)</label><input type="number" id="sae-overs" min="1" value="' + (m.settings && m.settings.oversPerInnings != null ? m.settings.oversPerInnings : '') + '"></div></div>' +
      '<div class="row" style="margin-top:1rem"><button class="btn btn-primary" type="submit">Save match</button>' +
      '<a class="btn" href="#/match/' + m.id + '">Cancel</a>' +
      (can('match.delete', { match: m, tournament: t }) ? '<button class="btn btn-danger" type="button" id="sae-delete">Delete match</button>' : '') +
      '</div></form></div>' +
      '<div class="card"><h3>Match settings (overrides)</h3><p class="small muted">Match-level overrides: overs, players per team, ball type. Everything else inherits the global defaults.</p><div id="sae-settings"></div></div>';
    $('#sae-settings').innerHTML = settingsEditorHTML('match', t, m);
    wireSettingsEditor($('#sae-settings'), 'match', t, m, can('match.edit', { match: m, tournament: t }));
    $('#sa-edit-form').onsubmit = async function (e) {
      e.preventDefault();
      if (!can('match.edit', { match: m, tournament: t })) return toast('Not allowed.', 'error');
      var a = $('#sae-a').value.trim(), b = $('#sae-b').value.trim();
      if (!a || !b) return toast('Both team names are required.', 'error');
      if (a.toLowerCase() === b.toLowerCase()) return toast('Team names must differ.', 'error');
      if ($('#sae-time').value && !$('#sae-date').value) return toast('Add a date for the start time, or clear the time.', 'error');
      teamA.name = a; teamB.name = b;
      m.venue = $('#sae-venue').value.trim(); m.date = $('#sae-date').value; m.time = Scheduling.normalizeTime($('#sae-time').value);
      var oversRaw = $('#sae-overs').value;
      m.settings = m.settings || {};
      if (oversRaw === '') delete m.settings.oversPerInnings; else m.settings.oversPerInnings = Number(oversRaw);
      m.overs = oversRaw === '' ? null : Number(oversRaw);
      var res = await Storage.saveMatch(m);
      if (saveFailed(res)) return;
      Storage.logActivity(user().id, 'match.edit', matchTitle(t, m) + ' (standalone)');
      toast('Match saved.'); navigate('#/match/' + m.id);
    };
    var del = $('#sae-delete');
    if (del) del.onclick = function () {
      deleteMatchFlow(t, Storage.getMatch(m.id), function () { navigate('#/dashboard'); render(); });
    };
  }

  /* ---------- Match form / setup ---------- */
  function viewMatchForm(app, id, presetTournamentId) {
    var m = id ? Storage.getMatch(id) : null;
    var tournaments = Permissions.visibleTournaments(user(), Storage.loadTournaments())
      .filter(function (t) { return can('match.create', { tournament: t }) || (m && m.tournamentId === t.id); });
    if (id && !m) { app.innerHTML = '<div class="empty"><h2>Match not found</h2></div>'; return; }
    if (id && !can('match.edit', { match: m })) {
      app.innerHTML = '<div class="empty"><h2>Not allowed</h2><p>This match is locked (live/completed) or you lack permission. Admins can still edit.</p><p><a href="#/match/' + m.id + '">View scorecard</a></p></div>'; return;
    }
    if (m && Storage.isStandalone(m)) return viewStandaloneMatchEdit(app, m);
    if (!id && !tournaments.length) {
      app.innerHTML = '<div class="empty"><h2>No tournament available</h2><p>Create a tournament first (you need organizer rights on it).</p><p><a class="btn btn-primary" href="#/tournament/new">Create tournament</a></p></div>'; return;
    }
    var selT = m ? m.tournamentId : (presetTournamentId || (tournaments[0] && tournaments[0].id));
    function teamOptions(t, selected) {
      var opts = '<option value="">TBD</option>';
      (t.teams || []).forEach(function (team) {
        opts += '<option value="' + team.id + '"' + (selected === team.id ? ' selected' : '') + '>' + esc(team.name) + '</option>';
      });
      return opts;
    }
    function renderForm() {
      var t = Storage.getTournament($('#mf-tournament').value);
      $('#mf-teams').innerHTML =
        '<div><label for="mf-a">Team A</label><select id="mf-a">' + teamOptions(t, m && m.teamAId) + '</select></div>' +
        '<div><label for="mf-b">Team B</label><select id="mf-b">' + teamOptions(t, m && m.teamBId) + '</select></div>';
    }
    app.innerHTML = '<h1>' + (m ? 'Edit match' : 'New match') + '</h1><div class="card"><form id="m-form">' +
      '<label for="mf-tournament">Tournament</label><select id="mf-tournament"' + (m ? ' disabled' : '') + '>' +
      tournaments.map(function (t) { return '<option value="' + t.id + '"' + (t.id === selT ? ' selected' : '') + '>' + esc(t.name) + '</option>'; }).join('') + '</select>' +
      '<div class="form-grid" id="mf-teams"></div>' +
      '<label for="mf-label">Label (e.g. Semi-final 1)</label><input type="text" id="mf-label" value="' + esc(m ? (m.label || '') : '') + '">' +
      '<div class="form-grid"><div><label for="mf-venue">Venue</label><input type="text" id="mf-venue" value="' + esc(m ? (m.venue || '') : '') + '"></div>' +
      '<div><label for="mf-date">Date</label><input type="date" id="mf-date" value="' + esc(m ? (m.date || '') : '') + '"></div>' +
      '<div><label for="mf-time">Start time</label><input type="time" id="mf-time" value="' + esc(m ? Scheduling.timeOf(m) : '') + '"></div>' +
      '<div><label for="mf-overs">Overs override (blank = inherit)</label><input type="number" id="mf-overs" min="1" value="' + (m && m.settings && m.settings.oversPerInnings != null ? m.settings.oversPerInnings : '') + '"></div></div>' +
      '<div class="row" style="margin-top:1rem"><button class="btn btn-primary" type="submit">' + (m ? 'Save match' : 'Create match') + '</button>' +
      '<a class="btn" href="' + (m ? '#/match/' + m.id : '#/tournaments') + '">Cancel</a></div></form></div>' +
      (m ? '<div class="card"><h3>Match settings (overrides)</h3><p class="small muted">Match-level overrides: overs, players per team, ball type.</p><div id="mf-settings"></div></div>' : '');
    renderForm();
    $('#mf-tournament').onchange = renderForm;
    if (m) {
      var t0 = Storage.getTournament(m.tournamentId);
      $('#mf-settings').innerHTML = settingsEditorHTML('match', t0, m);
      wireSettingsEditor($('#mf-settings'), 'match', t0, m, can('match.edit', { match: m, tournament: t0 }));
    }
    $('#m-form').onsubmit = async function (e) {
      e.preventDefault();
      var t = Storage.getTournament($('#mf-tournament').value);
      var a = $('#mf-a').value || null, b = $('#mf-b').value || null;
      if (a && b && a === b) return toast('Team A and Team B must differ.', 'error');
      var oversRaw = $('#mf-overs').value;
      if ($('#mf-time').value && !$('#mf-date').value) return toast('Add a date for the start time, or clear the time.', 'error');
      if (m) {
        if (!can('match.edit', { match: m, tournament: t })) return toast('Not allowed.', 'error');
        m.teamAId = a; m.teamBId = b; m.label = $('#mf-label').value.trim();
        m.venue = $('#mf-venue').value.trim(); m.date = $('#mf-date').value; m.time = Scheduling.normalizeTime($('#mf-time').value);
        m.settings = m.settings || {};
        if (oversRaw === '') delete m.settings.oversPerInnings; else m.settings.oversPerInnings = Number(oversRaw);
        m.overs = oversRaw === '' ? null : Number(oversRaw);
        var res = await Storage.saveMatch(m);
        if (saveFailed(res)) return;
        Storage.logActivity(user().id, 'match.edit', matchTitle(t, m));
        toast('Match saved.'); navigate('#/match/' + m.id);
      } else {
        if (!can('match.create', { tournament: t })) return toast('Not allowed.', 'error');
        var nm = { id: Storage.uid('m'), tournamentId: t.id, teamAId: a, teamBId: b,
          label: $('#mf-label').value.trim(), venue: $('#mf-venue').value.trim(), date: $('#mf-date').value, time: Scheduling.normalizeTime($('#mf-time').value),
          overs: oversRaw === '' ? null : Number(oversRaw), status: 'upcoming',
          toss: { winnerTeamId: null, decision: null }, playingXI: {}, battingFirstTeamId: null,
          scorers: [], settings: oversRaw === '' ? {} : { oversPerInnings: Number(oversRaw) },
          result: null, createdAt: Storage.nowISO(), updatedAt: Storage.nowISO() };
        var res2 = await Storage.saveMatch(nm);
        if (saveFailed(res2)) return;
        Storage.logActivity(user().id, 'match.create', matchTitle(t, nm));
        toast('Match created. Set up toss and playing XIs next.'); navigate('#/match/' + nm.id + '/setup');
      }
    };
  }

  function viewMatchSetup(app, id) {
    var m = Storage.getMatch(id);
    if (!m) { app.innerHTML = '<div class="empty"><h2>Match not found</h2></div>'; return; }
    var ctx = ctxOf(m);
    var t = tLike(m);
    if (!can('match.view', { match: m, tournament: t })) { app.innerHTML = '<div class="empty"><h2>Not found</h2></div>'; return; }
    var canSetup = can('match.setup', { match: m, tournament: t });
    var settings = effSettings(t, m);
    var ppt = settings.playersPerTeam;
    var locked = m.status !== 'upcoming' &&
      !(Permissions.isAdmin(user()) || Permissions.tournamentRole(user(), t) === 'admin' ||
        Permissions.standaloneRole(user(), m) === 'admin');
    var html = '<p class="small"><a href="#/match/' + m.id + '">' + ic('arrowLeft') + ' Scorecard</a> · ' +
      (ctx.isStandalone ? '<span class="badge badge-standalone">Standalone match</span>'
        : '<a href="#/tournament/' + t.id + '?tab=fixtures">' + esc(t.name) + ' fixtures</a>') + '</p>' +
      '<h1>Match setup</h1><p class="muted">' + esc(matchTitle(t, m)) + ' · ' + esc(schedLabel(m)) +
      ' · ' + (settings.oversPerInnings == null ? 'Unlimited overs' : settings.oversPerInnings + ' overs') +
      ' · ' + ppt + ' players per team · ' + ballTypeIcon(settings.ballType) + ' ' + esc(settings.ballType) + ' ball</p>';
    if (!canSetup) html += '<div class="empty">Only organizers and assigned scorers can set up this match. You can still view the scorecard.</div>';
    if (locked) html += '<div class="card"><strong>Locked:</strong> this match is ' + esc(m.status) + '. Setup can no longer change (admins excepted). ' +
      (m.status === 'completed'
        ? 'The result is final, so undo/redo are locked — corrections need Reset score (admin/owner/co-owner/co-organizer), then re-score.'
        : 'Scoring corrections use Undo/Redo on the scoring page (unlimited while live).') + '</div>';
    if (!m.teamAId || !m.teamBId) {
      html += '<div class="card"><strong>Teams TBD.</strong> Edit the match to fill in both teams before setup.' +
        (can('match.edit', { match: m, tournament: t }) ? ' <a class="btn btn-sm btn-primary" href="#/match/' + m.id + '/edit">Edit match</a>' : '') + '</div>';
      app.innerHTML = html; return;
    }
    var editable = canSetup && !locked;
    // Standalone: Teams & Players management lives here (tournament
    // matches manage squads in the tournament's Teams & Players tab).
    if (ctx.isStandalone) html += standaloneTeamsHTML(m, ppt, editable);
    // Toss
    html += '<div class="card"><h2>1 · Toss</h2>';
    if (editable) {
      html += '<form id="toss-form"><div class="form-grid"><div><label for="toss-winner">Toss winner</label><select id="toss-winner">' +
        [m.teamAId, m.teamBId].map(function (tid) { return '<option value="' + tid + '"' + (m.toss.winnerTeamId === tid ? ' selected' : '') + '>' + esc(teamName(t, tid)) + '</option>'; }).join('') +
        '</select></div><div><label for="toss-decision">Decision</label><select id="toss-decision">' +
        '<option value="bat"' + (m.toss.decision === 'bat' ? ' selected' : '') + '>Bat first</option>' +
        '<option value="bowl"' + (m.toss.decision === 'bowl' ? ' selected' : '') + '>Bowl first</option></select></div></div>' +
        '<button class="btn btn-primary" type="submit" style="margin-top:.7rem">Save toss</button></form>';
    } else {
      html += '<p>' + (m.toss.winnerTeamId ? esc(teamName(t, m.toss.winnerTeamId)) + ' won the toss and chose to ' + esc(m.toss.decision) + '.' : 'Toss not recorded yet.') + '</p>';
    }
    if (m.battingFirstTeamId) html += '<p><strong>' + esc(teamName(t, m.battingFirstTeamId)) + '</strong> will bat first.</p>';
    html += '</div>';
    // Playing XIs + batting order. "Select all" ticks the whole
    // squad (FR-SCO-36); the selection may exceed the XI size
    // while editing, but Start stays blocked with the counts
    // shown until it is trimmed to exactly playersPerTeam. A
    // missing player can be added inline (squad edit permission).
    var canAddToSquad = ctx.isStandalone ? editable : (editable && can('team.manage', { tournament: t }));
    html += '<div class="card"><h2>2 · Playing XIs &amp; batting order</h2><p class="small muted">Select ' + ppt + ' players per team — or tap Select all, then trim. Fewer than ' + ppt + ' can start after confirmation; more than ' + ppt + ' blocks Save and Start. Use the up/down arrows to set batting order.</p>';
    [m.teamAId, m.teamBId].forEach(function (tid) {
      var squad = (t.players || []).filter(function (p) { return p.teamId === tid; });
      var xi = (m.playingXI && m.playingXI[tid]) || [];
      html += '<h3>' + esc(teamName(t, tid)) + ' <span class="badge" id="xi-count-' + tid + '">' + xi.length + '/' + ppt + ' selected</span></h3>';
      if (editable) {
        html += '<div class="row" style="margin:.3rem 0">' +
          '<button class="btn btn-sm" type="button" data-xi-all="' + tid + '">' + ic('check') + 'Select all</button>' +
          '<button class="btn btn-sm" type="button" data-xi-clear="' + tid + '">Clear</button></div>';
      }
      html += '<p class="xi-status small" id="xi-status-' + tid + '" role="status">' + esc(XiSelect.statusText(xi, ppt)) + '</p>';
      if (!squad.length) html += '<div class="empty">No players in this squad. ' +
        (ctx.isStandalone ? 'Add players in the Teams &amp; Players card above or below.' : 'Add players below or in Teams &amp; Players.') + '</div>';
      else {
        html += '<div class="table-wrap"><table><thead><tr><th>XI</th><th>Player</th><th>Role</th><th>Order</th></tr></thead><tbody>';
        // Selected first (in XI order), then unselected
        var ordered = xi.map(function (pid) { return squad.filter(function (p) { return p.id === pid; })[0]; }).filter(Boolean)
          .concat(squad.filter(function (p) { return xi.indexOf(p.id) === -1; }));
        ordered.forEach(function (p) {
          var idx = xi.indexOf(p.id);
          html += '<tr class="xi-row" data-xi-row="' + p.id + '" data-xi-team-row="' + tid + '"><td><input type="checkbox" data-xi-team="' + tid + '" data-xi-player="' + p.id + '"' + (idx !== -1 ? ' checked' : '') + (editable ? '' : ' disabled') + ' aria-label="Select ' + esc(p.name) + '"></td>' +
            '<td>' + esc(p.name) + '</td><td>' + esc(p.role || 'Player') + '</td>' +
            '<td>' + (idx !== -1 && editable
              ? '<button class="btn btn-sm" data-move="-1" data-team="' + tid + '" data-player="' + p.id + '" aria-label="Move up">' + ic('chevUp') + '</button> <span class="badge" data-xi-pos>' + (idx + 1) + '</span> <button class="btn btn-sm" data-move="1" data-team="' + tid + '" data-player="' + p.id + '" aria-label="Move down">' + ic('chevDown') + '</button>'
              : (idx !== -1 ? '<span class="badge" data-xi-pos>' + (idx + 1) + '</span>' : '')) + '</td></tr>';
        });
        html += '</tbody></table></div>';
      }
      if (canAddToSquad) {
        html += '<form class="xi-add-form" data-team="' + tid + '" style="margin-top:.5rem"><div class="row">' +
          '<input type="text" name="pname" placeholder="Add a player to ' + esc(teamName(t, tid)) + '" aria-label="New player name for ' + esc(teamName(t, tid)) + '" style="flex:1" required>' +
          '<button class="btn btn-sm" type="submit">' + ic('plus') + 'Add player</button></div></form>';
      }
      // Impact player (FR-SCO-38): optionally name one squad player
      // outside the XI. Options are rebuilt live by refreshXIState
      // from the unselected squad members.
      html += '<div class="row" style="margin-top:.6rem"><label for="impact-' + tid + '">' + ic('swap') + ' ' + T('setup.impactPlayer') + '</label>' +
        '<select id="impact-' + tid + '" data-impact-team="' + tid + '"' + (editable ? '' : ' disabled') + '></select>' +
        '<span class="small muted">' + T('setup.impactHint') + '</span></div>';
    });
    if (editable) html += '<button class="btn btn-primary" id="xi-save" style="margin-top:.7rem">Save playing XIs</button>' +
      '<div id="xi-blockers" role="status" style="margin-top:.5rem"></div>';
    html += '</div>';
    // Start innings. The card body is rendered LIVE from the
    // current selection by renderStartCard() (FR-SCO-37): Start
    // enablement and the blocker alert always derive from the
    // checkboxes as they are now — never latched from a previous
    // save attempt or stale saved state.
    html += '<div class="card"><h2>3 · Start match</h2>';
    if (m.status === 'live') {
      html += '<p>Match is live.</p><a class="btn btn-primary" href="#/match/' + m.id + '/score">Open scoring</a>';
    } else if (m.status === 'completed') {
      html += '<p>Match completed. ' + esc(m.result ? m.result.text : '') + '</p>';
    } else {
      html += '<div id="start-card-body"></div>';
    }
    html += '</div>';
    // Scorers panel
    html += scorersPanelHTML(t, m);
    app.innerHTML = html;

    var tf = $('#toss-form');
    if (tf) tf.onsubmit = async function (e) {
      e.preventDefault();
      if (!editable) return toast('Not allowed.', 'error');
      var winner = $('#toss-winner').value, decision = $('#toss-decision').value;
      m.toss = { winnerTeamId: winner, decision: decision };
      m.battingFirstTeamId = decision === 'bat' ? winner : (winner === m.teamAId ? m.teamBId : m.teamAId);
      var res = await Storage.saveMatch(m);
      if (saveFailed(res)) return;
      Storage.logActivity(user().id, 'match.toss', matchTitle(t, m));
      toast('Toss saved.'); render();
    };
    // --- Live XI state (FR-SCO-37) ---
    // Everything on this page derives from the CURRENT checkbox
    // selection: counts, status lines, the exceed alert, Save
    // gating and the Start card are recomputed on every change.
    // Nothing latches from a previous save attempt.
    var impactChoice = {};
    [m.teamAId, m.teamBId].forEach(function (tid) {
      impactChoice[tid] = (m.impactPlayers && m.impactPlayers[tid]) || '';
    });
    var openPick = { striker: null, nonStriker: null, bowler: null };
    function checkedIds(tid) {
      return $all('[data-xi-team="' + tid + '"]:checked', app).map(function (c) { return c.getAttribute('data-xi-player'); });
    }
    function liveOrdered(tid) {
      return XiSelect.orderSelection((m.playingXI && m.playingXI[tid]) || [], checkedIds(tid));
    }
    function liveState() {
      return XiSelect.selectionState([m.teamAId, m.teamBId].map(function (tid) {
        return { name: teamName(t, tid), selectedIds: checkedIds(tid) };
      }), ppt, !!m.battingFirstTeamId);
    }
    function validImpactChoices() {
      var out = {};
      [m.teamAId, m.teamBId].forEach(function (tid) {
        var c = impactChoice[tid];
        out[tid] = (c && liveOrdered(tid).indexOf(c) === -1) ? c : null;
      });
      return out;
    }
    // FLIP animation for batting-order rows (FR-SCO-39): swap the
    // DOM rows, then animate each from its old position to its new
    // one. Reduced-motion users (and browsers without WAAPI) get
    // the instant swap. (Shared helper: flipSwapRows, top-level.)
    function updateXiPosBadges(tid) {
      var pos = 0;
      $all('[data-xi-team-row="' + tid + '"]', app).forEach(function (row) {
        var box = row.querySelector('[data-xi-team]');
        var badge = row.querySelector('[data-xi-pos]');
        if (!badge) return;
        if (box && box.checked) { pos++; badge.textContent = pos; }
      });
    }
    $all('[data-move]', app).forEach(function (btn) {
      btn.onclick = function () {
        var tid = btn.getAttribute('data-team'), pid = btn.getAttribute('data-player'), dir = Number(btn.getAttribute('data-move'));
        var swapped = XiSelect.swapOrder(liveOrdered(tid), pid, dir);
        if (!swapped) return;
        m.playingXI = m.playingXI || {};
        m.playingXI[tid] = swapped;
        var row = btn.closest ? btn.closest('tr') : null;
        var sib = row ? (dir < 0 ? row.previousElementSibling : row.nextElementSibling) : null;
        if (row && sib && sib.getAttribute('data-xi-row')) {
          flipSwapRows(row, sib);
          btn.focus();
        } else { render(); return; }
        updateXiPosBadges(tid);
        refreshXIState();
        // Persist the new order only while the selection is within
        // the limit (saved XIs never exceed it); the in-memory
        // order above still drives the live Start card.
        if (!liveState().anyOver) {
          Storage.saveMatch(m).then(function (res) { if (saveFailed(res)) render(); });
        }
      };
    });
    function refreshImpactOptions() {
      [m.teamAId, m.teamBId].forEach(function (tid) {
        var sel = $('[data-impact-team="' + tid + '"]', app);
        if (!sel) return;
        var selected = checkedIds(tid);
        var candidates = (t.players || []).filter(function (p) {
          return p.teamId === tid && selected.indexOf(p.id) === -1;
        });
        if (impactChoice[tid] && !candidates.some(function (p) { return p.id === impactChoice[tid]; })) {
          impactChoice[tid] = '';
        }
        sel.innerHTML = '<option value="">' + T('setup.noImpactPlayer') + '</option>' +
          candidates.map(function (p) {
            return '<option value="' + p.id + '"' + (impactChoice[tid] === p.id ? ' selected' : '') + '>' + esc(p.name) + '</option>';
          }).join('');
        sel.value = impactChoice[tid] || '';
      });
    }
    $all('[data-impact-team]', app).forEach(function (sel) {
      sel.onchange = function () { impactChoice[sel.getAttribute('data-impact-team')] = sel.value; };
    });
    // Start card, rebuilt from the live selection on every change:
    // blockers text is always rewritten (never left stale), and
    // the start form appears as soon as the selection can start.
    function renderStartCard(state) {
      var body = $('#start-card-body', app);
      if (!body) return;
      if (!editable) {
        body.innerHTML = '<p class="muted">Complete the toss and select ' + ppt + ' players per team to start.</p>';
        return;
      }
      if (!state.canStart) {
        body.innerHTML = '<p class="muted" id="start-blockers">' + esc(state.alertText) + '</p>';
        return;
      }
      var batTeam = m.battingFirstTeamId, bowlTeam = batTeam === m.teamAId ? m.teamBId : m.teamAId;
      var batXI = liveOrdered(batTeam), bowlXI = liveOrdered(bowlTeam);
      if (batXI.indexOf(openPick.striker) === -1) openPick.striker = batXI[0];
      if (batXI.indexOf(openPick.nonStriker) === -1 || openPick.nonStriker === openPick.striker) {
        openPick.nonStriker = batXI.filter(function (id) { return id !== openPick.striker; })[0];
      }
      if (bowlXI.indexOf(openPick.bowler) === -1) openPick.bowler = bowlXI[bowlXI.length - 1];
      function playerOpts(ids, sel) {
        return ids.map(function (pid) {
          var role = playerRole(t, pid);
          return '<option value="' + pid + '"' + (sel === pid ? ' selected' : '') + '>' + esc(playerName(t, pid)) + (role ? ' (' + esc(role) + ')' : '') + '</option>';
        }).join('');
      }
      body.innerHTML = (state.needsConfirm
        ? '<p class="small xi-over">' + ic('warning') + T('setup.shortNote') + '</p>' : '') +
        '<form id="start-form"><div class="form-grid">' +
        '<div><label for="open-striker">Opening striker (' + esc(teamName(t, batTeam)) + ')</label><select id="open-striker">' + playerOpts(batXI, openPick.striker) + '</select></div>' +
        '<div><label for="open-nonstriker">Opening non-striker</label><select id="open-nonstriker">' + playerOpts(batXI, openPick.nonStriker) + '</select></div>' +
        '<div><label for="open-bowler">Opening bowler (' + esc(teamName(t, bowlTeam)) + ')</label><select id="open-bowler">' + playerOpts(bowlXI, openPick.bowler) + '</select></div></div>' +
        '<button class="btn btn-primary" type="submit" style="margin-top:.7rem">Start innings 1 ' + ic('arrowRight') + '</button></form>' +
        (Storage.redoCount(m.id) && can('match.score', { match: m, tournament: t })
          ? '<div class="row" style="margin-top:.6rem"><button class="btn" type="button" id="btn-redo-setup">Redo (' + Storage.redoCount(m.id) + ') — restore undone balls</button></div>'
          : '');
      $('#open-striker', app).onchange = function () { openPick.striker = this.value; };
      $('#open-nonstriker', app).onchange = function () { openPick.nonStriker = this.value; };
      $('#open-bowler', app).onchange = function () { openPick.bowler = this.value; };
      $('#start-form', app).onsubmit = onStartSubmit;
      var brs = $('#btn-redo-setup', app);
      if (brs) brs.onclick = onRedoSetup;
    }
    function refreshXIState() {
      var state = liveState();
      state.teams.forEach(function (a, i) {
        var tid = [m.teamAId, m.teamBId][i];
        var badge = $('#xi-count-' + tid, app);
        if (badge) badge.textContent = a.count + '/' + ppt + ' selected';
        var st = $('#xi-status-' + tid, app);
        if (st) { st.textContent = XiSelect.statusText(checkedIds(tid), ppt); st.className = 'xi-status small' + (a.over > 0 ? ' xi-over' : ''); }
      });
      var saveBtn = $('#xi-save', app);
      if (saveBtn) {
        saveBtn.disabled = !state.canSave;
        saveBtn.title = state.canSave ? '' : 'Trim the selection to ' + ppt + ' per team first';
      }
      var bl = $('#xi-blockers', app);
      if (bl) {
        if (state.hardBlockers.length) {
          bl.innerHTML = '<p class="small xi-over">' + ic('warning') + esc(state.alertText) + '</p>';
        } else if (state.needsConfirm) {
          bl.innerHTML = '<p class="small xi-over">' + ic('warning') + T('setup.shortNote') + '</p>';
        } else {
          bl.innerHTML = '<p class="small">' + ic('check') + 'Both XIs are ready — save or start.</p>';
        }
      }
      refreshImpactOptions();
      renderStartCard(state);
    }
    // Short-XI confirmation (FR-SCO-37): starting with fewer
    // players than the squad size asks first, naming the short
    // team(s); Go back returns to the picker untouched.
    function openShortConfirm(state, onContinue) {
      var lines = state.shortTeams.map(function (st) {
        return T('setup.shortLine', { team: st.name, count: num(st.count), limit: num(st.limit), short: num(st.under) });
      });
      openModal('<h3>' + T('setup.shortTitle') + '</h3>' +
        lines.map(function (l) { return '<p>' + esc(l) + '</p>'; }).join('') +
        '<p>' + T('setup.shortAsk') + '</p>' +
        '<div class="row" style="justify-content:flex-end;margin-top:1rem">' +
        '<button class="btn" id="short-back">' + T('setup.goBack') + '</button>' +
        '<button class="btn btn-primary" id="short-continue">' + T('setup.continue') + '</button></div>');
      $('#short-back').onclick = closeModal;
      $('#short-continue').onclick = function () { closeModal(); onContinue(); };
    }
    async function proceedStart(striker, nonStriker, bowler) {
      // Persist the live XIs + impact choices first, so the match
      // starts from exactly what the scorer sees selected.
      [m.teamAId, m.teamBId].forEach(function (tid) { m.playingXI[tid] = liveOrdered(tid); });
      m.impactPlayers = validImpactChoices();
      var resSave = await Storage.saveMatch(m);
      if (saveFailed(resSave)) return;
      var batTeam = m.battingFirstTeamId, bowlTeam = batTeam === m.teamAId ? m.teamBId : m.teamAId;
      var score = Storage.loadScore(m.id) || Storage.newScoreRecord(m.id);
      score.innings = [{ battingTeamId: batTeam, bowlingTeamId: bowlTeam,
        battingOrder: m.playingXI[batTeam].slice(), bowlingXI: m.playingXI[bowlTeam].slice(),
        openingStrikerId: striker, openingNonStrikerId: nonStriker, openingBowlerId: bowler,
        maxWickets: m.playingXI[batTeam].length - 1,
        impactPlayers: m.impactPlayers, impactUsed: {},
        target: null, balls: [] }];
      score.currentInnings = 0; score.status = 'live';
      // startMatch persists score + live status (+ tournament draft ->
      // ongoing) and clears the redo stack (manual start diverges).
      var res = await Storage.startMatch(m, score, ctx.isStandalone ? null : t);
      if (!res.ok) {
        if (res.reason === 'already-started') {
          toast('Match already started by another scorer — opening scoring.', 'error');
          navigate('#/match/' + m.id + '/score'); render(); return;
        }
        return toast(res.error || 'Could not start the match.', 'error');
      }
      Storage.logActivity(user().id, 'match.start', matchTitle(t, m));
      toast('Match started. Good luck!'); navigate('#/match/' + m.id + '/score');
    }
    async function onStartSubmit(e) {
      e.preventDefault();
      if (!can('match.setup', { match: m, tournament: t })) return toast('Not allowed.', 'error');
      var state = liveState();
      if (!state.canStart) { toast(state.alertText || 'Cannot start yet.', 'error'); refreshXIState(); return; }
      var striker = $('#open-striker', app).value, nonStriker = $('#open-nonstriker', app).value, bowler = $('#open-bowler', app).value;
      if (striker === nonStriker) return toast('Opening batters must differ.', 'error');
      if (state.needsConfirm) {
        openShortConfirm(state, function () { proceedStart(striker, nonStriker, bowler); });
        return;
      }
      proceedStart(striker, nonStriker, bowler);
    }
    async function onRedoSetup() {
      var res = await Storage.scoreRedo(m.id, user(), null);
      if (!res.ok) {
        if (res.conflict) { toast('Score updated by another scorer — refreshed.', 'error'); render(); return; }
        return toast(res.reason === 'match-completed' ? 'Match is completed — redo is locked.' : 'Nothing to redo.', 'error');
      }
      Storage.logActivity(user().id, 'match.redo', matchTitle(t, m) + ' · match restarted from setup');
      toast('Match restarted — undone balls restored.');
      navigate('#/match/' + m.id + '/score'); render();
    }
    $all('[data-xi-team]', app).forEach(function (box) { box.onchange = refreshXIState; });
    $all('[data-xi-all]', app).forEach(function (btn) {
      btn.onclick = function () {
        var tid = btn.getAttribute('data-xi-all');
        $all('[data-xi-team="' + tid + '"]', app).forEach(function (box) { box.checked = true; });
        refreshXIState();
      };
    });
    $all('[data-xi-clear]', app).forEach(function (btn) {
      btn.onclick = function () {
        var tid = btn.getAttribute('data-xi-clear');
        $all('[data-xi-team="' + tid + '"]', app).forEach(function (box) { box.checked = false; });
        refreshXIState();
      };
    });
    // Inline add-player: persists to the squad (same save path and
    // squad cap as the Teams tab), selects the new player, saves
    // the XI and re-renders.
    $all('.xi-add-form', app).forEach(function (form) {
      form.onsubmit = async function (e) {
        e.preventDefault();
        if (!canAddToSquad) return toast('Not allowed.', 'error');
        var tid = form.getAttribute('data-team');
        var name = form.elements.namedItem('pname').value.trim();
        if (!name) return;
        var newId = null;
        if (ctx.isStandalone) {
          var r = await Storage.addStandalonePlayer(m.id, { name: name, teamId: tid, role: 'All-rounder' }, ppt);
          if (!r.ok) return toast(r.reason === 'squad-full' ? 'Squad is full (' + ppt + ').' : 'Could not add player.', 'error');
          newId = r.player.id;
          m = Storage.getMatch(m.id) || m;
        } else {
          var count = (t.players || []).filter(function (p) { return p.teamId === tid; }).length;
          if (count >= settings.squadSize) return toast('Squad is full (' + settings.squadSize + '). Increase squad size in Settings to add more.', 'error');
          var dup = (t.players || []).some(function (p) { return p.teamId === tid && p.name.toLowerCase() === name.toLowerCase(); });
          if (dup) return toast(name + ' is already in this squad.', 'error');
          newId = Storage.uid('p');
          t.players.push({ id: newId, name: name, teamId: tid, role: 'All-rounder' });
          var resT = await Storage.saveTournament(t);
          if (saveFailed(resT)) return;
        }
        Storage.logActivity(user().id, 'player.add', matchTitle(t, m) + ': ' + name + ' (added at match setup)');
        m.playingXI = m.playingXI || {};
        var prev = m.playingXI[tid] || [];
        var orderedWithNew = XiSelect.orderSelection(prev, checkedIds(tid).concat([newId]));
        if (orderedWithNew.length > ppt) {
          // Squad updated, but an over-limit XI is never saved
          // (FR-SCO-37): the new player appears unselected; trim
          // the selection, then tick them.
          toast(name + ' added to the squad. Selection is over the limit — trim it, then tick ' + name + '.', 'error');
          render();
          return;
        }
        m.playingXI[tid] = orderedWithNew;
        var res = await Storage.saveMatch(m);
        if (saveFailed(res)) return;
        toast(name + ' added and selected.');
        render();
      };
    });
    var xiSave = $('#xi-save');
    if (xiSave) xiSave.onclick = async function () {
      if (!editable) return toast('Not allowed.', 'error');
      // Hard block while over the limit (FR-SCO-37): reject without
      // mutating the saved XIs, so correcting the selection afterwards
      // clears the alert and re-enables Start (no latched state).
      var state = liveState();
      if (state.anyOver) {
        toast(state.alertText, 'error');
        refreshXIState();
        return;
      }
      [m.teamAId, m.teamBId].forEach(function (tid) { m.playingXI[tid] = liveOrdered(tid); });
      m.impactPlayers = validImpactChoices();
      var res = await Storage.saveMatch(m);
      if (saveFailed(res)) return;
      Storage.logActivity(user().id, 'match.xi', matchTitle(t, m));
      toast('Playing XIs saved.'); render();
    };
    refreshXIState();
    wireScorersPanel(app, t, m);
    if (ctx.isStandalone) wireStandaloneTeams(app, m, ppt, editable);
  }

  // Standalone Teams & Players card (setup page): rename teams, add
  // players one-by-one or in bulk (comma/newline, All-rounder default,
  // capped at players-per-team), remove players.
  function standaloneTeamsHTML(m, ppt, editable) {
    var html = '<div class="card"><h2>Teams &amp; players</h2>' +
      '<p class="small muted">Standalone match squads — up to ' + ppt + ' players per team (players-per-team setting). ' +
      'Bulk-added players are set as <strong>All-rounder</strong>.</p>';
    if (editable) {
      html += '<form id="sa-bulk-form"><div class="form-grid"><div><label for="sa-bulk-team">Team</label><select id="sa-bulk-team">' +
        m.standalone.teams.map(function (team) { return '<option value="' + team.id + '">' + esc(team.name) + '</option>'; }).join('') +
        '</select></div></div>' +
        '<label for="sa-bulk-names">Add multiple players (comma or new line separated)</label>' +
        '<textarea id="sa-bulk-names" rows="3" placeholder="Rahim, Karim, Jamal&#10;Sakib, Tamim"></textarea>' +
        '<button class="btn btn-primary" type="submit" style="margin-top:.6rem">Add players</button></form>';
    }
    m.standalone.teams.forEach(function (team) {
      var players = m.standalone.players.filter(function (p) { return p.teamId === team.id; });
      html += '<h3>' + teamAvatar(tLike(m), team.id) + esc(team.name) + ' <span class="badge">' + players.length + '/' + ppt + '</span></h3>' +
        (editable ? colorPickerHTML(team, teamColor(tLike(m), team.id), 'sa') : '');
      if (editable) {
        html += '<form class="sa-rename-form" data-team="' + team.id + '"><div class="row">' +
          '<input type="text" name="tname" value="' + esc(team.name) + '" style="flex:1">' +
          '<button class="btn btn-sm" type="submit">Rename team</button></div></form>';
      }
      if (!players.length) html += '<div class="empty">No players yet.</div>';
      else {
        html += '<div class="table-wrap"><table><thead><tr><th>Player</th><th>Role</th><th class="no-print"></th></tr></thead><tbody>' +
          players.map(function (p) {
            return '<tr><td>' + playerAvatarHTML(p.name, teamColor(tLike(m), team.id), 'sm') + esc(p.name) + '</td><td>' + esc(p.role || 'Player') + '</td>' +
              '<td class="no-print">' + (editable ? '<button class="btn btn-sm btn-danger" data-sa-del-player="' + p.id + '">Remove</button>' : '') + '</td></tr>';
          }).join('') + '</tbody></table></div>';
      }
      if (editable) {
        html += '<form class="sa-player-form" data-team="' + team.id + '"><div class="row" style="margin-top:.6rem">' +
          '<input type="text" name="pname" placeholder="Player name" required style="flex:2">' +
          '<select name="prole" style="flex:1;width:auto"><option>Batter</option><option>Bowler</option><option>All-rounder</option><option>Wicket-keeper</option><option>Player</option></select>' +
          '<button class="btn btn-sm btn-primary" type="submit">Add player</button></div></form>';
      }
    });
    return html + '</div>';
  }
  function wireStandaloneTeams(app, m, ppt, editable) {
    if (!editable) return;
    wireColorPicker(app, 'sa', async function (teamId, value) {
      var mm = Storage.getMatch(m.id);
      var team = mm.standalone.teams.filter(function (x) { return x.id === teamId; })[0];
      if (!team) return;
      if (value == null) delete team.color;
      else {
        var hex = TeamColors.resolveColor(value);
        if (!hex) return toast('That colour is not valid.', 'error');
        team.color = hex;
      }
      var res = await Storage.saveMatch(mm);
      if (saveFailed(res)) return;
      Storage.logActivity(user().id, 'team.color', 'Standalone team ' + team.name + ' colour ' + (team.color || 'auto'));
      toast('Team colour updated.'); render();
    });
    var bulk = $('#sa-bulk-form', app);
    if (bulk) bulk.onsubmit = async function (e) {
      e.preventDefault();
      var mm = Storage.getMatch(m.id);
      var teamId = $('#sa-bulk-team').value;
      var report = Storage.bulkAddPlayers(mm.standalone, teamId, $('#sa-bulk-names').value, ppt);
      if (!report.added.length && !report.notAdded.length && !report.duplicatesSkipped) {
        return toast('No names found — paste names separated by commas or new lines.', 'error');
      }
      if (report.added.length) {
        var res = await Storage.saveMatch(mm);
        if (saveFailed(res)) return;
        Storage.logActivity(user().id, 'player.bulkAdd', matchTitle(tLike(mm), mm) + ': added ' + report.added.length + ' player(s) (standalone)');
      }
      var msg = 'Added ' + report.added.length + ' player' + (report.added.length === 1 ? '' : 's') + '.';
      if (report.duplicatesSkipped) msg += ' ' + report.duplicatesSkipped + ' duplicate' + (report.duplicatesSkipped === 1 ? '' : 's') + ' skipped.';
      if (report.notAdded.length) msg += ' ' + report.notAdded.length + ' not added — squad full (max ' + ppt + '): ' + report.notAdded.join(', ') + '.';
      toast(msg, report.added.length ? undefined : 'error');
      render();
    };
    $all('.sa-player-form', app).forEach(function (form) {
      form.onsubmit = async function (e) {
        e.preventDefault();
        var r = await Storage.addStandalonePlayer(m.id,
          { name: form.elements.namedItem('pname').value, teamId: form.getAttribute('data-team'),
            role: form.elements.namedItem('prole').value }, ppt);
        if (!r.ok) return toast(r.reason === 'squad-full' ? 'Squad is full (' + ppt + ').' : 'Could not add player.', 'error');
        Storage.logActivity(user().id, 'player.add', matchTitle(tLike(m), m) + ': ' + r.player.name + ' (standalone)');
        toast('Player added.'); render();
      };
    });
    $all('.sa-rename-form', app).forEach(function (form) {
      form.onsubmit = async function (e) {
        e.preventDefault();
        var mm = Storage.getMatch(m.id);
        var team = mm.standalone.teams.filter(function (x) { return x.id === form.getAttribute('data-team'); })[0];
        var name = form.elements.namedItem('tname').value.trim();
        if (!team || !name) return;
        team.name = name;
        var res = await Storage.saveMatch(mm);
        if (saveFailed(res)) return;
        Storage.logActivity(user().id, 'team.rename', 'Standalone team renamed to ' + name);
        toast('Team renamed.'); render();
      };
    });
    $all('[data-sa-del-player]', app).forEach(function (btn) {
      btn.onclick = function () {
        var mm = Storage.getMatch(m.id);
        var p = mm.standalone.players.filter(function (x) { return x.id === btn.getAttribute('data-sa-del-player'); })[0];
        if (!p) return;
        confirmModal('Remove player?', 'Remove "' + p.name + '" from the squad?', 'Remove', async function () {
          mm.standalone.players = mm.standalone.players.filter(function (x) { return x.id !== p.id; });
          var res = await Storage.saveMatch(mm);
          if (saveFailed(res)) return;
          toast('Player removed.'); render();
        });
      };
    });
  }

  function scorersPanelHTML(t, m) {
    var canAssign = can('match.assignScorer', { match: m, tournament: t });
    var users = Storage.loadUsers();
    var html = '<div class="card"><h3>Assigned scorers</h3>';
    if (!(m.scorers || []).length) html += '<div class="empty">No per-match scorers. ' +
      (Storage.isStandalone(m) ? 'The match owner and admins can still score.' : 'Tournament scorers and organizers can still score.') + '</div>';
    else {
      html += '<div class="row">' + m.scorers.map(function (uidSel) {
        return '<span class="badge" style="font-size:.85rem;padding:.35rem .6rem">' + esc(userName(uidSel)) +
          (canAssign ? ' <button class="btn btn-sm btn-danger" data-unscorer="' + uidSel + '" style="margin-left:.3rem">Remove</button>' : '') + '</span>';
      }).join('') + '</div>';
    }
    if (canAssign) {
      var candidates = Permissions.visibleUsersFor(user(), users)
        .filter(function (u) { return u.active && (m.scorers || []).indexOf(u.id) === -1; });
      html += candidates.length
        ? '<form id="scorer-form" style="margin-top:.7rem"><div class="row"><select id="scorer-user" style="width:auto">' +
          candidates.map(function (u) { return '<option value="' + u.id + '">' + esc(u.displayName) + ' (' + esc(u.username) + ')</option>'; }).join('') +
          '</select><button class="btn btn-sm btn-primary" type="submit">Assign scorer</button></div></form>'
        : '<div class="empty">No other users available to assign.</div>';
    }
    return html + '</div>';
  }
  function wireScorersPanel(root, t, m) {
    var form = $('#scorer-form', root);
    if (form) form.onsubmit = async function (e) {
      e.preventDefault();
      if (!can('match.assignScorer', { match: m, tournament: t })) return toast('Not allowed.', 'error');
      var uidSel = $('#scorer-user').value;
      if (!Auth.findUser(uidSel)) return toast('That user does not exist.', 'error');
      m.scorers = m.scorers || []; m.scorers.push(uidSel);
      var res = await Storage.saveMatch(m);
      if (saveFailed(res)) return;
      Storage.logActivity(user().id, 'match.assignScorer', matchTitle(t, m) + ': ' + userName(uidSel));
      toast('Scorer assigned.'); render();
    };
    $all('[data-unscorer]', root).forEach(function (btn) {
      btn.onclick = async function () {
        if (!can('match.assignScorer', { match: m, tournament: t })) return toast('Not allowed.', 'error');
        m.scorers = m.scorers.filter(function (x) { return x !== btn.getAttribute('data-unscorer'); });
        var res = await Storage.saveMatch(m);
        if (saveFailed(res)) return;
        toast('Scorer removed.'); render();
      };
    });
  }

  /* ---------- Scorecard (public + scoring share this) ---------- */
  function overHistoryHTML(state) {
    var overs = [];
    var current = [];
    state.balls.forEach(function (b) {
      if (b && b.type === 'revision') return; // rain revisions are not balls
      current.push(b);
      if (b.computed && b.computed.isLegal && current.filter(function (x) { return x.computed.isLegal; }).length === 6) {
        overs.push(current); current = [];
      }
    });
    if (current.length) overs.push(current);
    if (!overs.length) return '<p class="muted small">No balls bowled yet.</p>';
    return overs.map(function (ov, i) {
      var runs = ov.reduce(function (a, b) { return a + (b.computed ? b.computed.totalRuns : 0); }, 0);
      var bowlerId = ov[0].bowlerId;
      return '<div class="over-line"><span class="small muted">Over ' + (i + 1) + ' · ' + esc(state.config.playerNames[bowlerId] || bowlerId) + ' · ' + runs + ' runs</span>' +
        '<div class="ball-chips">' + ov.map(function (b) {
          var d = b.computed ? b.computed.description : '?';
          var cls = b.wicket && b.wicket.type !== 'retiredhurt' ? ' wicket' : (d === '4' || d === '6' ? ' boundary' : '');
          var zone = Scoring.shotZoneLabel(b.shotDirection);
          if (zone) cls += ' direction';
          return '<span class="ball-chip' + cls + '"' + (zone ? ' title="' + esc(d + ' · ' + zone) + '"' : '') + '>' + esc(d) + '</span>';
        }).join('') + '</div></div>';
    }).reverse().join('');
  }

  // Live win predictor block (FR-SCO-40…42): chase win-% bar with
  // ball-by-ball swing sparkline, or a first-innings projected
  // total. Teams/colours come from the match; labels via T().
  function winPredictorBlockHTML(t, m, innMeta, state) {
    if (typeof WinPredictor === 'undefined' || !state) return '';
    var batId = innMeta.battingTeamId;
    var bowlId = batId === m.teamAId ? m.teamBId : m.teamAId;
    return WinPredictor.predictorHTML(state, {
      chaseTeam: teamName(t, batId), defendTeam: teamName(t, bowlId),
      chaseColor: teamColor(t, batId), defendColor: teamColor(t, bowlId),
      labels: {
        title: T('match.winPredictor'), projectedScore: T('match.projectedScore'),
        projectedTotal: T('match.projectedTotal'), tie: T('match.tieShort'),
        biggestSwing: T('match.biggestSwing'), sparkAria: T('match.winSparkAria')
      }
    });
  }

  // Chase rate tracker (FR-SCO-43…45): required rate versus
  // current rate over by over on chase scorecards — the pace
  // companion to the win predictor. Teams/colours from the
  // match; labels via T() with Bengali digits in Bangla mode.
  function chaseRatesBlockHTML(t, m, innMeta, state) {
    if (typeof ChaseRates === 'undefined' || !state) return '';
    var batId = innMeta.battingTeamId;
    var bowlId = batId === m.teamAId ? m.teamBId : m.teamAId;
    return ChaseRates.chaseRatesHTML(state, {
      chaseTeam: teamName(t, batId), defendTeam: teamName(t, bowlId),
      chaseColor: teamColor(t, batId), defendColor: teamColor(t, bowlId),
      t: T, num: num
    });
  }

  // Live MVP race (FR-STA-42…44): who is winning Man of the Match
  // right now, replayed ball by ball through the MoM impact
  // formula. Shown on the match page and the scoring page.
  function liveMvpBlockHTML(t, m, score) {
    if (typeof LiveMvp === 'undefined' || !score) return '';
    var race = LiveMvp.computeLiveMvp(m, score, {
      settings: effSettings(t, m), playerNames: playerNamesMap(t), teamNames: teamNamesMap(t)
    });
    return LiveMvp.raceHTML(race, {
      t: T, num: num,
      avatar: function (pid, tid) { return playerAvatarFor(t, pid, null, 'sm'); },
      teamColor: function (tid) { return teamColor(t, tid); }
    });
  }

  // Commentary filter (FR-SCO-46…48): one filter bar + feed per
  // innings scorecard (super overs included). Hidden until the
  // innings has a ball. The chosen filter lives in
  // commentaryFilters so live re-renders keep it; changing it
  // re-renders only this section via commentaryRenderers.
  function commentaryKey(m, innMeta) {
    var so = Scoring.isSuperOverInnings(innMeta)
      ? 'so' + (innMeta.superOverRound || 1) + '.' + (innMeta.superOverPart || 1) : 'reg';
    return m.id + '|' + so + '|' + innMeta.battingTeamId;
  }
  function commentaryLabels() {
    return {
      filterLabel: T('match.commentaryFilter'),
      all: T('match.commentaryAllBalls'),
      boundaries: T('match.commentaryBoundaries'),
      wickets: T('match.commentaryWickets'),
      batter: T('match.commentaryBatter'),
      bowler: T('match.commentaryBowler'),
      showing: function (shown, total) { return T('match.commentaryShowing', { shown: num(shown), total: num(total) }); },
      empty: T('match.commentaryNoMatch')
    };
  }
  function commentarySectionHTML(t, m, innMeta, state) {
    var names = state.config.playerNames || {};
    var baseOpts = { teamName: teamName(t, innMeta.battingTeamId), teamNames: teamNamesMap(t, m) };
    if (!Commentary.ballEntries(state, names, baseOpts).length) return '';
    var key = commentaryKey(m, innMeta);
    function renderSection() {
      var filter = Commentary.normalizeFilter(commentaryFilters[key]);
      var labels = commentaryLabels();
      var opts = { teamName: baseOpts.teamName, teamNames: baseOpts.teamNames, filter: filter, labels: labels };
      return Commentary.commentaryFilterBarHTML(Commentary.commentaryFilterOptions(state, names, baseOpts), filter, labels, key) +
        Commentary.commentaryHTML(state, names, opts);
    }
    commentaryRenderers[key] = renderSection;
    return '<h3>' + T('match.commentary') + '</h3>' + '<div class="commentary-section" data-cf-section="' + esc(key) + '">' + renderSection() + '</div>';
  }
  function wireCommentaryFilters(root) {
    if (typeof Commentary === 'undefined' || !root) return;
    $all('[data-cf-mode]', root).forEach(function (btn) {
      btn.onclick = function () {
        var key = btn.getAttribute('data-cf-key');
        commentaryFilters[key] = { mode: btn.getAttribute('data-cf-mode'), playerId: null };
        refreshCommentarySection(key);
      };
    });
    $all('[data-cf-select]', root).forEach(function (sel) {
      sel.onchange = function () {
        var key = sel.getAttribute('data-cf-key');
        var pid = sel.value || null;
        commentaryFilters[key] = pid
          ? { mode: sel.getAttribute('data-cf-select'), playerId: pid }
          : { mode: 'all', playerId: null };
        refreshCommentarySection(key);
      };
    });
  }
  function refreshCommentarySection(key) {
    var renderSection = commentaryRenderers[key];
    var sections = $all('[data-cf-section]');
    var done = false;
    sections.forEach(function (sec) {
      if (sec.getAttribute('data-cf-section') === key && renderSection) {
        sec.innerHTML = renderSection();
        wireCommentaryFilters(sec);
        done = true;
      }
    });
    if (!done) render(); // stale section: fall back to a full re-render
  }

  function inningsScorecardHTML(t, m, innMeta, state, opts) {
    var s = Scoring.summary(state);
    var batTeam = teamName(t, innMeta.battingTeamId);
    var batColor = teamColor(t, innMeta.battingTeamId);
    var bowlTeamId = innMeta.battingTeamId === m.teamAId ? m.teamBId : m.teamAId;
    var bowlColor = teamColor(t, bowlTeamId);
    var html = '<div class="card innings-card" style="border-top:4px solid ' + batColor + '"><div class="row spread"><div>' +
      teamAvatar(t, innMeta.battingTeamId) + '<span class="score-head">' + esc(batTeam) + ' ' + s.runs + '/' + s.wickets + '</span>' +
      ' <span class="score-sub">(' + s.overs + ' ov)</span></div>' +
      (state.freeHitNext && !s.inningsEnded ? '<span class="badge badge-freehit">FREE HIT next ball</span>' : '') + '</div>' +
      '<div class="score-sub">CRR ' + s.crr.toFixed(2) +
      (s.target != null ? ' · Target ' + s.target + (s.rrr != null && !s.inningsEnded ? ' · Need ' + s.runsNeeded + ' off ' + s.ballsRemaining + ' balls · RRR ' + s.rrr.toFixed(2) : '') : '') +
      ' · Partnership ' + s.partnership.runs + ' (' + s.partnership.balls + ' balls) · Last 5 overs: ' + s.lastFiveOversRuns + ' runs</div>' +
      (s.revisedTarget && typeof RevisedTarget !== 'undefined'
        ? '<div class="rain-line">' + ic('rain') + esc(RevisedTarget.summaryLine(s.revisedTarget)) +
          (!s.inningsEnded && RevisedTarget.parLine(s.revisedTarget, s)
            ? ' · ' + esc(RevisedTarget.parLine(s.revisedTarget, s)) : '') + '</div>'
        : '');
    // Live win predictor under the score head (the scoring page
    // shows it in its top card instead, hence hideLatest there).
    if (!(opts && opts.hideLatest)) html += winPredictorBlockHTML(t, m, innMeta, state);
    // Chase rate tracker under the predictor (shown on the
    // scoring page's scorecard too, hence not hideLatest-gated;
    // it returns '' for first innings).
    html += chaseRatesBlockHTML(t, m, innMeta, state);
    // Impact substitutions in this innings (FR-SCO-38), shown
    // under the score head; markers also ride the batting/bowling
    // rows and the Playing XIs card.
    (state.impactSubs || []).forEach(function (sub) {
      html += '<div class="rain-line">' + ic('swap') + ' ' +
        T('match.impactReplacedLine', { in: esc(playerName(t, sub.inId)), out: esc(playerName(t, sub.outId)) }) +
        ' (' + esc(teamName(t, sub.teamId)) + ')</div>';
    });
    // Live milestone banners (fifty/hundred, five-for, hat-trick,
    // and near-misses) under the score while the innings is live.
    if (typeof Milestones !== 'undefined' && !(opts && opts.hideLatest)) {
      html += Milestones.bannersHTML(state, state.config.playerNames || {}, { teamName: batTeam, teamNames: teamNamesMap(t, m) });
    }
    // Latest auto-commentary line under the live score (the scoring
    // page shows it in its top card instead, hence hideLatest there).
    if (typeof Commentary !== 'undefined' && !(opts && opts.hideLatest)) {
      html += Commentary.latestCommentaryHTML(state, state.config.playerNames || {}, { teamName: batTeam, teamNames: teamNamesMap(t, m) });
    }
    // Batting
    html += '<h3>' + T('match.batting') + '</h3><div class="table-wrap"><table><thead><tr><th>' + T('match.batter') + '</th><th>' + T('match.dismissal') + '</th><th class="num">R</th><th class="num">B</th><th class="num">4s</th><th class="num">6s</th><th class="num">SR</th></tr></thead><tbody>';
    var batCard = Scoring.battingCard(state);
    if (!batCard.length) html += '<tr><td colspan="7" class="muted">' + T('match.noBattersYet') + '</td></tr>';
    batCard.forEach(function (b) {
      html += '<tr' + (b.isStriker ? ' class="striker-row"' : '') + '><td>' + playerAvatarHTML(b.name, batColor, 'sm') + esc(b.name) + (b.isStriker ? ' *' : '') +
        (b.isImpactIn ? ' <span class="badge impact-badge">' + T('match.impactBadge') + '</span>' : '') + '</td>' +
        '<td class="small">' + esc(b.dismissal) + (b.replacedByImpact ? ' · ' + T('match.replacedByImpact') : '') + '</td><td class="num"><strong>' + b.runs + '</strong></td><td class="num">' + b.balls + '</td>' +
        '<td class="num">' + b.fours + '</td><td class="num">' + b.sixes + '</td><td class="num">' + b.strikeRate.toFixed(1) + '</td></tr>';
    });
    html += '</tbody></table></div>';
    var yetToBat = (state.config.battingOrder || []).filter(function (pid) {
      return !batCard.some(function (b) { return b.playerId === pid; });
    });
    if (yetToBat.length) html += '<p class="small muted">' + T('match.yetToBat') + ': ' + yetToBat.map(function (pid) { return playerAvatarHTML(playerName(t, pid), batColor, 'sm') + esc(playerName(t, pid)); }).join(', ') + '</p>';
    var batSub = (state.impactSubs || []).filter(function (sub) { return sub.teamId === innMeta.battingTeamId; })[0];
    if (batSub && !batCard.some(function (b) { return b.playerId === batSub.outId; })) {
      html += '<p class="small muted">' + T('match.replacedByImpact') + ': ' + esc(playerName(t, batSub.outId)) + '</p>';
    }
    // Bowling
    html += '<h3>' + T('match.bowling') + '</h3><div class="table-wrap"><table><thead><tr><th>' + T('match.bowler') + '</th><th class="num">O</th><th class="num">M</th><th class="num">R</th><th class="num">W</th><th class="num">Econ</th></tr></thead><tbody>';
    var bowlCard = Scoring.bowlingCard(state);
    if (!bowlCard.length) html += '<tr><td colspan="6" class="muted">' + T('match.noBowlingYet') + '</td></tr>';
    bowlCard.forEach(function (b) {
      html += '<tr><td>' + playerAvatarHTML(b.name, bowlColor, 'sm') + esc(b.name) +
        (b.isImpactIn ? ' <span class="badge impact-badge">' + T('match.impactBadge') + '</span>' : '') +
        (b.replacedByImpact ? ' <span class="small muted">(' + T('match.replacedByImpact') + ')</span>' : '') + '</td><td class="num">' + b.overs + '</td><td class="num">' + b.maidens + '</td>' +
        '<td class="num">' + b.runs + '</td><td class="num"><strong>' + b.wickets + '</strong></td><td class="num">' + b.economy.toFixed(2) + '</td></tr>';
    });
    html += '</tbody></table></div>';
    // Extras + FoW
    var ex = s.extras;
    html += '<p class="small"><strong>' + T('match.extras') + ':</strong> ' + num(ex.total) + ' (w ' + ex.wides.runs + ', nb ' + ex.noballs.runs +
      ', b ' + ex.byes.runs + ', lb ' + ex.legbyes.runs + (ex.overthrows.runs ? ', overthrow runs ' + ex.overthrows.runs + ' in batter runs' : '') + ')</p>';
    if (s.fallOfWickets.length) {
      html += '<p class="small"><strong>' + T('match.fallOfWickets') + ':</strong> ' + s.fallOfWickets.map(function (f) {
        return f.wicket + '-' + f.score + ' (' + esc(playerName(t, f.playerId)) + ', ' + f.overs + ' ov)';
      }).join(' · ') + '</p>';
    }
    if (typeof Partnerships !== 'undefined') {
      var pshipHTML = Partnerships.partnershipsHTML(state, state.config.playerNames || {});
      if (pshipHTML) html += '<h3>' + T('match.partnerships') + '</h3>' + pshipHTML;
    }
    if (typeof BowlingSpells !== 'undefined') {
      var spellsHTML = BowlingSpells.inningsHTML(state, state.config.playerNames || {});
      if (spellsHTML) html += '<h3>' + T('match.bowlingSpells') + '</h3>' + spellsHTML;
    }
    if (typeof Milestones !== 'undefined') {
      var msHTML = Milestones.milestonesHTML(state, state.config.playerNames || {}, { teamName: batTeam, teamNames: teamNamesMap(t, m) });
      if (msHTML) html += '<h3>' + T('match.milestones') + '</h3>' + msHTML;
    }
    html += '<h3>' + T('match.ballByBall') + '</h3>' + overHistoryHTML(state);
    if (typeof Commentary !== 'undefined') {
      html += commentarySectionHTML(t, m, innMeta, state);
    }
    if (typeof ShotDirection !== 'undefined') {
      var sdHTML = ShotDirection.shotDirectionHTML(state, state.config.playerNames || {});
      if (sdHTML) html += '<h3>' + T('match.shotDirections') + '</h3>' + sdHTML;
    }
    if (typeof WagonWheel !== 'undefined') {
      var wwHTML = WagonWheel.wagonWheelHTML(state, state.config.playerNames || {});
      if (wwHTML) html += '<h3>' + T('match.wagonWheels') + '</h3>' + wwHTML;
    }
    html += '</div>';
    return html;
  }

  // Match charts (Manhattan + worm) over the regulation innings.
  // Super-over innings are excluded, matching stats/NRR treatment;
  // the worm draws the innings-2 target when one is set.
  function matchChartsSectionHTML(t, m, score) {
    if (typeof Charts === 'undefined' || !score || !score.innings) return '';
    var reg = score.innings.filter(function (inn) { return !Scoring.isSuperOverInnings(inn); });
    if (!reg.length) return '';
    var labels = reg.map(function (inn) { return teamName(t, inn.battingTeamId); });
    var innings = reg.map(function (inn, i) {
      var label = labels[i];
      if (labels.indexOf(label) !== labels.lastIndexOf(label)) label += ' (innings ' + (i + 1) + ')';
      return { label: label, color: teamColor(t, inn.battingTeamId), state: replayInnings(t, m, inn) };
    });
    var target = reg.length > 1 ? reg[1].target : null;
    return Charts.matchChartsHTML(innings, { target: target == null ? null : target });
  }

  /* ---------- Shareable live score (link + QR) ---------- */
  function matchShareInfo(t, m, score) {
    if (typeof Share === 'undefined') return null;
    var url = Share.matchUrl(window.location.href, m.id);
    var innings = [], chaseText = '';
    if (score && score.innings && score.innings.length) {
      score.innings.filter(function (inn) { return !Scoring.isSuperOverInnings(inn); })
        .forEach(function (inn) {
          var s = Scoring.summary(replayInnings(t, m, inn));
          innings.push({ team: teamName(t, inn.battingTeamId), runs: s.runs, wickets: s.wickets, overs: s.overs });
          if (m.status === 'live' && s.target != null && !s.inningsEnded) {
            chaseText = teamName(t, inn.battingTeamId) + ' need ' + s.runsNeeded + ' off ' + s.ballsRemaining + ' balls' +
              (s.revisedTarget ? ' (revised target ' + s.target + ')' : '');
            if (typeof WinPredictor !== 'undefined') {
              var bowlId2 = inn.battingTeamId === m.teamAId ? m.teamBId : m.teamAId;
              var predLine = WinPredictor.predictorLine(replayInnings(t, m, inn),
                teamName(t, inn.battingTeamId), teamName(t, bowlId2));
              if (predLine) chaseText += ' · ' + predLine;
            }
            if (typeof ChaseRates !== 'undefined') {
              var rateLine = ChaseRates.chaseRateLine(replayInnings(t, m, inn),
                teamName(t, inn.battingTeamId));
              if (rateLine) chaseText += ' · ' + rateLine;
            }
          }
        });
    }
    var info = {
      url: url,
      title: matchTitle(t, m),
      status: m.status,
      resultText: m.result ? m.result.text : '',
      innings: innings,
      chaseText: chaseText,
      isServer: Backend.isServer()
    };
    info.scoreText = Share.scoreText(info);
    return info;
  }

  function wireShareCard(root, info) {
    if (!info || typeof Share === 'undefined') return;
    function copyText(text, doneMsg) {
      function fallback() {
        var ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        var okCopy = false;
        try { okCopy = document.execCommand('copy'); } catch (e) { okCopy = false; }
        document.body.removeChild(ta);
        toast(okCopy ? doneMsg : 'Copy failed — select the text and copy it manually.', okCopy ? undefined : 'error');
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { toast(doneMsg); }, fallback);
      } else fallback();
    }
    var linkBtn = $('[data-share-copy-link]', root);
    if (linkBtn) linkBtn.onclick = function () { copyText(info.url, 'Share link copied — send it to your spectators.'); };
    var textBtn = $('[data-share-copy-text]', root);
    if (textBtn) textBtn.onclick = function () { copyText(info.scoreText, 'Score text copied — paste it anywhere.'); };
    var nativeBtn = $('[data-share-native]', root);
    if (nativeBtn) {
      if (navigator.share) {
        nativeBtn.onclick = function () {
          navigator.share({ title: info.title, text: info.scoreText, url: info.url }).catch(function () { /* user cancelled */ });
        };
      } else nativeBtn.style.display = 'none';
    }
    var dlBtn = $('[data-share-download-qr]', root);
    if (dlBtn) dlBtn.onclick = function () {
      var svg = Share.qrSvg(info.url, { standalone: true, px: 1024, label: 'QR code: ' + info.title + ' on CricMan' });
      if (!svg) return toast('QR code could not be generated for this link.', 'error');
      var blob = new Blob([svg], { type: 'image/svg+xml' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'cricman-match-qr.svg';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
      toast('QR code downloaded — print it for the ground.');
    };
    var urlInput = $('#share-url', root);
    if (urlInput) urlInput.onclick = function () { urlInput.select(); };
  }

  /* ---------- Auto match report (FR-STA-30…32) ---------- */
  // The report model is pure (js/matchreport.js); the app supplies
  // names/settings/labels and wires copy/share/print. Card labels
  // follow the Bangla toggle; the report body stays English, like
  // the auto-commentary.
  function matchReportInfo(t, m, score) {
    if (typeof MatchReport === 'undefined') return null;
    var ctx = ctxOf(m);
    var model = MatchReport.buildMatchReport(m, score, {
      settings: effSettings(t, m), playerNames: playerNamesMap(t), teamNames: teamNamesMap(t),
      tournamentName: ctx.isStandalone ? 'Standalone match' : t.name,
      title: matchTitle(t, m),
      dateLabel: (m.date || '') + (schedTime(m) ? ' · ' + schedTime(m) : '')
    });
    return { model: model, text: model.text || '',
      title: matchTitle(t, m) + ' — Match report',
      url: (typeof Share !== 'undefined') ? Share.matchUrl(window.location.href, m.id) : '' };
  }
  function matchReportCardHTML(info) {
    if (!info) return '';
    return MatchReport.reportHTML(info.model, { url: info.url, labels: {
      title: T('match.report'), afterMatch: T('match.reportAfter'),
      loading: T('match.loadingScorecard'),
      turningPoints: T('match.reportTurningPoints'),
      topPerformers: T('match.reportTopPerformers'),
      milestones: T('match.milestones'), records: T('match.reportRecords'),
      copy: T('match.reportCopy'), share: T('match.reportShare'),
      print: T('match.reportPrint'), note: T('match.reportNote'),
      mom: T('match.reportMom'), player: T('match.reportPlayer'),
      team: T('match.reportTeam'), bat: T('match.reportBat'),
      bowl: T('match.reportBowl'), field: T('match.reportField'),
      bonus: T('match.reportBonus'), total: T('match.reportTotal'),
      pts: T('common.pts')
    } });
  }
  function wireMatchReportCard(root, info) {
    if (!info || !info.model.available) return;
    var card = $('#match-report', root);
    if (!card) return;
    function copyText(text, doneMsg) {
      function fallback() {
        var ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        var okCopy = false;
        try { okCopy = document.execCommand('copy'); } catch (e) { okCopy = false; }
        document.body.removeChild(ta);
        toast(okCopy ? doneMsg : 'Copy failed — select the report text and copy it manually.', okCopy ? undefined : 'error');
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { toast(doneMsg); }, fallback);
      } else fallback();
    }
    var copyBtn = $('[data-report-copy]', card);
    if (copyBtn) copyBtn.onclick = function () { copyText(info.text, T('match.reportCopied')); };
    var nativeBtn = $('[data-report-native]', card);
    if (nativeBtn) {
      if (navigator.share) {
        nativeBtn.onclick = function () {
          navigator.share({ title: info.title, text: info.text, url: info.url }).catch(function () { /* user cancelled */ });
        };
      } else nativeBtn.style.display = 'none';
    }
    var printBtn = $('[data-report-print]', card);
    if (printBtn) printBtn.onclick = function () { window.print(); };
    var textBox = $('.report-text', card);
    if (textBox) textBox.onclick = function () { textBox.select(); };
  }

  /* ---------- Shareable standings/stats images (FR-SHA-04…06) ---------- */
  function standingsShareInfo(t) {
    if (typeof ShareImage === 'undefined' || typeof Share === 'undefined') return null;
    var url = Share.tournamentUrl(window.location.href, t.id) + '?tab=points';
    var model = ShareImage.standingsModel(t, matchesOf(t.id), effSettings(t, null), { url: url });
    return {
      kind: 'standings', title: t.name + ' — Points table', url: url,
      svg: ShareImage.standingsSvg(model), caption: ShareImage.standingsCaption(model),
      filenameBase: ShareImage.slugify(t.name) + '-points-table'
    };
  }
  function statsShareInfo(t, stats, mvp) {
    if (typeof ShareImage === 'undefined' || typeof Share === 'undefined') return null;
    var url = Share.tournamentUrl(window.location.href, t.id) + '?tab=stats';
    var model = ShareImage.statsModel(t, stats, mvp, { url: url });
    return {
      kind: 'stats', title: t.name + ' — Tournament stats', url: url,
      svg: ShareImage.statsSvg(model), caption: ShareImage.statsCaption(model),
      filenameBase: ShareImage.slugify(t.name) + '-stats-leaders'
    };
  }
  // Rasterise the standalone SVG at 2x (2400px wide) so the PNG
  // stays crisp in WhatsApp/Facebook feeds.
  function svgToPngBlob(svg) {
    return new Promise(function (resolve, reject) {
      var w = Number((svg.match(/width="(\d+)"/) || [])[1]) || 1200;
      var h = Number((svg.match(/height="(\d+)"/) || [])[1]) || 800;
      var svgUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
      var img = new Image();
      img.onload = function () {
        try {
          var canvas = document.createElement('canvas');
          canvas.width = w * 2; canvas.height = h * 2;
          var ctx2 = canvas.getContext('2d');
          ctx2.drawImage(img, 0, 0, canvas.width, canvas.height);
          URL.revokeObjectURL(svgUrl);
          if (canvas.toBlob) canvas.toBlob(function (b) { b ? resolve(b) : reject(new Error('PNG failed')); }, 'image/png');
          else reject(new Error('PNG not supported'));
        } catch (e) { reject(e); }
      };
      img.onerror = function () { URL.revokeObjectURL(svgUrl); reject(new Error('Image failed')); };
      img.src = svgUrl;
    });
  }
  function downloadBlob(blob, filename) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }

  /* ---------- CSV export pack (v9.36.0, FR-SHA-07…10) ---------- */
  // Buttons sit beside the table they export; the file is built
  // by js/csvexport.js from the same model the screen rendered,
  // downloaded as a Blob like the share images. With no data the
  // button renders disabled with the reason beside it.
  function csvButtonHTML(kind, labelKey, hasData) {
    if (typeof CsvExport === 'undefined') return '';
    return '<button class="btn btn-sm no-print" type="button" data-csv="' + kind + '"' +
      (hasData ? '' : ' disabled') + '>' + ic('download') + T(labelKey) + '</button>' +
      (hasData ? '' : '<span class="small">' + T('csv.noData') + '</span>');
  }
  function downloadCsvExport(exp) {
    if (!exp || !exp.hasData) return toast(T('csv.noData'), 'error');
    downloadBlob(new Blob([exp.csv], { type: 'text/csv;charset=utf-8' }), exp.filename);
    toast(T('csv.downloaded'));
  }
  // exportsByKind: { kind: exportObject | function () -> exportObject }
  function wireCsvButtons(root, exportsByKind) {
    if (typeof CsvExport === 'undefined') return;
    $all('[data-csv]', root).forEach(function (btn) {
      btn.onclick = function () {
        var v = (exportsByKind || {})[btn.getAttribute('data-csv')];
        downloadCsvExport(typeof v === 'function' ? v() : v);
      };
    });
  }
  // The scorecard CSV reuses the exact derived cards the
  // scorecard screen renders (replay + Scoring cards).
  function buildScorecardCsvInnings(t, m, score) {
    var innings = [];
    if (!score || !score.innings) return innings;
    score.innings.forEach(function (inn) {
      var state = replayInnings(t, m, inn);
      var batCard = Scoring.battingCard(state);
      var didNotBat = (state.config.battingOrder || []).filter(function (pid) {
        return !batCard.some(function (b) { return b.playerId === pid; });
      }).map(function (pid) { return playerName(t, pid); });
      var bowlTeamId = inn.battingTeamId === m.teamAId ? m.teamBId : m.teamAId;
      innings.push({ battingTeamName: teamName(t, inn.battingTeamId),
        bowlingTeamName: teamName(t, bowlTeamId),
        superOver: Scoring.isSuperOverInnings(inn), superOverRound: inn.superOverRound || null,
        summary: Scoring.summary(state), battingCard: batCard,
        bowlingCard: Scoring.bowlingCard(state), didNotBat: didNotBat });
    });
    return innings;
  }
  function wireShareImageCard(root, info) {
    if (!info || typeof ShareImage === 'undefined') return;
    var card = $('[data-shareimg-kind="' + info.kind + '"]', root);
    if (!card) return;
    function copyText(text, doneMsg) {
      function fallback() {
        var ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        var okCopy = false;
        try { okCopy = document.execCommand('copy'); } catch (e) { okCopy = false; }
        document.body.removeChild(ta);
        toast(okCopy ? doneMsg : 'Copy failed — select the caption and copy it manually.', okCopy ? undefined : 'error');
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { toast(doneMsg); }, fallback);
      } else fallback();
    }
    var pngBtn = $('[data-shareimg-png]', card);
    if (pngBtn) pngBtn.onclick = function () {
      pngBtn.disabled = true;
      svgToPngBlob(info.svg).then(function (blob) {
        downloadBlob(blob, info.filenameBase + '.png');
        toast('PNG downloaded — attach it to your WhatsApp or Facebook post.');
      }).catch(function () {
        toast('PNG could not be made on this device — the SVG download works instead.', 'error');
      }).then(function () { pngBtn.disabled = false; });
    };
    var svgBtn = $('[data-shareimg-svg]', card);
    if (svgBtn) svgBtn.onclick = function () {
      downloadBlob(new Blob([info.svg], { type: 'image/svg+xml' }), info.filenameBase + '.svg');
      toast('SVG downloaded.');
    };
    var copyBtn = $('[data-shareimg-copy]', card);
    if (copyBtn) copyBtn.onclick = function () { copyText(info.caption, 'Caption copied — paste it with your image.'); };
    var nativeBtn = $('[data-shareimg-native]', card);
    if (nativeBtn) {
      if (!navigator.share) { nativeBtn.style.display = 'none'; }
      else nativeBtn.onclick = function () {
        nativeBtn.disabled = true;
        svgToPngBlob(info.svg).then(function (blob) {
          var file = null;
          try { file = new File([blob], info.filenameBase + '.png', { type: 'image/png' }); } catch (e) { file = null; }
          if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
            return navigator.share({ title: info.title, text: info.caption, files: [file] });
          }
          return navigator.share({ title: info.title, text: info.caption, url: info.url });
        }).catch(function () { /* user cancelled or share failed */ })
          .then(function () { nativeBtn.disabled = false; });
      };
    }
    var captionBox = $('textarea', card);
    if (captionBox) captionBox.onclick = function () { captionBox.select(); };
  }

  // Match-page venue hint (FR-STA-41): all-time venue figures
  // for this match's ground, from the same visible sources as
  // careers/records; stored result summaries carry the averages
  // and splits even before scorecards load. Completed and
  // upcoming matches only.
  function venueHintHTML(m) {
    if (typeof VenueInsights === 'undefined' || !m || !m.venue) return '';
    if (m.status !== 'completed' && m.status !== 'upcoming') return '';
    var sources = careerSources();
    var scores = {};
    sources.forEach(function (src) {
      src.matches.forEach(function (mm) { var sc = Storage.loadScore(mm.id); if (sc) scores[mm.id] = sc; });
    });
    var res = VenueInsights.computeVenueInsights(sources, scores, { globalSettings: Storage.loadSettings() });
    var hint = VenueInsights.hintHTML(res, m.venue, { t: T, num: num });
    return hint ? '<p class="small venue-hint">' + ic('pin') + ' ' + hint + '</p>' : '';
  }

  function viewMatch(app, id) {
    var m = Storage.getMatch(id);
    if (!m) { app.innerHTML = '<div class="empty"><h2>Match not found</h2></div>'; return; }
    var ctx = ctxOf(m);
    var t = tLike(m);
    if (!can('match.view', { match: m, tournament: t })) { app.innerHTML = '<div class="empty"><h2>Match not found</h2><p>This tournament is private.</p></div>'; return; }
    var settings = effSettings(t, m);
    var score = Storage.loadScore(m.id);
    var html = '<p class="small">' + (ctx.isStandalone
      ? '<a href="#/">← Home</a> · <span class="badge badge-standalone">Standalone match</span> · Owner: ' + esc(userName(ctx.ownerId))
      : '<a href="#/tournament/' + t.id + '?tab=fixtures">← ' + esc(t.name) + '</a>') + '</p>' +
      '<div class="row spread"><h1>' + esc(matchTitle(t, m)) + '</h1>' +
      (m.status === 'live' ? '<span class="badge badge-live">' + ic('live', { size: 11 }) + 'LIVE</span>' : statusBadge(m.status)) + '</div>' +
      '<p class="muted small">' + (m.label ? esc(m.label) + ' · ' : '') + esc(schedLabel(m)) +
      ' · ' + (settings.oversPerInnings == null ? 'Unlimited overs' : settings.oversPerInnings + ' overs') +
      ' · ' + ballTypeIcon(settings.ballType) + ' ' + esc(settings.ballType) + ' ball' +
      (m.toss.winnerTeamId ? ' · Toss: ' + esc(teamName(t, m.toss.winnerTeamId)) + ' chose to ' + esc(m.toss.decision) : '') + '</p>' +
      venueHintHTML(m) +
      '<div class="row no-print" style="margin-bottom:1rem">' +
      (can('match.score', { match: m, tournament: t }) && m.status !== 'completed' ? '<a class="btn btn-primary" href="#/match/' + m.id + '/score">Open scoring</a>' : '') +
      (can('match.setup', { match: m, tournament: t }) && m.status === 'upcoming' ? '<a class="btn" href="#/match/' + m.id + '/setup">Match setup</a>' : '') +
      (can('match.edit', { match: m, tournament: t }) ? '<a class="btn" href="#/match/' + m.id + '/edit">Edit match</a>' : '') +
      (can('score.reset', { match: m, tournament: t }) && score ? '<button class="btn" id="btn-reset-score">Reset score</button>' : '') +
      (can('match.delete', { match: m, tournament: t }) ? '<button class="btn btn-danger" id="btn-delete-match">Delete match</button>' : '') +
      '<button class="btn" type="button" id="btn-share-jump">' + ic('share') + 'Share</button>' +
      (headToHeadHref(t, m) ? '<a class="btn" href="' + headToHeadHref(t, m) + '">' + ic('swords') + 'Head-to-head</a>' : '') +
      '<button class="btn btn-primary" type="button" id="btn-pdf">' + ic('download') + 'Download PDF scorecard</button>' +
      '<button class="btn" type="button" id="btn-csv-scorecard"' +
      ((score && score.innings && score.innings.length) ? '' : ' disabled title="' + esc(T('csv.noData')) + '"') + '>' + ic('download') + T('csv.scorecard') + '</button>' +
      '<button class="btn" type="button" id="btn-print">' + ic('print') + 'Print</button></div>';
    var shareInfo = matchShareInfo(t, m, score);
    if (shareInfo) html += Share.shareCardHTML(shareInfo);
    if (m.result) html += '<div class="result-banner">' + ic('trophy') + esc(m.result.text) + '</div>';
    html += momCardHTML(t, m);
    html += liveMvpBlockHTML(t, m, score);
    var reportInfo = matchReportInfo(t, m, score);
    html += matchReportCardHTML(reportInfo);
    if (m.status === 'completed' && can('match.score', { match: m, tournament: t })) {
      html += '<p class="small muted no-print">Undo/redo lock once the result is final. To correct this match, an admin, owner, co-owner, or co-organizer can use Reset score above and re-score it.</p>';
    }
    if (!score || !score.innings.length) {
      html += '<div class="empty">This match has not started yet.' +
        (m.battingFirstTeamId ? ' ' + esc(teamName(t, m.battingFirstTeamId)) + ' will bat first.' : '') + '</div>';
    } else {
      // Show latest innings first
      for (var i = score.innings.length - 1; i >= 0; i--) {
        html += '<h2>' + esc(inningsTitle(t, score.innings[i], i)) + '</h2>' + inningsScorecardHTML(t, m, score.innings[i], replayInnings(t, m, score.innings[i]));
      }
      var soSums = superOverSummaries(t, m, score);
      if (soSums.length) {
        html += '<p class="small muted">Super-over runs do not count in player stats, awards or NRR.</p>';
      }
      html += matchChartsSectionHTML(t, m, score);
      html += '<p class="small muted">Last updated by ' + esc(userName(score.updatedBy)) + ' · ' + fmtTime(score.updatedAt) +
        (m.status === 'live' ? ' · This page updates automatically as the scorer enters balls.' : '') + '</p>';
    }
    // Playing XIs (with impact player markers, FR-SCO-38)
    if (m.teamAId && m.teamBId && m.playingXI && (m.playingXI[m.teamAId] || m.playingXI[m.teamBId])) {
      html += '<div class="card"><h3>Playing XIs</h3><div class="grid grid-2">';
      [m.teamAId, m.teamBId].forEach(function (tid) {
        var sub = (typeof ImpactPlayer !== 'undefined' && score) ? ImpactPlayer.subForTeam(score, tid) : null;
        var named = (typeof ImpactPlayer !== 'undefined') ? ImpactPlayer.namedFor(m, tid) : null;
        html += '<div><strong>' + esc(teamName(t, tid)) + '</strong><ol>' +
          ((m.playingXI[tid] || []).map(function (pid) {
            return '<li>' + esc(playerName(t, pid)) +
              (sub && sub.outId === pid ? ' <span class="small muted">(' + T('match.replacedByImpact') + ')</span>' : '') + '</li>';
          }).join('') || '<li class="muted">Not selected</li>') + '</ol>' +
          (sub
            ? '<p class="small">' + ic('swap') + ' ' + T('match.impactUsed', { in: esc(playerName(t, sub.inId)), out: esc(playerName(t, sub.outId)) }) + '</p>'
            : (named
              ? '<p class="small">' + ic('swap') + ' ' + T('match.impactPlayer') + ': ' + esc(playerName(t, named)) + ' <span class="badge impact-badge">' + T('match.impactBadge') + '</span></p>'
              : '')) + '</div>';
      });
      html += '</div></div>';
    }
    if (ctx.isStandalone) {
      html += '<div class="card"><h3>Teams &amp; players</h3><div class="grid grid-2">' +
        m.standalone.teams.map(function (team) {
          var players = m.standalone.players.filter(function (p) { return p.teamId === team.id; });
          return '<div><strong>' + esc(team.name) + '</strong> <span class="badge">' + players.length + '</span>' +
            (players.length ? '<ol>' + players.map(function (p) { return '<li>' + esc(p.name) + ' <span class="muted small">(' + esc(p.role || 'Player') + ')</span></li>'; }).join('') + '</ol>'
              : '<p class="muted small">No players yet.</p>') + '</div>';
        }).join('') + '</div>' +
        (m.status === 'upcoming' && can('match.setup', { match: m, tournament: t })
          ? '<p class="no-print"><a class="btn btn-sm" href="#/match/' + m.id + '/setup">Manage teams &amp; players</a></p>' : '') +
        '</div>';
    }
    html += scorersPanelHTML(t, m);
    app.innerHTML = html;
    wireShareCard(app, shareInfo);
    wireCommentaryFilters(app);
    var bsj = $('#btn-share-jump');
    if (bsj) bsj.onclick = function () {
      var card = $('#share-card');
      if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    $('#btn-pdf').onclick = function () { downloadScorecardPdf(t, m); };
    var bcsv = $('#btn-csv-scorecard');
    if (bcsv) bcsv.onclick = async function () {
      if (typeof CsvExport === 'undefined') return toast(T('csv.noData'), 'error');
      await Storage.ensureScore(m.id);
      var fresh = Storage.getMatch(m.id) || m;
      var freshScore = Storage.loadScore(m.id);
      downloadCsvExport(CsvExport.scorecardCsv(t, fresh, buildScorecardCsvInnings(t, fresh, freshScore)));
    };
    $('#btn-print').onclick = function () { window.print(); };
    var brs = $('#btn-reset-score');
    if (brs) brs.onclick = function () { resetScoreFlow(t, Storage.getMatch(m.id)); };
    var bdm = $('#btn-delete-match');
    if (bdm) bdm.onclick = function () {
      deleteMatchFlow(t, Storage.getMatch(m.id), function () {
        navigate(ctx.isStandalone ? '#/dashboard' : '#/tournament/' + t.id + '?tab=fixtures'); render();
      });
    };
    wireScorersPanel(app, t, m);
    wireMoMCard(t, m);
    wireMatchReportCard(app, reportInfo);
    if (m.status === 'live' && !Backend.isServer()) {
      var lastSeen = score ? score.updatedAt : '';
      pollTimer = setInterval(function () {
        if ($('#modal-backdrop')) return; // keep modal + scroll intact; retry next tick
        var s2 = Storage.loadScore(m.id);
        var m2 = Storage.getMatch(m.id);
        if ((s2 && s2.updatedAt !== lastSeen) || (m2 && m2.status !== 'live')) render();
      }, 2000);
    }
  }

  /* ---------- Live scoring ---------- */
  var scoringSession = null; // {matchId, loadedUpdatedAt, pickedBatterId, pickedBowlerId, inn2Order, shotPrompt}

  // Unlimited undo/redo while live: Undo removes one ball per tap, all
  // the way back to ball zero (crossing innings boundaries); Redo
  // restores undone balls the same way. Labels show the remaining
  // depths. Both lock once the match is completed (Storage enforces it
  // too). Buttons are always rendered (disabled at zero) so the layout
  // never shifts under the scorer's thumb.
  function undoRedoHTML(score, matchId, labelPrefix) {
    var total = Storage.ballCount(score);       // balls only (label)
    var events = Storage.eventCount(score);     // balls + swaps (undo availability)
    var redoN = Storage.redoCount(matchId);
    var undo = events
      ? '<button class="btn" type="button" id="btn-undo">↩ ' +
        (total ? (labelPrefix || T('match.undoLastBall')) + ' (' + (total === 1 ? T('match.ballScored') : T('match.ballsScored', { n: total })) + ')'
               : T('match.undoSwap')) + '</button>'
      : '<button class="btn" type="button" id="btn-undo" disabled>↩ ' + T('match.undoNoBalls') + '</button>';
    var redo = '<button class="btn" type="button" id="btn-redo"' + (redoN ? '' : ' disabled') + '>' + ic('redo') + ' ' + T('match.redo') + ' (' + num(redoN) + ')</button>';
    return undo + redo;
  }

  // Big-button pad preference (FR-SCO-33): per-device, guarded —
  // storage that throws (private mode) just means no persistence.
  function padStorage() { try { return window.localStorage; } catch (e) { return null; } }
  function padHaptic(kind) {
    var ms = ScorerPad.hapticMs(scoringSession ? scoringSession.padMode : 'standard', kind);
    if (ms && navigator.vibrate) { try { navigator.vibrate(ms); } catch (e) { /* no haptics */ } }
  }

  function loadScoringState(t, m) {
    var score = Storage.loadScore(m.id);
    if (!score || !score.innings.length) return { score: score, state: null };
    var innMeta = score.innings[score.currentInnings];
    var state = replayInnings(t, m, innMeta);
    // Re-apply pending picks chosen in this session (encoded into next ball snapshot)
    if (scoringSession && scoringSession.matchId === m.id) {
      if (state.pendingBatterEnd && scoringSession.pickedBatterId) Scoring.setIncomingBatter(state, scoringSession.pickedBatterId);
      if (state.pendingBowler && scoringSession.pickedBowlerId) Scoring.setBowler(state, scoringSession.pickedBowlerId);
    }
    return { score: score, state: state, innMeta: innMeta };
  }

  // Impact player card (FR-SCO-38) for the scoring page: one row
  // per team that named an impact player — bring-in button while
  // unused, the substitution line once used. Hidden in super overs
  // and after innings 2 ends.
  function impactCardHTML(t, m, score, state, innMeta) {
    if (typeof ImpactPlayer === 'undefined' || !state) return '';
    if (Scoring.isSuperOverInnings(innMeta)) return '';
    var ended = Scoring.summary(state).inningsEnded;
    var between = ended && score.currentInnings === 0;
    if (ended && !between) return '';
    var rows = [m.teamAId, m.teamBId].map(function (tid) {
      var sub = ImpactPlayer.subForTeam(score, tid);
      if (sub) {
        return '<p class="small" style="margin:.3rem 0">' + ic('swap') + ' ' +
          T('match.impactUsed', { in: esc(playerName(t, sub.inId)), out: esc(playerName(t, sub.outId)) }) +
          ' (' + esc(teamName(t, tid)) + ')</p>';
      }
      var named = ImpactPlayer.namedFor(m, tid);
      if (!named) return '';
      return '<div class="row spread" style="margin:.3rem 0"><span><strong>' + esc(teamName(t, tid)) + '</strong> · ' +
        T('match.impactPlayer') + ': ' + esc(playerName(t, named)) + '</span>' +
        '<button class="btn btn-sm btn-primary" type="button" data-impact-bring="' + tid + '">' + ic('swap') + ' ' + T('match.bringImpact') + '</button></div>';
    }).filter(Boolean);
    if (!rows.length) return '';
    return '<div class="card impact-card"><h3 style="margin-top:0">' + ic('swap') + ' ' + T('match.impactPlayer') + '</h3>' + rows.join('') + '</div>';
  }

  function viewScoring(app, id) {
    var m = Storage.getMatch(id);
    if (!m) { app.innerHTML = '<div class="empty"><h2>Match not found</h2></div>'; return; }
    var ctx = ctxOf(m);
    var t = tLike(m);
    if (!can('match.score', { match: m, tournament: t })) {
      app.innerHTML = '<div class="empty"><h2>Scoring not available</h2><p>Only organizers and assigned scorers can score this match. ' +
        'You can watch it live on the scorecard.</p><p><a class="btn btn-primary" href="#/match/' + m.id + '">Watch scorecard</a></p></div>';
      return;
    }
    if (m.status === 'completed') {
      app.innerHTML = '<div class="empty"><h2>Match completed</h2><p>' + esc(m.result ? m.result.text : '') + '</p>' +
        '<p class="small muted">Undo/redo lock once the result is final. To correct this match, an admin, owner, co-owner, or co-organizer can use Reset score on the scorecard and re-score it.</p>' +
        '<p><a class="btn" href="#/match/' + m.id + '">View scorecard</a></p></div>';
      return;
    }
    if (m.status === 'upcoming') {
      app.innerHTML = '<div class="empty"><h2>Match not started</h2><p>Complete toss, playing XIs, and start innings 1 in setup.</p>' +
        '<p><a class="btn btn-primary" href="#/match/' + m.id + '/setup">Go to setup</a></p></div>';
      return;
    }
    if (!scoringSession || scoringSession.matchId !== m.id) {
      var s0 = Storage.loadScore(m.id);
      scoringSession = { matchId: m.id, loadedUpdatedAt: s0 ? s0.updatedAt : null, pickedBatterId: null, pickedBowlerId: null, inn2Order: null, shotPrompt: true, padMode: ScorerPad.loadMode(padStorage()) };
    }
    var padMode = ScorerPad.normalizeMode(scoringSession.padMode);
    scoringSession.padMode = padMode;
    if (ScorerPad.isBig(padMode)) document.body.classList.add('pad-big-active');
    var loaded = loadScoringState(t, m);
    var score = loaded.score, state = loaded.state, innMeta = loaded.innMeta;
    var settings = effSettings(t, m);
    var s = Scoring.summary(state);
    var batTeamName = teamName(t, innMeta.battingTeamId);

    var html = '<div class="' + ScorerPad.viewClass(padMode) + '">' +
      '<p class="small"><a href="#/match/' + m.id + '">← ' + T('match.publicScorecard') + '</a> · ' + esc(t.name) + '</p>' +
      '<div class="row spread"><h1>' + T('match.scoring') + ' · ' + esc(inningsTitle(t, innMeta, score.currentInnings)) + '</h1><span class="badge badge-live">' + ic('live', { size: 11 }) + T('common.live') + '</span></div>' +
      (can('score.reset', { match: m, tournament: t }) ? '<div class="row no-print" style="margin-bottom:.6rem"><button class="btn btn-sm" id="btn-reset-score-scoring">Reset score (start over)</button></div>' : '') +
      '<div class="card innings-card" style="border-top:4px solid ' + teamColor(t, innMeta.battingTeamId) + '">' + teamAvatar(t, innMeta.battingTeamId) + '<span class="score-head">' + esc(batTeamName) + ' ' + num(s.runs) + '/' + num(s.wickets) + '</span> <span class="score-sub">(' + num(s.overs) + ' ' + T('common.ov') + ')</span>' +
      (s.freeHitNext && !s.inningsEnded ? ' <span class="badge badge-freehit">FREE HIT</span>' : '') +
      '<div class="score-sub">CRR ' + num(s.crr.toFixed(2)) +
      (s.target != null ? ' · ' + T('match.target') + ' ' + num(s.target) + (s.rrr != null && !s.inningsEnded ? ' · ' + T('match.needOff', { runs: s.runsNeeded, balls: s.ballsRemaining }) + ' · RRR ' + num(s.rrr.toFixed(2)) : '') : '') +
      ' · ' + T('match.partnership') + ' ' + num(s.partnership.runs) + ' (' + num(s.partnership.balls) + ')</div>' +
      '<div class="small muted" style="margin-top:.4rem">' +
      (state.strikerId ? ic('bat') + playerAvatarFor(t, state.strikerId, null, 'sm') + '<strong>' + esc(playerName(t, state.strikerId)) + '</strong> *' : ic('bat') + '—') +
      ' · ' + (state.nonStrikerId ? playerAvatarFor(t, state.nonStrikerId, null, 'sm') + esc(playerName(t, state.nonStrikerId)) : '—') +
      ' · ' + ic('ball', { color: '#37474F' }) + (state.bowlerId ? playerAvatarFor(t, state.bowlerId, null, 'sm') + esc(playerName(t, state.bowlerId)) : T('match.chooseBowler')) +
      '<br>' + T('match.lastUpdatedBy') + ' ' + esc(userName(score.updatedBy)) + ' · ' + fmtTime(score.updatedAt) + '</div>' +
      '<div class="ball-chips" style="margin-top:.5rem">' +
      (state.currentOver.descriptions.length ? state.currentOver.descriptions.map(function (d) {
        return '<span class="ball-chip' + (d.indexOf('W') === 0 ? ' wicket' : (d === '4' || d === '6' ? ' boundary' : '')) + '">' + esc(d) + '</span>';
      }).join('') : '<span class="small muted">' + T('match.thisOver') + ': —</span>') + '</div>' +
      (typeof ShotDirection !== 'undefined' && ShotDirection.lastShot(state)
        ? '<div class="small muted" style="margin-top:.4rem">Last shot: ' + esc(ShotDirection.lastShot(state).description) +
          ' · ' + esc(ShotDirection.lastShot(state).label) + ' — ' + esc(playerName(t, ShotDirection.lastShot(state).playerId)) + '</div>'
        : '') +
      (typeof Commentary !== 'undefined'
        ? Commentary.latestCommentaryHTML(state, state.config.playerNames || {}, { teamName: batTeamName, teamNames: teamNamesMap(t, m) })
        : '') +
      (typeof Milestones !== 'undefined'
        ? Milestones.bannersHTML(state, state.config.playerNames || {}, { teamName: batTeamName, teamNames: teamNamesMap(t, m) })
        : '') +
      winPredictorBlockHTML(t, m, innMeta, state) +
      liveMvpBlockHTML(t, m, score) +
      // Swap batters: exchanges striker/non-striker ends immediately.
      // Available while an innings is in progress with both batters at
      // the crease (incl. while choosing the next bowler); hidden while
      // a new-batter pick is pending or the innings has ended.
      (!s.inningsEnded && state.strikerId && state.nonStrikerId && !state.pendingBatterEnd
        ? '<div class="row" style="margin-top:.6rem"><button class="btn" type="button" id="btn-swap">⇄ ' + T('match.swapBatters') + '</button>' +
          '<span class="small muted">' + esc(playerName(t, state.nonStrikerId)) + ' would face the next ball</span></div>'
        : '') + '</div>';

    // Rain revised target (FR-SCO-30): during a live regulation
    // chase the scorer can shorten the innings and revise the
    // target; the current revision + par score show here too.
    var rainLive = typeof RevisedTarget !== 'undefined' && score.currentInnings === 1 &&
      !Scoring.isSuperOverInnings(innMeta) && !s.inningsEnded && settings.oversPerInnings != null;
    if (rainLive) {
      html += '<div class="card rain-card"><div class="row spread"><strong>' + ic('rain') + 'Rain — revise target</strong>' +
        '<button class="btn btn-sm" type="button" id="btn-rain">Revise target…</button></div>' +
        (s.revisedTarget
          ? '<p class="small" style="margin:.4rem 0 0">' + esc(RevisedTarget.summaryLine(s.revisedTarget)) +
            (RevisedTarget.parLine(s.revisedTarget, s) ? ' · ' + esc(RevisedTarget.parLine(s.revisedTarget, s)) : '') + '</p>'
          : '<p class="small muted" style="margin:.4rem 0 0">Shorten this chase after rain and set a fair revised target (resource model or proportional). The revision is recorded in the ball-by-ball log and can be undone.</p>') +
        '</div>';
    }

    // Impact player (FR-SCO-38): bring-in card while the match is
    // live (including the innings break), per team with a named,
    // unused impact player; used substitutions stay visible.
    html += impactCardHTML(t, m, score, state, innMeta);

    if (s.inningsEnded) {
      if (score.currentInnings === 0) {
        html += inningsBreakHTML(t, m, score, state);
      } else if (Scoring.isSuperOverInnings(innMeta)) {
        html += superOverBreakHTML(t, m, score, state);
      } else {
        // Regulation innings 2 ended: a tie offers a super over first.
        var regSums = inningsSummaries(t, m, score);
        var parScore = (score.innings[1] && score.innings[1].target != null)
          ? score.innings[1].target - 1 : (regSums.length ? regSums[0].runs : null);
        var tied = regSums.length >= 2 && parScore != null && regSums[1].runs === parScore;
        if (tied) {
          html += superOverOfferHTML(t, m, score, state);
        } else {
          html += '<div class="card"><h2>Innings complete</h2><p>Final score: ' + s.runs + '/' + s.wickets + ' (' + s.overs + ' ov).</p>' +
            '<div class="row"><button class="btn btn-primary" type="button" id="btn-finish">Finish match &amp; compute result</button>' +
            undoRedoHTML(score, m.id) + '</div>' +
            '<p class="small muted">Undo and redo stay available until you finish the match — once the result is final they lock, and corrections need Reset score.</p></div>';
        }
      }
    } else if (state.pendingBatterEnd) {
      var avail = Scoring.getAvailableBatters(state);
      html += '<div class="card"><h2>' + T('match.newBatter') + '</h2><p class="muted">Wicket/retirement — choose who comes in at the ' + esc(state.pendingBatterEnd) + ' end:</p>' +
        '<div class="row" style="margin-bottom:.6rem">' + ScorerPad.toggleHTML(padMode, I18n ? I18n.padLabels(lang) : null) + '</div><div class="row pick-row">' +
        (avail.length ? avail.map(function (pid) {
          var b = state.batting[pid];
          return '<button class="' + ScorerPad.pickButtonClass(padMode) + '" type="button" data-pick-batter="' + pid + '">' + esc(playerName(t, pid)) + (b && b.retiredHurt ? ' (retired hurt — returning)' : '') + '</button>';
        }).join('') : '<span class="muted">No batters available.</span>') + '</div>' +
        '<div class="row" style="margin-top:.7rem">' + undoRedoHTML(score, m.id) + '</div></div>';
    } else if (state.pendingBowler) {
      var elig = Scoring.getEligibleBowlers(state, state.config.bowlingXI);
      html += '<div class="card"><h2>' + T('match.nextBowler') + '</h2><p class="muted">Over complete. Any player in the XI can bowl — including the wicket-keeper. Only bowlers who bowled the previous over or hit the max-overs limit are disabled.</p>' +
        '<div class="row" style="margin-bottom:.6rem">' + ScorerPad.toggleHTML(padMode, I18n ? I18n.padLabels(lang) : null) + '</div><div class="row pick-row">' +
        elig.map(function (e) {
          var role = playerRole(t, e.playerId);
          return '<button class="' + ScorerPad.pickButtonClass(padMode) + '" type="button" data-pick-bowler="' + e.playerId + '"' + (e.eligible ? '' : ' disabled title="' + esc(e.reason) + '"') + '>' +
            esc(playerName(t, e.playerId)) + (role ? ' <span class="small muted">(' + esc(role) + ')</span>' : '') +
            (e.eligible ? '' : ' <span class="small">(' + esc(e.reason) + ')</span>') + '</button>';
        }).join('') + '</div>' +
        '<div class="row" style="margin-top:.7rem">' + undoRedoHTML(score, m.id) + '</div></div>';
    } else {
      html += '<div class="card ball-card"><h2 style="margin-top:0">' + T('match.ball') + '</h2>' +
        '<div class="row" style="margin-bottom:.6rem">' + ScorerPad.toggleHTML(padMode, I18n ? I18n.padLabels(lang) : null) +
        '<button class="btn btn-sm" type="button" id="btn-shotdir-toggle" aria-pressed="' +
        (scoringSession.shotPrompt ? 'true' : 'false') + '">' + T('match.shotDirection') + ': ' + (scoringSession.shotPrompt ? T('match.on') : T('match.off')) + '</button>' +
        '<span class="small muted">' + (ScorerPad.isBig(padMode)
          ? 'Big buttons on — the pad stays in thumb reach and each tap ticks. After a scoring shot, tap where it went (optional).'
          : 'After a scoring shot, tap where it went (optional — Skip is always there). Big buttons make one-handed phone scoring easier.') + '</span></div>' +
        ScorerPad.padHTML(settings, padMode, I18n ? I18n.padLabels(lang) : null) +
        '<div class="row" style="margin-top:.8rem">' + undoRedoHTML(score, m.id) +
        '<button class="btn" type="button" id="btn-end-innings">' + T('match.endInnings') + '</button>' +
        '<button class="btn btn-danger" type="button" id="btn-nr">' + T('match.noResult') + '</button></div></div>';
    }

    var scoringShareInfo = matchShareInfo(t, m, score);
    if (scoringShareInfo) html += Share.shareStripHTML(scoringShareInfo);
    html += '<h2>' + T('common.scorecard') + '</h2>' + inningsScorecardHTML(t, m, innMeta, state, { hideLatest: true });
    for (var pi = score.currentInnings - 1; pi >= 0; pi--) {
      html += '<h2>' + esc(inningsTitle(t, score.innings[pi], pi)) + '</h2>' +
        inningsScorecardHTML(t, m, score.innings[pi], replayInnings(t, m, score.innings[pi]));
    }
    html += matchChartsSectionHTML(t, m, score);
    html += '</div>'; // .scoring-view
    app.innerHTML = html;
    wireShareCard(app, scoringShareInfo);
    wireCommentaryFilters(app);

    // Impact player bring-in (FR-SCO-38): pick who is replaced
    // (ineligible players disabled with the reason), confirm, then
    // record the substitution event.
    function openImpactModal(tid) {
      var freshMatch = Storage.getMatch(m.id);
      var cur = loadScoringState(t, freshMatch);
      var st = cur.state;
      var between = Scoring.summary(st).inningsEnded && cur.score.currentInnings === 0;
      var named = ImpactPlayer.namedFor(freshMatch, tid);
      if (!named) return toast('No impact player is named for this team.', 'error');
      var reps = Scoring.impactReplaceable(st, tid, between);
      openModal('<h3>' + ic('swap') + ' ' + T('match.bringImpact') + ' — ' + esc(teamName(t, tid)) + '</h3>' +
        '<p>' + T('match.impactPlayer') + ': <strong>' + esc(playerName(t, named)) + '</strong></p>' +
        '<label for="impact-out">' + T('match.chooseReplace') + '</label><select id="impact-out">' +
        reps.map(function (r) {
          return '<option value="' + r.playerId + '"' + (r.eligible ? '' : ' disabled') + '>' +
            esc(playerName(t, r.playerId)) + (r.eligible ? '' : ' — ' + esc(r.reason)) + '</option>';
        }).join('') + '</select>' +
        '<p class="small muted" id="impact-confirm-text"></p>' +
        '<div class="row" style="justify-content:flex-end;margin-top:1rem">' +
        '<button class="btn" id="impact-cancel">' + T('setup.goBack') + '</button>' +
        '<button class="btn btn-primary" id="impact-ok">' + T('match.bringImpact') + '</button></div>');
      function syncConfirm() {
        var out = $('#impact-out').value;
        $('#impact-confirm-text').textContent = out
          ? T('match.impactConfirm', { in: playerName(t, named), out: playerName(t, out) }) : '';
        $('#impact-ok').disabled = !out;
      }
      $('#impact-out').onchange = syncConfirm;
      syncConfirm();
      $('#impact-cancel').onclick = closeModal;
      $('#impact-ok').onclick = async function () {
        var outId = $('#impact-out').value;
        if (!outId) return;
        var res = await Storage.scoreImpactSub(m.id,
          { teamId: tid, inId: named, outId: outId, betweenInnings: between }, user().id);
        closeModal();
        if (!res.ok) {
          toast(res.error || 'Could not bring the impact player.', 'error');
          refreshAfterSave();
          return;
        }
        Storage.logActivity(user().id, 'match.impact',
          matchTitle(t, m) + ' · ' + playerName(t, named) + ' replaces ' + playerName(t, outId));
        toast(T('match.impactUsed', { in: playerName(t, named), out: playerName(t, outId) }));
        if (between) scoringSession.inn2Order = null; // rebuild from effective XI
        refreshAfterSave();
      };
    }
    $all('[data-impact-bring]', app).forEach(function (btn) {
      btn.onclick = function () { openImpactModal(btn.getAttribute('data-impact-bring')); };
    });

    function refreshAfterSave() {
      var sc = Storage.loadScore(m.id);
      scoringSession.loadedUpdatedAt = sc ? sc.updatedAt : null;
      scoringSession.pickedBatterId = null; scoringSession.pickedBowlerId = null;
      render();
    }
    var brss = $('#btn-reset-score-scoring');
    if (brss) brss.onclick = function () {
      resetScoreFlow(t, Storage.getMatch(m.id), function () {
        scoringSession = null;
        navigate('#/match/' + m.id + '/setup'); render();
      });
    };
    async function applyAndSave(ball) {
      if (!can('match.score', { match: Storage.getMatch(m.id), tournament: t })) return toast('Not allowed.', 'error');
      // Multi-scorer safety. Local mode: abort if another tab scored
      // since we loaded. Server mode: the backend recomputes the ball
      // against the freshest state (version-checked PUT + one retry)
      // and refuses it only if the striker/bowler snapshots no longer
      // match — so two scorers never lose or mis-credit a ball.
      var fresh = Storage.loadScore(m.id);
      if (!Backend.isServer() && fresh && scoringSession.loadedUpdatedAt && fresh.updatedAt !== scoringSession.loadedUpdatedAt) {
        toast('Score was updated by ' + userName(fresh.updatedBy) + ' at ' + fmtTime(fresh.updatedAt) + ' — reloading latest.', 'error');
        scoringSession.loadedUpdatedAt = fresh.updatedAt;
        scoringSession.pickedBatterId = null; scoringSession.pickedBowlerId = null;
        render(); return;
      }
      var cur = loadScoringState(t, Storage.getMatch(m.id));
      var res = Scoring.applyBall(cur.state, ball);
      if (!res.ok) return toast(res.error, 'error');
      var intent = { batRuns: ball.batRuns || 0, extraType: ball.extraType || null, extraRuns: ball.extraRuns || 0,
        wicket: ball.wicket || null, shotDirection: ball.shotDirection || null,
        bowlerId: ball.bowlerId, strikerId: ball.strikerId, nonStrikerId: ball.nonStrikerId,
        inningsIndex: cur.score ? cur.score.currentInnings : 0 };
      // scoreBall persists the ball and clears the redo stack (a new
      // ball diverges from any undone timeline).
      var saved = await Storage.scoreBall(m.id, intent, user().id);
      if (!saved.ok) {
        if (saved.conflict || saved.reason === 'stale-state') {
          toast('Score updated by another scorer — refreshed. Please re-enter the ball.', 'error');
          var scNow = Storage.loadScore(m.id);
          scoringSession.loadedUpdatedAt = scNow ? scNow.updatedAt : null;
          scoringSession.pickedBatterId = null; scoringSession.pickedBowlerId = null;
          render(); return;
        }
        if (saved.reason === 'match-completed') { toast('Match is completed — scoring is locked.', 'error'); render(); return; }
        return toast(saved.error || 'Could not record the ball.', 'error');
      }
      Storage.logActivity(user().id, 'match.ball', matchTitle(t, m) + ' · ' + (saved.description || res.computed.description));
      refreshAfterSave();
    }
    function baseBall() {
      var cur = loadScoringState(t, Storage.getMatch(m.id));
      return { batRuns: 0, extraType: null, extraRuns: 0, wicket: null, shotDirection: null,
        bowlerId: cur.state.bowlerId, strikerId: cur.state.strikerId, nonStrikerId: cur.state.nonStrikerId };
    }
    // Shot-direction capture (FR-SCO-21): after a scoring shot, offer
    // one optional zone tap before the ball is saved. Skip records
    // the ball without a direction; Cancel records nothing. When the
    // scorer turned the prompt off, or the ball does not qualify
    // (dot, wide, bye, leg-bye, wicket), the ball saves immediately.
    function withShotDirection(ball) {
      if (!scoringSession.shotPrompt || !Scoring.shotDirectionQualifies(ball)) {
        ball.shotDirection = null; applyAndSave(ball); return;
      }
      var runs = Scoring.batterRunsOf(ball);
      openModal('<h3>Shot direction</h3>' +
        '<p class="small muted">' + esc(playerName(t, ball.strikerId)) + ' scored ' + runs +
        ' — where did the shot go? Optional: tap a zone, or Skip to record without one.</p>' +
        '<div class="zone-pad">' +
        Scoring.SHOT_ZONES.map(function (z) {
          return '<button class="zone-btn" type="button" data-zone="' + z.id + '">' + esc(z.label) + '</button>';
        }).join('') + '</div>' +
        '<div class="row" style="justify-content:flex-end;margin-top:1rem">' +
        '<button class="btn" type="button" id="sd-cancel">Cancel ball</button>' +
        '<button class="btn btn-primary" type="button" id="sd-skip">Skip — record ball</button></div>');
      $all('[data-zone]').forEach(function (btn) {
        btn.onclick = function () {
          ball.shotDirection = btn.getAttribute('data-zone');
          closeModal(); applyAndSave(ball);
        };
      });
      $('#sd-skip').onclick = function () { ball.shotDirection = null; closeModal(); applyAndSave(ball); };
      $('#sd-cancel').onclick = closeModal;
    }
    var bsd = $('#btn-shotdir-toggle');
    if (bsd) bsd.onclick = function () {
      scoringSession.shotPrompt = !scoringSession.shotPrompt;
      bsd.textContent = 'Shot direction: ' + (scoringSession.shotPrompt ? 'On' : 'Off');
      bsd.setAttribute('aria-pressed', scoringSession.shotPrompt ? 'true' : 'false');
      toast('Shot-direction prompt ' + (scoringSession.shotPrompt ? 'on — you will be asked after scoring shots.' : 'off — balls record immediately.'));
    };

    var bpt = $('#btn-pad-toggle');
    if (bpt) bpt.onclick = function () {
      scoringSession.padMode = ScorerPad.saveMode(padStorage(), ScorerPad.nextMode(scoringSession.padMode));
      toast(ScorerPad.isBig(scoringSession.padMode)
        ? 'Big-button pad on — extra-large buttons, saved on this device.'
        : 'Standard pad — saved on this device.');
      render();
    };

    var bsw = $('#btn-swap');
    if (bsw) bsw.onclick = async function () {
      if (!can('match.score', { match: Storage.getMatch(m.id), tournament: t })) return toast('Not allowed.', 'error');
      // Multi-scorer safety, same as ball entry (server recomputes).
      var fresh = Storage.loadScore(m.id);
      if (!Backend.isServer() && fresh && scoringSession.loadedUpdatedAt && fresh.updatedAt !== scoringSession.loadedUpdatedAt) {
        toast('Score was updated by ' + userName(fresh.updatedBy) + ' at ' + fmtTime(fresh.updatedAt) + ' — reloading latest.', 'error');
        scoringSession.loadedUpdatedAt = fresh.updatedAt;
        scoringSession.pickedBatterId = null; scoringSession.pickedBowlerId = null;
        render(); return;
      }
      var cur = loadScoringState(t, Storage.getMatch(m.id));
      var v = Scoring.validateSwap(cur.state);
      if (!v.ok) return toast(v.error, 'error');
      var saved = await Storage.scoreSwap(m.id, user().id);
      if (!saved.ok) {
        if (saved.conflict) {
          toast('Score updated by another scorer — refreshed.', 'error');
          var scNow = Storage.loadScore(m.id);
          scoringSession.loadedUpdatedAt = scNow ? scNow.updatedAt : null;
          scoringSession.pickedBatterId = null; scoringSession.pickedBowlerId = null;
          render(); return;
        }
        return toast(saved.error || 'Could not swap batters.', 'error');
      }
      var after = loadScoringState(t, Storage.getMatch(m.id));
      Storage.logActivity(user().id, 'match.swap', matchTitle(t, m) + ' · batters swapped');
      toast('Batters swapped — ' + playerName(t, after.state.strikerId) + ' now on strike');
      // Refresh without clearing pending picks (e.g. a bowler already
      // chosen for the next over stays chosen across a swap).
      var scNow = Storage.loadScore(m.id);
      scoringSession.loadedUpdatedAt = scNow ? scNow.updatedAt : null;
      render();
    };
    $all('[data-runs]', app).forEach(function (btn) {
      btn.onclick = function () { padHaptic('runs'); var b = baseBall(); b.batRuns = Number(btn.getAttribute('data-runs')); withShotDirection(b); };
    });
    $all('[data-extra]', app).forEach(function (btn) {
      btn.onclick = function () { padHaptic('extra'); extraModal(btn.getAttribute('data-extra'), t, m, baseBall, withShotDirection); };
    });
    var bw = $('#btn-wicket');
    if (bw) bw.onclick = function () { padHaptic('wicket'); wicketModal(t, m, baseBall, applyAndSave); };
    $all('[data-pick-batter]', app).forEach(function (btn) {
      btn.onclick = function () { padHaptic('pick'); scoringSession.pickedBatterId = btn.getAttribute('data-pick-batter'); render(); };
    });
    $all('[data-pick-bowler]', app).forEach(function (btn) {
      btn.onclick = function () { padHaptic('pick'); scoringSession.pickedBowlerId = btn.getAttribute('data-pick-bowler'); render(); };
    });
    var bu = $('#btn-undo');
    if (bu) bu.onclick = async function () {
      if (bu.disabled) return;
      var wasEnded = s.inningsEnded, wasInnings = score.currentInnings;
      var res = await Storage.scoreUndo(m.id, user(), scoringSession.loadedUpdatedAt);
      if (!res.ok) {
        if (res.conflict || res.reason === 'conflict') {
          toast(res.conflict ? 'Score updated by another scorer — refreshed.'
            : 'Score was updated by ' + userName(res.updatedBy) + ' at ' + fmtTime(res.updatedAt) + ' — reloading latest.', 'error');
          var scU = Storage.loadScore(m.id);
          scoringSession.loadedUpdatedAt = res.updatedAt || (scU ? scU.updatedAt : null);
          scoringSession.pickedBatterId = null; scoringSession.pickedBowlerId = null;
          render();
        } else if (res.reason === 'match-completed') {
          toast('Match is completed — undo/redo are locked. Use Reset score to correct it.', 'error');
        } else if (res.reason === 'not-allowed') {
          toast('Not allowed.', 'error');
        } else {
          toast('Nothing to undo.', 'error');
        }
        return;
      }
      Storage.logActivity(user().id, 'match.undo', matchTitle(t, m) + ' · ' + res.ballsRemaining +
        ' ball(s) remain' + (res.matchResetToUpcoming ? ' · reset to start' : res.inningsReopened ? ' · innings reopened' : ''));
      if (res.matchResetToUpcoming) {
        toast('Match reset to start — setup kept.');
        scoringSession = null;
        navigate('#/match/' + m.id + '/setup'); render();
        return;
      }
      // Reopened = crossed back into innings 1, cleared a manual end, or
      // removed the ball that had ended the current innings.
      if (res.undoneRevision) {
        toast('Rain revision undone — previous target restored.');
      } else if (res.undoneSwap) {
        toast('Swap undone — ends restored.');
      } else if (res.inningsReopened || (wasEnded && res.currentInnings === wasInnings)) {
        toast('Innings ' + (res.currentInnings + 1) + ' reopened.');
      } else {
        toast('Last ball undone.');
      }
      refreshAfterSave();
    };
    var brd = $('#btn-redo');
    if (brd) brd.onclick = async function () {
      if (brd.disabled) return;
      var res = await Storage.scoreRedo(m.id, user(), scoringSession.loadedUpdatedAt);
      if (!res.ok) {
        if (res.conflict || res.reason === 'conflict') {
          toast(res.conflict ? 'Score updated by another scorer — refreshed.'
            : 'Score was updated by ' + userName(res.updatedBy) + ' at ' + fmtTime(res.updatedAt) + ' — reloading latest.', 'error');
          var scR = Storage.loadScore(m.id);
          scoringSession.loadedUpdatedAt = res.updatedAt || (scR ? scR.updatedAt : null);
          scoringSession.pickedBatterId = null; scoringSession.pickedBowlerId = null;
          render();
        } else if (res.reason === 'match-completed') {
          toast('Match is completed — redo is locked. Use Reset score to correct it.', 'error');
        } else if (res.reason === 'not-allowed') {
          toast('Not allowed.', 'error');
        } else {
          toast('Nothing to redo.', 'error');
        }
        return;
      }
      Storage.logActivity(user().id, 'match.redo', matchTitle(t, m) + ' · ' + res.ballsRemaining +
        ' ball(s) scored' + (res.matchRestarted ? ' · match restarted' : res.inningsRestored ? ' · innings restored' : ''));
      if (res.matchRestarted) toast('Match restarted — undone balls restored.');
      else if (res.redoneSwap) toast('Batters swapped again.');
      else if (res.inningsRestored) toast('Innings ' + (res.currentInnings + 1) + ' restored.');
      else toast('Ball redone.');
      refreshAfterSave();
    };
    var bei = $('#btn-end-innings');
    if (bei) bei.onclick = function () {
      confirmModal('End innings?', 'Close this innings now (e.g. declaration / rain-shortened)? The other innings or result follows.', 'End innings', async function () {
        // endInnings sets endedManually and clears the redo stack
        // (manual end diverges from any undone timeline).
        var res = await Storage.endInnings(m.id, user().id);
        if (!res.ok) {
          toast(res.conflict || res.reason === 'already-ended'
            ? 'Score updated by another scorer — refreshed.' : (res.error || 'Could not end the innings.'), 'error');
          refreshAfterSave(); return;
        }
        Storage.logActivity(user().id, 'match.endInnings', matchTitle(t, m));
        refreshAfterSave();
      });
    };
    var bnr = $('#btn-nr');
    if (bnr) bnr.onclick = function () {
      confirmModal('No result?', 'Mark this match as no-result (e.g. washed out)? Points: no-result points each.', 'Mark no result', async function () {
        var res = await Storage.finishMatch(m.id, function (mm, sc) { return computeNoResult(t, mm, sc); }, user().id);
        if (!res.ok) {
          toast(res.reason === 'already-completed' ? 'Match already finished by another scorer.' : (res.error || 'Could not mark no-result.'), 'error');
          navigate('#/match/' + m.id); render(); return;
        }
        Storage.logActivity(user().id, 'match.noResult', matchTitle(t, m));
        toast('Match marked no-result.'); navigate('#/match/' + m.id);
      });
    };
    var bf = $('#btn-finish');
    if (bf) bf.onclick = async function () {
      var res = await Storage.finishMatch(m.id, function (mm, sc) { return computeFinalResult(t, mm, sc); }, user().id);
      if (!res.ok) {
        toast(res.reason === 'already-completed' ? 'Match already finished by another scorer.' : (res.error || 'Could not finish the match.'), 'error');
        navigate('#/match/' + m.id); render(); return;
      }
      Storage.logActivity(user().id, 'match.complete', matchTitle(t, m) + ' — ' + res.result.text);
      toast(res.result.text); navigate('#/match/' + m.id);
    };
    wireInningsBreak(app, t, m, refreshAfterSave);
    wireSuperOver(app, t, m, refreshAfterSave);
    wireRain(app, t, m, refreshAfterSave);
  }

  /* ---------- Super over (tied-match decider) ---------- */
  function isKnockoutMatch(m) {
    return /semi|final|quarter|knockout|eliminator|playoff/i.test(m.label || '');
  }
  function superOverFormHTML(t, m, score, cfg) {
    // Nominations come from the EFFECTIVE XIs (impact substitutions
    // applied): the impact player may be nominated, the replaced
    // player may not.
    var subs = (typeof ImpactPlayer !== 'undefined') ? ImpactPlayer.collectSubs(score) : [];
    var batXI = (typeof ImpactPlayer !== 'undefined')
      ? ImpactPlayer.effectiveXI((m.playingXI && m.playingXI[cfg.batTeam]) || [], subs, cfg.batTeam)
      : ((m.playingXI && m.playingXI[cfg.batTeam]) || []);
    var bowlXI = (typeof ImpactPlayer !== 'undefined')
      ? ImpactPlayer.effectiveXI((m.playingXI && m.playingXI[cfg.bowlTeam]) || [], subs, cfg.bowlTeam)
      : ((m.playingXI && m.playingXI[cfg.bowlTeam]) || []);
    function opts(ids, sel) {
      return ids.map(function (pid) {
        var role = playerRole(t, pid);
        return '<option value="' + pid + '"' + (sel === pid ? ' selected' : '') + '>' + esc(playerName(t, pid)) + (role ? ' (' + esc(role) + ')' : '') + '</option>';
      }).join('');
    }
    return '<form id="so-form" data-round="' + cfg.round + '" data-part="' + cfg.part + '">' +
      '<div class="form-grid">' +
      '<div><label for="so-bat1">Batter 1 — striker (' + esc(teamName(t, cfg.batTeam)) + ')</label><select id="so-bat1">' + opts(batXI, batXI[0]) + '</select></div>' +
      '<div><label for="so-bat2">Batter 2 — non-striker</label><select id="so-bat2">' + opts(batXI, batXI[1]) + '</select></div>' +
      '<div><label for="so-bat3">Batter 3 — next in</label><select id="so-bat3">' + opts(batXI, batXI[2]) + '</select></div>' +
      '<div><label for="so-bowler">Bowler (' + esc(teamName(t, cfg.bowlTeam)) + ')</label><select id="so-bowler">' + opts(bowlXI, bowlXI[bowlXI.length - 1]) + '</select></div></div>' +
      '<p class="small muted">One over, 3 nominated batters — the innings ends at 2 wickets. Super-over runs do not count in player stats, awards or NRR.</p>' +
      '<div class="row"><button class="btn btn-primary" type="submit">' + esc(cfg.startLabel) + '</button>' +
      undoRedoHTML(score, m.id) + '</div></form>';
  }
  // Regulation innings 2 ended tied: offer the super over (round 1).
  function superOverOfferHTML(t, m, score, state2) {
    var s2 = Scoring.summary(state2);
    var batTeam = Scoring.superOverFirstBattingTeamId(score.innings, 1);
    var bowlTeam = batTeam === m.teamAId ? m.teamBId : m.teamAId;
    var ko = isKnockoutMatch(m);
    var inn2Meta = score.innings[1] || {};
    var tieLine = inn2Meta.revisedTarget
      ? 'Scores are level on the revised target — the chasing side finished on par (' + (inn2Meta.target - 1) + '). '
      : 'Both teams scored ' + s2.runs + '. ';
    return '<div class="card"><h2>Match tied — super over?</h2>' +
      '<p>' + tieLine +
      (ko ? 'This is a knockout match, so a winner is needed: play a 1-over super over. '
          : 'Decide the tie with a 1-over super over, or finish the match as tied. ') +
      '<strong>' + esc(teamName(t, batTeam)) + '</strong> batted second, so they bat first in the super over.</p>' +
      superOverFormHTML(t, m, score, { round: 1, part: 1, batTeam: batTeam, bowlTeam: bowlTeam, startLabel: 'Start super over →' }) +
      '<div class="row" style="margin-top:.6rem"><button class="btn" type="button" id="btn-finish">Finish match as tied</button></div>' +
      '<p class="small muted">Undo and redo stay available until you finish the match.</p></div>';
  }
  // A super-over part just ended: start part 2, finish, or repeat.
  function superOverBreakHTML(t, m, score, state) {
    var innMeta = score.innings[score.currentInnings];
    var s = Scoring.summary(state);
    var round = innMeta.superOverRound || 1;
    if ((innMeta.superOverPart || 1) === 1) {
      var batTeam = innMeta.bowlingTeamId, bowlTeam = innMeta.battingTeamId;
      return '<div class="card"><h2>Super over ' + round + ' — innings break</h2>' +
        '<p><strong>' + esc(teamName(t, bowlTeam)) + '</strong> scored ' + s.runs + '/' + s.wickets +
        ' (' + s.overs + ' ov). <strong>' + esc(teamName(t, batTeam)) + '</strong> need ' + (s.runs + 1) + ' to win the super over.</p>' +
        superOverFormHTML(t, m, score, { round: round, part: 2, batTeam: batTeam, bowlTeam: bowlTeam, startLabel: 'Start super-over chase →' }) + '</div>';
    }
    var so = superOverOutcome(t, m, score);
    if (so.decided) {
      var winRound = so.rounds.filter(function (r) { return r.round === so.winningRound; })[0];
      var wSum = winRound.first.teamId === so.winnerTeamId ? winRound.first : winRound.second;
      var lSum = winRound.first.teamId === so.winnerTeamId ? winRound.second : winRound.first;
      return '<div class="card"><h2>Super over decided</h2>' +
        '<p><strong>' + esc(teamName(t, so.winnerTeamId)) + '</strong> won the super over ' + wSum.runs + '–' + lSum.runs + '.</p>' +
        '<div class="row"><button class="btn btn-primary" type="button" id="btn-finish">Finish match &amp; compute result</button>' +
        undoRedoHTML(score, m.id) + '</div>' +
        '<p class="small muted">Undo and redo stay available until you finish the match.</p></div>';
    }
    var nextRound = so.nextRound || (round + 1);
    var batTeam2 = Scoring.superOverFirstBattingTeamId(score.innings, nextRound);
    var bowlTeam2 = batTeam2 === m.teamAId ? m.teamBId : m.teamAId;
    return '<div class="card"><h2>Super over tied — go again</h2>' +
      '<p>Super over ' + round + ' finished level. Play super over ' + nextRound + ': <strong>' +
      esc(teamName(t, batTeam2)) + '</strong> bat first this time.</p>' +
      superOverFormHTML(t, m, score, { round: nextRound, part: 1, batTeam: batTeam2, bowlTeam: bowlTeam2, startLabel: 'Start super over ' + nextRound + ' →' }) +
      '<div class="row" style="margin-top:.6rem"><button class="btn" type="button" id="btn-finish">Finish match as tied</button></div></div>';
  }
  function wireSuperOver(app, t, m, refreshAfterSave) {
    var form = $('#so-form', app);
    if (!form) return;
    form.onsubmit = async function (e) {
      e.preventDefault();
      if (!can('match.setup', { match: m, tournament: t })) return toast('Not allowed.', 'error');
      var round = Number(form.getAttribute('data-round')) || 1;
      var part = Number(form.getAttribute('data-part')) || 1;
      var batters = [$('#so-bat1').value, $('#so-bat2').value, $('#so-bat3').value];
      var bowler = $('#so-bowler').value;
      if (batters[0] === batters[1] || batters[0] === batters[2] || batters[1] === batters[2]) {
        return toast('The 3 nominated batters must be different players.', 'error');
      }
      var res = await Storage.startSuperOverInnings(m.id, function (sc) {
        var batTeam, bowlTeam, target = null;
        if (part === 2) {
          var p1 = (sc.innings || []).filter(function (i) {
            return Scoring.isSuperOverInnings(i) && (i.superOverRound || 1) === round && (i.superOverPart || 1) === 1;
          })[0];
          if (!p1) throw new Error('Super-over part 1 is missing.');
          batTeam = p1.bowlingTeamId; bowlTeam = p1.battingTeamId;
          target = Scoring.summary(replayInnings(t, m, p1)).runs + 1;
        } else {
          batTeam = Scoring.superOverFirstBattingTeamId(sc.innings, round);
          bowlTeam = batTeam === m.teamAId ? m.teamBId : m.teamAId;
        }
        var subsNow = (typeof ImpactPlayer !== 'undefined') ? ImpactPlayer.collectSubs(sc) : [];
        var batXI = (typeof ImpactPlayer !== 'undefined')
          ? ImpactPlayer.effectiveXI((m.playingXI && m.playingXI[batTeam]) || [], subsNow, batTeam)
          : ((m.playingXI && m.playingXI[batTeam]) || []);
        batters.forEach(function (pid) {
          if (batXI.indexOf(pid) === -1) throw new Error('Nominated batters must be in the batting team\'s playing XI.');
        });
        return Scoring.buildSuperOverMeta({ round: round, part: part, battingTeamId: batTeam,
          bowlingTeamId: bowlTeam, batters: batters,
          bowlingXI: (typeof ImpactPlayer !== 'undefined')
            ? ImpactPlayer.effectiveXI((m.playingXI && m.playingXI[bowlTeam]) || [], subsNow, bowlTeam)
            : ((m.playingXI && m.playingXI[bowlTeam]) || []),
          bowlerId: bowler, target: target });
      }, user().id);
      if (!res.ok) {
        toast(res.reason === 'already-started' ? 'Super over already started by another scorer — refreshed.'
          : (res.error || 'Could not start the super over.'), 'error');
        refreshAfterSave(); return;
      }
      Storage.logActivity(user().id, 'match.superOver', matchTitle(t, m) + ' · super over ' + res.round + ' part ' + res.part + ' started');
      toast('Super over started.'); refreshAfterSave();
    };
  }

  /* ---------- Rain revised target (FR-SCO-30…32) ---------- */
  // Shared inputs for the revised-target calculator, derived from a
  // score record: Team 1's innings figures and the match's full
  // overs. Returns null when the match has no overs limit.
  function rainContext(t, m, score) {
    var settings = effSettings(t, m);
    if (settings.oversPerInnings == null || !isFinite(settings.oversPerInnings)) return null;
    if (!score || !score.innings || !score.innings.length) return null;
    var st1 = replayInnings(t, m, score.innings[0]);
    var s1 = Scoring.summary(st1);
    var fullBalls = settings.oversPerInnings * 6;
    // Wickets resource is the CHASE team's: their effective XI
    // size - 1 (short XIs and impact substitutions included).
    var chaseTeamId = score.innings[0].bowlingTeamId;
    var chaseXI = (typeof ImpactPlayer !== 'undefined')
      ? ImpactPlayer.effectiveXI((m.playingXI || {})[chaseTeamId] || [], ImpactPlayer.collectSubs(score), chaseTeamId)
      : ((m.playingXI || {})[chaseTeamId] || []);
    return { fullBalls: fullBalls, fullOvers: settings.oversPerInnings,
      maxWickets: chaseXI.length ? chaseXI.length - 1 : Scoring.maxWicketsOf(st1), s1: s1,
      team1: { quotaBalls: s1.oversQuota != null ? s1.oversQuota * 6 : fullBalls,
        ballsFaced: s1.legalBalls, wicketsLost: s1.wickets, allOut: s1.allOut } };
  }
  // Build a mid-chase revision from a fresh score record. totalOvers
  // is the innings-2 length after the restart (whole overs). Throws
  // a scorer-readable Error on bad input (backend surfaces it).
  function buildRainRevision(t, m, sc, method, totalOvers) {
    var ctx = rainContext(t, m, sc);
    if (!ctx) throw new Error('This match has no overs limit to revise.');
    if (!sc.innings[1] || Scoring.isSuperOverInnings(sc.innings[1])) {
      throw new Error('Innings 2 has not started yet.');
    }
    var inn2 = sc.innings[1];
    var s2 = Scoring.summary(replayInnings(t, m, inn2));
    if (s2.inningsEnded) throw new Error('Innings 2 has already ended.');
    var total = Number(totalOvers);
    if (!isFinite(total) || total < 0 || Math.floor(total) !== total) {
      throw new Error('Enter the total overs for innings 2 as a whole number.');
    }
    var ballsAfter = total * 6 - s2.legalBalls;
    var snap = inn2.revisedTarget || null;
    var useMethod = snap ? snap.method : RevisedTarget.methodOf(method);
    var resources = snap
      ? { resource1: snap.team1Resource, resource2: snap.resource2 }
      : RevisedTarget.unrevisedResources({ team1: ctx.team1, fullBalls: ctx.fullBalls,
          maxWickets: ctx.maxWickets, method: useMethod });
    var calc = RevisedTarget.midChase({ team1Runs: ctx.s1.runs,
      resource1: resources.resource1, resource2Total: resources.resource2,
      ballsRemainingBefore: s2.ballsRemaining, ballsRemainingAfter: ballsAfter,
      wicketsLost: s2.wickets, ballsBowled: s2.legalBalls,
      fullBalls: ctx.fullBalls, maxWickets: ctx.maxWickets, method: useMethod });
    if (!calc.ok) throw new Error(calc.error);
    var snap2 = RevisedTarget.snapshotMidChase(calc, snap, { team1Runs: ctx.s1.runs,
      resource1: resources.resource1, resource2Total: resources.resource2,
      ballsBowled: s2.legalBalls, wicketsLost: s2.wickets,
      ballsRemainingBefore: s2.ballsRemaining, ballsRemainingAfter: ballsAfter,
      fullBalls: ctx.fullBalls, maxWickets: ctx.maxWickets });
    return { target: calc.target, oversLimit: calc.totalBalls / 6,
      revisedTarget: snap2, at: new Date().toISOString(), calc: calc,
      runsNow: s2.runs, wicketsNow: s2.wickets };
  }
  function rainMethodOptions(sel) {
    return Object.keys(RevisedTarget.METHODS).map(function (k) {
      var mm = RevisedTarget.METHODS[k];
      return '<option value="' + k + '"' + (sel === k ? ' selected' : '') + '>' + esc(mm.label) + '</option>';
    }).join('');
  }
  function rainPreviewHTML(calc, extra) {
    if (!calc) return '';
    if (!calc.ok) return '<p class="small" style="color:var(--danger)">' + esc(calc.error) + '</p>';
    var html = '<p class="small"><strong>Revised target: ' + calc.target + '</strong> (par ' + calc.par + ') · ' +
      'Resource: Team 1 ' + RevisedTarget.fmtPct(calc.resource1 != null ? calc.resource1 : calc.resource2) +
      (calc.resource1 != null ? ' vs Team 2 ' + RevisedTarget.fmtPct(calc.resource2) : '') +
      (calc.resourceLost != null ? ' · resource lost ' + RevisedTarget.fmtPct(calc.resourceLost) : '') + '</p>';
    (calc.warnings || []).forEach(function (w) { html += '<p class="small muted">' + ic('warning') + esc(w) + '</p>'; });
    if (extra) html += extra;
    return html;
  }

  function wireRain(app, t, m, refreshAfterSave) {
    var btn = $('#btn-rain', app);
    if (!btn) return;
    btn.onclick = function () {
      if (!can('match.score', { match: m, tournament: t })) return toast('Not allowed.', 'error');
      var sc0 = Storage.loadScore(m.id);
      var inn2 = sc0 && sc0.innings[1];
      if (!inn2) return toast('Innings 2 has not started yet.', 'error');
      var s2 = Scoring.summary(replayInnings(t, m, inn2));
      var snap = inn2.revisedTarget || null;
      var method = snap ? snap.method : 'resource';
      openModal('<h3>' + ic('rain') + 'Rain — revise target</h3>' +
        '<p class="small">' + esc(teamName(t, inn2.battingTeamId)) + ' are ' + s2.runs + '/' + s2.wickets +
        ' (' + s2.overs + ' ov), chasing ' + s2.target + '. ' +
        'Balls remaining now: ' + s2.ballsRemaining + '.</p>' +
        '<label for="rain-m-method">Method</label><select id="rain-m-method"' + (snap ? ' disabled' : '') + '>' +
        rainMethodOptions(method) + '</select>' +
        (snap ? '<p class="small muted">The method is locked to the first revision (' + esc(RevisedTarget.methodLabel(snap.method)) + ') so resource figures stay consistent.</p>' : '') +
        '<p class="small muted" id="rain-m-blurb"></p>' +
        '<label for="rain-m-total">Innings 2 will be (total overs)</label>' +
        '<input type="number" id="rain-m-total" min="0" step="1" value="' + (s2.oversQuota != null ? Math.floor(s2.oversQuota) : '') + '">' +
        '<div id="rain-m-preview"></div>' +
        '<div class="row" style="justify-content:flex-end;margin-top:1rem">' +
        '<button class="btn" type="button" id="rain-m-cancel">Cancel</button>' +
        '<button class="btn btn-primary" type="button" id="rain-m-apply">Apply revised target</button></div>');
      function preview() {
        var total = Number($('#rain-m-total').value);
        var meth = $('#rain-m-method').value;
        $('#rain-m-blurb').textContent = RevisedTarget.METHODS[RevisedTarget.methodOf(meth)].blurb;
        var box = $('#rain-m-preview');
        try {
          var rev = buildRainRevision(t, m, Storage.loadScore(m.id), meth, total);
          var extra = '<p class="small">Par score now: <strong>' + rev.calc.parNow + '</strong> — ' +
            esc(teamName(t, inn2.battingTeamId)) + ' are ' +
            (rev.runsNow > rev.calc.parNow ? 'ahead by ' + (rev.runsNow - rev.calc.parNow)
              : (rev.runsNow === rev.calc.parNow ? 'level' : 'behind by ' + (rev.calc.parNow - rev.runsNow))) +
            ' if no more play is possible.</p>';
          if (rev.runsNow >= rev.calc.target) {
            extra += '<p class="small"><strong>Already past the new target</strong> — applying ends the innings now as a win.</p>';
          } else if (total * 6 - s2.legalBalls <= 0) {
            extra += '<p class="small"><strong>No balls remain</strong> — applying ends the innings now; the result follows the par score.</p>';
          }
          box.innerHTML = rainPreviewHTML(rev.calc, extra);
        } catch (e) {
          box.innerHTML = rainPreviewHTML({ ok: false, error: e.message });
        }
      }
      $('#rain-m-total').oninput = preview;
      $('#rain-m-method').onchange = preview;
      preview();
      $('#rain-m-cancel').onclick = closeModal;
      $('#rain-m-apply').onclick = async function () {
        var total = Number($('#rain-m-total').value);
        var meth = $('#rain-m-method').value;
        var res = await Storage.applyTargetRevision(m.id, function (sc) {
          return buildRainRevision(t, m, sc, meth, total);
        }, user().id);
        if (!res.ok) {
          toast(res.error || 'Could not apply the revised target — refreshed.', 'error');
          closeModal(); refreshAfterSave(); return;
        }
        closeModal();
        Storage.logActivity(user().id, 'match.revision', matchTitle(t, m) + ' · revised target ' + res.target);
        toast('Revised target applied: ' + res.target + '.');
        refreshAfterSave();
      };
    };
  }

  function inningsBreakHTML(t, m, score, state1) {
    var s1 = Scoring.summary(state1);
    var batTeam = score.innings[0].bowlingTeamId, bowlTeam = score.innings[0].battingTeamId;
    // Batting order starts from the EFFECTIVE XI (impact
    // substitutions applied, FR-SCO-38), keeping any order the
    // scorer already arranged at the break.
    var effBatXI = ImpactPlayer.effectiveXI(m.playingXI[batTeam] || [], ImpactPlayer.collectSubs(score), batTeam);
    scoringSession.inn2Order = XiSelect.orderSelection(scoringSession.inn2Order || [], effBatXI);
    var order = scoringSession.inn2Order;
    var effBowlXI = ImpactPlayer.effectiveXI(m.playingXI[bowlTeam] || [], ImpactPlayer.collectSubs(score), bowlTeam);
    function opts(ids, sel) {
      return ids.map(function (pid) {
        var role = playerRole(t, pid);
        return '<option value="' + pid + '"' + (sel === pid ? ' selected' : '') + '>' + esc(playerName(t, pid)) + (role ? ' (' + esc(role) + ')' : '') + '</option>';
      }).join('');
    }
    var rainCtx = (typeof RevisedTarget !== 'undefined') ? rainContext(t, m, score) : null;
    var rainSection = '';
    if (rainCtx) {
      var endedEarly = score.innings[0].endedManually && !s1.allOut && s1.legalBalls < rainCtx.team1.quotaBalls;
      rainSection = '<div class="rain-box"><label class="row" style="gap:.5rem"><input type="checkbox" id="rain-enabled"> <strong>' + ic('rain') + 'Rain-shortened chase — revise the target</strong></label>' +
        (endedEarly ? '<p class="small muted">Innings 1 ended early with wickets in hand, so the calculator credits Team 1 only with the resource they used — the target may rise above ' + (s1.runs + 1) + '.</p>' : '') +
        '<div id="rain-fields" style="display:none"><div class="form-grid">' +
        '<div><label for="rain-method">Method</label><select id="rain-method">' + rainMethodOptions('resource') + '</select></div>' +
        '<div><label for="rain-overs">Chase overs (of ' + rainCtx.fullOvers + ')</label><input type="number" id="rain-overs" min="1" max="' + rainCtx.fullOvers + '" step="1" value="' + rainCtx.fullOvers + '"></div></div>' +
        '<p class="small muted" id="rain-blurb"></p><div id="rain-preview"></div></div></div>';
    }
    return '<div class="card"><h2>Innings break</h2><p><strong>' + esc(teamName(t, bowlTeam)) + '</strong> scored ' +
      s1.runs + '/' + s1.wickets + ' (' + s1.overs + ' ov). <strong>' + esc(teamName(t, batTeam)) + '</strong> need ' + (s1.runs + 1) + ' to win.</p>' + rainSection +
      '<h3>' + esc(teamName(t, batTeam)) + ' batting order</h3>' +
      order.map(function (pid, i) {
        return '<div class="row xi-row" data-inn2-row="' + pid + '"><span class="badge" data-inn2-pos>' + (i + 1) + '</span><span style="flex:1">' + esc(playerName(t, pid)) + '</span>' +
          '<button class="btn btn-sm" data-inn2-move="-1" data-player="' + pid + '" aria-label="Move up">' + ic('chevUp') + '</button><button class="btn btn-sm" data-inn2-move="1" data-player="' + pid + '" aria-label="Move down">' + ic('chevDown') + '</button></div>';
      }).join('') +
      '<form id="inn2-form"><div class="form-grid">' +
      '<div><label for="inn2-striker">Opening striker</label><select id="inn2-striker">' + opts(order, order[0]) + '</select></div>' +
      '<div><label for="inn2-nonstriker">Opening non-striker</label><select id="inn2-nonstriker">' + opts(order, order[1]) + '</select></div>' +
      '<div><label for="inn2-bowler">Opening bowler (' + esc(teamName(t, bowlTeam)) + ')</label><select id="inn2-bowler">' + opts(effBowlXI, effBowlXI.slice(-1)[0]) + '</select></div></div>' +
      '<div class="row" style="margin-top:.8rem"><button class="btn btn-primary" type="submit">Start innings 2 →</button>' +
      undoRedoHTML(score, m.id, 'Undo last ball of innings 1') + '</div></form></div>';
  }
  function wireInningsBreak(app, t, m, refreshAfterSave) {
    $all('[data-inn2-move]', app).forEach(function (btn) {
      btn.onclick = function () {
        var pid = btn.getAttribute('data-player'), dir = Number(btn.getAttribute('data-inn2-move'));
        var swapped = XiSelect.swapOrder(scoringSession.inn2Order, pid, dir);
        if (!swapped) return;
        scoringSession.inn2Order = swapped;
        // Animated row swap (FR-SCO-39), no full re-render: swap
        // the DOM rows with a FLIP transition and renumber badges.
        var row = btn.closest ? btn.closest('[data-inn2-row]') : null;
        var sib = row ? (dir < 0 ? row.previousElementSibling : row.nextElementSibling) : null;
        if (row && sib && sib.getAttribute('data-inn2-row')) {
          flipSwapRows(row, sib);
          btn.focus();
          $all('[data-inn2-row]', app).forEach(function (r, i) {
            var badge = r.querySelector('[data-inn2-pos]');
            if (badge) badge.textContent = i + 1;
          });
          // Keep opening-batter selects in the new order.
          var orderNow = scoringSession.inn2Order;
          [['#inn2-striker', orderNow[0]], ['#inn2-nonstriker', orderNow[1]]].forEach(function (pair) {
            var sel = $(pair[0], app);
            if (!sel) return;
            var cur = sel.value;
            sel.innerHTML = orderNow.map(function (id) {
              var role = playerRole(t, id);
              return '<option value="' + id + '"' + (cur === id ? ' selected' : '') + '>' + esc(playerName(t, id)) + (role ? ' (' + esc(role) + ')' : '') + '</option>';
            }).join('');
          });
        } else { render(); }
      };
    });
    // Rain revised-target preview (FR-SCO-30): recomputes from the
    // stored innings 1 whenever the scorer changes method/overs.
    var rainEnabled = $('#rain-enabled', app);
    function rainCalcNow() {
      var sc = Storage.loadScore(m.id);
      var ctx = sc ? rainContext(t, m, sc) : null;
      if (!ctx) return null;
      var overs = Number(($('#rain-overs', app) || {}).value);
      return RevisedTarget.preChase({ team1Runs: ctx.s1.runs, team1: ctx.team1,
        chaseBalls: Math.round(overs) * 6, fullBalls: ctx.fullBalls,
        maxWickets: ctx.maxWickets, method: ($('#rain-method', app) || {}).value });
    }
    function refreshRainPreview() {
      var fields = $('#rain-fields', app);
      if (!fields || !rainEnabled) return;
      fields.style.display = rainEnabled.checked ? '' : 'none';
      if (!rainEnabled.checked) return;
      var method = ($('#rain-method', app) || {}).value || 'resource';
      var blurb = $('#rain-blurb', app);
      if (blurb) blurb.textContent = RevisedTarget.METHODS[RevisedTarget.methodOf(method)].blurb;
      var prev = $('#rain-preview', app);
      if (prev) prev.innerHTML = rainPreviewHTML(rainCalcNow());
    }
    if (rainEnabled) {
      rainEnabled.onchange = refreshRainPreview;
      var rm = $('#rain-method', app), ro = $('#rain-overs', app);
      if (rm) rm.onchange = refreshRainPreview;
      if (ro) ro.oninput = refreshRainPreview;
    }
    // The break's Undo button (id btn-undo) is wired by viewScoring's
    // shared undo handler — Storage.undoLastBall reopens innings 1.
    var form = $('#inn2-form');
    if (form) form.onsubmit = async function (e) {
      e.preventDefault();
      if (!can('match.setup', { match: m, tournament: t })) return toast('Not allowed.', 'error');
      var striker = $('#inn2-striker').value, nonStriker = $('#inn2-nonstriker').value, bowler = $('#inn2-bowler').value;
      if (striker === nonStriker) return toast('Opening batters must differ.', 'error');
      var rainOn = !!($('#rain-enabled', app) && $('#rain-enabled', app).checked);
      var rainMethod = ($('#rain-method', app) || {}).value || 'resource';
      var rainOvers = Number(($('#rain-overs', app) || {}).value);
      if (rainOn) {
        var chk = rainCalcNow();
        if (!chk || !chk.ok) return toast((chk && chk.error) || 'Check the rain revision figures.', 'error');
      }
      // buildMeta runs against the freshest score (server recompute on
      // conflict), so the target always matches innings 1 as stored.
      var res = await Storage.startInnings2(m.id, function (sc) {
        var s1 = Scoring.summary(replayInnings(t, m, sc.innings[0]));
        var batTeam = sc.innings[0].bowlingTeamId, bowlTeam = sc.innings[0].battingTeamId;
        // Effective XIs (impact substitutions applied, FR-SCO-38);
        // the batting order keeps the scorer's break arrangement.
        var subsNow = ImpactPlayer.collectSubs(sc);
        var effBat = XiSelect.orderSelection(scoringSession.inn2Order || [],
          ImpactPlayer.effectiveXI(m.playingXI[batTeam] || [], subsNow, batTeam));
        var meta = { battingTeamId: batTeam, bowlingTeamId: bowlTeam,
          battingOrder: effBat,
          bowlingXI: ImpactPlayer.effectiveXI(m.playingXI[bowlTeam] || [], subsNow, bowlTeam),
          openingStrikerId: striker, openingNonStrikerId: nonStriker, openingBowlerId: bowler,
          maxWickets: effBat.length - 1,
          impactPlayers: m.impactPlayers || {}, impactUsed: ImpactPlayer.usedMap(sc),
          target: s1.runs + 1, balls: [] };
        if (rainOn) {
          var ctx = rainContext(t, m, sc);
          if (!ctx) throw new Error('This match has no overs limit to revise.');
          var calc = RevisedTarget.preChase({ team1Runs: s1.runs, team1: ctx.team1,
            chaseBalls: Math.round(rainOvers) * 6, fullBalls: ctx.fullBalls,
            maxWickets: ctx.maxWickets, method: rainMethod });
          if (!calc.ok) throw new Error(calc.error);
          // Only record a revision when it changes the chase (fewer
          // overs, or a higher target because innings 1 ended early).
          if (calc.chaseBalls < ctx.fullBalls || calc.target !== s1.runs + 1) {
            var snap = RevisedTarget.snapshotPreChase(calc, { team1Runs: s1.runs,
              fullBalls: ctx.fullBalls, maxWickets: ctx.maxWickets });
            meta.target = calc.target;
            meta.oversLimit = calc.chaseBalls / 6;
            meta.revisedTarget = snap;
            meta.revisedTargetBase = snap;
            meta.originalTarget = calc.target;
            meta.originalOversLimit = calc.chaseBalls / 6;
          }
        }
        return meta;
      }, user().id);
      if (!res.ok) {
        toast(res.reason === 'already-started' ? 'Innings 2 already started by another scorer — refreshed.'
          : (res.error || 'Could not start innings 2.'), 'error');
        refreshAfterSave(); return;
      }
      Storage.logActivity(user().id, 'match.innings2', matchTitle(t, m) + ' · target ' + res.target);
      scoringSession.inn2Order = null;
      refreshAfterSave();
    };
  }

  // recordBall is withShotDirection: no-ball/overthrow balls with
  // bat runs get the optional direction tap before saving.
  function extraModal(type, t, m, baseBall, recordBall) {
    var settings = effSettings(t, m);
    var fields = '';
    if (type === 'wide') {
      fields = '<p class="small muted">Penalty: ' + settings.widePenaltyRuns + ' run(s), plus any runs run.</p>' +
        '<label for="ex-extra">Additional runs run (0–4)</label><input type="number" id="ex-extra" min="0" max="4" value="0">';
    } else if (type === 'noball') {
      fields = '<p class="small muted">Penalty: ' + settings.noBallPenaltyRuns + ' run(s)' + (settings.freeHitEnabled ? ' · next ball is a FREE HIT' : '') + '.</p>' +
        '<label for="ex-bat">Runs off the bat (0–6)</label><input type="number" id="ex-bat" min="0" max="6" value="0">' +
        '<label for="ex-extra">Bye runs on the no-ball (0–4)</label><input type="number" id="ex-extra" min="0" max="4" value="0">';
    } else if (type === 'overthrow') {
      fields = '<label for="ex-bat">Runs before overthrow (0–6)</label><input type="number" id="ex-bat" min="0" max="6" value="1">' +
        '<label for="ex-extra">Overthrow runs (1–4)</label><input type="number" id="ex-extra" min="1" max="4" value="1">';
    } else {
      fields = '<label for="ex-extra">' + (type === 'bye' ? 'Bye' : 'Leg-bye') + ' runs (1–4)</label><input type="number" id="ex-extra" min="1" max="4" value="1">';
    }
    openModal('<h3>' + esc({ wide: 'Wide', noball: 'No-ball', bye: 'Bye', legbye: 'Leg-bye', overthrow: 'Overthrow' }[type]) + '</h3>' + fields +
      '<div class="row" style="justify-content:flex-end;margin-top:1rem"><button class="btn" id="ex-cancel">Cancel</button>' +
      '<button class="btn btn-primary" id="ex-ok">Record ball</button></div>');
    $('#ex-cancel').onclick = closeModal;
    $('#ex-ok').onclick = function () {
      var b = baseBall();
      b.extraType = type;
      b.extraRuns = Math.max(0, Number(($('#ex-extra') || {}).value || 0));
      if ($('#ex-bat')) b.batRuns = Math.max(0, Number($('#ex-bat').value || 0));
      closeModal(); recordBall(b);
    };
  }

  function wicketModal(t, m, baseBall, applyAndSave) {
    var cur = loadScoringState(t, m);
    var state = cur.state;
    var bowlingXI = cur.state.config.bowlingXI; // effective XI (impact substitutions applied)
    openModal('<h3>Wicket</h3>' +
      (state.freeHitNext ? '<p><span class="badge badge-freehit">FREE HIT</span> Only run-out / retired hurt allowed.</p>' : '') +
      '<label for="wk-type">Dismissal</label><select id="wk-type">' +
      ['bowled', 'caught', 'lbw', 'runout', 'stumped', 'hitwicket', 'retiredhurt'].map(function (x) {
        var disabled = state.freeHitNext && x !== 'runout' && x !== 'retiredhurt';
        return '<option value="' + x + '"' + (disabled ? ' disabled' : '') + '>' + x + '</option>';
      }).join('') + '</select>' +
      '<label for="wk-out">Batter out</label><select id="wk-out">' +
      '<option value="striker">Striker — ' + esc(playerName(t, state.strikerId)) + '</option>' +
      '<option value="nonstriker">Non-striker — ' + esc(playerName(t, state.nonStrikerId)) + '</option></select>' +
      '<label for="wk-fielder">Fielder (caught / stumped / run-out)</label><select id="wk-fielder"><option value="">—</option>' +
      bowlingXI.map(function (pid) { return '<option value="' + pid + '">' + esc(playerName(t, pid)) + '</option>'; }).join('') + '</select>' +
      '<label for="wk-delivery">Delivery</label><select id="wk-delivery">' +
      '<option value="">Normal</option><option value="wide">Wide (e.g. stumped)</option><option value="noball">No-ball (run-out only)</option>' +
      '<option value="bye">Bye</option><option value="legbye">Leg-bye</option></select>' +
      '<label for="wk-runs">Runs completed (run-out)</label><input type="number" id="wk-runs" min="0" max="3" value="0">' +
      '<div class="row" style="justify-content:flex-end;margin-top:1rem"><button class="btn" id="wk-cancel">Cancel</button>' +
      '<button class="btn btn-danger" id="wk-ok">Record wicket</button></div>');
    $('#wk-cancel').onclick = closeModal;
    $('#wk-ok').onclick = function () {
      var b = baseBall();
      var outEnd = $('#wk-out').value;
      var delivery = $('#wk-delivery').value;
      var runs = Math.max(0, Number($('#wk-runs').value || 0));
      b.wicket = { type: $('#wk-type').value, outEnd: outEnd,
        outPlayerId: outEnd === 'striker' ? b.strikerId : b.nonStrikerId,
        fielderId: $('#wk-fielder').value || null };
      if (delivery === 'wide') { b.extraType = 'wide'; b.extraRuns = 0; }
      else if (delivery === 'noball') { b.extraType = 'noball'; b.batRuns = runs; }
      else if (delivery === 'bye' || delivery === 'legbye') { b.extraType = delivery; b.extraRuns = runs; }
      else b.batRuns = runs;
      closeModal(); applyAndSave(b);
    };
  }

  /* ---------- Auth / dashboard ---------- */
  function viewLogin(app) {
    if (user()) { navigate('#/dashboard'); return; }
    app.innerHTML = '<div class="brand-hero brand-hero-center"><img class="logo-img logo-img-hero" src="' + logoSrc() + '" alt="CricMan logo" width="72" height="72">' +
      '<div><h1>CricMan</h1><p class="hero-tag">Cricket tournaments &amp; live scoring</p></div></div>' +
      '<div class="card login-card"><h2 class="login-title">Login</h2><form id="login-form" autocomplete="off">' +
      '<label for="li-user">Username</label><input type="text" id="li-user" autocomplete="off" required>' +
      '<label for="li-pass">Password</label>' + passwordFieldHTML('li-pass', 'off') +
      '<button class="btn btn-primary" type="submit" style="margin-top:1rem;width:100%">Login</button></form>' +
      '<p class="small muted" style="margin-top:1rem">There is no public sign-up: an admin creates accounts. Visitors can watch matches without logging in.</p></div>';
    wirePasswordToggles(app);
    $('#login-form').onsubmit = async function (e) {
      e.preventDefault();
      var r = await Auth.login($('#li-user').value, $('#li-pass').value);
      if (!r.ok) return toast(r.error, 'error');
      toast('Welcome, ' + r.user.displayName + '.'); navigate('#/dashboard'); render();
    };
  }

  function viewDashboard(app) {
    var u = user();
    if (!u) { navigate('#/login'); return; }
    var tournaments = Storage.loadTournaments();
    var mine = tournaments.filter(function (t) {
      return t.ownerId === u.id || Permissions.tournamentRole(u, t) === 'co-owner';
    });
    var assigned = tournaments.filter(function (t) {
      var r = Permissions.tournamentRole(u, t);
      return t.ownerId !== u.id && (r === 'co-organizer' || r === 'scorer' || r === 'viewer');
    });
    var allMatches = Storage.loadMatches();
    var scorable = allMatches.filter(function (m) {
      return m.status !== 'completed' && can('match.score', { match: m, tournament: tLike(m) });
    });
    var myStandalone = allMatches.filter(function (m) {
      return Storage.isStandalone(m) && m.standalone.ownerId === u.id;
    });
    var html = '<h1>Dashboard</h1><p class="muted">Hello, ' + esc(u.displayName) + ' (' + esc(u.username) + ')' +
      (u.role === 'admin' ? ' · <span class="badge">Admin</span>' : '') + '</p>' +
      '<div class="row"><a class="btn btn-primary" href="#/tournament/new">+ New tournament</a>' +
      '<a class="btn" href="#/match/new-standalone">+ New standalone match</a>' +
      '<a class="btn" href="#/tournaments">Browse tournaments</a></div>' +
      '<h2>Matches you can score</h2>' +
      (scorable.length ? '<div class="grid grid-2">' + scorable.map(function (m) { return matchCard(tLike(m), m); }).join('') + '</div>'
        : '<div class="empty">No matches awaiting your scoring. Matches you own or are assigned to appear here.</div>') +
      '<h2>My standalone matches</h2>' +
      (myStandalone.length ? '<div class="grid grid-2">' + myStandalone.map(function (m) { return matchCard(tLike(m), m); }).join('') + '</div>'
        : '<div class="empty">No standalone matches yet. Arrange a one-off match without a tournament.</div>') +
      '<h2>My tournaments</h2>' +
      (mine.length ? '<div class="grid grid-2">' + mine.map(tournamentCard).join('') + '</div>' : '<div class="empty">You have not created or co-own a tournament yet.</div>') +
      '<h2>Assigned to me</h2>' +
      (assigned.length ? '<div class="grid grid-2">' + assigned.map(tournamentCard).join('') + '</div>' : '<div class="empty">No tournament assignments yet.</div>') +
      '';
    app.innerHTML = html;
  }

  // Account settings (FR-AUTH-09): the change-password form lives
  // here, reached from the navbar Settings item — not the home page.
  function viewUserSettings(app) {
    var u = user();
    if (!u) {
      app.innerHTML = '<div class="empty"><h2>' + T('settings.title') + '</h2><p>' + T('settings.loginFirst') + '</p>' +
        '<p><a class="btn btn-primary" href="#/login">' + T('nav.login') + '</a></p></div>';
      return;
    }
    app.innerHTML = '<h1>' + ic('gear') + T('settings.title') + '</h1>' +
      '<div class="card"><h3>' + T('settings.account') + '</h3>' +
      '<p><strong>' + esc(u.displayName) + '</strong></p>' +
      '<p class="small muted">' + T('settings.username') + ': ' + esc(u.username) + ' · ' +
      T('settings.role') + ': ' + esc(u.role === 'admin' ? T('nav.admin') : u.role) + '</p></div>' +
      '<div class="card"><h3>' + ic('lock') + T('settings.changePassword') + '</h3><form id="pw-form"><div class="form-grid">' +
      '<div><label for="pw-cur">' + T('settings.currentPassword') + '</label>' + passwordFieldHTML('pw-cur', 'current-password') + '</div>' +
      '<div><label for="pw-new">' + T('settings.newPassword') + '</label>' + passwordFieldHTML('pw-new', 'new-password') + '</div></div>' +
      '<button class="btn btn-primary" type="submit" style="margin-top:.7rem">' + T('settings.changeBtn') + '</button></form></div>';
    wirePasswordToggles(app);
    $('#pw-form').onsubmit = async function (e) {
      e.preventDefault();
      var r = await Auth.changeOwnPassword(u, $('#pw-cur').value, $('#pw-new').value);
      if (!r.ok) return toast(r.error, 'error');
      toast(T('settings.passwordChanged')); render();
    };
  }

  // Password input with a show/hide eye toggle (FR-AUTH-09).
  function passwordFieldHTML(id, autocomplete) {
    return '<span class="pw-wrap"><input type="password" id="' + id + '" autocomplete="' + autocomplete + '" required>' +
      '<button type="button" class="pw-toggle" data-pw-toggle="' + id + '" aria-label="' + T('login.showPassword') + '" aria-pressed="false">' +
      ic('eye', { size: 18 }) + '</button></span>';
  }
  function wirePasswordToggles(root) {
    $all('[data-pw-toggle]', root).forEach(function (btn) {
      btn.onclick = function () {
        var input = document.getElementById(btn.getAttribute('data-pw-toggle'));
        if (!input) return;
        var show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.innerHTML = ic(show ? 'eyeOff' : 'eye', { size: 18 });
        btn.setAttribute('aria-label', show ? T('login.hidePassword') : T('login.showPassword'));
        btn.setAttribute('aria-pressed', show ? 'true' : 'false');
        input.focus();
      };
    });
  }

  /* ---------- Admin ---------- */
  function adminGuard(app) {
    if (!Permissions.isAdmin(user())) {
      app.innerHTML = '<div class="empty"><h2>Admin only</h2><p>Log in as an admin to use this page.</p><p><a class="btn btn-primary" href="#/login">Login</a></p></div>';
      return false;
    }
    return true;
  }
  function usersGuard(app) {
    if (!Permissions.canManageUsers(user())) {
      app.innerHTML = '<div class="empty"><h2>' + esc(T('users.guardTitle')) + '</h2><p>' + esc(T('users.guardBody')) + '</p><p><a class="btn btn-primary" href="#/login">Login</a></p></div>';
      return false;
    }
    return true;
  }
  function activityGuard(app) {
    if (!user()) {
      app.innerHTML = '<div class="empty"><h2>' + esc(T('activity.title')) + '</h2><p>' + esc(T('activity.guardBody')) + '</p><p><a class="btn btn-primary" href="#/login">Login</a></p></div>';
      return false;
    }
    return true;
  }
  function accountRoleBadge(role) {
    var icon = role === 'admin' ? 'crown' : role === 'moderator' ? 'shield' : 'users';
    var label = role === 'admin' ? T('users.roleAdmin') : role === 'moderator' ? T('users.roleModerator') : T('users.roleUser');
    return '<span class="badge badge-role-' + esc(role) + '">' + ic(icon, { size: 13 }) + ' ' + esc(label) + '</span>';
  }
  function accountRoleOptions(actor, selected) {
    return Permissions.creatableRoles(actor).map(function (r) {
      var label = r === 'admin' ? T('users.roleAdmin') : r === 'moderator' ? T('users.roleModerator') : T('users.roleUser');
      return '<option value="' + r + '"' + (r === selected ? ' selected' : '') + '>' + esc(label) + '</option>';
    }).join('');
  }
  function viewAdminUsers(app) {
    if (!usersGuard(app)) return;
    var me = user();
    var allUsers = Storage.loadUsers();
    var users = Permissions.visibleUsersFor(me, allUsers);
    var byId = {};
    allUsers.forEach(function (u) { byId[u.id] = u; });
    function creatorLabel(u) {
      if (!u.parentId) return T('users.rootAdmin');
      var p = byId[u.parentId];
      return p ? (p.displayName || p.username) : T('users.rootAdmin');
    }
    var html = '<h1>' + esc(T('users.title')) + '</h1>' +
      (Permissions.isModerator(me) ? '<p class="muted">' + esc(T('users.branchNote')) + '</p>' : '') +
      '<div class="card"><h3>' + esc(T('users.createUser')) + '</h3><form id="nu-form"><div class="form-grid">' +
      '<div><label for="nu-user">' + esc(T('users.username')) + '</label><input type="text" id="nu-user" required></div>' +
      '<div><label for="nu-name">' + esc(T('users.displayName')) + '</label><input type="text" id="nu-name"></div>' +
      '<div><label for="nu-pass">' + esc(T('users.password')) + '</label><input type="text" id="nu-pass" required></div>' +
      '<div><label for="nu-role">' + esc(T('users.role')) + '</label><select id="nu-role">' + accountRoleOptions(me, 'user') + '</select></div></div>' +
      '<button class="btn btn-primary" type="submit" style="margin-top:.7rem">' + esc(T('users.createUser')) + '</button></form></div>' +
      '<div class="card"><div class="table-wrap"><table><thead><tr><th>' + esc(T('users.roleUser')) + '</th><th>' + esc(T('users.role')) + '</th><th>' + esc(T('users.createdBy')) + '</th><th>' + esc(T('users.status')) + '</th><th>' + esc(T('users.created')) + '</th><th></th></tr></thead><tbody>';
    users.forEach(function (u) {
      var role = Permissions.normalizeAccountRole(u.role);
      var canManage = Permissions.canManageUserTarget(me, u, allUsers);
      var canDelete = Permissions.canDeleteUserTarget(me, u, allUsers);
      html += '<tr><td><strong>' + esc(u.displayName) + '</strong> <span class="muted small">(' + esc(u.username) + ')</span>' +
        (u.id === me.id ? ' <span class="badge">' + esc(T('users.you')) + '</span>' : '') + '</td>' +
        '<td>' + accountRoleBadge(role) + '</td>' +
        '<td class="small">' + esc(creatorLabel(u)) + '</td>' +
        '<td>' + (u.active ? esc(T('users.active')) : '<span style="color:var(--danger);font-weight:700">' + esc(T('users.deactivated')) + '</span>') + '</td>' +
        '<td class="small">' + fmtTime(u.createdAt) + '</td><td><div class="row">' +
        (canManage ? '<button class="btn btn-sm" data-edit-user="' + u.id + '">' + esc(T('users.edit')) + '</button>' +
          '<button class="btn btn-sm" data-reset-user="' + u.id + '">' + esc(T('users.resetPassword')) + '</button>' : '') +
        (canDelete ? '<button class="btn btn-sm btn-danger" data-del-user="' + u.id + '">' + esc(T('users.delete')) + '</button>' : '') +
        '</div></td></tr>';
    });
    html += '</tbody></table></div></div>';
    app.innerHTML = html;
    $('#nu-form').onsubmit = async function (e) {
      e.preventDefault();
      var r = await Auth.createUser(user(), { username: $('#nu-user').value, displayName: $('#nu-name').value,
        password: $('#nu-pass').value, role: $('#nu-role').value });
      if (!r.ok) return toast(r.error, 'error');
      toast(T('users.createdToast')); render();
    };
    $all('[data-edit-user]', app).forEach(function (btn) {
      btn.onclick = function () {
        var u = Auth.findUser(btn.getAttribute('data-edit-user'));
        openModal('<h3>' + esc(T('users.editTitle', { name: u.username })) + '</h3>' +
          '<label for="eu-name">' + esc(T('users.displayName')) + '</label><input type="text" id="eu-name" value="' + esc(u.displayName) + '">' +
          '<label for="eu-role">' + esc(T('users.role')) + '</label><select id="eu-role">' + accountRoleOptions(me, Permissions.normalizeAccountRole(u.role)) + '</select>' +
          '<label class="check-line" style="margin-top:.7rem"><input type="checkbox" id="eu-active"' + (u.active ? ' checked' : '') + '> ' + esc(T('users.activeLabel')) + '</label>' +
          '<div class="row" style="justify-content:flex-end;margin-top:1rem"><button class="btn" id="eu-cancel">' + esc(T('users.cancelBtn')) + '</button><button class="btn btn-primary" id="eu-ok">' + esc(T('users.saveBtn')) + '</button></div>');
        $('#eu-cancel').onclick = closeModal;
        $('#eu-ok').onclick = async function () {
          var r = await Auth.updateUser(user(), u.id, { displayName: $('#eu-name').value, role: $('#eu-role').value, active: $('#eu-active').checked });
          if (!r.ok) return toast(r.error, 'error');
          closeModal(); toast(T('users.updatedToast')); render();
        };
      };
    });
    $all('[data-reset-user]', app).forEach(function (btn) {
      btn.onclick = function () {
        var u = Auth.findUser(btn.getAttribute('data-reset-user'));
        openModal('<h3>' + esc(T('users.resetTitle', { name: u.username })) + '</h3>' +
          '<label for="rp-pass">' + esc(T('users.newPassword')) + '</label><input type="text" id="rp-pass">' +
          '<div class="row" style="justify-content:flex-end;margin-top:1rem"><button class="btn" id="rp-cancel">' + esc(T('users.cancelBtn')) + '</button><button class="btn btn-primary" id="rp-ok">' + esc(T('users.resetBtn')) + '</button></div>');
        $('#rp-cancel').onclick = closeModal;
        $('#rp-ok').onclick = async function () {
          var r = await Auth.resetPassword(user(), u.id, $('#rp-pass').value);
          if (!r.ok) return toast(r.error, 'error');
          closeModal(); toast(T('users.passwordResetToast', { name: u.username })); render();
        };
      };
    });
    $all('[data-del-user]', app).forEach(function (btn) {
      btn.onclick = function () {
        var u = Auth.findUser(btn.getAttribute('data-del-user'));
        confirmModal(T('users.deleteTitle'), T('users.deleteBody', { name: u.username }), T('users.delete'), async function () {
          var r = await Auth.deleteUser(user(), u.id);
          if (!r.ok) return toast(r.error, 'error');
          toast(T('users.deletedToast')); render();
        });
      };
    });
  }

  function viewAdminSettings(app) {
    if (!adminGuard(app)) return;
    app.innerHTML = '<h1>Global settings</h1><div class="card"><p class="small muted">These defaults apply to every tournament unless overridden at tournament or match level.</p>' +
      settingsEditorHTML('global', null, null) + '</div>';
    wireSettingsEditor(app, 'global', null, null, true);
  }

  function viewAdminActivity(app) {
    if (!activityGuard(app)) return;
    var me = user();
    var allUsers = Storage.loadUsers();
    // Server mode already scopes the feed; filtering again here
    // keeps local mode (full local log) to the same rule.
    var log = Permissions.visibleActivityFor(me, Storage.loadActivity(), allUsers).slice(0, 200);
    var scopeNote = Permissions.isAdmin(me) ? T('activity.scopeAdmin')
      : Permissions.isModerator(me) ? T('activity.scopeBranch') : T('activity.scopeOwn');
    var html = '<h1>' + esc(T('activity.title')) + '</h1><p class="muted">' + esc(scopeNote) + '</p><div class="card">';
    if (!log.length) html += '<div class="empty">' + esc(T('activity.emptyFiltered')) + '</div>';
    else {
      html += '<div class="table-wrap"><table><thead><tr><th>' + esc(T('activity.when')) + '</th><th>' + esc(T('activity.who')) + '</th><th>' + esc(T('activity.action')) + '</th><th>' + esc(T('activity.details')) + '</th></tr></thead><tbody>' +
        log.map(function (e) {
          return '<tr><td class="small">' + fmtTime(e.at) + '</td><td>' + esc(userName(e.userId)) + '</td>' +
            '<td><span class="badge">' + esc(e.action) + '</span></td><td class="small">' + esc(e.details) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    app.innerHTML = html + '</div>';
  }

  function viewAdminData(app) {
    if (!adminGuard(app)) return;
    var tournaments = Storage.loadTournaments();
    var where = Backend.isServer() ? 'on the server (shared by every device)' : 'in this browser';
    app.innerHTML = '<h1>Data — backup &amp; restore</h1>' +
      '<div class="card"><h3>Full backup</h3><p class="small muted">Downloads the full dataset (users, tournaments, matches, scores, settings, activity) as one JSON file. ' +
      'Importing replaces the whole dataset ' + where + '. The same file format works in both modes — export locally, import on the server to migrate.</p>' +
      '<div class="row"><button class="btn btn-primary" id="btn-export-all">Export full dataset JSON</button></div>' +
      '<label for="import-file" style="margin-top:1rem">Import backup JSON</label>' +
      '<input type="file" id="import-file" accept=".json,application/json">' +
      '<button class="btn btn-danger" id="btn-import" style="margin-top:.7rem">Import &amp; replace dataset</button></div>' +
      '<div class="card"><h3>Per-tournament export</h3>' +
      (tournaments.length ? tournaments.map(function (t) {
        return '<div class="row spread" style="border-bottom:1px solid var(--line);padding:.4rem 0"><span>' + esc(t.name) + '</span>' +
          '<button class="btn btn-sm" data-export-t="' + t.id + '">Export JSON</button></div>';
      }).join('') : '<div class="empty">No tournaments.</div>') + '</div>' +
      '<div class="card card-danger"><h3>Danger zone — factory reset</h3>' +
      '<p class="small muted">Erase <strong>all</strong> cricket data ' + where + ' — every user, tournament, match, and score — ' +
      'and start completely fresh with only the default admin account (<code>admin</code> / <code>admin123</code>). ' +
      'Export a full backup first if you might need this data again.</p>' +
      '<button class="btn btn-danger" id="btn-factory-reset">Reset app data…</button></div>';
    $('#btn-export-all').onclick = async function () {
      try {
        downloadJSON('cricket-backup-' + new Date().toISOString().slice(0, 10) + '.json', await Storage.exportDataset());
        Storage.logActivity(user().id, 'data.export', 'Full dataset exported');
        toast('Backup downloaded.');
      } catch (e) { toast(e.message || 'Export failed.', 'error'); }
    };
    $('#btn-import').onclick = function () {
      var file = $('#import-file').files[0];
      if (!file) return toast('Choose a backup file first.', 'error');
      var reader = new FileReader();
      reader.onload = function () {
        var data;
        try { data = JSON.parse(reader.result); } catch (e) { return toast('File is not valid JSON.', 'error'); }
        var v = Storage.validateDataset(data);
        if (!v.ok) return toast(v.error, 'error');
        confirmModal('Replace dataset?', 'Importing replaces ALL cricket data ' + where + ' (users, tournaments, matches, scores). Continue?', 'Replace dataset', async function () {
          var r = await Storage.importDataset(data);
          if (!r.ok) return toast(r.error, 'error');
          toast('Dataset imported. Please log in again.'); navigate('#/login'); render();
        });
      };
      reader.readAsText(file);
    };
    $all('[data-export-t]', app).forEach(function (btn) {
      btn.onclick = async function () {
        var t = Storage.getTournament(btn.getAttribute('data-export-t'));
        try {
          downloadJSON('tournament-' + t.id + '.json', await Storage.exportTournament(t.id));
          toast('Tournament exported.');
        } catch (e) { toast(e.message || 'Export failed.', 'error'); }
      };
    });
    $('#btn-factory-reset').onclick = function () {
      typedConfirmModal('Reset app data?',
        'This permanently deletes every user, tournament, match, and score stored ' + where + ', then reseeds a fresh app with only the admin account. You will be logged out.',
        'RESET', 'Reset everything', async function () {
          if (!can('data.reset')) return toast('Admin only.', 'error');
          var r = await Storage.factoryReset();
          if (r && !r.ok) return toast(r.error || 'Reset failed.', 'error');
          toast('App reset — fresh start. Log in as admin / admin123.');
          navigate('#/'); render();
        });
    };
  }

  /* ---------- init ---------- */
  // Server live updates: the backend polls /api/changes and reports
  // what changed. Never clobber an open modal (defer to closeModal);
  // on the scoring page, warn + reset picks when another scorer's
  // ball lands, mirroring the local cross-tab behavior.
  function handleRemoteChange(info) {
    if ($('#modal-backdrop')) { pendingRemoteRender = true; return; }
    var seg = currentRoute.segments || [];
    if (seg[0] === 'match' && seg[2] === 'score' && scoringSession) {
      var fresh = Storage.loadScore(seg[1]);
      var freshAt = fresh ? fresh.updatedAt : null;
      if (freshAt !== scoringSession.loadedUpdatedAt) {
        toast('Score updated by ' + userName(fresh && fresh.updatedBy) + ' — refreshed.', 'error');
        scoringSession.loadedUpdatedAt = freshAt;
        scoringSession.pickedBatterId = null; scoringSession.pickedBowlerId = null;
      }
    }
    render();
  }
  Backend.setHandlers({
    onRemoteChange: handleRemoteChange,
    onAuthLost: function () {
      toast('Session expired — please log in again.', 'error');
      var seg = currentRoute.segments || [];
      if (seg[0] === 'admin' || seg[0] === 'dashboard') navigate('#/login');
      render();
    },
    onModeChange: updateModeBadge
  });
  window.addEventListener('hashchange', render);
  window.addEventListener('storage', function (e) {
    // Cross-tab live updates (local mode only; server mode polls instead).
    if (Backend.isServer()) return;
    if (!e.key || e.key.indexOf('cricket_') !== 0) return;
    var seg = currentRoute.segments || [];
    var modalOpen = !!$('#modal-backdrop');
    if (modalOpen) return;
    if (seg[0] === 'match' && seg[2] === 'score') {
      // Scoring tab: warn instead of clobbering in-progress work
      var fresh = Storage.loadScore(seg[1]);
      if (fresh && scoringSession && fresh.updatedAt !== scoringSession.loadedUpdatedAt) {
        toast('Score updated in another tab by ' + userName(fresh.updatedBy) + ' — reloading.', 'error');
        scoringSession.loadedUpdatedAt = fresh.updatedAt;
        scoringSession.pickedBatterId = null; scoringSession.pickedBowlerId = null;
        render();
      }
      return;
    }
    render();
  });
  var appEl = $('#app');
  if (appEl) appEl.innerHTML = '<div class="empty">Loading…</div>';
  Backend.init().then(function () { render(); });
})();
