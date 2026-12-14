// Help center pack: Market & Trading (part 2 of 2). See ./types for how to edit.
import type { HelpPackArticle } from "./types";

export const market2Articles: HelpPackArticle[] = [
	{
		category: "market",
		content: `Open the item in your [inventory](/inventory) and press **Hold to sell** to sell it back to the shop, or the bin icon to delete it. Favourite an item (the heart icon) to protect it from both.

## Selling to the shop

You get **60%** of the lower of these two prices, in credits:

- the item's current shop price (including any sale), or
- the price you paid for it in the shop.

The button shows the exact amount before you sell. Hold it until the bar fills: the sale is instant and final.

Some items cannot be sold to the shop. The button then reads **Cannot be sold to the shop**. This covers:

- items priced over $5,000,
- items without a shop price,
- gifts, EXP packs and cheat codes.

To get more than the shop pays, list the item on the [Marketplace](/market) instead.

## Deleting

The bin icon in the inspect window deletes an item permanently. You are asked to confirm first. Deleted items do not come back.

## Favourites

Press the heart in an item's inspect window to favourite it. A favourited item:

- cannot be sold, listed on the Marketplace or deleted,
- is not offered when you pick items for an arcade game,
- can fill a **Random Item** slot in your [loadout](/loadout).

Unfavourite it first if you do want to sell or play it.

## Quick modes

When many items need the same action, switch on a quick mode in your inventory. One click then acts at once:

| Mode | One click |
| --- | --- |
| **Quicksell** | Sells the item back to the shop |
| **Quick delete** | Deletes the item permanently |
| **Quick favourite** | Favourites or unfavourites it |
| **Speed favourite** | Groups similar items; one click toggles every copy |

Quicksell and Quick delete only show unfavourited items that have a shop price. Be careful: there is no confirmation in these modes.

Related: [Inventory docs](https://titan.tf/docs/economy/inventory). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 157,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "market-sell-delete-favourite",
		title: "How do I sell items to the shop, delete them or protect them?",
	},
	{
		category: "market",
		content: `No. Items in your Titan inventory can't be withdrawn to Steam. They are Titan items, and they exist only on titan.tf and on Titan servers.

## What you can do with Titan items

- Use and equip them when you play on a Titan server. See your [Loadout](/loadout).
- Trade them with other players on the [Trading](/trading) page.
- Sell them to other players on the [Marketplace](/market).
- Sell them to the shop from your [inventory](/inventory), if the item allows it.

## Getting TF2 metal for gems

What you can take to Steam is TF2 Refined Metal, paid for with gems. Open [Gems](/gems) and pick the **Withdraw metal** tab. Staff send the metal to your Steam account by trade offer. The gems articles explain the rate and the steps.

## Watch out for fakes

Because Titan items can't leave Titan, nobody can send you a Titan item on Steam, and nobody can move your Titan items to Steam for you. Anyone who offers this is trying to scam you. Never give your Steam or Titan login to anyone.

Related: [Trading docs](https://titan.tf/docs/economy/trading), [Gems](/gems). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 158,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "market-steam-withdrawals",
		title: "Can I withdraw items to Steam?",
	},
	{
		category: "market",
		content: `Send a trade offer on the [Trading](/trading) page. A trade offer can swap items, credits and gems between two players in one step. To send someone an offer you need their **trade URL**.

## Your trade URL

Find it in the **Trade URL** view on the [Trading](/trading) page. It contains a secret key, so only people with the link can ask for your things. Press **Regenerate** to make the old link stop working at once.

## Sending an offer

1. Open the other player's trade URL.
2. Add items from your inventory and items you want from theirs.
3. Add credits or gems on either side if you like, plus an optional message.
4. Send it. They get a notification.

| Limit | Value |
| --- | --- |
| Items per side | Up to 200 |
| Message | Up to 1,000 characters (longer messages are cut off) |
| Offer lifetime | 14 days |

You cannot trade with yourself, with a wrong secret key, or with a player whose inventory is private. Nothing is held while an offer is pending: both players must still own every item and have the credits and gems when the offer is accepted.

## What happens to an offer

| Status | Meaning |
| --- | --- |
| Pending | Waiting for the other player |
| Accepted | Items and currency swapped in one step |
| Declined | The other player said no |
| Cancelled | The sender took it back |
| Expired | 14 days passed. Both sides are notified |
| Ended | An item or a balance was gone when the offer was accepted, so nothing moved |

The **Received**, **Sent** and **History** views list your offers. Traded items arrive unfavourited and leave the old owner's loadout. Items that are in an arcade game cannot be traded until they are back in your inventory.

## Gifts from anyone

By default, only players with your trade URL can send you offers. Switch on **Let anyone send me gifts** in your [privacy settings](/settings/privacy) to let anyone send offers that ask for nothing, even when your inventory is private. An offer that asks for anything still needs your trade URL, and you still accept or decline every offer.

Related: [Trade posts](/market/posts), [Trading docs](https://titan.tf/docs/economy/trading). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 159,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "market-trade-offers",
		title: "How do I trade with another player?",
	},
	{
		category: "market",
		content: `A trade post says what you **have** and what you **want**. Other players find it on the [trade posts board](/market/posts) and send you an offer.

Unlike a [Marketplace](/market) listing, which sells at a fixed price to the first buyer, a post lets you choose which offer to accept. You can ask for items, credits, gems or "Offers".

## Making a post

1. Open [New trade post](/market/posts/new).
2. Pick what you have (items, and credits or gems if you like).
3. Pick what you want and add notes if you like.
4. Check the preview and post it.

A post holds nothing: everything stays yours until you accept an offer. If an item on the post leaves your inventory, the post marks it, and a post with nothing left closes by itself.

| Rule | Limit |
| --- | --- |
| Has | Up to 16 items, plus credits or gems you own |
| Wants | Up to 16 things |
| Notes | Up to 500 characters, plain text, no links to other sites |
| Open posts | 10 per player |
| Same item | On at most 2 of your open posts |
| New posts | 10 per hour |

## Bumping and expiry

- **Bump to the top** moves your post back to the top, once every 60 minutes per post. Bumps are free.
- A post not bumped for 14 days expires, and you get a notification.

Manage your posts on [My trade posts](/market/posts/mine).

## Making an offer on a post

Press **Make an offer**. The trade offer builder opens with the post's items already picked. Add what you give and send it. You don't need the poster's trade URL, and you can have 1 pending offer per post. If the poster switched off offers, the post is only an advert.

## In game

| Command | What it does |
| --- | --- |
| \`!posts\` | Opens the trade posts board |
| \`!wts\` | Shows your last posted or bumped open post to everyone on the server, at most once every 10 minutes per server |

## Rules

No real-money trades and no links to other sites. Use **Report** on a post that breaks the rules.

Related: [Trade posts docs](https://titan.tf/docs/economy/trade-posts). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 160,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "market-trade-posts",
		title: "How do trade posts work?",
	},
	{
		category: "market",
		content: `Collect one of every card in a set, then craft the set into a **Supply Crate** of random rewards on the [Trading Cards](/inventory/cards) page.

## Getting cards

- Random item drops while you play on Titan servers can be trading cards.
- Supply drop and supply chest fragments can contain trading cards.

**Series 1: The Nine** is the only set right now.

## Crafting a set

1. Open [Trading Cards](/inventory/cards). It shows each set and how many of each card you own.
2. When you own at least one of every card, the **Craft** button unlocks.
3. Press it. One copy of each card is used up and you get 10 reward rolls.

Crafting takes unfavourited copies first. If your only copy of a card is favourited, that copy is used.

## What the Supply Crate gives

| Rolls | Rarity | Quantity per roll |
| --- | --- | --- |
| 1 to 3 | Uncommon | 1 to 6 |
| 4 to 6 | Rare | 1 to 4 |
| 7 to 9 | Epic | 1 to 2 |
| 10 | Legendary | 1 |

Each roll picks a random item of that rarity. Everything goes straight into your [inventory](/inventory).

Related: [Chests and trading cards docs](https://titan.tf/docs/economy/chests), [Collection book](/collection). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 161,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "market-trading-cards",
		title: "How do trading cards work?",
	},
];
