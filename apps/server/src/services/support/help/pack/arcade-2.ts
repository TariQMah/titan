// Help center pack: Arcade (part 2 of 2). See ./types for how to edit.
import type { HelpPackArticle } from "./types";

export const arcade2Articles: HelpPackArticle[] = [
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
		number: 172,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "arcade-overview",
		title: "What is the Titan arcade?",
	},
	{
		category: "arcade",
		content: `Arcade games are for fun. Only stake items and credits you are happy to lose, because results are random and can't be reversed. Here are the tools and limits that help you stay in control.

## Protect the items you want to keep

**Favourite** an item (the heart in its inspect window in your [inventory](/inventory)) and it is never offered when you pick items for a coinflip, the Super Jackpot or a giveaway. Unfavourite it only if you really want to play it.

## Play the free games

Not every game needs a stake:

| Game | Cost |
| --- | --- |
| [Giveaways](/arcade/giveaways) | Free to join |
| [Titan Farm](/arcade/farm) | Free. Grow crops with drips |
| [The Climb](/arcade/climb) | Free. Just for a high score |
| [Lottery](/arcade/lottery) and [Break the Safe](/arcade/breakthesafe) | Lucky coins only, which you earn by playing |

## Limits that are built in

| Limit | Value |
| --- | --- |
| Coinflips | 1 to 100 items per side. The joiner must match within ±3% |
| Super Jackpot | 1 to 50 items per deposit, one deposit per round |
| In-game jackpot | $0.10 to $5,000 per deposit |
| In-game duels | $0 to $100,000 per stake. At most 20 duels a day between the same two players |
| In-game Towers | $0.10 to $100 per attempt, plus 15 lucky coins |
| Duels and bounties | You can lose at most $10,000 per UTC day |

## Good habits

- Decide before you start how much you are willing to lose, and stop when you reach it.
- Never try to win back losses with bigger stakes.
- Check what an item is worth on the [Marketplace](/market) before you stake it.
- Take breaks. The arcade will still be there.
- Every website game that picks a winner is provably fair. Check any round on its verify page if you are unsure.

If playing stops being fun, step away and talk to someone you trust.

Related: [Arcade](/arcade), [Arcade docs](https://titan.tf/docs/casino). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 173,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "arcade-play-responsibly",
		title: "How do I play the arcade responsibly?",
	},
	{
		category: "arcade",
		content: `Provably fair means you can check for yourself that Titan did not change a result after you played. Before a round, Titan shows a hash that locks in the outcome. After the round, Titan reveals the secret behind it, so anyone can recompute the hash and the result.

Every website game that picks a winner is provably fair: coinflips, the Super Jackpot, Break the Safe, the lottery and giveaways.

## How it works

A hash is like a sealed envelope. It is a short code made from the secret inputs, and the same inputs always give the same hash. You can't work out the inputs from the hash, and changing any input gives a completely different hash.

1. **Before the round:** Titan picks a secret server seed and shows you the hash.
2. **During the round:** you play. The hash stays on the page.
3. **After the round:** Titan reveals the server seed. If the revealed values give the same hash, the result was fixed from the start.

## Two methods

| Game | What is locked in | How |
| --- | --- | --- |
| Coinflips | The winning side | The result is picked when the coinflip is created |
| Super Jackpot | The winning factor, which picks the winning ticket | Picked when the round starts |
| Break the Safe | The safe's code | Picked when the safe appears |
| Lottery | The server seed | The winner is drawn from the seed and the tickets sold |
| Giveaways | The server seed | The winner is drawn from the seed and the entries, in join order |

All random values come from a cryptographically secure generator.

## Where to check

- Each game has its own verify page: [coinflips](/arcade/coinflips/fair), [Super Jackpot](/arcade/jackpot/fair), [Break the Safe](/arcade/breakthesafe/fair) and [lottery](/arcade/lottery/fair).
- Each giveaway's own page has a **Provably fair** card.

## What is not covered

- Lotteries and giveaways imported from the old site can't be re-checked, because their server seed is not shown.
- When you play the in-game casino on a Titan server, results are drawn on Titan's server, but the seeds are not shown. Those games can't be verified by players.

Related: [Provably fair docs](https://titan.tf/docs/casino/provably-fair), [Arcade](/arcade). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 174,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "arcade-provably-fair",
		title: "What does provably fair mean?",
	},
	{
		category: "arcade",
		content: `The Climb is a free tower-climbing game on the [Climb](/arcade/climb) page. Step to the side the next crate is on and see how high you can get before you fall or run out of time.

## How to play

1. Open [The Climb](/arcade/climb) and pick **RED** or **BLU** next to **Climb as**. The team only changes your colour.
2. Press **Climb today's tower** or **Free climb**.
3. Step left or right onto the side the next crate is on.

| Device | Controls |
| --- | --- |
| Keyboard | Arrow keys, or A and D |
| Phone | Tap the left or right half of the screen |

## How a run ends

- **Wrong way:** you step to the wrong side and drop.
- **Out of time:** the clock runs out. It starts draining after your first step. Each good step refills a little of it, so keep moving.

## Pickups

- **Coins** sit on some crates. Step on them to collect them. Your coin count shows with your result.
- **Medkits** refill a large part of your clock.

The first few floors have no pickups.

## Daily and free climbs

| Mode | What it is |
| --- | --- |
| **Climb today's tower** | One tower, the same for everyone. A new one comes every day at 00:00 UTC |
| **Free climb** | A new random tower every run |

## Your best and sharing

When a run ends, you see your floor, your coins, your best for the mode and your all-time best. Best floors are saved in this browser only, so they don't follow you to other devices.

Press **Share** to copy your result, then paste it anywhere. Press **Go again** to try once more.

## Good to know

The Climb is just for fun. There is no entry cost, no prize, no leaderboard and no sign-in. It needs a browser that can draw 3D (WebGL). If yours can't, the page says so.

Related: [Arcade](/arcade), [Titan Farm](/arcade/farm). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 175,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "arcade-the-climb",
		title: "How do I play The Climb?",
	},
	{
		category: "arcade",
		content: `Titan Farm is a free farming game. You plant a seed, water it with drips until it is ready, then harvest it for credits and XP. There is nothing to stake. Play on the [Titan Farm](/arcade/farm) page, or type \`!farm\` when you play on a Titan server. Both use the same farm.

## Drips

You water crops with drips. Your meter gains **1 drip every 4 minutes**, up to **50**. Drips keep coming while you are away, but the meter stops at 50, so come back every few hours to use them.

Bonus drips from the daily check-in and from friends can take you above 50, up to **150**. While you hold 50 or more, the meter does not fill on its own.

## Growing a crop

You grow one crop at a time.

1. Choose a seed from your seed bag and plant it.
2. Water it with **1**, **10** or **all** your drips.
3. When it reaches the Harvest stage, harvest it.

| Stage | Water given |
| --- | --- |
| Seedling | 0% |
| Tree | 30% |
| Fruit | 70% |
| Harvest | 100% |

## Crops

| Crop | Water | Credits | XP | Seed price | Item chance |
| --- | --- | --- | --- | --- | --- |
| Sentry Squash | 60 | $3.00 | 50 | $1.50 | 0.5% |
| Med Cabbage | 120 | $6.20 | 110 | $3.00 | 1% |
| Rocket Peppers | 180 | $9.50 | 170 | $4.50 | 1.5% |
| Crit Corn | 300 | $16.00 | 300 | $7.50 | 2.5% |
| Sandvich Wheat | 480 | $26.00 | 500 | $12.00 | 4% |
| Payload Pumpkin | 720 | $39.60 | 780 | $18.00 | 6% |

The item chance is the chance a harvest also drops an EXP pack or a cosmetic. Farm items sell back to the shop for nothing. Every harvest also has a **10%** chance to give you a seed of the same crop back.

## Weekly limit

You can earn at most **$200** in farm credits per week. The week starts on Monday at 00:00 UTC. After that, harvests still give XP, seeds and items, but no credits until the new week.

Related: [Titan Farm page](/arcade/farm), [Lucky coins and other arcade games](/arcade), [Titan Farm docs](https://titan.tf/docs/casino/titan-farm). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 176,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "arcade-titan-farm",
		title: "How does Titan Farm work?",
	},
	{
		category: "arcade",
		content: `You get seeds by playing on Titan servers, checking in once a day, harvesting, or buying them in the Seed Shop. Your farm starts with one Sentry Squash seed. Seeds are kept in your seed bag on the [Titan Farm](/arcade/farm) page.

## Ways to get seeds

| Source | How it works |
| --- | --- |
| Playing on Titan servers | Every 30 minutes of play (not AFK) is a 1 in 2 chance to find a seed. Up to 3 found seeds per day (UTC). Found seeds are more often small crops |
| Daily check-in | Press **Check in** once per day (UTC) for 20 bonus drips and 1 seed |
| Harvesting | Every harvest has a 10% chance to give back a seed of the same crop |
| Seed Shop | Press **Buy seed** to buy one seed with credits, at the crop's seed price |

## Watering friends' crops

Two players who follow each other are friends on Titan Farm. Follow someone from their profile, and ask them to follow you back.

Once you have followed each other for **3 days**, you can water each other's crops:

- Water a friend's crop **once per day** (UTC), with **up to 10** of your own drips.
- You get **2 bonus drips** back as thanks.
- You can water at most **5 friends** a day.

The drips you give come from your own meter. Your friend's farm credits still count toward their own $200 weekly limit.

## In game

When you play on a Titan server, type \`!farm\` to see your crop and drips, water it, harvest it and plant a seed from your bag. The daily check-in, the Seed Shop and friends are only on the website.

Related: [Titan Farm](/arcade/farm), [Titan Farm docs](https://titan.tf/docs/casino/titan-farm). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 177,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "arcade-titan-farm-seeds-friends",
		title: "How do I get seeds and water friends' crops on Titan Farm?",
	},
	{
		category: "arcade",
		content: `Copy the round's hash, paste it into the game's verify page and press **Verify**. The page recomputes the hash from the revealed seeds and tells you whether it matches.

## Step by step

1. While the round is running, note its hash. It shows on the game page (for the lottery, it is the server seed hash).
2. Wait for the round to end. The secret server seed is only revealed then.
3. Open the verify page for that game:

| Game | Verify page |
| --- | --- |
| Coinflips | [/arcade/coinflips/fair](/arcade/coinflips/fair) |
| Super Jackpot | [/arcade/jackpot/fair](/arcade/jackpot/fair) |
| Break the Safe | [/arcade/breakthesafe/fair](/arcade/breakthesafe/fair) |
| Lottery | [/arcade/lottery/fair](/arcade/lottery/fair) |

4. Paste the 64-character hash into the box and press **Verify**.

**Shortcut:** in each game's history, and on the coinflip, lottery and Break the Safe pages, the hash is a link. Click it to open the verify page with the hash filled in.

## Reading the result

- **Verified:** the revealed seeds produce the same hash that was shown before the round. The result was fixed in advance.
- **Hash mismatch:** the values do not match. Open a ticket with the hash.
- **"The round has either not yet ended or does not exist":** the round is still running, or the hash is wrong. Check you copied all 64 characters.

The page also lists the round number, the seeds, the result and the winner.

## Checking it yourself

Each verify page has a code snippet. Copy the seeds and result from the page into it and run it. If the hash it prints matches the hash shown before the round, the round was fair. The [provably fair docs](https://titan.tf/docs/casino/provably-fair) explain every formula.

## Giveaways

Giveaways have no separate verify page. Open the giveaway and look at its **Provably fair** card. After it ends, the card shows the server seed and either **Seed matches hash** or **Seed mismatch**.

Related: [Coinflip history](/arcade/coinflips/history), [Jackpot history](/arcade/jackpot/history), [Lottery history](/arcade/lottery/history), [Break the Safe history](/arcade/breakthesafe/history). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 178,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "arcade-verify-round",
		title: "How do I verify an arcade round?",
	},
];
