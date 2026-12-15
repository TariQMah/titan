// Help center pack: Reports. See ./types for how to edit.
import type { HelpPackArticle } from "./types";

export const reportsArticles: HelpPackArticle[] = [
	{
		category: "reports",
		content: `Report a bug or exploit on the [Reports](/support/report) page by choosing **Report a bug**. Describe step by step how to make it happen and add your evidence. You need to be signed in with Steam.

## On the website

1. Open [Reports](/support/report) and choose **Report a bug**.
2. **Evidence**: links to screenshots or video (YouTube, imgur, Dropbox) that show the bug.
3. **Description**: a detailed explanation, with the exact steps to make it happen again.
4. Choose **Submit report**.

This opens a **Bug Report** ticket. You can follow it under **My Reports**. You can send up to 5 player or bug reports every 10 minutes.

## In game

When you play on a Titan server you can also report a bug from chat:

- \`!report\` reports a bug.
- \`!reportmsg\` lets you explain the bug you reported.

## Writing a good bug report

- Say where it happened: which server, map or website page.
- List the steps in order, starting from something anyone can do.
- Say what you expected and what happened instead.
- Add a screenshot or a short video.

## Exploits

Report an exploit as soon as you find it, and keep it to yourself. Do not use it and do not share it with other players. Abusing a bug or exploit, even one you reported, results in a severe penalty.

## Bugs with items or orders

For problems with a purchase, an order or an item, a [support ticket](/tickets/new) in the matching category is often faster, because staff can check your account directly.

Related: [What happens after I report?](/help) · [Reporting docs](https://titan.tf/docs/help/reporting)
`,
		featured: false,
		legacy: false,
		number: 204,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "reports-bugs-and-exploits",
		title: "How do I report a bug or exploit?",
	},
	{
		category: "reports",
		content: `Report a player on the [Reports](/support/report) page: choose **Report a player**, fill in who they are and what they did, add your evidence and choose **Submit report**. You need to be signed in with Steam.

## Step by step

1. Open [Reports](/support/report) and choose **Report a player**.
2. **Name**: the name of the player or players you are reporting.
3. **Status output, Steam profiles or Steam IDs**: paste what identifies them. The easiest way is to type \`status\` into your TF2 console while they are on the server and copy the lines with their Steam ID (it looks like \`[U:1:...]\`).
4. **Evidence**: links to your video or screenshots, for example on YouTube, imgur or Dropbox.
5. **Description**: explain what the player did in the evidence and which rule they broke.
6. Choose **Submit report**.

Your report opens a **Player Report** ticket that staff review. You can follow it under **My Reports** on the same page.

## Before you submit

- Make sure you have evidence. Reports without it are rejected. See [What evidence should I include in a report?](/help).
- Check the [rules](/rules) so you can name the rule that was broken.
- You can send up to 5 player or bug reports every 10 minutes.

## Do not

- Force or trick a player into breaking a rule to get evidence. You will be banned instead.
- Use evidence against a player for anything other than reporting them.
- Report with false or misleading information.

## Need a moderator right now?

When you are on a Titan server, type \`/calladmin\` to call a moderator. Do not abuse it.

## Reporting a staff member

If a staff member is abusing their powers, report them the same way.

Related: [What happens after I report?](/help) · [Reporting docs](https://titan.tf/docs/help/reporting)
`,
		featured: true,
		legacy: false,
		number: 205,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "reports-how-to-report-a-player",
		title: "How do I report a player?",
	},
	{
		category: "reports",
		content: `Use the **Report** button on the post, comment or thread, write a short reason and send it. You need to be signed in with Steam.

## What you can report this way

- Posts and comments on the [activity feed](/activity)
- Comments on player profiles
- [Forum](/forum) threads and forum comments
- Trade posts and player jobs

## How to report

1. Find the **Report** button on the post, comment or thread.
2. In **Reason**, say what is wrong and which [rule](/rules) it breaks. You can write up to 2,000 characters.
3. Choose **Submit report**.

Your report opens a support ticket for staff, which you can see on your [Tickets](/tickets) page.

## Limits

- You can have one open report per post, comment or thread. If you try again, the site tells you that you have already reported it.
- You can send up to 10 of these reports every 10 minutes.

## Reporting the person instead

If the problem is a player's behaviour in game rather than one piece of content, use [Report a player](/support/report) so you can add their Steam ID and video or screenshots.

Related: [How do I report a player?](/help) · [Reporting docs](https://titan.tf/docs/help/reporting)
`,
		featured: false,
		legacy: false,
		number: 206,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "reports-report-a-post-or-thread",
		title: "How do I report a post, comment or forum thread?",
	},
	{
		category: "reports",
		content: `A support ticket is a private conversation between you and the Titan staff. Open one at [/tickets/new](/tickets/new) while signed in with Steam, and follow it on your [Tickets](/tickets) page.

## Opening a ticket

1. Go to [Tickets](/tickets) and choose **New ticket**.
2. **Category**: pick the one that fits best.
3. **Subject**: a short overview, up to 150 characters.
4. **Message**: describe the issue in detail with any evidence. Markdown works, up to 8,000 characters.
5. Choose **Open ticket**.

You can open up to 5 tickets every 10 minutes.

## Categories

| Group | Use it for |
|---|---|
| Behavioural Issues | Cheating, griefing, harassment, spam, abusive chat, abuse of power |
| Bug Reports | Bugs on the servers, website, forum, maps or Mann vs Machine |
| Exploits | Map, gamebreaking, website or forum exploits |
| Titan Plus | Titan+ not assigned, missing donation records |
| Bans | **Appeal a Ban** |
| Gems Exchange | A failed delivery or missing items |
| Titanium Items | Requesting a Titanium item |
| Staff Applications | Applying for a staff position |
| Other | Anything else |

Reporting a player or a bug? The [Reports](/support/report) page guides you through the evidence.

## Statuses

| Status | Meaning |
|---|---|
| Open | Waiting for staff. New tickets and tickets you just replied to are Open. |
| Support Reply | Staff replied. You get a notification. |
| Closed | The case is closed. |

## Closing and reopening

- Choose **Close ticket** when your issue is solved.
- If staff close it, you get a notification.
- A closed ticket is never final: reply to it to reopen it.

Reports, staff applications and sponsorship requests also open tickets, so they all show on the same page.

Related: [What happens after I report someone?](/help) · [Tickets docs](https://titan.tf/docs/help/tickets)
`,
		featured: false,
		legacy: false,
		number: 207,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "reports-support-tickets",
		title: "How do support tickets work?",
	},
	{
		category: "reports",
		content: `Include screenshots or video that clearly show the player breaking a rule, plus their Steam ID. Reports without evidence are rejected straight away.

## What we accept

| Type | Accepted? | Notes |
|---|---|---|
| Video | Yes | Required for hacking or aimbotting. Unlisted YouTube videos are fine. |
| Screenshots and images | Yes | Good for chat abuse, names and sprays. |
| Demo files | No | They take too long to review. |

## Taking screenshots

1. Press **F5** or **F12** in game.
2. In your Steam library, open Team Fortress 2, choose **View Screenshot Library**, then **Show on Disk**.
3. Upload the screenshots to an image host such as imgur and paste the links into **Evidence**.

## Recording video

1. Record full screen with any screen recorder.
2. Upload it to YouTube (unlisted is fine).
3. Paste the video link into **Evidence**.

## Getting the player's Steam ID

1. Enable the developer console under **Options**, **Keyboard**, **Advanced**.
2. Open the console, type \`status\` and press Enter.
3. Copy the text from \`[U:1:\` to \`]\` on the player's row, or screenshot the whole output.

You can also open their Steam profile from the scoreboard and copy the link.

## Rules for evidence

- Do not force anyone to break the rules to get evidence. You will be banned instead.
- Only use evidence to report, never against a player in other ways.
- Make sure everything you send is true to the best of your knowledge.

Related: [How do I report a player?](/help) · [Reporting docs](https://titan.tf/docs/help/reporting)
`,
		featured: false,
		legacy: false,
		number: 208,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "reports-what-evidence-to-include",
		title: "What evidence should I include in a report?",
	},
	{
		category: "reports",
		content: `Every report opens a private support ticket, and the staff are alerted so they can review it. You follow the report from that ticket, and you get a notification when staff reply or close it.

## Where to follow your report

- Player and bug reports are listed under **My Reports** on the [Reports](/support/report) page, with the ticket status.
- All reports, including reports of posts and threads, show on your [Tickets](/tickets) page.

Only you and the staff can see the ticket. The player you reported cannot.

## What the statuses mean

| Status | Meaning |
|---|---|
| Open | Waiting for staff. |
| Support Reply | Staff replied. You get a notification. |
| Closed | Staff have finished with it. You get a notification. |

## If staff ask for more

Staff may reply asking for a clearer video, a Steam ID or more detail. Reply in the same ticket. Your reply sets it back to Open.

## When a report is rejected

Reports are rejected when the evidence is missing or does not show the rule being broken. Demo files are not accepted. If you have better evidence, reply to the ticket, or file a new report with it.

## If a ticket is closed but you are not done

A closed ticket is never final. Reply to it to reopen it.

## Please do not

- File the same report again while one is open.
- Use the player's evidence against them anywhere else.
- Abuse a bug or exploit you reported.

Related: [How do I report a player?](/help) · [What are support tickets?](/help) · [Reporting docs](https://titan.tf/docs/help/reporting)
`,
		featured: false,
		legacy: false,
		number: 209,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "reports-what-happens-after-you-report",
		title: "What happens after I report someone?",
	},
];
