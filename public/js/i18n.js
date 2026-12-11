/*
 * i18n.js — Bangla (বাংলা) / English language toggle (FR-UI-11…13).
 *
 * Pure module (no DOM except injected storage): loadable in the
 * browser (window.I18n) and in Node (module.exports).
 *
 * CricMan's main UI strings live here in two complete dictionaries:
 * English (the original wording) and Bangla. The chosen language is
 * a per-device preference (localStorage), never match data: two
 * phones can watch the same match in different languages, and
 * switching language never changes a ball, a permission, or any
 * stored record. User-entered names (teams, players, tournaments,
 * venues) are never translated — only CricMan's own labels are.
 *
 * In Bangla mode, counts and score figures render with Bengali
 * digits (০১২৩৪৫৬৭৮৯) and dates use Bengali weekday/month names.
 * Any key missing from Bangla falls back to English, and any key
 * missing everywhere renders as the key itself, so a new label can
 * never blank out the UI.
 */
(function (global) {
  'use strict';

  var STORAGE_KEY = 'cricman_lang';
  var LANGS = ['en', 'bn'];
  var DEFAULT_LANG = 'en';

  var STRINGS = {
    en: {
      'nav.main': 'Main',
      'nav.home': 'Home',
      'nav.tournaments': 'Tournaments',
      'nav.players': 'Players',
      'nav.compare': 'Compare',
      'nav.headtohead': 'Head-to-Head',
      'nav.records': 'Records',
      'nav.dashboard': 'Dashboard',
      'nav.newTournament': '+ Tournament',
      'nav.users': 'Users',
      'nav.settings': 'Settings',
      'nav.activity': 'Activity',
      'nav.data': 'Data',
      'nav.admin': 'Admin',
      'nav.moderator': 'Moderator',
      'users.title': 'User management',
      'users.branchNote': 'You manage your own branch: users you created and their users. Other branches are not visible to you.',
      'users.createUser': 'Create user',
      'users.username': 'Username *',
      'users.displayName': 'Display name',
      'users.password': 'Password (min 6) *',
      'users.role': 'Role',
      'users.roleUser': 'User',
      'users.roleModerator': 'Moderator',
      'users.roleAdmin': 'Admin',
      'users.createdBy': 'Created by',
      'users.status': 'Status',
      'users.active': 'Active',
      'users.deactivated': 'Deactivated',
      'users.created': 'Created',
      'users.edit': 'Edit',
      'users.resetPassword': 'Reset password',
      'users.delete': 'Delete',
      'users.you': 'You',
      'users.rootAdmin': '— (root)',
      'users.createdToast': 'User created.',
      'users.updatedToast': 'User updated.',
      'users.deletedToast': 'User deleted.',
      'users.passwordResetToast': 'Password reset for {name}.',
      'users.deleteTitle': 'Delete user?',
      'users.deleteBody': 'Delete "{name}"? Their tournaments remain but lose their owner account. Users they created move up to their creator.',
      'users.activeLabel': 'Active (deactivated users cannot log in)',
      'users.newPassword': 'New password (min 6)',
      'users.resetBtn': 'Reset',
      'users.saveBtn': 'Save',
      'users.cancelBtn': 'Cancel',
      'users.editTitle': 'Edit user — {name}',
      'users.resetTitle': 'Reset password — {name}',
      'users.guardTitle': 'User management',
      'users.guardBody': 'Log in as an admin or moderator to use this page.',
      'activity.title': 'Activity log',
      'activity.scopeAdmin': 'Showing activity from every user.',
      'activity.scopeBranch': 'Showing your activity and your branch users’ activity.',
      'activity.scopeOwn': 'Showing your activity.',
      'activity.empty': 'No activity recorded yet.',
      'activity.emptyFiltered': 'No activity in your scope yet.',
      'activity.when': 'When',
      'activity.who': 'Who',
      'activity.action': 'Action',
      'activity.details': 'Details',
      'activity.guardBody': 'Log in to see the activity log.',
      'records.filterTournament': 'Tournament',
      'records.filterTeam': 'Team',
      'records.filterPlayer': 'Player search',
      'records.filterPlayerPlaceholder': 'Type a player name…',
      'records.filterCategory': 'Category',
      'records.filterAllTournaments': 'All tournaments',
      'records.filterAllTeams': 'All teams',
      'records.filterAllCategories': 'All categories',
      'records.groupBatting': 'Batting',
      'records.groupBowling': 'Bowling',
      'records.groupTeam': 'Team',
      'records.clearFilters': 'Clear filters',
      'records.filteredNote': 'Filters are on — holders, lists and counts below reflect the filtered matches.',
      'records.noMatchTitle': 'No records match these filters',
      'records.noMatchBody': 'Try a different tournament, team, player, or category — or clear the filters to see the full record book.',
      'records.filtersTitle': 'Filter the record book',
      'nav.logout': 'Logout',
      'nav.login': 'Login',
      'nav.switchTo': 'বাংলা',
      'nav.switchLabel': 'Switch language to Bangla',
      'nav.loggedOut': 'Logged out.',
      'nav.globalSettings': 'Global settings',
      'settings.title': 'Settings',
      'settings.account': 'Account',
      'settings.username': 'Username',
      'settings.role': 'Role',
      'settings.changePassword': 'Change password',
      'settings.currentPassword': 'Current password',
      'settings.newPassword': 'New password (min 6)',
      'settings.changeBtn': 'Change password',
      'settings.passwordChanged': 'Password changed.',
      'settings.loginFirst': 'Log in to change your password.',
      'login.showPassword': 'Show password',
      'login.hidePassword': 'Hide password',
      'app.title': 'CricMan — Cricket Tournament & Live Scoring',
      'app.modeLocal': 'Local (this device)',
      'app.footerServer': 'Server mode — data is saved on the server (MySQL database) and shared by every device. Public visitors can watch live and completed matches without an account.',
      'app.footerUnsetup': 'Server database detected but not set up yet — see the setup instructions above.',
      'app.footerLocal': 'Local mode — data is stored in this browser only (localStorage). Use Export/Import to back up or move devices. Public visitors can watch live and completed matches without an account.',
      'common.viewAll': 'View all',
      'common.openHub': 'Open hub',
      'common.pointsTable': 'Points table',
      'common.scorecard': 'Scorecard',
      'common.score': 'Score',
      'common.setup': 'Setup',
      'common.live': 'LIVE',
      'common.liveNow': 'Live now',
      'common.completed': 'completed',
      'common.upcoming': 'upcoming',
      'common.ongoing': 'ongoing',
      'common.draft': 'draft',
      'common.archived': 'archived',
      'common.tbd': 'TBD',
      'common.unknownTeam': 'Unknown team',
      'common.vs': 'VS',
      'common.mom': 'MoM',
      'common.pts': 'pts',
      'common.standalone': 'Standalone',
      'common.standaloneMatch': 'Standalone match',
      'common.owner': 'Owner',
      'common.ownerCreator': 'Owner (creator)',
      'common.coOwner': 'Co-owner',
      'common.teamsCount': '{n} teams',
      'common.matchesCount': '{n} matches',
      'common.liveCount': '{n} live',
      'common.matchesPlayed': '{done}/{total} matches played',
      'common.dateTbc': 'Date TBC',
      'common.timeTbc': 'Time TBC',
      'common.dateToConfirm': 'Date to be confirmed',
      'common.today': 'Today',
      'common.tomorrow': 'Tomorrow',
      'common.yesterday': 'Yesterday',
      'common.inDays': 'in {n} days',
      'common.daysAgo': '{n} days ago',
      'common.ov': 'ov',
      'home.heroKicker': 'Tournament Hub',
      'home.heroSub': 'Cricket tournaments & live ball-by-ball scoring — fixtures, standings, brackets and scorecards in one hub.',
      'home.statLive': 'Live',
      'home.statTournaments': 'Tournaments',
      'home.statResults': 'Results',
      'home.signInToScore': 'Sign in to score',
      'home.newTournament': '+ New tournament',
      'home.standaloneMatch': '+ Standalone match',
      'home.watchNote': 'Watch live matches, browse fixtures and points tables — no account needed. ',
      'home.loggedInAs': 'You are logged in as {name}.',
      'home.loginToCreate': 'Log in to create tournaments and score matches.',
      'home.liveNow': 'Live now',
      'home.allTournaments': 'All tournaments',
      'home.noLive': 'No live matches right now. When a scorer starts a match, it appears here and updates in real time.',
      'home.nextMatch': '⏰ Next match',
      'home.upcomingMatches': 'Upcoming Matches',
      'home.recentResults': 'Recent results',
      'home.groupStandings': 'Group Standings',
      'home.tournaments': 'Tournaments',
      'home.noUpcoming': 'No upcoming matches scheduled.',
      'home.noCompleted': 'No completed matches yet.',
      'home.noTournamentsYet': 'No tournaments yet',
      'home.noTournamentsBody': 'This app starts fresh — nothing is here until a tournament is created. ',
      'home.createFirst': 'Create the first one to get started.',
      'home.loginAsAdmin': 'Log in as admin to create the first one.',
      'home.createTournament': '+ Create tournament',
      'home.login': 'Login',
      'tournaments.title': 'Tournaments',
      'hub.progress': 'Tournament Progress',
      'hub.nextMatch': 'Next match',
      'hub.liveNow': 'Live now',
      'hub.matchInProgress': 'Match in progress',
      'hub.liveMatch': 'Live match',
      'hub.noUpcomingMatch': 'No upcoming match',
      'hub.fixturesWillAppear': 'Fixtures will appear here with a countdown once scheduled.',
      'hub.days': 'Days',
      'hub.hrs': 'Hrs',
      'hub.min': 'Min',
      'hub.day': 'Day',
      'hub.brackets': 'Tournament Brackets',
      'hub.stageFixtures': 'Fixtures',
      'hub.stageGroup': 'Group stage',
      'hub.stageKnockouts': 'Knockouts',
      'hub.stageCompleted': 'Completed',
      'hub.noFixturesYet': 'No fixtures yet',
      'hub.toBeAdded': 'To be added',
      'hub.championDecided': 'Champion decided',
      'hub.allMatchesPlayed': 'All matches played',
      'hub.playedCount': '{a}/{b} played',
      'hub.roundQuarter': 'Quarter-finals',
      'hub.roundPlayoffs': 'Playoffs',
      'hub.roundSemi': 'Semi-finals',
      'hub.roundFinal': 'Final',
      'countdown.liveNow': 'Live now',
      'countdown.completed': 'Completed',
      'countdown.noMatch': 'No match',
      'countdown.dateToConfirm': 'Date to be confirmed',
      'countdown.awaiting': 'Awaiting start',
      'countdown.awaitingWas': 'Awaiting start (was {time})',
      'countdown.matchDay': 'Match day — today',
      'countdown.tomorrow': 'Tomorrow',
      'countdown.inDays': 'in {n} days',
      'countdown.startingSoon': 'Starting soon',
      'countdown.startsInMinutes': 'Starts in {n} minutes',
      'countdown.startsInMinute': 'Starts in 1 minute',
      'countdown.startsInHm': 'Starts in {h}h {m}m',
      'countdown.startsInH': 'Starts in {h}h',
      'countdown.tomorrowAt': 'Tomorrow · {time}',
      'countdown.inDaysAt': 'in {n} days · {time}',
      'countdown.inDh': 'in {d}d {h}h',
      'countdown.inHm': 'in {h}h {m}m',
      'countdown.inM': 'in {m}m',
      'points.noTeams': 'No teams yet. Add teams to see the points table.',
      'points.team': 'Team',
      'points.played': 'Played',
      'points.won': 'Won',
      'points.lost': 'Lost',
      'points.tied': 'T',
      'points.nr': 'NR',
      'points.nrr': 'NRR',
      'points.points': 'Points',
      'points.form': 'Form',
      'points.formTitle': 'Last {n} results, oldest to newest',
      'points.note': 'Points: win {win}, tie {tie}, no-result {nr}{bonus}. Tiebreakers: {tiebreakers}. All-out innings count the full overs quota for NRR. Form shows the last five results, oldest to newest.',
      'points.bonusNote': ', bonus point on (winner RR ≥ 1.25× loser RR)',
      'tabs.overview': 'Overview',
      'tabs.points': 'Points Table',
      'tabs.fixtures': 'Fixtures',
      'tabs.stats': 'Stats',
      'tabs.awards': 'Awards',
      'tabs.teams': 'Teams & Players',
      'tabs.settings': 'Settings',
      'tabs.assignments': 'Assignments',
      'match.batting': 'Batting',
      'match.bowling': 'Bowling',
      'match.batter': 'Batter',
      'match.bowler': 'Bowler',
      'match.dismissal': 'Dismissal',
      'match.ballByBall': 'Ball by ball',
      'match.ball': 'Ball',
      'match.newBatter': 'New batter',
      'match.nextBowler': 'Next bowler',
      'match.thisOver': 'This over',
      'match.undo': 'Undo',
      'match.redo': 'Redo',
      'match.wicket': 'WICKET',
      'match.wide': 'Wide',
      'match.noball': 'No-ball',
      'match.bye': 'Bye',
      'match.legbye': 'Leg-bye',
      'match.overthrow': 'Overthrow',
      'match.runs': 'runs',
      'match.run': 'run',
      'match.dotBall': 'Dot ball, no run',
      'match.boundaryFour': '{n} runs, boundary four',
      'match.boundarySix': '{n} runs, boundary six',
      'match.runsOffBat': 'Runs off the bat',
      'match.extras': 'Extras',
      'match.wicketAria': 'Wicket — open dismissal options',
      'match.wideAria': 'Wide ball',
      'match.noballAria': 'No-ball',
      'match.byeAria': 'Bye runs',
      'match.legbyeAria': 'Leg-bye runs',
      'match.overthrowAria': 'Overthrow runs',
      'match.bigButtons': 'Big buttons',
      'match.on': 'On',
      'match.off': 'Off',
      'match.target': 'Target',
      'match.innings': 'Innings',
      'match.yetToBat': 'Yet to bat',
      'match.fallOfWickets': 'Fall of wickets',
      'match.partnerships': 'Partnerships',
      'match.bowlingSpells': 'Bowling spells & phases',
      'match.commentary': 'Commentary',
      'match.loadingScorecard': 'Loading scorecard…',
      'match.pageNotFound': 'Page not found',
      'match.goHome': 'Go home',
      'match.somethingWrong': 'Something went wrong',
      'hub.teams': 'Teams',
      'hub.played': 'Played',
      'match.scoring': 'Scoring',
      'match.publicScorecard': 'Public scorecard',
      'match.endInnings': 'End innings',
      'match.noResult': 'No result',
      'match.swapBatters': 'Swap batters',
      'setup.impactPlayer': 'Impact player',
      'setup.noImpactPlayer': 'No impact player',
      'setup.impactHint': 'Optional: one squad player outside the XI who can replace an XI player once during the match.',
      'setup.shortTitle': 'Playing with fewer players?',
      'setup.shortLine': '{team}: {count} of {limit} selected — playing with {short} fewer than a full XI.',
      'setup.shortAsk': 'Start the match with fewer players than the squad size?',
      'setup.continue': 'Continue',
      'setup.goBack': 'Go back',
      'setup.shortNote': 'A team is short of a full XI — starting will ask you to confirm.',
      'match.impactPlayer': 'Impact player',
      'match.bringImpact': 'Bring impact player',
      'match.impactUsed': 'Impact player used: {in} replaced {out}.',
      'match.chooseReplace': 'Choose the player to replace',
      'match.impactConfirm': 'Bring in {in} for {out}? {out} will take no further part in the match.',
      'match.impactBadge': 'Impact',
      'match.replacedByImpact': 'replaced by impact player',
      'match.impactReplacedLine': 'Impact player: {in} replaces {out}',
      'match.shotDirection': 'Shot direction',
      'match.noBattersYet': 'No batters yet.',
      'match.noBowlingYet': 'No bowling yet.',
      'match.undoLastBall': 'Undo last ball',
      'match.undoSwap': 'Undo swap (0 balls scored)',
      'match.undoNoBalls': 'Undo (no balls yet)',
      'match.ballsScored': '{n} balls scored',
      'match.ballScored': '1 ball scored',
      'match.needOff': 'Need {runs} off {balls}',
      'match.partnership': 'Partnership',
      'match.chooseBowler': 'choose bowler',
      'match.lastUpdatedBy': 'Last updated by',
      'match.milestones': 'Milestones',
      'match.shotDirections': 'Shot directions',
      'match.wagonWheels': 'Wagon wheels',
      'match.winPredictor': 'Win predictor',
      'match.projectedScore': 'Projected score',
      'match.projectedTotal': 'Projected total',
      'match.tieShort': 'Tie',
      'match.biggestSwing': 'Biggest swing',
      'match.winSparkAria': 'Chase win probability after each ball',
      'match.report': 'Match report',
      'match.reportAfter': 'The match report will be available after the match is completed.',
      'match.reportTurningPoints': 'Turning points',
      'match.reportTopPerformers': 'Top performers',
      'match.reportRecords': 'Records',
      'match.reportMom': 'Man of the Match',
      'match.reportCopy': 'Copy report',
      'match.reportCopied': 'Match report copied — paste it anywhere.',
      'match.reportShare': 'Share…',
      'match.reportPrint': 'Print report',
      'match.reportNote': 'Generated automatically from the ball-by-ball record. The report text is in English.',
      'match.reportPlayer': 'Player',
      'match.reportTeam': 'Team',
      'match.reportBat': 'Bat',
      'match.reportBowl': 'Bowl',
      'match.reportField': 'Field',
      'match.reportBonus': 'Bonus',
      'match.reportTotal': 'Total',
      'compare.title': 'Player Comparison',
      'compare.sub': 'Two careers side by side — batting, bowling, fielding and impact across every tournament you can view, with the better figure highlighted in each row.',
      'compare.identityNote': 'Players are matched across tournaments (and standalone matches) by name — spelling, spacing and capitalisation aside — so keep a player’s name spelled the same way in every tournament and their career adds up. Only tournaments you can view count, and super-over balls never count.',
      'compare.loading': 'Loading player careers…',
      'compare.pickTitle': 'Compare two players',
      'compare.pickHint': 'Search by player, team or tournament, then pick two different players.',
      'compare.playerA': 'First player',
      'compare.playerB': 'Second player',
      'compare.searchPlaceholder': 'Search players…',
      'compare.compareBtn': 'Compare',
      'compare.swapBtn': 'Swap',
      'compare.printBtn': 'Print comparison',
      'compare.pickDifferent': 'Pick two different players.',
      'compare.needTwoTitle': 'Not enough careers yet',
      'compare.needTwoBody': 'Player comparison needs at least two players with a completed match. Score a match to the end and the comparison opens here.',
      'compare.sameTitle': 'That is the same player',
      'compare.sameBody': '{name} cannot be compared with themselves — a career against itself is a perfect tie. Pick a different opponent to see a real comparison.',
      'compare.unknownTitle': 'Player not found',
      'compare.unknownBody': 'No career matches “{name}” in the tournaments you can view. Careers start after a completed match — check the spelling, or pick from the player directory.',
      'compare.allPlayers': 'All players',
      'compare.chooseAnother': 'Choose another player',
      'compare.whoLeads': 'Who leads?',
      'compare.leadsLine': '{a} leads {b} by {aw} rows to {bw}.',
      'compare.levelLine': 'Level — {aw} rows to {bw}.',
      'compare.tiedRows': '{n} rows tied or undecided',
      'compare.rowsWon': 'Rows won',
      'compare.heroSub': '{mat} matches · {tournaments} tournament(s)',
      'compare.viewProfile': 'View {name} profile',
      'compare.section.batting': 'Batting',
      'compare.section.bowling': 'Bowling',
      'compare.section.fielding': 'Fielding',
      'compare.section.impact': 'Impact',
      'compare.row.matches': 'Matches',
      'compare.row.innings': 'Innings',
      'compare.row.runs': 'Runs',
      'compare.row.hs': 'Highest score',
      'compare.row.average': 'Average',
      'compare.row.strikeRate': 'Strike rate',
      'compare.row.fifties': '50s',
      'compare.row.hundreds': '100s',
      'compare.row.fours': '4s',
      'compare.row.sixes': '6s',
      'compare.row.ducks': 'Ducks',
      'compare.row.overs': 'Overs',
      'compare.row.wickets': 'Wickets',
      'compare.row.bbi': 'Best bowling',
      'compare.row.bowlAverage': 'Bowling average',
      'compare.row.economy': 'Economy',
      'compare.row.bowlStrikeRate': 'Bowling strike rate',
      'compare.row.fiveWicketHauls': '5-wicket hauls',
      'compare.row.catches': 'Catches',
      'compare.row.stumpings': 'Stumpings',
      'compare.row.runouts': 'Run-outs',
      'compare.row.mvpPoints': 'MVP points',
      'compare.row.moms': 'Man of the Match',
      'compare.better': 'Better',
      'compare.lowerBetterNote': 'Lower is better for ducks and the bowling average, economy and strike rate.',
      'compare.averageNote': '— means no figure yet (no dismissal or no wicket), so that row stays undecided — nobody wins it by default.',
      'compare.mvpNote': 'MVP points add up every completed match: Man-of-the-Match impact points plus 25 bonus points for each Man of the Match award.',
      'compare.matchupTitle': 'Head-to-head matchup',
      'compare.matchupSub': 'When one bowled to the other in completed matches. Wides are not balls faced; run-outs are never credited to the bowler.',
      'compare.matchupNeverTitle': 'Never faced each other',
      'compare.matchupNeverBody': '{a} and {b} have never bowled to each other in a completed match you can view. Their first matchup ball will start this record.',
      'compare.bowlingTo': '{bowler} bowling to {batter}',
      'compare.ballsFaced': 'Balls faced',
      'compare.runsScored': 'Runs scored',
      'compare.runsConceded': 'Runs conceded',
      'compare.wicketsTaken': 'Wickets',
      'compare.runOuts': 'Run-outs (not credited)',
      'compare.fours': 'Fours',
      'compare.sixes': 'Sixes',
      'compare.dots': 'Dot balls',
      'compare.meetings': 'Matchup meetings',
      'compare.meetingBalls': '{balls} balls · {runs} runs · {wkts} wkts',
      'compare.backToCompare': 'Compare other players',
      'form.title': 'Recent form',
      'form.batting': 'Batting form',
      'form.bowling': 'Bowling form',
      'form.hot': 'Hot',
      'form.steady': 'Steady',
      'form.cold': 'Cold',
      'form.new': 'New',
      'form.overall': 'Overall',
      'form.last5': 'Last 5',
      'form.career': 'Career',
      'form.average': 'Average',
      'form.economy': 'Economy',
      'form.wickets': 'Wickets',
      'form.runs': 'Runs',
      'form.innings': 'Innings',
      'form.formCol': 'Form',
      'form.trendCol': 'Trend',
      'form.last5VsCareer': 'Last 5 vs career',
      'form.dnbNote': '{n} did-not-bat innings not shown in the batting series.',
      'form.streakBat': '{n} straight innings of 30+',
      'form.streakBowl': '{n} straight innings with a wicket',
      'form.noBatting': 'No batting innings yet.',
      'form.noBowling': 'No bowling innings yet.',
      'form.notOutNote': 'Hollow markers are not-out innings.',
      'form.badgeNote': 'Hot needs a last-3 average at least 1.5x the career average with 30+ runs (or 5+ wickets / a much cheaper economy with the ball); Cold is the mirror image. Fewer than 3 innings is New — too early to judge.',
      'form.inFormTitle': 'In form',
      'form.hotBatters': 'Hot batters — last 5 innings',
      'form.hotBowlers': 'Hot bowlers — last 5 innings',
      'form.scopeNote': 'Last 5 innings in this tournament only. Badges compare the last 3 innings with the tournament average.',
      'form.last5Runs': '{n} runs in last 5',
      'form.last5Wkts': '{n} wickets in last 5',
      'form.sparkBatTitle': '{name} batting form: {scores}',
      'form.sparkBowlTitle': '{name} bowling form: {scores}',
      'form.emptySpark': 'No innings yet',
      'form.noInForm': 'In-form leaders appear after the first completed match.',
      'lang.english': 'English',
      'lang.bangla': 'বাংলা'
    },
    bn: {
      'nav.main': 'প্রধান',
      'nav.home': 'হোম',
      'nav.tournaments': 'টুর্নামেন্ট',
      'nav.players': 'খেলোয়াড়',
      'nav.compare': 'তুলনা',
      'nav.headtohead': 'মুখোমুখি',
      'nav.records': 'রেকর্ড',
      'nav.dashboard': 'ড্যাশবোর্ড',
      'nav.newTournament': '+ টুর্নামেন্ট',
      'nav.users': 'ব্যবহারকারী',
      'nav.settings': 'সেটিংস',
      'nav.activity': 'কার্যক্রম',
      'nav.data': 'ডেটা',
      'nav.admin': 'অ্যাডমিন',
      'nav.moderator': 'মডারেটর',
      'users.title': 'ব্যবহারকারী ব্যবস্থাপনা',
      'users.branchNote': 'আপনি নিজের শাখা পরিচালনা করেন: আপনার তৈরি ব্যবহারকারী ও তাদের ব্যবহারকারী। অন্য শাখা আপনার কাছে দৃশ্যমান নয়।',
      'users.createUser': 'ব্যবহারকারী তৈরি করুন',
      'users.username': 'ব্যবহারকারীর নাম *',
      'users.displayName': 'প্রদর্শিত নাম',
      'users.password': 'পাসওয়ার্ড (কমপক্ষে ৬) *',
      'users.role': 'ভূমিকা',
      'users.roleUser': 'ব্যবহারকারী',
      'users.roleModerator': 'মডারেটর',
      'users.roleAdmin': 'অ্যাডমিন',
      'users.createdBy': 'তৈরি করেছেন',
      'users.status': 'অবস্থা',
      'users.active': 'সক্রিয়',
      'users.deactivated': 'নিষ্ক্রিয়',
      'users.created': 'তৈরির সময়',
      'users.edit': 'সম্পাদনা',
      'users.resetPassword': 'পাসওয়ার্ড রিসেট',
      'users.delete': 'মুছুন',
      'users.you': 'আপনি',
      'users.rootAdmin': '— (মূল)',
      'users.createdToast': 'ব্যবহারকারী তৈরি হয়েছে।',
      'users.updatedToast': 'ব্যবহারকারী হালনাগাদ হয়েছে।',
      'users.deletedToast': 'ব্যবহারকারী মুছে ফেলা হয়েছে।',
      'users.passwordResetToast': '{name}-এর পাসওয়ার্ড রিসেট হয়েছে।',
      'users.deleteTitle': 'ব্যবহারকারী মুছবেন?',
      'users.deleteBody': '"{name}" মুছবেন? তাদের টুর্নামেন্ট থাকবে, কিন্তু মালিকের অ্যাকাউন্ট হারাবে। তাদের তৈরি ব্যবহারকারীরা তাদের স্রষ্টার অধীনে যাবে।',
      'users.activeLabel': 'সক্রিয় (নিষ্ক্রিয় ব্যবহারকারীরা লগইন করতে পারবেন না)',
      'users.newPassword': 'নতুন পাসওয়ার্ড (কমপক্ষে ৬)',
      'users.resetBtn': 'রিসেট',
      'users.saveBtn': 'সংরক্ষণ',
      'users.cancelBtn': 'বাতিল',
      'users.editTitle': 'ব্যবহারকারী সম্পাদনা — {name}',
      'users.resetTitle': 'পাসওয়ার্ড রিসেট — {name}',
      'users.guardTitle': 'ব্যবহারকারী ব্যবস্থাপনা',
      'users.guardBody': 'এই পৃষ্ঠা ব্যবহার করতে অ্যাডমিন বা মডারেটর হিসেবে লগইন করুন।',
      'activity.title': 'কার্যক্রমের লগ',
      'activity.scopeAdmin': 'সব ব্যবহারকারীর কার্যক্রম দেখানো হচ্ছে।',
      'activity.scopeBranch': 'আপনার ও আপনার শাখার ব্যবহারকারীদের কার্যক্রম দেখানো হচ্ছে।',
      'activity.scopeOwn': 'আপনার কার্যক্রম দেখানো হচ্ছে।',
      'activity.empty': 'এখনো কোনো কার্যক্রম নথিভুক্ত হয়নি।',
      'activity.emptyFiltered': 'আপনার পরিধিতে এখনো কোনো কার্যক্রম নেই।',
      'activity.when': 'কখন',
      'activity.who': 'কে',
      'activity.action': 'কার্যক্রম',
      'activity.details': 'বিবরণ',
      'activity.guardBody': 'কার্যক্রমের লগ দেখতে লগইন করুন।',
      'records.filterTournament': 'টুর্নামেন্ট',
      'records.filterTeam': 'দল',
      'records.filterPlayer': 'খেলোয়াড় খুঁজুন',
      'records.filterPlayerPlaceholder': 'খেলোয়াড়ের নাম লিখুন…',
      'records.filterCategory': 'বিভাগ',
      'records.filterAllTournaments': 'সব টুর্নামেন্ট',
      'records.filterAllTeams': 'সব দল',
      'records.filterAllCategories': 'সব বিভাগ',
      'records.groupBatting': 'ব্যাটিং',
      'records.groupBowling': 'বোলিং',
      'records.groupTeam': 'দল',
      'records.clearFilters': 'ফিল্টার মুছুন',
      'records.filteredNote': 'ফিল্টার চালু আছে — নিচের রেকর্ডধারী, তালিকা ও সংখ্যা ফিল্টার করা ম্যাচ অনুযায়ী।',
      'records.noMatchTitle': 'এই ফিল্টারে কোনো রেকর্ড মেলেনি',
      'records.noMatchBody': 'অন্য টুর্নামেন্ট, দল, খেলোয়াড় বা বিভাগ চেষ্টা করুন — অথবা পুরো রেকর্ড বই দেখতে ফিল্টার মুছুন।',
      'records.filtersTitle': 'রেকর্ড বই ফিল্টার করুন',
      'nav.logout': 'লগআউট',
      'nav.login': 'লগইন',
      'nav.switchTo': 'English',
      'nav.switchLabel': 'ভাষা ইংরেজিতে বদলান',
      'nav.loggedOut': 'লগআউট করা হয়েছে।',
      'nav.globalSettings': 'গ্লোবাল সেটিংস',
      'settings.title': 'সেটিংস',
      'settings.account': 'অ্যাকাউন্ট',
      'settings.username': 'ইউজারনেম',
      'settings.role': 'ভূমিকা',
      'settings.changePassword': 'পাসওয়ার্ড পরিবর্তন',
      'settings.currentPassword': 'বর্তমান পাসওয়ার্ড',
      'settings.newPassword': 'নতুন পাসওয়ার্ড (কমপক্ষে ৬)',
      'settings.changeBtn': 'পাসওয়ার্ড পরিবর্তন করুন',
      'settings.passwordChanged': 'পাসওয়ার্ড পরিবর্তন হয়েছে।',
      'settings.loginFirst': 'পাসওয়ার্ড পরিবর্তন করতে লগইন করুন।',
      'login.showPassword': 'পাসওয়ার্ড দেখান',
      'login.hidePassword': 'পাসওয়ার্ড লুকান',
      'app.title': 'CricMan — ক্রিকেট টুর্নামেন্ট ও লাইভ স্কোরিং',
      'app.modeLocal': 'লোকাল (এই ডিভাইসে)',
      'app.footerServer': 'সার্ভার মোড — ডেটা সার্ভারে (MySQL ডাটাবেস) সংরক্ষিত থাকে এবং সব ডিভাইসে শেয়ার হয়। অ্যাকাউন্ট ছাড়াই দর্শকরা লাইভ ও শেষ হওয়া ম্যাচ দেখতে পারেন।',
      'app.footerUnsetup': 'সার্ভার ডাটাবেস পাওয়া গেছে, কিন্তু এখনো সেটআপ হয়নি — উপরের নির্দেশনা দেখুন।',
      'app.footerLocal': 'লোকাল মোড — ডেটা শুধু এই ব্রাউজারেই থাকে (localStorage)। ব্যাকআপ বা ডিভাইস বদলের জন্য Export/Import ব্যবহার করুন। অ্যাকাউন্ট ছাড়াই দর্শকরা লাইভ ও শেষ হওয়া ম্যাচ দেখতে পারেন।',
      'common.viewAll': 'সব দেখুন',
      'common.openHub': 'হাব খুলুন',
      'common.pointsTable': 'পয়েন্ট টেবিল',
      'common.scorecard': 'স্কোরকার্ড',
      'common.score': 'স্কোর করুন',
      'common.setup': 'সেটআপ',
      'common.live': 'লাইভ',
      'common.liveNow': 'এখন লাইভ',
      'common.completed': 'সম্পন্ন',
      'common.upcoming': 'আসন্ন',
      'common.ongoing': 'চলমান',
      'common.draft': 'খসড়া',
      'common.archived': 'সংরক্ষিত',
      'common.tbd': 'নির্ধারণ বাকি',
      'common.unknownTeam': 'অজানা দল',
      'common.vs': 'বনাম',
      'common.mom': 'ম্যাচসেরা',
      'common.pts': 'পয়েন্ট',
      'common.standalone': 'একক ম্যাচ',
      'common.standaloneMatch': 'একক ম্যাচ',
      'common.owner': 'মালিক',
      'common.ownerCreator': 'মালিক (স্রষ্টা)',
      'common.coOwner': 'সহ-মালিক',
      'common.teamsCount': '{n} দল',
      'common.matchesCount': '{n} ম্যাচ',
      'common.liveCount': '{n} লাইভ',
      'common.matchesPlayed': '{done}/{total} ম্যাচ খেলা হয়েছে',
      'common.dateTbc': 'তারিখ নির্ধারণ বাকি',
      'common.timeTbc': 'সময় নির্ধারণ বাকি',
      'common.dateToConfirm': 'তারিখ নির্ধারণ বাকি',
      'common.today': 'আজ',
      'common.tomorrow': 'আগামীকাল',
      'common.yesterday': 'গতকাল',
      'common.inDays': '{n} দিনে',
      'common.daysAgo': '{n} দিন আগে',
      'common.ov': 'ওভার',
      'home.heroKicker': 'টুর্নামেন্ট হাব',
      'home.heroSub': 'ক্রিকেট টুর্নামেন্ট ও লাইভ বল-বাই-বল স্কোরিং — ফিক্সচার, অবস্থান, ব্র্যাকেট ও স্কোরকার্ড এক হাবেই।',
      'home.statLive': 'লাইভ',
      'home.statTournaments': 'টুর্নামেন্ট',
      'home.statResults': 'ফলাফল',
      'home.signInToScore': 'স্কোর করতে সাইন ইন করুন',
      'home.newTournament': '+ নতুন টুর্নামেন্ট',
      'home.standaloneMatch': '+ একক ম্যাচ',
      'home.watchNote': 'লাইভ ম্যাচ দেখুন, ফিক্সচার ও পয়েন্ট টেবিল দেখুন — অ্যাকাউন্ট লাগবে না। ',
      'home.loggedInAs': 'আপনি {name} হিসেবে লগইন করেছেন।',
      'home.loginToCreate': 'টুর্নামেন্ট তৈরি ও ম্যাচ স্কোর করতে লগইন করুন।',
      'home.liveNow': 'এখন লাইভ',
      'home.allTournaments': 'সব টুর্নামেন্ট',
      'home.noLive': 'এখন কোনো লাইভ ম্যাচ নেই। স্কোরার ম্যাচ শুরু করলেই তা এখানে আসবে এবং রিয়েল টাইমে আপডেট হবে।',
      'home.nextMatch': '⏰ পরবর্তী ম্যাচ',
      'home.upcomingMatches': 'আসন্ন ম্যাচ',
      'home.recentResults': 'সাম্প্রতিক ফলাফল',
      'home.groupStandings': 'গ্রুপের অবস্থান',
      'home.tournaments': 'টুর্নামেন্ট',
      'home.noUpcoming': 'কোনো আসন্ন ম্যাচ নির্ধারিত নেই।',
      'home.noCompleted': 'এখনো কোনো ম্যাচ শেষ হয়নি।',
      'home.noTournamentsYet': 'এখনো কোনো টুর্নামেন্ট নেই',
      'home.noTournamentsBody': 'অ্যাপটি নতুন অবস্থায় শুরু হয় — টুর্নামেন্ট তৈরি না করা পর্যন্ত এখানে কিছু থাকবে না। ',
      'home.createFirst': 'শুরু করতে প্রথমটি তৈরি করুন।',
      'home.loginAsAdmin': 'প্রথমটি তৈরি করতে অ্যাডমিন হিসেবে লগইন করুন।',
      'home.createTournament': '+ টুর্নামেন্ট তৈরি করুন',
      'home.login': 'লগইন',
      'tournaments.title': 'টুর্নামেন্ট',
      'hub.progress': 'টুর্নামেন্টের অগ্রগতি',
      'hub.nextMatch': 'পরবর্তী ম্যাচ',
      'hub.liveNow': 'এখন লাইভ',
      'hub.matchInProgress': 'ম্যাচ চলছে',
      'hub.liveMatch': 'লাইভ ম্যাচ',
      'hub.noUpcomingMatch': 'আসন্ন ম্যাচ নেই',
      'hub.fixturesWillAppear': 'ফিক্সচার নির্ধারিত হলে কাউন্টডাউনসহ এখানে দেখা যাবে।',
      'hub.days': 'দিন',
      'hub.hrs': 'ঘণ্টা',
      'hub.min': 'মিনিট',
      'hub.day': 'দিন',
      'hub.brackets': 'টুর্নামেন্ট ব্র্যাকেট',
      'hub.stageFixtures': 'ফিক্সচার',
      'hub.stageGroup': 'গ্রুপ পর্ব',
      'hub.stageKnockouts': 'নকআউট',
      'hub.stageCompleted': 'সম্পন্ন',
      'hub.noFixturesYet': 'এখনো ফিক্সচার নেই',
      'hub.toBeAdded': 'যোগ করা হবে',
      'hub.championDecided': 'চ্যাম্পিয়ন নির্ধারিত',
      'hub.allMatchesPlayed': 'সব ম্যাচ খেলা হয়েছে',
      'hub.playedCount': '{a}/{b} খেলা হয়েছে',
      'hub.roundQuarter': 'কোয়ার্টার-ফাইনাল',
      'hub.roundPlayoffs': 'প্লে-অফ',
      'hub.roundSemi': 'সেমি-ফাইনাল',
      'hub.roundFinal': 'ফাইনাল',
      'countdown.liveNow': 'এখন লাইভ',
      'countdown.completed': 'সম্পন্ন',
      'countdown.noMatch': 'ম্যাচ নেই',
      'countdown.dateToConfirm': 'তারিখ নির্ধারণ বাকি',
      'countdown.awaiting': 'শুরুর অপেক্ষায়',
      'countdown.awaitingWas': 'শুরুর অপেক্ষায় (সময় ছিল {time})',
      'countdown.matchDay': 'ম্যাচের দিন — আজ',
      'countdown.tomorrow': 'আগামীকাল',
      'countdown.inDays': '{n} দিনে',
      'countdown.startingSoon': 'শীঘ্রই শুরু হবে',
      'countdown.startsInMinutes': '{n} মিনিটে শুরু',
      'countdown.startsInMinute': '১ মিনিটে শুরু',
      'countdown.startsInHm': '{h} ঘণ্টা {m} মিনিটে শুরু',
      'countdown.startsInH': '{h} ঘণ্টায় শুরু',
      'countdown.tomorrowAt': 'আগামীকাল · {time}',
      'countdown.inDaysAt': '{n} দিনে · {time}',
      'countdown.inDh': '{d} দিন {h} ঘণ্টায়',
      'countdown.inHm': '{h} ঘণ্টা {m} মিনিটে',
      'countdown.inM': '{m} মিনিটে',
      'points.noTeams': 'এখনো কোনো দল নেই। পয়েন্ট টেবিল দেখতে দল যোগ করুন।',
      'points.team': 'দল',
      'points.played': 'খেলা',
      'points.won': 'জয়',
      'points.lost': 'পরাজয়',
      'points.tied': 'টাই',
      'points.nr': 'ফলহীন',
      'points.nrr': 'নেট রান রেট',
      'points.points': 'পয়েন্ট',
      'points.form': 'ফর্ম',
      'points.formTitle': 'শেষ {n} ফলাফল, পুরোনো থেকে নতুন',
      'points.note': 'পয়েন্ট: জয় {win}, টাই {tie}, ফলহীন {nr}{bonus}। টাইব্রেকার: {tiebreakers}। অলআউট ইনিংসে নেট রান রেটের জন্য পুরো ওভার কোটা ধরা হয়। ফর্মে শেষ পাঁচ ফলাফল পুরোনো থেকে নতুন ক্রমে দেখানো হয়।',
      'points.bonusNote': ', বোনাস পয়েন্ট চালু (জয়ীর রান রেট ≥ পরাজিতের ১.২৫×)',
      'tabs.overview': 'সারসংক্ষেপ',
      'tabs.points': 'পয়েন্ট টেবিল',
      'tabs.fixtures': 'ফিক্সচার',
      'tabs.stats': 'পরিসংখ্যান',
      'tabs.awards': 'পুরস্কার',
      'tabs.teams': 'দল ও খেলোয়াড়',
      'tabs.settings': 'সেটিংস',
      'tabs.assignments': 'দায়িত্ব',
      'match.batting': 'ব্যাটিং',
      'match.bowling': 'বোলিং',
      'match.batter': 'ব্যাটার',
      'match.bowler': 'বোলার',
      'match.dismissal': 'আউটের ধরন',
      'match.ballByBall': 'বল অনুযায়ী',
      'match.ball': 'বল',
      'match.newBatter': 'নতুন ব্যাটার',
      'match.nextBowler': 'পরবর্তী বোলার',
      'match.thisOver': 'এই ওভার',
      'match.undo': 'আনডু',
      'match.redo': 'রিডু',
      'match.wicket': 'উইকেট',
      'match.wide': 'ওয়াইড',
      'match.noball': 'নো-বল',
      'match.bye': 'বাই',
      'match.legbye': 'লেগ-বাই',
      'match.overthrow': 'ওভারথ্রো',
      'match.runs': 'রান',
      'match.run': 'রান',
      'match.dotBall': 'ডট বল, রান নেই',
      'match.boundaryFour': '{n} রান, বাউন্ডারি চার',
      'match.boundarySix': '{n} রান, বাউন্ডারি ছয়',
      'match.runsOffBat': 'ব্যাট থেকে রান',
      'match.extras': 'অতিরিক্ত রান',
      'match.wicketAria': 'উইকেট — আউটের বিকল্প খুলুন',
      'match.wideAria': 'ওয়াইড বল',
      'match.noballAria': 'নো-বল',
      'match.byeAria': 'বাই রান',
      'match.legbyeAria': 'লেগ-বাই রান',
      'match.overthrowAria': 'ওভারথ্রো রান',
      'match.bigButtons': 'বড় বোতাম',
      'match.on': 'চালু',
      'match.off': 'বন্ধ',
      'match.target': 'লক্ষ্য',
      'match.innings': 'ইনিংস',
      'match.yetToBat': 'এখনো ব্যাট করেননি',
      'match.fallOfWickets': 'উইকেট পতন',
      'match.partnerships': 'জুটি',
      'match.bowlingSpells': 'বোলিং স্পেল ও ধাপ',
      'match.commentary': 'ধারাভাষ্য',
      'match.loadingScorecard': 'স্কোরকার্ড লোড হচ্ছে…',
      'match.pageNotFound': 'পেজ পাওয়া যায়নি',
      'match.goHome': 'হোমে যান',
      'match.somethingWrong': 'কিছু ভুল হয়েছে',
      'hub.teams': 'দল',
      'hub.played': 'খেলেছে',
      'match.scoring': 'স্কোরিং',
      'match.publicScorecard': 'পাবলিক স্কোরকার্ড',
      'match.endInnings': 'ইনিংস শেষ করুন',
      'match.noResult': 'ফলহীন',
      'match.swapBatters': 'ব্যাটার বদলান',
      'setup.impactPlayer': 'ইমপ্যাক্ট খেলোয়াড়',
      'setup.noImpactPlayer': 'কোনো ইমপ্যাক্ট খেলোয়াড় নয়',
      'setup.impactHint': 'ঐচ্ছিক: একাদশের বাইরের একজন স্কোয়াড খেলোয়াড়, যিনি ম্যাচে একবার একাদশের একজনকে বদলি করতে পারবেন।',
      'setup.shortTitle': 'কম খেলোয়াড় নিয়ে খেলবেন?',
      'setup.shortLine': '{team}: {limit}-এর মধ্যে {count} জন নির্বাচিত — পূর্ণ একাদশের চেয়ে {short} জন কম নিয়ে খেলছে।',
      'setup.shortAsk': 'স্কোয়াড আকারের চেয়ে কম খেলোয়াড় নিয়ে ম্যাচ শুরু করবেন?',
      'setup.continue': 'চালিয়ে যান',
      'setup.goBack': 'ফিরে যান',
      'setup.shortNote': 'একটি দল পূর্ণ একাদশের চেয়ে কম — শুরু করতে নিশ্চিতকরণ চাওয়া হবে।',
      'match.impactPlayer': 'ইমপ্যাক্ট খেলোয়াড়',
      'match.bringImpact': 'ইমপ্যাক্ট খেলোয়াড় আনুন',
      'match.impactUsed': 'ইমপ্যাক্ট খেলোয়াড় ব্যবহৃত: {in} {out}-কে বদলি করেছেন।',
      'match.chooseReplace': 'যাকে বদলি করবেন তাকে বেছে নিন',
      'match.impactConfirm': '{out}-এর জায়গায় {in}-কে আনবেন? {out} আর ম্যাচে অংশ নিতে পারবেন না।',
      'match.impactBadge': 'ইমপ্যাক্ট',
      'match.replacedByImpact': 'ইমপ্যাক্ট খেলোয়াড় দ্বারা বদলি',
      'match.impactReplacedLine': 'ইমপ্যাক্ট খেলোয়াড়: {in} {out}-কে বদলি করেছেন',
      'match.shotDirection': 'শটের দিক',
      'match.noBattersYet': 'এখনো ব্যাটার নেই।',
      'match.noBowlingYet': 'এখনো বোলিং হয়নি।',
      'match.undoLastBall': 'শেষ বল আনডু',
      'match.undoSwap': 'বদল আনডু (০ বল স্কোর হয়েছে)',
      'match.undoNoBalls': 'আনডু (এখনো বল নেই)',
      'match.ballsScored': '{n} বল স্কোর হয়েছে',
      'match.ballScored': '১ বল স্কোর হয়েছে',
      'match.needOff': '{balls} বলে আরো {runs} রান দরকার',
      'match.partnership': 'জুটি',
      'match.chooseBowler': 'বোলার বাছুন',
      'match.lastUpdatedBy': 'সর্বশেষ আপডেট করেছেন',
      'match.milestones': 'মাইলফলক',
      'match.shotDirections': 'শটের দিক',
      'match.wagonWheels': 'ওয়াগন হুইল',
      'match.winPredictor': 'জয়ের পূর্বাভাস',
      'match.projectedScore': 'সম্ভাব্য স্কোর',
      'match.projectedTotal': 'সম্ভাব্য মোট স্কোর',
      'match.tieShort': 'টাই',
      'match.biggestSwing': 'সবচেয়ে বড় পরিবর্তন',
      'match.winSparkAria': 'প্রতি বলের পর তাড়া করা দলের জয়ের সম্ভাবনা',
      'match.report': 'ম্যাচ রিপোর্ট',
      'match.reportAfter': 'ম্যাচ শেষ হলে ম্যাচ রিপোর্ট পাওয়া যাবে।',
      'match.reportTurningPoints': 'ম্যাচের মোড়',
      'match.reportTopPerformers': 'সেরা পারফর্মার',
      'match.reportRecords': 'রেকর্ড',
      'match.reportMom': 'ম্যাচসেরা খেলোয়াড়',
      'match.reportCopy': 'রিপোর্ট কপি করুন',
      'match.reportCopied': 'ম্যাচ রিপোর্ট কপি হয়েছে — যেকোনো জায়গায় পেস্ট করুন।',
      'match.reportShare': 'শেয়ার করুন…',
      'match.reportPrint': 'রিপোর্ট ছাপুন',
      'match.reportNote': 'বল-বাই-বল রেকর্ড থেকে স্বয়ংক্রিয়ভাবে তৈরি। রিপোর্টের লেখা ইংরেজিতে।',
      'match.reportPlayer': 'খেলোয়াড়',
      'match.reportTeam': 'দল',
      'match.reportBat': 'ব্যাট',
      'match.reportBowl': 'বল',
      'match.reportField': 'ফিল্ডিং',
      'match.reportBonus': 'বোনাস',
      'match.reportTotal': 'মোট',
      'compare.title': 'খেলোয়াড় তুলনা',
      'compare.sub': 'দুটি ক্যারিয়ার পাশাপাশি — আপনার দেখা সব টুর্নামেন্ট জুড়ে ব্যাটিং, বোলিং, ফিল্ডিং ও প্রভাব, প্রতিটি সারিতে ভালো সংখ্যাটি চিহ্নিত।',
      'compare.identityNote': 'খেলোয়াড়দের টুর্নামেন্ট (ও একক ম্যাচ) জুড়ে নাম দিয়ে মেলানো হয় — বানান, ফাঁক ও বড়-ছোট হরফ উপেক্ষা করে — তাই প্রতিটি টুর্নামেন্টে খেলোয়াড়ের নাম একইভাবে লিখলে ক্যারিয়ার যোগ হয়। শুধু আপনার দেখা টুর্নামেন্ট গণনা হয়, আর সুপার ওভারের বল কখনো গণনা হয় না।',
      'compare.loading': 'খেলোয়াড়দের ক্যারিয়ার লোড হচ্ছে…',
      'compare.pickTitle': 'দুজন খেলোয়াড়ের তুলনা করুন',
      'compare.pickHint': 'খেলোয়াড়, দল বা টুর্নামেন্ট দিয়ে খুঁজুন, তারপর দুজন আলাদা খেলোয়াড় বাছুন।',
      'compare.playerA': 'প্রথম খেলোয়াড়',
      'compare.playerB': 'দ্বিতীয় খেলোয়াড়',
      'compare.searchPlaceholder': 'খেলোয়াড় খুঁজুন…',
      'compare.compareBtn': 'তুলনা করুন',
      'compare.swapBtn': 'অদলবদল',
      'compare.printBtn': 'তুলনা ছাপুন',
      'compare.pickDifferent': 'দুজন আলাদা খেলোয়াড় বাছুন।',
      'compare.needTwoTitle': 'এখনো যথেষ্ট ক্যারিয়ার নেই',
      'compare.needTwoBody': 'খেলোয়াড় তুলনার জন্য সম্পন্ন ম্যাচসহ অন্তত দুজন খেলোয়াড় দরকার। একটি ম্যাচ শেষ পর্যন্ত স্কোর করুন, তুলনা এখানে খুলবে।',
      'compare.sameTitle': 'এটি একই খেলোয়াড়',
      'compare.sameBody': '{name}-কে নিজের সঙ্গে তুলনা করা যায় না — নিজের বিপক্ষে ক্যারিয়ার মানেই নিখুঁত টাই। আসল তুলনা দেখতে অন্য প্রতিপক্ষ বাছুন।',
      'compare.unknownTitle': 'খেলোয়াড় পাওয়া যায়নি',
      'compare.unknownBody': 'আপনার দেখা টুর্নামেন্টে “{name}” নামে কোনো ক্যারিয়ার মেলেনি। সম্পন্ন ম্যাচের পর ক্যারিয়ার শুরু হয় — বানান দেখুন, অথবা খেলোয়াড় তালিকা থেকে বাছুন।',
      'compare.allPlayers': 'সব খেলোয়াড়',
      'compare.chooseAnother': 'অন্য খেলোয়াড় বাছুন',
      'compare.whoLeads': 'কে এগিয়ে?',
      'compare.leadsLine': '{a} {b}-এর চেয়ে {aw}–{bw} সারিতে এগিয়ে।',
      'compare.levelLine': 'সমান — {aw}–{bw} সারি।',
      'compare.tiedRows': '{n} সারি টাই বা অনির্ধারিত',
      'compare.rowsWon': 'জেতা সারি',
      'compare.heroSub': '{mat} ম্যাচ · {tournaments} টুর্নামেন্ট',
      'compare.viewProfile': '{name}-এর প্রোফাইল দেখুন',
      'compare.section.batting': 'ব্যাটিং',
      'compare.section.bowling': 'বোলিং',
      'compare.section.fielding': 'ফিল্ডিং',
      'compare.section.impact': 'প্রভাব',
      'compare.row.matches': 'ম্যাচ',
      'compare.row.innings': 'ইনিংস',
      'compare.row.runs': 'রান',
      'compare.row.hs': 'সর্বোচ্চ স্কোর',
      'compare.row.average': 'গড়',
      'compare.row.strikeRate': 'স্ট্রাইক রেট',
      'compare.row.fifties': '৫০',
      'compare.row.hundreds': '১০০',
      'compare.row.fours': 'চার',
      'compare.row.sixes': 'ছয়',
      'compare.row.ducks': 'ডাক',
      'compare.row.overs': 'ওভার',
      'compare.row.wickets': 'উইকেট',
      'compare.row.bbi': 'সেরা বোলিং',
      'compare.row.bowlAverage': 'বোলিং গড়',
      'compare.row.economy': 'ইকোনমি',
      'compare.row.bowlStrikeRate': 'বোলিং স্ট্রাইক রেট',
      'compare.row.fiveWicketHauls': '৫ উইকেটের ইনিংস',
      'compare.row.catches': 'ক্যাচ',
      'compare.row.stumpings': 'স্টাম্পিং',
      'compare.row.runouts': 'রান-আউট',
      'compare.row.mvpPoints': 'MVP পয়েন্ট',
      'compare.row.moms': 'ম্যাচসেরা',
      'compare.better': 'ভালো',
      'compare.lowerBetterNote': 'ডাক এবং বোলিং গড়, ইকোনমি ও স্ট্রাইক রেটে কম মানেই ভালো।',
      'compare.averageNote': '— মানে এখনো কোনো সংখ্যা নেই (আউট বা উইকেট হয়নি), তাই ওই সারি অনির্ধারিত থাকে — কেউ এমনিতেই জেতে না।',
      'compare.mvpNote': 'MVP পয়েন্ট প্রতিটি সম্পন্ন ম্যাচ থেকে যোগ হয়: ম্যাচসেরা প্রভাব পয়েন্টের সঙ্গে প্রতিটি ম্যাচসেরা পুরস্কারের জন্য ২৫ বোনাস পয়েন্ট।',
      'compare.matchupTitle': 'মুখোমুখি লড়াই',
      'compare.matchupSub': 'সম্পন্ন ম্যাচে একজন অন্যজনকে বল করেছেন যখন। ওয়াইড বল মুখোমুখি বল নয়; রান-আউট কখনো বোলারের কৃতিত্ব নয়।',
      'compare.matchupNeverTitle': 'কখনো মুখোমুখি হননি',
      'compare.matchupNeverBody': '{a} ও {b} আপনার দেখা কোনো সম্পন্ন ম্যাচে একে অপরকে বল করেননি। তাদের প্রথম মুখোমুখি বলেই এই রেকর্ড শুরু হবে।',
      'compare.bowlingTo': '{bowler} বল করছেন {batter}-কে',
      'compare.ballsFaced': 'মুখোমুখি বল',
      'compare.runsScored': 'করা রান',
      'compare.runsConceded': 'দেওয়া রান',
      'compare.wicketsTaken': 'উইকেট',
      'compare.runOuts': 'রান-আউট (কৃতিত্ব নয়)',
      'compare.fours': 'চার',
      'compare.sixes': 'ছয়',
      'compare.dots': 'ডট বল',
      'compare.meetings': 'মুখোমুখি ম্যাচ',
      'compare.meetingBalls': '{balls} বল · {runs} রান · {wkts} উইকেট',
      'compare.backToCompare': 'অন্য খেলোয়াড়দের তুলনা করুন',
      'form.title': 'সাম্প্রতিক ফর্ম',
      'form.batting': 'ব্যাটিং ফর্ম',
      'form.bowling': 'বোলিং ফর্ম',
      'form.hot': 'ফর্মে',
      'form.steady': 'স্থিতিশীল',
      'form.cold': 'ফর্মহীন',
      'form.new': 'নতুন',
      'form.overall': 'সামগ্রিক',
      'form.last5': 'শেষ ৫',
      'form.career': 'ক্যারিয়ার',
      'form.average': 'গড়',
      'form.economy': 'ইকোনমি',
      'form.wickets': 'উইকেট',
      'form.runs': 'রান',
      'form.innings': 'ইনিংস',
      'form.formCol': 'ফর্ম',
      'form.trendCol': 'ধারা',
      'form.last5VsCareer': 'শেষ ৫ বনাম ক্যারিয়ার',
      'form.dnbNote': '{n}টি ব্যাট না করা ইনিংস ব্যাটিং ধারায় দেখানো হয়নি।',
      'form.streakBat': 'টানা {n} ইনিংসে ৩০+',
      'form.streakBowl': 'টানা {n} ইনিংসে উইকেট',
      'form.noBatting': 'এখনো ব্যাটিং ইনিংস নেই।',
      'form.noBowling': 'এখনো বোলিং ইনিংস নেই।',
      'form.notOutNote': 'ফাঁপা চিহ্নগুলো অপরাজিত ইনিংস।',
      'form.badgeNote': 'ফর্মে থাকতে শেষ ৩ ইনিংসের গড় ক্যারিয়ার গড়ের অন্তত ১.৫ গুণ ও ৩০+ রান লাগে (বোলিংয়ে ৫+ উইকেট বা অনেক কম ইকোনমি); ফর্মহীন তার উল্টোটা। ৩ ইনিংসের কম হলে নতুন — বিচারের জন্য খুব তাড়াতাড়ি।',
      'form.inFormTitle': 'ফর্মে থাকা খেলোয়াড়',
      'form.hotBatters': 'সেরা ব্যাটার — শেষ ৫ ইনিংস',
      'form.hotBowlers': 'সেরা বোলার — শেষ ৫ ইনিংস',
      'form.scopeNote': 'শুধু এই টুর্নামেন্টের শেষ ৫ ইনিংস। ব্যাজে শেষ ৩ ইনিংসের সঙ্গে টুর্নামেন্ট গড়ের তুলনা হয়।',
      'form.last5Runs': 'শেষ ৫ ইনিংসে {n} রান',
      'form.last5Wkts': 'শেষ ৫ ইনিংসে {n} উইকেট',
      'form.sparkBatTitle': '{name} — ব্যাটিং ফর্ম: {scores}',
      'form.sparkBowlTitle': '{name} — বোলিং ফর্ম: {scores}',
      'form.emptySpark': 'এখনো ইনিংস নেই',
      'form.noInForm': 'প্রথম সম্পন্ন ম্যাচের পর ফর্মে থাকা খেলোয়াড়রা আসবেন।',
      'lang.english': 'English',
      'lang.bangla': 'বাংলা'
    }
  };

  var BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  var BN_WEEKDAYS = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহস্পতি', 'শুক্র', 'শনি'];
  var BN_MONTHS = ['জানু', 'ফেব্রু', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টে', 'অক্টো', 'নভে', 'ডিসে'];
  var EN_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function normalizeLang(value) {
    var v = String(value == null ? '' : value).trim().toLowerCase();
    if (v === 'bn' || v === 'bangla' || v === 'bengali' || v.indexOf('bn-') === 0) return 'bn';
    if (v === 'en' || v.indexOf('en-') === 0 || v === 'english') return 'en';
    return DEFAULT_LANG;
  }
  function isBangla(lang) { return normalizeLang(lang) === 'bn'; }
  function nextLang(lang) { return isBangla(lang) ? 'en' : 'bn'; }
  function langName(lang) { return isBangla(lang) ? 'বাংলা' : 'English'; }

  function loadLang(storage) {
    try {
      if (storage && typeof storage.getItem === 'function') return normalizeLang(storage.getItem(STORAGE_KEY));
    } catch (e) { /* fall through */ }
    return DEFAULT_LANG;
  }
  function saveLang(storage, lang) {
    var l = normalizeLang(lang);
    try {
      if (storage && typeof storage.setItem === 'function') storage.setItem(STORAGE_KEY, l);
    } catch (e) { /* preference just will not persist */ }
    return l;
  }

  // Bengali digits for any figure shown in Bangla mode; English
  // mode returns the value untouched (numbers stay numbers there).
  function digits(value, lang) {
    var s = String(value == null ? '' : value);
    if (!isBangla(lang)) return s;
    return s.replace(/[0-9]/g, function (d) { return BN_DIGITS[Number(d)]; });
  }

  function raw(lang, key) {
    var l = normalizeLang(lang);
    if (STRINGS[l] && Object.prototype.hasOwnProperty.call(STRINGS[l], key)) return STRINGS[l][key];
    if (Object.prototype.hasOwnProperty.call(STRINGS.en, key)) return STRINGS.en[key];
    return null;
  }
  function has(lang, key) { return raw(lang, key) != null; }
  function keys(lang) { return Object.keys(STRINGS[normalizeLang(lang)] || {}); }
  function missingKeys(lang) {
    var l = normalizeLang(lang);
    return Object.keys(STRINGS.en).filter(function (k) {
      return !(STRINGS[l] && Object.prototype.hasOwnProperty.call(STRINGS[l], k));
    });
  }

  // Translate + interpolate {name} placeholders. In Bangla mode the
  // interpolated figures are converted to Bengali digits; unknown
  // keys render as the key so nothing ever goes blank.
  function t(lang, key, vars) {
    var s = raw(lang, key);
    if (s == null) return String(key);
    var v = vars || {};
    s = s.replace(/\{(\w+)\}/g, function (m, name) {
      return Object.prototype.hasOwnProperty.call(v, name) ? String(v[name]) : m;
    });
    return isBangla(lang) ? digits(s, 'bn') : s;
  }

  // Match/tournament status words share the common.* keys; unknown
  // statuses pass through unchanged (they are data, not labels).
  function statusLabel(lang, status) {
    var s = String(status == null ? '' : status);
    var key = 'common.' + s;
    return has(lang, key) ? t(lang, key) : s;
  }

  function validDateParts(dateStr) {
    var m = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    var dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    return { y: y, mo: mo, d: d, weekday: dt.getUTCDay() };
  }
  // "2026-12-10" -> en "Thu, 10 Dec 2026" / bn "বৃহস্পতি, ১০ ডিসে ২০২৬".
  function formatDateLabel(lang, dateStr) {
    var p = validDateParts(dateStr);
    if (!p) return '';
    if (isBangla(lang)) return BN_WEEKDAYS[p.weekday] + ', ' + digits(p.d, 'bn') + ' ' + BN_MONTHS[p.mo - 1] + ' ' + digits(p.y, 'bn');
    return EN_WEEKDAYS[p.weekday] + ', ' + p.d + ' ' + EN_MONTHS[p.mo - 1] + ' ' + p.y;
  }
  function relativeDayLabel(lang, dateStr, scheduling, now) {
    if (!scheduling || typeof scheduling.daysUntil !== 'function') return '';
    var d = scheduling.daysUntil(dateStr, now);
    if (d == null) return '';
    if (d === 0) return t(lang, 'common.today');
    if (d === 1) return t(lang, 'common.tomorrow');
    if (d === -1) return t(lang, 'common.yesterday');
    if (d > 1) return t(lang, 'common.inDays', { n: d });
    return t(lang, 'common.daysAgo', { n: Math.abs(d) });
  }
  function dayLabel(lang, dateStr, scheduling, now) {
    var base = formatDateLabel(lang, dateStr);
    if (!base) return t(lang, 'common.dateToConfirm');
    if (!scheduling || typeof scheduling.daysUntil !== 'function') return base;
    var d = scheduling.daysUntil(dateStr, now);
    if (d === 0) return t(lang, 'common.today') + ' · ' + base;
    if (d === 1) return t(lang, 'common.tomorrow') + ' · ' + base;
    if (d === -1) return t(lang, 'common.yesterday') + ' · ' + base;
    return base;
  }
  // One-line schedule text in the active language. English keeps
  // the scheduling module's own wording (single source of truth);
  // Bangla rebuilds the line from the same parts.
  function scheduleLabel(lang, match, scheduling, now) {
    if (!isBangla(lang)) {
      return scheduling && typeof scheduling.scheduleLabel === 'function' ? scheduling.scheduleLabel(match, now) : '';
    }
    var date = scheduling && typeof scheduling.dateOf === 'function' ? scheduling.dateOf(match) : '';
    if (!date) return t('bn', 'common.dateToConfirm');
    var ft = scheduling && typeof scheduling.formatTime === 'function' ? scheduling.formatTime(match) : '';
    var parts = [dayLabel('bn', date, scheduling, now), ft ? digits(ft.replace('AM', 'সকাল').replace('PM', 'বিকাল'), 'bn') : t('bn', 'common.timeTbc')];
    if (match && match.venue) parts.push(String(match.venue).trim());
    return parts.filter(Boolean).join(' · ');
  }
  // Countdown wording from a scheduling.scheduleStatus() result.
  function countdownLabel(lang, status, match, scheduling) {
    var st = status || {};
    var ft = scheduling && typeof scheduling.formatTime === 'function' ? scheduling.formatTime(match) : '';
    var ftL = isBangla(lang) ? digits(String(ft).replace('AM', 'সকাল').replace('PM', 'বিকাল'), 'bn') : ft;
    switch (st.state) {
      case 'live': return t(lang, 'countdown.liveNow');
      case 'completed': return t(lang, 'countdown.completed');
      case 'tbc': return t(lang, 'countdown.dateToConfirm');
      case 'awaiting': return ftL && st.minutesUntil != null && st.days !== 0
        ? t(lang, 'countdown.awaitingWas', { time: ftL }) : t(lang, 'countdown.awaiting');
      case 'starting': return t(lang, 'countdown.startingSoon');
      case 'today': {
        if (st.minutesUntil == null) return t(lang, 'countdown.matchDay');
        var mins = Math.max(0, Math.round(st.minutesUntil));
        if (mins === 1) return t(lang, 'countdown.startsInMinute');
        if (mins < 60) return t(lang, 'countdown.startsInMinutes', { n: mins });
        var h = Math.floor(mins / 60), rem = mins % 60;
        return rem ? t(lang, 'countdown.startsInHm', { h: h, m: rem }) : t(lang, 'countdown.startsInH', { h: h });
      }
      case 'future': {
        if (st.days === 1) return ftL ? t(lang, 'countdown.tomorrowAt', { time: ftL }) : t(lang, 'countdown.tomorrow');
        return ftL ? t(lang, 'countdown.inDaysAt', { n: st.days, time: ftL }) : t(lang, 'countdown.inDays', { n: st.days });
      }
      default: return st.label || t(lang, 'countdown.dateToConfirm');
    }
  }
  // Hero countdown wording from a Hub.countdown() result.
  function hubCountdownLabel(lang, cd) {
    var c = cd || {};
    if (c.state === 'live') return t(lang, 'countdown.liveNow');
    if (c.state === 'completed') return t(lang, 'countdown.completed');
    if (c.state === 'none') return t(lang, 'countdown.dateToConfirm');
    if (c.state === 'awaiting') return t(lang, 'countdown.awaiting');
    if (c.state === 'today') return t(lang, 'countdown.matchDay');
    if (c.state === 'starting') return t(lang, 'countdown.startingSoon');
    if (c.hours != null) {
      if (c.days > 0) return t(lang, 'countdown.inDh', { d: c.days, h: c.hours });
      if (c.hours > 0) return t(lang, 'countdown.inHm', { h: c.hours, m: c.minutes });
      return t(lang, 'countdown.inM', { m: c.minutes });
    }
    if (c.days === 1) return t(lang, 'countdown.tomorrow');
    return t(lang, 'countdown.inDays', { n: c.days });
  }

  // Labels handed to the scorer pad so its buttons speak the same
  // language; data-runs/data-extra hooks are untouched.
  function padLabels(lang) {
    return {
      dotAria: t(lang, 'match.dotBall'),
      runAria: function (n) { return isBangla(lang) ? digits(n, 'bn') + ' রান' : n + (n === 1 ? ' run' : ' runs'); },
      boundaryFourAria: function (n) { return t(lang, 'match.boundaryFour', { n: n }); },
      boundarySixAria: function (n) { return t(lang, 'match.boundarySix', { n: n }); },
      runsGroup: t(lang, 'match.runsOffBat'),
      extrasGroup: t(lang, 'match.extras'),
      wicket: t(lang, 'match.wicket'),
      wicketAria: t(lang, 'match.wicketAria'),
      extras: {
        wide: { label: t(lang, 'match.wide'), aria: t(lang, 'match.wideAria') },
        noball: { label: t(lang, 'match.noball'), aria: t(lang, 'match.noballAria') },
        bye: { label: t(lang, 'match.bye'), aria: t(lang, 'match.byeAria') },
        legbye: { label: t(lang, 'match.legbye'), aria: t(lang, 'match.legbyeAria') },
        overthrow: { label: t(lang, 'match.overthrow'), aria: t(lang, 'match.overthrowAria') }
      },
      bigButtons: t(lang, 'match.bigButtons'),
      on: t(lang, 'match.on'),
      off: t(lang, 'match.off')
    };
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  // The header language switch: names the language it switches TO,
  // in that language, so a Bangla reader can always find their way.
  function toggleHTML(lang) {
    var l = normalizeLang(lang);
    return '<button class="btn-nav btn-lang" type="button" id="btn-lang-toggle" lang="' + (l === 'bn' ? 'en' : 'bn') +
      '" aria-label="' + esc(t(l, 'nav.switchLabel')) + '" title="' + esc(t(l, 'nav.switchLabel')) + '">' +
      esc(t(l, 'nav.switchTo')) + '</button>';
  }
  // Attributes the app stamps on <html> so screen readers and the
  // browser use the right language; direction stays LTR in both.
  function htmlAttrs(lang) {
    var l = normalizeLang(lang);
    return { lang: l === 'bn' ? 'bn' : 'en', dir: 'ltr', title: t(l, 'app.title') };
  }

  var api = {
    STORAGE_KEY: STORAGE_KEY, LANGS: LANGS.slice(), DEFAULT_LANG: DEFAULT_LANG,
    STRINGS: STRINGS, BN_DIGITS: BN_DIGITS.slice(),
    normalizeLang: normalizeLang, isBangla: isBangla, nextLang: nextLang, langName: langName,
    loadLang: loadLang, saveLang: saveLang, digits: digits,
    t: t, has: has, keys: keys, missingKeys: missingKeys, statusLabel: statusLabel,
    formatDateLabel: formatDateLabel, relativeDayLabel: relativeDayLabel, dayLabel: dayLabel,
    scheduleLabel: scheduleLabel, countdownLabel: countdownLabel, hubCountdownLabel: hubCountdownLabel,
    padLabels: padLabels, toggleHTML: toggleHTML, htmlAttrs: htmlAttrs
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.I18n = api;
})(typeof window !== 'undefined' ? window : this);
