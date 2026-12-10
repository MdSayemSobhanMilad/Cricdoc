# CricMan — Software Requirements Specification (SRS)

## CricMan: Cricket Tournament & Live Scoring Web Application (Server + Local Modes)

| Field | Detail |
|---|---|
| Project | CricMan — cricket tournament & live scoring Next.js web app (vanilla-JS UI in public/) with MySQL server backend |
| Author / Owner | Md Sayem Sobhan Milad |
| Repository | https://github.com/MdSayemSobhanMilad/Cricdoc (standalone self-hosted project) |
| Document version | 2.21.0 |
| Date | 10 December 2026 |
| Application version | v9.22.0 (big-button scorer pad: a per-device Big buttons toggle on the scoring page enlarges the whole scoring surface — run buttons, WICKET, extras, batter/bowler picks, shot-direction zones and modal actions — with a sticky thumb-zone Ball card, haptic tap ticks where supported, no double-tap zoom delay, and spoken button labels; button order and ball recording are unchanged and the preference is never match data — see FR-SCO-33…35). v9.21.0 (the record book: a public Records page (`#/records`) over every viewable tournament plus standalone matches with holder cards and top-10 lists for highest team total, highest individual score, best bowling figures, fastest fifty and hundred by balls faced at the crossing ball, most sixes/fours in an innings, most team sixes in an innings, most sixes overall, and lowest completed total excluding successful chases; completed matches only, super overs excluded, name-normalized player/team identity, ties by supporting figure then earliest date, stored `result.innings` summaries feed team totals when no scorecard is loaded; Stats tabs gain a Tournament records card and player profiles badge records held — see FR-STA-20…22). v9.20.0 (team colours + player avatars: every team carries a colour — a 12-colour palette with WCAG-AA text pairing, a custom colour picker and Auto reset on the Teams tab and standalone squads, deterministic distinct auto-assignment for teams saved before colours existed (derived at render, never written back), new teams and tournament creation auto-coloured, clones preserve colours; team avatars, innings-card colour bars, Manhattan/worm series and the head-to-head who-leads bar all wear the teams' colours; players get initial avatars (first + last name) in their team colour across scorecard batting/bowling tables, the scoring crease line, Stats/MVP/MoM tables, the Players page and profiles; PDF scorecards draw a team-colour strip, innings colour bars and per-player initial chips — see FR-UI-08…10). v9.19.0 (rain revised-target calculator: at the innings break or mid-chase the scorer can shorten the chase and set a revised target by a transparent resource model (overs remaining + wickets in hand, labelled DLS-lite, not official DLS) or proportional run-rate scaling; Team 1 is credited only with the resource it used when its innings ended early; revisions are recorded as events in the ball log so replay, undo and redo stay exact; scorecards show the revised target, par score and the live par-score standing, results are judged against par (level on par ties, Team 1's margin measured from par), and NRR credits Team 1 with par over the revised quota — see FR-SCO-30…32). v9.18.0 (fixture scheduling: every match gains an optional start time (`time`, HH:MM local) beside its date and venue, captured on the match and standalone-match forms (a time without a date is rejected) and shown as a 12-hour label on cards, scorecards, setup, the hero next-match card and PDF scorecards; the Fixtures tab opens as a calendar list grouped by day (today/tomorrow labels, per-day counts, undated matches last with an edit hint) with a Table toggle preserving every action, a scheduled-count/next-match summary, and same-start-time clash warnings for venue and team double-bookings (different start times on one day are not clashes; completed matches and TBD teams never clash); home gains a cross-tournament Next match card and schedule-ordered upcoming list; fixture generation accepts a default venue, start time and days-between-rounds (round-robin rounds step from the tournament start date, the final follows the semi-finals by the gap); legacy matches without a time read as Time TBC — see FR-FIX-04…06. v9.17.0 (head-to-head team rivalries: a public Head-to-Head page with a two-team picker and rivalry list, per-pair pages with a wins hero scoreboard, streak line, who-leads bar, team comparison (average/highest/lowest totals, wickets, boundaries), past meetings with scores/results/MoM, live and next meetings, and top performers in the fixture (most runs/wickets/MoM awards, best batting and bowling); teams matched across tournaments by normalized name, completed matches only, super-over deciders count as wins but super-over runs never count; match pages link to their pairing and Stats tabs gain a Rivalries card — see FR-STA-17…19. v9.16.0 shareable live score: every match page gains a Share card with a client-side-generated QR code (dependency-free byte-mode encoder, EC level M), a copyable public scorecard link, a ready-made score message reflecting the current innings/chase/result, native share plus WhatsApp/Telegram/Facebook/X buttons, and a downloadable QR SVG for printing at the ground; the scoring page gains a compact spectator QR strip; sharing never changes permissions — private tournaments stay private — and local mode states its same-device limit honestly — see FR-SHA-01…03. v9.15.0 milestones: live banners for batting marks 50/100/150/200, five-wicket hauls and hat-tricks plus approaching/hat-trick-ball banners on the scorecard and scoring page, a per-innings Milestones list, and a Stats-tab Milestones card with counts and per-category tables across all scored matches, super-over milestones excluded — see FR-STA-14…16. v9.14.0 partnership stats: per-innings Partnerships table on every scorecard — stands with per-batter splits, run rate, score at fall, retired-hurt handling and 50/100 flags — plus a Highest partnerships card on the Stats tab with the top 10 stands and best-by-wicket table across all scored matches, super-over stands excluded — see FR-STA-12…13. v9.13.0 World Cup hub UI redesign: dark navy header with magenta active underline, navy-to-maroon gradient hero with tournament progress stepper and next-match countdown, dashboard match cards with team avatars and countdown pills, standings Form badges from the last five results, visual knockout brackets, navy/magenta chart series and a recolored logo — functionality, data and permissions unchanged — see FR-UI-01…07. v9.12.0 tournament MVP points: per-match impact points plus a 25-point Man of the Match bonus aggregated into an MVP leaderboard with a Player of the Tournament leader card and match-by-match breakdowns on the Stats tab — see FR-STA-10…11. v9.11.0 player career stats across all tournaments: a public Players page with career leaders, a searchable/sortable directory and career batting/bowling/fielding tables, plus per-player profiles with per-tournament breakdowns and match-by-match performances; players matched across tournaments by normalized name — see FR-STA-07…09. v9.10.0 auto ball-by-ball commentary: generated text line per ball under the live score and as a full over-grouped feed on the scorecard, with dismissal detail, shot-direction phrases, milestone flags and end-of-over summaries — see FR-SCO-27…29. v9.9.0 wagon wheels: per-batter and team SVG shot maps drawn from captured shot directions, with boundary styling, zone labels and an explained empty state — see FR-SCO-24…26. v9.8.0 shot-direction capture: optional 8-zone tap after a scoring shot, stored per ball, with last-shot line, chip markers and per-batter zone summaries — see FR-SCO-21…23. v9.7.0 Professional is the only theme: Navy/Dark/Green themes and the header theme picker removed; navbar in professional blue #1E40AF with white text; Professional logo is the standard logo — see FR-UI-01…05. v9.6.0 added the Professional theme: restrained corporate ink/slate palette with royal-blue accent, tighter radii, tabular numerals, zebra tables; v9.5.0 match charts: Manhattan + worm on the match and scoring pages — see FR-SCO-18…20; v9.4.0 super-over decider for tied matches — see FR-SCO-14…17; v9.3.0 moved to Next.js 16.5.1 + mysql2 ^3.25.0; v9.2.0 three switchable themes — Navy default, Dark, Green — with a header theme picker, per-browser persistence and theme-matched logos; see FR-UI-01…04. Earlier: v9.1.1 light UI restored to the pre-v9.1.0 layout with the CricMan palette — navy #0B132B, slate #3A506B, cream #F0EFE0 — logo recolored to match; v9.1.0 CricMan rebrand: logo SVG mark with PNG/favicon derivatives, brand name CricMan in header/title/login/PDF footer; storage keys unchanged; v9.0.1 standalone cleanup; v9.0.0 Next.js + MySQL migration — see FR-API-15/16/17)) |
| Technology | Next.js 15 (App Router, JavaScript) serving a plain HTML5/CSS3/vanilla-JavaScript single-page UI preserved unchanged in `public/` (ES5-style UMD modules; no frontend framework rewrite, no external/CDN resources). Server code: Next.js route handler (`app/api/[...path]/route.js`) over `lib/` (dispatcher, handlers, MySQL data layer). Build: `npm run build`; run: `npm start` |
| Data storage | Server mode: MySQL 8 (JSON documents) via the `mysql2` driver — self-hosted on the server (MySQL 8 reachable by `DATABASE_URL`); Local mode: browser `localStorage` (session in `sessionStorage`) |
| Deployment | Self-hosted VPS (Ubuntu: Node.js + MySQL + Apache reverse proxy + PM2 + Let's Encrypt, `npm run build` then `npm start` — Appendix D) |

---

## Table of Contents

1. Introduction
2. Overall Description
3. Functional Requirements
4. External Interface Requirements
5. Data Requirements
6. Non-Functional Requirements
7. Permission Matrix
8. Business Rules Summary
9. Verification & Validation
10. Limitations & Future Enhancements
11. Appendices

---

## 1. Introduction

### 1.1 Purpose

This document specifies the complete software requirements of CricMan, the cricket tournament & live scoring web application. It describes what the system does, who may do what, the configurable cricket rules it enforces, the data it stores, and the quality constraints it satisfies. It serves as the reference for users (tournament organizers, scorers, spectators), maintainers, and future enhancement work.

### 1.2 Scope

The system is a web application for managing cricket tournaments and scoring matches ball-by-ball in real time. It runs in two modes, auto-detected at load: **server mode** (deployed on a server; data saved server-side in MySQL; every browser/device sees the same live data) and **local mode** (opening `index.html` in any modern browser, including from `file://`, fully offline; data in the browser only). In scope:

- Public, no-login browsing of tournaments, fixtures, points tables, statistics, live and completed scorecards.
- Authenticated tournament creation and management (teams, players, fixtures, settings).
- Standalone matches: one-off matches arranged without a tournament, with their own teams and players.
- Delegation: owners assign co-owners (full owner parity), co-organizers, scorers, and viewers; per-match scorer assignment.
- Ball-by-ball live scoring with a complete cricket rules engine, unlimited undo/redo while a match is live, a swap-batters control, and live updates (cross-tab in local mode; across devices in server mode).
- Points tables with Net Run Rate (NRR), tournament statistics (most runs / most wickets), and automatic Man of the Match calculation.
- Downloadable PDF scorecards generated in the browser.
- JSON export/import for backup and migration (including local → server); deletion and factory-reset facilities.
- Server mode: server-side authentication (bcrypt + JWT), server-enforced permissions, version-checked score writes safe for multiple simultaneous scorers, and watermark-based live synchronization (Section 3.20).

Out of scope: payments, messaging, ball-tracking/video features, and push-based (WebSocket) real-time transport (server sync is polling-based).

### 1.3 Definitions & Abbreviations

| Term | Meaning |
|---|---|
| SRS | Software Requirements Specification (this document) |
| SPA | Single-Page Application (hash-routed) |
| XI | The playing eleven (or configured players-per-team) selected for a match |
| CRR / RRR | Current Run Rate / Required Run Rate |
| NRR | Net Run Rate |
| MoM | Man of the Match (Player of the Match) |
| TBD | To Be Decided (knockout slot whose teams are not yet known) |
| NR | No Result (match abandoned, e.g. washout) |
| FoW | Fall of Wickets |
| BBI | Best Bowling in an Innings (e.g. 4/18) |
| HS | Highest Score (HS* = not out) |
| Owner | The user who created a tournament (or a standalone match) |
| Assignee | A user assigned to a tournament as co-owner, co-organizer, scorer, or viewer |
| Co-owner | An assignee with full owner parity: every tournament-scoped action the owner can perform, including deleting the tournament |
| Standalone match | A one-off match arranged without a tournament; carries its own two teams and player pool |
| Swap event | A non-ball event-log entry recording that the scorer swapped the striker/non-striker ends |
| Server mode | App served over HTTP(S) with a reachable `/api`; data in MySQL, shared across devices |
| Local mode | App opened from `file://` or a static host without the API; data in browser `localStorage` only |
| Watermark | ISO timestamp a client last synced to; `/api/changes` returns everything changed since it |
| Tombstone | Server-side deletion marker (`id`, `kind`, `at`) so polling clients learn of deletions |
| Score version | Monotonic integer on each score record; writes must present the expected version (optimistic concurrency) |
| Dataset epoch | Server-side generation counter embedded in JWTs; import/reset bumps it, invalidating old tokens |

### 1.4 References

1. Project repository: https://github.com/MdSayemSobhanMilad/Cricdoc
2. `README.md` in the repository (run instructions, schema, permission matrix).
3. Source modules: frontend `public/js/scoring.js`, `public/js/points.js`, `public/js/settings.js`, `public/js/stats.js`, `public/js/storage.js`, `public/js/auth.js`, `public/js/permissions.js`, `public/js/scrollkeeper.js`, `public/js/pdf.js`, `public/js/config.js`, `public/js/backend.js`, `public/js/app.js` with `public/index.html` + `public/css/styles.css`; server API: one Next.js catch-all route handler (`app/api/[...path]/route.js`) adapting requests to the shared dispatcher `lib/dispatch.js`, plus `lib/db.js`, `lib/auth.js`, `lib/handlers.js`, `lib/http.js`; Next.js shell `app/layout.js`, `app/page.js`, `next.config.mjs`.
4. Test suites: `tests/scoring.test.js`, `tests/storage.test.js`, `tests/stats.test.js`, `tests/scroll.test.js`, `tests/pdf.test.js`, `tests/api.test.js`, `tests/backend-race.test.js`, `tests/mysqldb.test.js`, `tests/nextapi.test.js`, `tests/theme.test.js`, `tests/superover.test.js`, `tests/charts.test.js`, `tests/shotdirection.test.js` (311 automated tests).
5. Next.js 15 documentation (App Router route handlers, `next build`/`next start`) and MySQL 8 / `mysql2` driver documentation.

### 1.5 Document Conventions

- Functional requirements are numbered `FR-<AREA>-<NN>`; non-functional requirements `NFR-<AREA>-<NN>`.
- "Shall" denotes a mandatory requirement. All requirements in Section 3 are implemented in application v8 unless explicitly marked as a limitation in Section 10. Requirements in Sections 3.1–3.19 and 3.21 apply to both modes unless stated; Section 3.20 (FR-API) applies to server mode.
- Priority is uniform (all requirements are core to the delivered product); ordering within a subsection is logical, not priority-based.

---

## 2. Overall Description

### 2.1 Product Perspective

The product is a static web application with an optional server tier. In **local mode** the browser is the runtime, `localStorage` is the database, and JSON export/import is the data-exchange mechanism. In **server mode** the same frontend is served by the Next.js server alongside its API route handler backed by MySQL; the server is the source of truth and every device renders from a synced in-memory cache. The architecture is modular:

- **Pure engines** (no DOM access, independently testable in Node): scoring engine, points/NRR calculator, statistics/MoM calculator, settings resolver, PDF generator, scroll-preservation helper.
- **Storage layer**: schema, seeding/migration, CRUD, undo/redo stacks, export/import, activity logging (local mode); pure score operations (`scoreOps`) shared with the server backend.
- **Auth & permissions layer**: session handling and a central `can(action, resource)` authorization helper — the same UMD module is required by the API, so server enforcement cannot drift from client rules.
- **Backend layer** (`js/backend.js`): mode detection (probe `/api/health`), local/server facades with identical read APIs, server bootstrap + 5 s watermark polling, and version-checked score writes with 409 recompute-and-retry.
- **Server API layer** (`app/api/[...path]/route.js` + `lib/`): Next.js route handler adapting requests to the shared dispatcher; MySQL data access (JSON documents, version-checked scores, tombstones; `mysql2` driver — FR-API-17), bcrypt/JWT auth with dataset-epoch invalidation, and endpoint handlers that re-check every permission server-side.
- **Presentation layer**: hash-routed SPA views, scoring pad UI, toasts/modals, live refresh (cross-tab locally; cross-device in server mode).

### 2.2 Product Functions (Summary)

1. Browse tournaments/matches publicly; watch live scorecards update in real time (across tabs in local mode; across devices in server mode).
2. Log in (admin-created accounts only); create and own tournaments; configure rules at global/tournament/match level.
3. Manage teams and players (one-by-one or bulk comma entry), fixtures (round-robin, knockout, manual).
4. Set up matches (toss, playing XIs, batting order) and score ball-by-ball with full cricket rules, undo/redo, and instant persistence.
5. Compute results, points tables with NRR, tournament statistics, and Man of the Match automatically.
6. Download PDF scorecards; export/import JSON backups; delete data; factory reset.
7. Administer users, global settings, and view the activity log (admin).
8. Server mode: share one live dataset across all devices — scorers, co-owners, and spectators each use their own phone/browser; concurrent scoring is version-checked so no ball is lost or double-counted; permissions are enforced on the server (Section 3.20).

### 2.3 User Classes & Characteristics

| Class | Description | Technical level |
|---|---|---|
| Public visitor | Anyone with the app files/URL; no account. Read-only spectator. | Basic |
| Viewer (assigned) | Logged-in user assigned read-only access to a tournament, including private ones. | Basic |
| Scorer | Logged-in user assigned to score matches (tournament-level or per-match). Operates the scoring pad under time pressure, often on a phone. | Basic–intermediate |
| Co-organizer | Trusted helper: edits tournament content, creates matches, assigns scorers. | Intermediate |
| Co-owner | Added by the owner (or another co-owner/admin) with full owner parity: scores, edits, assigns people, deletes the tournament. | Intermediate |
| Owner | Tournament creator; full control of their tournament including assignments and deletion. | Intermediate |
| Admin | System administrator: user management, global settings, all data, activity log, backups, factory reset. | Intermediate |

Permission hierarchy: **Admin > Owner = Co-owner > Co-organizer > Scorer > Viewer > Public** (Section 7).

### 2.4 Operating Environment

- Any modern desktop or mobile browser with JavaScript enabled (Chrome, Edge, Firefox, Safari, Android browsers).
- Local mode: runs from `file://` (double-click `index.html`) or any static host; no internet connection required at runtime.
- Server mode: hosted on your own VPS (Next.js + self-hosted MySQL, Appendix D); clients need an internet connection.
- Responsive, mobile-first layout; scoring pad is thumb-operated.
- Development/test environment: Node.js (`npm test` runs all suites; the API suite uses an in-memory database double, no live services needed).

### 2.5 Design & Implementation Constraints

- C-1: Frontend: only plain HTML, CSS, and vanilla JavaScript served from `public/` — no frontend framework, bundler, transpiler, or external/CDN resources. Server code is a Next.js 15 App Router application (JavaScript) over CommonJS modules in `lib/`; runtime dependencies are `next`, `react`, `react-dom`, `mysql2`, `bcryptjs`, and `jsonwebtoken`.
- C-2: Local mode: no network calls at runtime; all state persists in `localStorage`, the login session in `sessionStorage`. Server mode: state persists server-side in MySQL; the JWT session persists in `sessionStorage`. Mode is auto-detected (FR-API-01); the two modes never mix data.
- C-3: Every ball event shall be persisted immediately (local write, or version-checked server write in server mode), so a refresh or crash mid-match loses nothing.
- C-4: The scoring/points/stats/settings/PDF logic shall be pure (DOM-free) and unit-testable under Node. API handlers shall be testable without HTTP or a real database (injectable DB double).
- C-5: Every write action shall be permission-gated through the central `can(action, resource)` helper, and write handlers shall re-check permission before mutating data. In server mode the server shall re-check with the same `js/permissions.js` module (required, not forked).

### 2.6 Assumptions & Dependencies

- A-1: Local mode: one browser profile holds the authoritative dataset; scorers and spectators who need live sync use tabs of the same browser. Server mode: the MySQL database holds the authoritative dataset; clients sync by polling (see Section 3.20 and limitations, Section 10).
- A-2: Limited-overs cricket: one innings per side per match. "Test" format means unlimited overs, still one innings per side.
- A-3: Users are trusted within their roles. Local-mode authentication is demo-grade (see Section 6.4); server-mode authentication is server-side (bcrypt + JWT) with server-enforced permissions.
- A-4: Player identity is by name within a tournament; there is no global player registry across tournaments.
- A-5: Server deployment assumes a MySQL 8 database reachable via `DATABASE_URL` and `JWT_SECRET`/`SETUP_TOKEN` environment variables set (Appendix D).

---

## 3. Functional Requirements

### 3.1 Authentication & User Management (FR-AUTH)

- **FR-AUTH-01** — The system shall seed exactly one default administrator account on first load (username `admin`, password `admin123`) and no other accounts or demo data.
- **FR-AUTH-02** — The system shall provide login by username/password; there shall be no public sign-up.
- **FR-AUTH-03** — The system shall store the session in `sessionStorage` (`cricket_session`) so login survives page reloads within the browser session and ends when the browser session ends or the user logs out.
- **FR-AUTH-04** — Deactivated users shall not be able to log in.
- **FR-AUTH-05** — Admins shall be able to create, edit, and delete users; reset passwords; set role (`admin`/`user`); and activate/deactivate accounts (Admin → Users).
- **FR-AUTH-06** — Any logged-in user shall be able to change their own password.
- **FR-AUTH-07** — Passwords shall be stored only as a hash (`passwordHash`), never in plain text (see security limitation, Section 6.4).

### 3.2 Access Control & Assignments (FR-ACC)

- **FR-ACC-01** — The system shall enforce a three-tier access model: Public (not logged in), User (logged in), Admin; plus per-tournament roles Owner (creator), Co-owner, Co-organizer, Scorer, Viewer.
- **FR-ACC-02** — A user who creates a tournament shall automatically become its owner, with no approval step. Any logged-in user may create tournaments.
- **FR-ACC-03** — Owners, co-owners, and co-organizers (within their remit) shall assign existing users to a tournament as co-owner, co-organizer, scorer, or viewer, and shall change an existing assignee's role from the Assignments tab. Granting, changing to/from, or removing the Co-owner role shall be owner-level only (owner/co-owner/admin); co-organizers manage non-co-owner roles only. Assignment shall select only from existing admin-created users; assigning a non-existent user shall be impossible.
- **FR-ACC-04** — Owners/co-owners/co-organizers shall assign one or more scorers per match; assigned scorers may open the live scoring UI for that match.
- **FR-ACC-05** — The Assignments tab ("Assigned to" panel) shall list the Owner (creator) pinned first with no controls, then assignees with role badges (Co-owner, Co-organizer, Scorer, Viewer). Add, role-change, and remove controls shall be visible only to users permitted to manage that assignment; the Co-owner option shall be labelled "Co-owner — full owner access" with a hint that a co-owner can do everything the owner can, including deleting the tournament.
- **FR-ACC-06** — Every action button shall be permission-gated via `can(action, resource)`; actions the viewer cannot perform shall be hidden (never rendered as broken controls).
- **FR-ACC-07** — Private tournaments shall be visible only to their owner, assignees, and admins. Public tournaments shall be visible to everyone.
- **FR-ACC-08** — The permission hierarchy Admin > Owner = Co-owner > Co-organizer > Scorer > Viewer > Public shall be enforced on every write (Section 7).
- **FR-ACC-09** — A co-owner shall have full owner parity for every tournament-scoped action: tournament edit/settings, team/player management, fixture generation, match create/edit/setup/score/delete, scorer assignment, score reset, Man of the Match override, tournament assignment management (including other co-owners), tournament export, and tournament deletion (typed-name confirmation still required). Parity shall be enforced centrally in `can()` and re-checked by write handlers and storage guards (undo/redo, score reset, tournament delete), not only in button visibility.
- **FR-ACC-10** — The original owner (`tournament.ownerId`) shall never be removable or demotable through assignments: assignment add/remove/change operations targeting the owner shall be rejected, and the owner shall not appear as an assignment row. Any assignee (co-owner, co-organizer, scorer, viewer) may remove their own assignment (leave the tournament), immediately losing tournament access. Ownership transfer is out of scope.
- **FR-ACC-11** — Co-owned tournaments shall appear under "My tournaments" on the co-owner's dashboard, labelled Co-owner; other assignments appear under "Assigned to me".

### 3.3 Settings & Rules Configuration (FR-SET)

- **FR-SET-01** — The system shall support three-level settings inheritance: **Global → Tournament → Match**. Effective values resolve from the most specific level that defines them. Standalone matches resolve **Global → Match** (no tournament level).
- **FR-SET-02** — The Settings UI shall show, for each setting, a source badge indicating which level supplied the effective value (global / tournament / match), and a "Reset to global" action that deletes the override.
- **FR-SET-03** — Global defaults shall be editable by admins only (Admin → Settings). Tournament overrides shall be editable by owner/co-owner/co-organizer/admin (Tournament → Settings). Match overrides (overs, players per team, ball type only) shall be editable on the match edit form.
- **FR-SET-04** — Configurable settings and defaults shall be:

| Setting | Default | Notes |
|---|---|---|
| Squad size | 11 | Max players per team squad; enforced on player add |
| Overs per innings | 20 | Blank/null = unlimited (Test-style); presets T20=20, ODI=50, Test=unlimited, Custom=any |
| Players per team (match) | null (inherit squad size) | Match-level override allowed |
| Ball type | white | white / red / pink; cosmetic, shown on match pages |
| Wide penalty | 1 run | 0–5 |
| No-ball penalty | 1 run | 0–5 |
| Free hit after no-ball | On | Toggle |
| Boundary values | 4 and 6 | Editable (four 1–10, six 1–12) |
| Max overs per bowler | Auto = ⌈overs/5⌉ | Modes: auto / custom (default 4) / off |
| Extras enabled | Byes, leg-byes, overthrows all on | Individually toggleable |
| Points: win / tie / no-result | 2 / 1 / 1 | Each 0–10 |
| Bonus point | Off | When on: winner's run rate ≥ 1.25× loser's earns +1 |
| Tiebreaker order | NRR, head-to-head, wins | Reorderable |

- **FR-SET-05** — Changing a setting shall affect subsequently computed behaviour (scoring rules, points table) without corrupting already-recorded ball events; derived state is always recomputed by replaying ball events under the effective settings.
- **FR-SET-06** — The system shall support cloning a tournament's settings into a new tournament (with optional copy of teams/players) for quick reuse.

### 3.4 Tournament Management (FR-TOR)

- **FR-TOR-01** — Authorized users shall create tournaments with: name, format (T20/ODI/Test/Custom), overs, ball type, squad size, start/end dates, points rules (via settings), and visibility (public/private).
- **FR-TOR-02** — Tournaments shall follow the lifecycle **draft → ongoing → completed → archived**, controllable by owner/co-owner/co-organizer/admin.
- **FR-TOR-03** — The tournament page shall provide tabs: Overview, Fixtures, Points Table, Stats, Teams & Players, Settings, Assignments.
- **FR-TOR-04** — The Overview shall summarize status, teams, matches (live/upcoming/completed), and organizer actions permitted for the viewer.
- **FR-TOR-05** — Owners/co-owners/admins shall delete a tournament only after typing its exact name in a confirmation dialog; deletion shall cascade to all its matches, scores, and redo stacks, and write an activity-log entry.

### 3.5 Teams & Players (FR-PLY)

- **FR-PLY-01** — Teams shall be created within a tournament (add/edit/remove) by owner/co-owner/co-organizer/admin.
- **FR-PLY-02** — Players belong to a tournament's player pool and are assigned to a team, with fields: name, team, role (e.g. Batter, Bowler, All-rounder, Wicket-keeper).
- **FR-PLY-03** — The system shall enforce squad size when adding players to a team.
- **FR-PLY-04** — Players shall be addable one by one with an explicit role.
- **FR-PLY-05** — Players shall also be addable in bulk: names separated by commas and/or new lines pasted into a textarea with a team selector. Parsing shall trim whitespace, drop empties, and skip case-insensitive duplicates (within the input and against existing team members). Bulk-added players shall be assigned role **All-rounder** (editable afterwards).
- **FR-PLY-06** — Bulk add shall respect squad size: it adds only up to the limit and reports the outcome precisely (added count, duplicates skipped, names not added due to squad limit).
- **FR-PLY-07** — Player roles are descriptive labels only; in particular, **a wicket-keeper (by role or designation) shall be allowed to bowl**, subject only to the bowling rules in FR-SCO-09.

### 3.6 Fixtures (FR-FIX)

- **FR-FIX-01** — The system shall auto-generate round-robin fixtures using the circle method.
- **FR-FIX-02** — The system shall generate knockout brackets (semi-finals/final) with TBD team slots (null team, labelled e.g. "TBD (A1)"); TBD slots are filled by editing the match once qualifiers are known.
- **FR-FIX-03** — Fixtures shall also be addable, editable, and deletable manually (owner/co-owner/co-organizer/admin), with match date, start time, venue, and overs override.
- **FR-FIX-04 (start time)** — Every match shall carry an optional start time (`time`, canonical `HH:MM` 24-hour local; a legacy `startTime` value is honoured on read), captured beside the date and venue on the tournament match form and the standalone-match create/edit forms. A start time without a date shall be rejected with an explanatory message. Times shall display in 12-hour form (e.g. “2:30 PM”) on match cards, the scorecard and setup headers, the hero next-match card, the home Next match card, and PDF scorecards (appended to the date). Records saved before v9.18.0 have no `time` and shall load unchanged, reading as “Time TBC”. Fixture generation shall accept a default venue, a start time, and days between rounds: round-robin round *n* is dated tournament start + *n* × gap (gap 0 keeps every round on the start date), semi-finals take the tournament end date and the final end date + gap; generated matches remain individually editable.
- **FR-FIX-05 (calendar list & countdowns)** — The Fixtures tab shall open as a **calendar list** grouped by day in schedule order (dated before undated; by date, then start time with time-TBC last within a day, then creation), each day headed by its label (“Today · Thu, 10 Dec 2026”, “Tomorrow · …”, otherwise the weekday date) with total/live/completed counts, and each match showing its start time (or Time TBC), teams, label, venue, result or countdown, status, and the same permission-gated Setup/Score/Edit/Reset/Delete actions as the table. Undated matches shall group last under “Date to be confirmed” with a hint to edit them. A **Table** toggle shall offer the classic fixtures table (Date & time column) with identical actions. Above the list, a summary shall state how many matches are scheduled and name the next match with its schedule and countdown. Countdown labels shall read “Starts in 45 minutes” / “Starts in 2h 15m” on match day, “Starting soon” once a timed start passes on the day, “Awaiting start (was 2:30 PM)” for overdue fixtures, “Tomorrow · 2:30 PM” / “in 3 days · 2:30 PM” ahead, and whole-day labels (“Match day — today”, “Tomorrow”) for date-only fixtures. The home page shall show a **Next match** card (the earliest upcoming fixture today-or-later across every visible tournament and standalone match, else the earliest overdue one) and list upcoming matches in schedule order; match-card countdown pills shall use the same labels.
- **FR-FIX-06 (clash warnings)** — The Fixtures tab shall warn about **same-start-time clashes** among not-yet-completed matches: two matches at the same venue (compared case/whitespace-insensitively) starting at the same date and time, or one team appearing in two matches starting at the same date and time. Each warning shall name both matches with links. Different start times on the same day (a double-header), untimed fixtures, TBD team slots, and completed matches shall never be flagged. Warnings are advisory only — saving is never blocked.

### 3.7 Match Management & Setup (FR-MAT)

- **FR-MAT-01** — Matches shall have: Team A vs Team B (either may be TBD), venue, date, optional start time (FR-FIX-04), overs (override or inherited), tournament link, and assigned scorer(s).
- **FR-MAT-02** — Match states shall be **upcoming → live → completed**. Matches are editable before going live; once live they lock for editing except by admin (scoring corrections use undo/redo/reset per FR-UND).
- **FR-MAT-03** — Match setup shall record the toss (winner + decision), derive the batting-first team, select playing XIs per team (enforcing players-per-team), order the batting line-up (reorderable), and choose opening batters and opening bowler before starting innings 1.
- **FR-MAT-04** — At the innings break, setup shall allow ordering the chasing side's batting line-up and choosing openers/bowler before starting innings 2; the target shall be computed and displayed.
- **FR-MAT-05** — The system shall support ending an innings manually (declaration/shortened innings) and marking a match No Result (washout).
- **FR-MAT-06** — On completion the system shall compute the result: win by runs, win by wickets (wickets in hand = maxWickets − wickets lost), tie, or no-result; and shall update the points table and statistics automatically.

### 3.8 Live Scoring Engine (FR-SCO)

- **FR-SCO-01** — The scoring UI shall provide run buttons 0/1/2/3/4/6 (boundary values from settings), extras (wide, no-ball, bye, leg-bye, overthrow — each respecting its settings toggle), and wickets (bowled, caught, LBW, run-out, stumped, hit-wicket, retired hurt).
- **FR-SCO-02** — Each ball shall be recorded as a ball event (Section 5.3) and persisted to `localStorage` immediately. Reopening the scoring page shall restore the exact state by replaying events.
- **FR-SCO-03** — Legal-ball counting: wides and no-balls are not legal balls; byes/leg-byes are. An over completes at 6 legal balls.
- **FR-SCO-04** — Runs accounting: wide = penalty + additional runs run; no-ball = penalty + bat runs (+ byes/leg-byes as extra runs); bye/leg-bye = extra runs; overthrow = bat runs + extra runs. Penalty runs shall not count as runs crossed for strike rotation; strike swaps when runs completed off the ball are odd, and at over end.
- **FR-SCO-05** — The engine shall track striker, non-striker, and bowler; on a wicket the incoming batter takes the out batter's end (run-out uses the recorded out-end, then crossed-runs swap applies). Retired-hurt batters may return as incoming batters later.
- **FR-SCO-06** — Free hit (when enabled): the delivery after a no-ball is a free hit; on a free-hit ball only run-out and retired-hurt dismissals are permitted; a wide on a free hit keeps the free hit alive.
- **FR-SCO-07** — Wicket credit: the bowler is credited for bowled, caught, LBW, stumped, and hit-wicket; not for run-out or retired hurt.
- **FR-SCO-08** — Maidens: an over with zero runs charged to the bowler is a maiden. Byes/leg-byes do not break a maiden and are not charged to the bowler; bat runs, overthrows, wides, and no-ball penalties are charged to the bowler.
- **FR-SCO-09** — Bowling restrictions: a bowler shall not bowl consecutive overs; max-overs-per-bowler (auto ⌈overs/5⌉ / custom / off) shall block ineligible bowlers with the reason shown. No role-based restriction shall apply (FR-PLY-07).
- **FR-SCO-10** — The live scorecard shall display: score, overs, CRR, RRR and target (innings 2), current partnership, last-5-overs runs, batting card (runs, balls, 4s, 6s, strike rate, dismissal), bowling card (overs, maidens, runs, wickets, economy), fall of wickets, and extras breakdown.
- **FR-SCO-11** — Innings shall end automatically on overs exhaustion, all-out (wickets = playersPerTeam − 1, with retired-hurt handling per FR-SCO-05), or target reached in innings 2; the system shall then switch innings or complete the match.
- **FR-SCO-12** — Multi-scorer safety: the score record stores `updatedBy`/`updatedAt`. If the stored record changed since the scorer loaded it, the next ball/undo/redo shall be refused with a reload warning instead of overwriting. "Last updated by/at" shall be shown on scoring and public scorecards.
- **FR-SCO-13** — The scoring page shall preserve the user's scroll position across ball entry, undo/redo, and live refreshes (the pad stays under the thumb); genuine navigation still starts at the top. Refreshes shall not destroy an open modal/picker.
- **FR-SCO-14** — When a match ends tied, the scoring page shall offer a 1-over super over to decide it (knockout-labelled matches prompt for it as the way to obtain a winner); the scorer may instead finish the match as tied. The team that batted second in the match shall bat first in super-over round 1.
- **FR-SCO-15** — Each super-over part shall be scored with the normal ball pad under super-over limits: exactly 3 nominated batters from the batting team's playing XI (striker, non-striker, next in), one bowler from the bowling XI, the innings ends at 2 wickets or 6 legal balls, and the second part ends as soon as its target (first part runs + 1) is reached. A tied super-over round shall offer a repeat round with the batting order alternated.
- **FR-SCO-16** — Super-over innings shall be stored as flagged innings entries (`superOver`, round, part, per-innings overs/wicket limits) in the score record, so replay, undo/redo across the super-over boundary, multi-scorer safety, and scorecard/PDF display work exactly as for regulation innings. Existing saved scores without super-over fields shall keep loading unchanged.
- **FR-SCO-17** — Super-over runs and wickets shall be excluded from player statistics, Man of the Match impact, tournament aggregates, and NRR. A decided super over shall make its winner the match winner (points as a win; NRR from the regulation innings only), and the result text shall record the super-over score and the tied regulation score (e.g. "Beta won the super over 12–9 (match tied 20–20)").
- **FR-SCO-18** — The match page (public scorecard) and the scoring page shall show match charts derived from the stored ball events (no new stored data; existing saved matches chart unchanged): a Manhattan chart (runs per over, one grouped bar per innings per over) and a worm chart (cumulative runs by over for both innings). Charts shall update with live scoring, including the over in progress (drawn distinctly on the Manhattan; the worm extends to the current legal-ball fraction), and shall appear once at least one ball has been bowled.
- **FR-SCO-19** — Chart details: overs in which a wicket fell shall be marked (Manhattan marker above the bar, with a count for multi-wicket overs; worm dot at the fall-of-wicket score); retired-hurt and swap events shall not count as wickets or balls; the worm shall label each innings' current/final score (runs/wickets) and, when innings 2 has a target, draw a dashed target line; a runs-per-over data table shall accompany the charts. Super-over innings shall be excluded from the charts, matching FR-SCO-17.
- **FR-SCO-20** — Charts shall be inline SVG built by a pure, Node-testable module (`js/charts.js`) with accessible titles/descriptions and per-mark tooltips, coloured exclusively through the design tokens (`--chart-1`, `--chart-2`, `--chart-wicket` plus shared axis tokens) so screen and print output render consistently in the hub design.
- **FR-SCO-21** — After a scoring shot — runs credited to the batter off the bat on a normal delivery, a no-ball, or an overthrow, with no wicket on the ball — the scoring page shall offer one optional shot-direction tap before the ball is saved: 8 named field zones (Straight, Cover, Point, Third Man, Fine Leg, Square Leg, Mid Wicket, Long On), a Skip action that records the ball without a direction, and a Cancel action that records nothing. Dot balls, wides, byes, leg-byes, no-ball byes and dismissal balls shall save immediately with no prompt. The scorer shall be able to turn the prompt off (and back on) for the scoring session from the Ball card; the prompt defaults to on.
- **FR-SCO-22** — A captured direction shall be stored on the ball event as `shotDirection` (a zone id, or `null` when skipped/absent). Replay shall normalize defensively: an unknown zone, or a direction on a non-qualifying ball, becomes `null` and never breaks replay. Existing saved scores without the field shall load and score unchanged. The direction shall survive undo/redo, export/import, and the server-mode recompute-and-retry path (FR-API-09) exactly like the ball's runs, and shall never affect the score, batting/bowling cards, strike rotation, player statistics, awards, or NRR. Each zone shall carry a ground angle (degrees clockwise from straight) so a wagon wheel can place it.
- **FR-SCO-23** — Captured directions shall be visible without extra navigation: a "Last shot" line (description · zone · batter) on the scoring page; a marker and zone tooltip on directed ball-by-ball chips; and, once at least one direction exists in an innings, a "Shot directions" summary on the scorecard (public and scoring) listing total directed shots, zone totals, and per-batter shots/runs by zone. Aggregation shall be a pure, Node-testable module (`js/shotdirection.js`) over the replayed state, returning no output for innings with no recorded directions, so legacy matches render exactly as before.
- **FR-SCO-24** — The scorecard (public match page and scoring page) shall show a "Wagon wheels" section per innings: a team wagon wheel and one wagon wheel per batter who has at least one recorded shot direction, each an SVG ground (boundary rope, inner circle, vertical pitch, faint zone dividers, all 8 zone labels) with one line per directed shot running from the striker at the centre toward the shot's zone at the zone's ground angle (FR-SCO-22), clockwise from straight. Repeated shots into one zone shall fan out deterministically around the zone angle so lines stay readable. Each wheel shall carry a text summary (directed shots, directed runs, fours, sixes, top zone by runs) and an accessible label/description; batters who faced a ball but have no recorded direction shall be named in a note under the wheels.
- **FR-SCO-25** — Wagon-wheel lines shall encode the shot's runs: boundaries (4 or more batter runs) reach the rope and end in a dot, fours and sixes in distinct token colours, and shorter scoring shots stop inside the rope at a length increasing with runs (1 < 2 < 3 < boundary). A legend shall explain the three line styles. Hovering/tapping a line shall show its zone and runs. Wheels shall be derived purely from stored ball events (no new stored data), shall update live as directions are recorded, and shall never affect the score, cards, statistics, awards, or NRR; super-over innings shall render wheels like regulation innings.
- **FR-SCO-26** — Empty states shall be graceful: before any ball is bowled in an innings no wagon-wheel section renders; once balls exist but no direction has been recorded (including matches saved before v9.8.0), the section shall show the empty ground outline with a short explanation of how wheels fill in, rather than omitting the feature silently. Rendering shall be a pure, Node-testable module (`js/wagonwheel.js`) over the replayed state, coloured only via the hub design tokens, and shall print with the scorecard.
- **FR-SCO-27** — The app shall generate ball-by-ball commentary automatically from the stored ball events (no new stored data; matches scored before v9.10.0 commentate immediately, and undo/redo regenerate the feed). Each ball shall produce one text line in standard commentary form — ball label, bowler, batter, outcome (e.g. "1.3 — Hasan to Karim, FOUR, through the covers") — where the label numbers legal balls from "0.1" and a wide/no-ball carries the label of the legal ball it precedes. Outcome wording shall cover every recorded ball kind faithfully: runs off the bat, boundaries (using the captured shot direction's zone phrase when one exists, FR-SCO-21, and a plain boundary call otherwise), wides, no-balls (including bat runs/byes and the free-hit-next note when free hits are enabled, with free-hit balls labelled), byes, leg-byes, overthrows (never misreported as boundaries), dot balls (with a dot-streak note from the third consecutive dot), every dismissal type (naming the fielder only when recorded, the out batter's score, and any runs completed), and retired hurt (never counted as a wicket). Swap events shall produce no line. Generation shall be deterministic: the same balls always produce the same text.
- **FR-SCO-28** — Commentary lines shall carry the running context: the team score after the ball; milestone flags on the exact ball a mark is crossed (batter fifty/hundred and beyond, bowler five-wicket haul on bowler-credited dismissals, 50/100 partnership, team hundred); an end-of-over summary after each completed over (team score, runs off the over, the bowler's cumulative overs-maidens-runs-wickets figures with byes/leg-byes not breaking a maiden, and in a chase the runs needed off balls remaining); and an innings-complete line when the innings ends (target reached / all out / overs used up). Running figures shall agree with the scoring engine's summary and cards.
- **FR-SCO-29** — Commentary shall be visible without extra navigation: the latest line highlighted under the live score (public scorecard and scoring page), and a "Commentary" section on every innings scorecard (public and scoring) with the full feed grouped by over, latest over first, each line showing its ball label, text and score after the ball, with wickets, boundaries, milestones, over-end and innings-end lines visually distinguished. Super-over innings shall commentate like regulation innings. Before the first ball of an innings no commentary renders. Rendering shall be a pure, Node-testable module (`js/commentary.js`) over the replayed state with all names HTML-escaped, coloured only via the hub design tokens, and shall print with the scorecard (the on-screen scroll region expands in print). Commentary shall never affect the score, cards, statistics, awards, or NRR.
- **FR-SCO-30 (rain revised-target calculator)** — When rain shortens a limited-overs match, the scorer shall be able to set a revised target for the chase by either of two labelled methods: a **resource model (DLS-lite)** where the resource remaining is `100 × (ballsLeft/fullBalls)^0.85 × (wicketsInHand/maxWickets)^0.35` percent of a full innings, or a **proportional (run-rate)** model where resource is overs only. The UI shall state that the resource model is CricMan's own model and not official DLS. Par (the tie score) shall be `floor(team1Runs × R2/R1)` and the target par + 1, where R1 is the resource Team 1 used (all of its starting resource when bowled out or batting its full quota; starting resource minus unused resource when its innings ended early with wickets in hand) and R2 is the resource available to Team 2. The calculator shall be offered at the innings break (chase overs + method, with a live preview of target, par, both resources and a warning below the usual 5-over minimum for a result) and during the chase (new total overs for innings 2). A revision must leave fewer balls than remain; zero balls remaining is allowed and ends the innings. Unlimited-overs matches offer no revision. Computation shall be a pure, Node-testable module (`js/revisedtarget.js`).
- **FR-SCO-31 (applying revisions; results against par)** — A mid-chase revision shall subtract the resource lost (`R(ballsLeftBefore, wickets) − R(ballsLeftAfter, wickets)`) from Team 2's total resource; successive revisions shall accumulate, with the method locked to the first revision. Each revision shall be recorded as a non-ball event in the innings-2 ball log carrying the new target, overs limit and a snapshot (method, resources, par, history), so replay applies it at the recorded point — balls bowled under the old target are never re-judged — and undo/redo restore the previous target and limit exactly. If the chasing side has already passed the revised target, or no balls remain, the innings shall end at the revision. Results shall be judged against the revised target: reaching it wins by wickets (balls remaining counted against the revised quota), finishing on par ties (and may proceed to a super over under FR-SCO-14…17), and Team 1's winning margin is measured from par; result text shall carry the label “(revised target)”. Scorecards and the scoring page shall show the revised-target line (target, par, original target/overs, method) and, while the chase is live, the par score now with the ahead/level/behind standing; commentary shall record each revision, and share text and PDF scorecards shall label the revised target. Legacy innings without revision data load and score unchanged.
- **FR-SCO-32 (NRR for revised matches)** — For net run rate, a rain-revised match shall credit Team 1 with the par score over the revised chase quota (stored as `nrrRuns`/`nrrOversQuota` on the result's innings-1 summary), while Team 2 keeps its actual runs and balls (full revised quota when bowled out). The stored real scores shall remain untouched for display, records and head-to-head. Bonus-point run rates shall use the same adjusted figures.
- **FR-SCO-33 (big-button scorer pad mode)** — The live scoring page shall offer a **Big buttons** toggle (on the Ball card and on the new-batter/next-bowler pick cards) switching the scoring surface between the standard pad and a phone-first big-button pad. In big mode the run buttons, the WICKET button, the extras, the batter/bowler pick buttons, the shot-direction zone buttons and the modal actions/inputs (wicket, extras, shot direction) shall present enlarged touch targets (run buttons at least 72px tall, picks and zones enlarged likewise), the live score head, score sub-line and this-over ball chips shall render larger, the Ball card shall stick to the bottom of the viewport so the pad stays in thumb reach while the scorecard scrolls, and pad buttons shall not incur double-tap-zoom delay (`touch-action: manipulation`). Print output shall be unaffected (the sticky positioning is removed for print). The hub design tokens and colours are unchanged, so every text/background contrast pairing is identical in both modes.
- **FR-SCO-34 (pad behaviour and persistence)** — Both modes shall present the same buttons in the same order with the same boundary values from settings and the same extras gating, recording balls through the identical save path (including multi-scorer safety, shot-direction capture and undo/redo); switching modes shall never alter a ball, a permission, or any stored match data. The chosen mode is a per-device preference persisted in browser local storage (`cricman_scorer_pad`), loaded when a scoring session starts, with corrupt or unavailable storage falling back to the standard pad; different devices scoring the same match may use different modes. In big mode each run/extra/pick tap shall request a short vibration tick and a WICKET tap a stronger one, only where `navigator.vibrate` is available and guarded so unsupported devices are unaffected. Mode/layout/button computation shall be a pure, Node-testable module (`js/scorerpad.js`).
- **FR-SCO-35 (accessible pad labels)** — Every pad button shall carry an accessible label naming the ball it records (e.g. "Dot ball, no run", "1 run", "4 runs, boundary four", "Wide ball", "Wicket — open dismissal options"), the run and extras groups shall be labelled groups, and the Big buttons toggle shall expose its pressed state (`aria-pressed`) and a description of the active mode. These labels apply in both modes.

### 3.9 Undo & Redo (FR-UND)

- **FR-UND-01** — While a match is live, the scorer shall be able to undo events one tap at a time with **no limit**, back to the very start of the match (event zero). The Undo button shall show how many **balls** are currently scored (swap events are undoable but do not add to the ball count — FR-SWP-04).
- **FR-UND-02** — Undo shall cross innings boundaries: undoing past innings 2's first ball reopens innings 1 (clearing its ended state) and continues undoing there. Undoing the ball that ended an innings reopens that innings with exact replayed state.
- **FR-UND-03** — Undoing to zero total events shall return the match to **upcoming** with toss/playing-XI setup preserved; the scoring page then shows the start-innings step again. Further undo shall report nothing-to-undo.
- **FR-UND-04** — A **Redo** button shall restore undone events one at a time, across innings boundaries and from a zero-event reset (restarting the match live), showing the redo depth.
- **FR-UND-05** — Scoring a new ball, recording a swap, or manually starting an innings shall clear the redo stack (history has diverged).
- **FR-UND-06** — Undo and redo shall **lock once the match is completed** (result final) for every role, including the match-winning ball after finalization. Post-completion correction is via Reset score + re-score (FR-DAT-03). The finish screen shall warn that undo/redo lock on completion.
- **FR-UND-07** — Undo/redo shall enforce scoring permission and the multi-scorer conflict check (FR-SCO-12), persist immediately, and write activity-log entries.

### 3.10 Scorecard & PDF (FR-PDF)

- **FR-PDF-01** — Every match page (including the public scorecard) shall provide a prominent **Download PDF scorecard** button that generates a real PDF file in the browser and downloads it directly — no print dialog.
- **FR-PDF-02** — The PDF shall be A4, generated without libraries (hand-written PDF 1.4, standard fonts), containing: tournament and match header, venue/date, result and Man of the Match lines, per-innings batting tables, extras/total/did-not-bat/fall-of-wickets lines, bowling tables, playing XIs, and "Generated … · Page X of Y" footers, with automatic pagination and repeated table headers.
- **FR-PDF-03** — PDF generation shall work for live matches (scorecard so far, with live status line) and completed matches, for all viewers including public visitors, fully offline.
- **FR-PDF-04** — The downloaded file shall be named `scorecard-<teamA>-vs-<teamB>-<yyyy-mm-dd>.pdf` (sanitized).
- **FR-PDF-05** — A secondary Print button using the browser print dialog and print stylesheet shall remain available.
- **FR-PDF-06** — PDF text encoding shall be WinAnsi-safe: unsupported characters (emoji, some symbols) are mapped or dropped without corrupting the file; the taka sign maps to "Tk".

### 3.11 Points Table & NRR (FR-PTS)

- **FR-PTS-01** — The points table shall be auto-calculated from completed matches using the configured points system, with columns P, W, L, T, NR, Pts, NRR.
- **FR-PTS-02** — NRR = (runsFor / oversFaced) − (runsAgainst / oversBowled). An all-out innings is charged the full overs quota (and the bowling side credited the same). No-result matches are excluded from NRR.
- **FR-PTS-03** — Bonus point (when enabled): the winning team earns +1 if its run rate is at least 1.25× the loser's.
- **FR-PTS-04** — Table ordering: points descending, then the configured tiebreaker order (NRR; head-to-head = points earned in matches among tied teams; wins).
- **FR-PTS-05** — Deleting or resetting a match shall update the points table automatically (the table is always derived, never cached).

### 3.12 Statistics & Man of the Match (FR-STA)

- **FR-STA-01** — Each tournament shall have a Stats tab, visible to anyone who can view the tournament, computed from **completed matches only**, with an empty state before the first completed match.
- **FR-STA-02** — The Stats tab shall show: Orange Cap (most runs; ties broken by fewer innings, then higher strike rate), Purple Cap (most wickets; ties by better average, then better economy), a full batting table (Mat, Inns, NO, Runs, HS, Ave, BF, SR, 100s, 50s, 4s, 6s), a full bowling table (Mat, Inns, Overs, Mdns, Runs, Wkts, BBI, Ave, Econ, SR), fielding leaders, and Man of the Match awards.
- **FR-STA-03** — On match completion the system shall compute Man of the Match by impact points and store it on the result (`result.mom = {playerId, points, breakdown, auto:true}`); re-completing after a reset shall recompute it. A no-result with no play shall have no MoM.
- **FR-STA-04** — Impact points formula:
  - *Batting:* 1 per run; +1 per four; +2 per six; +10 at 50 runs and +15 more at 100; strike-rate bonus with ≥10 balls faced (SR ≥ 150 → +10; SR ≥ 200 → +20; highest tier only); +5 for finishing not out.
  - *Bowling:* 25 per wicket; haul bonus (3 wickets → +10; 5 → +20; highest tier only); +5 per maiden; economy bonus with ≥2 overs bowled (econ ≤ 6 → +10; econ ≤ 4 → +20; highest tier only).
  - *Fielding:* +10 per catch, stumping, or run-out credited to the fielder.
  - *Winning-team bonus:* +10 to every player on the winning team (none for tie/NR).
  - *Tie-breaks:* winning team → more wickets → more runs → fewer balls faced → earlier batting order.
- **FR-STA-05** — The match page and public scorecard shall display the MoM with a points breakdown and a top-3 impact table; match cards shall show a one-line MoM summary.
- **FR-STA-06** — Admins, the owner, co-owners, and co-organizers shall be able to override the MoM from a dropdown of playing-XI players (stored with `auto:false`; computed points remain visible as reference; override is activity-logged).

- **FR-STA-07** — The app shall provide a public **Players** page (`#/players`, header link, no account needed) aggregating player statistics across every tournament the viewer can view plus standalone matches, from **completed matches only** (super-over innings excluded, matching FR-SCO-17). It shall show career leaders (most runs — ties by fewer innings then higher strike rate; most wickets — ties by better average then better economy; most Man of the Match awards; most matches), a directory of all players (teams, tournament count, matches, runs, wickets, fielding dismissals, MoM awards), and career batting (Mat, Inns, NO, Runs, HS, Ave, BF, SR, 100s, 50s, 4s, 6s, ducks), bowling (Mat, Inns, Overs, Mdns, Runs, Wkts, BBI, Ave, Econ, SR, five-wicket hauls) and fielding tables. Before the first completed match it shall show an explained empty state. Private tournaments shall contribute only for viewers allowed to view them.
- **FR-STA-08** — Career identity shall be the player's **normalized name** (trimmed, inner whitespace collapsed, case folded), because player records are per-tournament: the same name in different tournaments (including standalone matches) is one career, and the Players page shall state this rule. Display names shall use the most frequent spelling variant (ties: most recently seen), with other variants listed on the profile. A player id absent from its tournament's player pool shall never merge across tournaments. Career averages, strike rates, economy and BBI shall be computed from career totals (never by averaging per-tournament figures), and single-tournament careers shall agree with that tournament's Stats tab (FR-STA-02). Computation shall be a pure, Node-testable module (`js/career.js`) over replayed ball events with no new stored data, so existing saved matches build careers immediately; in server mode completed scorecards shall be preloaded before computing.
- **FR-STA-09** — Each player shall have a profile page (`#/player/<normalized-name>`) showing: teams played for (team · tournament), matches and date span, Man of the Match count/points, batting and bowling career summaries, a **By tournament** breakdown (team, Mat, Inns, Runs, HS, Ave, Wkts, BBI, Econ, fielding, MoMs — summing to the career), and a **Match by match** list (latest first: date, match link with result, tournament, batting line or DNB, bowling figures, fielding credits, MoM badge). The Players page shall offer text search (player, team or tournament) and sorting (runs, wickets, matches, MoM awards, fielding, name) over the directory and tables, with a no-results state. Player names in a tournament's Stats tab (caps, tables, MoM list) shall link to the player's profile when the player is in that tournament's pool.
- **FR-STA-10** — Each tournament's Stats tab shall show an **MVP leaderboard** (Player of the Tournament race) computed from **completed matches only**: in every completed match each player earns MVP points equal to their Man-of-the-Match impact total (FR-STA-04: batting, bowling, fielding and winning-team bonus; super-over innings excluded), plus a **25-point bonus** for the player stored as that match's Man of the Match (`result.mom`, auto-computed or organizer pick — a picked player absent from the impact table still earns the bonus). A player's MVP total is the sum across completed matches; every player who appeared (playing XI) is listed. The formula shall be stated on the tab.
- **FR-STA-11** — The MVP leaderboard shall order by MVP total, ties broken by more Man of the Match awards, then more wickets, then more runs, then fewer matches, then name; equal totals shall share a rank (competition ranking). It shall show per player: rank, team, matches, batting/bowling/fielding points, winning-team bonus points, Man of the Match count with its bonus, and MVP total; a leader card shall name the current Player of the Tournament (top total above zero) with runs, wickets and MoM awards; and the top five players shall have an expandable match-by-match points breakdown (match link, date, component points, MoM flag) summing to their total. Player names shall link to career profiles (FR-STA-09). Computation shall be a pure, Node-testable module (`js/mvp.js`) over `Stats.computeMatchImpact` with no new stored data, so existing tournaments show MVP points immediately.
- **FR-STA-12** — Every innings scorecard (public match page and scoring page) shall show a **Partnerships** table derived from the replayed ball events: one row per stand (the pair at the crease from when they come together until a wicket falls, a batter retires hurt, or the innings ends), showing the wicket number, both batters in batting order with their runs and balls faced within the stand, stand runs, balls faced, run rate (runs per over of legal balls), and the score with overs at the fall — or "unbroken" when the innings ended with the pair together, "batting" for the live stand. A stand broken by retired hurt shall be labelled as such and shall not consume a wicket number (the next stand carries the same number; a returning batter starts a fresh stand). Swap-batter events shall never break a stand. Wides shall add runs but not balls faced; per-batter fours/sixes shall follow the batting-card rule including custom boundary values; stand extras are total runs minus batter runs. The live stand shall agree with the score header's partnership figure, stand runs shall sum to the team total, and stands of 50/100 shall be flagged. An innings with no balls shall show no table. The table shall print with the scorecard.
- **FR-STA-13** — Each tournament's Stats tab shall show a **Highest partnerships** card: the top 10 stands across every match with a score (completed and live; live stands marked while unbroken or still batting), regulation innings only (super-over stands excluded), ordered by runs descending, ties broken by fewer balls faced, then earlier match date; each row shows the pair with their in-stand runs/balls, stand runs and balls, wicket number, team (with opponent), a link to the match, and the match date. A **Best partnership by wicket** table shall list the best stand for each wicket number that has one. Computation shall be a pure, Node-testable module (`js/partnerships.js`) over replayed ball events with settings resolved per match (as FR-STA-02), with no new stored data, so existing matches contribute immediately.

### 3.13 Public Viewing & Live Updates (FR-PUB)

- **FR-STA-14** — Milestone events shall be derived from the replayed ball events of an innings: a batting event when a batter's runs cross 50, 100, 150 or 200 (recording the batter's runs and balls faced at the crossing ball, wides never counting as balls faced); a five-wicket-haul event on a bowler's fifth bowler-credited wicket (bowled/caught/lbw/stumped/hitwicket, mirroring scoring.js) with the bowler's figures (overs-runs-wickets) at the crossing ball; and a hat-trick event when a bowler takes bowler-credited wickets on three consecutive legal deliveries. The hat-trick streak shall survive over breaks, shall be ended by any other legal delivery by that bowler (including run-outs and retired hurt, which never count toward it), and shall be unaffected by wides/no-balls in between; a fourth consecutive wicket shall not mint a second hat-trick event. Each event shall carry the ball label and the team score after the ball.
- **FR-STA-15** — While an innings is live, the public scorecard and the scoring page shall show milestone banners under the score: a celebration banner for each milestone crossed on the latest ball; a hat-trick-ball banner when the bowler of the last legal ball is on two consecutive wickets; and approaching banners when a batter at the crease is within five runs of the next batting mark or the current bowler has exactly four wickets. No banners shall show once the innings has ended. Every innings scorecard shall also list the milestones reached in that innings (label, ball, detail) once at least one exists, printing with the scorecard.
- **FR-STA-16** — Each tournament's Stats tab shall show a **Milestones** card across every match with a score (completed and live; live innings marked), regulation innings only (super-over milestones excluded): counts of fifties, hundreds, five-wicket hauls and hat-tricks; a fifties & hundreds table listing each qualifying innings once at its highest mark (score, balls, 4s/6s, balls taken to reach the mark, team/opponent, match link, date); a five-wicket-hauls table (final figures and the figures at the fifth wicket); and a hat-tricks table naming the three balls. Lists shall be newest first. Computation shall be a pure, Node-testable module (`js/milestones.js`) over replayed ball events with settings resolved per match (as FR-STA-02), with no new stored data, so existing matches contribute immediately.
- **FR-STA-17** — The app shall provide a public **Head-to-Head** page (`#/headtohead`, header link, no account needed) over every tournament the viewer can view plus standalone matches. It shall offer a two-team picker (any two teams, including pairs that have never met; picking the same team twice is rejected), a **Rivalries** list of every team pair with fixtures (played count, record summary, last meeting with result, live/next meeting, linking to the pair page), ordered by completed meetings then total fixtures, and a **Teams** table (tournaments, P/W/L/T/NR and win % across all opponents). Team identity shall be the team's **normalized name** (trimmed, inner whitespace collapsed, case folded, as FR-STA-08 for players): the same name in different tournaments is one team, display names use the most frequent spelling variant (ties: most recently seen) with other variants listed, and a team id absent from its tournament's team list shall never merge across tournaments. The page shall state this rule and shall show explained empty states before two teams exist or before any fixture is played. Private tournaments shall contribute only for viewers allowed to view them.
- **FR-STA-18** — Each pair shall have a page (`#/headtohead/<team>/<team>`, shown in the requested order) with: a hero scoreboard (team avatars, wins tally, summary line of the form "Alpha lead 2–1, 1 tied, 1 no result" / "Level at 2–2" / "No decisive result yet", completed-meeting count, and a current-streak line naming consecutive wins counting back from the latest meeting — a latest tie/no-result means no streak); a who-leads bar splitting completed meetings into each side's wins and tied/no-result shares; a **Team comparison** table (played, won, win %, innings, total runs, average score, run rate, highest and lowest completed totals with match links, wickets taken, fours, sixes); live and next meetings; and **Past meetings** newest first (date, tournament/label link, both innings scores with overs, result, Man of the Match with points). Pairs that have never met shall show both teams' overall records with an explained empty state; unknown or identical teams shall show a not-found state.
- **FR-STA-19** — Pair pages shall show the rivalry's **top performers** from completed meetings only (super-over innings excluded; a super-over decider still counts as a win via the stored result): best batting performance (runs, balls, boundaries, match link; ties by fewer balls then not-out) and best bowling figures (wickets, runs, overs; ties by fewer runs), most-runs table (matches, innings, runs, HS, average, strike rate, fifties/hundreds), most-wickets table (matches, overs, wickets, BBI, average, economy), and most Man of the Match awards. Player identity follows FR-STA-08 (normalized name; orphan ids never merge) and player names shall link to career profiles (FR-STA-09). Innings scores shall come from replayed ball events, falling back to the stored `result.innings` summaries when no scorecard is loaded. Computation shall be a pure, Node-testable module (`js/headtohead.js`) with settings resolved per match (as FR-STA-02) and no new stored data, so existing matches build rivalries immediately; in server mode completed and live scorecards shall be preloaded before computing. Every match page shall link to its two teams' pair page, and each tournament's Stats tab shall show a **Rivalries** card listing that tournament's played pairs with records, linking to the same pages.
- **FR-STA-20** — The app shall provide a public **Records** page (`#/records`, header link, no account needed) over every tournament the viewer can view plus standalone matches. It shall show a record-book hero (completed matches and innings counted, counts of fifties, hundreds and five-wicket hauls), a **holder card** per record category (figure, holder with player/team avatar, team/opponent context, tournament, date, and a link to the match), and a **top-10 list** per category with the holder's row highlighted. Categories: highest team total; highest individual score; best bowling figures; fastest fifty; fastest hundred; most sixes in an innings; most sixes overall; most fours in an innings; most sixes by a team in an innings; lowest completed total. Player names shall link to career profiles (FR-STA-09). Before the first completed match it shall show an explained empty state, and a category with no entry yet shall say so. Private tournaments shall contribute only for viewers allowed to view them.
- **FR-STA-21** — Records shall be computed from **completed matches only**, regulation innings only (super-over innings excluded, as FR-SCO-17). Team totals shall count innings that actually ended; the lowest-total list shall exclude innings ended by reaching their target. Individual scores, bowling figures, fastest marks and boundary counts shall come from replayed ball events: a fastest fifty/hundred entry records the balls faced (wides never count as balls faced) and runs scored at the ball where the batter's runs first reached 50/100, one entry per innings per mark; most sixes overall aggregates a player's sixes across all counted innings. Rankings shall order by the headline figure, ties broken by the better supporting figure (fewer balls for a score, fewer runs then fewer balls for bowling figures, fewer wickets then fewer balls for a team total, more wickets then fewer balls for the lowest total, higher final score for a fastest mark, fewer innings for most sixes overall), then by the earliest date (the first to reach a mark holds the record). Player and team identity shall be the normalized name (FR-STA-08/17; orphan ids never merge across sources). When no scorecard is loaded, stored `result.innings` summaries shall feed the highest team total only. Computation shall be a pure, Node-testable module (`js/records.js`) with settings resolved per match (as FR-STA-02) and no new stored data, so existing matches fill the record book immediately; in server mode completed scorecards shall be preloaded before computing. The page shall state the counting rules and the identity rule.
- **FR-STA-22** — Each tournament's Stats tab shall show a **Tournament records** card listing that tournament's holder per category (figure, holder, match link, date), linking to the all-time Records page. Each player profile (FR-STA-09) shall badge the all-time records the player currently holds (category, figure, and a link to the match where it was set), with a link to the record book; players holding no record shall show no card.
- **FR-PUB-01** — The public home page shall be the landing view with no login wall, listing live matches, ongoing tournaments, and recent results.
- **FR-PUB-02** — Public visitors shall browse tournaments, fixtures, points tables, stats, player lists, live matches, and completed scorecards read-only; write actions shall be hidden; a Login button shall be present in the header.
- **FR-PUB-03** — Live scorecards shall update in real time without scroll jumps (FR-SCO-13): in local mode, in other tabs of the same browser via the `storage` event plus 2-second polling; in server mode, on every device via the 5-second `/api/changes` polling (FR-API-05).
- **FR-SHA-01 (share link & QR code)** — Every match page shall offer a shareable public link to the match's scorecard (the app URL plus the `#/match/<id>` route, derived from the current page URL so any hosting domain works) and a QR code encoding that link, generated entirely client-side as SVG by a dependency-free encoder (`js/share.js`: byte mode, error-correction level M, versions 1–10, mask chosen by the standard penalty rules) so no external service sees the link. The QR code shall be downloadable as a standalone SVG file for printing at the ground. Sharing shall never change access control: the link opens exactly what `match.view` already allows, so private tournaments stay private for anyone the link reaches.
- **FR-SHA-02 (share card & score message)** — The match page shall show a Share card (reachable from a Share button in the match action row) containing the QR code, the copyable link, and a ready-made score message reflecting the match state at render time: a LIVE line with each regulation innings' score (super overs excluded) and the chase equation while a chase is live, the result line for completed matches, or the fixture line for upcoming matches, each ending with the share link. Buttons shall copy the link or the message (with a manual-copy fallback), invoke the device share sheet where available, and open WhatsApp/Telegram/Facebook/X share intents. The card shall state the mode honestly: in server mode anyone with the link follows live with no account; in local mode the link works only on the same device/browser. The card shall not print with the scorecard.
- **FR-SHA-03 (scorer spectator strip)** — The scoring page shall show a compact spectator strip with the same QR code plus copy-link, copy-score-text and download-QR actions, so the scorer can show the code between overs without leaving the scoring flow; the strip shall update with the score on each re-render and shall not print. No new stored data is introduced, so existing matches are shareable immediately.

### 3.14 Data Management (FR-DAT)

- **FR-DAT-01** — Admins shall export the full dataset (all `cricket_*` keys locally; the identical JSON shape from `/api/export` in server mode) as a JSON file and import a JSON backup to replace the dataset after validation and confirmation (import logs the user out; they log in with an account from the backup). The format is mode-independent, enabling local → server migration.
- **FR-DAT-02** — Owners/co-owners/co-organizers/admins shall export a single tournament (with its matches and scores) as JSON.
- **FR-DAT-03** — Delete/reset operations: delete tournament (FR-TOR-05); delete match (see FR-DEL; removes match + score + redo stack); reset score (owner/co-owner/co-organizer/admin; clears ball-by-ball record, match returns to upcoming, toss/XIs kept, result discarded); factory reset (admin only; typed `RESET` confirmation; erases all `cricket_*` data and reseeds fresh with only the default admin).
- **FR-DAT-04** — All destructive operations shall require confirmation and write activity-log entries.
- **FR-DAT-05** — On upgrade from the earlier demo-seeded version, the system shall perform a one-time migration clearing seeded demo data (demo tournament, demo users, unedited seeded draft) while preserving user-created/edited data; the migration shall be idempotent (seed-version marker `cricket_meta`).

### 3.15 Activity Log (FR-LOG)

- **FR-LOG-01** — The system shall log significant actions with timestamp, user, action, and details (creation/editing/deletion of tournaments, matches, players, and standalone matches; assignment add/remove/role-change (naming the role); scoring milestones; undo/redo; batter swaps; MoM overrides; imports; resets), retaining the latest 1000 entries.
- **FR-LOG-02** — Admins shall view the activity log (Admin → Activity).

### 3.16 Admin Console (FR-ADM)

- **FR-ADM-01** — Admins shall access: User Management, Global Settings, All Tournaments/Matches (across all users), Activity Log, and Data (export/import/factory reset).
- **FR-ADM-02** — Admins shall be able to override/assign on any tournament or match and edit live matches' metadata.

### 3.17 Delete Match (FR-DEL)

- **FR-DEL-01** — Every match row in the tournament Fixtures tab shall show a clearly labelled **Delete match** button to users holding `match.delete` permission (owner/co-owner/co-organizer/admin), in all match states (upcoming, live, completed).
- **FR-DEL-02** — The match page organizer actions shall include a clearly labelled **Delete match** button under the same permission, including on standalone match pages (owner/admin).
- **FR-DEL-03** — Deletion shall require a confirmation dialog; for a live match the confirmation shall warn that the in-progress score will be permanently removed.
- **FR-DEL-04** — Deletion shall cascade: the match record, its score record, and its redo stack are removed; points tables and statistics recompute automatically (they are always derived); an activity-log entry is written. Deleting one match shall not affect other matches or the tournament.

### 3.18 Standalone Matches (FR-STD)

- **FR-STD-01** — Any logged-in user shall be able to arrange a standalone match (route `#/match/new-standalone`, buttons on Home and Dashboard) with: Team A name, Team B name, venue, date, overs (blank = global default), players per team (blank = global default), and ball type. The creator becomes the match owner.
- **FR-STD-02** — A standalone match shall store `tournamentId: null` and `standalone: {ownerId, teams:[{id,name}×2], players:[{id,name,teamId,role}]}`. A single context resolver (`resolveMatchContext`) shall supply teams/players/owner/settings base for both tournament and standalone matches everywhere match data is read.
- **FR-STD-03** — The standalone setup page shall provide a Teams & Players card: rename teams; add players one-by-one with a role; bulk-add by comma/newline (All-rounder default, case-insensitive dedupe, capped at effective players-per-team with an exact added/skipped/overflow report); remove players. The standalone match page shall show the Teams & Players section with a manage link while upcoming.
- **FR-STD-04** — Setup (toss, playing XIs, batting order), live scoring, undo/redo, swap batters, result computation, Man of the Match (including organizer override), and PDF scorecard download shall behave identically to tournament matches. Settings shall resolve Global → Match.
- **FR-STD-05** — Permissions: the standalone owner has organizer-level control (edit pre-live, setup, score, assign scorers from existing users, MoM override, reset score, delete); assigned scorers may score; admins have full control; the public may view. Standalone matches are always public (no private option). Live-match editing locks for non-admins exactly as for tournament matches.
- **FR-STD-06** — Standalone matches shall appear on the Home page (live/upcoming/recent, labelled "Standalone") and in the owner's Dashboard ("My standalone matches"); match cards link to `#/match/:id` as usual.
- **FR-STD-07** — Standalone matches shall be excluded from every tournament's points table and statistics. Full-dataset export/import shall include them and tolerate `tournamentId: null`; per-tournament export shall exclude them. Creation and deletion shall write activity-log entries.

### 3.19 Swap Batters (FR-SWP)

- **FR-SWP-01** — The scoring pad shall provide a **⇄ Swap batters** button near the striker/non-striker display that exchanges the two batters' ends immediately; the other batter faces the next ball. The UI shall confirm with a toast naming the new striker and preserve scroll position.
- **FR-SWP-02** — A swap shall be recorded in the innings event log as a non-ball swap event `{type:'swap', at}`. It shall not count as a legal ball or a ball faced, and shall not affect the over, bowler figures, partnership, extras, free-hit state, or statistics — only who faces next. Replay shall apply swaps deterministically.
- **FR-SWP-03** — Swap shall be available only while an innings is in progress with both batters at the crease (including while choosing the next bowler); it shall be refused before openers are set, while a new-batter selection is pending, and after the innings/match ends.
- **FR-SWP-04** — Undo shall remove the last event (ball or swap): undoing a swap restores the ends without changing the ball count shown on the Undo button. Redo shall restore events in order. The match returns to *upcoming* only when no events (balls or swaps) remain. Scoring a new ball or recording a new swap shall clear the redo stack (divergence), as shall the existing divergence triggers.
- **FR-SWP-05** — Swap shall require `match.score` permission and the multi-scorer conflict guard (FR-SCO-12), persist immediately, and write an activity-log entry.

### 3.20 Server Deployment & API (FR-API, server mode)

- **FR-API-01 (mode detection)** — On load over HTTP(S), the app shall probe `GET /api/health` (1.5 s timeout). Success selects server mode; `file://` or probe failure selects local mode with unchanged behavior. The footer shall show a mode badge ("Server — shared live data" / "Local (this device)"; "setup needed" / "reconnecting…" variants in server mode). If the API is reachable but the database is uninitialized, the app shall show setup instructions with a Retry action instead of the app.
- **FR-API-02 (setup)** — `POST|GET /api/setup` guarded by `SETUP_TOKEN` (header `x-setup-token` or `?token=`) shall create the schema and seed the admin account (`admin`/`admin123`, bcrypt-hashed) and global settings. Setup shall be idempotent (safe to call twice; existing data untouched). Non-setup endpoints shall return `503 {error:'not-setup'}` until setup has run. `GET /api/health` shall report `{ok, mode:'server', serverTime, setup}`.
- **FR-API-03 (auth)** — `POST /api/auth/login` shall verify credentials server-side (bcrypt; legacy local FNV hashes from imported data verify once and are transparently upgraded to bcrypt) and return a JWT (24 h) plus the public user record. `GET /api/auth/me` and `POST /api/auth/change-password` shall require a valid Bearer token. Deactivated accounts shall be rejected. The JWT shall embed the dataset epoch; import and factory reset bump the epoch so previously issued tokens stop working. Clients store the token in `sessionStorage`; a 401 response logs the client out to the login view. Session-race guard (v8.2.1): every client request captures the token it was sent with, and auth-loss signals (401, `authenticated:false` on state/changes) shall be honored only when that sent token is still the current token. A slow response sent before login (e.g. during a database cold start) resolving after login shall not clear the fresh session: stale state responses are discarded and refetched under the current token, stale changes payloads are dropped (the next poll resyncs), and a login resolving after a logout shall not resurrect the session. Genuine expiry (request sent with the current token rejected) still logs the client out.
- **FR-API-04 (bootstrap)** — `GET /api/state` shall return global settings, the tournaments and matches visible to the caller (public ones for anonymous callers; private ones only for owner/assignees/admin), a score index (`matchId → {version, updatedAt, updatedBy}`) plus full score data for live matches (and matches with redo stacks), users-lite for logged-in callers (empty for public), display-name hints, `serverTime`, `epoch`, and — for admins only — the latest 200 activity entries. Completed scorecards shall be lazy-loaded via `GET /api/scores/:matchId` (view-permission checked; 404 for missing or non-visible).
- **FR-API-05 (live sync)** — Clients shall poll `GET /api/changes?since=<ISO>&epoch=<n>` every ~5 s (5 s interval keeps server load low; scored balls appear within ~5–6 s). The response shall contain tournaments/matches/scores/settings changed at or after the watermark, deletion tombstones, visibility reconciliation (`visibleTournamentIds`), and `serverTime`. An epoch mismatch shall trigger a full `/api/state` refetch. Watermark handling shall be robust: the server canonicalizes `since` to an ISO timestamp before any database comparison, and a missing, malformed, or zero watermark (`since=0`) shall yield a valid full-sync payload (epoch watermark), never a 500 — client input must not be able to fail the timestamp comparison. Remote updates shall re-render preserving scroll and shall not clobber an open modal (deferred until it closes); a remote score change on the scoring route shall reset transient pad picks and notify the scorer.
- **FR-API-06 (server authorization)** — Every mutation endpoint shall re-check permission server-side using the same `js/permissions.js` `can()`/`canManageAssignment()` logic as the client, with the caller's identity taken from the JWT. Private tournaments shall be invisible (404) to unauthorized callers on every endpoint.
- **FR-API-07 (tournaments)** — `PUT /api/tournaments/:id` creates (owner forced to caller; assignments stripped) or updates (organizer required; `ownerId` immutable; assignment changes rejected with `assignments-via-endpoint`; stale `expectedUpdatedAt` → 409). `DELETE /api/tournaments/:id` (owner-level) cascades matches/scores/redo stacks and writes tombstones. Assignments use dedicated endpoints (`POST /api/tournaments/:id/assignments`, `DELETE …/assignments/:userId`) enforcing the FR-ACC guards (owner protection, co-owner grant rules, self-removal), with role-named activity entries.
- **FR-API-08 (matches)** — `PUT /api/matches/:id` authorizes by field group: creation (`match.create` / `match.createStandalone` with owner forced), edit fields (`match.edit`), setup fields and upcoming→live (`match.setup`, plus upcoming-or-admin lock), live→completed with result (`match.score`), MoM-only change on a completed match (`match.award`), scorer list (`match.assignScorer`), standalone teams/players (`match.setup` + lock). `tournamentId` changes require organizer rights on both tournaments; standalone presence is immutable; live→upcoming only via `POST /api/matches/:id/reset-score` (`score.reset`); upcoming→completed is admin-only. `DELETE /api/matches/:id` (`match.delete`) cascades score/redo + tombstones.
- **FR-API-09 (scores & concurrency)** — `PUT /api/scores/:matchId {data|null, redo, expectedVersion}` shall store score and redo stack atomically under one version: mismatch → `409 {error:'version-conflict', currentVersion}`; writes to a completed match → 409 `match-completed`; `match.score` permission required. The client shall treat ball/swap/undo/redo/innings-start/finish as semantic operations: on 409 it refetches the fresh score, re-derives and re-validates the intended action (ball intents re-check striker/non-striker/bowler snapshots; a changed crease refuses the ball with a "refreshed — re-enter" message rather than crediting the wrong batter), retries once, and on a second conflict refreshes and asks the scorer to re-enter. No ball shall be lost or double-counted by concurrent scorers. Finish/no-result results and MoM shall be recomputed from the fresh score on retry.
- **FR-API-10 (users & settings)** — Admin-only: `POST /api/users`, `PUT /api/users/:id` (profile/role/active/password reset; self-deletion forbidden), `DELETE /api/users/:id` (strips tournament assignments and match scorer references server-side), `PUT /api/settings` (global settings).
- **FR-API-11 (data endpoints)** — `GET /api/export` (admin: full dataset in the local export JSON format; `?tournamentId=` per-tournament under `tournament.export`), `POST /api/import` (admin: replaces the dataset, bumps epoch), `POST /api/reset` (admin, `{confirm:'RESET'}`: wipes and reseeds, bumps epoch). The export format is identical across modes, so a local export imports into the server (and vice versa).
- **FR-API-12 (activity)** — The server shall log key mutations itself (setup seed, logins, user create/update/reset-password/delete, assignment add/remove, full export, import, reset) with the caller's userId. `POST /api/activity` accepts client-posted UI-level entries (ball/undo/redo/swap/toss/XI/start/finish etc.) for logged-in users with length validation, preserving the local log's exact texts; `GET /api/activity` (admin) returns the latest 200. The log retains the latest 1000 entries.
- **FR-API-13 (stamps & retention)** — Every mutation stamps `updated_at` server-side; scores bump `version`. Tombstones are pruned after 7 days; watermark filters use `>=` so same-millisecond mutations are never missed (clients dedupe by version/timestamp equality).
- **FR-API-14 (local-mode parity)** — Local mode shall keep all v7 behavior and tests unchanged; the backend refactor (pure `scoreOps`, async facades) shall not change local storage keys, formats, or user-visible behavior.
- **FR-API-15 (Next.js route-handler packaging)** — The server API shall ship as a single Next.js App Router catch-all route handler, `app/api/[...path]/route.js` (Node.js runtime, force-dynamic), exporting GET/POST/PUT/DELETE. It shall adapt each Next Request (method, URL, headers, JSON body) to the `(req, res)` shape the shared dispatcher `lib/dispatch.js` and HTTP adapter `lib/http.js` expect, route by path shape to the dispatch exports (single-segment actions, `auth/*`, `tournaments/:id[/assignments[/:userId]]`, `matches/:id[/reset-score]`, `scores/:matchId`, `users/:id`), and return the captured status/JSON via `NextResponse`. Every endpoint URL, status code, and body in FR-API-02…12 shall be unchanged; route params reach handlers URL-decoded and merged with query-string values; unknown actions/paths return `404 {error:'not-found'}` and known routes with unsupported methods return 405; health/setup keep their pre-setup exemption. The frontend shall be preserved byte-for-byte: `index.html`, `css/`, and `js/` live under `public/` unchanged, and a `next.config.mjs` beforeFiles rewrite serves `/index.html` at `/` so the hash-routed SPA and all `/api/*` fetch URLs behave exactly as before. Database/auth drivers (`mysql2`, `bcryptjs`, `jsonwebtoken`) shall be declared `serverExternalPackages`, and `outputFileTracingRoot` shall pin the workspace root to the project directory. One codebase runs the whole product: `npm run build` + `npm start` on the operator's own server (FR-API-16).
- **FR-API-16 (self-hosting)** — The server deployment shall run on a generic Node.js host (Node 22+; e.g. a VPS) as a Next.js production server: `npm install`, create `.env` (Next.js loads it natively; template `.env.example` with placeholders only), `npm run build`, then `npm start` (listens on `PORT`, default 3000). The same `/api/*` routing as FR-API-15 applies, with unknown API paths returning `404 {error:'not-found'}`; static assets are served from `public/` by Next.js (dotfiles such as `.env` are never served). `CRICKET_DB=memory` shall select the in-memory data layer as an explicitly non-persistent demo mode with a startup warning. First-time setup follows the same flow as FR-API-02 (`/api/setup?token=<redacted> once, log in, change the admin password, remove `SETUP_TOKEN`, restart). A step-by-step VPS deployment guide (`DEPLOYMENT.md`, Appendix D) shall document the full server process: Ubuntu preparation and firewall, Node.js 22, MySQL installation (`mysql-server`, `mysql_secure_installation`) and database/user creation (`CREATE DATABASE … utf8mb4`, `CREATE USER 'cricdoc'@'localhost'`, `GRANT ALL PRIVILEGES ON cricdoc.*`), Apache installation, code checkout, `.env` creation, `npm run build`, PM2 process management (`pm2 start npm --name cricdoc -- start`), an Apache virtual host with `mod_proxy` reverse proxy to the app port, Let's Encrypt HTTPS via Certbot's Apache plugin, first-time setup, `mysqldump` backups, updates (`git pull && npm install && npm run build && pm2 restart cricdoc`), and troubleshooting.
- **FR-API-17 (MySQL data layer)** — The data-access layer shall run against MySQL 8 (MariaDB 10.6+ compatible) through the `mysql2` promise driver (`lib/db.js`). A tagged-template shim (`mysqlSql`) shall rewrite template interpolations to `?` parameters, returning result rows for SELECTs and the `ResultSetHeader` (`affectedRows`) for writes. Schema: JSON columns for entity documents, `VARCHAR(30)` app-generated ISO-8601 UTC timestamp columns (so `>=` watermark comparisons keep lexicographic semantics identical to the in-memory double), `TINYINT(1)` for `users.active` (mapped to boolean in row mappers), inline indexes, InnoDB/utf8mb4. Upserts shall use `ON DUPLICATE KEY UPDATE`; version-checked score writes/deletes shall use `affectedRows` (MySQL has no `RETURNING`), preserving the `{ok:false, currentVersion}` conflict contract by re-reading the current version on conflict. Initialization detection shall query `information_schema.tables`. All handlers, queries, watermark normalization, and version-checked score semantics shall behave identically to the in-memory test double.

---

### 3.21 Appearance — World Cup Hub Design (FR-UI)

- **FR-UI-01 (hub design language)** — The app shall have exactly one visual design, a World Cup tournament-hub style: dark navy (`#0A1A33`) header, navy-to-maroon gradient hero bands, magenta-crimson (`#C2185B`) accent for primary actions/active states/live badges, white dashboard cards (~12 px radius, soft shadows) on a light bluish-gray (`#EDF1F7`) page, and tabular numerals. Every view and component (header, hero, cards, tables, badges, scoring pad, modals, toasts, forms, charts) shall render in this design. Colors and structure shall be implemented as CSS custom properties (design tokens) on `:root`; component styles shall reference tokens only. (Navy/Dark/Green themes existed in v9.2.0–v9.6.0, a single Professional theme in v9.7.0–v9.12.0; the hub design replaced it in v9.13.0 at the owner's direction, with functionality unchanged.)
- **FR-UI-02 (navy header, no picker)** — The header shall use the dark navy background with white text meeting WCAG AA contrast (≥ 4.5:1), the CricMan logo and wordmark at the left, navigation with a magenta underline on the active page, and session controls at the right (sign-in as a magenta pill). The header shall contain no theme picker or other appearance controls.
- **FR-UI-03 (no theme switching or persistence)** — The app shall not offer theme switching: no picker UI, no `data-theme` attribute, no theme bootstrap script, and no reading of any stored theme preference. A `cricman_theme` value stored by an older version shall be ignored with no effect and no error. The operating system's light/dark preference shall not alter the app's appearance.
- **FR-UI-04 (hub hero: progress stepper + countdown)** — The home page and each tournament page shall open with a gradient hero band carrying the title, headline stats, a **Tournament Progress** stepper (Fixtures → Group stage → Knockouts → Completed) whose done/current/upcoming states derive from real match statuses (knockout stages from knockout-labelled fixtures; champion noted when a final is decided), and a **Next match** countdown card (live match if one is running; otherwise the soonest upcoming match with a whole-day countdown for date-only fixtures — "Match day — today", "Tomorrow", "in N days" — or an exact days/hours/minutes countdown when a match time exists; a graceful "No upcoming match" state otherwise). Computations shall live in a pure, Node-testable module (`js/hub.js`).
- **FR-UI-05 (match cards & standings form)** — Matches shall render as dashboard cards: competition/label line, status badge (pulsing LIVE), team rows with initial avatars and live scores, date/venue meta, result and Man of the Match lines, scorecard/score/setup actions per permission, and a countdown pill for upcoming matches. The points table shall include a **Form** column of square W/L/T/NR badges computed from each team's last five completed results (oldest to newest; super-over wins count as wins, matching points treatment), with team avatars beside names.
- **FR-UI-06 (knockout bracket)** — When a tournament has knockout-labelled fixtures (quarter-finals, semi-finals, final, eliminator/playoff), the tournament overview and fixtures tab shall render a visual **Tournament Brackets** section: one column per round in playing order with connecting lines on wide screens, each tie linking to its match, winners highlighted, TBD teams shown as TBD. Tournaments without knockout fixtures shall show no bracket section.
- **FR-UI-07 (branding, responsive & print)** — The CricMan logo shall be the single hub mark (`logo.svg`: navy "C" ball with a magenta bat handle, white-outlined to read on the navy header and light surfaces) used in the header, heroes, footer and favicon; there shall be no logo variants or swapping logic. Layouts shall collapse to a single column on phones with no horizontal page overflow (tables scroll inside their wrappers) and scoring touch targets shall not shrink. Printed scorecards and PDF downloads shall use clean light styling with header and hero hidden. Chart colors (Manhattan/worm series and wicket markers) shall come from the chart tokens (`--chart-1` navy, `--chart-2` magenta, `--chart-wicket` muted red) — series colours superseded by team colours in FR-UI-09 (v9.20.0), tokens remaining the fallback.
- **FR-UI-08 (team colours)** — Every team shall have a colour. A team may store an optional `color` (`#RRGGBB`; palette ids/names also accepted on read); an invalid stored value shall be treated as unset. The palette shall offer 12 named colours, each pairing with white or hub-ink text at WCAG AA contrast (≥ 4.5:1, verified programmatically); custom colours shall take whichever of white/ink contrasts more. Teams without a colour (including every team saved before v9.20.0) shall be assigned one deterministically at render time — explicit colours reserve their hex, unset teams probe from their name-hash palette slot for an unused colour so a tournament's teams stay distinct while colours remain — and the derived colour shall not be written back. Organizers shall set a team's colour from palette swatches or a custom colour input, or reset it to Auto, on the tournament Teams tab and the standalone-match squads (permission-gated like other team management, activity-logged); newly added teams and teams created with a tournament shall receive the first unused palette colour, and tournament clones shall preserve colours. Computations shall live in a pure, Node-testable module (`js/teamcolors.js`).
- **FR-UI-09 (colours across the UI, player avatars)** — Team avatars everywhere (match cards, standings, brackets, calendar, scorecard and scoring headers, Teams tab, head-to-head) shall render in the team's colour; innings cards shall carry a top bar in the batting team's colour; Manhattan bars, worm lines, end labels and chart legends shall use each innings' batting-team colour (validated `#RRGGBB` only, chart tokens otherwise); the head-to-head who-leads bar and legend shall use the two teams' colours (name-matched, guaranteed distinct). Players shall be shown with round initial avatars (first + last name initials; single names take two letters) in their team's colour — batting and bowling tables on every scorecard, the scoring page crease line (striker, non-striker, bowler), Stats/MVP/Man-of-the-Match tables, the Players directory/leaders/tables and player profiles (first team's colour, else a stable name-derived colour) — without changing any stored data, permissions or scoring behaviour. Printed scorecards shall keep avatar/team colours (`print-color-adjust: exact`) on the otherwise light print layout.
- **FR-UI-10 (team colours in PDF scorecards)** — The PDF scorecard shall draw a team-colour strip under the match meta (each team's initial chip in its colour beside its name), a colour bar beside each innings title and Playing XI team name, and a per-player initial chip (batting rows in the batting team's colour, bowling rows in the bowling team's) before each name in the batting/bowling tables, with chip text in the AA-paired white/ink. Models without colours shall render as before (initial chips in the default navy, no strip), and the PDF generator shall remain self-contained (its own validated colour/initials helpers).

---

## 4. External Interface Requirements

### 4.1 User Interface (Routes)

The SPA is hash-routed. Principal routes:

| Route | View | Access |
|---|---|---|
| `#/` | Home: live matches, ongoing tournaments, recent results | Public |
| `#/tournaments` | Tournament list | Public |
| `#/tournament/:id?tab=overview\|fixtures\|points\|stats\|teams\|settings\|assignments` | Tournament detail tabs | Public (public tournaments) / assignees (private) |
| `#/match/:id` | Public scorecard (live auto-refresh) | Public |
| `#/match/:id/score` | Live scoring pad | Scorer+ |
| `#/match/:id/setup` | Toss / XIs / batting order / start innings | Co-organizer+ |
| `#/login` | Login | Public |
| `#/dashboard` | User dashboard, my tournaments | User |
| `#/tournament/new` | Create tournament | User |
| `#/match/new?tournament=ID` | Create match | Co-organizer+ |
| `#/match/new-standalone` | Create standalone match | User |
| `#/admin/users\|settings\|activity\|data` | Admin console | Admin |

UI conventions: mobile-first responsive layout; large thumb-friendly scoring buttons; toast notifications for outcomes; confirmation modals for destructive actions (typed confirmation for tournament delete and factory reset); empty states on every list; scroll position preserved across in-place updates.

### 4.2 Software Interfaces

- Browser APIs: `localStorage` (local mode), `sessionStorage`, `storage` event (local mode), Blob/ObjectURL downloads, hash routing. Server mode adds `fetch` calls to the same-origin `/api` JSON endpoints (Section 3.20).
- Server server interfaces: Next.js route handler on Node.js; MySQL 8 via the `mysql2` driver (`DATABASE_URL`); environment variables `JWT_SECRET`, `SETUP_TOKEN`, `PORT`.
- Node.js runs the automated test suites and the server API; the local-mode app needs no Node.

### 4.3 Communications Interfaces

Local mode: none at runtime — cross-tab communication uses the browser `storage` event within one browser profile; device-to-device transfer is manual JSON export/import (FR-DAT-01). Server mode: HTTPS JSON over `/api/*` (Bearer JWT for mutations; public GETs for public data); live sync is client polling of `/api/changes` every ~5 s (no WebSocket/push).

---

## 5. Data Requirements

### 5.1 Storage Keys

| Key | Contents |
|---|---|
| `cricket_users` | `[{id, username, displayName, passwordHash, role:'admin'\|'user', active, createdAt}]` |
| `cricket_tournaments` | `[{id, name, format, visibility, status, ownerId, settings, teams:[{id,name}], players:[{id,name,teamId,role}], assignments:[{userId,role:'co-owner'|'co-organizer'|'scorer'|'viewer'}], startDate, endDate, createdAt, updatedAt}]` |
| `cricket_matches` | `[{id, tournamentId (null=standalone), teamAId, teamBId (null=TBD), label, venue, date, time (optional HH:MM start time, FR-FIX-04), overs, status, toss, playingXI, battingFirstTeamId, scorers, settings, standalone?:{ownerId, teams, players}, result, createdAt, updatedAt}]` |
| `cricket_scores_<matchId>` | Score record (Section 5.2) |
| `cricket_redo_<matchId>` | Redo stack with innings context (Section 5.2) |
| `cricket_settings` | Global settings defaults |
| `cricket_activity_log` | `[{id, at, userId, action, details}]`, latest 1000 |
| `cricket_meta` | `{seedVersion, seededAt?, migratedAt?}` |
| `cricket_session` (sessionStorage) | `{userId}` |

### 5.2 Score Record

`{matchId, innings:[{battingTeamId, bowlingTeamId, battingOrder, bowlingXI, openingStrikerId, openingNonStrikerId, openingBowlerId, target, balls:[event…]}], currentInnings, status, updatedAt, updatedBy}`. All derived state (score, cards, partnerships, result) is recomputed by replaying the event log (`balls`) through the scoring engine; the event log is the single source of truth. The redo stack stores undone events (balls and swaps) with innings context so redo can restore innings setups exactly; it is cleared on divergence (FR-UND-05, FR-SWP-04), completion, reset, or deletion. `ballCount` counts ball events only; `eventCount` counts all events and drives the undo-to-upcoming reset.

### 5.3 Ball Event & Swap Event

Ball event: `{batRuns, extraType: null|'wide'|'noball'|'bye'|'legbye'|'overthrow', extraRuns, wicket: null|{type, outPlayerId, outEnd, fielderId}, shotDirection: null|zoneId, bowlerId, strikerId, nonStrikerId}` — striker/non-striker snapshot the crease state at ball start, enabling exact replay and undo. `shotDirection` is optional metadata (FR-SCO-22): absent on balls saved before v9.8.0, normalized to `null` when missing, unknown, or on a non-qualifying ball.

Swap event: `{type:'swap', at}` — recorded by the Swap batters control (FR-SWP); replay exchanges the striker/non-striker ends. It carries no runs and is not a legal ball.

### 5.4 Data Retention & Integrity

- Local mode: data persists until deleted by an authorized action, factory reset, or browser site-data clearing. Server mode: data persists in MySQL until deleted by an authorized action or factory reset; clearing browser data loses nothing. In both modes users are responsible for JSON backups before destructive operations (FR-DAT-01).
- Referential integrity is maintained by cascade rules: deleting a tournament deletes its matches/scores/redo stacks; deleting a match deletes its score/redo stack; removing users strips their assignments/scorer references (migration and user deletion paths). In server mode deletions additionally write tombstones so polling clients converge (FR-API-13).

### 5.5 Server Database Schema (MySQL)

JSON-document style mirroring the local model (entity bodies are the same JSON shapes as Sections 5.1–5.3; IDs remain client-generated uid strings). Timestamps are app-generated ISO-8601 UTC strings in `VARCHAR(30)` columns, so watermark comparisons keep exact lexicographic semantics:

| Table | Columns |
|---|---|
| `users` | `id TEXT PK, username TEXT UNIQUE, display_name TEXT, password_hash TEXT, role TEXT, active BOOLEAN, created_at TIMESTAMPTZ` |
| `tournaments` | `id VARCHAR(191) PK, owner_id VARCHAR(191), data JSON, updated_at VARCHAR(30)` |
| `matches` | `id VARCHAR(191) PK, tournament_id VARCHAR(191) NULL, data JSON, updated_at VARCHAR(30)` |
| `scores` | `match_id VARCHAR(191) PK, data JSON, version INT, updated_by VARCHAR(191), updated_at VARCHAR(30)` |
| `redo_stacks` | `match_id VARCHAR(191) PK, data JSON, updated_at VARCHAR(30)` (written in the same version-checked operation as the score) |
| `settings` | `id INT PK CHECK id=1, data JSON, updated_at VARCHAR(30)` |
| `activity_log` | `id TEXT PK, at TIMESTAMPTZ, user_id TEXT, action TEXT, details TEXT` (pruned to latest 1000) |
| `tombstones` | `id TEXT, kind TEXT, at TIMESTAMPTZ, PK(id,kind)` (pruned after 7 days) |
| `meta` | `key TEXT PK, value TEXT` (dataset epoch, seed flags) |

The data-access layer (`lib/db.js`) exposes one interface over a single tagged-template SQL core: MySQL via the `mysql2` driver and the `mysqlSql` shim (FR-API-17), and an in-memory double with identical semantics for tests (including version-checked score writes and `>=` watermark filtering).

---

## 6. Non-Functional Requirements

### 6.1 Performance

- **NFR-PERF-01** — Ball entry, undo, and redo shall update the UI effectively instantly in local mode (local computation only). In server mode the UI updates on server confirmation (typically well under a second on a warm function; a cold server may take ~1–2 s for the first request after a quiet spell).
- **NFR-PERF-02** — Public live views shall reflect a scored ball within ~2 seconds in local mode (polling bound; immediately on `storage` events) and within ~5–6 seconds in server mode (polling bound).
- **NFR-PERF-03** — PDF generation for a full two-innings scorecard shall complete in well under a second and produce a small file (reference: ~8.4 KB).
- **NFR-PERF-04** — Server bootstrap shall avoid shipping every completed scorecard: full scores only for live (and redo-bearing) matches; completed scorecards lazy-load on demand (FR-API-04).

### 6.2 Usability

- **NFR-USE-01** — Mobile-first responsive design; scoring controls shall be operable one-handed on a phone.
- **NFR-USE-02** — The scoring view shall never scroll away from the pad during scoring (FR-SCO-13).
- **NFR-USE-03** — Every destructive action shall be confirmable and its outcome toasted; every empty list shall show a helpful empty state.
- **NFR-USE-04** — Settings shall display their inheritance source so users can tell global values from overrides.
- **NFR-USE-05** — The hub design (FR-UI) shall keep all interactive targets at least 44 px and shall meet WCAG AA contrast (≥ 4.5:1) for body text, header/hero text, primary-button text and form-badge text (verified programmatically in `tests/design.test.js`).

### 6.3 Reliability

- **NFR-REL-01** — A refresh, tab close, or browser crash mid-match shall lose no scored ball (per-ball persistence, FR-SCO-02; in server mode, per-ball server persistence).
- **NFR-REL-02** — Concurrent scoring shall never silently overwrite or lose a ball: local mode detects stale tabs and warns (FR-SCO-12); server mode enforces version-checked writes with recompute-and-retry, refusing balls whose crease snapshot changed (FR-API-09).
- **NFR-REL-03** — Derived views (points table, stats) shall always be recomputed from source events, so deletions/resets cannot leave stale aggregates.
- **NFR-REL-04** — Server clients shall converge after deletions, visibility changes, and dataset replacement (tombstones, visibility reconciliation, epoch-triggered refetch, FR-API-05/13); a transient network failure shall surface as a "reconnecting" state and self-heal on the next successful poll.

### 6.4 Security

- **NFR-SEC-01** — Authorization shall be enforced centrally on every write (C-5). UI hiding is a usability aid; handler re-checks are the enforcement. In server mode the server is the enforcement point (same `can()` module, JWT identity), and private data is filtered server-side on every read.
- **NFR-SEC-02** — Passwords shall be stored hashed, never plain text (bcrypt in server mode; legacy local hashes upgrade on first server login).
- **NFR-SEC-03 (limitation, local mode)** — Client-side authentication is demo-grade: anyone with access to the browser/device can read or alter `localStorage`. Local mode is intended for friendly/office tournaments on a trusted device, not adversarial environments. The default admin password shall be changed before real use (both modes).
- **NFR-SEC-04** — Server secrets (`JWT_SECRET`, `SETUP_TOKEN`, `DATABASE_URL`) shall live only in the server's `.env` file (never committed to Git; only the placeholder `.env.example` is); the setup endpoint shall be token-guarded and idempotent; API responses shall be `Cache-Control: no-store`; tokens shall be invalidated on dataset replacement via the epoch claim (FR-API-03).

### 6.5 Portability & Maintainability

- **NFR-PORT-01** — Local mode shall run from `file://` and from any static host with identical behaviour and no installation step. Server mode deploys to any Node.js 18+ host with `npm install`, `npm run build`, and `npm start` (Appendix D); the Next.js workspace root is pinned in `next.config.mjs` (`outputFileTracingRoot`) so stray lockfiles in parent directories cannot misdirect the build.
- **NFR-MAINT-01** — Core logic shall live in pure, documented modules with inline comments covering the storage schema, permission matrix, and settings inheritance; each module (including API handlers, via the DB double) shall be covered by Node tests (Section 9).

---

## 7. Permission Matrix

Hierarchy: **Admin > Owner = Co-owner > Co-organizer > Scorer > Viewer > Public**. Enforcement: central `can(action, resource)` in `js/permissions.js` (actions include `tournament.create/edit/delete/settings/assign/export/view`, `team.manage`, `player.manage`, `fixtures.generate`, `match.create/edit/setup/score/delete/assignScorer/award/view`, `score.reset`, `settings.global`, `users.manage`, `activity.view`, `data.export/import/reset`).

| Action | Public | Viewer | Scorer | Co-organizer | Co-owner | Owner | Admin |
|---|---|---|---|---|---|---|---|
| View public tournament/match | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| View private tournament | – | ✓ (assigned) | ✓ | ✓ | ✓ | ✓ | ✓ |
| Create tournament (becomes owner) | – | – | ✓* | ✓* | ✓* | ✓* | ✓ |
| Edit tournament / settings / teams / players / fixtures | – | – | – | ✓ | ✓ | ✓ | ✓ |
| Create / edit matches (pre-live) | – | – | – | ✓ | ✓ | ✓ | ✓ |
| Create standalone match (becomes owner) | – | ✓* | ✓* | ✓* | ✓* | ✓* | ✓ |
| Score matches (incl. unlimited undo/redo + swap batters while live) | – | – | ✓ | ✓ | ✓ | ✓ | ✓ |
| Override Man of the Match | – | – | – | ✓ | ✓ | ✓ | ✓ |
| Assign tournament roles | – | – | – | ✓‡ | ✓ | ✓ | ✓ |
| Delete match / reset a match's score | – | – | – | ✓ | ✓ | ✓ | ✓ |
| Delete tournament | – | – | – | – | ✓ | ✓ | ✓ |
| Manage users, global settings, activity log, full backup | – | – | – | – | – | – | ✓ |
| Factory reset | – | – | – | – | – | – | ✓ |

\* Any logged-in user can create a tournament (or a standalone match) and becomes its owner; assignments matter only for working on someone else's tournament. Matches lock once live (admins may still edit metadata); undo/redo lock once the result is final. For standalone matches the creator is Owner in this matrix (organizer-level for that match), assigned scorers are Scorer, and match viewing is public for everyone (FR-STD-05). The Delete match action is surfaced on every Fixtures row and match page for permitted users (FR-DEL). ‡ Co-organizers manage non-co-owner roles only; granting/changing/removing Co-owner is owner-level (FR-ACC-03). The Owner (creator) can never be removed or demoted through assignments, and any assignee may leave the tournament (FR-ACC-10).

---

## 8. Business Rules Summary

1. An over is 6 legal balls; wides/no-balls are illegal deliveries and add their penalty runs.
2. Strike rotates on odd runs completed and at over end; penalty runs never cross the batters.
3. Free hit follows a no-ball (if enabled); only run-out/retired-hurt can dismiss on a free hit; a wide keeps it alive.
4. A bowler cannot bowl consecutive overs and is capped by max-overs-per-bowler (auto ⌈overs/5⌉ default). Any XI player may bowl, including the wicket-keeper.
5. All-out occurs at playersPerTeam − 1 wickets (e.g. 7 wickets in an 8-a-side match); retired-hurt batters may return.
6. Innings end on overs, all-out, or target reached; results are win-by-runs, win-by-wickets, tie, or no-result.
7. NRR charges an all-out side the full overs quota; no-result matches are excluded from NRR.
8. Undo/redo are unlimited while live (to event zero, across innings) and locked after the result is final.
9. Man of the Match is decided by the impact-points formula in FR-STA-04, with organizer override.
10. Every ball is saved immediately; the event log is the source of truth and all cards/tables are derived by replay.
11. Swap batters exchanges ends without counting as a ball; it is an undoable event-log entry (FR-SWP).
12. Standalone matches are self-contained (own teams/players, Global → Match settings) and never affect tournament points or stats (FR-STD).
13. A co-owner can do everything the tournament owner can, including deleting the tournament; the Owner (creator) can never be removed or demoted through assignments, and any assignee may leave (FR-ACC-09/10).
14. In server mode the server is the source of truth: every write is permission-rechecked server-side, score writes are version-checked, and a ball entered against a stale view is recomputed against fresh state or refused — never lost, never double-counted, never credited to the wrong batter (FR-API-06/09).

---

## 9. Verification & Validation

Automated Node test suites (run: `npm run build` once, then `npm test`, or `node tests/<suite>.test.js` individually), 539 tests total, all passing at v9.22.0:

| Suite | Tests | Coverage |
|---|---|---|
| `tests/scoring.test.js` | 20 | Legal-ball counting, strike rotation, run-out ends, free-hit restrictions, bowler limits, maidens with byes, 8-player all-out, target chase, ties, retired hurt, undo-by-replay, NRR full-quota, bonus points, head-to-head tiebreakers, settings inheritance, swap batters (ends exchange, next-ball credit, non-legal semantics, free-hit survival, double-swap identity, replay exactness, rejection states, bowler-pick interplay) |
| `tests/storage.test.js` | 36 | Fresh seed, v1→v2 migration (+ edited-draft preservation, idempotency), factory reset, score reset, delete cascades (tournament; live + completed match with points recompute), unlimited undo (exact per-ball state restoration, zero-ball reset, boundary crossing, completion lock, guards), redo (round-trip, boundary/zero-ball restore, divergence, locks), bulk-add parsing/limits, wicket-keeper bowling eligibility, swap undo/redo (ball-count semantics, swap-only reset, divergence), standalone matches (create/context/settings, permissions, full flow to result + MoM, tournament exclusion, delete cascade, export/import), co-owner role (owner parity across all actions, assignment add/promote/remove with role-named logging, owner protection, co-owner grant restrictions, self-removal, storage guards for undo/redo/reset/delete) |
| `tests/stats.test.js` | 7 | MoM points arithmetic and tiers, bowler-beats-batter, tie-breaks, NR/tie handling, tournament aggregates (averages, HS*, BBI, caps) |
| `tests/mvp.test.js` | 7 | Tournament MVP points (FR-STA-10…11): impact + 25-point MoM bonus aggregation across matches agreeing with `Stats.computeMatchImpact` per match, per-match breakdowns summing to totals, shared ranks and tie-breaks, bonus for a picked MoM missing from the impact table, empty/no-result states, UI wiring (script order, leaderboard, token-only styles) |
| `tests/milestones.test.js` | 16 | Milestones (FR-STA-14…16): batting marks crossed on the right ball with balls-faced/wide accounting, hat-tricks (three in three, across overs, run-out breaks, wide neutrality, no second event on a fourth), five-for figures at the crossing, live banners (approaching, celebration, hat-trick ball, none after innings end), tournament list (highest mark per innings, bowling-team attribution, counts, super-over exclusion) |
| `tests/share.test.js` | 18 | Shareable live score (FR-SHA-01…03): share-URL building (hash stripping, id encoding, file://), score-message lines for live/chase/completed/upcoming, network share links, QR spec vectors (format/version bits), finder/timing/dark-module structure, smallest-version choice, and independent decode round-trips (format read-back, unmasking, zigzag walk, deinterleaving, zero Reed–Solomon syndromes, byte-payload parse) incl. version 7+ codes, SVG/card/strip markup with escaping and the local-mode note, UI wiring |
| `tests/scheduling.test.js` | 24 | Fixture scheduling (FR-FIX-04…06): time normalization/validation and 12-hour formatting (incl. legacy `startTime`), real-date validation and weekday labels, day labels and date arithmetic, schedule ordering (dated→undated, timed→TBC, stable tie-breaks), next-match selection (future preferred, overdue surfaced), countdown labels (minutes/hours, starting soon, awaiting, tomorrow/in-days, date-only), calendar grouping with counts, week-ahead counts, venue/team same-start clash detection with double-header/TBD/completed exclusions, UI wiring (script order, calendar/clash/next-up hooks, time inputs + date-required validation, generation defaults, token-only styles) |
| `tests/revisedtarget.test.js` | 33 | Rain revised-target calculator (FR-SCO-30…32): resource model endpoints/monotonicity and proportional wickets-independence, Team 1 resource (full/all-out/ended-early), pre-chase targets for both methods (180 → 100 resource / 91 proportional in 10 overs), ended-early target rise, validation + 5-over-minimum warning, mid-chase resource-lost arithmetic with par-now, successive revisions, par standings and outcomes, snapshot history, replay with revision events (ends when already past the new target, continues and ends on reaching it, zero-balls end, legacy replay unchanged), result margins against par (win/tie/loss + unrevised equivalence), DLS-style NRR (par over revised quota), storage apply/undo/redo of revisions incl. second-revision undo, commentary rain lines with revised chase equations, UI wiring (script order, rain hooks, token-only styles, PDF label) |
| `tests/teamcolors.test.js` | 21 | Team colours + player avatars (FR-UI-08…10): 12-colour palette distinctness and AA text pairing, hex normalization/validation, deterministic distinct assignment for legacy teams, explicit colours reserving their hex, invalid colours treated as unset, >12-team assignment, next-unused and pair colours, player initials (first+last/single/edge), avatar fallbacks, charts wearing validated team colours (junk colours ignored, token fallback), PDF model colours/initials, PDF bytes drawing chips/bars/initials, legacy colourless PDF still building, UI wiring (script order, picker wiring, clone preservation) and print colour retention |
| `tests/records.test.js` | 17 | Record book (FR-STA-20…22): highest/lowest team totals with successful-chase exclusion, highest individual score, best bowling figures, fastest fifty/hundred by balls faced at the crossing ball, most sixes/fours in an innings, most team sixes, most sixes overall, tie-breaks (supporting figure then earliest date), completed-only with live and super-over exclusion, `result.innings` fallback for team totals, tournament wrapper, per-player held records, empty states, UI wiring (script order, nav/route, Stats-tab card, profile badges, token-only styles) |
| `tests/scorerpad.test.js` | 10 | Big-button scorer pad (FR-SCO-33…35): mode normalization, per-device persistence with corrupt/throwing-storage fallback, layout contract (big targets ≥72px/sticky/haptics, standard 44px floor), identical button order with settings-driven boundaries and extras gating, pad/toggle HTML with the existing data-runs/data-extra/#btn-wicket hooks and accessible labels, haptic lengths, UI wiring (script order, scoring hooks, token-only big styles, body-class lifecycle) |
| `tests/partnerships.test.js` | 13 | Partnership stats (FR-STA-12…13): stand derivation (runs/balls/per-batter split/extras/score at fall agreeing with the scoring summary), unbroken at target/overs, retired hurt keeping the wicket number with fresh return stands, non-striker run-out, wides and swap neutrality, 50/100 milestones, custom boundary values, highest-list ordering/tie-breaks/by-wicket bests with super-over exclusion and live stands included, empty states, HTML escaping, UI wiring (script order, scorecard/Stats hooks, print, token-only styles) |
| `tests/career.test.js` | 12 | Player careers (FR-STA-07…09): name-normalized identity merging across tournaments/standalone (case/spacing variants combine; distinct names and orphan ids do not), career aggregates agreeing with the tournament Stats tab, HS/BBI across tournaments, ducks, five-wicket hauls, MoM counts, per-tournament breakdowns summing to the career, match-by-match lines incl. DNB, super-over exclusion, leader tie-breaks, search/sort helpers, empty states, UI wiring (nav/routes/visibility scoping/score preload/token-only styles) |
| `tests/scroll.test.js` | 5 | Scroll save/restore round-trip, route-key preservation logic |
| `tests/pdf.test.js` | 7 | PDF structure and xref offsets, content/footers, multi-page pagination, WinAnsi sanitization, model assembly, filenames |
| `tests/api.test.js` | 147 | Server handlers vs in-memory DB: setup idempotency + token guard, login (ok/bad/deactivated), JWT requirement + epoch invalidation after reset/import, user management + delete reference-stripping, assignments (co-organizer cannot grant co-owner, owner protected, self-removal, assignments-via-PUT rejected, stale PUT 409), match diff-authorization (edit/setup/score/award/scorers groups, standalone squad lock, tournament move, status transitions), score version conflicts (409 + retry, redo round-trip, completed lock, organizer-only MoM), state/changes watermarks + tombstones + epoch refetch, private-tournament visibility, delete permissions + cascades (incl. co-owner), export/import round-trip, legacy FNV password upgrade to bcrypt, activity logging, factory reset reseeding; route-adapter routing simulation (pre-parsed `req.query` params: login/me/change-password, nested assignment params, encoded ids, 404/405); watermark robustness regression (`since=0`/malformed/missing → 200; fake-pool MySQL binding checks for canonical ISO timestamps) |
| `tests/backend-race.test.js` | 8 | Server session race (FR-API-03 guard): stale public state/changes/401 resolving after login leave the session intact (token, currentUser, private data); genuine expiry with the current token still fires authLost; superseded-token 401 ignored; login resolving after logout discarded. Deterministic deferred-fetch harness over the real `js/backend.js` |
| `tests/nextapi.test.js` | 12 | Next.js production server (FR-API-15/16): spawns `next start` (PORT env, memory demo mode) — SPA served at `/` via the rewrite, `/js/backend.js` asset, health before setup, setup token guard (403) + seeding, admin login, authenticated state, tournament + match + score round-trip, stale-score 409, `/api/changes` watermark 200, `.env` not served (404), unknown API path 404 JSON |
| `tests/mysqldb.test.js` | 15 | MySQL data layer (FR-API-17): mysqlSql shim `?`-placeholder order/rows+header passthrough, createMysqlDb over a fake pool (MySQL DDL shape — JSON columns, TINYINT(1), VARCHAR(30) timestamps, inline indexes; information_schema init check; TINYINT→boolean mapping; JSON string/object handling; ON DUPLICATE KEY UPDATE upserts; affectedRows version-conflict paths for putScore/deleteScore; reserved `key`/`value` meta columns; pool exposure) |
| `tests/superover.test.js` | 15 | Super over (FR-SCO-14…17): meta validation, 2-wicket/6-ball/target endings, regulation-limit isolation, batting-order alternation, outcome (decided/tied-repeat/in-progress), stats + tournament-aggregate exclusion, points/NRR treatment, undo/redo across the super-over boundary, legacy-score replay |
| `tests/design.test.js` | 16 | World Cup hub design (FR-UI-01…07): no picker/bootstrap/`data-theme`/`cricman_theme` remnants, theme.js deleted, hub tokens as base `:root` tokens (navy header, gradient hero, magenta accent), hub.js computations (team initials, last-five form badges, date-only and timed countdowns, next match, progress stages, bracket grouping incl. SF-labelled finals), responsive safeguards, single hub logo, light print, WCAG AA contrast of the palette |
| `tests/charts.test.js` | 12 | Match charts (FR-SCO-18…20): over-by-over derivation (extras, wickets, partial overs, cumulative totals agreeing with the scoring summary), swap/retired-hurt neutrality, empty-state suppression, axis ticks, Manhattan bars/wicket markers/partial styling, worm lines/wicket dots/end labels/target line, label escaping, HTML assembly + data table, super-over exclusion, legacy-score replay, token-only colours + script load order |
| `tests/wagonwheel.test.js` | 14 | Wagon wheels (FR-SCO-24…26): zone-angle geometry, shot-length scaling, deterministic fan-out, team/per-batter aggregation, boundary styling + tooltips, empty states (no balls / no directions / legacy matches), score neutrality, super-over wheels, HTML escaping, UI wiring (load order, scorecard hook, token-only styles) |
| `tests/commentary.test.js` | 20 | Auto commentary (FR-SCO-27…29): ball labelling (legal balls + extras), headline format, wording for every ball kind (boundaries ± zone, wides, no-balls + free hits, byes/leg-byes, overthrows, all dismissals, retired hurt), running score/batter figures vs the scoring engine, over-end summaries + chase equation + maiden figures, milestones (fifty/hundred, five-wicket haul, partnership, team hundred), dot-streak notes, innings-end lines, empty/legacy/swap/super-over handling, determinism, HTML grouping/escaping, UI wiring (load order, scorecard + scoring hooks, token-only styles) |
| `tests/shotdirection.test.js` | 15 | Shot-direction capture (FR-SCO-21…23): 8-zone model (ids/labels/angles), batter-runs accounting, qualifying-ball matrix (scoring shots vs dots/wides/byes/wickets), defensive normalization, applyBall storage + computed block, score/card/strike neutrality, replay preservation, legacy-score compatibility, per-batter/zone summaries + last-shot lookup, summary HTML escaping, undo/redo preservation, super-over capture, UI/backend wiring (picker, intent plumbing, load order, token-only styles) |

Integration verification at v8 (beyond the unit suites): (a) an HTTP smoke test driving the real route modules over HTTP against the in-memory DB — health/setup gating, login, tournament + assignments, match start, two scorers racing (stale write 409 → refetch → recompute → no ball lost), public state, changes watermark, finish lock, export, lazy completed-score fetch (25/25 checks); (b) a two-device jsdom test loading the real frontend against the real API — server detection + badge, UI login/tournament/bulk-players/fixtures/setup/start, scoring, a second public device seeing the live score and polling updates, a second scorer's stale ball refused without loss or double-count, fresh ball applied, cross-device undo visibility (18/18 checks); (c) a local-mode jsdom test confirming unchanged local behavior (12/12 checks). At v9.0.0, a real-MySQL integration check ran the built Next.js server (`next start`) against a live MySQL-compatible server (MariaDB 10.11 test engine; SQL targets MySQL 8 semantics — no `RETURNING`) through the `mysql2` driver (FR-API-17): health before/after setup, setup seeding, admin login, authenticated state, tournament + match creation, version-checked score write/read round-trip, stale-write 409, `/api/changes` watermark 200, score + tournament persistence across a server restart, and schema shape (9 tables, seeded admin row with `active=1`, JSON document columns) — 17/17 checks. Earlier jsdom smoke tests covered the v6 flows (standalone creation → players → setup → scoring → swap/undo → delete-match prominence and cascades).

Acceptance criteria (all met at v8): a scorer can run a full match end-to-end (setup → score → result → points/stats/MoM → PDF) on a phone browser offline (local mode) or against the server deployment, in a tournament or as a standalone match; a refresh mid-match restores exact state; public viewers see live updates (same-browser tabs locally; any device in server mode); undo/redo/swap behave per FR-UND/FR-SWP; Delete match is findable on every Fixtures row and match page (FR-DEL); a co-owner can score, manage, and delete the tournament exactly like the owner while the Owner (creator) remains protected (FR-ACC-09/10); generated PDFs open in standard readers (`pdfinfo`-validated); in server mode two scorers on different devices cannot lose or double-count a ball (FR-API-09) and no permission can be bypassed by calling the API directly (FR-API-06).

---

## 10. Limitations & Future Enhancements

Known limitations (by design or constraint):

- L-1: Local-mode auth is not real security (NFR-SEC-03); server mode provides server-side auth and enforcement.
- L-2: Local-mode data is confined to one browser profile; no cross-device live sync (manual JSON transfer only). Clearing site data deletes the dataset — export backups regularly. Server mode removes this limitation.
- L-3: One innings pair per match; Test format is unlimited-overs single-innings-per-side. No super overs or DLS; ties stand. Knockout TBD slots are filled manually.
- L-4: No arbitrary ball editing (corrections are undo + re-enter, keeping the event log consistent).
- L-5: PDF uses standard Latin fonts; names in non-Latin scripts (e.g. Bengali) degrade to placeholders in the PDF (the app UI itself handles them normally).
- L-6: Server sync is polling-based (~5 s), not push; a scored ball appears on other devices within a few seconds, not instantly. Server mode requires internet. Non-score concurrent edits (e.g. two organizers editing the same tournament) resolve as last-writer-refreshed: the stale editor is told to redo the change rather than having it auto-merged.

Candidate future enhancements: push-based live sync (WebSocket/SSE); super-over tie resolution; DLS rain adjustments; wagon-wheel/manhattan charts; player career profiles across tournaments; shareable public links per match; Bangla UI localization.

---

## 11. Appendices

### Appendix A — First Run (local mode)

1. Open `index.html`. The app starts fresh (no demo data).
2. Log in as `admin` / `admin123`; change the password immediately.
3. Create scorer/organizer accounts (Admin → Users) as needed.
4. Create a tournament → add teams/players → generate fixtures → set up and score matches.

### Appendix B — Man of the Match Formula (Quick Reference)

Batting: runs + 1/four + 2/six + milestones (50:+10, 100:+15 more) + SR bonus (≥10 balls: SR≥150:+10, SR≥200:+20) + not-out:+5.
Bowling: 25/wicket + haul (3W:+10, 5W:+20) + 5/maiden + economy bonus (≥2 overs: ≤6:+10, ≤4:+20).
Fielding: +10 per catch/stumping/run-out. Winning team: +10 each. Ties: winning team → wickets → runs → fewer balls → batting order.

### Appendix C — File Structure

```
app/layout.js               Next.js root layout (metadata)
app/page.js                 Placeholder root route ('/' rewrite serves the SPA)
app/api/[...path]/route.js  Next.js API entry: adapts requests to lib/dispatch.js (FR-API-15)
next.config.mjs             Next.js config ('/' → /index.html rewrite, serverExternalPackages, outputFileTracingRoot pinned to the project)
lib/dispatch.js             Shared API routing (FR-API-15)
lib/db.js                   MySQL data layer: mysql2 driver + in-memory double (JSON columns, versions, tombstones, watermark hardening)
lib/auth.js                 bcrypt/JWT auth with epoch invalidation
lib/handlers.js             Endpoint logic with server-side permission re-checks
lib/http.js                 HTTP adapter (auth, body parsing, setup guard)
public/index.html           Hash-routed SPA shell
public/css/styles.css       Mobile-first styles + print scorecard styles; World Cup hub design tokens (navy header, gradient hero, magenta accent) (FR-UI)
public/js/hub.js           Hub design helpers: team initials, form badges, countdowns, progress stages, bracket grouping (pure, FR-UI-04…06)
public/logo.svg             CricMan logo (hub navy/magenta mark, single logo) (FR-UI-07)
public/js/scoring.js        Pure scoring engine (Node-testable)
public/js/points.js         Points table + NRR (pure)
public/js/settings.js       Settings inheritance Global -> Tournament -> Match
public/js/stats.js          MoM impact points + tournament stats (pure)
public/js/charts.js         Match charts: Manhattan + worm SVG builders (pure, FR-SCO-18…20)
public/js/shotdirection.js  Shot-direction summaries: per-batter/zone aggregation + HTML (pure, FR-SCO-21…23)
public/js/wagonwheel.js     Wagon wheels: per-batter/team SVG shot maps from shot directions (pure, FR-SCO-24…26)
public/js/commentary.js     Auto ball-by-ball commentary: generated lines, milestones, over summaries + HTML (pure, FR-SCO-27…29)
public/js/career.js         Player career stats across tournaments: identity merging, aggregates, breakdowns, match lines, search/sort (pure, FR-STA-07…09)
public/js/mvp.js            Tournament MVP points: per-match impact points + 25-point MoM bonus aggregated into the MVP leaderboard with per-match breakdowns (pure, FR-STA-10…11)
public/js/partnerships.js   Partnership stats: per-innings stands with per-batter splits + tournament highest-partnerships list and best-by-wicket table (pure, FR-STA-12…13)
public/js/milestones.js     Milestones: batting marks, five-wicket hauls and hat-tricks per innings, live banners, and the tournament milestones list (pure, FR-STA-14…16)
public/js/scheduling.js     Fixture scheduling: start-time validation/formatting, schedule ordering, calendar grouping, next-match/countdown labels, venue/team clash detection (pure, FR-FIX-04…06)
public/js/revisedtarget.js  Rain revised-target calculator: resource (DLS-lite) + proportional methods, par scores, revision snapshots (pure, FR-SCO-30…32)
public/js/teamcolors.js       Team colours + player avatar initials: 12-colour AA palette, deterministic assignment, initials (pure, FR-UI-08…10)
public/js/records.js          Record book: team totals, individual scores, bowling figures, fastest marks, boundary records + holders (pure, FR-STA-20…22)
public/js/scorerpad.js        Big-button scorer pad: pad modes, per-device preference, layout contract, pad/toggle HTML (pure, FR-SCO-33…35)
public/js/share.js          Shareable live score: public scorecard links, score share text, network share intents, and a dependency-free QR encoder (byte mode, EC-M, SVG output) with share card/strip markup (pure, FR-SHA-01…03)
public/js/storage.js        Schema, seed/migration, export/import, undo/redo, bulk add, pure scoreOps
public/js/auth.js           Local-mode login/logout, session, user management
public/js/permissions.js    Central can(action, resource) + matrix (shared with API)
public/js/scrollkeeper.js   Scroll preservation across re-renders
public/js/pdf.js            Hand-written PDF scorecard generator (pure)
public/js/config.js         Backend config (API base, probe timeout, poll interval)
public/js/backend.js        Local/server backend: mode detect, cache + polling, version-checked writes
public/js/app.js            Router, views, scoring UI, toasts/modals
tests/*.test.js             458 Node tests (22 suites)
package.json                Next.js + dependencies (next, react, mysql2, bcryptjs, jsonwebtoken); scripts dev/build/start/test
.env.example                Environment template (placeholders only)
DEPLOYMENT.md               VPS deployment guide (Next.js build + MySQL + Apache + PM2 + HTTPS)
docs/SRS.md                 This document
README.md                   Run/deploy guide, schema, matrix, limitations
```

### Appendix D — VPS Deployment (Self-Hosted MySQL + Apache)

The same project runs on your own VPS (Ubuntu 22.04/24.04) as a Next.js production server (FR-API-16) with MySQL on the same machine (FR-API-17); the full step-by-step guide with exact commands is `DEPLOYMENT.md` in the project root. Summary:

1. Prepare the server: `apt update && apt upgrade -y`; firewall (`ufw`) allows OpenSSH, 80, 443. Point the domain's A record at the VPS IP.
2. Install Node.js 22 LTS (NodeSource `setup_22.x`), MySQL, Apache, and Git (`apt install -y nodejs mysql-server apache2 git`), then run `sudo mysql_secure_installation` once.
3. Create the database: `sudo mysql -e "CREATE DATABASE cricdoc CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; CREATE USER 'cricdoc'@'localhost' IDENTIFIED BY '…'; GRANT ALL PRIVILEGES ON cricdoc.* TO 'cricdoc'@'localhost'; FLUSH PRIVILEGES;"`. Verify with `mysql -u cricdoc -p -e "SELECT 1;"`.
4. Clone the repo to `/var/www/cricdoc`; `npm install`.
5. Create `.env` from `.env.example`: `DATABASE_URL=mysql://cricdoc:…@localhost:3306/cricdoc `JWT_SECRET` and `SETUP_TOKEN` from `openssl rand -hex 32`, `PORT=3000`; `chmod 600 .env`.
6. Build and test run (`npm run build`; `npm start`; `curl http://localhost:3000/api/health`), then run permanently under PM2 (`pm2 start npm --name cricdoc -- start`, `pm2 save`, `pm2 startup`).
7. Apache virtual host: `a2enmod proxy proxy_http headers ssl rewrite`; `/etc/apache2/sites-available/cricdoc.conf` with `ServerName`, `ProxyPreserveHost On`, `ProxyPass`/`ProxyPassReverse` to `http://127.0.0.1:3000/`, `RequestHeader set X-Forwarded-Proto "http"`, and per-site logs; `a2ensite cricdoc`, `a2dissite 000-default`, `apache2ctl configtest`, `systemctl reload apache2`.
8. HTTPS: `apt install -y certbot python3-certbot-apache`; `certbot --apache -d your-domain` (auto-renewing).
9. First-time setup: visit `https://your-domain/api/setup?token=…` once (creates tables + seeds `admin`/`admin123`), log in, change the admin password immediately, remove `SETUP_TOKEN` from `.env`, `pm2 restart cricdoc`.

Data lives in your own MySQL, so all devices share live scores with no third-party service or usage limits. Backups: daily `mysqldump` cron (7-day retention; restore by piping the dump into `mysql`) plus in-app JSON export (Admin → Data). Updates: `git pull && npm install && npm run build && pm2 restart cricdoc` (the build step is required — `npm start` serves the compiled `.next/` output). `CRICKET_DB=memory` runs a database-free demo whose data is lost on restart. Troubleshooting covers PM2/Apache logs (`/var/log/apache2/error.log`), proxy-module 502/503s, `configtest` errors, missing `DATABASE_URL`, MySQL service status, access-denied (user/host mismatch), unknown-database errors, and port conflicts.


*End of SRS v2.21.0.*
