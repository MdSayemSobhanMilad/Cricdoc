/*
 * tests/shareimage.test.js — Node tests for js/shareimage.js:
 * shareable standings/stats images (FR-SHA-04…06). Models are
 * built from the same Points/Stats aggregates the tabs show;
 * SVG artwork is checked for content, escaping, form badges,
 * group sections, leader highlighting, dynamic height and
 * WCAG-AA text contrast on the fixed palette pairs.
 * Run: node tests/shareimage.test.js
 */
'use strict';

const ShareImage = require('../public/js/shareimage.js');
const Points = require('../public/js/points.js');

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
function lacks(hay, needle, msg) { ok(hay.indexOf(needle) === -1, msg || ('unexpected: ' + needle)); }

const settings = { pointsWin: 2, pointsTie: 1, pointsNoResult: 1, tiebreakers: ['nrr', 'headToHead', 'wins'] };
function inn(teamId, runs, wkts, balls, quota) {
  return { teamId, runs, wickets: wkts, legalBalls: balls, allOut: wkts >= 10, oversQuota: quota || 20 };
}
function doneMatch(id, a, b, winner, date) {
  return {
    id, teamAId: a, teamBId: b, status: 'completed', date,
    createdAt: date + 'T00:00:00Z', updatedAt: date + 'T00:00:00Z',
    result: {
      type: 'win', winnerTeamId: winner,
      innings: [inn(a, winner === a ? 180 : 120, 5, 120), inn(b, winner === b ? 181 : 121, 6, 120)]
    }
  };
}

const tournament = {
  id: 't1', name: 'Fronture <Cup> & Friends',
  teams: [
    { id: 'a', name: 'Alpha Royals', color: '#1B4F9C' },
    { id: 'b', name: 'Beta Strikers' },
    { id: 'c', name: 'Gamma XI With A Very Long Name Indeed' }
  ]
};
const matches = [
  doneMatch('m1', 'a', 'b', 'a', '2026-12-01'),
  doneMatch('m2', 'a', 'c', 'a', '2026-12-02'),
  doneMatch('m3', 'b', 'c', 'b', '2026-12-03'),
  { id: 'm4', teamAId: 'a', teamBId: 'b', status: 'upcoming', date: '2026-12-20' }
];

test('standings model: order, points and form come from the points engine', () => {
  const m = ShareImage.standingsModel(tournament, matches, settings, { now: '2026-12-10T12:00:00', url: 'https://example.com/#/tournament/t1' });
  eq(m.groups.length, 1);
  eq(m.groups[0].name, null);
  const rows = m.groups[0].rows;
  eq(rows[0].name, 'Alpha Royals');
  eq(rows[0].Pts, 4);
  eq(rows[0].P, 2);
  eq(rows[0].form.join(','), 'W,W', 'form oldest→newest');
  eq(rows[2].form.join(','), 'L,L');
  eq(m.completed, 3);
  eq(m.totalMatches, 4);
  eq(m.dateLabel, '10 Dec 2026');
  // Model agrees with Points directly.
  const direct = Points.computePointsTable(tournament.teams, matches, settings);
  eq(rows.map(r => r.teamId).join(','), direct.map(r => r.teamId).join(','));
  eq(rows[0].NRR, direct[0].NRR);
});

test('standings model: colours, initials and AA text pairing', () => {
  const m = ShareImage.standingsModel(tournament, matches, settings, {});
  const alpha = m.groups[0].rows[0];
  eq(alpha.color, '#1B4F9C', 'explicit colour kept');
  eq(alpha.initials, 'AR');
  eq(alpha.textOn, '#FFFFFF');
  const beta = m.groups[0].rows.filter(r => r.teamId === 'b')[0];
  ok(/^#[0-9A-F]{6}$/i.test(beta.color), 'auto colour is a hex');
  ok(beta.color !== alpha.color, 'auto colour distinct from explicit');
});

test('standings SVG: standalone artwork with table, badges and escaping', () => {
  const m = ShareImage.standingsModel(tournament, matches, settings, { url: 'https://example.com/#/tournament/t1' });
  const svg = ShareImage.standingsSvg(m);
  has(svg, '<svg xmlns="http://www.w3.org/2000/svg" width="1200"');
  has(svg, 'viewBox="0 0 1200 ');
  has(svg, 'Fronture &lt;Cup&gt; &amp; Friends', 'tournament name escaped');
  lacks(svg, '<Cup>');
  has(svg, 'Alpha Royals');
  has(svg, 'Gamma XI With A Very Long…', 'long team name truncated');
  has(svg, 'Points table');
  has(svg, '3 teams · 3 of 4 matches played');
  has(svg, '>W</text>', 'form W badge');
  has(svg, '>L</text>', 'form L badge');
  has(svg, ShareImage.COLORS.brand, 'leader bar / brand accent');
  has(svg, 'example.com/#/tournament/t1', 'footer link without scheme');
  has(svg, 'Made with CricMan');
  // Height fits 3 rows: parse it and check the footer sits inside.
  const h = Number(svg.match(/height="(\d+)"/)[1]);
  ok(h > 400 && h < 700, 'height sane: ' + h);
});

test('standings SVG: grouped tournaments get one card per group', () => {
  const gt = {
    id: 'tg', name: 'Grouped Cup',
    teams: [
      { id: 'a', name: 'A1', group: 'Group A' }, { id: 'b', name: 'A2', group: 'Group A' },
      { id: 'c', name: 'B1', group: 'Group B' }, { id: 'd', name: 'B2', group: 'Group B' }
    ]
  };
  const gm = [doneMatch('g1', 'a', 'b', 'a', '2026-12-01'), doneMatch('g2', 'c', 'd', 'd', '2026-12-01')];
  const m = ShareImage.standingsModel(gt, gm, settings, {});
  eq(m.groups.length, 2);
  eq(m.groups[0].name, 'Group A');
  eq(m.groups[1].rows[0].name, 'B2', 'group winner first');
  const svg = ShareImage.standingsSvg(m);
  has(svg, '>Group A</text>');
  has(svg, '>Group B</text>');
  const single = ShareImage.standingsSvg(ShareImage.standingsModel(tournament, matches, settings, {}));
  ok(Number(svg.match(/height="(\d+)"/)[1]) > Number(single.match(/height="(\d+)"/)[1]), 'grouped image is taller');
});

test('standings SVG: no teams yet renders an explained empty state', () => {
  const m = ShareImage.standingsModel({ id: 'x', name: 'Empty Cup', teams: [] }, [], settings, {});
  eq(m.hasTeams, false);
  const svg = ShareImage.standingsSvg(m);
  has(svg, 'Add teams to this tournament');
  const cap = ShareImage.standingsCaption(m);
  has(cap, 'Empty Cup — Points table');
});

test('standings SVG: five form badges fit inside the table card', () => {
  const many = [];
  for (let i = 0; i < 6; i++) many.push(doneMatch('x' + i, 'a', 'b', i % 2 ? 'b' : 'a', '2026-12-0' + (i + 1)));
  const svg = ShareImage.standingsSvg(ShareImage.standingsModel(tournament, many, settings, {}));
  const badgeXs = [...svg.matchAll(/<rect x="(\d+)" y="\d+" width="30" height="28" rx="14"/g)].map(m => Number(m[1]));
  eq(badgeXs.length, 10, 'two teams × five badges');
  ok(Math.max(...badgeXs) + 30 <= 1128, 'rightmost badge inside the inner table (got ' + (Math.max(...badgeXs) + 30) + ')');
});

test('standings caption: leader lines plus the link, no markup', () => {
  const m = ShareImage.standingsModel(tournament, matches, settings, { url: 'https://example.com/#/tournament/t1' });
  const cap = ShareImage.standingsCaption(m);
  has(cap, '1. Alpha Royals — 4 pts (NRR +');
  has(cap, 'Full table on CricMan: https://example.com/#/tournament/t1');
  has(cap, 'Fronture <Cup> & Friends — Points table', 'caption is plain text: the name stays verbatim');
});

test('stats model: caps, top-5 slicing and null-safe figures', () => {
  const stats = {
    completedMatches: 3,
    leaders: {
      mostRuns: { name: 'Sayem <Milad>', teamName: 'Alpha Royals', runs: 210, inns: 3 },
      mostWickets: { name: 'Rafi', teamName: 'Beta Strikers', wkts: 9, inns: 3 }
    },
    batting: [
      { name: 'Sayem <Milad>', teamName: 'Alpha Royals', runs: 210, inns: 3, hs: 88, hsNotOut: true, sr: 155.5, ave: 105 },
      { name: 'Noor', teamName: 'Gamma', runs: 90, inns: 3, hs: 40, hsNotOut: false, sr: null, ave: null },
      { name: 'P3', runs: 80, inns: 2, hs: 30, sr: 100, ave: 40 },
      { name: 'P4', runs: 70, inns: 2, hs: 30, sr: 100, ave: 40 },
      { name: 'P5', runs: 60, inns: 2, hs: 30, sr: 100, ave: 40 },
      { name: 'P6', runs: 50, inns: 2, hs: 30, sr: 100, ave: 40 }
    ],
    bowling: [
      { name: 'Rafi', teamName: 'Beta Strikers', wkts: 9, inns: 3, bbi: '4/21', econ: 5.25, ave: 12.5 },
      { name: 'Pacer', teamName: 'Alpha', wkts: 4, inns: 2, bbi: null, econ: null, ave: null }
    ]
  };
  const mvp = {
    leader: { name: 'Sayem <Milad>', teamName: 'Alpha Royals', total: 412, runs: 210, wickets: 3, momCount: 2 },
    rows: [
      { rank: 1, name: 'Sayem <Milad>', teamName: 'Alpha Royals', total: 412, runs: 210, wickets: 3, momCount: 2 },
      { rank: 2, name: 'Rafi', teamName: 'Beta Strikers', total: 300, runs: 40, wickets: 9, momCount: 1 },
      { rank: 3, name: 'Zero', teamName: 'Gamma', total: 0, runs: 0, wickets: 0, momCount: 0 }
    ]
  };
  const m = ShareImage.statsModel(tournament, stats, mvp, { url: 'https://example.com/#/tournament/t1?tab=stats' });
  eq(m.batters.length, 5, 'top 5 only');
  eq(m.batters[0].hs, '88*');
  eq(m.batters[1].sr, '—', 'null SR renders as dash');
  eq(m.bowlers[1].bbi, '—');
  eq(m.mvpRows.length, 2, 'zero-point MVP rows dropped');
  eq(m.orangeCap.runs, 210);
  eq(m.mvpLeader.total, 412);
  const cap = ShareImage.statsCaption(m);
  has(cap, 'Orange Cap: Sayem <Milad> — 210 runs');
  has(cap, 'MVP leader: Sayem <Milad> — 412 pts');
});

test('stats SVG: cap cards, leader tables, MVP strip and escaping', () => {
  const stats = {
    completedMatches: 3,
    leaders: {
      mostRuns: { name: 'Sayem <Milad>', teamName: 'Alpha', runs: 210, inns: 3 },
      mostWickets: { name: 'Rafi', teamName: 'Beta', wkts: 9, inns: 3 }
    },
    batting: [{ name: 'Sayem <Milad>', runs: 210, inns: 3, hs: 88, sr: 155.5, ave: 105 }],
    bowling: [{ name: 'Rafi', wkts: 9, inns: 3, bbi: '4/21', econ: 5.25, ave: 12.5 }]
  };
  const mvp = { leader: { name: 'Sayem <Milad>', total: 412, runs: 210, wickets: 3, momCount: 2 }, rows: [{ rank: 1, name: 'Sayem <Milad>', teamName: 'Alpha', total: 412, runs: 210, wickets: 3, momCount: 2 }] };
  const svg = ShareImage.statsSvg(ShareImage.statsModel(tournament, stats, mvp, {}));
  has(svg, 'ORANGE CAP · MOST RUNS');
  has(svg, 'PURPLE CAP · MOST WKTS');
  has(svg, 'MVP LEADER');
  has(svg, 'Top batters');
  has(svg, 'Top bowlers');
  has(svg, 'MVP leaderboard');
  has(svg, '210 runs · 3 inns');
  has(svg, '412 pts · 210 runs · 3 wkts');
  has(svg, 'Sayem &lt;Milad&gt;', 'player name escaped');
  lacks(svg, '<Milad>');
  has(svg, '3 matches played');
});

test('stats SVG: empty stats still render with placeholders', () => {
  const m = ShareImage.statsModel(tournament, { completedMatches: 0, leaders: {}, batting: [], bowling: [] }, null, {});
  eq(m.orangeCap, null);
  eq(m.mvpLeader, null);
  const svg = ShareImage.statsSvg(m);
  has(svg, 'After the first match');
  has(svg, 'No figures yet.');
  lacks(svg, 'MVP leaderboard —', 'no MVP strip without rows');
});

test('share card HTML: preview, caption and all four actions', () => {
  const m = ShareImage.standingsModel(tournament, matches, settings, {});
  const html = ShareImage.shareImageCardHTML({
    kind: 'standings', svg: ShareImage.standingsSvg(m),
    caption: ShareImage.standingsCaption(m), url: 'https://example.com'
  });
  has(html, 'data-shareimg-kind="standings"');
  has(html, 'share-image-preview');
  has(html, 'data-shareimg-png');
  has(html, 'Download PNG');
  has(html, 'data-shareimg-svg');
  has(html, 'data-shareimg-copy');
  has(html, 'data-shareimg-native');
  has(html, 'Alpha Royals — 4 pts', 'caption inside the card');
  const statsHtml = ShareImage.shareImageCardHTML({ kind: 'stats', svg: '<svg></svg>', caption: 'x' });
  has(statsHtml, 'Share the stats leaders');
});

test('helpers: slugify, NRR formatting and truncation', () => {
  eq(ShareImage.slugify('Fronture Cup 2026!'), 'fronture-cup-2026');
  eq(ShareImage.slugify('  '), 'cricman');
  eq(ShareImage.fmtNrr(1.23456), '+1.235');
  eq(ShareImage.fmtNrr(-0.5), '-0.500');
  eq(ShareImage.truncate('Alpha Royals', 5), 'Alph…');
  eq(ShareImage.truncate('Alpha', 10), 'Alpha');
});

test('palette pairs used on the artwork meet WCAG AA (4.5:1)', () => {
  function lum(hex) {
    const rgb = hex.replace('#', '').match(/.{2}/g).map(h => {
      const v = parseInt(h, 16) / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  }
  function ratio(a, b) {
    const l1 = lum(a), l2 = lum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }
  const C = ShareImage.COLORS;
  const pairs = [
    ['#FFFFFF', C.formW], ['#FFFFFF', C.formL], ['#FFFFFF', C.formT],
    [C.formNrText, C.formNrBg], [C.ink, C.card], [C.muted, C.card],
    [C.heroMuted, C.navy], [C.brand, C.card], [C.orangeCap, C.card],
    [C.purpleCap, C.card], ['#FFFFFF', C.maroon]
  ];
  pairs.forEach(([fg, bg]) => ok(ratio(fg, bg) >= 4.5, fg + ' on ' + bg + ' = ' + ratio(fg, bg).toFixed(2)));
});

console.log('\nshareimage.test.js: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
