// Help center pack: Getting Started. See ./types for how to edit.
import type { HelpPackArticle } from "./types";

export const gettingStartedArticles: HelpPackArticle[] = [
	{
		category: "getting-started",
		content: `Every chat command for our game servers is listed on the [Commands](/commands) page. You can search it and filter it by type.

## How to use a command

Type commands in the in-game chat:

| You type | What happens |
| --- | --- |
| \`!command\` | Runs the command and other players see it in chat |
| \`/command\` | Runs the command silently |

For example, \`!settings\` and \`/settings\` both open your settings menu, but only the first one shows up in chat.

## Commands worth knowing first

- \`!help\` (or \`!menu\`) opens the help menu.
- \`!settings\` opens your game settings. \`!set\`, \`!setting\`, \`!hud\` and \`!titan\` do the same.
- \`!inbox\` opens your website notifications.
- \`!hidechat\` hides or shows other players' chat for you.

## Where else to look

- The [Commands](/commands) page on the website is the quickest way to find something.
- The [commands docs](https://titan.tf/docs/commands) explain the commands in more detail, grouped by topic.

Commands are grouped by type, such as **General**, **Items**, **Casino**, **Webpage** and each game mode. Commands of the **Plus** type need [Titan+](/plus).

Related: [In-game settings](https://titan.tf/docs/getting-started/in-game-settings) · [Chat docs](https://titan.tf/docs/community/chat)
`,
		featured: false,
		legacy: true,
		number: 22,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "getting-started-commands",
		title: "Where can I find all the commands?",
	},
	{
		category: "getting-started",
		content: `You can colour any part of your in-game chat message by typing a backslash, a \`#\` and a six digit hex colour code right before the text.

## Colour only

Type \`\\#\` followed by a colour in the \`RRGGBB\` format:

- \`\\#FF0000Hello\` shows **Hello** in red.
- \`Hi \\#00FF00there\` shows "Hi" in your normal colour and "there" in green.

The colour applies from that point to the end of the message, or until the next colour code.

## Colour with transparency

Type \`\\##\` followed by eight hex digits in the \`RRGGBBAA\` format. The last two digits set the transparency, from \`00\` (invisible) to \`FF\` (fully visible):

- \`\\##FF000080Hello\` shows **Hello** in half transparent red.

## Tips

- Hex digits are \`0\` to \`9\` and \`A\` to \`F\`. If the code is not valid, it is shown as normal text.
- The backslash is required. A plain \`#FF0000\` is not turned into a colour.
- Any image editor or colour picker that shows hex codes will give you a code to use.
- If you have a chat dye equipped, it colours the start of your message, and your own codes take over from where you place them.

## Other ways to stand out

- Name tags, name dyes and chat dyes are items you equip in your [Loadout](/loadout).
- [Titan+](/plus) members can set a custom tag with \`!tag\` (or \`!t\`) and its colour with \`!tcolor\`.

Please keep colours readable. Chat still has to follow the [Rules](/rules).

Related: [Chat docs](https://titan.tf/docs/community/chat) · [Commands](/commands)
`,
		featured: false,
		legacy: true,
		number: 29,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "getting-started-custom-chat-colours",
		title: "Custom Chat Colors",
	},
	{
		category: "getting-started",
		content: `After your first sign-in, set up your profile and pick how the site looks. It takes a couple of minutes and everything can be changed later.

## The welcome screen

Until you finish setup, you see a **Welcome to the new site** screen at [/setup](/setup) and a matching card on the home page with a **Get started** button.

- **Go to Settings** takes you straight to your profile settings.
- **Skip** takes you to the home page. You can still change everything in [Settings](/settings).

## A good first checklist

1. **Pick a username** in [Settings > General](/settings/general). It is used for @mentions, so keep it short.
2. **Write a status and a biography** on the same page so other players know who you are.
3. **Choose a theme** in [Settings > Look & Feel](/settings/customization): light, dark or pure black, plus an accent colour.
4. **Check your privacy** in [Settings > Privacy & Trading](/settings/privacy). Your profile is public unless you make it private.
5. **Add your Steam trade URL** on the same page if you want to trade or use the gems exchange.
6. **Set your in-game options** in [Settings > Game](/settings/game), or type \`!settings\` in game.

## Then explore

- Say hello on the [activity feed](/) and follow players you know.
- Read the [Rules](/rules).
- Press **Ctrl K** to search for players, servers, items and pages.

Related: [Getting started docs](https://titan.tf/docs/getting-started) · [Commands](/commands)
`,
		featured: false,
		legacy: false,
		number: 101,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "getting-started-first-steps",
		title: "What should I do after signing in for the first time?",
	},
	{
		category: "getting-started",
		content: `You can change your in-game settings on the website under [Settings > Game](/settings/game), or in game by typing \`!settings\` in chat.

\`!set\`, \`!setting\`, \`!hud\` and \`!titan\` open the same menu. The in-game menu also has a **Web** entry that opens your settings on the website.

## How saving works

- Your settings are saved to your account, so they follow you to every server.
- If you change the same setting on the website and in game, the newest change wins.
- Changes made on the website apply after you reconnect to the server.

## What you can change

| Section | Examples |
| --- | --- |
| **General** | Third person, Pyrovision, particle effects, seasonal snow and fog |
| **Hud** | Target HUD, level HUD style and animation |
| **Center Panel** | How XP, gems and lucky coins you earn are shown: Off, All, Summary or Total |
| **Right Panel** | Spectators, supply faucets, reanimators, mission and job progress |
| **Chat** | Global chat, server chat, chat bubbles, tips, your chat prefix and short prefixes |
| **Notifications** | Items, players connecting, unread inbox, level ups, tank health |
| **Items** | Loadout preset, auto convert gems |
| **Sounds** | Custom item sounds and their volume |

## Things to watch out for

- **Custom item sounds** need the latest content pack from [Downloads](/downloads). Do not turn them on without it. This switch is on the website only.
- **Auto convert gems** turns the gems you earn on the servers into credits straight away.
- The **Titan+** chat prefix needs an active [Titan+](/plus), and staff prefixes need a staff role.
- The in-game HUD page can also hide your HUD, health, chat or crosshair. Those toggles are not saved to your account.

Related: [In-game settings docs](https://titan.tf/docs/getting-started/in-game-settings) · [Commands](/commands)
`,
		featured: false,
		legacy: false,
		number: 102,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "getting-started-in-game-settings",
		title: "How do I change my in-game settings?",
	},
	{
		category: "getting-started",
		content: `Yes. Everyone has to follow the [Rules](/rules), and they apply on the website, the forum, our game servers, Discord and our Steam group.

## What the rules cover

The rules page is split into sections:

- **Where the rules apply**
- **Everywhere**: rules for every part of Titan
- **Chat**
- **Names and profiles**
- **Game servers**
- **Website, forum and trading**
- **Discord and Steam group**
- **Reporting**
- **Enforcement and appeals**
- **Changes to the rules**

## Good to know

- Not knowing a rule is not an excuse. Please read the page before you play or post.
- Titan+ does not exempt you from any rule.
- The activity feed has its own short posting rules: no spamming, no NSFW or gore, no advertising and be nice. You agree to them before your first post.
- By signing in you also agree to the [Terms of Service](/terms) and the [Privacy Policy](/privacy).

## Reporting a player

Report a player at [Support, Report](/support/report) while signed in. Add their name and Steam identity, your evidence, what happened and any files that show it. Each report becomes a ticket for staff. For a post on the activity feed, you can also use **Report** in the post menu.

## If you were banned

Staff enforce the rules with bans, mutes and gags. Only bans you believe are mistaken can be appealed. If a ban stops you signing in, the site shows the reason, the end date and an appeal form, and your appeal becomes a support ticket.

Related: [Full rules in the docs](https://titan.tf/docs/rules)
`,
		featured: false,
		legacy: true,
		number: 16,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "getting-started-rules",
		title: "Are there rules to follow?",
	},
	{
		category: "getting-started",
		content: `You sign in to titan.tf with your Steam account. There is no separate Titan password to create or remember.

## Steps

1. Go to the [login page](/login).
2. Click **Sign in with Steam**.
3. Sign in on Steam's own page and confirm.
4. Steam sends you back to titan.tf, signed in.

Titan never sees your Steam password. Steam only tells us your Steam ID, and we read your display name, avatar and country from your public Steam profile.

By signing in you agree to the [Terms of Service](/terms), the [Privacy Policy](/privacy) and the [Rules](/rules).

## How long you stay signed in

A sign-in lasts 7 days and is extended while you keep using the site. You can see and sign out every device under [Settings > Sessions](/settings/sessions).

## Signing in from the game

The in-game browser can sign you in too. That sign-in is view only and ends after 2 hours. To change anything, sign in with Steam in a normal browser.

## If sign-in fails

| Message | What to do |
| --- | --- |
| Your sign-in session expired. Please try again. | Start again from the [login page](/login). |
| Steam could not verify your sign-in. | Try again. If Steam is having problems, wait a little and retry. |
| This account is banned. | Click **Details and appeal** to see the reason and appeal. |

## Signing out

Click your avatar in the top bar and choose **Sign out**.

Your Steam account cannot be unlinked, and we cannot recover a lost or stolen Steam account. Contact Steam Support for that.

Related: [Setting up your profile](/setup) · [Getting started docs](https://titan.tf/docs/getting-started) · Still stuck? [Open a ticket](/tickets/new)
`,
		featured: true,
		legacy: false,
		number: 103,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "getting-started-sign-in-with-steam",
		title: "How do I sign in?",
	},
	{
		category: "getting-started",
		content: `Titan.TF is a network of Team Fortress 2 community servers that has been running since 2015, with its own website at titan.tf. More than 440K unique players from over 200 countries have played with us.

## What makes it different

Our servers run our own plugins, and your progress follows you from server to server and onto the website. As you play you can earn:

- **XP and levels**
- **Credits** to spend in the [Shop](/shop)
- **Gems**, which drop while you play (not while AFK)
- **Lucky coins** and **chests**

## What the website offers

- A [Shop](/shop) and a player market for trading items
- An [activity feed](/) where you can post, comment and follow other players
- A [forum](/forum), events and leaderboards
- Player [profiles](/profiles) with your stats, items and achievements
- A [help center](/help) and [support tickets](/tickets/new)

## Your account

Your Steam account is your Titan account. There is no separate password. Use **Sign in with Steam** on the [login page](/login) and you are ready to go.

## Is it official?

No. Titan.TF is a community project and is not affiliated with Valve.

Related: [Sign in](/login) · [Rules](/rules) · [Getting started docs](https://titan.tf/docs/getting-started)
`,
		featured: true,
		legacy: true,
		number: 1,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "getting-started-what-is-titan",
		title: "What is Titan.TF?",
	},
];
