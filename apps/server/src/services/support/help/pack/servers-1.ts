// Help center pack: Servers & Maps (part 1 of 2). See ./types for how to edit.
import type { HelpPackArticle } from "./types";

export const servers1Articles: HelpPackArticle[] = [
	{
		category: "servers",
		content: `Titan servers run both stock TF2 modes and community modes. Each server runs its own mode, and you can browse them by mode in game or on the website.

## Find a mode

- **In game:** type \`!hop\`, choose **By mode**, then pick the mode you want.
- **On the website:** open the [Map Database](/maps) and use the mode filters to see every map of that mode.

## Stock TF2 modes

Payload, Payload Race, King of the Hill, Control Points, Capture the Flag, Arena, Player Destruction, Special Delivery, Territorial Control and PASS Time. A map's prefix tells you its mode, for example \`pl_\` is Payload and \`koth_\` is King of the Hill.

## Community modes

| Mode | What it is |
| --- | --- |
| **Freak Fortress** | One player becomes a powerful boss and fights the rest of the server. |
| **VS Saxton Hale** | The same idea, with Saxton Hale as the boss. |
| **Deathrun** | One player triggers traps while the others run the course. |
| **Slender Fortress** | RED players collect pages and try to escape a monster. |
| **Dodgeball** | Players reflect a rocket back and forth. Whoever it hits is out. |
| **Surf** and **Jump** | Movement maps where you surf ramps or rocket and sticky jump through courses. |
| **Trade** | Maps made for meeting people and trading items. |

## Mode rules

Some modes have extra rules on top of the global rules, for example no camping in Freak Fortress and no side shooting in Dodgeball. Read them before you play in the [gamemode rules](https://titan.tf/docs/rules/gamemodes) and the [global rules](/rules).

## Mann vs. Machine

Titan's Mann vs. Machine moved to our sister community [Renown](https://renown.tf) on 30 Nov 2026. In game, \`!hop\` lists it as **Mann vs. Machine: play on Renown**.
`,
		featured: false,
		legacy: false,
		number: 110,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "servers-game-modes",
		title: "What game modes can I play on Titan?",
	},
	{
		category: "servers",
		content: `Titan servers switch holiday events on and off by themselves, by the date in UTC. You do not need to do anything to take part: just play during the dates below.

## Dates

| Event | Dates (UTC) |
| --- | --- |
| April Fools | 1 to 8 April |
| Rick May tribute | 8 April to 31 May |
| TF2 birthday | All of August |
| Halloween | 1 October to 7 November |
| Christmas | 25 November to 5 January |

## Halloween

- Your spellbook matters: on Orange, Hightower and Mann vs. Machine maps it gets a random spell every 20 seconds.
- Every 3 to 5 minutes a rare spell pickup can appear where a player was standing.
- Skeletons can rise where players die, and crumpkins can drop. A crumpkin gives you crits for a few seconds.

## Christmas

Supplies and gems get holiday models. Type \`!snow\` or \`!fog\` to switch the snow and fog around you on or off. From 10 December, it also snows on you while you stand under the open sky.

## TF2 birthday

All of August, the servers turn on TF2's own birthday mode.

## Rick May tribute

Soldier statues appear on the map now and then. Taunt near one to pay tribute to the voice of the Soldier.

## April Fools

The supply drop turns into a bomb. Destroy it in time, or it explodes and kills everyone close to it.

## Bosses on Orange maps

All year round, MONOCULUS or Merasmus can appear on \`cp_orange_\` maps. The server checks every 30 to 60 minutes, and no new boss comes while more than 8 are alive. When a boss dies, every human player on the server gets 300 XP, up to 48 times per UTC day.

Related: [In-game events docs](https://titan.tf/docs/servers/in-game-events)
`,
		featured: false,
		legacy: false,
		number: 111,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "servers-holiday-events",
		title: "What holiday events happen on Titan servers?",
	},
	{
		category: "servers",
		content: `When you are on any Titan server, type \`!hop\` in chat to see the other Titan servers and jump straight to one. From the website, you can also join from a map's page.

## Hop between servers in game

1. Type \`!hop\` in chat. \`!servers\` and \`!serverhop\` open the same menu.
2. Pick a list:

| Option | What it shows |
| --- | --- |
| **Recommended** | Servers with free slots: your region first, then the most players. |
| **By region** | Servers in each region, with their player counts. |
| **By mode** | Servers for each game mode. |

3. Each row shows the server, its map and players out of slots. You cannot pick **[FULL]** servers or the one you are on (**[YOU ARE HERE]**). **[LOCKED]** servers ask for their password when you join.
4. Choose a server to check its map, players and region, then press **Join**.

Your game moves you to the new server. If nothing happens, chat prints a \`connect\` line with the address: open the developer console, type it and press **Enter**.

TF2 ignores server moves when you joined from the **Internet** tab of the server browser. Joining from **Favorites** or **History** lets later hops move you directly.

## Join from a map page

1. Open the [Map Database](/maps) and choose a map.
2. If a Titan server is running that map, a **Join** button appears near the top of the page. Press it and Steam connects you.

When no server is on that map, the page says **No server is running this map right now**.

## Server adverts

Every few minutes, chat names the busiest other Titan server that still has free slots. Type \`!hop\` to go there.

## Mann vs. Machine

Titan's MvM moved to [Renown](https://renown.tf) on 30 Nov 2026. Pick **Mann vs. Machine: play on Renown** in the \`!hop\` menu.

Missing a map when you connect? See [Why can't I join because of a missing map?](/help/article/27) For anything else, open a ticket at [/tickets/new](/tickets/new).
`,
		featured: true,
		legacy: false,
		number: 112,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "servers-how-to-join-a-server",
		title: "How do I find and join a Titan server?",
	},
	{
		category: "servers",
		content: `The [Map Database](/maps) lists every map on Titan servers. Search it, sort it, filter it by mode and open any map for its stats, rating and download.

## Find a map

- **Search** by map name or creator.
- **Sort** by **Most played**, **Top rated**, **Newest**, **Players now** or **A to Z**.
- **Filter** by mode with the chips, for example KOTH, Payload, Surf or Dodgeball.
- The **New maps** shelf at the top shows recently added maps.

## What a map page shows

| Section | What you see |
| --- | --- |
| Top of the page | Pictures, mode, creators, players right now, when it was added, and buttons for **Join**, **Workshop** and **Download .bsp.bz2** when they apply. |
| **Numbers** | Rounds, mean round length, hours played and players. |
| **When people play** | Mean players by hour of day (UTC) over the last 30 days, and play per day for up to 90 days. |
| **Classes** | Which classes people play on the map. |
| **Top players** | Who spent the most time on the map in the last 30 days. |
| **Records** | Map records such as the fastest and longest rounds and the most kills in one life. |
| **Rating** | The average stars and how the votes spread. |
| **Playing this map now** | Titan servers running the map right now. |

## Rate a map

You rate maps in game, not on the website.

1. Play the map for 20 minutes. The time adds up across visits.
2. At the end of a round you get a rating menu once per visit, or type \`!rate\` any time.
3. Pick from **5 stars Love it** to **1 star Skip it**. You can also choose **Ask me later** or **Never ask for this map**.

Type \`!rating\` to see the map's current score. Ratings only count on official Titan servers, and you can change your vote later with \`!rate\`.

## Missing a map?

Signed in, you can ask staff to add, update or remove a map with the **Request a map** form on the same page.

Related: [Why can't I join because of a missing map?](/help/article/27)
`,
		featured: false,
		legacy: false,
		number: 113,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "servers-map-database",
		title: "How do I use the Map Database?",
	},
	{
		category: "servers",
		content: `Because it has not reached a safe moment to update yet. Every Titan server checks for new builds by itself and installs them without staff doing anything, but most updates wait so they do not cut your round short.

## When a server updates

| Kind of update | What happens |
| --- | --- |
| **Required** (a fix that cannot wait) | Everyone sees **A mandatory server patch has been released** in chat and in the middle of the screen. The map reloads about 5 seconds later. |
| **Optional**, server empty | The update installs about 30 seconds later. This also happens when the last player leaves. |
| **Optional**, players on the server | The update is applied at the next map change. |

A server does not act on an update in the first minute after a map starts, so a new map never reloads straight away.

## Check it yourself

Type \`!version\` in chat. If a newer build exists, the reply says so and that the server will update when it is ready. You can keep playing: nothing is lost, and the server catches up at the next map change.

If a server keeps running an old build for a long time after several map changes, let us know through a [bug report](/support/report?type=bug).

Related: [How do I check which Titan version a server runs?](/help/article/3)
`,
		featured: false,
		legacy: true,
		number: 4,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "servers-older-titan-version",
		title: "Why is this server running an older Titan version?",
	},
	{
		category: "servers",
		content: `Open [Patch Notes](/patches) for the full list, or subscribe to its RSS feed so new patch notes come to you.

## Subscribe with RSS

1. Open [Patch Notes](/patches).
2. Press **RSS** at the top of the page.
3. Copy the address of the page that opens and add it to your feed reader.

Every new patch note then shows up in your reader as soon as it is published.

## What a patch page shows

| Part | What it is |
| --- | --- |
| Title and date | The patch number, its name when it has one, and when it was published. |
| Author | The team member who wrote the notes. |
| Views | How many times the notes have been read. |
| Blog post | When a patch came with a blog post, a card links to it above the notes. |
| Like | Press the like button under the notes if you enjoyed the update. |
| Previous and next | Step through older and newer patches without going back to the list. |

## Before a patch note is out

Patch notes are written once a set of changes is complete. For changes still on the way, follow the dev log on the [forum](/forum) and Discord.

Related: [Where can I find the patch notes?](/help/article/5)
`,
		featured: false,
		legacy: false,
		number: 114,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "servers-patch-notes-page",
		title: "How do I follow new patch notes?",
	},
	{
		category: "servers",
		content: `Send a map request from the bottom of the [Map Database](/maps). Staff read every request, and you can follow yours on the same page.

## Send a request

1. Open the [Map Database](/maps) and press **Request a map**, or scroll down to **Missing a map?**
2. Sign in with Steam if you have not yet.
3. Choose a **Request type**:

| Type | Use it to |
| --- | --- |
| **Map Addition** | Ask for a new map on Titan servers. |
| **Map Update** | Ask for a newer version of a map that is already on the servers. |
| **Map Removal** | Ask for a map to be taken off the servers. |

4. Type the **Map name**, for example \`koth_harvest_final\`.
5. Add a **Map link (if applicable)**: the map's official page, such as its GameBanana or Workshop page. Staff need it to review and get the map.
6. Explain your **Reason** and press **Request**.

You can send up to 3 requests an hour.

## Follow your request

Your requests and their status show under the form in **Your requests**:

| Status | Meaning |
| --- | --- |
| Open | Waiting for staff. |
| Accepted | Staff agreed to it. |
| Rejected | Staff decided against it. |
| Done | The change has been made. |

When staff leave a note on your request, it shows under it.

## Made the map yourself?

Submit it in the [Workshop](/workshop/new) so players can try and rate it.

Related: [Why can't I join because of a missing map?](/help/article/27)
`,
		featured: false,
		legacy: false,
		number: 115,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "servers-request-a-map",
		title: "How do I ask for a map to be added, updated or removed?",
	},
	{
		category: "servers",
		content: `Every payment for a sponsored server is an invoice, and each invoice must be paid within 10 days. All of yours are on [Billing](/startups/billing).

## Paying an invoice

1. Open the invoice from [Billing](/startups/billing) or from its notification.
2. Press **Pay With** and choose **PayPal (USD)** or **Steam trade offer** (keys).
3. Staff record the payment by hand, so it can take a little while to show as paid.

Invoices can also be printed from their page.

## Renewals

| When | What happens |
| --- | --- |
| 10 days before your next payment date | A renewal invoice is issued and you get a notification. |
| 7 days or less before it expires | You get one payment reminder. |
| 10 days after it was issued, still unpaid | The invoice expires and the server is terminated. You get a notification. |

Your next payment date is shown on your server in [My servers](/startups/servers). Dates in reminders are in UTC.

If the very first invoice of a new order expires unpaid, the order is cancelled and you need to place a new one.

## Cancelling

1. Open [My servers](/startups/servers) and press **Cancel** on the server.
2. Confirm with **Cancel server**.

The server becomes **Pending Cancellation**. You still receive the next invoice: ignore it, and when it expires the server is terminated. Until then you can press **Undo cancellation** to keep it.

## Refunds

There are no refunds for sponsored servers. You accept this when you place the order.

Questions about a payment? Open a ticket at [/tickets/new](/tickets/new).

Related: [Sponsored server docs](https://titan.tf/docs/servers/sponsored)
`,
		featured: false,
		legacy: false,
		number: 116,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "servers-sponsored-server-billing",
		title:
			"How do invoices, renewals and cancelling work for sponsored servers?",
	},
	{
		category: "servers",
		content: `Order one on the [Sponsored servers](/startups) page. You pay for a server, choose its game mode and region, and Titan staff set it up and run it on the Titan network.

## Prices

| Plan | Price | Covers |
| --- | --- | --- |
| Monthly | $6.99 USD or 4 TF2 keys | 1 month |
| Biannually | $39.99 USD or 24 keys | 6 months |
| Annually | $79.99 USD or 48 keys | 12 months |

The number of player slots does not change the price: up to 32 for PvP and 10 for MvM. After setup, moving the server to another region or switching to a different game mode costs $2.49 USD or 1 key.

## Order a server

1. Sign in and open [Order a server](/startups/order).
2. Pick a plan, a **Region**, the **Player slots** and the **Gamemode**. The mode must already exist with code you can provide.
3. Under **Plugins, assets, maps**, list everything the server needs. Add **Server settings** if you want any.
4. Read the FAQ, then press **Create order**. A support ticket and your first invoice are created.
5. Pay the invoice within 10 days with PayPal (USD) or a Steam trade offer (keys). Otherwise the order is cancelled.

Staff then set up the server, and it appears on [My servers](/startups/servers).

## Sponsor perks

While you play on your own server:

- **+500% XP**, shown in game as **Startup Sponsor (5x XP)**.
- A pink **★ Sponsor** tag in front of your chat name.
- Your name next to **Sponsor:** in the \`!today\` menu.

## Good to know

- Titan owns and manages the server. You get no access to its files and no admin rights. To change maps or settings, open a ticket.
- There are no refunds.

Related: [Sponsored server docs](https://titan.tf/docs/servers/sponsored)
`,
		featured: false,
		legacy: false,
		number: 117,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "servers-sponsored-servers",
		title: "How do I sponsor my own Titan server?",
	},
	{
		category: "servers",
		content: `They are loot that spawns on the map while you play on a Titan server. Break or search them for gems, XP and items. They only appear when at least 6 human players are on the server, and never on Idle or Sandbox servers.

Not to be confused with the [Supply Store](/supply) on the website, which is a shop.

## Supply drops

- A big crate that falls onto the map near a random player.
- Every 30 to 40 minutes there is a 1 in 2 chance one lands. On maps with a short time limit, it comes once, 5 to 10 minutes before the map ends.
- It has 7,000 health on most servers. Shoot it with your team to break it open and scatter loot, including supply drop fragments.
- Fragments disappear after 60 seconds, so grab them quickly.
- There are no supply drops on Dodgeball servers.

## Supply chests

- Every 25 to 30 minutes one chest lands, with a 1 in 2 chance of a second and a 1 in 3 chance of a third.
- Each chest disappears after 3 minutes if nobody searches it.

## Supply faucets

- Every 20 to 30 minutes there is a 1 in 5 chance a faucet appears.
- Faucets come in sizes from Small to Colossal. Bigger ones take longer to break and pay more XP, shared with your team.
- A faucet vanishes after 5 minutes if nobody breaks it.

## How to loot

Look at the loot and hold **[RELOAD]**. You switch to your melee weapon and a timer counts down. Look away or let go and you stop.

| Loot | Hold [RELOAD] for |
| --- | --- |
| Supply chest | 5 seconds |
| Supply drop fragment | 3 seconds |
| Item drop | 4 seconds |
| Oddity | 0.5 seconds |

Small floor loot like gems and XP badges is picked up by walking over it.

## Item rolls

Every 20 minutes, every player on the server gets a 1 in 30 chance of a free item, or 1 in 20 on Saturdays and Sundays.

More details, including holiday versions of supplies: [Supplies and loot docs](https://titan.tf/docs/servers/supplies)
`,
		featured: false,
		legacy: false,
		number: 118,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "servers-supplies-and-loot",
		title: "What are supply drops, supply chests and supply faucets?",
	},
];
