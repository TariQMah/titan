// Help center pack: Community (part 2 of 2). See ./types for how to edit.
import type { HelpPackArticle } from "./types";

export const community2Articles: HelpPackArticle[] = [
	{
		category: "community",
		content: `[Votes](/votes) are community polls where players help make decisions together. You get one normal vote per poll, and any signed-in player can start a vote with a voting ticket.

## The voting board

The board shows **Featured** votes picked by moderators first, then open and closed votes.

## Voting

- You get **one normal vote** per poll. If the poll allows **Multiple Choice**, that vote can pick several options.
- On the board, a poll's results show after you vote.
- Some polls pay a random amount of credits for your normal vote, within the range shown on the poll. Only the site owner can set a payout.
- Every poll has a discussion thread.

### Voting tickets

A voting ticket is an item in your inventory. On polls that **Allow Voting Tickets**, a ticket gives an extra vote for an option:

- One ticket is used per option you vote for.
- Ticket votes are counted and shown separately from normal votes.
- Ticket votes do not pay out.

## Creating a vote

1. Open [New vote](/votes/new) while signed in.
2. Fill in the **Question** (up to 200 characters). A banner, **Details** (Markdown) and up to 20 **Tags** are optional.
3. Add your options. The form starts with two.
4. Set an end date, or tick **No End**.
5. Tick **Multiple Choice** or **Allow Voting Tickets** if you want them.
6. Choose **Create**. It costs 1 voting ticket.

You can create up to 10 votes an hour. You can edit, close or delete your own votes, but options lock once people start voting.

## Statuses

| Status | Meaning |
|---|---|
| Pending | Not reviewed yet |
| Accepted | Accepted by a moderator. The author can no longer close it. |
| Closed | Closed by its author |
| Closed by Mod | Closed by a moderator, with a reason sent to the author |

You get a notification when a moderator accepts or closes your vote.

Related: [Votes docs](https://titan.tf/docs/community/votes)
`,
		featured: false,
		legacy: false,
		number: 192,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "community-votes",
		title: "How do community votes work?",
	},
	{
		category: "community",
		content: `The website [chat](/chat) lets you talk with other players from your browser. Sign in with Steam to read and send messages.

## Channels

- **Global** is the main channel for everyone. You can open it directly at [/chat?channel=global](/chat?channel=global).
- Each game server has its own channel as well.

Messages sent from the website are marked **(Web)** in game, so players can tell where they came from.

## Sending messages

- Press **Enter** to send, or **Shift+Enter** for a new line.
- Messages can be up to 500 characters.
- You can send up to 8 messages every 10 seconds. Slow down if a message is refused.

## Emotes

Add an emote by typing its name between colons, like \`:name:\`, or pick one from the emote menu. The menu has **My Emotes**, **My Favourites** and **All Emotes**. See [How do emotes work?](/help) to make your own.

## Badges

Staff and Titan+ members show a badge next to their name: **Mod**, **Admin**, **Chief Admin** or **Titan+**.

## Mini chat on the home page

On a wide screen, the side panel of the home and activity pages has a small chat. Use **Open in Chat** to open the same channel on the chat page, or **Pop out** to move it to a panel in the bottom right corner of the window, which you can fold away and bring back.

## Rules

The [rules](/rules) apply in chat too. Moderators can delete messages that break them, and banned accounts cannot post. If someone is abusing chat, [report them](/support/report) with screenshots.

Related: [Chat docs](https://titan.tf/docs/community/chat)
`,
		featured: false,
		legacy: false,
		number: 193,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "community-website-chat",
		title: "How does the website chat work?",
	},
	{
		category: "community",
		content: `A [collection](/workshop/collections) is your own ordered list of Workshop submissions, such as a map pack, a set of cosmetics or a shortlist for the next vote. Anyone signed in can make one.

## Making a collection

- Choose **New collection** on the Collections page, or
- Open any submission and choose **Add to collection** (on its page, or behind the three dots on its card). The dialog shows which of your collections already hold it, and lets you start a new one.

Each collection has a **title**, a Markdown **description** and an optional **cover** image. Without a cover, it shows the thumbnails of its first four items.

## Public or unlisted

| Visibility | Who can find it |
|---|---|
| Public | Listed on the Collections page and reachable from your profile |
| Unlisted | Not listed anywhere. Only people with the link can open it. |

Use **Share link** to copy a collection's address.

## Ordering and removing

On your collection's page, the arrows under each card move it earlier or later, and the cross removes it. Changes save straight away.

## Limits

- Up to 50 collections per player.
- Up to 200 submissions per collection, each one only once.
- Closed submissions cannot be added. If a submission is closed or deleted later, visitors no longer see it, but you still see its slot so you can remove it.

## Browsing collections

The Collections page sorts by **Top** (the combined score of the submissions inside), **New** or **Most favourited**, and you can search by title and description. **Mine** lists your own, unlisted ones included. Staff pick some public collections for the **Featured** row.

Signed-in players can favourite collections. Deleting a collection removes the list for everyone, but the submissions stay in the Workshop.

Related: [How do Workshop voting and favourites work?](/help) · [Workshop docs](https://titan.tf/docs/community/workshop)
`,
		featured: false,
		legacy: false,
		number: 194,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "community-workshop-collections",
		title: "How do Workshop collections work?",
	},
	{
		category: "community",
		content: `Sign in with Steam, open [New submission](/workshop/new), pick a type, fill in the form and submit. You need at least 10 gems in your balance, but they are not spent.

## What you can submit

| Type | You provide |
|---|---|
| **Item** | Item type, name, rarity, description, image and suggested price |
| **Weapon** | Slot, rarity, classes, name, description, image and its stat changes |
| **Map** | Map types, screenshots and the download |
| **Mission** | Mission types, screenshots and files |
| **Other** | Anything else |

Name tags, dyes, chat lines and sounds are made in the [Item Designer](/workshop/designer), which gives you a live preview.

## Steps

1. Open [/workshop/new](/workshop/new) and choose the type.
2. Give it a title. You can also add a thumbnail, a Markdown description, up to 20 tags, up to 20 screenshots and a link to the original source.
3. Turn off **I am the creator** if you are sharing someone else's work. You are then shown as **Reuploader** instead of **Creator**.
4. Choose **Submit**. The button shows the 10 gems needed and your balance.

You can submit up to 10 times an hour.

## What happens next

Other players vote on your submission and discuss it in its thread. Each submission also has a changelog.

| Status | Meaning |
|---|---|
| Pending | Open for votes and feedback |
| Accepted | Officially accepted into Titan. You get a notification. |
| Closed by the moderating team | Closed by a moderator, with a reason. You get a notification. |
| Closed by the author | You closed it yourself. |

## Tips

- Clear screenshots get more votes.
- Explain what makes your idea fun or useful in the description.
- Only submit work you made or have permission to share, and credit the creator.

Related: [How does Workshop voting work?](/help) · [Workshop docs](https://titan.tf/docs/community/workshop)
`,
		featured: false,
		legacy: false,
		number: 195,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "community-workshop-submit",
		title: "How do I submit something to the Workshop?",
	},
	{
		category: "community",
		content: `Every [Workshop](/workshop) submission has an up arrow, a score and a down arrow, and a star to save it to your favourites. Voting tells staff what players want in the game.

## Voting

- You have **one vote** per submission: up, down or none.
- Press the other arrow to switch your vote, or the same arrow again to take it back.
- The score is upvotes minus downvotes. The submission's page also shows both counts and the share of upvotes.
- You cannot vote on your own submission.
- Votes pay nothing to you or the author.

## Sorting the Workshop

| Sort | Order |
|---|---|
| **Top** | Highest score first |
| **Best** | Highest share of upvotes, adjusted so a few votes do not beat many |
| **New** | Newest first (the default) |
| **Most favourited** | Most favourites first |
| **Most viewed** | Most page views first |
| **Oldest**, **A to Z**, **Z to A** | As named |

You can also filter by type and to submissions **by me**, **by others** or **my favourites**.

## Favourites

1. Press the **star** on a card, or **Favourite** on a submission's page.
2. Find it later in [My favourites](/workshop/favourites), newest first.
3. Press the star again to remove it.

Good to know:

- Only you see your favourites list. Everyone sees how many players favourited a submission.
- You can keep up to 500 favourite submissions and up to 500 favourite collections.
- A deleted submission drops out of your list.

Want to group submissions and share them? See [How do Workshop collections work?](/help).

Related: [Workshop docs](https://titan.tf/docs/community/workshop)
`,
		featured: false,
		legacy: false,
		number: 196,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "community-workshop-voting-favourites",
		title: "How do Workshop voting and favourites work?",
	},
];
