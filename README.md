# CricMan — Cricket Tournament & Live Scoring

**Version:** v9.43.0 (Next.js 16.5 + MySQL — standalone self-hosted deployment, see DEPLOYMENT.md; SRS v2.42.0). Requires Node.js ≥22.

**What's new in v9.43.0:** **Commentary filter** — find the balls you care about without scrolling the whole feed. Every innings scorecard's **Commentary** section gains a filter bar: **All balls**, **Boundaries** and **Wickets** chips, plus **Batter…** and **Bowler…** dropdowns listing everyone who has faced or bowled a ball in that innings (with their ball counts). Pick one and the feed narrows to just those balls — boundaries are fours and sixes off the bat, wickets include run-outs — with a "Showing X of Y balls" line, over headings only where balls remain, and a clear "No balls match this filter" message when nothing fits. Your chosen filter stays put while a live match updates, works the same on super-over innings, and the labels follow the Bangla/English toggle. It is purely a view: nothing about the score or stored balls changes, and the latest-ball line under the score always shows the newest ball.

**What's new in v9.42.0:** **Tournament summary PDF** — the whole tournament in one printable pack, ready for prize-giving, the notice board or the group chat. The **Awards** tab gains a **Download summary PDF** button that builds a real PDF on your device (the same engine as the match scorecard PDFs — no print dialog, works offline) named after your tournament. It opens with a cover naming the **champion** and runner-up, then walks through the **points table** (one table per group in grouped tournaments, with form and net run rate), the **knockout results** round by round with the final highlighted, the full **awards list** in ceremony order, the **top stats** — top five batters, top five bowlers and the MVP leaderboard — the **tournament record book** (highest total, highest score, best figures, fastest fifty and more, with who holds each record), and the **Team of the Tournament** with reserves. Download it mid-tournament and it honestly labels itself **provisional**, with leaders so far and the matches-played count; download it before a ball is bowled and every section explains itself instead of printing blanks. Everything is worked out from matches already scored — super overs never count — so existing tournaments get their summary immediately, and the button follows the Bangla toggle.

**What's new in v9.41.0:** **Chase rate tracker** — see the chase as a race between two rates, over by over, right under the win predictor on every chase scorecard. The new **Chase rate tracker** block plots your **current rate** (runs per over scored so far, in the chasing team's colour) against the **required rate** (runs per over still needed, dashed in the defending team's colour) from the first ball to the current one: when the solid line is above the dashed line the chase is ahead of the pace, and every **crossover** — the over where the lines swap — is ringed on the chart and listed underneath ("slipped behind the required pace after over 2"). Tiles show the current and required rates now, the rate the chase **started** at, and the **highest required rate** it has faced and when; notes name the **biggest required-rate jump** (the over that hurt most), the **biggest relief** (the over that eased it), the **last 5 overs** scoring rate, and how many overs ended ahead, behind or level. A per-over table (score, runs that over, both rates, the gap, runs off balls still needed, and an Ahead/Behind badge) prints with the scorecard, wicket overs are dotted on the chart, and a rain revision shows as a marked jump to the new required rate — earlier overs keep the rate they were played at. The share message for a live chase now carries the rates too ("scoring at 11.00 an over, need 9.00"). Everything is worked out from balls already scored — live and past chases show their tracker immediately — follows the Bangla toggle, and needs no new data.

**What's new in v9.40.0:** **Self-diagnosing setup screen** — if CricMan ever shows "Server setup needed", it now tells you exactly what is wrong instead of leaving you guessing. The screen names the **database it connected to** and the precise problem: if your `DATABASE_URL` is missing the database name at the end (it must end with `/<dbname>`, for example `/cricdoc`), it says so plainly and warns you **not** to run the one-time setup link — your existing tables are fine, the app just cannot see them; if it connected to a database where the CricMan tables were not found, it names that database so you can spot a wrong name at a glance, and reminds you that **pulling or building new code does not restart a running server** (stop the old process before `npm start`, or it keeps the old `.env` values); if MySQL cannot be reached at all, it shows the error code. The same diagnosis is available as JSON at `/api/health` (`database`, `setupReason`, `setupMessage`) — handy when checking an update: after `git pull`, stop the old server, run `npm install` (if dependencies changed), `npm run build`, then `npm start`, and `/api/health` should say `"setup":true` with your database named.

**What's new in v9.39.0:** **Dismissal analysis** — find out how wickets actually fall in your tournament. Every **Stats** tab gains a **Dismissal analysis** card: a stacked bar showing the share of **bowled, caught, LBW, run out, stumped and hit wicket** dismissals (always with the counts behind each percentage), the **average score and balls faced** of batters dismissed each way, how many wickets the **bowler** earned versus how many were **run-outs**, and whether openers, the middle order or the tail lose their wickets most. Below it, a **per-team** table shows each batting side's mode split — a team bleeding run-outs stands out at a glance — a **per-batter** table shows how every batter gets out, with their **main mode** flagged **dominant** when at least half of their 3+ dismissals come one way (a coaching cue: "most often out caught — 5 of 9"), plus average score when out and ducks; and a **per-bowler** table shows how each bowler takes wickets, including **caught & bowled**. Every **player profile** gains the same view for one career — how they get out, how they take wickets, and their fielding involvements. Retired hurt is never counted as a dismissal (it is tallied separately, and a batter who returns and is later out counts once), super-over balls never count, and everything is worked out from matches already scored, follows the Bangla toggle, and prints with the page.

**What's new in v9.38.0:** **Live MVP race** — see who is winning **Man of the Match** right now, ball by ball, just like the MVP race graphic on TV. Every match page and the scoring page gain a **Live MVP race** card that replays the ball log through the exact Man-of-the-Match points (1 per run with four/six, milestone and strike-rate bonuses; 25 per wicket with haul, maiden and economy bonuses; 10 per catch, stumping or run-out): the current leader with their points and the gap to second place, team-colour bars for the top five, a full top-8 table (batting/bowling/fielding split, how far behind each player is, and a **Still in it** badge for anyone within one wicket — 25 points — of the lead), how many points the runner-up needs to take over, the biggest single-ball jump, and every **lead change** with the ball it happened on. While the match is live the card honestly notes that the winning-team +10 is not added yet, so a close race can still flip at the end; on completed matches the race is final and says whether that +10 swung the winner, and whether the points leader matches the stored Man of the Match (an organizer pick still overrides). Everything is worked out from balls already scored — live and past matches show their race immediately, and super-over balls never count.

**What's new in v9.37.0:** **Venue insights** — find out what each ground does to a game. Every tournament's **Stats** tab gains a **Venue insights** card with one card per ground: how many matches it has hosted, a split bar showing how often teams **won batting first** versus **won chasing** there (always with the counts behind the percentage), the **average first- and second-innings totals**, the **highest team total**, the **lowest completed total** (successful chases never count as collapses), the **highest successful chase**, and the ground's **top performers** — most runs, most wickets, best batting score and best bowling figures, linked to their career profiles. Grounds are grouped by name, so "Main Ground", "main ground" and "Main  Ground" add up as one venue; matches with no venue recorded are counted in a coverage note instead of vanishing. The **Records** page gains the same cards across every tournament you can view, and every match page at a ground with history now carries a one-line hint — **"At this venue: avg 1st innings 142.5 · chase wins 60%"** — so captains can weigh the toss before a ball is bowled. Ties and no-results never skew the percentages, a super-over decider counts as a win, a ground with fewer than three decisive matches leads with plain counts, and everything is worked out from matches already scored, follows the Bangla toggle (venue names stay as you typed them), and prints with the page.

**What's new in v9.36.0:** **CSV export pack** — take your tournament data into a spreadsheet. New **Download CSV** buttons sit beside the tables they export: the **Points** tab exports the points table (grouped tournaments keep their per-group sections, positions restart per group, last-five form included), the **Stats** tab exports the **batting** and **bowling** tables column-for-column as shown, the **Fixtures** tab exports every fixture and result (date, start time, venue, result and Man of the Match), the **Players** page exports the full **career** table (runs, wickets, fielding, Man of the Match awards and career MVP points), and every match page exports its **scorecard** (both innings' batting and bowling lines, did-not-bat players and innings totals). Files are Excel-safe UTF-8 — Bangla names open correctly instead of garbled — with proper quoting for names containing commas or quotes, plain numbers a spreadsheet can calculate with, and an empty cell (never a dash or NaN) where an average is undefined; a not-out highest score keeps its star. Because every file is built from the same figures the screen shows, the CSV always agrees with CricMan. Headers stay in English and numbers always use Western digits whatever language the app is in, so the files stay machine-readable; button labels follow the Bangla toggle. A button stays disabled with a short note until there is data to export. Filenames carry the tournament name and date, and everything is generated on your device from matches already scored.

**What's new in v9.35.0:** **Toss & chase insights** — find out whether your tournament is a bat-first or a chase ground. Every tournament's **Stats** tab gains a **Toss & chase insights** card: a split bar showing how often teams **won batting first** versus **won chasing** (always with the counts behind the percentage), what captains did at the toss — how often they chose to bat or bowl, how often the **toss winner went on to win**, and whether choosing bat or bowl paid off — and the **scoring environment**: the average first-innings total, the average winning margins, the **highest successful chase** and the **lowest total defended**, plus a **toss luck** table ranking teams by tosses won. Ties and no-results never skew the percentages, a super-over decider counts as a win, rain-revised margins are measured from par, and matches where nobody recorded the toss still count toward the batting-first figures — the card says exactly how many matches its toss numbers rest on. With fewer than three decisive matches it leads with plain counts instead of a misleading percentage. Everything is worked out from matches already scored, follows the Bangla toggle, and prints with the Stats tab.

**What's new in v9.34.0:** **Player form graph** — see at a glance who is flying and who is fading. Every player profile now opens its numbers with a **Recent form** card: the **last 5 batting scores** drawn as a sparkline (hollow markers for not-out innings, did-not-bat games noted separately) and the **last 5 bowling figures** as wickets bars, both in the player's team colour. **Hot / Steady / Cold / New** badges sum up each discipline and the player overall — Hot needs a last-3 average at least one-and-a-half times the career average with real runs behind it (or five wickets / a much cheaper economy with the ball), Cold is the mirror image, and anyone with fewer than three innings is simply **New**, too early to judge. Current **streaks** (straight 30+ scores, straight wicket innings) and a **last-5-versus-career** table sit underneath. The **Players directory** gains a form badge and a tiny trend sparkline on every row, and every tournament's **Stats** tab gains an **In form** card ranking its top five batters by last-5 runs and top five bowlers by last-5 wickets in that tournament. Everything is worked out from matches already scored — super overs never count — so form appears immediately, follows the Bangla toggle, and prints with the profile.

**What's new in v9.33.0:** **Auto match report** — every finished match now writes its own report. Open a completed scorecard and the new **Match report** card tells the story of the game: the result headline with the margin and balls to spare, a short paragraph for each innings (top scorer, best partnership, pick of the bowlers, and how fast the scoring went — including the fastest fifty), and the **turning points** picked out from the ball-by-ball record — the biggest over, the spell where wickets tumbled in a cluster, the ball that sealed the chase (or the moment the required rate ran away), and the fifties, hundreds, five-fors and hat-tricks as they fell, each with its ball and the score at the time. The **top performers** table ranks the match's impact points under the Man of the Match, and super overs, rain-revised targets and impact-player swaps each get their own line when they happened. **Copy report** puts a clean plain-text version on your clipboard for WhatsApp or Facebook (the share buttons send it too), and it prints with the scorecard. Live matches simply say the report arrives after the match, and washed-out games get a short factual note instead of an invented story. It is worked out entirely from the balls already scored — no typing, nothing extra to save — so matches from before this update get their reports immediately. Card labels follow the Bangla toggle; the report text itself is in English, like the auto-commentary.

**What's new in v9.32.0:** **Player comparison** — settle "who's better?" with numbers. The new **Compare** page (also a **Compare** button on every player profile and on the Players page) puts any two players side by side across their whole careers: **batting** (runs, highest score, average, strike rate, 50s/100s, boundaries, ducks), **bowling** (overs, wickets, best figures, average, economy, strike rate, five-wicket hauls), **fielding** (catches, stumpings, run-outs) and **impact** (career MVP points and Man of the Match awards), with the **better figure highlighted** in every row and a "who leads" score at the top. The rules are honest ones: lower wins for ducks and bowling averages, and an average with no dismissal or wicket yet shows **—** and wins nothing by default. Underneath sits the **head-to-head matchup** — every ball the two actually bowled to each other in completed matches, with runs scored, runs conceded and wickets each way (run-outs are never credited to the bowler, wides don't count as balls faced, super overs never count), or a plain "never faced each other" when they haven't. Pickers search the career directory, comparisons have shareable links (`#/compare/<player>/<player>`), everything prints cleanly, and labels follow the Bangla toggle. Careers combine across tournaments by player name exactly like the Players page, over the tournaments you can view — computed from matches already scored, so it works immediately.

**What's new in v9.31.1:** **Win predictor aligned with the rain par score, plus a database-driver security update.** The predictor now uses the same resource model as the rain revised-target calculator (overs remaining and wickets in hand, weighted identically), so when the chasing side is exactly on the par score the predictor reads level — the two numbers on the scorecard can no longer disagree. Chases also open honestly now: instead of every chase starting at 50%, the opening estimate takes the target into account — chasing 120 in 20 overs opens as a chase-favoured game, chasing 220 opens the other way, and a typical target opens near even — with that opening judgement fading as the actual scoring takes over. While a match is still undecided no side is ever shown at 0% or 100%. Separately, the **mysql2** database driver is updated to **3.26.6**, fixing a medium-severity denial-of-service flaw a malicious database server could trigger; nothing about scoring, data or setup changed — update as usual (`git pull && npm install && npm run build`).

**What's new in v9.31.0:** **Live win predictor** — every chase now carries a win-probability bar, just like on TV. Under the live score on the scorecard (and on the scoring page) a bar in the two team colours shows each side's chance — **"Beta 68% · Alpha 30%"**, with a small tie share when the finish could land exactly level — plus who is favourite, the need line ("Need 27 off 18 balls"), and a **projected final score**. The estimate is worked out from the runs, wickets and balls remaining, the required rate and how fast the chasing side has been scoring lately, and it updates after every ball; a small graph underneath traces how the chase percentage swung ball by ball and names the **biggest swing** ("Beta 41% → 63% at 3.2 ov") — the wicket or the six that turned the match. Rain-revised targets and super-over chases are handled the same way, finished chases keep the graph so you can see how the game turned, and during the first innings the block shows a **projected total** range instead. The share message for a live chase now includes the predictor line too. It is a guide, not a guarantee — the card says so — and it is computed from the balls already scored, so live and past matches show it immediately.

**What's new in v9.30.0:** **Team of the Tournament** — the Awards tab now names the tournament's best team, picked automatically and **balanced by role** instead of just taking the top MVP totals (which would usually name eleven batters and nobody to bowl). For an XI the balance is **5 batters, 1 wicket-keeper, 2 all-rounders and 3 bowlers** — smaller formats name a best team of their own size (an 8-a-side tournament gets a best eight). Places go by **MVP points within each role**, so the Player of the Tournament always makes the team and **captains** it; an all-rounder needs real contributions with both bat and ball (at least 20 batting points and 25 bowling points — one wicket), and the **wicket-keeper** is the player with the most stumpings, the keeping evidence scoring records. The team is shown in **batting order** with the reason each player was picked and the numbers behind it, plus **reserves**, a balance summary (including how many bowling options and which teams the players come from), and a **Copy Team of the Tournament** button for your group chat. If a role runs short — say only one specialist bowler has bowled — the remaining places go to the next-best MVP players and the page says so honestly. While the tournament runs the team is marked **provisional** and updates after every match; a compact version also appears on the Stats tab under the MVP leaderboard. Everything is worked out from matches already scored, so existing tournaments get their team immediately.

**What's new in v9.29.0:** **Tournament awards ceremony** — every tournament now has an **Awards** tab with the prize-giving winners list filled in automatically. The **Champion** and **Runner-up** come from the final (in a pure league, the top two of the points table once every match is played), alongside **Player of the Tournament** (the MVP points leader), **Best Batter** (Orange Cap), **Best Bowler** (Purple Cap), **Best Fielder** (most catches, stumpings and run-outs), **Most Man of the Match Awards**, **Highest Individual Score** and **Best Bowling Figures** — each with the numbers behind it, plus top-three shortlists for runs, wickets and MVP points. While the tournament is still running the page shows the leaders **so far** (marked provisional, with matches played); the list becomes final when the last match ends. For the ceremony itself there is a numbered **announcement order** — individual honours first, the champion announced last — with **Print awards sheet** for the presenter and **Copy winners list** to paste the results into your group chat. Everything is worked out from the matches already scored, so existing tournaments get their awards page immediately.

**What's new in v9.28.0:** Three requested updates. **PDF scorecard fixed:** the download no longer fails with "could not generate the PDF" — a bug in the colourful v9.24.0 report read the MVP impact points from the wrong place and broke generation for ordinary matches; it now builds for every match shape (rich matches with charts and wagon wheels, super overs, rain-revised targets, impact players, legacy matches, Bangla names), and the print fallback appears only if something genuinely unexpected happens. **Moderator role with user branches:** admins can now create **moderators**, and every account remembers who created it, forming a branch tree. A moderator is an admin **inside their own branch only**: they see and manage only their branch's users (themselves plus everyone they created, and those users' children), can add users and delete branch users, and can manage branch members' tournaments and matches — but they never see other branches' users or private content, cannot touch their parent or any ancestor, and cannot create admins (moderator is the highest role they can grant; a moderator they create treats them as their parent and cannot delete them). Public tournaments stay publicly viewable for everyone, and **global settings, data export/import and reset remain admin-only** — "admin features" for a moderator apply within the branch. Deleting a user moves their children up to the deleted user's parent, and the last active admin can never be deleted, demoted or deactivated. The Users page shows role badges and who created each account. **Records filters + scoped activity:** the **Records** page gains filters — tournament, team, player search, and category (Batting / Bowling / Team) — and the holder cards, top-10 lists and counts recompute over the filtered matches, with a clear empty state when nothing matches. The **Activity** log is now scoped: admins see everything, a parent user sees their own activity plus their child users', and everyone else sees only their own.

**What's new in v9.27.0:** **Bowling spells & phases** — see exactly how each bowler's overs split into spells and how the attack performed in each phase of the innings. Every innings scorecard (and the scoring page) gains a **Bowling spells & phases** section under Partnerships: a **Phases** table (Powerplay / Middle / Death with overs, runs, wickets and run rate — the death overs show as not yet bowled while a match is live), a **Spells** table (each bowler's 1st, 2nd… spell with its overs, maidens, runs, wickets, economy and dot-ball count — overs 1, 3, 5 by the same bowler are one spell, and returning after missing two or more overs starts a new one; the bowler currently bowling is badged live), and a **Bowlers by phase** table splitting every bowler's figures across the three phases. Phases scale with your overs quota — the first 30% of overs are the powerplay and the last 25% the death overs (20 overs → 1–6, 7–15, 16–20; 10 overs → 1–3, 4–7, 8–10) — so they fit short formats too. The tournament **Stats** tab gains a matching card: **phase leaders** (most wickets and best economy in each phase), every bowler's phase split for the tournament, and the **best spells** list. The PDF scorecard prints the same three tables. Everything is worked out from the balls already scored, so existing matches show it immediately; super-over bowling never counts.

**What's new in v9.26.0:** Squad-limit fixes plus the **impact player**. **Match setup:** selecting more players than the squad size now hard-blocks both **Save** and **Start** everywhere, and the "squad exceeds" alert is fixed — it clears and Start re-enables the moment you trim the selection back within the limit, even if you pressed Save while over (the Start card now follows your live selection, never a stale state). Selecting **fewer** players than the squad size is allowed: tapping Start asks "Playing with fewer players?" naming each short team ("8 of 11 selected") — **Continue** starts short-handed (all-out and result margins use the actual XI size), **Go back** returns to the picker. **Impact player:** at setup each team may name one impact player from outside the XI; during the match the scoring page's **Bring impact player** card swaps them in for an XI player, who then takes no further part (cannot bat, bowl, or field; a batter at the crease or a bowler mid-over cannot be replaced). One substitution per team per match, also available at the innings break; it is recorded in the ball-by-ball log (undo/redo restore it), narrated in commentary, badged on scorecards, Playing XIs and PDF scorecards, and the impact player's runs and wickets count in stats normally. **Reorder animation:** batting-order up/down moves now slide smoothly (instant if your device prefers reduced motion). **Login:** the default-credential hint is gone and the login fields no longer trigger browser credential suggestions (your browser may still offer its own saved-login UI, which the page cannot control); the show-password eye stays.

**What's new in v9.25.0:** Shareable standings and stats images — post your tournament to WhatsApp or Facebook as one polished picture. The **Points table** tab gains a **Share the points table** card with a live preview of the standings as an image: the tournament name and date on the navy-to-maroon banner, every team with its colour badge, played/won/lost, net run rate, points and last-five form badges (green W, red L…), the leader marked, and one table per group when your tournament has groups. The **Stats** tab gains a **Share the stats leaders** card: Orange Cap and Purple Cap holders, the MVP leader, top-5 batters and bowlers, and the MVP leaderboard. On either card tap **Download PNG** (a crisp 2400px image ready to attach to a post), **Download SVG**, **Copy caption** for a ready-made caption with the link, or **Share image…** on a phone to send the picture straight to WhatsApp. The images are made on your device from the same numbers the tabs show — existing tournaments can share them immediately, and nothing about data or permissions changed.

**What's new in v9.24.0:** Six requested updates. **Match setup:** the Playing XI picker gains **Select all** (ticks the whole squad — if that exceeds the XI size, Start stays blocked with the counts shown, e.g. "12 selected, max 11 — remove 1", until you trim) and an inline **Add player** box so a missing player can join the squad and be selected without leaving the setup page. **Group fixtures:** the Generate fixtures card gains **group settings** — number of groups, assignment (sequential, snake/seeded, or random draw) and naming (Group A, B, C… or Pool A, B, C…) with a live preview; generating saves each team's group, adds a round-robin inside every group, and the points table shows one table per group (teams also get a Group selector on the Teams tab). **Icons:** every emoji in the interface is now a crisp inline SVG icon in the hub colours. **PDF scorecard:** the download is now a colourful, complete match report — gradient hero header, team-colour tables, partnerships, milestones, Manhattan and worm charts, wagon wheels, full ball-by-ball commentary, the MVP impact table, super-over and rain-revision notes. **Settings:** change your password from the new **Settings** item in the top bar (the dashboard card is gone). **Login:** a show/hide eye toggle on the password field (also on the Settings password fields).

**What's new in v9.23.0:** CricMan now speaks Bangla. Tap **বাংলা** in the top bar and the main interface switches to Bangla — navigation, the home hub, tournament cards, the points table, match cards, tournament tabs, scorecard headings, and the live scoring page including the scoring pad itself (উইকেট, ওয়াইড, নো-বল…). Dates read in Bangla (বৃহস্পতি, ১০ ডিসে ২০২৬), countdowns say things like "৪৫ মিনিটে শুরু", and figures on the main screens use Bengali digits (১২০/৪). Tap **English** to switch back. Your choice is remembered on that device only, so two phones can watch the same match in different languages; team, player and tournament names you entered are never translated, and scoring, data and permissions are untouched. Detailed organizer forms and auto-commentary remain in English for now.

**What's new in v9.22.0:** Big-button scorer pad — scoring one-handed on a phone at the ground just got much easier. On the scoring page's **Ball** card (and on the new-batter / next-bowler pick cards) tap **Big buttons: On** and the whole scoring surface grows: the run buttons become extra-large thumb targets with bigger numbers, **WICKET** becomes a tall full-width button, the extras, batter/bowler picks, shot-direction zones and the wicket/extra popups all get larger tap areas, the live score and this-over balls get bigger, and the Ball card sticks to the bottom of the screen so the pad stays in thumb reach while you scroll the scorecard. Each tap gives a short vibration tick on phones that support it (a stronger one for WICKET), and the buttons no longer trigger the double-tap zoom delay. Nothing about scoring changed — the buttons are in exactly the same order and record balls exactly the same way, every button now also carries a spoken label for screen readers ("Dot ball, no run", "6 runs, boundary six") — and your choice is remembered on that device only, so two scorers on different phones can each use the pad they like for the same match.

**What's new in v9.21.0:** The record book. A new **Records** page in the header collects the all-time bests across every tournament you can view: **highest team total**, **highest individual score**, **best bowling figures**, **fastest fifty** and **fastest hundred** (by balls faced when the mark was reached), **most sixes in an innings**, **most sixes overall**, most fours in an innings, most sixes by a team in an innings, and the **lowest completed total** (successful chases never count as collapses). Each record gets a holder card with the figure, the player or team, and a link to the match where it happened, plus a top-10 list so you can see who is chasing the record. Records combine tournaments the same way careers and rivalries do — players and teams matched by name — and only completed matches count (super-over balls never do); when two performances tie, the better supporting figure wins, then the earliest date, so the first to reach a mark holds it until someone beats it outright. Every tournament's **Stats** tab gains a **Tournament records** card with that tournament's own holders, and player profiles now badge the all-time records a player currently holds. Matches scored before this update fill the book immediately — no data change.

**What's new in v9.20.0:** Team colours and player avatars — every team now has its own colour, and every player an initial avatar in their team's colour, so you can tell sides apart at a glance. On the **Teams** tab (and on standalone-match squads) each team gets a **Team colour** picker: tap one of 12 swatches, pick any **Custom** colour, or hit **Auto** to go back to the automatic colour. Teams you created before this update already have colours — CricMan assigns each one a distinct colour automatically (the same colour on every device), and new teams pick up the next unused colour on their own. The colour shows up everywhere the team does: the avatar badges on match cards, the standings and brackets, a colour bar on each innings scorecard, the **Manhattan and worm charts** (each innings drawn in its team's colour), and the head-to-head who-leads bar. Players get round **initial avatars** (e.g. “SM” for Sayem Milad) beside their names in the batting and bowling tables, on the scoring page's crease line, in the Stats/MVP tables, and across the Players page and profiles. **PDF scorecards** carry the colours too: a team strip under the match title, a colour bar on each innings, and a small initial chip before every batter and bowler. Colours are chosen so the initials always stay readable (light colours get dark text automatically), and nothing about scoring, stats or permissions changed — existing tournaments simply light up.

**What's new in v9.19.0:** Rain revised-target calculator — when weather shortens a match, CricMan now works out a fair new target instead of leaving the scorer to guess. At the **innings break**, tick “Rain-shortened chase”, pick the method and the chase overs, and see the revised target and par score live before you start innings 2. During the chase, the scoring page gains a **Rain — revise target** card: enter the new total overs and CricMan shows the new target, the resource lost, and the **par score right now** (“Par score now 87 — behind by 7”) so everyone knows who is ahead if no more play is possible. Two clearly labelled methods are offered: a **resource model (DLS-lite)** that weighs overs remaining *and* wickets in hand (CricMan's own transparent formula — not official DLS, and it says so), and a simple **proportional (run-rate)** scaling. If innings 1 itself was cut short with wickets in hand, the calculator credits Team 1 only with the resource they used, so the target rises fairly. Every revision is recorded in the ball-by-ball log (undo/redo restore the previous target), the scorecard, commentary, share text and PDF all label the revised target and par score, results are judged against par (“Alpha won by 9 runs (revised target)”, level on par ties and can still go to a super over), and net run rate credits Team 1 with the par score over the revised overs — the standard adjustment. Matches scored before this update are untouched.

**What's new in v9.18.0:** Fixture scheduling — every match now carries a proper start time alongside its date and venue. The match and standalone-match forms gain a **Start time** field (shown everywhere as e.g. “2:30 PM”), and each tournament's **Fixtures** tab now opens as a **Calendar** list grouped by day — “Today · Thu, 10 Dec 2026” first, each match with its start time, venue, live countdown (“Starts in 2h 15m”, “Tomorrow · 2:30 PM”, “Awaiting start”) and the same Setup/Score/Edit actions — with a **Table** toggle for the classic view. A schedule summary (“5 of 9 matches scheduled · Next: …”) sits on top, and if two matches would start at the same time at the same venue — or one team is double-booked at one start time — a **Schedule clashes** card names both matches so you can move one. The home page gains an **⏰ Next match** card across all your tournaments and lists upcoming matches in true schedule order. Generating fixtures is smarter too: set a default venue, start time and days between rounds, and round-robin rounds land on successive days from the tournament start (the final follows the semi-finals by the same gap). Matches you saved before this update keep working — they simply read “Time TBC” until you edit them — and PDF scorecards now print the start time next to the date.

**What's new in v9.17.0:** Head-to-head team rivalries. The new **Head-to-Head** page in the header settles every "who leads?" argument: pick any two teams (or tap a rivalry in the list) and see the full record — a hero scoreboard with the wins tally ("Alpha lead 2–1, 1 tied"), a streak line when one side has won the last meetings in a row, a who-leads bar, and a **team comparison** table (played, win %, total runs, average score, highest and lowest totals with links, wickets taken, fours and sixes). Below it: **past meetings** newest first with both scores, the result and Man of the Match, any live or next meeting, the **best batting and bowling performances** in the fixture, and **most runs / most wickets / most MoM awards** tables for the rivalry — player names open their career profiles. Teams are matched across tournaments by name (spacing and capitalisation aside, like player careers), so a rivalry that spans seasons adds up; private tournaments count only for people who can view them, super-over runs never count (a super-over decider still counts as a win), and matches you scored before this update are included immediately — no data change. Every match page gains a **Head-to-head** button for its two teams, and each tournament's **Stats** tab gains a **Rivalries** card linking to the same pages.

**What's new in v9.16.0:** Shareable live scores — get spectators following in seconds. Every match page now has a **Share this match** card (the **Share** button in the match actions jumps to it) with a **QR code** for the match's public scorecard: show it at the ground or **Download QR (SVG)** and print it for the boundary, and anyone who scans follows the score live with no account. The card also gives you a **Copy link** button, a ready-made **score message** that reflects the current state ("LIVE — Tigers vs Royals / Tigers 142/4 (15.2 ov) / Follow live on CricMan: …", or the result once the match is done) with **Copy score text**, the phone's own **Share…** sheet where available, and one-tap **WhatsApp / Telegram / Facebook / X** buttons. The scoring page gains a compact spectator strip with the same QR code, so the scorer can hold the phone up between overs. The QR code is generated on the device — no external service ever sees your link — and sharing changes no permissions: private tournaments stay private even if the link travels. In local mode the card says plainly that the link works on that device/browser only; in server mode it follows live on every phone. Existing matches are shareable immediately — no data change.

**What's new in v9.15.0:** Milestones — the moments worth celebrating, surfaced live. While an innings is live, the scorecard and scoring page show **milestone banners** under the score: a magenta celebration banner the moment a batter reaches a fifty or hundred (150/200 too), a bowler takes a five-wicket haul, or a hat-trick lands; a navy "on a hat-trick!" banner when a bowler has two wickets in two balls; and quieter "needs 3 for a fifty" / "one wicket from a five-for" banners when a player is close. Every innings scorecard gains a **Milestones** list (what was reached, on which ball, with the score at the time), and each tournament's **Stats** tab gains a **Milestones** card counting the tournament's fifties, hundreds, five-fors and hat-tricks, with tables for each — a batter's innings counts once at its highest mark, five-fors show the final figures and the figures when the fifth wicket fell, and hat-tricks name the three balls. A hat-trick is three bowler-credited wickets on three consecutive legal balls (it can span overs; run-outs don't count, wides in between don't break it), and super-over milestones never count. It is computed from the balls you already scored — no data change — so existing matches show their milestones immediately.

**What's new in v9.14.0:** Partnership stats. Every innings scorecard now has a **Partnerships** table listing each stand — the two batters with their runs and balls in the stand, stand runs, balls, run rate, and the score (with overs) when the wicket fell, or "unbroken" / "batting" while the pair is still together; 50 and 100 stands get a highlighted badge. The live stand always matches the partnership figure in the score header, retired-hurt breaks are shown as such (the next stand keeps the same wicket number), and the table prints with the scorecard. Each tournament's **Stats** tab also gains a **Highest partnerships** card: the top 10 stands across all scored matches (live stands included and starred while unbroken; super-over stands never count) plus the best partnership for each wicket, each row linking to its match. Ties break by fewer balls, then the earlier match. It is computed from the balls you already scored — no data change — so existing matches show their stands immediately.

**What's new in v9.13.0:** A full UI redesign in the style of a World Cup tournament hub. The header is now dark navy with a magenta underline on the active page; the home page and every tournament open with a navy-to-maroon gradient hero carrying a **Tournament Progress** stepper (Fixtures → Group stage → Knockouts → Completed, filled from your real match states) and a **Next match** countdown card. Matches are dashboard cards with team initial avatars, live scores, venue/date lines and countdown pills ("Match day — today", "in 6 days"); the standings table gains a **Form** column of W/L/T/NR badges from each team's last five results; and tournaments with knockout fixtures get a visual **Tournament Brackets** section (semi-finals feeding the final, winners highlighted). Scorecards, the scoring pad, stats, players and admin screens all wear the same navy/magenta design with rounded cards on a light bluish-gray page, and the logo was recolored to match. Nothing about your data, scoring or permissions changed — every feature works exactly as before, and existing tournaments pick up the new look (including form badges and brackets) immediately.

**What's new in v9.12.0:** Tournament MVP points — the race for Player of the Tournament. Each tournament's **Stats** tab now has an **MVP leaderboard** that adds up every player's performances across all completed matches: in each match a player earns their Man-of-the-Match impact points (runs, fours/sixes, fifty/hundred and strike-rate bonuses, not-out; 25 per wicket plus haul, maiden and economy bonuses; 10 per catch, stumping or run-out; +10 for the winning team) plus **25 bonus points** for being named Man of the Match. A leader card names the current Player of the Tournament with their runs, wickets and MoM awards, the table breaks every player's points into batting / bowling / fielding / win bonus / MoM, and the top five each get an expandable **match by match** points list linking to the scorecards. Ties break by more MoM awards, then more wickets, then more runs. It is computed from the matches you already scored — no data change — and super-over balls never count, exactly like the other stats.

**What's new in v9.11.0:** Player career stats across all tournaments. The new **Players** page (in the header, open to everyone) adds up every player's batting, bowling and fielding across every tournament — and standalone matches — into one career: career leaders (most runs, most wickets, most Man of the Match awards, most matches), a searchable, sortable directory of all players, and career batting/bowling/fielding tables (including ducks and five-wicket hauls). Tap any player for their profile: career summary, a **By tournament** breakdown (team, runs, HS, wickets, BBI, MoMs per tournament), and a **Match by match** list (date, opponent, batting line like "52* (12b)", bowling figures, fielding, MoM badges) linking to each scorecard. Players are matched across tournaments by name (spacing and capitalisation aside), so keep a player's name spelled the same way everywhere and their career combines — the page says so, and profiles note any spelling variants that were merged. Player names in each tournament's Stats tab now link to the career profile. Careers count completed matches only, super-over balls never count (exactly like tournament stats), private tournaments only count for people who can view them, and matches you scored before this update are included immediately — no data change.

**What's new in v9.10.0:** Auto ball-by-ball commentary. Every innings now writes its own commentary from the balls you score — no typing, nothing extra to save. The latest line sits right under the live score (e.g. "1.3 — Hasan to Karim, FOUR, through the covers"), and the scorecard gains a **Commentary** section with the full feed grouped by over, latest over first, each line showing the score after the ball. Wickets name the dismissal and the out batter's score, boundaries use the shot direction when the scorer tapped one, wides/no-balls/free hits/byes/overthrows are called as they happened, and milestones are flagged as they fall — a batter's fifty or hundred, a five-wicket haul, a 50/100 partnership, the team hundred — plus an end-of-over summary with the bowler's figures and, in a chase, how many are needed off how many balls. It is generated purely from the stored ball events, so matches you scored before this update get their commentary immediately, undo/redo simply regenerate the feed, and it never affects the score or stats. It prints with the scorecard.

**What's new in v9.9.0:** Wagon wheels. Every innings scorecard now has a **Wagon wheels** section: a team wagon wheel plus one wheel per batter, drawn from the shot directions the scorer taps (v9.8.0). Each directed shot is a line from the striker toward where it went — Straight at the top, Cover/Point down the off side, Square Leg/Fine Leg on the leg side — with fours and sixes reaching the rope in their own colours (with a dot on the boundary) and singles/twos/threes stopping shorter inside it, so you can see at a glance where a batter scores and where to set the field. Repeated shots into one zone fan out slightly so they stay readable, hovering a line names its zone and runs, and each wheel summarises directed shots, runs, fours, sixes and the batter's most productive zone. Wheels update live as directions are recorded, print with the scorecard, and never affect the score or stats. Matches scored before directions existed show the empty ground with a short explanation until the scorer starts tapping directions.

**What's new in v9.8.0:** Shot-direction capture. After a scoring shot (runs off the bat, including no-ball bat runs and overthrows), the scoring page offers one optional tap: where did the shot go — Straight, Cover, Point, Third Man, Fine Leg, Square Leg, Mid Wicket or Long On — with a Skip button to record the ball without a direction, and a "Shot direction: On/Off" toggle on the Ball card if you prefer to score at full speed. The direction is stored on the ball, shown in the "Last shot" line on the scoring page, as a marker/tooltip on ball-by-ball chips, and as a per-batter "Shot directions" summary (shots and runs by zone) on the scorecard once any direction is recorded. It never affects the score, stats or NRR, and existing matches load unchanged (directions simply start from your next scored shot). This is the groundwork for wagon wheels.

**What's new in v9.7.0:** The **Professional** theme is now the app's only theme. The Navy/Dark/Green themes and the header theme picker are removed — every screen, chart and printed scorecard uses the Professional look, and the navbar is now a professional blue (`#1E40AF`, lighter than the previous ink header) with white text. The Professional logo is the standard logo everywhere. If your browser still has an old theme choice stored, it is simply ignored; no data or settings change.

**What's new in v9.6.0:** A fourth theme, **Professional**, for a restrained corporate look: ink/slate text on white and light-gray surfaces, hairline borders, a single royal-blue accent, squarer corners, flat cards with subtle shadows, small uppercase section labels, zebra-striped scorecard tables, and tabular numerals so scores and figures align like a pro stats site. The Manhattan/worm charts and the logo have matching Professional variants, and the header is slimmer. Pick it from the header theme picker; Navy stays the default and the other themes are unchanged.

**What's new in v9.5.0:** Match charts on every match page. A **Manhattan chart** shows runs per over for both innings (dots mark overs where a wicket fell; the over in progress is drawn lighter and updates ball by ball), and a **worm chart** shows cumulative runs over by over with wicket dots, final-score labels, and a dashed target line during a chase. Charts appear under the scorecards on the public match page and the scoring page, work in all three themes (Navy/Dark/Green) and in print, and include a runs-per-over table. They are derived from the stored ball events, so existing matches chart immediately with no data change; super-over innings are excluded, matching stats and NRR.

**What's new in v9.4.0:** Super-over decider for tied matches. When a match ends tied, the scoring page offers a 1-over super over: the team that batted second bats first, each side nominates 3 batters (innings ends at 2 wickets), the chase stops as soon as the target is reached, and a tied super over repeats with the batting order alternating. Super-over runs/wickets never count in player stats, Man of the Match, or NRR; the result reads e.g. "Beta won the super over 12–9 (match tied 20–20)". Knockout matches (semi-final/final labels) prompt for the super over as the way to get a winner; any tied match can also simply be finished as tied. Undo/redo cross the super-over boundary like any innings break.

**What's new in v9.3.0:** moves to Next.js 16.5.1 ahead of the 15 Dec 2026 Next.js security release (patches land on the 16.5.x line) and raises the mysql2 floor to ^3.25.0; no code changes were needed — build and the full test suite pass unchanged.

![CricMan logo](public/logo.svg)

CricMan is the new name of this app (the repository is still called Cricdoc). v9.1.0 added the CricMan logo and branding; v9.1.1 restores the classic light UI layout with the CricMan palette — navy `#0B132B`, slate `#3A506B`, cream `#F0EFE0` — and recolors the logo to match. v9.2.0 adds three switchable themes (Navy, Dark, Green); v9.6.0 adds a fourth, Professional; v9.7.0 makes Professional the only theme, and v9.13.0 redesigns the UI in a World Cup hub style (see Appearance below). Note: browser storage keys keep their original `cricket_*` names internally so existing data and sessions carry over untouched.

Cricket tournament management and live ball-by-ball scoring. The project is a
**Next.js** (App Router) application: Next.js serves the API and the site,
while the user interface is the original vanilla HTML/CSS/JavaScript
single-page app, preserved unchanged in `public/` (no frontend framework
rewrite, no external/CDN resources). Compile it with `npm run build`, run it
with `npm start`. The app runs in **two modes**, auto-detected at
load (the footer badge shows which one you are in):

- **Server mode (recommended for real tournaments):** the app runs
  on **your own server** (Node.js + MySQL + Apache, see
  **Deployment** below) with data saved server-side in MySQL. Every browser and phone sees the same live data —
  scorers score from their own devices, spectators watch from
  anywhere, and co-owners/co-organizers work from their own
  phones. Real server-side logins (bcrypt passwords + JWT sessions) and
  server-enforced permissions.
- **Local mode:** open `index.html` from disk (`file://`) or any static host
  without the API. Everything runs in the browser with data in
  `localStorage` — fully offline, but per-device (the original behavior).

## Deployment

Put this app online with shared, multi-device live data by running
it on **your own server** — follow the full step-by-step guide in
**[DEPLOYMENT.md](DEPLOYMENT.md)**: install Node.js 22, **MySQL**
and Apache on the server, create the database, clone this repo to
`/var/www/cricdoc`, `npm install`, create your `.env` file
(below), compile with **`npm run build`**, run the app under
**PM2** (`npm start`), point an **Apache virtual host** (reverse
proxy) at it, add **HTTPS** with Certbot, then open the one-time
setup URL and change the admin password. Everything — database
included — runs on your machine; no third-party hosting service
is involved.

### Creating your `.env` file

The server reads its settings from a file named `.env` in the project
folder. The repo ships a template, `.env.example` — copy it to `.env`
(`cp .env.example .env`) and fill in your own values:

- `DATABASE_URL` — your VPS MySQL connection string, e.g.
  `mysql://cricdoc:your-db-password@localhost:3306/cricdoc`
  (the database you create in DEPLOYMENT.md Step 3).
- `JWT_SECRET` — a long random string that signs login tokens.
  Generate one with `openssl rand -hex 32`.
- `SETUP_TOKEN` — any random string; it guards the one-time
  `/api/setup` address. **Remove it after first setup** and restart.
- `PORT` — `3000` (Apache proxies your domain to this port).

**Never commit, share, or upload your real `.env` file** — it
contains your database password. Only the placeholder template
`.env.example` belongs in Git. The full walkthrough, with a filled
example, is in [DEPLOYMENT.md](DEPLOYMENT.md) (Step 6).

## Self-hosting (your own VPS)

Run the Next.js app directly on your server: `npm install`,
create `.env`, `npm run build`, then
`npm start` — backed by **MySQL on the same machine**
(`mysql2` driver). **[DEPLOYMENT.md](DEPLOYMENT.md)** is the
full VPS walkthrough: Node.js 22 + MySQL + Apache install,
database creation, `.env` file, `npm run build`, PM2 process
manager, Apache virtual host with reverse proxy, Let's Encrypt
HTTPS, daily `mysqldump` backups, and updates. A `CRICKET_DB=memory`
demo mode (no database, data lost on restart) is included for
quick trials.

## How to run (local mode)

1. Unzip/copy this folder anywhere.
2. Open **`public/index.html`** in any modern browser (double-click works —
   the app runs from `file://`).
3. That's it. The app starts **completely fresh** — no demo tournaments or
   matches. Log in as the default admin (below) and create your first
   tournament.

> **Important (local mode):** `localStorage` is per-browser, per-device.
> Score and watch in the **same browser**: open the scoring page in one tab
> and the public scorecard in another tab of the same browser — the public
> view updates live (via the `storage` event + 2-second polling). To move
> data to another device/browser, use Export/Import (below) — or deploy the
> server version and import once.

## Default account (seeded on first load)

A fresh install seeds **only** the default admin account, the global
settings defaults, and empty tournaments/matches — no demo data:

| Username | Password | Role |
|---|---|---|
| `admin` | `admin123` | Administrator |

**Change this password immediately** (Dashboard → Change password, or
Admin → Users → Reset password) before using the app for a real tournament.
There is no public sign-up — only an admin creates accounts (Admin → Users),
so create scorer/organizer accounts there as needed.

> **Upgrading from the earlier demo-seeded version?** On first load after
> updating, the app automatically clears the old demo data (Demo Premier
> League, demo users, and the pre-built Fronture draft **if you never edited
> it**) so your page starts fresh. Anything you created or edited yourself
> is kept — and can be deleted with the delete buttons below.

## Public viewing (no account needed)

Visitors land on the public home page — there is no login wall. Anyone can
browse ongoing tournaments, fixtures, points tables, player lists, live
matches (scorecard updates in real time while a scorer works in another tab
of the same browser), and completed scorecards. Standalone matches (one-off
matches arranged without a tournament) are public too and appear on the
home page labelled "Standalone". Write actions are hidden for
visitors; a **Login** button is in the header.

## Appearance

CricMan has one look: a **World Cup hub** design — a dark navy
header (`#0A1A33`) with a magenta underline on the active page, a
navy-to-maroon gradient hero with a tournament progress stepper and
next-match countdown, and white dashboard cards (12 px radius, soft
shadows) on a light bluish-gray page. The accent is
magenta-crimson (`#C2185B`) for primary actions, live states and
"View all" links; matches render as cards with team initial
avatars and countdowns, standings carry W/L/T/NR form badges, and
knockout fixtures draw as a visual bracket. Tabular numerals keep
scores aligned, and the Manhattan/worm charts use navy and magenta
series. There is no theme picker and nothing to configure: the
same look applies to every view, for public visitors and
logged-in users alike, in local and server modes, and printed
scorecards and PDF downloads use clean light styling. (Earlier
versions offered Navy/Dark/Green themes, then a single Professional
theme; the hub design replaced it in v9.13.0. A theme choice stored
by an older version is ignored.)

## What each role can do

Hierarchy: **Admin > Owner = Co-owner > Co-organizer > Scorer > Viewer > Public**.
Every button is gated by the central `can(action, resource)` helper in
`js/permissions.js`, and write handlers re-check it.

| Action | Public | Viewer | Scorer | Co-organizer | Co-owner | Owner | Admin |
|---|---|---|---|---|---|---|---|
| View public tournament/match | | | | | | | |
| View private tournament | – | (assigned) | | | | | |
| Create tournament (becomes owner) | – | – | * | * | * | * | |
| Create standalone match (becomes owner) | – | * | * | * | * | * | |
| Edit tournament / settings / teams / players / fixtures | – | – | – | | | | |
| Create / edit matches (pre-live) | – | – | – | | | | |
| Score matches (incl. unlimited undo/redo while live) | – | – | | | | | |
| Override Man of the Match | – | – | – | | | | |
| Assign tournament roles | – | – | – | ‡ | | | |
| Delete match / reset a match's score | – | – | – | | | | |
| Delete tournament | – | – | – | – | | | |
| Manage users, global settings, activity log, full backup | – | – | – | – | – | – | |
| Factory reset (erase everything, fresh start) | – | – | – | – | – | – | |

\* Any logged-in user can create a tournament and becomes its owner — no
assignment or approval needed. Assignments matter only for working on
*someone else's* tournament. Assignments pick only from existing
(admin-created) users. Private tournaments are visible only to the owner,
assignees, and admins.

‡ Co-organizers can assign co-organizer/scorer/viewer roles, but granting,
changing, or removing the **Co-owner** role is owner-level only (owner,
co-owner, or admin).

**Co-owners** have full owner parity: a co-owner can score and do
everything the tournament owner can, including editing settings, managing
teams/players/fixtures/matches, assigning people, overriding Man of the
Match, exporting, and deleting the tournament (typed-name confirmation
still required). To add one, go to Tournament → **Assignments**, pick the
user, and choose **"Co-owner — full owner access"** (or change an existing
assignee's role with the role dropdown in their row). The original owner
is shown pinned as **Owner (creator)** and can never be removed or demoted
through assignments. Any assignee can leave a tournament with **Leave
tournament**, which immediately removes their access. Co-owned
tournaments appear under **My tournaments** on the co-owner's dashboard,
labelled Co-owner. Matches lock once live (admins can still edit;
scoring corrections use Undo/Redo while live — both lock once the result is
final, after which Reset score is the correction path).

**Standalone matches** (no tournament) follow the same matrix with the
match creator as Owner: the owner edits/sets up/scores/assigns scorers/
overrides MoM/deletes, assigned scorers score, admins have full control,
and everyone (including public visitors) can watch — standalone matches
are always public. See "Standalone matches" below.

## Deleting & resetting

Everything destructive asks for confirmation first and writes an
activity-log entry:

- **Delete tournament** (owner/co-owner/admin) — Tournament → **Settings** tab →
  Danger zone (also in Organizer actions on the Overview tab and the Edit
  tournament form). You must type the tournament's name to confirm. Deleting
  permanently removes the tournament, **all its matches, and all their
  scores**. Export the tournament JSON first if you might need it.
- **Delete match** (owner/co-owner/co-organizer/admin; standalone: match owner/admin) —
  a clearly labelled **Delete match** button appears on **every row of the
  tournament Fixtures tab** (upcoming, live, and completed matches alike)
  and in the organizer actions on the match page (standalone match pages
  included). It always asks for confirmation first — deleting a **live**
  match warns that its in-progress score will be permanently removed.
  Deleting removes the match, its score record, and its redo stack; the
  points table and stats recompute automatically, and an activity-log
  entry is written.
- **Reset score** (owner/co-owner/co-organizer/admin) — Fixtures tab, match page, or
  scoring page. Clears the ball-by-ball record and returns the match to
  *upcoming* (toss and playing XIs are kept; any result is discarded), so
  you can re-score from scratch. This is the only correction path after a
  match is completed, since Undo/Redo lock once the result is final.
- **Factory reset** (admin only) — Admin → **Data** → Danger zone. Type
  `RESET` to confirm: every user, tournament, match, and score is erased
  (this browser in local mode; the server database in server mode) and the
  app reseeds fresh with only the default admin account. This is the
  guaranteed path to a completely clean page.

## Standalone matches (no tournament needed)

Arrange a one-off match without creating a tournament: **+ New standalone
match** on the Home page or Dashboard (any logged-in user). Enter the two
team names, venue, date, overs and players-per-team (blank = global
defaults), and ball type. You become the match owner.

- The match carries its own two teams and player pool. On the **Setup**
  page, a **Teams & Players** card lets you rename teams, add players one
  by one (with roles) or **in bulk** (comma/newline names, added as
  All-rounder, capped at players-per-team), and remove players. The match
  page shows the same Teams & Players section.
- Toss, playing XIs, batting order, live scoring, undo/redo, swap batters,
  result, Man of the Match, and PDF scorecard all work exactly like
  tournament matches. Settings resolve **Global → Match** (no tournament
  level).
- Assign scorers from existing users on the match/setup page, exactly like
  tournament matches. Standalone matches are **public** — they appear on
  the Home page (labelled "Standalone") and in your Dashboard under
  **My standalone matches**. There is no private option for standalone
  matches.
- Standalone matches never enter any tournament's points table or stats.
  Full-dataset export/import includes them; per-tournament export does not.
  **Delete match** on the match page removes a standalone match with its
  score (owner/admin, confirmation required).

## Scoring a match (end-to-end)

1. Create/open a tournament → **Teams & Players**: add teams and players
   (squad-size limit enforced). Players can be added one by one (with a
   role) or **in bulk**: paste names separated by commas and/or new lines
   into "Add multiple players", pick the team, and add — duplicates are
   skipped and anything past the squad limit is reported back, not added.
   Bulk-added players are set as **All-rounder**; edit individual roles
   afterwards.
2. **Fixtures**: generate round-robin (circle method) or a knockout bracket,
   or add matches manually.
3. Match → **Setup**: record the toss, pick playing XIs (players-per-team
   limit enforced), order the batting line-up with ↑/↓, choose opening
   batters + bowler, **Start innings 1**.
4. **Scoring**: big run buttons (0/1/2/3/4/6), extras (wide, no-ball, bye,
   leg-bye, overthrow), wickets (bowled, caught, LBW, run-out, stumped,
   hit-wicket, retired hurt). Strike rotation, over completion, free hits
   (only run-out/retired-hurt allowed; a wide keeps the free hit alive),
   bowler consecutive-over and max-overs rules, maidens, partnerships, CRR/
   RRR, fall of wickets, and extras are handled by the engine. **Undo**
   removes one ball per tap with **no limit** while the match is live —
   it can go all the way back to the start of the match, crossing innings
   boundaries (undoing past innings 2's first ball reopens innings 1) and
   resetting the match to *upcoming* with setup kept at ball zero. The
   button shows how many balls are currently scored. **Redo** sits beside
   it and restores undone balls the same way (across innings boundaries
   and from a zero-ball reset, restarting the match live); scoring a new
   ball — or manually starting an innings — clears the redo stack, since
   the match has diverged from the undone timeline. Undo and redo both
   **lock once the result is final** (match completed) — after that,
   corrections need **Reset score** (admin/owner/co-owner/co-organizer) and a
   re-score. Any player in the XI can bowl, **including the
   wicket-keeper** — roles are descriptive labels only; the only bowling
   restrictions are the consecutive-overs and max-overs rules. Every ball
   is saved immediately — refresh mid-match and you resume exactly. The
   scoring page keeps your place: ball entry, undo/redo, and live
   refreshes never scroll the view away from the pad.
   **Swap batters**: the **⇄ Swap batters** button (next to the
   striker/non-striker display) exchanges the two batters' ends
   immediately — the other batter faces the next ball. Use it when the
   batters crossed incorrectly or the scorer tapped the wrong end. A swap
   is recorded in the innings event log (it is not a ball: the over,
   bowler, partnership, and stats are unaffected), so **Undo** removes it
   like any other event (ends restored, ball count unchanged) and
   **Redo** reapplies it; scoring a new ball or swapping again clears the
   redo stack. Swap is available while an innings is in progress with
   both batters at the crease — including while choosing the next bowler —
   but not while a new-batter pick is pending or after the innings ends.
   The multi-scorer conflict guard applies to swaps exactly like ball
   entry, and each swap is activity-logged.
5. Innings end automatically (overs / all-out / target). At the break, set
   the chasing batting order and start innings 2. On completion the result
   (win by runs/wickets, tie, or no-result) is computed and the points table
   updates. Use **End innings** for declarations/shortened innings and
   **No result** for washouts.
6. Multi-scorer safety: the score record stores `updatedBy`/`updatedAt`.
   In **local mode**, if another tab scored since you loaded, your next ball
   triggers a reload warning instead of overwriting. In **server mode**,
   score writes are version-checked on the server: if another scorer's ball
   landed first, your ball is recomputed against the fresh state and saved
   on top (or, if the batters at the crease changed, refused with a
   "refreshed — re-enter the ball" message so runs are never credited to
   the wrong batter). Undo/redo/swap and innings starts follow the same
   rule. "Last updated by/at" is shown on scoring and public scorecards.

## Scorecard PDF download

Every match page (including the public scorecard) has a prominent
**Download PDF scorecard** button. It generates a real PDF file in the
browser and downloads it directly — no print dialog, no printer selection,
and it works fully offline from `file://`. The PDF is built by a small
hand-written generator (`js/pdf.js`, no libraries) using standard PDF
fonts, so a few special characters in names (emoji, some symbols) may be
simplified. It contains the match header, result and Man of the Match
lines, full batting/bowling cards, extras, fall of wickets, did-not-bat
players, and playing XIs, with page numbers in the footer. It works for
live matches too (scorecard so far). A secondary **Print** button
remains for anyone who prefers the browser's print dialog. Files are
named like `scorecard-alpha-vs-beta-2026-12-16.pdf`.

## Tournament stats & Man of the Match

Every tournament has a **Stats** tab (visible to anyone who can view the
tournament), computed from **completed matches only**:

- **Orange Cap** — most runs (ties: fewer innings, then higher strike rate).
- **Purple Cap** — most wickets (ties: better average, then better economy).
- Batting table (Mat, Inns, NO, Runs, HS, Ave, BF, SR, 100s, 50s, 4s, 6s),
  bowling table (Mat, Inns, Overs, Mdns, Runs, Wkts, BBI, Ave, Econ, SR),
  fielding leaders, and the list of Man of the Match awards. Before the
  first completed match the tab shows an empty state.

**Man of the Match** is computed automatically when a match finishes and
shown on the match page and public scorecard with a points breakdown and
the top-3 impact table. Points (see `js/stats.js`):

- **Batting:** 1 per run; +1 per four; +2 per six; +10 at 50 runs and +15
  more at 100; strike-rate bonus with at least 10 balls faced (SR ≥ 150 →
  +10, SR ≥ 200 → +20, highest tier only); +5 for finishing not out.
- **Bowling:** 25 per wicket; haul bonus (3 wickets → +10, 5 → +20,
  highest tier only); +5 per maiden; economy bonus with at least 2 overs
  bowled (econ ≤ 6 → +10, econ ≤ 4 → +20, highest tier only).
- **Fielding:** +10 per catch, stumping, or run-out credited to the fielder.
- **Winning-team bonus:** +10 to every player on the winning team (none
  for a tie or no-result).

Highest total wins; ties break by winning team, then more wickets, more
runs, fewer balls faced, then earlier batting order. A no-result with no
play has no MoM. Admins, the owner, co-owners, and co-organizers can **override**
the award from a dropdown of playing-XI players on the match page (the
computed points stay visible as reference; the override is logged).
Resetting and re-completing a match recomputes the award.

**Player careers** live on the **Players** page (`#/players`, header link, no
account needed): every player's numbers combined across all tournaments you
can view plus standalone matches — career leaders, a searchable/sortable
directory, and career batting (with ducks), bowling (with five-wicket
hauls) and fielding tables. Each player has a profile (`#/player/<name>`)
with a per-tournament breakdown and a match-by-match performance list.
Players are matched across tournaments by normalized name (trimmed,
spacing-collapsed, case-insensitive); a player record that is missing from
its tournament's player pool never merges with anyone. Only completed
matches count, super-over innings are excluded, and the figures agree with
each tournament's Stats tab (averages and strike rates are computed from
career totals, never averaged from tournament averages). Player names in
the tournament Stats tab link to these profiles.

## Settings inheritance

Rules resolve **Global → Tournament → Match**:

- **Global** defaults (Admin → Settings): squad size, overs, ball type,
  wide/no-ball penalties, free hit, boundary values, max overs per bowler
  (auto = ⌈overs/5⌉, custom, or off), extras toggles, points (win/tie/
  no-result), bonus point (winner's run rate ≥ 1.25× loser's), tiebreaker
  order (NRR, head-to-head, wins).
- **Tournament** overrides (Tournament → Settings tab): same fields, each
  with a source badge (global/tournament/match) and **Reset to global**.
- **Match** overrides (Edit match → Match settings): overs, players per
  team, ball type. `playersPerTeam` blank inherits squad size; overs blank
  means unlimited (Test-style). Format presets: T20 = 20, ODI = 50,
  Test = unlimited, Custom = any number.

Points/NRR: NRR = (runsFor/oversFaced − runsAgainst/oversBowled); an
all-out innings is charged the **full overs quota** (and the bowling side
credited the same). No-result matches are excluded from NRR. Sorting is
points, then your configured tiebreakers (head-to-head = points earned in
matches between the tied teams).

## Backup: Export / Import JSON

- **Full backup** (Admin → Data): *Export full dataset JSON* downloads the
  complete dataset (every `cricket_*` key locally; the same JSON shape from
  the server in server mode). *Import & replace dataset* validates the file,
  asks for confirmation, replaces all data, and logs you out (log in with an
  account from the backup). The format is identical in both modes, so a
  local export imports cleanly into the server and vice versa.
- **Per-tournament export** (Tournament → Overview, or Admin → Data):
  downloads one tournament with its matches and scores.
- To migrate devices (local mode): export on the old device, open the app
  on the new device, log in as admin, import. To move to the server: export
  locally, then import once in server mode as admin.

## localStorage schema

| Key | Contents |
|---|---|
| `cricket_users` | `[{id, username, displayName, passwordHash, role:'admin'\|'user', active, createdAt}]` |
| `cricket_tournaments` | `[{id, name, format, visibility, status:'draft'\|'ongoing'\|'completed'\|'archived', ownerId, settings:{overrides}, teams:[{id,name}], players:[{id,name,teamId,role}], assignments:[{userId, role:'co-owner'|'co-organizer'|'scorer'|'viewer'}], startDate, endDate, createdAt, updatedAt}]` |
| `cricket_matches` | `[{id, tournamentId (null = standalone), teamAId, teamBId (null = TBD), label, venue, date, overs, status:'upcoming'\|'live'\|'completed', toss:{winnerTeamId, decision}, playingXI:{teamId:[playerIds]}, battingFirstTeamId, scorers:[userIds], settings:{overrides}, standalone?:{ownerId, teams:[{id,name}], players:[{id,name,teamId,role}]}, result, createdAt, updatedAt}]` |
| `cricket_scores_<matchId>` | `{matchId, innings:[{battingTeamId, bowlingTeamId, battingOrder, bowlingXI, openingStrikerId, openingNonStrikerId, openingBowlerId, target, balls:[event…]}], currentInnings, status, updatedAt, updatedBy}` — derived state is recomputed by replaying the event log (`balls`) through the engine; events are ball events plus swap events (below) |
| `cricket_redo_<matchId>` | Undo/redo stack for a live match: undone events (balls and swaps) with innings context (cleared when a new ball or swap is recorded, an innings is started manually, the match completes, or the score is reset/deleted) |
| `cricket_settings` | Global defaults object (see `js/settings.js`) |
| `cricket_activity_log` | `[{id, at, userId, action, details}]` (latest 1000) |
| `cricket_meta` | `{seedVersion, seededAt?, migratedAt?}` — seed generation marker (v2 = fresh start; drives the one-time demo-data cleanup on upgrade) |
| `cricket_session` (sessionStorage) | `{userId}` |

Ball event: `{batRuns, extraType: null|'wide'|'noball'|'bye'|'legbye'|'overthrow', extraRuns, wicket: null|{type, outPlayerId, outEnd, fielderId}, shotDirection: null|zoneId, bowlerId, strikerId, nonStrikerId}` (`shotDirection` is the optional 8-zone shot direction from v9.8.0; older balls simply have none).
Swap event (Swap batters button): `{type:'swap', at}` — exchanges striker/non-striker ends on replay; not a legal ball. `ballCount` counts balls only; undo resets the match to *upcoming* only when no events (balls or swaps) remain.

## File structure

```
app/layout.js               Next.js root layout (metadata only)
app/page.js                 Placeholder root route (the '/' rewrite serves the SPA)
app/api/[...path]/route.js  Next.js API entry: adapts requests to lib/dispatch.js
next.config.mjs             Next.js config ('/' → /index.html rewrite, external DB drivers)
lib/dispatch.js             Shared API routing (params, 404/405, setup exemptions)
lib/db.js                   MySQL data layer (mysql2 driver, in-memory test double; JSON columns, versions, tombstones, watermark hardening)
lib/auth.js                 bcrypt passwords (legacy FNV upgrade), JWT sessions with dataset epoch
lib/handlers.js             All endpoint logic; re-checks permissions via public/js/permissions.js
lib/http.js                 Thin HTTP adapter (auth, body, not-setup guard)
public/index.html           Hash-routed SPA shell (loads CSS/JS relatively)
public/css/styles.css       Mobile-first styles + print scorecard styles; World Cup hub design via CSS custom properties (navy header, gradient hero, magenta accent)
public/js/hub.js           Hub design helpers: team initials, form badges, countdowns, progress stages, bracket grouping (pure, Node-testable)
public/logo.svg             CricMan logo (hub navy/magenta mark, used everywhere)
public/js/scoring.js        Pure scoring engine (no DOM; Node-testable via UMD)
public/js/points.js         Points table + NRR (pure, Node-testable)
public/js/settings.js       Settings inheritance Global → Tournament → Match
public/js/stats.js          Man of the Match impact points + tournament stats (pure, Node-testable)
public/js/shareimage.js     Shareable standings/stats images: hub-style SVG artwork + captions (pure, Node-testable)
public/js/career.js         Player career stats across tournaments + search/sort helpers (pure, Node-testable)
public/js/storage.js        localStorage schema, seed data, export/import, undo/redo, bulk add, standalone matches, swap events, pure scoreOps
public/js/auth.js           Local-mode login/logout, session, admin user management
public/js/permissions.js    Central can(action, resource) + permission matrix (shared by browser and API)
public/js/scrollkeeper.js   Scroll preservation across re-renders (pure helper, Node-testable)
public/js/pdf.js            Hand-written PDF scorecard generator (pure, Node-testable)
public/js/config.js         Backend config (API base, probe timeout, poll interval)
public/js/backend.js        Local/server data backend: mode detect, server cache + polling, version-checked score writes with 409 recompute
public/js/app.js            Router, all views, scoring UI, toasts/modals
tests/*.test.js             Node test suites (see Tests below); tests/nextapi.test.js runs the built Next.js server
package.json                Next.js + dependencies (next, react, mysql2, bcryptjs, jsonwebtoken); scripts: dev/build/start/test
.env.example                DATABASE_URL / JWT_SECRET / SETUP_TOKEN / PORT template (VPS)
docs/SRS.md                 Software Requirements Specification (v2.2.0, incl. Next.js architecture + VPS deployment)
README.md                   This file
```

Server API (all JSON; `Authorization: Bearer <JWT>` for mutations; public
reads where the app is public): `GET /api/health`, `POST|GET /api/setup`
(token-guarded, idempotent), `POST /api/auth/login`, `GET /api/auth/me`,
`POST /api/auth/change-password`, `GET /api/state` (bootstrap: settings,
visible tournaments/matches, score index + live scores, users-lite),
`GET /api/changes?since=` (watermark sync + tombstones), `GET|PUT
/api/scores/:matchId` (version-checked), `PUT|DELETE /api/tournaments/:id`,
`POST|DELETE /api/tournaments/:id/assignments[/:userId]`, `PUT|DELETE
/api/matches/:id`, `POST /api/matches/:id/reset-score`, `PUT /api/settings`,
`POST /api/users`, `PUT|DELETE /api/users/:id`, `GET /api/export`,
`POST /api/import`, `POST /api/reset`, `GET|POST /api/activity`.

Routes: `#/` home · `#/tournaments` · `#/players` career directory · `#/player/:name` player profile · `#/tournament/:id?tab=overview|fixtures|points|stats|teams|settings|assignments` ·
`#/match/:id` public scorecard · `#/match/:id/score` scoring · `#/match/:id/setup` ·
`#/login` · `#/dashboard` · `#/tournament/new` · `#/match/new?tournament=ID` ·
`#/match/new-standalone` · `#/admin/users|settings|activity|data`.

## Tests

```
npm test
```

runs all thirty-one suites (592 tests): scoring (20), storage (36), stats (7), career (12 — cross-tournament identity merging, aggregates vs the Stats tab, breakdowns, match lines, leaders, search/sort), mvp (7 — impact aggregation, MoM bonus, ranking tie-breaks), commentary (20 — generated lines, milestones, over summaries), wagonwheel (14 — shot-map geometry and empty states),
superover (15 — super-over limits, outcome, stats/NRR exclusion, undo boundary),
charts (12 — Manhattan/worm derivation and SVG),
shotdirection (15 — 8-zone model, qualifying balls, normalization, summaries, undo/redo), scroll (5), pdf (7),
design (16 — hub design: no picker, navy/magenta tokens, form/countdown/progress/bracket computations, responsive safeguards, contrast), shareimage (13 — standings/stats share-image models, hub-style SVG artwork with form-badge fit and WCAG-AA palette, captions, card markup), the server API (147, including route-dispatch
simulation and watermark-robustness regression tests),
backend session-race regressions (8), the MySQL data-layer tests
(15 — shim placeholders, affectedRows conflict paths, TINYINT/JSON
mapping), and the Next.js production-server
suite (12 — SPA serving, setup/login, score round-trip and stale-409
against `next start`; run `npm run build` first).
Individual suites: `node tests/<name>.test.js`.

API tests run the real handlers against an in-memory database: setup
idempotency, login/JWT (including epoch invalidation after reset/import),
permission enforcement (scorer cannot delete a tournament, co-owner can,
co-organizer cannot grant co-owner, owner protected), score version
conflicts (409 + retry), changes watermark + tombstones, private-tournament
visibility, match diff-authorization (edit/setup/score/award/scorers field
groups), export/import round-trip, legacy FNV password upgrade to bcrypt,
user-delete reference stripping, and factory reset reseeding.

Stats tests cover the Man of the Match points arithmetic (milestones,
strike-rate and economy tiers, hauls, fielding, winning bonus), MoM
selection and tie-breaks, and tournament aggregates (averages with
not-outs, HS*, BBI, Orange/Purple Cap leaders). Storage tests additionally
cover the undo/redo round-trip across innings boundaries, redo divergence
and completion locks, bulk-add parsing and squad limits, wicket-keeper
bowling eligibility, swap-event undo/redo (ball-count semantics, swap-only
reset to upcoming, divergence), delete-match cascades for live and
completed matches, the standalone-match flow (creation, permissions,
bulk players, scoring to a result with MoM, exclusion from tournament
points/stats, delete cascade, export/import tolerance), and the co-owner
role (full owner parity, owner protection, co-owner grant restrictions,
self-removal, storage guards for undo/redo/reset/delete). Scoring tests
cover swap-batters (ends exchange, next-ball credit, non-legal-ball
semantics, free-hit survival, double-swap identity, replay exactness,
rejection states). Scroll tests cover the save/restore helper that keeps
the scorer's place across re-renders. PDF tests verify the generated
file structure (header/EOF, xref offsets pointing at each object),
scorecard content and footers, multi-page pagination, WinAnsi
sanitization of emoji/symbols/parentheses, model assembly lines
(extras/total/status), and filename generation.

Scoring tests cover legal-ball counting (wides/no-balls), strike rotation,
run-out replacement end, free-hit restrictions, bowler consecutive/max-overs
blocking, maidens with byes, all-out in an 8-player match (7 wickets),
target chase by wickets, ties, retired hurt, undo-by-replay, NRR full-quota
rule, bonus points, head-to-head tiebreakers, and settings inheritance.
Storage tests cover the fresh v2 seed (admin only), the one-time v1 demo-data
migration (including preserving an edited Fronture draft), migration
idempotency, factory reset, score reset, delete cascades, and unlimited
undo (exact state restoration per ball, undo to ball zero resetting the
match to upcoming, crossing innings boundaries, lock after completion,
permission/conflict guards, manually-ended innings reopening).

## Known limitations (read before real use)

- **Local-mode auth is demo-grade, not real security.** In local mode,
  passwords are stored as a simple synchronous hash in localStorage; anyone
  with access to the browser/device can read or alter the data. **Server
  mode** uses real server-side auth (bcrypt + JWT) and enforces every
  permission on the server, so it is suitable for a real shared tournament —
  still change the default admin password and use strong `JWT_SECRET` /
  `SETUP_TOKEN` values.
- **Local-mode data lives in one browser.** Clearing site data deletes it —
  export backups regularly. There is no sync between devices except manual
  export/import. Live cross-tab updates work within one browser; viewers on
  other devices will not see updates until data is exported/imported.
  **Server mode** removes this limitation: data lives in MySQL
  on your server and every device sees the same live
  state (polling ~5 s). Keep exporting backups before big changes
  anyway.
- **Server mode needs internet and a server** (your VPS).
  Everything runs on your machine
  with no third-party limits; daily `mysqldump` backups are covered
  in DEPLOYMENT.md. If the network drops mid-match, scoring pauses
  until it returns — keep the paper scoresheet as backup for
  important matches.
- One innings pair per match (limited-overs style). Test matches are
  supported only as unlimited-overs single-innings-per-side games.
- Super overs / DLS are not implemented; ties stand as ties (points per
  settings). Knockout TBD slots are filled manually by editing the match.
- Ball-by-ball corrections are via Undo (re-enter the ball); there is no
  arbitrary ball editing, by design, to keep the event log consistent.
  Undo is unlimited while the match is live but locks once the result is
  final — completed matches are corrected with Reset score + re-score.
