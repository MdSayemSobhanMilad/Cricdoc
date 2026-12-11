/*
 * playercompare.js — Player comparison: two players side by side
 * across their whole careers (batting / bowling / fielding / impact)
 * with the better value highlighted per row, a "who leads" summary,
 * and the head-to-head matchup between them (balls, runs and
 * wickets each way when one bowled to the other).
 *
 * Pure module (no DOM): loadable in the browser
 * (window.PlayerCompare) and in Node (module.exports). Everything is
 * local computation over stored data — no new stored data, no
 * external API. Career aggregates come from js/career.js (never
 * recomputed here), MVP points from js/mvp.js conventions, and the
 * matchup from replaying stored ball events through
 * Scoring.replay(), exactly like js/stats.js and js/career.js.
 *
 * PLAYER IDENTITY
 * The same rule as js/career.js: a player is keyed by normalized
 * name (trimmed, inner whitespace collapsed, case folded), so
 * "Karim", " karim " and "KARIM" compare as one career across
 * tournaments and standalone matches. A player id absent from its
 * tournament's player pool (orphan data) keeps its source-scoped
 * orphan key and never merges with a name career. Scope is whatever
 * sources the caller passes — the app passes only tournaments the
 * viewer can see plus standalone matches, so private tournaments
 * never leak into a comparison.
 *
 * BETTER-SIDE RULES (per row; ties go to neither side)
 *   - Higher is better, except bowling average / economy / strike
 *     rate and ducks, where lower is better.
 *   - Rate rows (batting average & strike rate, bowling average /
 *     economy / strike rate) need a defined value on BOTH sides
 *     before either side can lead: an average with no dismissals
 *     (or no wickets) renders as — and never wins a row by default,
 *     and the defined side does not win by default either — the
 *     row is simply undecided until both players have a figure.
 *   - Highest score: more runs wins; equal scores go to the
 *     not-out innings. A player who has never batted shows — and
 *     cannot lead the row.
 *   - Ducks: fewer wins, but only when both players have batted —
 *     never batting is not a duck-free record.
 *   - Best bowling figures: more wickets wins, then fewer runs;
 *     a player who has never bowled shows — and cannot lead.
 *   - Overs compare by legal balls bowled (more overs leads).
 *
 * MATCHUP RULES
 * Completed matches only; super-over innings excluded, consistent
 * with careers. Balls faced exclude wides (a wide is a delivery,
 * not a ball faced); no-balls count as faced. Runs scored are runs
 * off the bat (Scoring.batterRunsOf); runs conceded are the
 * bowler's runs under scoring.js accounting (wides and no-ball
 * penalties charged, byes/leg-byes free). Wickets count only
 * bowler-credited dismissals of the facing batter (bowled, caught,
 * lbw, stumped, hit wicket) — run-outs are tallied separately and
 * never credited to the bowler.
 *
 * Input: computeComparison(sources, scoresByMatchId, ctx, keyA, keyB)
 *   sources / scoresByMatchId / ctx: as js/career.js.
 *   keyA / keyB: career keys (normalized names) or raw names.
 */
(function (global) {
  'use strict';

  var Scoring = (typeof module !== 'undefined' && module.exports)
    ? require('./scoring.js') : global.Scoring;
  var Settings = (typeof module !== 'undefined' && module.exports)
    ? require('./settings.js') : global.Settings;
  var Career = (typeof module !== 'undefined' && module.exports)
    ? require('./career.js') : global.Career;
  var Mvp = (typeof module !== 'undefined' && module.exports)
    ? require('./mvp.js') : global.Mvp;

  var BOWLER_WICKET_TYPES = { bowled: 1, caught: 1, lbw: 1, stumped: 1, hitwicket: 1 };
  var EPS = 1e-9;

  function normalizeName(name) { return Career.normalizeName(name); }
  function keyForName(name) { return Career.keyForName(name); }
  function isOrphanKey(key) { return Career.isOrphanKey(key); }
  // Accept a career key or a raw name; orphan keys pass through.
  function resolveKey(input) {
    var s = String(input == null ? '' : input);
    return isOrphanKey(s) ? s : keyForName(s);
  }

  function effectiveSettings(match, ctx, tournament) {
    ctx = ctx || {};
    if (ctx.settings) return ctx.settings;
    if (Settings) return Settings.effective(ctx.globalSettings || null, tournament || null, match || null);
    return {};
  }
  function matchOrder(a, b) {
    return String(a.date || '').localeCompare(String(b.date || '')) ||
      String(a.createdAt || '').localeCompare(String(b.createdAt || '')) ||
      String(a.id).localeCompare(String(b.id));
  }

  /* ---------- better-side logic ---------- */

  function isDefined(v) { return v != null && isFinite(v); }
  // 'a' | 'b' | null. Undefined on either side -> null (the row is
  // undecided; nobody wins a rate row by default).
  function betterSide(a, b, lowerBetter) {
    if (!isDefined(a) || !isDefined(b)) return null;
    var diff = a - b;
    if (Math.abs(diff) <= EPS) return null;
    var aWins = lowerBetter ? diff < 0 : diff > 0;
    return aWins ? 'a' : 'b';
  }
  // Best bowling figures {wkts, runs} | null: wickets first, then runs.
  function betterBbi(a, b) {
    if (!a || !b) return null;
    if (a.wkts !== b.wkts) return a.wkts > b.wkts ? 'a' : 'b';
    if (a.runs !== b.runs) return a.runs < b.runs ? 'a' : 'b';
    return null;
  }
  // Highest score {runs, notOut, inns} | null: runs, then not-out.
  function betterHs(a, b) {
    if (!a || !b || !a.inns || !b.inns) return null;
    if (a.runs !== b.runs) return a.runs > b.runs ? 'a' : 'b';
    if (!!a.notOut !== !!b.notOut) return a.notOut ? 'a' : 'b';
    return null;
  }
  // Ducks: fewer wins, only when both players have batted.
  function betterDucks(a, b) {
    if (!a || !b || !a.inns || !b.inns) return null;
    return betterSide(a.ducks, b.ducks, true);
  }

  /* ---------- career MVP totals (mvp.js conventions) ---------- */

  function blankMvp() {
    return { total: 0, batting: 0, bowling: 0, fielding: 0, bonus: 0,
      momBonus: 0, momCount: 0, mat: 0 };
  }
  // Sum each source's tournament MVP rows into career keys.
  function careerMvpTotals(sources, scoresByMatchId, ctx) {
    ctx = ctx || {};
    var totals = {};
    (sources || []).forEach(function (source) {
      var tournament = (source && source.tournament) || {};
      var sourceId = source && source.id != null ? String(source.id) : '';
      var known = {};
      (tournament.players || []).forEach(function (pl) { known[pl.id] = pl.name; });
      var result = Mvp.computeTournamentMvp(tournament, (source && source.matches) || [],
        scoresByMatchId || {}, { globalSettings: ctx.globalSettings, settings: ctx.settings });
      (result.rows || []).forEach(function (r) {
        var key = Object.prototype.hasOwnProperty.call(known, r.playerId)
          ? keyForName(known[r.playerId]) : Career.orphanKey(sourceId, r.playerId);
        if (!totals[key]) totals[key] = blankMvp();
        var t = totals[key];
        t.total += r.total || 0; t.batting += r.batting || 0;
        t.bowling += r.bowling || 0; t.fielding += r.fielding || 0;
        t.bonus += r.bonus || 0; t.momBonus += r.momBonus || 0;
        t.momCount += r.momCount || 0; t.mat += r.mat || 0;
      });
    });
    return totals;
  }

  /* ---------- head-to-head matchup ---------- */

  function blankDirection() {
    return { deliveries: 0, balls: 0, legalBalls: 0, runs: 0, conceded: 0,
      wickets: 0, runOuts: 0, fours: 0, sixes: 0, dots: 0 };
  }
  // Bowler's runs for one ball, mirroring scoring.js applyBall.
  function bowlerRunsOf(ball, settings) {
    var s = settings || {};
    var widePen = (s.widePenaltyRuns == null ? 1 : s.widePenaltyRuns);
    var nbPen = (s.noBallPenaltyRuns == null ? 1 : s.noBallPenaltyRuns);
    var bat = ball.batRuns || 0, extra = ball.extraRuns || 0;
    switch (ball.extraType || null) {
      case 'wide': return widePen + extra;
      case 'noball': return nbPen + bat;
      case 'bye': case 'legbye': return 0;
      case 'overthrow': return bat + extra;
      default: return bat;
    }
  }
  function addBall(dir, ball, settings) {
    var s = settings || {};
    var fourVal = (s.boundaryFourRuns == null ? 4 : s.boundaryFourRuns);
    var sixVal = (s.boundarySixRuns == null ? 6 : s.boundarySixRuns);
    dir.deliveries++;
    var faced = ball.extraType !== 'wide';
    if (faced) dir.balls++;
    if (ball.extraType !== 'wide' && ball.extraType !== 'noball') dir.legalBalls++;
    dir.runs += Scoring.batterRunsOf(ball);
    dir.conceded += bowlerRunsOf(ball, s);
    if ((ball.batRuns || 0) === fourVal && (!ball.extraType || ball.extraType === 'noball')) dir.fours++;
    if ((ball.batRuns || 0) === sixVal && (!ball.extraType || ball.extraType === 'noball')) dir.sixes++;
    var total = ball.computed && ball.computed.totalRuns != null
      ? ball.computed.totalRuns : Scoring.batterRunsOf(ball);
    if (faced && total === 0 && !ball.wicket) dir.dots++;
    if (ball.wicket) {
      var w = ball.wicket;
      var outId = w.outPlayerId || (w.outEnd === 'nonstriker' ? ball.nonStrikerId : ball.strikerId);
      if (outId === ball.strikerId) {
        if (BOWLER_WICKET_TYPES[w.type]) dir.wickets++;
        else if (w.type === 'runout') dir.runOuts++;
      }
    }
  }

  /*
   * computeMatchup(sources, scoresByMatchId, ctx, keyA, keyB) -> {
   *   faced, aBowlingToB, bBowlingToA, matchCount,
   *   meetings: [{matchId, date, tournamentName, aBowlingToB, bBowlingToA}]
   * }  aBowlingToB counts balls where A bowled and B faced.
   */
  function computeMatchup(sources, scoresByMatchId, ctx, keyA, keyB) {
    ctx = ctx || {};
    scoresByMatchId = scoresByMatchId || {};
    var aToB = blankDirection(), bToA = blankDirection();
    var meetings = [];

    (sources || []).forEach(function (source) {
      var tournament = (source && source.tournament) || {};
      var sourceId = source && source.id != null ? String(source.id) : '';
      var sourceName = (source && source.name) || tournament.name || sourceId;
      var playerNames = {}, known = {};
      (tournament.players || []).forEach(function (pl) {
        playerNames[pl.id] = pl.name; known[pl.id] = true;
      });
      function keyOf(pid) {
        return known[pid] ? keyForName(playerNames[pid]) : Career.orphanKey(sourceId, pid);
      }
      var completed = ((source && source.matches) || [])
        .filter(function (m) { return m && m.status === 'completed'; })
        .slice().sort(matchOrder);
      completed.forEach(function (m) {
        var score = scoresByMatchId[m.id] || null;
        if (!score || !score.innings) return;
        var settings = effectiveSettings(m, ctx, tournament);
        var mA = blankDirection(), mB = blankDirection();
        score.innings.forEach(function (inn) {
          if (Scoring.isSuperOverInnings(inn)) return;
          var st = Scoring.replay(
            Scoring.configForInnings(inn, settings, playerNames), inn.balls || []);
          (st.balls || []).forEach(function (ball) {
            if (!ball.bowlerId || !ball.strikerId) return;
            var bowlerKey = keyOf(ball.bowlerId), strikerKey = keyOf(ball.strikerId);
            if (bowlerKey === keyA && strikerKey === keyB) {
              addBall(aToB, ball, settings); addBall(mA, ball, settings);
            } else if (bowlerKey === keyB && strikerKey === keyA) {
              addBall(bToA, ball, settings); addBall(mB, ball, settings);
            }
          });
        });
        if (mA.balls + mB.balls > 0) {
          meetings.push({ matchId: m.id, date: m.date || '', tournamentName: sourceName,
            aBowlingToB: mA, bBowlingToA: mB });
        }
      });
    });

    meetings.sort(function (x, y) {
      return String(x.date || '').localeCompare(String(y.date || '')) ||
        String(x.matchId).localeCompare(String(y.matchId));
    });
    return { faced: (aToB.balls + bToA.balls) > 0,
      aBowlingToB: aToB, bBowlingToA: bToA,
      matchCount: meetings.length, meetings: meetings };
  }

  /* ---------- comparison model ---------- */

  function fmtInt(v) { return String(Math.round(v)); }
  function fmt2(v) { return v == null ? '—' : Number(v).toFixed(2); }
  function fmt1(v) { return v == null ? '—' : Number(v).toFixed(1); }

  function sideSummary(p, mvp) {
    return { key: p.key, name: p.name, nameVariants: p.nameVariants || [p.name],
      teams: p.teams || [], tournamentNames: p.tournamentNames || [],
      mat: p.mat, firstDate: p.firstDate || '', lastDate: p.lastDate || '',
      moms: p.moms, momPoints: p.momPoints,
      mvp: mvp || blankMvp(),
      bat: p.bat, bowl: p.bowl, field: p.field };
  }

  function row(id, a, b, better, aText, bText, lowerBetter) {
    return { id: id, a: a, b: b, better: better || null,
      aText: aText, bText: bText, lowerBetter: !!lowerBetter };
  }
  function numRow(id, a, b, lowerBetter, fmt) {
    var f = fmt || fmtInt;
    return row(id, a, b, betterSide(a, b, lowerBetter),
      a == null ? '—' : f(a), b == null ? '—' : f(b), lowerBetter);
  }

  function buildSections(a, b) {
    var ab = a.bat, bb = b.bat, aw = a.bowl, bw = b.bowl;
    var hsA = { runs: ab.hs, notOut: !!ab.hsNotOut, inns: ab.inns };
    var hsB = { runs: bb.hs, notOut: !!bb.hsNotOut, inns: bb.inns };
    var bbiA = aw.bbiWkts >= 0 ? { wkts: aw.bbiWkts, runs: aw.bbiRuns } : null;
    var bbiB = bw.bbiWkts >= 0 ? { wkts: bw.bbiWkts, runs: bw.bbiRuns } : null;
    return [
      { id: 'batting', rows: [
        numRow('matches', a.mat, b.mat),
        numRow('innings', ab.inns, bb.inns),
        numRow('runs', ab.runs, bb.runs),
        row('hs', ab.inns ? ab.hs : null, bb.inns ? bb.hs : null, betterHs(hsA, hsB),
          ab.inns ? ab.hs + (ab.hsNotOut ? '*' : '') : '—',
          bb.inns ? bb.hs + (bb.hsNotOut ? '*' : '') : '—'),
        numRow('average', ab.ave, bb.ave, false, fmt2),
        numRow('strikeRate', ab.sr, bb.sr, false, fmt1),
        numRow('fifties', ab.fifties, bb.fifties),
        numRow('hundreds', ab.hundreds, bb.hundreds),
        numRow('fours', ab.fours, bb.fours),
        numRow('sixes', ab.sixes, bb.sixes),
        row('ducks', ab.ducks, bb.ducks,
          betterDucks({ ducks: ab.ducks, inns: ab.inns }, { ducks: bb.ducks, inns: bb.inns }),
          fmtInt(ab.ducks), fmtInt(bb.ducks), true)
      ] },
      { id: 'bowling', rows: [
        row('overs', aw.legalBalls, bw.legalBalls, betterSide(aw.legalBalls, bw.legalBalls),
          aw.overs, bw.overs),
        numRow('wickets', aw.wkts, bw.wkts),
        row('bbi', bbiA, bbiB, betterBbi(bbiA, bbiB), aw.bbi || '—', bw.bbi || '—'),
        numRow('bowlAverage', aw.ave, bw.ave, true, fmt2),
        numRow('economy', aw.econ, bw.econ, true, fmt2),
        numRow('bowlStrikeRate', aw.sr, bw.sr, true, fmt1),
        numRow('fiveWicketHauls', aw.fiveWicketHauls, bw.fiveWicketHauls)
      ] },
      { id: 'fielding', rows: [
        numRow('catches', a.field.catches, b.field.catches),
        numRow('stumpings', a.field.stumpings, b.field.stumpings),
        numRow('runouts', a.field.runouts, b.field.runouts)
      ] },
      { id: 'impact', rows: [
        numRow('mvpPoints', a.mvp.total, b.mvp.total),
        numRow('moms', a.moms, b.moms)
      ] }
    ];
  }

  /*
   * buildComparison(career, mvpTotals, matchup, keyA, keyB) -> {
   *   state: 'ok' | 'same' | 'unknown', keyA, keyB,
   *   a, b (side summaries or null), unknownKeys: [...],
   *   sections, wins: {a, b, tied, total}, leader: 'a'|'b'|null,
   *   matchup }
   */
  function buildComparison(career, mvpTotals, matchup, keyA, keyB) {
    var players = (career && career.players) || [];
    var pA = Career.findPlayer(players, keyA);
    var pB = Career.findPlayer(players, keyB);
    var a = pA ? sideSummary(pA, (mvpTotals || {})[keyA]) : null;
    var b = pB ? sideSummary(pB, (mvpTotals || {})[keyB]) : null;
    var unknownKeys = [];
    if (!pA) unknownKeys.push(keyA);
    if (!pB && keyB !== keyA) unknownKeys.push(keyB);
    if (unknownKeys.length) {
      return { state: 'unknown', keyA: keyA, keyB: keyB, a: a, b: b,
        unknownKeys: unknownKeys, sections: [], wins: { a: 0, b: 0, tied: 0, total: 0 },
        leader: null, matchup: null };
    }
    if (keyA === keyB) {
      return { state: 'same', keyA: keyA, keyB: keyB, a: a, b: b,
        unknownKeys: [], sections: [], wins: { a: 0, b: 0, tied: 0, total: 0 },
        leader: null, matchup: null };
    }
    var sections = buildSections(a, b);
    var wins = { a: 0, b: 0, tied: 0, total: 0 };
    sections.forEach(function (sec) {
      sec.rows.forEach(function (r) {
        wins.total++;
        if (r.better === 'a') wins.a++;
        else if (r.better === 'b') wins.b++;
        else wins.tied++;
      });
    });
    return { state: 'ok', keyA: keyA, keyB: keyB, a: a, b: b, unknownKeys: [],
      sections: sections, wins: wins,
      leader: wins.a > wins.b ? 'a' : (wins.b > wins.a ? 'b' : null),
      matchup: matchup || null };
  }

  // Full pipeline from sources; buildFromCareer reuses an already
  // computed career (the app loads careers once per page).
  function buildFromCareer(career, sources, scoresByMatchId, ctx, keyAInput, keyBInput) {
    var keyA = resolveKey(keyAInput), keyB = resolveKey(keyBInput);
    var mvpTotals = careerMvpTotals(sources, scoresByMatchId, ctx);
    var pA = Career.findPlayer((career && career.players) || [], keyA);
    var pB = Career.findPlayer((career && career.players) || [], keyB);
    var matchup = (pA && pB && keyA !== keyB)
      ? computeMatchup(sources, scoresByMatchId, ctx, keyA, keyB) : null;
    return buildComparison(career, mvpTotals, matchup, keyA, keyB);
  }
  function computeComparison(sources, scoresByMatchId, ctx, keyAInput, keyBInput) {
    var career = Career.computeCareerStats(sources, scoresByMatchId, ctx);
    return buildFromCareer(career, sources, scoresByMatchId, ctx, keyAInput, keyBInput);
  }

  // Deterministic picker directory: name order, then key.
  function directory(career) {
    return ((career && career.players) || []).slice().sort(function (x, y) {
      return String(x.name).localeCompare(String(y.name)) ||
        String(x.key).localeCompare(String(y.key));
    });
  }
  function compareHref(keyA, keyB) {
    return '#/compare/' + encodeURIComponent(keyA) + '/' + encodeURIComponent(keyB);
  }

  var api = { computeComparison: computeComparison, buildFromCareer: buildFromCareer,
    buildComparison: buildComparison, computeMatchup: computeMatchup,
    careerMvpTotals: careerMvpTotals, betterSide: betterSide, betterBbi: betterBbi,
    betterHs: betterHs, betterDucks: betterDucks, bowlerRunsOf: bowlerRunsOf,
    normalizeName: normalizeName, keyForName: keyForName, resolveKey: resolveKey,
    isOrphanKey: isOrphanKey, directory: directory, compareHref: compareHref };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PlayerCompare = api;
})(typeof window !== 'undefined' ? window : globalThis);
