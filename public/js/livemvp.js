/*
 * livemvp.js — Live MVP race: who is winning Man of the Match
 * right now. The race replays the stored ball log prefix by prefix
 * through the exact MoM impact formula (js/stats.js
 * computeMatchImpact — runs, wickets, fielding, milestones,
 * strike-rate/economy bonuses), so the live leader after every ball
 * is the player who would be named Man of the Match if the match
 * ended at that moment. The winning-team +10 only joins at the
 * final result, exactly as in the stored MoM computation; the race
 * says so while the match is live, and for completed matches it
 * reports whether that bonus swung the lead.
 *
 * Pure module (no DOM): loadable in the browser (window.LiveMvp)
 * and in Node (module.exports). No new stored data, no external
 * service — everything derives from stored balls, so live and past
 * matches show the race immediately. Super-over balls never count
 * (the impact formula already excludes them).
 */
(function (global) {
  'use strict';

  var Stats = (typeof module !== 'undefined' && module.exports)
    ? require('./stats.js') : global.Stats;
  var Scoring = (typeof module !== 'undefined' && module.exports)
    ? require('./scoring.js') : global.Scoring;

  // A contender is within one wicket (25 pts) of the leader: one
  // more wicket, or a short burst of runs, can still flip the race.
  var CONTENDER_GAP = 25;
  var TOP_N = 8;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function translator(opts) {
    var t = opts && opts.t;
    return typeof t === 'function' ? t : function (key, vars) {
      var s = (EN[key] || key);
      Object.keys(vars || {}).forEach(function (k) { s = s.split('{' + k + '}').join(String(vars[k])); });
      return s;
    };
  }
  var EN = {
    'livemvp.title': 'Live MVP race',
    'livemvp.finalTitle': 'MVP race — final',
    'livemvp.leading': '{name} is winning Man of the Match right now',
    'livemvp.won': '{name} won the MVP race',
    'livemvp.pts': '{n} pts',
    'livemvp.gap': '{n} pts ahead of {name}',
    'livemvp.level': 'Level on points with {name} — the tie-break decides',
    'livemvp.needs': 'needs {n} pts to take the lead',
    'livemvp.contender': 'Still in it',
    'livemvp.batting': 'Batting', 'livemvp.bowling': 'Bowling', 'livemvp.fielding': 'Fielding',
    'livemvp.winBonus': 'Win bonus', 'livemvp.total': 'Total',
    'livemvp.player': 'Player', 'livemvp.team': 'Team', 'livemvp.behind': 'Behind',
    'livemvp.leadChanges': 'Lead changes',
    'livemvp.tookLead': '{name} took the lead at {label} ({n} pts)',
    'livemvp.noLeadChange': 'One player has led from the first ball',
    'livemvp.biggestJump': 'Biggest jump: {name} +{n} pts on ball {label}',
    'livemvp.leadingSince': 'Leading since {label} ({n} balls)',
    'livemvp.winBonusPending': 'The winning-team +10 is not added yet — it joins when the result is final, so a close race can still flip.',
    'livemvp.bonusSwung': 'The winning-team +10 swung the race at the end: {before} led on play alone, {after} finished ahead.',
    'livemvp.bonusNoSwing': 'The winning-team +10 did not change the leader.',
    'livemvp.momMatch': 'Matches the stored Man of the Match.',
    'livemvp.momOverride': 'The stored Man of the Match ({name}) differs — an organizer pick overrides the points.',
    'livemvp.empty': 'The MVP race starts with the first ball — every run, wicket and catch earns impact points toward Man of the Match.',
    'livemvp.note': 'Same points as Man of the Match: 1 per run (+1 per four, +2 per six, milestone and strike-rate bonuses), 25 per wicket (+ haul, maiden and economy bonuses), 10 per catch, stumping or run-out. Super-over balls never count.'
  };

  function isBallEvent(b) {
    if (!b) return false;
    if (Scoring && Scoring.isSwapEvent && Scoring.isSwapEvent(b)) return false;
    if (Scoring && Scoring.isRevisionEvent && Scoring.isRevisionEvent(b)) return false;
    if (Scoring && Scoring.isImpactEvent && Scoring.isImpactEvent(b)) return false;
    return true;
  }
  function isLegal(b) { return !(b.extraType === 'wide' || b.extraType === 'noball'); }
  function ballLabel(legalBefore) {
    var n = legalBefore + 1;
    return Math.floor((n - 1) / 6) + '.' + (((n - 1) % 6) + 1);
  }

  function impactRows(match, score, ctx) {
    var impact = Stats.computeMatchImpact(match, score, ctx);
    return impact.ranked || [];
  }

  /*
   * computeLiveMvp(match, score, ctx)
   * ctx like Stats.computeMatchImpact ({settings|globalSettings+
   * tournament, playerNames, teamNames}).
   * Returns { status, balls, rows, leader, runnerUp, gap,
   *   contenders, timeline, leadChanges, biggestJump, leaderSince,
   *   winBonusPending, bonusSwung, preBonusLeader, storedMomId,
   *   momMatchesLeader }.
   * rows: top TOP_N by impact total (only players with points or a
   * contribution), each {rank, playerId, name, teamId, teamName,
   * batting, bowling, fielding, bonus, total, runs, wickets,
   * behind, needsToLead, contender, share}.
   */
  function computeLiveMvp(match, score, ctx) {
    ctx = ctx || {};
    match = match || {};
    var innings = ((score && score.innings) || []).filter(function (inn) {
      return inn && !(Scoring && Scoring.isSuperOverInnings && Scoring.isSuperOverInnings(inn));
    });

    // Timeline: replay prefixes (result stripped, so the race shows
    // play alone; the final rows below use the real match).
    var raceMatch = {};
    Object.keys(match).forEach(function (k) { raceMatch[k] = match[k]; });
    raceMatch.result = null;

    var timeline = [], leadChanges = [], biggestJump = null;
    var prevTotals = {}, prevLeaderId = null, ballCount = 0;
    var prefixInnings = [];
    innings.forEach(function (inn, innIdx) {
      var legalBefore = 0;
      var balls = inn.balls || [];
      var current = {};
      Object.keys(inn).forEach(function (k) { current[k] = inn[k]; });
      current.balls = [];
      prefixInnings.push(current);
      balls.forEach(function (b) {
        current.balls.push(b);
        if (!isBallEvent(b)) return;
        ballCount++;
        var label = 'Inn ' + (innIdx + 1) + ' · ' + ballLabel(legalBefore);
        if (isLegal(b)) legalBefore++;
        var rows = impactRows(raceMatch, { innings: prefixInnings }, ctx);
        var top = rows.filter(function (r) { return r.total > 0; })[0] || null;
        var totals = {};
        rows.forEach(function (r) { totals[r.playerId] = r.total; });
        // Biggest single-ball jump by any player.
        rows.forEach(function (r) {
          var jump = r.total - (prevTotals[r.playerId] || 0);
          if (jump > 0 && (!biggestJump || jump > biggestJump.points)) {
            biggestJump = { playerId: r.playerId, name: r.name, points: jump, label: label, ballIndex: ballCount };
          }
        });
        prevTotals = totals;
        var changed = !!(top && prevLeaderId && top.playerId !== prevLeaderId);
        if (top && (changed || (!prevLeaderId && ballCount > 0 && timeline.length === 0))) {
          // first leader is recorded as a lead change only when it
          // replaces someone; the opening leader starts the race.
          if (changed) {
            leadChanges.push({ playerId: top.playerId, name: top.name, label: label,
              points: top.total, ballIndex: ballCount, previousLeaderId: prevLeaderId });
          }
        }
        timeline.push({ ballIndex: ballCount, label: label,
          leaderId: top ? top.playerId : null, leaderName: top ? top.name : null,
          leaderPoints: top ? top.total : 0, changed: changed });
        if (top) prevLeaderId = top.playerId;
      });
    });

    var finalRows = impactRows(match, score, ctx);
    var scored = finalRows.filter(function (r) { return r.total > 0; });
    var leader = scored[0] || null;
    var runnerUp = scored[1] || null;
    var gap = leader && runnerUp ? leader.total - runnerUp.total : (leader ? leader.total : 0);

    var preBonusRows = impactRows(raceMatch, score, ctx).filter(function (r) { return r.total > 0; });
    var preBonusLeader = preBonusRows[0] || null;
    var completed = match.status === 'completed' || !!(match.result && match.result.type);
    var bonusSwung = !!(completed && leader && preBonusLeader && leader.playerId !== preBonusLeader.playerId);

    var rows = scored.slice(0, TOP_N).map(function (r, i) {
      var behind = leader ? leader.total - r.total : 0;
      return { rank: i + 1, playerId: r.playerId, name: r.name, teamId: r.teamId,
        teamName: r.teamName, batting: r.batting, bowling: r.bowling, fielding: r.fielding,
        bonus: r.bonus, total: r.total, runs: r.runs || 0, wickets: r.wickets || 0,
        behind: behind, needsToLead: behind > 0 ? behind + 1 : 0,
        contender: i > 0 && behind <= CONTENDER_GAP,
        share: leader && leader.total > 0 ? r.total / leader.total : 0,
        detail: r.detail || [] };
    });

    // How long the current (play-alone) leader has held the lead.
    var leaderSince = null;
    if (timeline.length && prevLeaderId) {
      var since = timeline[timeline.length - 1];
      for (var i = timeline.length - 1; i >= 0; i--) {
        if (timeline[i].leaderId !== prevLeaderId) break;
        since = timeline[i];
      }
      leaderSince = { label: since.label, ballIndex: since.ballIndex,
        balls: ballCount - since.ballIndex + 1, playerId: prevLeaderId };
    }

    var storedMomId = (match.result && match.result.mom && match.result.mom.playerId) || null;
    return {
      status: ballCount === 0 ? 'no-balls' : (completed ? 'completed' : 'live'),
      balls: ballCount,
      rows: rows,
      leader: leader ? rows[0] : null,
      runnerUp: runnerUp ? (rows[1] || null) : null,
      gap: gap,
      contenders: rows.filter(function (r) { return r.contender; }),
      timeline: timeline,
      leadChanges: leadChanges,
      biggestJump: biggestJump,
      leaderSince: leaderSince,
      winBonusPending: !completed && ballCount > 0,
      bonusSwung: bonusSwung,
      preBonusLeader: preBonusLeader ? { playerId: preBonusLeader.playerId, name: preBonusLeader.name, total: preBonusLeader.total } : null,
      storedMomId: storedMomId,
      momMatchesLeader: !!(storedMomId && leader && storedMomId === leader.playerId)
    };
  }

  function raceLine(result, opts) {
    var T = translator(opts);
    if (!result || !result.leader) return '';
    return T(result.status === 'completed' ? 'livemvp.won' : 'livemvp.leading', { name: result.leader.name }) +
      ' · ' + T('livemvp.pts', { n: result.leader.total });
  }

  /*
   * raceHTML(result, opts) — the scorecard / scoring-page card.
   * opts: { t(key, vars), num(v), avatar(playerId, teamId)->html,
   *   teamColor(teamId)->css }.
   */
  function raceHTML(result, opts) {
    opts = opts || {};
    var T = translator(opts);
    var num = opts.num || function (v) { return String(v == null ? '' : v); };
    var avatar = opts.avatar || function () { return ''; };
    var teamColor = opts.teamColor || function () { return 'var(--brand)'; };
    var completed = result && result.status === 'completed';
    var title = T(completed ? 'livemvp.finalTitle' : 'livemvp.title');

    if (!result || result.status === 'no-balls' || !result.leader) {
      return '<div class="card livemvp"><h3>' + esc(title) + '</h3>' +
        '<p class="small muted">' + esc(T('livemvp.empty')) + '</p></div>';
    }

    var L = result.leader;
    var html = '<div class="card livemvp"><h3>' + esc(title) + '</h3>';
    html += '<div class="livemvp-hero" style="border-left:4px solid ' + esc(teamColor(L.teamId)) + '">' +
      avatar(L.playerId, L.teamId) +
      '<div><div class="livemvp-leader">' + esc(T(completed ? 'livemvp.won' : 'livemvp.leading', { name: L.name })) + '</div>' +
      '<div class="livemvp-sub">' + esc(T('livemvp.pts', { n: num(L.total) })) +
      (L.teamName ? ' · ' + esc(L.teamName) : '') +
      (result.runnerUp
        ? ' · ' + esc(result.gap > 0
          ? T('livemvp.gap', { n: num(result.gap), name: result.runnerUp.name })
          : T('livemvp.level', { name: result.runnerUp.name }))
        : '') + '</div></div></div>';

    // Proportional bars for the top contenders.
    html += '<div class="livemvp-bars" role="img" aria-label="' + esc(raceLine(result, opts)) + '">';
    result.rows.slice(0, 5).forEach(function (r) {
      html += '<div class="livemvp-bar-row"><span class="livemvp-bar-name">' + esc(r.name) + '</span>' +
        '<span class="livemvp-bar-track"><span class="livemvp-bar" style="width:' +
        Math.max(2, Math.round(r.share * 100)) + '%;background:' + esc(teamColor(r.teamId)) + '"></span></span>' +
        '<span class="livemvp-bar-pts">' + num(r.total) + '</span></div>';
    });
    html += '</div>';

    html += '<div class="table-wrap"><table><thead><tr><th class="num">#</th><th>' + esc(T('livemvp.player')) +
      '</th><th>' + esc(T('livemvp.team')) + '</th><th class="num">' + esc(T('livemvp.batting')) +
      '</th><th class="num">' + esc(T('livemvp.bowling')) + '</th><th class="num">' + esc(T('livemvp.fielding')) +
      '</th>' + (completed ? '<th class="num">' + esc(T('livemvp.winBonus')) + '</th>' : '') +
      '<th class="num">' + esc(T('livemvp.total')) + '</th><th class="num">' + esc(T('livemvp.behind')) +
      '</th></tr></thead><tbody>';
    result.rows.forEach(function (r) {
      html += '<tr' + (r.rank === 1 ? ' class="livemvp-leader-row"' : '') + '><td class="num">' + num(r.rank) +
        '</td><td>' + avatar(r.playerId, r.teamId) + esc(r.name) +
        (r.contender ? ' <span class="badge livemvp-badge">' + esc(T('livemvp.contender')) + '</span>' : '') +
        '</td><td>' + esc(r.teamName || '') + '</td><td class="num">' + num(r.batting) +
        '</td><td class="num">' + num(r.bowling) + '</td><td class="num">' + num(r.fielding) + '</td>' +
        (completed ? '<td class="num">' + num(r.bonus) + '</td>' : '') +
        '<td class="num"><strong>' + num(r.total) + '</strong></td><td class="num">' +
        (r.behind > 0 ? '−' + num(r.behind) : '—') + '</td></tr>';
    });
    html += '</tbody></table></div>';

    var notes = [];
    if (result.runnerUp && result.gap > 0) {
      notes.push(T('livemvp.needs', { n: num(result.gap + 1) }) + ' — ' + result.runnerUp.name);
    }
    if (result.leaderSince && !completed) {
      notes.push(T('livemvp.leadingSince', { label: result.leaderSince.label, n: num(result.leaderSince.balls) }));
    }
    if (result.biggestJump) {
      notes.push(T('livemvp.biggestJump', { name: result.biggestJump.name, n: num(result.biggestJump.points), label: result.biggestJump.label }));
    }
    if (notes.length) html += '<p class="small">' + notes.map(esc).join(' · ') + '</p>';

    if (result.leadChanges.length) {
      html += '<h4>' + esc(T('livemvp.leadChanges')) + '</h4><ul class="livemvp-changes">' +
        result.leadChanges.map(function (c) {
          return '<li>' + esc(T('livemvp.tookLead', { name: c.name, label: c.label, n: num(c.points) })) + '</li>';
        }).join('') + '</ul>';
    } else if (result.balls > 1) {
      html += '<p class="small muted">' + esc(T('livemvp.noLeadChange')) + '</p>';
    }

    if (result.winBonusPending) html += '<p class="small muted">' + esc(T('livemvp.winBonusPending')) + '</p>';
    if (completed && result.preBonusLeader) {
      html += '<p class="small">' + esc(result.bonusSwung
        ? T('livemvp.bonusSwung', { before: result.preBonusLeader.name, after: L.name })
        : T('livemvp.bonusNoSwing')) + '</p>';
    }
    if (completed && result.storedMomId) {
      var momName = result.storedMomId;
      result.rows.forEach(function (r) { if (r.playerId === result.storedMomId) momName = r.name; });
      html += '<p class="small muted">' + esc(result.momMatchesLeader
        ? T('livemvp.momMatch') : T('livemvp.momOverride', { name: momName })) + '</p>';
    }
    html += '<p class="small muted">' + esc(T('livemvp.note')) + '</p></div>';
    return html;
  }

  var api = { computeLiveMvp: computeLiveMvp, raceHTML: raceHTML, raceLine: raceLine,
    CONTENDER_GAP: CONTENDER_GAP, TOP_N: TOP_N, EN: EN };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.LiveMvp = api;
})(typeof window !== 'undefined' ? window : this);
