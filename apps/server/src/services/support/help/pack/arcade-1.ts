// Help center pack: Arcade (part 1 of 2). See ./types for how to edit.
import type { HelpPackArticle } from "./types";

export const arcade1Articles: HelpPackArticle[] = [
	{
		category: "arcade",
		content: `Break the Safe is a race to guess a safe's 4-digit code. Each guess costs 5 lucky coins, and the first player to guess right wins the whole pot as credits. Play on the [Break the Safe](/arcade/breakthesafe) page.

## How to play

1. Open [Break the Safe](/arcade/breakthesafe) while signed in.
2. Type a code into the **Keypad** and press **Try code**, or click a code in the grid. Use the **0xxx** to **9xxx** buttons to move through the grid.
3. If the code is right, the pot is yours. If not, try another.

Codes already tried by anyone are crossed out and can't be tried again. The page shows what share of all codes has been tried, so each wrong guess makes the next one more likely to win.

## The rules

| Rule | Value |
| --- | --- |
| Cost per guess | 5 lucky coins |
| Codes | 0000 to 9999, each tried once per safe |
| Starting pot | $1,000 in credits |
| Each wrong guess | Adds $3 to the pot |
| Every hour | The pot grows by a random amount from $50 to $100 |

## Winning

The player who enters the right code gets the whole pot as credits. The win is announced on the game servers and in the activity feed, and a new safe appears.

## When the safe explodes

The safe explodes when the hourly growth takes the pot to $50,000, or when a wrong code is tried while the pot is at $49,995 or more. Nobody wins. A new safe appears with a $1,000 pot.

## Checking it was fair

The code is fixed when the safe appears. Its hash and public seed show under **Round integrity** from the start. After the safe is opened or explodes, check it on the [verify page](/arcade/breakthesafe/fair). Past safes are in the [history](/arcade/breakthesafe/history).

Related: [Lottery](/arcade/lottery), [Break the Safe docs](https://titan.tf/docs/casino/break-the-safe). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 162,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "arcade-break-the-safe",
		title: "How does Break the Safe work?",
	},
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
		number: 163,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "arcade-coinflips",
		title: "How do coinflips work?",
	},
	{
		category: "arcade",
		content: `Giveaways let players give items away to the community, and entering is free. One random entrant wins every item in the giveaway. Find them on the [Giveaways](/arcade/giveaways) page.

## Entering a giveaway

1. Open [Giveaways](/arcade/giveaways) while signed in and pick one under **Active giveaways**.
2. Press **Join**.

You can enter each giveaway once, and you can't enter your own. There is no level or account requirement.

## Hosting a giveaway

1. On [Giveaways](/arcade/giveaways), press **New giveaway**.
2. Fill in the form and pick the items to give away.
3. Press **Create**. Your items leave your inventory and the giveaway is posted to the activity feed.

| Field | Options |
| --- | --- |
| Items | 1 to 100 from your inventory. Favourited items are not offered |
| Title | Required, up to 120 characters |
| Message | Optional, up to 5,000 characters, Markdown supported |
| Maximum entries | Any number, or 0 for no limit |
| Length | 1 minute up to 4 months |

## How it ends

| What happens | Result |
| --- | --- |
| The entry limit is reached | It ends at once and a winner is drawn |
| The time runs out | A winner is drawn from everyone who entered |
| Nobody entered | The items go back to the host's inventory |

The winner gets every item in their inventory and a notification. There is no house cut on giveaways.

## Checking it was fair

Each giveaway page has a **Provably fair** card with the hash and client seed. Once the giveaway ends, the server seed is shown too, and the card confirms the seed matches the hash. The winner is drawn from the entries in the order people joined.

Related: [Provably fair docs](https://titan.tf/docs/casino/provably-fair), [Giveaways docs](https://titan.tf/docs/casino/giveaways). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 164,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "arcade-giveaways",
		title: "How do giveaways work?",
	},
	{
		category: "arcade",
		content: `Only coinflips and the Super Jackpot take a house cut. It is at most one item, worth up to 10% of the pot, and it goes into the lottery prize. No website game charges any other fee.

## How the cut works

When a coinflip or Super Jackpot round ends:

1. Titan works out 10% of the total pot value.
2. It picks the single most valuable item in the pot worth no more than that amount.
3. That item goes into the current [lottery](/arcade/lottery) prize pot. Every other item goes to the winner.

If no item is cheap enough, no cut is taken and the winner gets everything.

**Example:** a pot holds items worth $60, $30, $8 and $2, so the total is $100 and 10% is $10. The most valuable item worth $10 or less is the $8 item, so it goes to the lottery. The winner gets $92 in items.

## Games with no cut

| Game | Cut |
| --- | --- |
| [Lottery](/arcade/lottery) | None. The winner gets the whole pot |
| [Break the Safe](/arcade/breakthesafe) | None. The winner gets the whole pot as credits |
| [Giveaways](/arcade/giveaways) | None. The winner gets every item |
| [Titan Farm](/arcade/farm) and [The Climb](/arcade/climb) | Nothing is staked |

## In-game casino

When you play on a Titan server, the in-game jackpot pays the whole pot to the winner, and coin bets and rock-paper-scissors pay the winner both stakes. No cut is taken.

## The cut goes back to players

The house cut is not kept by Titan. Every item taken goes into the lottery pot, and one lottery ticket holder wins it.

Related: [Coinflips](/arcade/coinflips), [Super Jackpot](/arcade/jackpot), [Arcade docs](https://titan.tf/docs/casino). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 165,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "arcade-house-cut",
		title: "Does the arcade take a fee or house cut?",
	},
	{
		category: "arcade",
		content: `When you play on a Titan server, you can play casino games in chat with your credits. Type \`!casino\` to open the menu, or use the commands below.

## The games

| Game | Command | Stake |
| --- | --- | --- |
| Jackpot | \`!jackpot <amount>\` (or \`!deposit\`, \`!jp\`) | $0.10 to $5,000 |
| Coinflip duel | \`!coinbet <amount>\` | $0 to $100,000 |
| Rock, paper, scissors duel | \`!rpsbet <amount>\` | $0 to $100,000 |
| Towers | \`!towers <amount>\` | $0.10 to $100, plus 15 lucky coins per attempt |
| Bounties | \`!bounty\`, then \`!setbounty <amount>\` | $0.10 to $100,000 |

## Jackpot

You can join a round once, and it holds up to 32 players. A second deposit starts a 15-second countdown, and each new deposit restarts it. Your chance is your share of the pot, and the winner takes it all.

## Duels

Pick an opponent on the server with enough credits. They have 30 seconds to accept. The winner gets both stakes, and a rock, paper, scissors draw returns them. \`!coinflip\` (or \`!flip\`) and \`!rps\` are free practice modes.

## Towers

Pick a difficulty, then a staircase on each row. Each row you clear raises your multiplier, and you can claim at any time. Hitting a bomb loses your stake.

| Difficulty | Staircases per row | Bombs per row | Multiplier |
| --- | --- | --- | --- |
| Easy | 3 | 1 | x1.2 to x3.0 |
| Medium | 2 | 1 | x1.3 to x4.0 |
| Hard | 3 | 2 | x1.4 to x5.0 |

## Bounties

\`!bounty\` lists open bounties. The next player to kill the target collects every bounty on them.

## Limits and refunds

- You can lose at most $10,000 in duels and bounties per UTC day.
- The same two players can play at most 20 duels a day.
- On a map change, open jackpot deposits, unfinished Towers stakes and open duel challenges are refunded.
- When you leave the server, your unfinished Towers stake is refunded and your open duel challenges are cancelled.
- If a server crashes, a stake still held 2 hours after its last action is refunded.
- Towers lucky coins are never refunded.

In-game seeds are not shown, so you can't verify these results yourself.

Related: [Arcade](/arcade), [In-game casino docs](https://titan.tf/docs/casino/in-game). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 166,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "arcade-in-game-casino",
		title: "How does the in-game casino work?",
	},
	{
		category: "arcade",
		content: `When you put items into a game, they leave your inventory and are held by that game until it ends. They are safe, and they either come back to you or go to the winner.

## What holds items

| Where | When the items leave |
| --- | --- |
| [Coinflips](/arcade/coinflips) | When you create or join a coinflip |
| [Super Jackpot](/arcade/jackpot) | When you join a round |
| [Giveaways](/arcade/giveaways) | When you create a giveaway |
| [Lottery](/arcade/lottery) | When you press **Contribute** |
| [Mystery boxes](/market) | When you put a box up for sale |

At the top of your [inventory](/inventory), the count shows how many of your items are **in games**.

## While an item is held

- You can't trade, list, equip, use, sell or delete it.
- If it was the last copy you had equipped, it is taken out of your loadout.
- Favourited items can't be put into a game at all. Unfavourite an item first if you really want to play it.

## Getting items back

| What happens | Where your items go |
| --- | --- |
| You cancel your coinflip before anyone joins | Back to your inventory |
| Nobody joins your coinflip within 7 days | Back to your inventory |
| Nobody else joins your jackpot round within 24 hours | Back to your inventory |
| Nobody enters your giveaway | Back to your inventory |
| You **Withdraw** an unsold mystery box | Back to your inventory |
| You win | The pot goes straight to your inventory |
| You lose, or your giveaway or box finds a new owner | To the winner or buyer |

Lottery contributions are part of the prize and don't come back. If nobody buys a ticket, they carry over to the next lottery.

When you win a coinflip or the Super Jackpot, one item may be kept as the [house cut](https://titan.tf/docs/casino) for the lottery.

Related: [Arcade](/arcade), [Inventory](/inventory). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 167,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "arcade-items-in-games",
		title: "Where are my items while they are in a game?",
	},
	{
		category: "arcade",
		content: `The Super Jackpot is a shared pot of items. Everyone deposits items, one player wins the whole pot, and the more value you put in, the bigger your chance. Play on the [Super Jackpot](/arcade/jackpot) page.

## Joining a round

1. Open [Super Jackpot](/arcade/jackpot).
2. Pick 1 to 50 items from your inventory. Only items with a shop price can go in, and favourited items are never offered.
3. Press **Join jackpot**. Your items leave your inventory until the round ends.

You can deposit once per round.

## Your chance

Your chance is your deposit value divided by the total pot value. A $10 deposit in a $100 pot is a 10% chance. Behind the scenes, every $0.01 of value is one ticket. Item values are their shop price when you deposit.

## When the round is drawn

| What happens | Result |
| --- | --- |
| A second player deposits | The draw is set for the next half-hour mark (:00 or :30) plus one minute. A countdown shows on the page |
| The pot reaches 500 items | The round is drawn at once |
| Nobody else joins within 24 hours | The round is cancelled and your items go back to your inventory |

## Winning

The winner gets every item in the pot, minus the house cut. If an item in the pot is worth 10% of the pot or less, the most valuable such item goes to the lottery prize. If no item qualifies, nothing is taken. Everyone in the round is told who won, and a new round starts at once.

## Checking it was fair

Each round's hash shows before the draw. After the round, paste the hash into the [verify page](/arcade/jackpot/fair) to check the result. Past rounds, with every player's items, are in the [history](/arcade/jackpot/history).

Related: [Coinflips](/arcade/coinflips), [Jackpot docs](https://titan.tf/docs/casino/jackpot). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 168,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "arcade-jackpot",
		title: "How does the Super Jackpot work?",
	},
	{
		category: "arcade",
		content: `The [arcade leaderboard](/leaderboards/arcade) shows the arcade records of the 25 players with the highest player score. It is ordered by coinflip wins, most first.

## What it shows

| Column | What it counts |
| --- | --- |
| Coinflip wins | Finished coinflips the player won |
| Coinflip losses | Finished coinflips the player lost |
| Jackpot wins | Super Jackpot rounds won |
| Safes opened | Break the Safe safes the player cracked |
| Lotteries won | Lotteries won |

Only finished coinflips count. Open coinflips that nobody has joined yet don't count as losses.

## Who is on it

The board takes the top 25 players by score first, then shows their arcade records. So a player with many coinflip wins but a lower score may not appear. Playing more arcade games does not by itself put you on the board.

## Regions and countries

Use the bar at the top to narrow the board:

- **Global** shows everyone.
- A region button, such as **Europe** or **North America**, shows players from that region. Only regions with players get a button.
- The country picker shows players from one country.

Your region and country come from the country on your profile.

## On the arcade page

The [Arcade](/arcade) page shows the same table under **Arcade leaderboards**. Press **All leaderboards** to see every [leaderboard](/leaderboards).

Related: [Coinflips](/arcade/coinflips), [Super Jackpot](/arcade/jackpot). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 169,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "arcade-leaderboard",
		title: "How does the arcade leaderboard work?",
	},
	{
		category: "arcade",
		content: `The lottery is a weekly draw for a pot of items. You buy tickets with lucky coins, 1 lucky coin per ticket, and one ticket wins the whole pot. Play on the [Lottery](/arcade/lottery) page.

## Buying tickets

1. Open [Lottery](/arcade/lottery). The page shows the pot, the number of tickets sold and a countdown to the draw.
2. Click a ticket number to buy it, or use **Auto buy** to buy many tickets in a row from a starting number. Numbers already taken are skipped and not charged.

| Rule | Value |
| --- | --- |
| Price | 1 lucky coin per ticket |
| Ticket numbers | 8 digits. Each number belongs to one player per lottery |
| Per purchase | Up to 10,000 tickets. Buy again for more |

Your chance is your tickets divided by all tickets sold. Every ticket is an equal entry.

## The prize pot

The pot is made of items. It grows from:

- the house cut of every coinflip and Super Jackpot round, and
- items players give with **Contribute**.

Contributing is a gift to the winner. It does not raise your chance. Only tickets count.

## The draw

The lottery is drawn once a week. The lottery page shows the exact draw time and a countdown.

- **Someone wins:** every item in the pot goes to the winner's inventory, and they get a notification.
- **No tickets were sold:** the pot carries over to the next lottery.

A new lottery starts right after the draw.

## Lucky coins reset after the draw

When the lottery is drawn, **everyone's lucky coins reset to 0**. Spend them on tickets or [Break the Safe](/arcade/breakthesafe) before the countdown ends.

## Checking it was fair

Each lottery has a server seed hash, shown before the draw. After the draw, check it on the [verify page](/arcade/lottery/fair). Past lotteries, with their winners and pots, are in the [history](/arcade/lottery/history).

Related: [Break the Safe](/arcade/breakthesafe), [Gems history](/gems/history), [Lottery docs](https://titan.tf/docs/casino/lottery). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 170,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "arcade-lottery",
		title: "How does the lottery work?",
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
		number: 171,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "arcade-lucky-coins",
		title: "What are lucky coins and how do I get them?",
	},
];
