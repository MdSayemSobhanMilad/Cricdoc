/*
 * bowlingspells.js — Bowling spell & phase analysis (FR-STA-23…25).
 *
 * Pure module (no DOM): loadable in the browser
 * (window.BowlingSpells) and in Node (module.exports), following
 * the partnerships.js / milestones.js pattern. Everything derives
 * from the replayed ball events — no new stored data — so existing
 * matches get spell and phase analysis immediately.
 *
 * SPELLS. A bowler cannot bowl consecutive overs, so a spell is a
 * run of that bowler's overs at alternate ends: overs 1, 3 and 5
 * by the same bowler are one spell. The spell ends when the bowler
 * misses at least two overs in a row (their next over is more
 * than two over-numbers later), and a later return starts a new
 * spell. Per-spell figures are overs–maidens–runs–wickets with
 * economy and dot-ball percentage; spell figures for a bowler sum
 * exactly to their bowling-card figures.
 *
 * PHASES. The innings is split into Powerplay / Middle / Death
 * proportionally to its overs quota: the first 30% of overs are
 * the powerplay and the last 25% are the death overs (a 20-over
 * innings gives overs 1–6, 7–15, 16–20; a 10-over innings gives
 * 1–3, 4–7, 8–10). Proportional phases scale to the short
 * formats CricMan tournaments use, where fixed T20/ODI phase
 * boundaries would not fit. The quota is the innings' effective
 * overs limit (a rain revision's revised limit counts, via the
 * replayed state); an unlimited-overs innings phases by the
 * overs bowled so far. A ball belongs to the phase of its over
 * number (wides/no-balls belong to the over in progress).
 *
 * Run accounting mirrors scoring.js exactly: bowler runs are
 * bat runs + penalties + wides + overthrow runs (byes/leg-byes
 * never count against the bowler); wickets credit the bowler
 * only for bowled/caught/lbw/stumped/hitwicket (run-outs and
 * retired hurt never do); a maiden is a completed over with no
 * bowler runs (byes/leg-byes do not break it); a dot ball is a
 * legal delivery with no runs scored. Super-over innings are
 * excluded from the tournament aggregation, like all other stats.
 */
(function (global) {
  'use strict';

  var Scoring = (typeof module !== 'undefined' && module.exports)
    ? require('./scoring.js') : global.Scoring;
  var Settings = (typeof module !== 'undefined' && module.exports)
    ? require('./settings.js') : global.Settings;

  var BOWLER_WICKET_TYPES = { bowled: 1, caught: 1, lbw: 1, stumped: 1, hitwicket: 1 };
  var PHASE_DEFS = [
    { id: 'powerplay', label: 'Powerplay' },
    { id: 'middle', label: 'Middle' },
    { id: 'death', label: 'Death' }
  ];
  var PHASE_NOTE = 'Phases scale with the overs quota: the first 30% of overs are the ' +
    'powerplay and the last 25% are the death overs. A spell is a bowler\u2019s run of ' +
    'overs at alternate ends (overs 1, 3, 5 are one spell); returning after missing ' +
    'two or more overs starts a new spell.';

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function nameOf(names, id) { return (names && names[id]) || id || '—'; }
  function oversString(legalBalls) {
    return Scoring ? Scoring.oversString(legalBalls)
      : Math.floor(legalBalls / 6) + '.' + (legalBalls % 6);
  }
  function fmt2(n) { return n == null ? '—' : Number(n).toFixed(2); }
  function fmt1(n) { return n == null ? '—' : Number(n).toFixed(1); }
  function economyOf(runs, legalBalls) {
    return legalBalls > 0 ? runs / (legalBalls / 6) : null;
  }
  function figuresText(f) {
    // Figures read overs-maidens-runs-wickets with whole overs
    // trimmed (3-1-15-2, not 3.0-1-15-2); partial overs keep
    // the balls digit (1.3-0-10-1).
    var ov = f.legalBalls % 6 === 0 ? String(f.legalBalls / 6) : oversString(f.legalBalls);
    return ov + '-' + f.maidens + '-' + f.runs + '-' + f.wickets;
  }
  function ordinal(n) {
    var s = ['th', 'st', 'nd', 'rd'], v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }

  /* ---------------- phases ---------------- */

  /*
   * phasesFor(quotaOvers, legalBallsBowled) -> { totalOvers, basis,
   *   phases: [{id, label, fromOver, toOver, overs}] }
   * quotaOvers: the innings overs limit (null/Infinity = unlimited,
   * phased by overs bowled). Empty phases are omitted.
   */
  function phasesFor(quotaOvers, legalBallsBowled) {
    var quota = Number(quotaOvers);
    var basis, total;
    if (isFinite(quota) && quota > 0) {
      basis = 'quota'; total = Math.floor(quota);
    } else {
      basis = 'overs-bowled';
      total = Math.ceil((legalBallsBowled || 0) / 6);
    }
    var phases = [];
    if (total > 0) {
      var pp = Math.max(1, Math.round(total * 0.30));
      if (pp > total) pp = total;
      var death = Math.max(1, Math.round(total * 0.25));
      if (pp + death > total) death = total - pp;
      var ranges = {
        powerplay: [1, pp],
        middle: [pp + 1, total - death],
        death: [total - death + 1, total]
      };
      PHASE_DEFS.forEach(function (def) {
        var r = ranges[def.id];
        if (r[1] >= r[0]) {
          phases.push({ id: def.id, label: def.label, fromOver: r[0], toOver: r[1], overs: r[1] - r[0] + 1 });
        }
      });
    }
    return { totalOvers: total, basis: basis, phases: phases };
  }

  function phaseForOver(overNumber, phaseInfo) {
    var phases = (phaseInfo && phaseInfo.phases) || [];
    if (!phases.length || !(overNumber >= 1)) return null;
    for (var i = 0; i < phases.length; i++) {
      if (overNumber >= phases[i].fromOver && overNumber <= phases[i].toOver) return phases[i];
    }
    return overNumber < phases[0].fromOver ? phases[0] : phases[phases.length - 1];
  }

  function phaseLabel(phase) {
    if (!phase) return '—';
    return phase.fromOver === phase.toOver
      ? phase.label + ' (over ' + phase.fromOver + ')'
      : phase.label + ' (overs ' + phase.fromOver + '–' + phase.toOver + ')';
  }

  /* ---------------- per-ball accounting (mirrors scoring.js) ---------------- */

  function totalRunsOf(b, settings) {
    if (b.computed && typeof b.computed.totalRuns === 'number') return b.computed.totalRuns;
    var bat = b.batRuns || 0, extra = b.extraRuns || 0;
    switch (b.extraType || null) {
      case 'wide': return (settings.widePenaltyRuns == null ? 1 : settings.widePenaltyRuns) + extra;
      case 'noball': return (settings.noBallPenaltyRuns == null ? 1 : settings.noBallPenaltyRuns) + bat + extra;
      case 'bye': case 'legbye': return extra;
      case 'overthrow': return bat + extra;
      default: return bat;
    }
  }
  function bowlerRunsOf(b, settings) {
    var total = totalRunsOf(b, settings);
    switch (b.extraType || null) {
      case 'bye': case 'legbye': return 0;
      case 'noball':
        var pen = (b.computed && typeof b.computed.penalty === 'number')
          ? b.computed.penalty
          : (settings.noBallPenaltyRuns == null ? 1 : settings.noBallPenaltyRuns);
        return pen + (b.batRuns || 0);
      default: return total; // normal, wide, overthrow
    }
  }
  function isLegalOf(b) {
    if (b.computed && typeof b.computed.isLegal === 'boolean') return b.computed.isLegal;
    return !(b.extraType === 'wide' || b.extraType === 'noball');
  }
  function isBowlerWicket(b) {
    return !!(b.wicket && BOWLER_WICKET_TYPES[b.wicket.type]);
  }
  function isWicketFallen(b) {
    return !!(b.wicket && b.wicket.type !== 'retiredhurt');
  }

  function newFigures() {
    return { legalBalls: 0, maidens: 0, runs: 0, wickets: 0, dots: 0,
      wides: 0, noballs: 0, fours: 0, sixes: 0 };
  }
  function addFigures(dst, src) {
    dst.legalBalls += src.legalBalls; dst.maidens += src.maidens;
    dst.runs += src.runs; dst.wickets += src.wickets; dst.dots += src.dots;
    dst.wides += src.wides; dst.noballs += src.noballs;
    dst.fours += src.fours; dst.sixes += src.sixes;
    return dst;
  }
  function finishFigures(f) {
    f.overs = oversString(f.legalBalls);
    f.economy = economyOf(f.runs, f.legalBalls);
    f.average = f.wickets > 0 ? f.runs / f.wickets : null;
    f.strikeRate = f.wickets > 0 ? f.legalBalls / f.wickets : null;
    f.dotPct = f.legalBalls > 0 ? (f.dots * 100 / f.legalBalls) : null;
    f.figures = figuresText(f);
    return f;
  }

  /*
   * analyseInnings(state, playerNames) -> {
   *   quotaOvers, totalOvers, basis, phaseNote,
   *   phases: [{id,label,fromOver,toOver,overs, legalBalls,
   *     oversBowled, runs (team), bowlerRuns, wickets (fallen),
   *     bowlerWickets, runRate, economy, bowled (any ball yet)}],
   *   overs: [{overNumber, bowlerId, name, phaseId, legalBalls,
   *     bowlerRuns, teamRuns, wickets, wicketsFallen, maiden,
   *     complete}],
   *   spells: [{playerId, name, spellIndex, fromOver, toOver,
   *     overNumbers, phases:[ids], inProgress, ...figures}],
   *   bowlers: [{playerId, name, spellCount, spells, bestSpell,
   *     phases:{powerplay,middle,death} (figures or null),
   *     ...figures}]  // in first-bowled order, like the bowling card
   * }
   * state is a replayed innings state (Scoring.replay). An innings
   * with no balls returns empty overs/spells/bowlers.
   */
  function analyseInnings(state, playerNames) {
    var names = playerNames || (state && state.config && state.config.playerNames) || {};
    var settings = (state && state.settings) || {};
    var fourVal = settings.boundaryFourRuns == null ? 4 : settings.boundaryFourRuns;
    var sixVal = settings.boundarySixRuns == null ? 6 : settings.boundarySixRuns;
    var balls = ((state && state.balls) || []).filter(function (b) {
      return b && b.type !== 'swap' && b.type !== 'revision' && b.type !== 'impact';
    });

    var quota = null;
    if (state && Scoring) {
      var lim = Scoring.oversLimitOf(state);
      quota = (lim != null && isFinite(lim)) ? lim : null;
    }
    var totalLegal = balls.reduce(function (n, b) { return n + (isLegalOf(b) ? 1 : 0); }, 0);
    var phaseInfo = phasesFor(quota, totalLegal);

    // Walk the balls once: per-over segments + phase aggregates.
    var overMap = {}; // overNumber -> {overNumber, segments:{bowlerId:fig}, teamRuns, wicketsFallen, legalBalls}
    var phaseAgg = {};
    phaseInfo.phases.forEach(function (p) {
      phaseAgg[p.id] = { legalBalls: 0, runs: 0, bowlerRuns: 0, wickets: 0, bowlerWickets: 0, balls: 0 };
    });
    var bowlerOrder = [];
    var legalBefore = 0;
    balls.forEach(function (b) {
      var overNumber = Math.floor(legalBefore / 6) + 1;
      var isLegal = isLegalOf(b);
      var total = totalRunsOf(b, settings);
      var bRuns = bowlerRunsOf(b, settings);
      var bw = isBowlerWicket(b) ? 1 : 0;
      var wf = isWicketFallen(b) ? 1 : 0;
      var pid = b.bowlerId || null;
      if (pid && bowlerOrder.indexOf(pid) === -1) bowlerOrder.push(pid);

      var ov = overMap[overNumber];
      if (!ov) {
        ov = overMap[overNumber] = { overNumber: overNumber, segments: {}, segOrder: [],
          teamRuns: 0, wicketsFallen: 0, legalBalls: 0 };
      }
      ov.teamRuns += total; ov.wicketsFallen += wf;
      if (isLegal) ov.legalBalls++;
      if (pid) {
        var seg = ov.segments[pid];
        if (!seg) { seg = ov.segments[pid] = newFigures(); ov.segOrder.push(pid); }
        if (isLegal) seg.legalBalls++;
        seg.runs += bRuns; seg.wickets += bw;
        if (isLegal && total === 0) seg.dots++;
        if (b.extraType === 'wide') seg.wides++;
        if (b.extraType === 'noball') seg.noballs++;
        if ((b.batRuns || 0) === fourVal && (b.extraType == null || b.extraType === 'noball')) seg.fours++;
        if ((b.batRuns || 0) === sixVal && (b.extraType == null || b.extraType === 'noball')) seg.sixes++;
      }

      var phase = phaseForOver(overNumber, phaseInfo);
      if (phase && phaseAgg[phase.id]) {
        var pa = phaseAgg[phase.id];
        pa.balls++; pa.runs += total; pa.bowlerRuns += bRuns;
        pa.wickets += wf; pa.bowlerWickets += bw;
        if (isLegal) pa.legalBalls++;
      }
      if (isLegal) legalBefore++;
    });

    // Overs list (one row per bowler segment; normally one per over).
    var overs = [];
    Object.keys(overMap).map(Number).sort(function (a, b) { return a - b; }).forEach(function (n) {
      var ov = overMap[n];
      var phase = phaseForOver(n, phaseInfo);
      var complete = ov.legalBalls >= 6;
      ov.segOrder.forEach(function (pid) {
        var seg = ov.segments[pid];
        var maiden = complete && ov.segOrder.length === 1 && seg.runs === 0;
        if (maiden) seg.maidens = 1;
        overs.push({
          overNumber: n, bowlerId: pid, name: nameOf(names, pid),
          phaseId: phase ? phase.id : null,
          legalBalls: seg.legalBalls, overs: oversString(seg.legalBalls),
          bowlerRuns: seg.runs, teamRuns: ov.teamRuns,
          wickets: seg.wickets, wicketsFallen: ov.wicketsFallen,
          dots: seg.dots, maiden: maiden, complete: complete,
          _figures: seg
        });
      });
    });

    // Spells: group each bowler's overs; a gap of 2+ missed overs
    // (next over more than 2 numbers later) starts a new spell.
    var lastOverNumber = overs.length ? overs[overs.length - 1].overNumber : 0;
    var inningsLive = !(state && state.inningsEnded);
    var spells = [];
    var bowlers = [];
    bowlerOrder.forEach(function (pid) {
      var myOvers = overs.filter(function (o) { return o.bowlerId === pid; });
      var mySpells = [];
      var current = null;
      myOvers.forEach(function (o) {
        if (!current || o.overNumber - current.toOver > 2) {
          current = {
            playerId: pid, name: nameOf(names, pid),
            spellIndex: mySpells.length + 1,
            fromOver: o.overNumber, toOver: o.overNumber,
            overNumbers: [], phases: [], inProgress: false
          };
          Object.assign(current, newFigures());
          mySpells.push(current);
        }
        current.toOver = o.overNumber;
        current.overNumbers.push(o.overNumber);
        if (o.phaseId && current.phases.indexOf(o.phaseId) === -1) current.phases.push(o.phaseId);
        addFigures(current, o._figures);
      });
      mySpells.forEach(function (sp) {
        finishFigures(sp);
        sp.inProgress = inningsLive && sp.toOver === lastOverNumber;
        spells.push(sp);
      });

      var total = newFigures();
      var phases = { powerplay: null, middle: null, death: null };
      myOvers.forEach(function (o) {
        addFigures(total, o._figures);
        if (o.phaseId) {
          if (!phases[o.phaseId]) phases[o.phaseId] = newFigures();
          addFigures(phases[o.phaseId], o._figures);
        }
      });
      Object.keys(phases).forEach(function (k) { if (phases[k]) finishFigures(phases[k]); });
      finishFigures(total);
      var best = null;
      mySpells.forEach(function (sp) { if (!best || compareSpells(sp, best) < 0) best = sp; });
      var bowler = {
        playerId: pid, name: nameOf(names, pid),
        spellCount: mySpells.length, spells: mySpells, bestSpell: best,
        phases: phases
      };
      Object.assign(bowler, total);
      bowlers.push(bowler);
    });
    spells.sort(function (a, b) {
      return a.fromOver - b.fromOver || a.toOver - b.toOver ||
        String(a.name).localeCompare(String(b.name));
    });
    overs.forEach(function (o) { delete o._figures; });

    var phasesOut = phaseInfo.phases.map(function (p) {
      var pa = phaseAgg[p.id];
      return {
        id: p.id, label: p.label, fromOver: p.fromOver, toOver: p.toOver, overs: p.overs,
        legalBalls: pa.legalBalls, oversBowled: oversString(pa.legalBalls),
        runs: pa.runs, bowlerRuns: pa.bowlerRuns,
        wickets: pa.wickets, bowlerWickets: pa.bowlerWickets,
        runRate: economyOf(pa.runs, pa.legalBalls),
        economy: economyOf(pa.bowlerRuns, pa.legalBalls),
        bowled: pa.balls > 0
      };
    });

    return {
      quotaOvers: quota, totalOvers: phaseInfo.totalOvers, basis: phaseInfo.basis,
      phaseNote: PHASE_NOTE, phases: phasesOut,
      overs: overs, spells: spells, bowlers: bowlers,
      ballsBowled: balls.length
    };
  }

  // Spell ranking: more wickets, then fewer runs, then more overs
  // bowled (sustained), then earlier spell start.
  function compareSpells(a, b) {
    if (b.wickets !== a.wickets) return b.wickets - a.wickets;
    if (a.runs !== b.runs) return a.runs - b.runs;
    if (b.legalBalls !== a.legalBalls) return b.legalBalls - a.legalBalls;
    return (a.fromOver || 0) - (b.fromOver || 0);
  }

  /* ---------------- tournament aggregation ---------------- */

  function effectiveSettings(match, ctx) {
    ctx = ctx || {};
    if (ctx.settings) return ctx.settings;
    if (Settings) return Settings.effective(ctx.globalSettings || null, ctx.tournament || null, match || null);
    return {};
  }
  function inningsState(innMeta, settings, playerNames) {
    var state = Scoring.replay(Scoring.configForInnings(innMeta, settings, playerNames || {}), innMeta.balls || []);
    if (innMeta.endedManually) {
      state.inningsEnded = true; state.endReason = 'declared';
      state.pendingBatterEnd = null; state.pendingBowler = false;
    }
    return state;
  }

  /*
   * tournamentBowlingAnalysis(tournament, matches, scoresByMatchId, ctx)
   * ctx: { globalSettings | settings, spellLimit (default 5),
   *   phaseMinBalls (default 12) }. Covers every match with a score
   * (live included, live spells flagged inProgress), regulation
   * innings only. Bowlers aggregate by player id within the
   * tournament (like the Stats bowling table).
   * Returns { bowlers, phaseLeaders: {powerplay|middle|death:
   *   {mostWickets, bestEconomy} | null}, bestSpells, spellCount,
   *   matchesCounted, inningsCounted }.
   */
  function tournamentBowlingAnalysis(tournament, matches, scoresByMatchId, ctx) {
    ctx = ctx || {};
    tournament = tournament || {};
    var playerNames = {}, teamNames = {}, playerTeam = {};
    (tournament.players || []).forEach(function (p) { playerNames[p.id] = p.name; playerTeam[p.id] = p.teamId; });
    (tournament.teams || []).forEach(function (t) { teamNames[t.id] = t.name; });
    var spellLimit = ctx.spellLimit == null ? 5 : ctx.spellLimit;
    var phaseMinBalls = ctx.phaseMinBalls == null ? 12 : ctx.phaseMinBalls;

    var byBowler = {};
    var allSpells = [];
    var matchesCounted = 0, inningsCounted = 0;

    function bowlerRec(pid, teamId) {
      var r = byBowler[pid];
      if (!r) {
        r = byBowler[pid] = {
          playerId: pid, name: nameOf(playerNames, pid),
          teamId: teamId || playerTeam[pid] || null,
          mat: 0, inns: 0, spellCount: 0,
          phases: { powerplay: null, middle: null, death: null },
          bestSpell: null, _matches: {}
        };
        Object.assign(r, newFigures());
      }
      if (!r.teamId && teamId) r.teamId = teamId;
      return r;
    }

    (matches || []).forEach(function (m) {
      var score = (scoresByMatchId || {})[m.id] || null;
      if (!score || !score.innings) return;
      matchesCounted++;
      var settings = effectiveSettings(m, {
        globalSettings: ctx.globalSettings, tournament: tournament, settings: ctx.settings
      });
      score.innings.forEach(function (inn) {
        if (Scoring.isSuperOverInnings(inn)) return;
        var st = inningsState(inn, settings, playerNames);
        var analysis = analyseInnings(st, playerNames);
        if (!analysis.ballsBowled) return;
        inningsCounted++;
        var oppId = inn.bowlingTeamId === m.teamAId ? m.teamBId
          : (inn.bowlingTeamId === m.teamBId ? m.teamAId : inn.battingTeamId);
        analysis.bowlers.forEach(function (b) {
          var r = bowlerRec(b.playerId, inn.bowlingTeamId);
          if (!r._matches[m.id]) { r._matches[m.id] = 1; r.mat++; }
          r.inns++;
          addFigures(r, b);
          PHASE_DEFS.forEach(function (def) {
            var pf = b.phases[def.id];
            if (!pf) return;
            if (!r.phases[def.id]) r.phases[def.id] = newFigures();
            addFigures(r.phases[def.id], pf);
          });
        });
        analysis.spells.forEach(function (sp) {
          var r = bowlerRec(sp.playerId, inn.bowlingTeamId);
          r.spellCount++;
          var entry = {
            playerId: sp.playerId, name: sp.name,
            teamId: inn.bowlingTeamId, teamName: teamNames[inn.bowlingTeamId] || inn.bowlingTeamId,
            opponentName: oppId ? (teamNames[oppId] || oppId) : null,
            spellIndex: sp.spellIndex, fromOver: sp.fromOver, toOver: sp.toOver,
            overNumbers: sp.overNumbers.slice(), phases: sp.phases.slice(),
            legalBalls: sp.legalBalls, overs: sp.overs, maidens: sp.maidens,
            runs: sp.runs, wickets: sp.wickets, economy: sp.economy,
            dots: sp.dots, dotPct: sp.dotPct, figures: sp.figures,
            inProgress: sp.inProgress, matchId: m.id, date: m.date || ''
          };
          allSpells.push(entry);
          if (!r.bestSpell || compareSpells(entry, r.bestSpell) < 0) r.bestSpell = entry;
        });
      });
    });

    var bowlers = Object.keys(byBowler).map(function (pid) {
      var r = byBowler[pid];
      delete r._matches;
      PHASE_DEFS.forEach(function (def) { if (r.phases[def.id]) finishFigures(r.phases[def.id]); });
      finishFigures(r);
      r.teamName = r.teamId ? (teamNames[r.teamId] || r.teamId) : null;
      return r;
    }).sort(function (a, b) {
      if (b.wickets !== a.wickets) return b.wickets - a.wickets;
      var ea = a.economy == null ? 1e9 : a.economy, eb = b.economy == null ? 1e9 : b.economy;
      if (ea !== eb) return ea - eb;
      return String(a.name).localeCompare(String(b.name));
    });

    var phaseLeaders = {};
    PHASE_DEFS.forEach(function (def) {
      var withPhase = bowlers.filter(function (r) { return r.phases[def.id]; });
      if (!withPhase.length) { phaseLeaders[def.id] = null; return; }
      var mostWickets = withPhase.slice().sort(function (a, b) {
        var pa = a.phases[def.id], pb = b.phases[def.id];
        if (pb.wickets !== pa.wickets) return pb.wickets - pa.wickets;
        if (pa.runs !== pb.runs) return pa.runs - pb.runs;
        return String(a.name).localeCompare(String(b.name));
      })[0];
      var qualified = withPhase.filter(function (r) { return r.phases[def.id].legalBalls >= phaseMinBalls; });
      var bestEconomy = qualified.length ? qualified.slice().sort(function (a, b) {
        var pa = a.phases[def.id], pb = b.phases[def.id];
        if (pa.economy !== pb.economy) return pa.economy - pb.economy;
        if (pb.wickets !== pa.wickets) return pb.wickets - pa.wickets;
        return String(a.name).localeCompare(String(b.name));
      })[0] : null;
      phaseLeaders[def.id] = {
        mostWickets: mostWickets.phases[def.id].wickets > 0
          ? { playerId: mostWickets.playerId, name: mostWickets.name, teamName: mostWickets.teamName, figures: mostWickets.phases[def.id] }
          : null,
        bestEconomy: bestEconomy
          ? { playerId: bestEconomy.playerId, name: bestEconomy.name, teamName: bestEconomy.teamName, figures: bestEconomy.phases[def.id] }
          : null
      };
    });

    var bestSpells = allSpells
      .filter(function (s) { return s.legalBalls >= 6; })
      .sort(function (a, b) {
        var c = compareSpells(a, b);
        if (c) return c;
        var d = String(a.date || '').localeCompare(String(b.date || ''));
        if (d) return d;
        return String(a.matchId).localeCompare(String(b.matchId));
      })
      .slice(0, spellLimit);

    return {
      bowlers: bowlers, phaseLeaders: phaseLeaders, bestSpells: bestSpells,
      spellCount: allSpells.length, matchesCounted: matchesCounted,
      inningsCounted: inningsCounted, phaseMinBalls: phaseMinBalls,
      phaseNote: PHASE_NOTE
    };
  }

  /* ---------------- HTML ---------------- */

  function phaseCell(f) {
    if (!f) return '—';
    return '<strong>' + f.figures + '</strong> <span class="muted">(' + fmt2(f.economy) + ')</span>';
  }
  function spellRange(sp) {
    return sp.fromOver === sp.toOver ? 'Over ' + sp.fromOver : 'Overs ' + sp.fromOver + '–' + sp.toOver;
  }

  /*
   * inningsHTML(state, playerNames) — the scorecard section:
   * phase summary, spell table and per-bowler phase split.
   * '' before the first ball, so new innings render as before.
   */
  function inningsHTML(state, playerNames) {
    var a = analyseInnings(state, playerNames);
    if (!a.ballsBowled || !a.bowlers.length) return '';
    var html = '';

    html += '<h4>Phases</h4><div class="table-wrap"><table><thead><tr><th>Phase</th>' +
      '<th class="num">Overs</th><th class="num">Runs</th><th class="num">Wkts</th><th class="num">RR</th></tr></thead><tbody>' +
      a.phases.map(function (p) {
        return '<tr><td>' + esc(phaseLabel(p)) + '</td>' +
          '<td class="num">' + (p.bowled ? p.oversBowled : '—') + '</td>' +
          '<td class="num">' + (p.bowled ? '<strong>' + p.runs + '</strong>' : '—') + '</td>' +
          '<td class="num">' + (p.bowled ? p.wickets : '—') + '</td>' +
          '<td class="num">' + fmt2(p.runRate) + '</td></tr>';
      }).join('') + '</tbody></table></div>';

    html += '<h4>Spells</h4><div class="table-wrap"><table><thead><tr><th>Bowler</th><th>Spell</th>' +
      '<th class="num">O</th><th class="num">M</th><th class="num">R</th><th class="num">W</th>' +
      '<th class="num">Econ</th><th class="num">Dots</th></tr></thead><tbody>' +
      a.spells.map(function (sp) {
        var best = a.bowlers.filter(function (b) { return b.playerId === sp.playerId; })[0];
        var isBest = best && best.bestSpell === sp && sp.wickets > 0;
        return '<tr' + (isBest ? ' class="spell-best"' : '') + '><td>' + esc(sp.name) +
          (sp.inProgress ? ' <span class="badge">bowling</span>' : '') + '</td>' +
          '<td>' + ordinal(sp.spellIndex) + ' · ' + spellRange(sp) + '</td>' +
          '<td class="num">' + sp.overs + '</td><td class="num">' + sp.maidens + '</td>' +
          '<td class="num">' + sp.runs + '</td><td class="num"><strong>' + sp.wickets + '</strong></td>' +
          '<td class="num">' + fmt2(sp.economy) + '</td>' +
          '<td class="num">' + sp.dots + (sp.dotPct != null ? ' (' + fmt1(sp.dotPct) + '%)' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>';

    html += '<h4>Bowlers by phase</h4><div class="table-wrap"><table><thead><tr><th>Bowler</th>' +
      a.phases.map(function (p) { return '<th class="num">' + esc(p.label) + '</th>'; }).join('') +
      '<th class="num">Overall</th></tr></thead><tbody>' +
      a.bowlers.map(function (b) {
        return '<tr><td>' + esc(b.name) + '</td>' +
          a.phases.map(function (p) { return '<td class="num">' + phaseCell(b.phases[p.id]) + '</td>'; }).join('') +
          '<td class="num">' + phaseCell(b) + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<p class="small muted">Figures read overs–maidens–runs–wickets, with economy in brackets. ' +
      esc(PHASE_NOTE) + (a.basis === 'overs-bowled'
        ? ' This innings has no overs quota, so phases follow the overs bowled so far.'
        : '') + '</p>';
    return html;
  }

  /*
   * tournamentHTML(result, opts) — Stats-tab content: phase
   * leaders, per-bowler phase splits and the best spells.
   * opts: { titleFor(matchId), linkFor(playerId, name) }.
   * '' when no bowling yet.
   */
  function tournamentHTML(result, opts) {
    opts = opts || {};
    var bowlers = (result && result.bowlers) || [];
    if (!bowlers.length) return '';
    var titleFor = opts.titleFor || function () { return 'Match'; };
    var linkFor = opts.linkFor || function (pid, name) { return esc(name); };
    function matchLink(e) {
      return '<a href="#/match/' + esc(e.matchId) + '">' + esc(titleFor(e.matchId)) + '</a>';
    }

    var html = '<h4>Phase leaders</h4><div class="table-wrap"><table><thead><tr><th>Phase</th>' +
      '<th>Most wickets</th><th>Best economy</th></tr></thead><tbody>' +
      PHASE_DEFS.map(function (def) {
        var lead = result.phaseLeaders[def.id];
        function cell(entry, kind) {
          if (!entry) return '—';
          var f = entry.figures;
          var detail = kind === 'wkts'
            ? f.wickets + ' wkts · ' + f.figures
            : fmt2(f.economy) + ' · ' + f.figures;
          return linkFor(entry.playerId, entry.name) + ' <span class="muted">(' + esc(detail) + ')</span>';
        }
        return '<tr><td><strong>' + def.label + '</strong></td>' +
          '<td>' + cell(lead && lead.mostWickets, 'wkts') + '</td>' +
          '<td>' + cell(lead && lead.bestEconomy, 'econ') + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<p class="small muted">Best economy needs at least ' + oversString(result.phaseMinBalls) +
      ' overs bowled in the phase.</p>';

    html += '<h4>Bowlers by phase</h4><div class="table-wrap"><table><thead><tr><th>Bowler</th><th>Team</th>' +
      PHASE_DEFS.map(function (def) { return '<th class="num">' + def.label + '</th>'; }).join('') +
      '<th class="num">Overall</th><th class="num">Spells</th></tr></thead><tbody>' +
      bowlers.map(function (b) {
        return '<tr><td>' + linkFor(b.playerId, b.name) + '</td><td>' + esc(b.teamName || '—') + '</td>' +
          PHASE_DEFS.map(function (def) { return '<td class="num">' + phaseCell(b.phases[def.id]) + '</td>'; }).join('') +
          '<td class="num">' + phaseCell(b) + '</td>' +
          '<td class="num">' + b.spellCount + '</td></tr>';
      }).join('') + '</tbody></table></div>';

    if (result.bestSpells && result.bestSpells.length) {
      html += '<h4>Best spells</h4><div class="table-wrap"><table><thead><tr><th class="num">#</th><th>Bowler</th>' +
        '<th>Spell</th><th class="num">Figures</th><th class="num">Econ</th><th>Match</th><th>Date</th></tr></thead><tbody>' +
        result.bestSpells.map(function (s, i) {
          return '<tr><td class="num">' + (i + 1) + '</td>' +
            '<td>' + linkFor(s.playerId, s.name) + (s.inProgress ? ' <span class="badge">live</span>' : '') + '</td>' +
            '<td>' + ordinal(s.spellIndex) + ' spell · ' + spellRange(s) + '</td>' +
            '<td class="num"><strong>' + s.figures + '</strong></td>' +
            '<td class="num">' + fmt2(s.economy) + '</td>' +
            '<td>' + matchLink(s) + '</td><td>' + esc(s.date || '—') + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
        '<p class="small muted">Spells of at least one over, ranked by wickets, then fewer runs, then more overs. ' +
        'Live spells are included and marked.</p>';
    }
    html += '<p class="small muted">Figures read overs–maidens–runs–wickets, with economy in brackets. ' +
      esc(PHASE_NOTE) + ' Super-over bowling never counts.</p>';
    return html;
  }

  var api = {
    PHASE_DEFS: PHASE_DEFS, PHASE_NOTE: PHASE_NOTE,
    phasesFor: phasesFor, phaseForOver: phaseForOver, phaseLabel: phaseLabel,
    analyseInnings: analyseInnings, compareSpells: compareSpells,
    tournamentBowlingAnalysis: tournamentBowlingAnalysis,
    inningsHTML: inningsHTML, tournamentHTML: tournamentHTML,
    figuresText: figuresText, economyOf: economyOf, ordinal: ordinal
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.BowlingSpells = api;
})(typeof window !== 'undefined' ? window : globalThis);
