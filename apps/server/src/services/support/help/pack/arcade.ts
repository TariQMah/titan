// Help center pack: Arcade. See ./types for how to edit.
import type { HelpPackArticle } from "./types";

export const arcadeArticles: HelpPackArticle[] = [
	{
		category: "arcade",
		content: `A coinflip is a 50/50 game between two players, played with items. The winner takes every item in the pot, minus a small house cut that goes to the lottery. Play on the [Coinflips](/arcade/coinflips) page.

## Creating a coinflip

1. Open [Coinflips](/arcade/coinflips) and pick items from your inventory as your wager. The total value shows as you pick.
2. Press **Create as Red** or **Create as Blue** to choose your side.
3. Your items leave your inventory and your coinflip appears in the lobby.

## Joining a coinflip

1. Pick an open coinflip in the lobby.
2. Choose items worth within **±3%** of the host's wager. For a $100.00 wager, that is $97.00 to $103.00.
3. Press **Deposit & flip**. You take the other side and the coin flips at once.

| Rule | Value |
| --- | --- |
| Items per side | 1 to 100 |
| Wager value | More than $0 |
| Players | The host and one challenger |
| Item values | The item's shop price at the time you deposit |

You can't join your own coinflip. Favourited items can't be used.

## Cancelling

Until someone joins, the host can press **Cancel & return items** on the coinflip's page. If nobody joins within **7 days**, it is cancelled for you and the items go back to your inventory. Once a challenger joins, it can't be cancelled.

## Winning

The winner gets the items from both sides in their inventory. If one item in the pot is worth 10% of the pot or less, the most valuable such item is taken as the house cut and added to the lottery prize. Both players get a notification with the result.

## Checking it was fair

The winning side is fixed when the coinflip is created. Its hash shows on the coinflip's page before anyone joins. After the flip, you can check it on the [verify page](/arcade/coinflips/fair). Past flips are in the [history](/arcade/coinflips/history).

Related: [Super Jackpot](/arcade/jackpot), [House cut docs](https://titan.tf/docs/casino), [Coinflips docs](https://titan.tf/docs/casino/coinflips). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 158,
		revised: "2026-12-09T14:14:00.000Z",
		slug: "arcade-coinflips",
		title: "How do coinflips work?",
	},
	{
		category: "arcade",
		content: `Lucky coins are a free currency you earn by playing on Titan servers. You spend them on lottery tickets, Break the Safe guesses and Towers. They reset to 0 after every lottery draw, so spend them each week.

## How to earn them

When you play on a Titan server, you get:

- **1 lucky coin for every minute** of active play. Time spent AFK earns nothing.
- **1 lucky coin for every round you win.**
- **Sometimes 1 lucky coin instead of gems** when you pick up a gem drop.

On **Mondays** you earn double. Monday follows the local time of the server's region.

There is no cap on how many you can hold. Your balance shows in the site header, and [Gems history](/gems/history) lists what you earned.

## What they are for

| Game | Cost |
| --- | --- |
| [Lottery](/arcade/lottery) | 1 lucky coin per ticket |
| [Break the Safe](/arcade/breakthesafe) | 5 lucky coins per guess |
| Towers (in-game casino) | 15 lucky coins per attempt, plus your credit stake |

Lucky coins can't be added to trade offers. Only items, credits and gems can.

## The weekly reset

When the lottery is drawn, **everyone's lucky coins reset to 0**. Coins you didn't spend are gone. The [lottery](/arcade/lottery) page shows a countdown to the next draw, so check it and use your coins before then.

Related: [Lottery](/arcade/lottery), [Break the Safe](/arcade/breakthesafe), [Economy docs](https://titan.tf/docs/economy). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 159,
		revised: "2026-12-09T14:14:00.000Z",
		slug: "arcade-lucky-coins",
		title: "What are lucky coins and how do I get them?",
	},
	{
		category: "arcade",
		content: `The [Arcade](/arcade) is where you play games on titan.tf with lucky coins, items or nothing at all. Every game that picks a winner is provably fair, so you can check the result yourself.

## The games

| Game | What you play with | In short |
| --- | --- | --- |
| [Lottery](/arcade/lottery) | Lucky coins | Weekly draw. One lucky coin per ticket |
| [Break the Safe](/arcade/breakthesafe) | Lucky coins | Guess the 4-digit code for 5 lucky coins |
| [Coinflips](/arcade/coinflips) | Items | 1v1 flips within ±3% of the host's wager |
| [Super Jackpot](/arcade/jackpot) | Items | Pool items. Your share of the pot is your chance |
| [Giveaways](/arcade/giveaways) | Free to join | Host or join item giveaways |
| [Chests](/arcade/chests) | Your chests | Open chests from your inventory |
| [Titan Farm](/arcade/farm) | Drips from playing | Grow crops and harvest them for credits and XP |
| [The Climb](/arcade/climb) | Nothing | A daily tower to climb for a high score |

When you play on a Titan server, there are more games in chat, such as coin bets and Towers. Type \`!casino\` in game to see them.

## Lucky coins

You earn lucky coins by playing on Titan servers. The lottery and Break the Safe use them, not credits or items. Your balance is in the site header.

## Items in games

Coinflips, the Super Jackpot and giveaways take items straight from your inventory. While a game holds an item, you can't trade, sell or use it. Favourited items are never offered, so favourite anything you want to keep out of games.

## Leaderboard

The arcade page shows the top players by score with their coinflip wins and losses, jackpot wins, safes opened and lotteries won. See the full [arcade leaderboard](/leaderboards/arcade).

Related: [Arcade docs](https://titan.tf/docs/casino), [Provably fair](https://titan.tf/docs/casino/provably-fair). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: true,
		legacy: false,
		number: 160,
		revised: "2026-12-09T14:14:00.000Z",
		slug: "arcade-overview",
		title: "What is the Titan arcade?",
	},
];
