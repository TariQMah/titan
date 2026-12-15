// Help center pack: Progression (part 1 of 2). See ./types for how to edit.
import type { HelpPackArticle } from "./types";

export const progression1Articles: HelpPackArticle[] = [
	{
		category: "progression",
		content: `Challenges are goals you complete while you play on a Titan server. They come in sets: you accept a set on the [Challenges](/challenges) page, play, and each challenge pays its own rewards when you finish it.

## Accepting a set

1. Sign in and open a set in the **Available** tab.
2. Choose **Accept challenge**. Every challenge in the set becomes active.
3. In game, type \`!challenges\` and choose **Force Sync** so the server loads your new challenges.
4. Play. Your progress shows on the website shortly after.

## Rules

- **Active limit:** you can have at most **60 challenges** active at once. This counts challenges, not sets, and only sets that have not expired.
- **Prerequisites:** some sets stay locked until you finish every challenge in one or more other sets.
- **Expiry:** time-limited sets show when they end. If one ends while you still have challenges in it, it moves to **Expired**.
- **Bonus rewards:** some sets pay extra when you finish all of their challenges, or a set number of them.

To make room under the limit, choose **Disable challenge** on a set you are not working on. Your progress is kept, and **Reaccept challenge** brings it back where you left off.

## Event codes

Moderators hand out event codes at events. Enter one in the **Events** tab to unlock that event's challenges. A code can need other sets done first, and can have a start time, an end time and a limited number of uses.

## Community challenge

When a community challenge is running, everyone works together towards one shared goal until **Wednesday 00:00 UTC**. If the goal is reached, every player who helped gets a **Legendary chest**. The Challenges page shows the goal, the progress and the top contributors.

## In game

Type \`!challenges\` (or \`!challenge\`, \`!cha\`) to force a sync, see the community challenge, and pin challenges. If a challenge does not track, force a sync first. The [LAW modules](/challenges/law-modules) page lists the trackers each challenge uses.

Related: [Challenges docs](https://titan.tf/docs/progression/challenges). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 121,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "progression-how-do-challenges-work",
		title: "How do challenges work?",
	},
	{
		category: "progression",
		content: `Contracts (also called jobs) are timed sets of tasks you take in game: finish every task before the time runs out, then claim the rewards. Rewards can be credits, XP, gems, battle pass XP, lucky coins or items.

## Kinds of contracts

| Kind | What it is |
| --- | --- |
| **Job** | The shared board. It restocks every day at 00:00 UTC, first come, first served. |
| **Side** | Small contracts with no fees. There is a daily limit (6 per UTC day by default). |
| **Class** | Ranked contracts, from S Class up to the 100 Year Quest. |

You can hold **one open contract at a time**, across all kinds. A contract has up to 10 tasks and its own time limit (3 days if staff did not set one).

## Taking and finishing a contract

1. When you play on a Titan server, open the ConTracker with \`!contracts\` (or \`!jobs\`).
2. Pick a contract to see its tasks, stars, rewards and time limit, then activate it.
3. When every task is done, claim the rewards in game or on the [Contracts](/contracts) page.

## Fees

Fees are paid in credits and grow with the contract's difficulty: × (1 + 0.1 × stars).

| Situation | Base fee |
| --- | --- |
| You drop it before the deadline | $0.001 for every second left |
| You drop it after the deadline | $150 |
| Still unfinished 2 days after the deadline | $15, and it closes as overdue |

A contract with every task done is never charged, even if you have not claimed it yet. Side contracts have no fees: an unfinished one simply expires. The [Contracts](/contracts) page shows the fee before you drop one.

## Class ranks

| Rank | Player level | Finished first | Time limit |
| --- | --- | --- | --- |
| S Class | 25 | 10 job contracts | 7 days |
| SS Class | 35 | 3 S Class | 10 days |
| SSS Class | 50 | 3 SS Class | 14 days |
| Grand Quest | 65 | 2 SSS Class | 30 days |
| 10 Year Quest | 80 | 1 Grand Quest | 60 days |
| 100 Year Quest | 100 | 1 10 Year Quest | 120 days |

These are the default values; staff can change them.

Related: [Contracts docs](https://titan.tf/docs/progression/contracts). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 122,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "progression-how-do-contracts-work",
		title: "How do contracts work?",
	},
	{
		category: "progression",
		content: `You earn XP by playing on a Titan server: every kill, assist, round, wave and minute played adds to your total, and boosts multiply it.

## Base XP

| Action | XP |
| --- | --- |
| Kill | 30 |
| Assist | 15 |
| Round won | 500 |
| Round completed | 300 |
| MvM wave completed | 200 |
| Tank destroyed | 50 |
| Giant killed | 15 |
| Mission completed | 2,000 |
| Time played | 85 every 5 minutes |

Quests, contracts, challenges and level chests pay extra XP on top.

## Boosts

Boosts add together. Two +200% boosts make +400%, so you earn 5 times the base XP.

| Boost | Bonus |
| --- | --- |
| Twilight hours, 00:00 to 08:59 in the server's time zone | +400% |
| Friday | +200% |
| Friday with "titan.tf" in your Steam name | another +200% |
| Daily raid server | +200% |
| Event with an XP bonus | +200% |
| Fewer than 5 human players (fewer than 3 on MvM) | +50% |
| Supercharge: time connected to one server | +125% at 30 min, up to +800% at 6 h |
| Region owner title | +15% |

Type \`!boosts\` in game to see which boosts are active for you right now.

## Things that lower or skip XP

- **AFK:** after 60 seconds idle you keep only 20% of your XP and earn no gems. Killing an AFK player gives no XP.
- XP vials and supply faucets are never boosted.
- Rewards you claim on the website pay their base XP without boosts.

Related: [Levels and XP table](/help/article/31), [Daily raids](/raids), [Levels and boosts docs](https://titan.tf/docs/getting-started/levels). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: true,
		legacy: false,
		number: 123,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "progression-how-do-i-earn-xp",
		title: "How do I earn XP?",
	},
	{
		category: "progression",
		content: `The [Leaderboards](/leaderboards) page ranks players on several boards, one per tab. On the main board your score is your total XP, and the boards refresh at most every 5 minutes.

## The boards

| Tab | What it ranks |
| --- | --- |
| [Overall](/leaderboards) | The top 25 players by total XP |
| [Seasons](/leaderboards/seasons) | The top 100 of the month by season XP |
| [Activity](/leaderboards/activity) | Players by activity score from posts, comments, likes and forum threads |
| [Arcade](/leaderboards/arcade) | The top 25 players, with their coinflip, jackpot, safe and lottery records |
| [Countries](/leaderboards/countries) | Every country, with its players' stats added up |
| [Dodgeball League](/leaderboards/dodgeball) | Dodgeball skill ratings and top rocket speeds |
| [Couples](/couples) | The couples board |

Use the scope buttons to switch a board between **Global**, your region or a single country. Click a column header to sort a table.

## Activity score

Your activity score counts what you do on the [Activity](/activity) feed and the [Forum](/forum). A few examples:

| Action | Points |
| --- | --- |
| Forum thread | 20 |
| Activity post | 10 |
| Like received on a post | 5 |
| Like given on a post | 2 |
| Activity comment or forum comment | 1 |

Deleted posts, threads and comments do not count.

## In game

When you play on a Titan server, you can check the rankings in chat:

- \`!rank\` posts your level, XP and place among all players.
- \`!nrank\` posts your place among players from your country.
- \`!top\` (or \`!leaderboards\`) opens the overall board.
- \`!ntop\` opens the country board. Pick a country to see its top players.

\`!rank\` and \`!nrank\` can be used once every 5 seconds.

Related: [Leaderboards docs](https://titan.tf/docs/progression/leaderboards), [Titles](/titles). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 124,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "progression-how-do-leaderboards-work",
		title: "How do the leaderboards work?",
	},
	{
		category: "progression",
		content: `Quests are small goals you receive while you play on a Titan server. You can hold up to 5 at a time, and each one pays XP and gems when you finish it.

## Getting quests

- You can have up to **5** quests at once.
- While you have fewer than 5, a new quest arrives every **3 hours**, with a **NEW QUEST!** message in game.
- The server completes a quest for you as soon as you reach its goal, and announces it in chat.

## Rewards

| Quest | Reward |
| --- | --- |
| Normal | 2,000 XP and 100 gems |
| Marked **(HARD)** | 4,000 XP and 200 gems |

While a [battle pass](/battlepass) campaign is running, a quest pays 250 XP plus battle pass XP instead. XP boosts apply to the XP part.

## The quests menu

Type \`!quests\` (or \`!q\`, \`!quest\`) in game to see your quests, their progress and when the next one arrives. Pick a quest to:

- **Pin** or unpin it. Pinned quests are listed first.
- **Replace** it with a new quest. You can replace one quest every **6 hours**. A **Quest Alter** resets that wait.
- **Report** it if it is broken, too hard or too easy.

## Reporting a quest

1. Open \`!quests\`, pick the quest and choose **Report Quest**.
2. Type \`!rq <message>\` to describe the problem, or \`!cqr\` to cancel.

## On the website

- Your current quests are on the [Contracts](/contracts) page, where you can also pin them.
- The [Quest pool](/quests) page lists every quest in the game, the disabled ones, and the most reported ones.

Related: [Quests docs](https://titan.tf/docs/progression/quests), [Battle pass](/battlepass). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 125,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "progression-how-do-quests-work",
		title: "How do quests work?",
	},
	{
		category: "progression",
		content: `A season is a monthly XP race: it runs for one calendar month in UTC, everyone starts at season level 1, and the top players and level milestones earn profile badges when it ends.

## Season XP

Every bit of XP you earn also counts as **season XP**, after boosts. That includes kills, rounds, time played, quests, missions, contracts and challenges. Battle pass XP does not count.

Season XP is only a score. It never pays credits or gems, and it starts again at 0 each season. Your account level is not affected.

## Season levels

Each season level costs 250 XP more than the one before, and there is no cap:

| Season level | Total season XP |
| --- | --- |
| 2 | 1,000 |
| 3 | 2,250 |
| 5 | 5,500 |
| 15 | 36,750 |
| 30 | 130,500 |
| 50 | 343,000 |

## Season badges

About 10 minutes after a season ends, the standings are frozen and badges are added to your profile. You get your best placement and your highest level milestone:

| Badge | For |
| --- | --- |
| Top 1 | First place |
| Top 10 | Places 2 to 10 |
| Top 100 | Places 11 to 100 |
| Level 5, 15, 30 or 50 | Reaching that season level (you keep the highest) |

Badges are the only season reward. Players with the same season XP share a place.

## Where to see it

The [Seasons leaderboard](/leaderboards/seasons) shows the top 100 of a running season, for everyone or for one country. When you are signed in you also see your own level and rank. Pick a past season to see its final standings. If the page says no season is running, there is nothing to earn there at the moment.

Related: [Seasons docs](https://titan.tf/docs/progression/seasons), [Leaderboards](/leaderboards). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 126,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "progression-how-do-seasons-work",
		title: "How do seasons work?",
	},
	{
		category: "progression",
		content: `The battle pass is a free reward track that runs as campaigns: while a campaign is running, you level it up with battle pass XP and unlock items as you go. There is nothing to buy, and every player takes part.

## How you level up

1. Complete quests and contracts. Their rewards can include **battle pass XP**.
2. Every **100 battle pass XP** completes one level.
3. When you reach a level with rewards, its items go straight to your [inventory](/inventory), and the server announces it in chat.

Only a campaign that is running right now gains progress. The last level is the highest level on that campaign's reward track. A campaign without a reward track goes up to level 101.

## On the website

The [Battle pass](/battlepass) page lists every campaign, newest first, with its dates and whether it is **Active** or **Ended**. Pick a campaign to see its full reward track level by level. When you are signed in, the levels you have reached are highlighted.

If every campaign on the page shows **Ended**, no battle pass is running at the moment. While none is running, quests pay their full normal XP.

## In game

Type \`!battlepass\` to see the running campaign, the time left, your level, your XP towards the next level and the reward track.

## Good to know

- Battle pass XP is its own track. It does not raise your account level or your season level.
- While a campaign is running, a quest pays less normal XP and adds battle pass XP instead.

Related: [Battle pass docs](https://titan.tf/docs/progression/battle-pass), [Contracts and quests](/contracts). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 127,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "progression-how-does-the-battle-pass-work",
		title: "How does the battle pass work?",
	},
	{
		category: "progression",
		content: `Your level comes straight from your total XP: the first 25 levels cost 1,000 XP each, and every level after 25 costs 20,000 XP. There is no level cap.

## How the level is worked out

- **Up to 25,000 XP:** your level is your XP divided by 1,000, rounded down. Everyone is at least level 1, so level 1 runs from 0 to 1,999 XP.
- **Above 25,000 XP:** your level is 25, plus 1 for every full 20,000 XP above 25,000.

## Key levels

| Level | Total XP needed |
| --- | --- |
| 1 | 0 |
| 2 | 2,000 |
| 5 | 5,000 |
| 10 | 10,000 |
| 20 | 20,000 |
| 25 | 25,000 |
| 26 | 45,000 |
| 30 | 125,000 |
| 50 | 525,000 |
| 100 | 1,525,000 |
| 105 | 1,625,000 |

To find any other level above 25, use: **total XP = 25,000 + (level minus 25) × 20,000**. For example, level 40 needs 25,000 + 15 × 20,000 = 325,000 XP.

## Good to know

- Each new level gives you credits and a chest. The chest is rarer on levels ending in 0, and most 100th levels (200, 300 and so on) give a Legendary one.
- Season levels are a separate, monthly track with their own XP curve. They do not change your account level.

Related: [What is the progression system?](/help/article/23), [Levels and boosts docs](https://titan.tf/docs/getting-started/levels), [Seasons leaderboard](/leaderboards/seasons). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: true,
		legacy: true,
		number: 31,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "progression-levels-and-xp-table",
		title: "Levels and XP table",
	},
	{
		category: "progression",
		content: `Dailies are small website tasks that pay gems. Each one can be collected once, then resets 24 hours after you collect it. You can see them all on the [Dailies](/dailies) page.

## The daily tasks

| Task | Reward |
| --- | --- |
| Visit the website | 10 gems |
| Create a forum thread | 20 gems |
| Comment on a post | 3 gems |
| Comment on a forum thread | 3 gems |
| React to a forum thread | 2 gems |
| Like a post | 1 gem |
| Make a post | Streak reward (see below) |

Only the visit task has a **Claim** button. The others pay out on their own when you do them on the [Activity](/activity) feed or the [Forum](/forum).

## The post streak

Your daily post pays 10 gems for each day of your streak, counted before that post, and then moves the streak up one day. After day 7 the streak starts again at day 1.

- Your very first post pays nothing, because your streak starts at 0.
- After that, a full 7 day cycle pays 10, 20, 30 and so on up to 70 gems.
- Missing a day does not reset your streak.

## Weekly playtime

The **Weekly playtime** section shows rewards for the hours you play on Titan servers in a week. These rewards are collected in game, not on the website, and reset every Monday.

Related: [Dailies docs](https://titan.tf/docs/progression/dailies), [What is the progression system?](/help/article/23). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 128,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "progression-what-are-dailies",
		title: "What are dailies and how do I collect them?",
	},
	{
		category: "progression",
		content: `Team missions are goals that start during a match on a Titan server: the first team to reach the goal wins, and every player on that team gets 3,500 XP (before boosts) and a random item.

## When a mission starts

- At least **6 players** must be connected to the server.
- A mission lasts at most **25 minutes**.
- A server rewards at most **one mission every 30 minutes**.

While a mission runs, its goal and progress show in the right panel and the centre panel of your screen.

## Kinds of missions

- **Single objective:** one goal, for example "Get kills". The first team to reach it wins.
- **Scoring:** two or three objectives. Each one you complete adds points to your team's score, and the first team to reach the target score wins.

## How the goal is set

Goals follow the number of players on RED and BLU. Bots, spectators and SourceTV do not count.

- Each goal is tuned for **12 players**. With fewer players it gets smaller, down to half at 6 players. With more it gets bigger, up to double at 24 players.
- A scoring mission plays to **10 points per player**, so 120 points with 12 players.
- Every **30 seconds** the goal is checked again. If more players joined, the goal goes up. Players leaving never lower it.

The mission panel always shows the goal and the player count it is based on, for example "Goal 75 (18 players)".

## Good to know

- Mission XP gets your normal XP boosts, so twilight hours or a daily raid server make a win worth more.
- Mission XP also counts toward your season XP.

Related: [Missions docs](https://titan.tf/docs/progression/missions), [Boosts docs](https://titan.tf/docs/getting-started/levels). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 129,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "progression-what-are-team-missions",
		title: "What are team missions?",
	},
];
