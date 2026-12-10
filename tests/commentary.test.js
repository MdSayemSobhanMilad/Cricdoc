/*
 * tests/commentary.test.js — Auto ball-by-ball commentary
 * (FR-SCO-27…29): ball labelling (legal balls + extras), outcome
 * wording for every ball kind (runs, boundaries with/without a
 * captured zone, wides, no-balls + free hits, byes/leg-byes,
 * overthrows, every dismissal, retired hurt), running score and
 * batter figures agreeing with the scoring engine, over-end
 * summaries + chase equation, milestones (fifty/hundred,
 * five-wicket haul, partnership, team hundred), dot-streak notes,
 * innings-end lines, empty/legacy/swap/super-over handling,
 * determinism, HTML escaping + grouping, and UI wiring (load
 * order, scorecard + scoring hooks, token-only styling).
 * Run: node tests/commentary.test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const Settings = require('../public/js/settings.js');
const Scoring = require('../public/js/scoring.js');
const Commentary = require('../public/js/commentary.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok - ' + name); }
  catch (e) { failed++; console.log('  FAIL - ' + name + '\n       ' + e.message); }
}
function eq(actual, expected, msg) {
  if (actual !== expected) throw new Error((msg || '') + ' expected ' + JSON.stringify(expected) + ' got ' + JSON.stringify(actual));
}
function ok(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function has(hay, needle, msg) { ok(String(hay).indexOf(needle) !== -1, (msg || '') + ' missing ' + JSON.stringify(needle) + ' in ' + JSON.stringify(String(hay).slice(0, 220))); }
function hasNot(hay, needle, msg) { ok(String(hay).indexOf(needle) === -1, (msg || '') + ' should not contain ' + JSON.stringify(needle)); }

const XI_A = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8'];
const XI_B = ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8'];
const NAMES = { a1: 'Karim', a2: 'Rahim', a3: 'Sakib', a4: 'Tamim', b8: 'Hasan', b7: 'ShakibB', b3: 'Fielder3' };
XI_A.concat(XI_B).forEach(id => { if (!NAMES[id]) NAMES[id] = id.toUpperCase(); });
const SETTINGS = Object.assign({}, Settings.DEFAULT_SETTINGS, { oversPerInnings: 5, playersPerTeam: 8 });
const OPTS = { teamName: 'Alpha' };

function regState(over, settings) {
  return Scoring.createState(Scoring.configForInnings(Object.assign({
    battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: XI_A, bowlingXI: XI_B,
    openingStrikerId: 'a1', openingNonStrikerId: 'a2', openingBowlerId: 'b8', target: null
  }, over || {}), settings || SETTINGS, NAMES));
}
function bowl(st, partial) {
  if (st.pendingBowler) Scoring.setBowler(st, Scoring.getEligibleBowlers(st).find(e => e.eligible).playerId);
  if (st.pendingBatterEnd) Scoring.setIncomingBatter(st, Scoring.getAvailableBatters(st)[0]);
  const b = Object.assign({ batRuns: 0, extraType: null, extraRuns: 0, wicket: null, shotDirection: null,
    bowlerId: st.bowlerId, strikerId: st.strikerId, nonStrikerId: st.nonStrikerId }, partial || {});
  const r = Scoring.applyBall(st, b);
  if (!r.ok) throw new Error(r.error);
  return r;
}
function balls(st) { return Commentary.ballEntries(st, NAMES, OPTS); }
function entries(st) { return Commentary.commentaryEntries(st, NAMES, OPTS); }

// Over 1: 4 cover, 1 point, wide+1, no-ball 6 long-on, dot (free
// hit), caught b3, 2, leg-bye 1 -> 17/1.
function mixedInnings() {
  const st = regState();
  bowl(st, { batRuns: 4, shotDirection: 'cover' });
  bowl(st, { batRuns: 1, shotDirection: 'point' });
  bowl(st, { extraType: 'wide', extraRuns: 1 });
  bowl(st, { extraType: 'noball', batRuns: 6, shotDirection: 'long-on' });
  bowl(st, { batRuns: 0 });
  bowl(st, { batRuns: 0, wicket: { type: 'caught', fielderId: 'b3' } });
  bowl(st, { batRuns: 2 });
  bowl(st, { extraType: 'legbye', extraRuns: 1 });
  return st;
}

console.log('Commentary tests');

test('ball labels: legal balls advance, extras share the next legal label', () => {
  const bs = balls(mixedInnings());
  eq(bs.map(b => b.ballLabel).join(','), '0.1,0.2,0.3,0.3,0.3,0.4,0.5,0.6', 'labels across extras');
  eq(bs[0].overNumber, 1, 'first over number');
  const st = mixedInnings();
  bowl(st, { batRuns: 1 }); // first ball of over 2 (a3 faces after over-end swap + leg-bye cross)
  const bs2 = balls(st);
  eq(bs2[bs2.length - 1].ballLabel, '1.1', 'second over starts at 1.1');
  eq(bs2[bs2.length - 1].overNumber, 2, 'second over number');
});

test('headline format: "0.1 — Bowler to Batter, FOUR, through the covers"', () => {
  const bs = balls(mixedInnings());
  eq(bs[0].text, '0.1 — Hasan to Karim, FOUR, through the covers', 'four with zone');
  eq(bs[1].text, '0.2 — Hasan to Karim, 1 run, through point', 'single with zone');
  eq(bs[6].text, '0.5 — Hasan to Sakib, 2 runs', 'two without zone stays plain');
  eq(bs[0].kind, 'four', 'kind four'); ok(bs[0].isBoundary && bs[0].isFour, 'boundary flags');
});

test('wides and no-balls: wording, free-hit note, free-hit ball prefix', () => {
  const bs = balls(mixedInnings());
  eq(bs[2].text, '0.3 — Hasan to Rahim, wide, 2 runs in all', 'wide with extra run');
  eq(bs[2].kind, 'wide', 'wide kind'); eq(bs[2].isLegal, false, 'wide not legal');
  eq(bs[3].text, '0.3 — Hasan to Karim, no ball, SIX off the bat, over long on — free hit next', 'no-ball six');
  ok(bs[3].isSix && bs[3].isBoundary, 'no-ball six is a boundary');
  eq(bs[4].text, '0.3 — Hasan to Karim, free hit, dot ball', 'free-hit ball is labelled');
  ok(bs[4].freeHit, 'freeHit flag set');
  const st = regState();
  bowl(st, { extraType: 'wide', extraRuns: 0 });
  eq(balls(st)[0].text, '0.1 — Hasan to Karim, wide', 'plain wide');
  bowl(st, { extraType: 'noball', batRuns: 0, extraRuns: 2 });
  eq(balls(st)[1].text, '0.1 — Hasan to Karim, no ball, 2 byes — free hit next', 'no-ball byes');
});

test('wickets: dismissal wording, fielder, out batter score, runs completed', () => {
  const bs = balls(mixedInnings());
  eq(bs[5].text, '0.4 — Hasan to Karim, OUT, caught by Fielder3! Karim 11 (5)', 'caught with fielder + score');
  ok(bs[5].isWicket, 'wicket flag'); eq(bs[5].scoreAfter.wickets, 1, 'wicket counted');
  const st = regState();
  bowl(st, { batRuns: 3 });
  bowl(st, { batRuns: 0, wicket: { type: 'bowled' } }); // Rahim bowled first ball
  eq(balls(st)[1].text, '0.2 — Hasan to Rahim, OUT, bowled! Rahim 0 (1)', 'bowled');
  const st2 = regState();
  bowl(st2, { batRuns: 1, wicket: { type: 'runout', outPlayerId: 'a2', outEnd: 'nonstriker' } });
  eq(balls(st2)[0].text, '0.1 — Hasan to Karim, OUT, run out! Rahim 0 (0) — 1 run completed', 'non-striker run out');
  eq(Commentary.dismissalText({ type: 'lbw' }, NAMES), 'lbw', 'lbw wording');
  eq(Commentary.dismissalText({ type: 'stumped', fielderId: 'b3' }, NAMES), 'stumped by Fielder3', 'stumped wording');
  eq(Commentary.dismissalText({ type: 'hitwicket' }, NAMES), 'hit wicket', 'hit wicket wording');
});

test('retired hurt is not a wicket in commentary', () => {
  const st = regState();
  bowl(st, { batRuns: 2 });
  bowl(st, { batRuns: 0, wicket: { type: 'retiredhurt' } });
  const e = balls(st)[1];
  eq(e.kind, 'retired', 'retired kind'); eq(e.isWicket, false, 'not a wicket');
  has(e.text, 'Karim retires hurt on 2 (2)', 'retired wording');
  eq(e.scoreAfter.wickets, 0, 'wickets unchanged');
});

test('byes, leg-byes and overthrows: wording without false boundaries', () => {
  const st = regState();
  bowl(st, { extraType: 'bye', extraRuns: 2 });
  bowl(st, { extraType: 'legbye', extraRuns: 1 });
  bowl(st, { extraType: 'overthrow', batRuns: 1, extraRuns: 3, shotDirection: 'cover' });
  const bs = balls(st);
  eq(bs[0].text, '0.1 — Hasan to Karim, 2 byes', 'byes');
  eq(bs[1].text, '0.2 — Hasan to Karim, 1 leg-bye', 'leg-bye singular');
  eq(bs[2].text, '0.3 — Hasan to Rahim, 4 runs with overthrows, through the covers', 'overthrow four is not FOUR (leg-bye single crossed the batters)');
  eq(bs[2].isBoundary, false, 'overthrow total is not a boundary');
  eq(bs[2].batterRuns, 4, 'overthrow runs credited to batter');
});

test('boundaries without a zone and every zone phrase', () => {
  const st = regState();
  bowl(st, { batRuns: 4 });
  bowl(st, { batRuns: 6 });
  const bs = balls(st);
  eq(bs[0].text, '0.1 — Hasan to Karim, FOUR, finds the boundary', 'plain four');
  eq(bs[1].text, '0.2 — Hasan to Karim, SIX, clears the rope', 'plain six');
  eq(Commentary.zonePhrase('straight', 'six'), 'over the bowler’s head', 'straight six');
  eq(Commentary.zonePhrase('third-man', 'run'), 'down to third man', 'third man run');
  eq(Commentary.zonePhrase('fine-leg', 'four'), 'down to fine leg', 'fine leg four');
  eq(Commentary.zonePhrase('square-leg', 'six'), 'over square leg', 'square leg six');
  eq(Commentary.zonePhrase('mid-wicket', 'run'), 'through mid-wicket', 'mid-wicket run');
  eq(Commentary.zonePhrase('bogus', 'run'), null, 'unknown zone has no phrase');
  eq(Commentary.zonePhrase(null, 'run'), null, 'no zone, no phrase');
});

test('running score and batter figures agree with the scoring engine', () => {
  const st = mixedInnings();
  const bs = balls(st);
  const sum = Scoring.summary(st);
  const last = bs[bs.length - 1];
  eq(last.scoreAfter.runs, sum.runs, 'final runs agree');
  eq(last.scoreAfter.wickets, sum.wickets, 'final wickets agree');
  eq(last.scoreAfter.overs, sum.overs, 'final overs agree');
  const karim = Scoring.battingCard(st).find(b => b.playerId === 'a1');
  eq(bs[5].batterAfter.runs, karim.runs, 'dismissed batter runs agree');
  eq(bs[5].batterAfter.balls, karim.balls, 'dismissed batter balls agree (wide not faced)');
  eq(bs[0].scoreAfter.runs, 4, 'score after first ball');
  eq(bs[3].scoreAfter.runs, 14, 'score after no-ball six (4+1+2+7)');
});

test('over-end summary: score, over runs, bowler figures; chase equation in a chase', () => {
  const st = mixedInnings();
  const ends = entries(st).filter(e => e.type === 'overEnd');
  eq(ends.length, 1, 'one completed over');
  eq(ends[0].text, 'End of over 1: Alpha 17/1 · 17 off the over · Hasan 1.0-0-16-1', 'over summary');
  const bowlCard = Scoring.bowlingCard(st).find(b => b.playerId === 'b8');
  eq(ends[0].bowlerFigures.runs, bowlCard.runs, 'bowler runs agree (leg-bye excluded)');
  eq(ends[0].bowlerFigures.wickets, bowlCard.wickets, 'bowler wickets agree');
  const chase = regState({ target: 40 });
  for (let i = 0; i < 6; i++) bowl(chase, { batRuns: 1 });
  const chaseEnd = entries(chase).filter(e => e.type === 'overEnd')[0];
  has(chaseEnd.text, 'Need 34 off 24 balls', 'chase equation after over 1');
  const maiden = regState();
  for (let i = 0; i < 6; i++) bowl(maiden, { extraType: i === 0 ? 'bye' : null, extraRuns: i === 0 ? 2 : 0 });
  const mEnd = entries(maiden).filter(e => e.type === 'overEnd')[0];
  has(mEnd.text, 'Hasan 1.0-1-0-0', 'bye does not break the maiden in figures');
});

test('milestones: fifty, hundred, partnership and team hundred fire on the crossing ball', () => {
  // Strike-aware sequence (singles + over-end swaps keep Karim
  // facing): over 1 Karim 31, over 2 Karim reaches 50 off 10,
  // over 3 Karim 86, over 4 Karim 102 off 19.
  const st = regState({}, Object.assign({}, SETTINGS, { oversPerInnings: 20, maxOversPerBowlerMode: 'off' }));
  [6, 6, 6, 6, 6, 1, 6, 6, 6, 1].forEach(r => bowl(st, { batRuns: r }));
  const fifty = balls(st)[9];
  ok(fifty.milestones.some(m => m.type === 'fifty'), 'fifty milestone');
  has(fifty.text, 'Fifty for Karim (50 off 10). 50 partnership (50 off 10)!', 'fifty + partnership wording');
  ok(fifty.milestones.some(m => m.type === 'partnership'), '50 partnership on same ball');
  eq(balls(st)[8].milestones.length, 0, 'no milestone before the crossing');
  [1, 6, 1, 6, 6, 6, 6, 6, 1, 6, 6, 4].forEach(r => bowl(st, { batRuns: r }));
  const all = balls(st);
  const hundred = all[all.length - 1];
  ok(hundred.milestones.some(m => m.type === 'hundred'), 'hundred milestone');
  has(hundred.text, 'Hundred for Karim (102 off 19)', 'hundred wording');
  // Team hundred crosses one ball earlier (95 -> 101 on a six,
  // Karim 98), the batter's hundred on the next ball.
  ok(all[all.length - 2].milestones.some(m => m.type === 'teamHundred'), 'team hundred milestone');
  has(all[all.length - 2].text, 'Team hundred up for Alpha!', 'team hundred wording');
});

test('milestones: five-wicket haul fires on the fifth wicket', () => {
  const st = regState();
  for (let i = 0; i < 5; i++) bowl(st, { batRuns: 0, wicket: { type: 'bowled' } });
  const bs = balls(st);
  eq(bs[4].milestones.filter(m => m.type === 'fiveWickets').length, 1, 'five-for on 5th wicket');
  has(bs[4].text, 'Five-wicket haul for Hasan!', 'five-for wording');
  eq(bs[3].milestones.filter(m => m.type === 'fiveWickets').length, 0, 'not before');
  const runoutSt = regState();
  bowl(runoutSt, { batRuns: 0, wicket: { type: 'runout' } });
  eq(balls(runoutSt)[0].milestones.length, 0, 'run out never builds a haul');
});

test('dot-streak note from the third consecutive dot', () => {
  const st = regState();
  bowl(st, { batRuns: 0 }); bowl(st, { batRuns: 0 }); bowl(st, { batRuns: 0 }); bowl(st, { batRuns: 0 });
  bowl(st, { batRuns: 1 }); bowl(st, { batRuns: 0 });
  const bs = balls(st);
  hasNot(bs[1].text, 'dots in a row', 'no note at two dots');
  has(bs[2].text, '3 dots in a row', 'note at three dots');
  has(bs[3].text, '4 dots in a row', 'note counts up');
  hasNot(bs[5].text, 'dots in a row', 'streak resets after a run');
});

test('innings-end line: overs used up, target reached, all out', () => {
  const oneOver = regState({}, Object.assign({}, SETTINGS, { oversPerInnings: 1 }));
  for (let i = 0; i < 6; i++) bowl(oneOver, { batRuns: 1 });
  const end1 = entries(oneOver).filter(e => e.type === 'inningsEnd');
  eq(end1.length, 1, 'innings-end entry present');
  eq(end1[0].text, 'Innings complete: Alpha 6/0 (1.0 ov) — overs used up', 'overs wording');
  const chase = regState({ target: 5 });
  bowl(chase, { batRuns: 6 });
  const end2 = entries(chase).filter(e => e.type === 'inningsEnd')[0];
  has(end2.text, 'target reached', 'target wording');
  const live = regState();
  bowl(live, { batRuns: 1 });
  eq(entries(live).filter(e => e.type === 'inningsEnd').length, 0, 'no end line while live');
});

test('empty innings renders nothing; latest/recent helpers behave', () => {
  const st = regState();
  eq(entries(st).length, 0, 'no entries');
  eq(Commentary.commentaryHTML(st, NAMES, OPTS), '', 'no feed HTML');
  eq(Commentary.latestCommentaryHTML(st, NAMES, OPTS), '', 'no latest HTML');
  eq(Commentary.latestEntry(st, NAMES, OPTS), null, 'no latest entry');
  const m = mixedInnings();
  eq(Commentary.latestEntry(m, NAMES, OPTS).ballLabel, '0.6', 'latest is the last ball');
  const recent = Commentary.recentEntries(m, NAMES, OPTS, 3);
  eq(recent.map(r => r.ballLabel).join(','), '0.6,0.5,0.4', 'recent is newest first');
});

test('legacy balls (no shotDirection anywhere) commentate without zone phrases', () => {
  const raw = [
    { batRuns: 4, extraType: null, extraRuns: 0, wicket: null, bowlerId: 'b8', strikerId: 'a1', nonStrikerId: 'a2' },
    { batRuns: 1, extraType: null, extraRuns: 0, wicket: null, bowlerId: 'b8', strikerId: 'a1', nonStrikerId: 'a2' }
  ];
  const st = Scoring.replay(Scoring.configForInnings({
    battingTeamId: 'A', bowlingTeamId: 'B', battingOrder: XI_A, bowlingXI: XI_B,
    openingStrikerId: 'a1', openingNonStrikerId: 'a2', openingBowlerId: 'b8', target: null
  }, SETTINGS, NAMES), raw);
  const bs = balls(st);
  eq(bs.length, 2, 'legacy balls commentate');
  eq(bs[0].text, '0.1 — Hasan to Karim, FOUR, finds the boundary', 'no invented zone');
  eq(st.totalRuns, 5, 'commentary derivation does not mutate the score');
});

test('swap events produce no commentary and do not disturb labels', () => {
  const st = regState();
  bowl(st, { batRuns: 1 }); // Karim crosses; Rahim to face
  const sw = Scoring.applySwap(st, { type: 'swap', at: '2026-12-09T00:00:00Z' });
  ok(sw.ok, 'swap applied');
  bowl(st, { batRuns: 2 }); // Karim faces again after the swap
  const bs = balls(st);
  eq(bs.length, 2, 'swap adds no entry');
  eq(bs[1].ballLabel, '0.2', 'label counts balls only');
  eq(bs[1].text, '0.2 — Hasan to Karim, 2 runs', 'swap reflected via ball snapshot');
});

test('super-over innings commentate like regulation innings', () => {
  const meta = Scoring.buildSuperOverMeta({
    round: 1, part: 2, battingTeamId: 'B', bowlingTeamId: 'A',
    batters: ['b1', 'b2', 'b3'], bowlingXI: XI_A, bowlerId: 'a8', target: 10
  });
  const st = Scoring.createState(Scoring.configForInnings(meta, SETTINGS, NAMES));
  bowl(st, { batRuns: 6, shotDirection: 'straight' });
  bowl(st, { batRuns: 4, shotDirection: 'cover' }); // target reached
  const bs = balls(st);
  eq(bs[0].text, '0.1 — A8 to B1, SIX, over the bowler’s head', 'super-over six');
  const end = entries(st).filter(e => e.type === 'inningsEnd')[0];
  has(end.text, 'target reached', 'super-over chase ends with target line');
});

test('determinism: same balls, same commentary, every time', () => {
  const st = mixedInnings();
  eq(JSON.stringify(entries(st)), JSON.stringify(entries(st)), 'entries are deterministic');
  eq(Commentary.commentaryHTML(st, NAMES, OPTS), Commentary.commentaryHTML(st, NAMES, OPTS), 'HTML is deterministic');
});

test('HTML: latest strip, over grouping (latest first), classes, escaping', () => {
  const st = mixedInnings();
  bowl(st, { batRuns: 3 }); // over 2 begins
  const html = Commentary.commentaryHTML(st, NAMES, OPTS);
  has(html, 'commentary-feed', 'feed wrapper');
  ok(html.indexOf('Over 2') < html.indexOf('Over 1'), 'latest over first');
  has(html, 'commentary-wicket', 'wicket line class');
  has(html, 'commentary-four', 'four line class');
  has(html, 'commentary-six', 'no-ball six line class');
  has(html, 'commentary-over-end', 'over-end line class');
  has(html, '<span class="commentary-ball">0.1</span>', 'ball label chip');
  has(html, '<span class="commentary-score">17/1</span>', 'score after over 1 shown');
  const latest = Commentary.latestCommentaryHTML(st, NAMES, OPTS);
  has(latest, 'commentary-latest', 'latest wrapper');
  has(latest, '1.1 — ', 'latest carries the full labelled line');
  const evil = Object.assign({}, NAMES, { a1: '<script>alert(1)</script>' });
  const st2 = regState();
  bowl(st2, { batRuns: 4 });
  const evilHTML = Commentary.commentaryHTML(st2, evil, { teamName: '<b>Alpha</b>' });
  hasNot(evilHTML, '<script>', 'player name escaped');
  has(evilHTML, '&lt;script&gt;', 'escaped form present');
  hasNot(Commentary.latestCommentaryHTML(st2, evil, OPTS), '<script>', 'latest escaped too');
});

test('UI wiring: load order, scorecard + scoring hooks, token-only styles', () => {
  const root = path.join(__dirname, '..');
  const index = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  const scoringAt = index.indexOf('js/scoring.js');
  const commentaryAt = index.indexOf('js/commentary.js');
  const appAt = index.indexOf('js/app.js');
  ok(scoringAt !== -1 && commentaryAt > scoringAt && appAt > commentaryAt, 'commentary loads after scoring, before app');
  const app = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf8');
  has(app, 'Commentary.latestCommentaryHTML', 'latest line wired');
  has(app, 'Commentary.commentaryHTML', 'full feed wired');
  has(app, "'<h3>' + T('match.commentary') + '</h3>'", 'scorecard section heading (localized since v9.23.0)');
  has(app, 'hideLatest: true', 'scoring scorecard hides the duplicate latest strip');
  const css = fs.readFileSync(path.join(root, 'public/css/styles.css'), 'utf8');
  has(css, '.commentary-latest', 'latest styles');
  has(css, '.commentary-line.commentary-wicket', 'wicket line styles');
  has(css, '.commentary-scroll { max-height: none', 'print expands the feed');
  const mod = fs.readFileSync(path.join(root, 'public/js/commentary.js'), 'utf8');
  ok(!/#[0-9A-Fa-f]{6}\b/.test(mod), 'module carries no hard-coded colours');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  has(pkg.scripts.test, 'tests/commentary.test.js', 'suite runs in npm test');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
