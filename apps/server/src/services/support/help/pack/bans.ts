// Help center pack: Bans. See ./types for how to edit.
import type { HelpPackArticle } from "./types";

export const bansArticles: HelpPackArticle[] = [
	{
		category: "bans",
		content: `You appeal a ban on the website by signing in with Steam: the refused sign-in takes you to your ban page, which has an appeal form. Only false bans can be appealed, so explain why the ban is wrong.

## How to appeal

1. Go to the [login page](/login) and choose **Sign in with Steam**.
2. Because your account is banned, sign-in is refused and you see **This account is banned.** Choose **Details and appeal**.
3. The ban page shows the reason, the ban ID and either **Permanent Ban** or the date it expires.
4. Under **Appeal this ban**, explain why the ban is wrong and include anything staff should check. Use at least 20 characters.
5. Choose **Send appeal**.

Your appeal becomes an **Appeal a Ban** support ticket and staff review it.

## Good to know

- The appeal link from the refused sign-in works for 1 hour. If it runs out, sign in with Steam again to get a fresh one.
- You can have one open appeal at a time. If you try again while one is open, the page tells you which appeal is already open.
- Once your ban is lifted, you can read the staff reply under [Tickets](/tickets).
- If you can still sign in (for example after a ban has ended), you can open an **Appeal a Ban** ticket yourself at [/tickets/new](/tickets/new).
- Do not use another account to get around a ban. That breaks the [rules](/rules).

## What makes a good appeal

- The ban ID shown on the ban page.
- What happened from your side, in a few clear sentences.
- Any screenshots or video that show the ban was a mistake.

Related: [What does a website ban do?](/help) · [Bans docs](https://titan.tf/docs/help/bans)
`,
		featured: true,
		legacy: true,
		number: 13,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "bans-how-to-appeal-a-ban",
		title: "How and where can I appeal a ban?",
	},
	{
		category: "bans",
		content: `Yes, in game. When you play on a Titan server, the chat filter gags you for 20 seconds if you keep sending the same line, and players can start a vote to mute someone. On the website there is no separate mute: only a ban stops you from posting.

## The anti-spam gag

The filter only looks at identical lines sent one after another:

| Copy of the same line | What happens |
|---|---|
| 1st to 3rd | Sent as normal |
| 4th and 5th | Not sent. You see a **WARNING** with the strikes you have left. |
| 6th | You are gagged for 20 seconds and see "Too many messages! Please wait a few seconds.." |

Sending a different message resets the count. A gag ends on its own and is not a ban.

## Vote mute

The **Vote** entry of the \`!help\` menu includes a vote to mute a player. Use it only for real chat abuse. Abusing the voting commands, including \`!votekick\` and \`!voteban\`, is against the [rules](/rules).

## Hiding chat yourself

If you just want some quiet, type \`!hidechat\` to hide other players' chat messages. Type it again to show them.

## On the website

- Website [chat](/chat) has a rate limit, so very fast messages are refused for a moment.
- Moderators can delete chat messages that break the rules.
- A banned account cannot post in chat, on the forum or anywhere else on the site.

## Someone is abusing chat

Use \`/calladmin\` in game to call a moderator, or [report the player](/support/report) with screenshots or video.

Related: [Is a game ban different from a website ban?](/help) · [Commands docs](https://titan.tf/docs/commands)
`,
		featured: false,
		legacy: false,
		number: 210,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "bans-mutes-and-gags",
		title: "Can I be muted or gagged?",
	},
	{
		category: "bans",
		content: `No. On Titan there is one kind of ban, and it covers both the website and our game servers at the same time.

## How it works

- A ban given on the website also blocks you from the game servers.
- A ban given by a moderator in game counts on the website too.
- When staff lift a ban, it is lifted in both places at once.

## Permanent or timed

Every ban is one of two types:

| Type | What you see |
|---|---|
| Permanent | **Permanent Ban** on your ban page |
| Timed | The date and time the ban expires |

A timed ban ends on its own when the time runs out. You do not need to do anything.

## Where to see your ban

Sign in with Steam on the [login page](/login). The refused sign-in links to your ban page, which shows the reason, the ban ID and the expiry. Only you and the staff can see the reason.

## What a ban is not

A short **gag** from the in-game anti-spam filter only stops you chatting for a few seconds. It is not a ban. See [Can I be muted or gagged?](/help).

## Think the ban is wrong?

Only false bans can be appealed. Follow the steps in [How and where can I appeal a ban?](/help).

Related: [What happens when I am banned?](/help) · [Bans docs](https://titan.tf/docs/help/bans)
`,
		featured: false,
		legacy: false,
		number: 211,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "bans-website-vs-game-bans",
		title: "Is a game ban different from a website ban?",
	},
	{
		category: "bans",
		content: `When you are banned, you are signed out of titan.tf, you cannot sign in again, and you are kicked from our game servers until the ban ends.

## On the website

- You are signed out on every device.
- **Sign in with Steam** is refused with the message **This account is banned.**
- The **Details and appeal** link opens a page titled **You Are Banned From this Website**. It shows the reason, the ban ID, and either **Permanent Ban** or the date the ban expires.
- Only you and the staff can see the reason.

## On the game servers

When you join a Titan server while banned, you are kicked. The kick message shows the reason and the expiry, and points you to titan.tf/support.

## What you keep

A ban does not by itself remove your credits, gems, items or Titan+ time. They are still on your account when the ban ends.

If you pay for Titan+ by card subscription and the ban is permanent, or is still running when your paid period ends, the subscription is set to end at the end of that period so it does not renew. If the ban ends first, the subscription is left as it is.

## When does it end?

- A **timed** ban ends on its own at the expiry time. Sign in with Steam again after that.
- A **permanent** ban stays until staff lift it.

## Rules while banned

Do not use another account to get around a ban. You are expected to sit out the full ban.

## Think it is a mistake?

Only false bans can be appealed. See [How and where can I appeal a ban?](/help).

Related: [Bans docs](https://titan.tf/docs/help/bans) · [Rules](/rules)
`,
		featured: false,
		legacy: false,
		number: 212,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "bans-what-happens-when-banned",
		title: "What happens when I am banned?",
	},
];
