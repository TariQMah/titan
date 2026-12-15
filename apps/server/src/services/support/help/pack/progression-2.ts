// Help center pack: Progression (part 2 of 2). See ./types for how to edit.
import type { HelpPackArticle } from "./types";

export const progression2Articles: HelpPackArticle[] = [
	{
		category: "progression",
		content: `A title is a tag that one player holds for a day or a week, for being the best at something. It shows beside your name on the website and in game chat, then moves on to the next winner.

## Daily titles

Each daily title goes to the player who did the most of something the day before (UTC), and is held for one UTC day. You also need to reach the minimum to win.

| Title | How to win | Minimum |
| --- | --- | --- |
| Gift Giver | Gift Titan Plus, gift cards or a shopping cart to the most different players | 3 players |
| Fast Learner | Earn the most XP in game (XP packs and the collection book do not count) | 5,000 XP |
| Clock Puncher | Play the longest on a team (AFK and spectating do not count) | 2 hours |
| Contract Killer | Complete the most contracts | 3 contracts |
| Task Master | Complete the most challenges | 3 challenges |
| Arms Dealer | Sell on the market to the most different buyers | 3 buyers |
| Coin Shark | Win coinflips against the most different players | 3 players |
| Crowd Pleaser | Get likes on your activity posts from the most different players | 5 players |
| Helping Hand | Get likes on your forum replies from the most different players | 3 players |

## Region owner

Each week (Monday to Monday, UTC), every player region gets an owner: the player from that region who earned the most XP in game the week before, with at least **5 hours** played on a team.

The regions are SEA, EU, NA, SA, OCE, Asia and MEA. The region owner is the only title with a benefit: **+15% XP** in game while you hold it.

## Where to see titles

The [Titles](/titles) page shows who holds each title right now. If you hold several, the highest one shows beside your name and the rest are in its tooltip.

Related: [Titles docs](https://titan.tf/docs/community/titles), [Leaderboards](/leaderboards). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 130,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "progression-what-are-titles",
		title: "What are titles and how do I win one?",
	},
	{
		category: "progression",
		content: `Every time you reach a new level, you get between $1.00 and $50.00 in credits (picked at random) and a chest. The chest's rarity depends on the level you reach.

## Which chest you get

The chest is decided by the last two digits of your new level:

| Level ends in | Chest | Examples |
| --- | --- | --- |
| 00 | Legendary | 200, 300, 1000 |
| 50 | Epic | 50, 150, 1050 |
| 10, 20, 30, 40, 60, 70, 80 or 90 | Rare | 10, 30, 120 |
| Any other even number | Uncommon | 2, 14, 36 |
| An odd number | Common | 3, 17, 41 |

One exception: level 100, and levels 1100, 2100 and so on, give an Uncommon chest, not a Legendary one.

The credits go to your balance and the chest goes to your [inventory](/inventory).

## Birthday month bonus

If you level up during August (in the server's local time), you also get an **Epic Mystery Box**. August is Titan's birthday month.

## Good to know

- Level 1 is where everyone starts, so it pays nothing.
- Levels have no cap, so the rewards keep coming.
- Level rewards come from your account level, not your season level.

Related: [Levels and XP table](/help/article/31), [What is the progression system?](/help/article/23). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 131,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "progression-what-do-i-get-when-i-level-up",
		title: "What do I get when I level up?",
	},
	{
		category: "progression",
		content: `The progression system is how your account grows on Titan: you earn XP by playing, XP raises your level, and every new level pays a reward. On top of that there are tasks and goals that pay extra XP, gems, credits and items.

## The core loop

1. When you play on a Titan server, you earn XP for kills, assists, rounds, waves and time played.
2. Boosts such as twilight hours, Fridays and the daily raid multiply that XP.
3. Each new level gives you credits and a chest. There is no level cap.

## Ways to progress

| Feature | What it is | Where |
| --- | --- | --- |
| Quests | Up to 5 in-game tasks at a time | [Contracts](/contracts), \`!quests\` |
| Contracts | Job, side and ranked class contracts | [Contracts](/contracts), \`!contracts\` |
| Challenges | Goal sets, plus a weekly community challenge | [Challenges](/challenges) |
| Dailies | Small website tasks that pay gems | [Dailies](/dailies) |
| Missions | Team goals during a match | In game |
| Battle pass | A free reward track for each campaign | [Battle pass](/battlepass) |
| Seasons | A monthly XP race with its own levels and badges | [Seasons](/leaderboards/seasons) |
| Titles | Daily and weekly titles for the top player | [Titles](/titles) |
| Leaderboards | Rankings by XP, activity, country and more | [Leaderboards](/leaderboards) |

Your level and XP are shown on your profile. Type \`!boosts\` in game to see which XP boosts are active for you.

Related: [Levels and XP table](/help/article/31), [Levels and boosts docs](https://titan.tf/docs/getting-started/levels), [Progression docs](https://titan.tf/docs/progression). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: true,
		number: 23,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "progression-what-is-the-progression-system",
		title: "What is the progression system?",
	},
];
