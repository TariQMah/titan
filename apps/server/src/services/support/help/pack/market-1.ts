// Help center pack: Market & Trading (part 1 of 2). See ./types for how to edit.
import type { HelpPackArticle } from "./types";

export const market1Articles: HelpPackArticle[] = [
	{
		category: "market",
		content: `The [Marketplace](/market) is where players sell items to each other for credits. Anyone can browse it. To buy or sell, sign in with Steam.

## Buying

1. Search or filter the [Marketplace](/market), or browse the shelves such as **Just listed** and **Most traded today**.
2. Open an item to see its listings, cheapest first.
3. Press **Buy now** on a listing. The credits leave your balance and the item lands in your [inventory](/inventory) at once.

Turn on **I can afford** to only see items your credits cover.

## Selling

1. Open the item in your [inventory](/inventory) and press **List on Marketplace**, or press **Sell an item** on the Marketplace page.
2. Set your price in credits. The item leaves your inventory while it is listed.
3. When it sells, the **full price** goes to your credits and you get a notification.

Remove a listing at any time under **My market** to get the item back.

## Listing rules

| Rule | Value |
| --- | --- |
| Price | Above $0.00 |
| Highest price | 2x the item's shop price (the form shows the maximum if you go over) |
| Listing fee | None |
| Sale fee | None, the seller gets the full price |
| Favourited items | Cannot be listed until you unfavourite them |

Items without a shop price have no cap. Titanium items are capped at 2x the cheapest shop price of the same item in another quality.

## Selling for items instead of credits

A listing can ask for items: pick 1 to 4 different items, 1 to 10 of each, plus credits on top if you like. A buyer who owns everything you ask for presses **Trade for it**, and the swap happens in one step. Gift cards and EXP packs cannot be asked for.

## Checking prices

Each item page shows the 24-hour median price, a price chart and the 20 newest sales. Sales between players who traded with each other in the last 7 days, and sales below 1% of the 30-day median, don't count towards prices.

Related: [Buy orders](/market/orders), [Trade posts](/market/posts), [Marketplace docs](https://titan.tf/docs/economy/market). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: true,
		legacy: false,
		number: 148,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "market-buy-and-sell",
		title: "How do I buy and sell items on the Marketplace?",
	},
	{
		category: "market",
		content: `A buy order says "I will pay this much for this item". It waits on the item's Marketplace page until a seller fills it, you cancel it, or it expires.

## Placing a buy order

1. Open the item on the [Marketplace](/market).
2. Press **Place buy order** and enter a price and a quantity.
3. The full amount (price x quantity) is taken from your credits at once and held for the order.

If a listing is already at or below your price, you are asked whether to **Buy now** at that listing's price instead. You can still place the order.

## When a seller fills it

A player who owns the item sees the highest order and can press **Sell now**. The sale happens at your order's price: the item goes to your inventory and the seller is paid from the credits held for you. You get a **Buy Order Filled** notification.

Nothing is matched behind your back. A seller who tries to list at or below the highest buy order is asked first whether to sell to it.

## Rules

| Rule | Value |
| --- | --- |
| Quantity per order | 1 to 100 |
| Open orders | Up to 20, one per item |
| Highest price | 2x the item's shop price, the same cap as a listing |
| Lifetime | 30 days, then it closes and the rest is given back |
| Fee | None |

Your own listings never fill your own buy orders. Favourited items cannot be sold into a buy order.

## Seeing and cancelling your orders

All your open orders and the credits they hold are on [your orders page](/market/orders). Cancelling an order gives back everything it still holds.

Related: [How do I buy and sell on the Marketplace?](/market), [Marketplace docs](https://titan.tf/docs/economy/market). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 149,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "market-buy-orders",
		title: "How do buy orders work?",
	},
	{
		category: "market",
		content: `A Chemistry Set turns 200 copies of one item into one rare crafted copy of that item. Each set names one item and one rarity. For example, a Holy Chemistry Set: Fire Trail takes 200 Fire Trails and gives you one Holy Fire Trail.

You run your sets on the [Chemistry](/chemistry) page.

## Rarities

From least to most rare: **Holy**, **Divine**, **Grand** and **Sacred**. Every rarity needs the same 200 copies. Rarer sets are just harder to get.

## How to get a set

| Source | Details |
| --- | --- |
| Opening a Legendary chest | A bonus set on top of the chest's item. Holy 1 in 200, Divine 1 in 1,000, Grand 1 in 5,000, Sacred 1 in 25,000 |
| The Chemistry page shop | A Holy set for 5,000 gems, for an item you pick |
| Staff events | Sets given as prizes |

Unopened sets can be traded and listed on the [Marketplace](/market) like any item.

## Running a set

1. **Start it.** Pick a set under unopened sets and press **Start this set**. It moves onto your bench. You can run up to 5 sets at once.
2. **Fill it.** Press **Add copies** and pour in copies of the item. Favourited copies and the copy you have equipped are only used if you tick **Also add my favourited copies and the copy I have equipped**.
3. **Complete it.** At 200 of 200, press **Complete**. The crafted copy goes straight to your inventory.

Poured copies are destroyed and can never come back out. If you press **Abandon**, the set and every copy you poured in are lost. Nothing is returned.

## Crafted items

- Holy, Divine and Grand items only exist as crafts.
- Crafted items can be traded and listed on the Marketplace. Their price is capped at 2x the base item's shop price.
- They can't be sold back to the shop.

Related: [Chests](/arcade/chests), [Chemistry Sets docs](https://titan.tf/docs/economy/chemistry-sets). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 150,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "market-chemistry-sets",
		title: "What are Chemistry Sets?",
	},
	{
		category: "market",
		content: `No, you don't need a key. Every chest opens for free, and each chest gives you one random item.

## How to get chests

The main way is to level up by earning XP. Each new level gives you a chest:

| New level | Chest |
| --- | --- |
| Every 100th level (100, 200, ...) | Legendary |
| Ending in 50 (50, 150, ...) | Epic |
| Ending in 10, 20, 30, 40, 60, 70, 80 or 90 | Rare |
| Any other even level | Uncommon |
| Any other odd level | Common |

When a community challenge is completed, every player who contributed gets a **Legendary** chest.

## How to open them

- **One chest:** open its inspect window in your [inventory](/inventory) and press **Open chest**.
- **Many chests:** go to the [chests](/arcade/chests) page. Click a chest to open it, or enter how many to unbox (or press **Select all**) and press **Unbox**.

A reel of items rolls and stops on your item. The reel is only a show: the server picks your item and puts it in your inventory before the reel starts, so closing the window changes nothing. Tick **Skip the roll next time** to see results at once. This choice is saved in your browser.

## What can drop

| Roll | Result |
| --- | --- |
| 97% | A random item of the same rarity as the chest |
| 3% | A random item of the next rarity up |

The order is Common, Uncommon, Rare, Epic, Legendary. A Legendary chest's upgrade stays Legendary. Only items with a shop price can drop. Gift items, EXP packs, fragments, cheat codes and Titanium items never drop.

If a chest has nothing it could drop right now, it is not used up.

## Seasonal chests

Seasonal chests drop a random item from that event's own pool: Summer 2017, Break the Safe 2017, Halloween 2017, Winter 2017 (Naughty and Nice), Mystery 2018 and Winter 2018 (Naughty and Nice).

Related: [Chests docs](https://titan.tf/docs/economy/chests), [Chemistry Sets](/chemistry). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 151,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "market-chests",
		title: "How do I get and open chests? Do I need a key?",
	},
	{
		category: "market",
		content: `The [collection book](/collection) is a permanent record of the items you have collected. You slot one copy of an item into the book and earn XP for it.

## Slotting an item

1. Open your [collection book](/collection).
2. Click a missing item. A **!** badge marks missing items you already have in your inventory.
3. Confirm. One copy leaves your backpack for good and fills that entry.

Each item can be slotted once. Slotting cannot be undone, so make sure you do not want to trade or sell that copy first.

## XP rewards

| Rarity | XP |
| --- | --- |
| Common | 10 |
| Uncommon | 50 |
| Rare | 100 |
| Epic | 500 |
| Legendary | 1,000 |
| Mythic | 5,000 |

Items of other rarities give no XP.

## Sections and completion

The book is split into sections, each with a completion percentage, plus an overall total:

- **Categories**, such as Name Tags, Trails, Emotes and Battle Calls. Only items with a shop price count here.
- **Exclusive items** from supply drops and supply crates, and from quests, challenges, jobs and missions.
- **Trading cards** (Series 1: The Nine).
- **Special events** from past years.

## Looking at other players

Anyone can look up another player's collection book. The **checklist** view shows which items a player owns right now. It is hidden when that player's inventory is private.

Related: [Collection docs](https://titan.tf/docs/economy/collection). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 152,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "market-collection-book",
		title: "What is the collection book?",
	},
	{
		category: "market",
		content: `Your [inventory](/inventory) (your backpack) holds every Titan item you own: name tags, dyes, trails, battle calls, chests, trading cards and more. Sign in to manage it. Without signing in you can still look up any player's public inventory.

## Finding items

- Filter by category, search by name, and sort by name, age, price or rarity.
- In game, \`!inventory\` (or \`!bp\`) opens your backpack and \`!si <text>\` searches it.
- Click an item to **inspect** it. The window shows its description and the actions you can take.

## What you can do with an item

| Action | What it does |
| --- | --- |
| **Equip** | Puts the item in a [loadout](/loadout) slot |
| **Use item** / **Open chest** | Uses a usable item, or opens a chest |
| Heart icon | Favourites the item so it cannot be sold, listed or deleted by accident |
| **Hold to sell** | Sells it back to the shop for credits |
| **List on Marketplace** | Offers it to other players on the [Marketplace](/market) |
| Bin icon | Deletes it for good |

Some items show **Only usable in-game**. Those work when you play on a Titan server.

## Useful items

| Item | Effect |
| --- | --- |
| Backpack Expander (Epic) | +100 backpack slots |
| Backpack Expander (Legendary) | +200 backpack slots |
| Refund item | +$15.00 credits |
| Titan+ gift pass | 31 days of Titan+ |

A backpack holds at most 30,000 slots. An expander that would take you over that is not used up.

## New items

Items that reach you while you are away (gifts, rewards, arcade wins) pop up once in a **You have found a new item!** window, or are listed in chat the next time you join a Titan server. You also get a notification.

## Private inventory

Turn on **Private inventory** in your [privacy settings](/settings/privacy) to hide your items from other players. A private inventory cannot receive trade offers.

Related: [Loadout](/loadout), [Inventory docs](https://titan.tf/docs/economy/inventory). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 153,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "market-inventory",
		title: "How does my inventory work?",
	},
	{
		category: "market",
		content: `Open the [Loadout](/loadout) page and click a slot to pick one of your items for it. You can also press **Equip** in an item's inspect window in your [inventory](/inventory) and choose the preset and slot. What you equip is what you use when you play on a Titan server.

## Presets

You have 8 presets, **A** to **H**, each with its own set of equipped items. Switch preset on the loadout page or in game with \`!preset <A-H>\`. **Clear** unequips every slot of a preset.

## Slots

| Slot group | Slots per preset |
| --- | --- |
| Consumables, Battle Calls, Emotes, Sprays, REMs, Passive Name Tags, Chat Bubbles | 8 each |
| Name Tag (before and after your name), Name Dye, Chat Dye, Badge, Trail, Dispenser Theme | 1 each |
| Taunt, Ubercharge and Charge Reactions, Death Cry, Medic Cry | 1 each |
| Prefix Divider, Hud Title, Spectator Tag, \\*DEAD\\* Tag, Join, Join Team and Leave Messages, Death Card | 1 each |

## Random Item slots

Any slot can be set to **Random Item**. It picks a random item from your **favourited** items of that type, and picks again each time you join a server or type \`!refresh\`. If none of your favourites fit, the slot stays empty until you favourite one.

## Name tags

You can wear one tag before your name and one after it. Game chat has room for 48 characters for your name and tags (some letters such as é count as more than one). If they don't fit, the tag after your name is left out first. Your name and tags are never cut.

## When an item is unequipped

If an equipped item leaves your inventory and it was your last copy, it is unequipped. This happens when you sell, list, trade or delete it, or put it into an arcade game.

## In-game commands

- \`!loadout\` or \`!lo\` opens your loadout.
- \`!preset <A-H>\` switches preset.
- \`!preview <item id>\` previews items such as name tags, dyes and battle calls. The inspect window on the website copies the command for you.
- \`!refresh\` picks new items for Random Item slots.

Related: [Loadout docs](https://titan.tf/docs/economy/loadout), [Inventory](/inventory). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 154,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "market-loadout",
		title: "How do I equip items in my loadout?",
	},
	{
		category: "market",
		content: `A mystery box is a bundle of items a player sells on the [Marketplace](/market) without showing what is inside. You pay the price, then reveal the contents.

## Buying a box

1. Open the **Mystery boxes** tab on the [Marketplace](/market).
2. Pick a box and pay its price in credits.
3. Every item in the box goes into your [inventory](/inventory). Click each card to reveal what you got.

You cannot buy your own box. Only the buyer and the creator can see what was inside.

Mystery box prices have no price cap, and you cannot see the contents before you pay. Only buy a box if you are happy with the price whatever is inside.

## Making a box

1. Sign in and press **Create a mystery box** on the Marketplace.
2. Give it a name, a message and a price, then pick items from your inventory.
3. The items leave your inventory while the box is for sale, and a post about it appears in the activity feed.

When the box sells, you get the full price and a **Mystery Box Sold** notification. There is no fee. You can **Withdraw** an unsold box to put the items back into your inventory.

| Rule | Value |
| --- | --- |
| Items per box | 1 to 50 |
| Name | Up to 64 characters |
| Message | Up to 500 characters (longer messages are cut off) |
| Price | Above $0.00 |

Related: [Marketplace docs](https://titan.tf/docs/economy/market#mystery-boxes). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 155,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "market-mystery-boxes",
		title: "What are mystery boxes?",
	},
	{
		category: "market",
		content: `Always trade through one trade offer on the [Trading](/trading) page, and check both sides before you accept. An accepted offer swaps everything at once, so nobody has to "go first".

## Use one trade offer for the whole deal

- Put everything in the same offer: your items, their items, and any credits or gems.
- Never give items first and wait for the other player to pay you in a second trade. There is no way to undo a gift.
- When you accept, both sides move in one step. If anything is missing on either side, nothing moves and the offer ends.

## Check before you accept

1. Open the offer and look at every item on both sides.
2. Check the credits and gems amounts.
3. Compare prices on the [Marketplace](/market). Each item's page shows recent sales and a price history.

Accepted trades can't be reversed, so take your time. Offers stay open for 14 days.

## Keep your trade URL private

Your trade URL lets people send you offers. Only share it with players you want to trade with. If too many people have it, press **Regenerate** in the **Trade URL** view. The old link stops working at once.

## Common scams

- **Real money.** Trading items, credits or gems for real money, gift cards or crypto is against the [rules](/rules). The site refuses trade texts that offer it.
- **Fake Steam deals.** Titan items can't be moved to Steam. Anyone offering to do it is lying.
- **Overpriced mystery boxes.** A mystery box has no price cap and you can't see inside before you pay.
- **Login requests.** Never give your Steam or Titan login to anyone.

## Report it

- Press **Report** on a [trade post](/market/posts) that breaks the rules. Moderators close posts with links to other sites or real-money trades.
- For anything else, open a ticket with the player's name and what happened.

Related: [Trading docs](https://titan.tf/docs/economy/trading), [Rules](/rules). Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: false,
		number: 156,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "market-safe-trading",
		title: "How do I trade safely and avoid scams?",
	},
];
