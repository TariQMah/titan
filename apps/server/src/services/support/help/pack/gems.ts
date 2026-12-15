// Help center pack: Gems & Credits. See ./types for how to edit.
import type { HelpPackArticle } from "./types";

export const gemsArticles: HelpPackArticle[] = [
	{
		category: "gems",
		content: `You can't: credits cannot be turned into gems. The exchange only works the other way, from gems to credits.

## Converting gems to credits

1. Open [Gems](/gems) and pick the **Convert gems** tab.
2. Enter how many gems you want to convert.
3. Confirm. The credits are added to your balance at once.

The rate is **1 gem = $0.30 credits**, with no fee. A conversion cannot be undone, because there is no way back from credits to gems.

## Other ways to get gems

- **Play** on Titan servers. See [What are gems?](https://titan.tf/docs/economy/gems) for drop rates and bonuses.
- **Buy gems with Refined Metal** on the **Buy gems** tab: 1 Refined Metal = 900 gems. Staff add the gems after they confirm your Steam trade.
- **Referrals**: you and a friend can both earn gems. See [Referrals](/referrals).
- **Promo codes** on [Promotions](/promotions), when a code gives gems.
- **Another player** can send you gems with **Send** on their **Overview** tab.

## Other ways to get credits

Besides converting gems, credits come from selling items back to the [Shop](/shop), gift cards, promo codes and the credit packs on the **Store** tab of [Gems](/gems), paid with Refined Metal.

Related: [Wallet history](/gems/history), [Gems docs](https://titan.tf/docs/economy/gems). Need help? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: true,
		number: 8,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "gems-convert-credits-into-gems",
		title: "How do I convert Titan credits into gems?",
	},
	{
		category: "gems",
		content: `Credits are what you spend in the shop, gems are what you earn by playing, and lucky coins and daily tokens are smaller rewards. All four show on the **Overview** tab of [Gems](/gems).

| Currency | How you get it | What it is for |
| --- | --- | --- |
| **Credits** | Converting gems, selling items back, gift cards, promo codes, credit packs paid with Refined Metal | Buying items in the [Shop](/shop), gift cards and other site purchases |
| **Gems** | Gem drops while you play on Titan servers, referrals, promo codes, buying them with Refined Metal | Converting to credits, withdrawing Refined Metal, EXP packs, Titan+ gift passes |
| **Lucky coins** | Playing on Titan servers | Tickets for the [Lottery](/arcade/lottery). They reset every Saturday at 16:00 UTC |
| **Daily tokens** | Playing the daily games on Titan servers | Collect 7 for bonus loot |

Credits are shown as dollars, for example $0.30, but they are not real money.

## How they connect

- 1 gem converts to $0.30 credits, with no fee.
- Credits cannot be converted into gems.
- 1,000 gems withdraw as 1 Refined Metal, and 1 Refined Metal buys 900 gems.

## Good to know

- No currency is paid out as money.
- Do not trade credits, gems or items for real money. This is against the [Terms](/terms).
- Every change to your balances is listed in [Wallet history](/gems/history).

Related: [What are gems?](/help/article/7), [Gems docs](https://titan.tf/docs/economy/gems). Questions? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 132,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "gems-currencies-explained",
		title:
			"What is the difference between credits, gems, lucky coins and daily tokens?",
	},
	{
		category: "gems",
		content: `**Delivered** means staff finished your order. What you should look for depends on the kind of order.

## Withdraw metal orders

Staff send the Refined Metal to you by Steam trade offer.

1. Open your [incoming Steam trade offers](https://steamcommunity.com/my/tradeoffers/) and accept the offer.
2. If you do not see it, it may have expired or been declined. Steam trade offers do not stay open forever.
3. If Steam put the trade on hold, the items arrive when the hold ends.
4. Check that the **Steam trade URL** in [Settings](/settings/privacy), **Privacy & Trading**, belongs to the Steam account you checked.

## Buy gems and Store orders

When you paid with Refined Metal, a delivered order adds gems or credits to your Titan account, not to Steam.

1. Open [Wallet history](/gems/history).
2. Set **Kind** to **Exchange** to see the amount that was added.

## Still missing?

Open a ticket at [/tickets/new](/tickets/new) and include:

- the order from [Orders](/orders) and its date
- your Steam trade offer history, if it was a metal withdrawal

Staff check the trade and sort it out with you.

Related: [Gems exchange order marked as failed](/help/article/9), [What are gems?](/help/article/7).
`,
		featured: false,
		legacy: true,
		number: 10,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "gems-exchange-order-delivered-not-received",
		title:
			"My gems exchange order is marked as delivered but I got nothing. What now?",
	},
	{
		category: "gems",
		content: `An order is marked **Failed** when staff could not deliver it to you by Steam trade offer. This is about **Withdraw metal** orders on the [Gems](/gems) page, which staff send by hand.

## Common reasons

Staff could not send the trade offer, usually because:

- your **Steam trade URL** is wrong or out of date
- your Steam inventory is private
- your Steam account has a trade ban or cannot trade right now
- your TF2 backpack is full

## What to do

1. Open [Settings](/settings/privacy), **Privacy & Trading**, and check your **Steam trade URL** in the **Trading** card. Use **Find my trade URL** to copy the current one from Steam.
2. Make sure your Steam inventory is public and your TF2 backpack has free space.
3. Check that your Steam account can trade.
4. Open a ticket at [/tickets/new](/tickets/new) with your order details, so staff can try again.

## What happens to my gems?

The gems leave your balance when you place the order, and a failed order does not return them by itself. Staff then either deliver the order again or refund it. A refund gives back 1,000 gems for every Refined Metal in the order, and you get a notification that says how many gems came back.

You can follow every order on [Orders](/orders) and every gem change on [Wallet history](/gems/history).

Related: [Order marked as delivered but no items](/help/article/10), [Gems docs](https://titan.tf/docs/economy/gems).
`,
		featured: false,
		legacy: true,
		number: 9,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "gems-exchange-order-failed",
		title: "Why was my gems exchange order marked as failed?",
	},
	{
		category: "gems",
		content: `EXP packs are items you buy with gems that give you XP when you use them. Buy them on the **EXP packs** tab of [Gems](/gems), or in [Gifts](/gifts) to send one to a friend.

## Packs and prices

| Pack | Price | XP |
| --- | --- | --- |
| Small | 7,500 gems | 200,000 |
| Medium | 15,000 gems | 400,000 |
| Large | 30,000 gems | 1,000,000 |
| Super | 50,000 gems | 2,000,000 |
| MEGA | 100,000 gems | 4,000,000 |

## How to use one

1. Buy a pack. The gems leave your balance and the pack goes to your [Inventory](/inventory).
2. Open the pack in your inventory and use it.
3. The XP is added to your level.

You can keep a pack in your inventory and use it later.

## Good to know

- EXP packs cannot be sold back to the shop.
- To give one to another player, buy it in [Gifts](/gifts) and pick the player. It arrives in their inventory, and they use it the same way.

Related: [What are gems?](/help/article/7), [Gems docs](https://titan.tf/docs/economy/gems). Pack missing? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 133,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "gems-exp-packs",
		title: "What are EXP packs and how do I use them?",
	},
	{
		category: "gems",
		content: `When a new player joins Titan through your referral link and plays, you both get 5,000 gems. Your link is on the [Referrals](/referrals) page.

## How it works

1. Copy your link from [Referrals](/referrals) and send it to a friend.
2. Your friend opens the link **before** signing in to Titan for the first time. The referral then shows on your page as **Waiting**.
3. When your friend reaches level 5 and 2 hours of play on Titan servers, you each get 5,000 gems and a notification. Nobody has to claim anything.

## The rules

| Rule | Detail |
| --- | --- |
| New accounts only | An account that already existed cannot be referred |
| Time limit | Your friend has 30 days to reach level 5 and 2 hours of play |
| Idle time | Time spent AFK does not count |
| Monthly limit | At most 5 paid referrals in any 30 days |
| Total limit | At most 25 paid referrals per account |
| Bans | Nothing is paid while either account is banned |

Referring your own second account is against the rules and gets both accounts banned.

## What the states mean

| State | Meaning |
| --- | --- |
| **Waiting** | Your friend has not reached the goal yet. The page shows how far along they are |
| **Paid** | You both got the gems |
| **Not counted** | It went over a limit or the time ran out. The page shows the reason, and nothing is paid |

If you joined through someone's link, the same page shows your own progress.

Related: [Referrals docs](https://titan.tf/docs/economy/referrals), [What are gems?](/help/article/7). Reward missing? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 134,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "gems-referrals",
		title: "How do referrals work and how many gems do I get?",
	},
	{
		category: "gems",
		content: `Open [Wallet history](/gems/history). It lists every change to your credits, gems, lucky coins and daily tokens, newest first. Only you can see it.

## Filtering

Narrow the list with the filters at the top:

| Filter | What it does |
| --- | --- |
| **Currency** | Credits, gems, lucky coins or daily tokens |
| **Kind** | Market, Trades, Shop, Casino, Rewards, Exchange, Gifts, Staff or Other |
| **From** and **To** | A date range |

Press **Clear filters** to see everything again.

## Downloading

Press **Download CSV** to save your history as a spreadsheet file. It holds your newest 5,000 entries.

## Common uses

- **Did my order arrive?** Set **Kind** to **Exchange** to see gems or credits from exchange orders.
- **Where did my credits go?** Set **Currency** to credits and **Kind** to **Shop** or **Market**.
- **Did I get my gift?** Set **Kind** to **Gifts**.

The **Overview** tab of [Gems](/gems) also shows your latest activity and your profit over the last 7 days.

If an entry looks wrong, note its date and amount and open a ticket at [/tickets/new](/tickets/new).

Related: [Orders](/orders), [Gems docs](https://titan.tf/docs/economy/gems).
`,
		featured: false,
		legacy: false,
		number: 135,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "gems-wallet-history",
		title: "Where can I see every change to my credits and gems?",
	},
	{
		category: "gems",
		content: `Gems are the currency you earn by playing on Titan servers. You can turn them into credits, Refined Metal or EXP packs on the [Gems](/gems) page.

## How you earn gems

When you play on a Titan server, you get a gem drop for every 3 minutes of active play. Time spent AFK earns nothing, and at most 24 hours of play per UTC day is rewarded.

Each drop is 1 gem, plus every bonus that applies:

| Bonus | Extra gems per drop |
| --- | --- |
| Twilight hours: 00:00 to 08:59 in the server region's time zone | +3 |
| You have [Titan+](/plus) | +1 |
| You play on the daily raid server | +1 |
| An event with a gem boost is running | +1 |
| Weekend: "titan.tf" in your Steam name on Saturday or Sunday | +1 |
| You saw an in-game MOTD ad in the last 10 minutes | +1 |

You can also get gems from [referrals](/referrals), [promo codes](/promotions) and by buying them with Refined Metal.

## What you can do with gems

| Option | Rate |
| --- | --- |
| **Convert gems** to credits | 1 gem = $0.30 credits, no fee |
| **Withdraw metal** | 1,000 gems = 1 Refined Metal (includes a 100 gem fee) |
| **Buy gems** with metal | 1 Refined Metal = 900 gems |
| **EXP packs** | From 7,500 gems |

You can also send gems to another player with **Send** on the **Overview** tab, or buy a Titan+ gift pass in the [Gifts](/gifts) shop.

Gems are not money. They cannot be cashed out, and trading them for real money is against the [Terms](/terms).

Related: [Gems docs](https://titan.tf/docs/economy/gems), [Wallet history](/gems/history). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: true,
		legacy: true,
		number: 7,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "gems-what-are-gems",
		title: "What are gems?",
	},
	{
		category: "gems",
		content: `Open [Gems](/gems), pick the **Withdraw metal** tab and place an order. 1,000 gems buy 1 Refined Metal, and staff send it to you by Steam trade offer.

## Before you start

You need a Steam trade URL on your account. If it is missing, the Gems page shows **Set your Steam trade offer URL**.

1. Open [Settings](/settings/privacy) and pick **Privacy & Trading**.
2. In the **Trading** card, paste your link into **Steam trade URL**. **Find my trade URL** opens the right Steam page.
3. Press **Save**.

Keep your Steam inventory public and leave free space in your TF2 backpack.

## Placing the order

1. Open [Gems](/gems) and pick **Withdraw metal**.
2. Enter how many Refined Metal you want. The tab shows how much is in stock and how many orders are in the queue.
3. Confirm.

| Rate | Detail |
| --- | --- |
| 1,000 gems = 1 Refined Metal | A 100 gem fee per Refined Metal is included |
| When gems leave your balance | As soon as you place the order |
| Stock | You can only order what is in stock |

## After you order

Staff deliver the order by hand, by Steam trade offer. Accept it on Steam. You get a notification when the order is marked **Delivered** or **Failed**, and you can follow it on [Orders](/orders).

If an order fails, staff can deliver it again or refund it. A refund returns 1,000 gems for every Refined Metal.

Related: [Gems exchange order marked as failed](/help/article/9), [Order marked as delivered but no items](/help/article/10), [Gems docs](https://titan.tf/docs/economy/gems). Need help? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 136,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "gems-withdraw-refined-metal",
		title: "How do I withdraw my gems as TF2 Refined Metal?",
	},
];
