/*
 * tests/venueinsights.test.js — Node tests for
 * js/venueinsights.js: per-venue insights (normalized venue
 * grouping, innings averages, bat-first/chase splits, highest/
 * lowest totals, highest chase, top performers) over completed
 * matches, tournament and all-time scopes.
 * Run: node tests/venueinsights.test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const Settings = require('../public/js/settings.js');
const Scoring = require('../public/js/scoring.js');
const VenueInsights = require('../public/js/venueinsights.js');
const I18n = require('../public/js/i18n.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok - ' + name); }
  catch (e) { failed++; console.log('  FAIL - ' + name + '\n       ' + e.message); }
}
function eq(actual, expected, msg) {
  if (actual !== expected) throw new Error((msg || '') + ' expected ' + JSON.stringify(expected) + ' got ' + JSON.stringify(actual));
}
function ok(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function has(hay, needle, msg) { ok(hay.indexOf(needle) !== -1, msg || ('missing: ' + needle)); }
function near(actual, expected, msg) {
  if (actual == null || Math.abs(actual - expected) > 1e-9) {
    throw new Error((msg || '') + ' expected ~' + expected + ' got ' + actual);
  }
}

function mkSettings(over) {
  return Object.assign({}, Settings.DEFAULT_SETTINGS,
    { oversPerInnings: 10, playersPerTeam: 11, squadSize: 11, maxOversPerBowlerMode: 'off' }, over || {});
}
const A11 = [], B11 = [], NAMES = {};
for (let i = 1; i <= 11; i++) {
  A11.push('a' + i); B11.push('b' + i);
  NAMES['a' + i] = 'A' + i; NAMES['b' + i] = 'B' + i;
}
const TEAMS = [{ id: 'A', name: 'Alpha' }, { id: 'B', name: 'Beta' }];
const PLAYERS = A11.map(id => ({ id, name: NAMES[id], teamId: 'A' }))
  .concat(B11.map(id => ({ id, name: NAMES[id], teamId: 'B' })));
const TOURNAMENT = { id: 't1', name: 'Cup', teams: TEAMS, players: PLAYERS };

// Ball specs for an innings of exactly `runs` runs, `wkts`
// wickets, over `balls` legal balls (same construction as
// tests/tossinsights.test.js).
function specsFor(runs, wkts, balls) {
  const specs = [];
  for (let i = 0; i < balls; i++) specs.push({ batRuns: 0 });
  const scoringBalls = runs > 0 ? Math.ceil(runs / 6) : 0;
  if (scoringBalls + wkts > balls) throw new Error('cannot fit ' + runs + ' runs in ' + balls + ' balls with ' + wkts + ' wickets');
  const wicketAt = {};
  if (wkts === 10) {
    wicketAt[balls - 1] = true;
    for (let i = 0; i < 9; i++) wicketAt[Math.floor(i * (balls - 1) / 9)] = true;
  } else if (wkts > 0) {
    const front = balls - scoringBalls;
    for (let i = 0; i < wkts; i++) wicketAt[Math.floor(i * front / wkts)] = true;
  }
  Object.keys(wicketAt).forEach(i => { specs[Number(i)] = { batRuns: 0, wicket: 'bowled' }; });
  let left = runs;
  for (let i = balls - 1; i >= 0 && left > 0; i--) {
    if (wicketAt[i]) continue;
    const take = Math.min(6, left);
    specs[i] = { batRuns: take };
    left -= take;
  }
  if (left > 0) throw new Error('cannot fit ' + runs + ' runs in ' + balls + ' balls with ' + wkts + ' wickets');
  return specs;
}

function makeInningsMeta(battingTeamId, specs, opts) {
  opts = opts || {};
  const battingOrder = battingTeamId === 'A' ? A11 : B11;
  const bowlingXI = battingTeamId === 'A' ? B11 : A11;
  const bowlers = battingTeamId === 'A' ? ['b1', 'b2'] : ['a1', 'a2'];
  const settings = opts.settings || mkSettings();
  const cfg = { battingTeamId, bowlingTeamId: battingTeamId === 'A' ? 'B' : 'A',
    battingOrder, bowlingXI,
    openingStrikerId: battingOrder[0], openingNonStrikerId: battingOrder[1],
    openingBowlerId: bowlers[0], settings,
    target: opts.target == null ? null : opts.target, playerNames: NAMES };
  const st = Scoring.createState(cfg);
  const stored = [];
  let nextBatter = 2, legal = 0;
  specs.forEach((spec) => {
    const overIdx = Math.floor(legal / 6);
    const b = { batRuns: spec.batRuns || 0, extraType: null, extraRuns: 0, wicket: null,
      bowlerId: (legal % 6 === 0) ? bowlers[overIdx % 2] : st.bowlerId,
      strikerId: st.strikerId, nonStrikerId: st.nonStrikerId };
    if (st.pendingBatterEnd) {
      const incoming = battingOrder[nextBatter++];
      if (st.pendingBatterEnd === 'striker') b.strikerId = incoming; else b.nonStrikerId = incoming;
    }
    if (spec.wicket) {
      b.wicket = { type: spec.wicket, outEnd: 'striker',
        outPlayerId: b.strikerId, fielderId: null };
    }
    const r = Scoring.applyBall(st, JSON.parse(JSON.stringify(b)));
    if (!r.ok) throw new Error('ball failed: ' + r.error + ' spec=' + JSON.stringify(spec));
    stored.push(b);
    legal++;
  });
  const meta = { battingTeamId, bowlingTeamId: cfg.bowlingTeamId,
    battingOrder, bowlingXI,
    openingStrikerId: battingOrder[0], openingNonStrikerId: battingOrder[1],
    openingBowlerId: bowlers[0],
    target: opts.target == null ? null : opts.target, balls: stored };
  if (opts.superOver) {
    meta.superOver = true; meta.superOverRound = opts.round || 1;
    meta.superOverPart = opts.part || 1; meta.oversLimit = 1; meta.maxWickets = 2;
  }
  return { meta, state: st, settings };
}

// A completed match at `venue`: innings 1 by batFirst, innings 2
// chasing target. opts: { id, date, venue, batFirst, runs1,
// wkts1, balls1, runs2, wkts2, balls2, superOverWinner, status }
function makeMatch(opts) {
  const batFirst = opts.batFirst || 'A';
  const chase = batFirst === 'A' ? 'B' : 'A';
  const target = opts.runs1 + 1;
  const inn1 = makeInningsMeta(batFirst,
    specsFor(opts.runs1, opts.wkts1 || 0, opts.balls1 || 60));
  const inn2 = makeInningsMeta(chase,
    specsFor(opts.runs2, opts.wkts2 || 0, opts.balls2 || 60),
    { target });
  const innings = [inn1.meta, inn2.meta];
  let result = Scoring.computeResult(
    Scoring.summary(inn1.state), Scoring.summary(inn2.state), {
      team1Id: batFirst, team2Id: chase,
      team1Name: batFirst === 'A' ? 'Alpha' : 'Beta',
      team2Name: chase === 'A' ? 'Alpha' : 'Beta',
      maxWickets: Scoring.maxWicketsOf(inn2.state),
      target, revised: false
    });
  if (opts.superOverWinner) {
    result = { type: 'win', winnerTeamId: opts.superOverWinner,
      loserTeamId: opts.superOverWinner === 'A' ? 'B' : 'A',
      marginType: 'superOver', margin: 4,
      text: 'won the super over',
      superOver: { rounds: [], winningRound: 1, winnerTeamId: opts.superOverWinner, marginRuns: 4 } };
    const so1 = makeInningsMeta(chase, specsFor(10, 0, 6), { superOver: true, round: 1, part: 1 });
    const so2 = makeInningsMeta(batFirst, specsFor(14, 0, 6), { superOver: true, round: 1, part: 2, target: 11 });
    innings.push(so1.meta, so2.meta);
  }
  result.innings = [
    { teamId: batFirst, runs: opts.runs1, wickets: opts.wkts1 || 0, legalBalls: opts.balls1 || 60, oversQuota: 10 },
    { teamId: chase, runs: opts.runs2, wickets: opts.wkts2 || 0, legalBalls: opts.balls2 || 60, oversQuota: 10, target }
  ];
  const match = { id: opts.id, tournamentId: 't1', teamAId: 'A', teamBId: 'B',
    date: opts.date || '2026-12-01', createdAt: opts.date || '2026-12-01',
    status: opts.status || 'completed', label: opts.label || '',
    venue: opts.venue === undefined ? 'Main Ground' : opts.venue,
    toss: { winnerTeamId: batFirst, decision: 'bat' },
    battingFirstTeamId: batFirst,
    playingXI: { A: A11, B: B11 }, result };
  return { match, score: { innings } };
}

function tournamentInsights(list, tournament) {
  const matches = list.map(x => x.match);
  const scores = {};
  list.forEach(x => { scores[x.match.id] = x.score; });
  return VenueInsights.tournamentVenueInsights(tournament || TOURNAMENT, matches, scores, { settings: mkSettings() });
}
function venueOf(result, name) {
  return result.venues.filter(v => v.name === name)[0];
}

// Main fixture: "Main Ground" (written three ways) hosts 4
// matches; "Riverside" hosts 2; one match has no venue.
// Main Ground:
//  m1 Alpha 120 beat Beta 100 (defend)
//  m2 Beta 90, Alpha chased 91/3 (chase)
//  m3 Alpha 150 beat Beta 140 (defend)
//  m4 tie 110-110 decided by super over for Beta (chase-side win)
// Riverside:
//  m5 Beta 80, Alpha chased 81/2 (chase)
//  m6 Alpha 60 all out, Beta 55 (defend, lowest total 55)
// m7: no venue — Alpha 200 beat Beta 50 (coverage only)
function mainSet() {
  return [
    makeMatch({ id: 'm1', date: '2026-12-01', venue: 'Main Ground', batFirst: 'A', runs1: 120, wkts1: 5, runs2: 100, wkts2: 8 }),
    makeMatch({ id: 'm2', date: '2026-12-02', venue: ' main  ground ', batFirst: 'B', runs1: 90, wkts1: 10, balls1: 40, runs2: 91, wkts2: 3, balls2: 30 }),
    makeMatch({ id: 'm3', date: '2026-12-03', venue: 'MAIN GROUND', batFirst: 'A', runs1: 150, wkts1: 6, runs2: 140, wkts2: 9 }),
    makeMatch({ id: 'm4', date: '2026-12-04', venue: 'Main Ground', batFirst: 'A', runs1: 110, wkts1: 7, runs2: 110, wkts2: 10, balls2: 50, superOverWinner: 'B' }),
    makeMatch({ id: 'm5', date: '2026-12-05', venue: 'Riverside', batFirst: 'B', runs1: 80, wkts1: 10, balls1: 36, runs2: 81, wkts2: 2, balls2: 24 }),
    makeMatch({ id: 'm6', date: '2026-12-06', venue: 'Riverside', batFirst: 'A', runs1: 60, wkts1: 10, balls1: 30, runs2: 55, wkts2: 10, balls2: 40 }),
    makeMatch({ id: 'm7', date: '2026-12-07', venue: '', batFirst: 'A', runs1: 200, wkts1: 4, runs2: 50, wkts2: 10, balls2: 30 })
  ];
}

test('venue normalization: case/space variants merge into one venue', () => {
  const r = tournamentInsights(mainSet());
  eq(r.venues.length, 2, 'two venues after merging');
  const main = venueOf(r, 'Main Ground');
  ok(main, 'Main Ground present with most-frequent display name');
  eq(main.matches, 4, 'four matches merged (m1..m4)');
  eq(main.key, 'main ground', 'normalized key');
  eq(VenueInsights.normalizeVenue('  Main   Ground '), 'main ground', 'normalizeVenue collapses');
  eq(VenueInsights.normalizeVenue(null), '', 'null venue normalizes empty');
  eq(VenueInsights.findVenue(r, 'MAIN  ground').key, 'main ground', 'findVenue by variant');
});

test('missing venue: excluded from cards, counted in coverage', () => {
  const r = tournamentInsights(mainSet());
  eq(r.completedMatches, 7, 'seven completed');
  eq(r.withVenue, 6, 'six with venue');
  eq(r.withoutVenue, 1, 'm7 has no venue');
  const main = venueOf(r, 'Main Ground');
  eq(main.highestTotal.runs, 150, 'm7 200 never leaks into a venue card');
  const html = VenueInsights.venuesHTML(r, {});
  has(html, 'based on 6 of 7', 'coverage line in HTML');
});

test('per-venue splits: super-over decider counts as a win, ties/NR out of denominators', () => {
  const r = tournamentInsights(mainSet());
  const main = venueOf(r, 'Main Ground');
  eq(main.decisive, 4, 'all four decisive (super over decides m4)');
  eq(main.batFirstWins, 2, 'defends m1,m3');
  eq(main.chaseWins, 2, 'chase m2 + super-over winner Beta batted second in m4');
  near(main.batFirstWinPct, 50, 'bat-first 2/4');
  near(main.chaseWinPct, 50, 'chase 2/4');
  eq(main.ties, 0, 'super-over decider is not a tie');
  eq(main.smallSample, false, '4 decisive is not small');
  const river = venueOf(r, 'Riverside');
  eq(river.decisive, 2, 'Riverside decisive 2');
  eq(river.batFirstWins, 1, 'Riverside defend m6');
  eq(river.chaseWins, 1, 'Riverside chase m5');
  eq(river.smallSample, true, 'Riverside under 3 decisive is small sample');
});

test('tie and no-result counted separately at a venue', () => {
  const set = [
    makeMatch({ id: 't1m', date: '2026-12-01', venue: 'Oval', batFirst: 'A', runs1: 110, wkts1: 7, runs2: 110, wkts2: 8 }),
    makeMatch({ id: 't2m', date: '2026-12-02', venue: 'Oval', batFirst: 'A', runs1: 120, wkts1: 5, runs2: 100, wkts2: 8 })
  ];
  const nr = makeMatch({ id: 't3m', date: '2026-12-03', venue: 'Oval', batFirst: 'A', runs1: 60, wkts1: 2, runs2: 0, wkts2: 0 });
  nr.match.result = { type: 'nr', winnerTeamId: null, text: 'No result',
    innings: [{ teamId: 'A', runs: 60, wickets: 2, legalBalls: 60, oversQuota: 10 }] };
  nr.score = { innings: [nr.score.innings[0]] };
  set.push(nr);
  const live = makeMatch({ id: 't4m', date: '2026-12-04', venue: 'Oval', batFirst: 'A', runs1: 50, runs2: 0, status: 'live' });
  set.push(live);
  const r = tournamentInsights(set);
  const oval = venueOf(r, 'Oval');
  eq(oval.matches, 3, 'live match ignored');
  eq(oval.ties, 1, 'one tie');
  eq(oval.nrs, 1, 'one no-result');
  eq(oval.decisive, 1, 'denominator is decisive only');
  near(oval.batFirstWinPct, 100, '1/1 bat-first');
});

test('innings averages per venue', () => {
  const r = tournamentInsights(mainSet());
  const main = venueOf(r, 'Main Ground');
  eq(main.firstInningsCount, 4, 'four first innings');
  near(main.avgFirstInnings, (120 + 90 + 150 + 110) / 4, 'avg first innings 117.5');
  eq(main.secondInningsCount, 4, 'four second innings');
  near(main.avgSecondInnings, (100 + 91 + 140 + 110) / 4, 'avg second innings 110.25');
  const river = venueOf(r, 'Riverside');
  near(river.avgFirstInnings, 70, 'Riverside first (80+60)/2');
  near(river.avgSecondInnings, 68, 'Riverside second (81+55)/2');
});

test('highest total, lowest total (chases excluded), highest chase', () => {
  const r = tournamentInsights(mainSet());
  const main = venueOf(r, 'Main Ground');
  eq(main.highestTotal.runs, 150, 'highest total 150');
  eq(main.highestTotal.matchId, 'm3', 'highest total in m3');
  eq(main.highestTotal.teamName, 'Alpha', 'Alpha 150');
  // Lowest at Main Ground: successful chase 91/3 excluded, so
  // the lowest completed total is Beta's 90 all out in m2.
  eq(main.lowestTotal.runs, 90, 'lowest excludes the 91 chase');
  eq(main.lowestTotal.matchId, 'm2', 'lowest is m2 first innings');
  eq(main.highestChase.target, 91, 'highest chase target 91');
  eq(main.highestChase.matchId, 'm2', 'highest chase m2 (super-over m4 not a chase)');
  eq(main.highestChase.teamName, 'Alpha', 'Alpha chased');
  const river = venueOf(r, 'Riverside');
  eq(river.lowestTotal.runs, 55, 'Riverside lowest 55 (81 chase excluded)');
  eq(river.highestChase.target, 81, 'Riverside chase 81');
});

test('top performers at the venue (super overs excluded)', () => {
  const r = tournamentInsights(mainSet());
  const main = venueOf(r, 'Main Ground');
  ok(main.topRuns, 'top runs present');
  ok(main.topRuns.runs > 0, 'top runs positive');
  ok(main.topWickets, 'top wickets present');
  ok(main.topWickets.wickets > 0, 'top wickets positive');
  ok(main.bestScore, 'best score present');
  eq(main.bestScore.matchId === 'm4' ? main.bestScore.runs <= 110 : true, true, 'super-over runs never inflate best score');
  ok(main.bestScore.runs <= 150, 'best score within regulation totals');
  ok(main.bestBowling, 'best bowling present');
  // Cross-check aggregates against a replay of the same matches:
  // total venue runs by the top scorer equals the sum over his
  // regulation innings at Main Ground.
  const scores = {};
  mainSet().forEach(x => { scores[x.match.id] = x.score; });
  let expect = 0, inns = 0;
  ['m1', 'm2', 'm3', 'm4'].forEach(mid => {
    scores[mid].innings.forEach(inn => {
      if (Scoring.isSuperOverInnings(inn)) return;
      const st = Scoring.replay(Scoring.configForInnings(inn, mkSettings(), NAMES), inn.balls);
      Object.keys(st.batting).forEach(pid => {
        if (st.batting[pid].batted && NAMES[pid] === main.topRuns.name) {
          expect += st.batting[pid].runs; inns++;
        }
      });
    });
  });
  eq(main.topRuns.runs, expect, 'top-runs aggregate agrees with replay');
  eq(main.topRuns.inns, inns, 'top-runs innings count agrees');
});

test('small-sample note leads with counts under 3 decisive', () => {
  const r = tournamentInsights(mainSet());
  const html = VenueInsights.venuesHTML(r, {});
  has(html, 'Small sample', 'small-sample note for Riverside');
  has(html, '1/2 (50% (1/2))', 'counts lead for Riverside chase split');
  const mainOnly = tournamentInsights(mainSet().slice(0, 4));
  ok(VenueInsights.venuesHTML(mainOnly, {}).indexOf('Small sample') === -1, 'no note at 4 decisive');
});

test('deterministic ordering: matches desc, then name', () => {
  const r = tournamentInsights(mainSet());
  eq(r.venues[0].name, 'Main Ground', 'most matches first');
  eq(r.venues[1].name, 'Riverside', 'then Riverside');
  const tie = tournamentInsights([
    makeMatch({ id: 'o1', date: '2026-12-01', venue: 'Zebra Park', batFirst: 'A', runs1: 100, runs2: 90 }),
    makeMatch({ id: 'o2', date: '2026-12-02', venue: 'Alpha Park', batFirst: 'A', runs1: 100, runs2: 90 })
  ]);
  eq(tie.venues[0].name, 'Alpha Park', 'equal matches break by name');
  eq(tie.venues[1].name, 'Zebra Park', 'then Zebra Park');
  const a = tournamentInsights(mainSet()), b = tournamentInsights(mainSet());
  eq(JSON.stringify(a), JSON.stringify(b), 'deterministic output');
});

test('all-time scope aggregates sources; tournament scope stays local', () => {
  const set1 = mainSet().slice(0, 4);
  const other = { id: 't2', name: 'League', teams: TEAMS, players: PLAYERS };
  const set2 = [
    makeMatch({ id: 'x1', date: '2026-12-10', venue: 'Main Ground', batFirst: 'B', runs1: 70, wkts1: 10, balls1: 30, runs2: 71, wkts2: 4, balls2: 30 })
  ];
  set2[0].match.tournamentId = 't2';
  const scores = {};
  set1.concat(set2).forEach(x => { scores[x.match.id] = x.score; });
  const all = VenueInsights.computeVenueInsights([
    { id: 't1', name: 'Cup', tournament: TOURNAMENT, matches: set1.map(x => x.match) },
    { id: 't2', name: 'League', tournament: other, matches: set2.map(x => x.match) }
  ], scores, { settings: mkSettings() });
  const main = venueOf(all, 'Main Ground');
  eq(main.matches, 5, 'all-time merges both tournaments');
  eq(main.chaseWins, 3, 'all-time chase wins include League chase');
  near(main.avgFirstInnings, (120 + 90 + 150 + 110 + 70) / 5, 'all-time average');
  const local = tournamentInsights(set1);
  eq(venueOf(local, 'Main Ground').matches, 4, 'tournament scope stays at 4');
});

test('result.innings fallback works without scores (performers need ball detail)', () => {
  const set = mainSet().slice(0, 4);
  const matches = set.map(x => x.match);
  const r = VenueInsights.tournamentVenueInsights(TOURNAMENT, matches, {}, { settings: mkSettings() });
  const main = venueOf(r, 'Main Ground');
  eq(main.matches, 4, 'fallback counts matches');
  eq(main.batFirstWins, 2, 'fallback splits');
  eq(main.chaseWins, 2, 'fallback chase incl. super-over decider');
  near(main.avgFirstInnings, 117.5, 'fallback average');
  eq(main.highestTotal.runs, 150, 'fallback highest total');
  eq(main.lowestTotal.runs, 90, 'fallback lowest excludes chase win');
  eq(main.topRuns, null, 'no performers without ball detail');
});

test('match-page hint: shown at 2+ completed matches, hidden below', () => {
  const r = tournamentInsights(mainSet());
  const hint = VenueInsights.hintHTML(r, 'main ground', {});
  has(hint, 'At this venue:', 'hint prefix');
  has(hint, '117.5', 'hint average first innings');
  has(hint, '50% (2/4)', 'hint chase wins with counts');
  eq(VenueInsights.hintHTML(r, 'Nowhere Park', {}), '', 'unknown venue: no hint');
  const one = tournamentInsights(mainSet().slice(0, 1));
  eq(VenueInsights.hintHTML(one, 'Main Ground', {}), '', 'one match: no hint');
  const two = tournamentInsights(mainSet().slice(0, 2));
  ok(VenueInsights.hintHTML(two, 'Main Ground', {}) !== '', 'two matches: hint shows');
});

test('empty and junk input are safe', () => {
  const empty = VenueInsights.computeVenueInsights([], {}, {});
  eq(empty.venues.length, 0, 'no venues');
  eq(empty.completedMatches, 0, 'no completed');
  eq(VenueInsights.venuesHTML(empty, {}), '', 'empty HTML');
  const junk = VenueInsights.computeVenueInsights(null, null, null);
  eq(junk.venues.length, 0, 'junk safe');
  const noVenue = tournamentInsights([makeMatch({ id: 'n1', venue: null, batFirst: 'A', runs1: 100, runs2: 90 })]);
  eq(noVenue.venues.length, 0, 'null venue yields no card');
  eq(noVenue.withoutVenue, 1, 'null venue counted in coverage');
});

test('HTML: split bar, figures, performers, escaping, Bangla labels with Bengali digits', () => {
  const r = tournamentInsights(mainSet());
  const html = VenueInsights.venuesHTML(r, {
    titleFor: id => 'Match <' + id + '>',
    playerLink: (key, name) => '<a href="#/player/' + key + '">' + name + '</a>'
  });
  has(html, 'venue-card', 'venue cards rendered');
  has(html, 'Main Ground', 'venue name shown');
  has(html, 'width:50.0%', 'split bar width 50%');
  has(html, 'Highest team total', 'highest total heading');
  has(html, 'Lowest completed total', 'lowest total heading');
  has(html, 'Highest successful chase', 'highest chase heading');
  has(html, 'Top performers here', 'performers heading');
  has(html, 'Match &lt;m3&gt;', 'match title escaped');
  ok(html.indexOf('Match <m3>') === -1, 'no unescaped title');
  has(html, '#/player/', 'player links rendered');
  const bn = VenueInsights.venuesHTML(r, {
    t: (k, v) => I18n.t('bn', k, v),
    num: v => I18n.digits(v, 'bn')
  });
  has(bn, I18n.t('bn', 'venue.avgFirst'), 'Bangla label used');
  has(bn, '৫০%', 'Bengali digits in percentage');
  has(bn, 'Main Ground', 'venue name untranslated');
  ok(bn.indexOf('Average 1st innings') === -1, 'no English label leak in Bangla mode');
  const bnHint = VenueInsights.hintHTML(r, 'Main Ground', {
    t: (k, v) => I18n.t('bn', k, v),
    num: v => I18n.digits(v, 'bn')
  });
  has(bnHint, '৫০%', 'Bangla hint digits');
});

test('UI wiring: script order, Stats + Records + match-page hooks, icons, i18n parity, token-only styles', () => {
  const pub = path.join(__dirname, '..', 'public');
  const indexHtml = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(pub, 'js', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(pub, 'css', 'styles.css'), 'utf8');
  ok(indexHtml.indexOf('js/venueinsights.js') > indexHtml.indexOf('js/tossinsights.js'), 'script after tossinsights');
  ok(indexHtml.indexOf('js/venueinsights.js') < indexHtml.indexOf('js/app.js'), 'script before app');
  has(appJs, 'VenueInsights.tournamentVenueInsights', 'Stats computes venue insights');
  has(appJs, 'VenueInsights.computeVenueInsights', 'Records computes all-time venues');
  has(appJs, 'VenueInsights.venuesHTML', 'venue cards rendered');
  has(appJs, 'VenueInsights.hintHTML', 'match-page hint wired');
  has(appJs, "ic('stadium')", 'stadium icon on venue card');
  const Icons = require('../public/js/icons.js');
  ok(Icons.has('stadium'), 'stadium icon exists');
  ok(Icons.icon('stadium').indexOf('<svg') === 0, 'stadium renders svg');
  ['venue.title', 'venue.avgFirst', 'venue.avgSecond', 'venue.highestTotal',
   'venue.lowestTotal', 'venue.highestChase', 'venue.topPerformers',
   'venue.coverage', 'venue.smallSample', 'venue.hint', 'venue.empty'].forEach(k => {
    ok(I18n.STRINGS.en[k], 'en key ' + k);
    ok(I18n.STRINGS.bn[k], 'bn key ' + k);
  });
  const block = css.slice(css.indexOf('/* venue insights'), css.indexOf('/* venue insights') + 2000);
  ok(block.length > 100, 'venue CSS block present');
  ok(!/#[0-9A-Fa-f]{6}/.test(block), 'venue styles are token-only (no raw hex)');
  has(css, 'print-color-adjust', 'split bar prints in colour');
});

console.log('\nvenueinsights: ' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
