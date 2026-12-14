// Help center pack: Website. See ./types for how to edit.
import type { HelpPackArticle } from "./types";

export const websiteArticles: HelpPackArticle[] = [
	{
		category: "website",
		content: `The activity feed is the stream of posts on the [home page](/) where players share updates, comment and like. Sign in, type in the box at the top and click **Post**.

## Writing a post

1. Type your message in the box that says "What's happening?".
2. Click **Post**.
3. The first time, and again about once a week on each browser, you see the posting rules. Click **Agree and post** to send it.

A post can be up to 5,000 characters and a comment up to 2,000. Both support [formatting](/formatting) and emotes. Type \`@\` and a username to mention a player. Up to 10 mentioned players per post or comment get a notification.

## Posting rules

- **No spamming.** You cannot post the same thing twice within 24 hours.
- **No NSFW or gore.**
- **No advertising.** Trade adverts go on the [trade posts board](/market/posts) instead.
- **Be nice.**

## Feed tabs

| Tab | Shows |
| --- | --- |
| **Everything** | Player posts, new forum threads and posts the site makes for you |
| **Following** | Posts from players you follow, plus your own (signed in only) |
| **Posts only** | Player posts |

The site posts things like new blog posts and patch notes, giveaways, lottery results, looking for group parties and Titan+ purchases.

## Following players

- Open a player's profile and click **Follow**. They do not have to follow you back.
- Players who follow each other are **Friends**.
- You can follow up to 1,000 players.
- To unfollow, click **Following** or **Friends** again.

## Staying up to date

You are subscribed to your own posts and every post you comment on, so you get a notification for new comments. To stop, open the post's menu and choose **Unsubscribe**.

Related: [Help center](/help) · [Activity feed docs](https://titan.tf/docs/community/activity-feed) · [Rules](/rules)
`,
		featured: false,
		legacy: false,
		number: 197,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "website-activity-feed",
		title: "How does the activity feed work?",
	},
	{
		category: "website",
		content: `News, updates and articles are on the [Blog](/blog). Changes to the game servers and the site are listed under [Patch notes](/patches).

## Reading the blog

- Use the **Year** filter to jump to older posts.
- Sort by newest, oldest or title.
- Each post shows how long it takes to read.
- Use the **Patch notes** button at the top of the blog to switch to the patch notes.
- At the end of a post you can like it and move to the previous or next post.

## Get new posts as they come out

- **Activity feed**: every new blog post and patch note is announced on the [activity feed](/), so you see them while scrolling.
- **RSS**: click **RSS** at the top of the [Blog](/blog) to add the feed to your RSS reader.
- **Search**: press **Ctrl K** and type a few words. Blog posts and patch notes have their own result sections.

## Who writes the blog?

Blog posts and patch notes are written by the Titan team. Players cannot publish blog posts. If you want to share news with the community, write a post on the [activity feed](/) or start a thread on the [Forum](/forum).

Related: [Patch notes](/patches) · [Activity feed](/) · [Forum](/forum)
`,
		featured: false,
		legacy: false,
		number: 198,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "website-blog",
		title: "Where can I read Titan news and patch notes?",
	},
	{
		category: "website",
		content: `Open the menu (the three dots) on your post and choose **Edit** or **Delete**. You can only edit or delete your own posts.

## Edit a post

1. Click the menu on your post.
2. Choose **Edit**.
3. Change your text and click **Save changes**.

Edited posts show **edited** next to the time, so others know the post changed.

Only posts you wrote yourself can be edited. Posts the site makes for you, such as a giveaway or a Titan+ purchase, cannot.

## Delete a post

1. Click the menu on your post.
2. Choose **Delete**.
3. The site warns: "Your post will be permanently wiped from the activity feed."
4. Press and hold **Hold to delete** until it fills up.

Deleting is permanent. Neither you nor our staff can bring the post back, so use **Edit** if you only want to fix something.

## Comments

Comments cannot be edited. To change a comment, delete it and write a new one: open the comment's menu, choose **Delete** and confirm.

## Other options in the post menu

| Option | What it does |
| --- | --- |
| **Copy link** | Copies a link to the post |
| **Subscribe** / **Unsubscribe** | Turns notifications for new comments on or off |
| **Report** | Reports someone else's post to staff |

## Removed by staff

If a post breaks the [Rules](/rules), a moderator can remove it. It then shows "This post was deleted by an administrator." If you think that was a mistake, open a [support ticket](/tickets/new).

Related: [Help center](/help) · [Activity feed docs](https://titan.tf/docs/community/activity-feed)
`,
		featured: false,
		legacy: false,
		number: 199,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "website-edit-delete-post",
		title: "How do I edit or delete my post?",
	},
	{
		category: "website",
		content: `The site uses Markdown, so you add formatting by typing a few symbols around your text. The full list is on the [Formatting](/formatting) page.

## The basics

| You type | You get |
| --- | --- |
| \`**Bold**\` | **Bold** |
| \`*Italics*\` | *Italics* |
| \`~~Struck~~\` | ~~Struck~~ |
| \`> Quote\` | A quote |
| \`# Header\` | A header (up to six levels with \`######\`) |
| \`- Item\` | A bullet list |
| \`1. Item\` | A numbered list |
| \`- [ ] Task\` | A task list |
| \`---\` | A dividing line |
| \`[Text](https://link)\` | A link that opens in a new tab |

A single line break is kept, so you do not need empty lines between short lines. Tables in the Markdown table format work too.

## Extras

- **Emotes**: type the emote name between colons, like \`:Name:\`. See [Emotes](/emotes) for the list.
- **Images**: use \`![description](https://address)\`. The address must start with https.
- **Forum threads and items**: \`!thread <id>\` and \`!item <id>\` turn into links to that thread or item.
- **Mentions**: type \`@\` and a player's username. On the activity feed, up to 10 mentioned players per post or comment get a notification.

## Where each kind of formatting works

| Where | What works |
| --- | --- |
| Forum threads and forum comments | Everything, including spoilers, coloured text, centred text and YouTube videos |
| Activity posts and comments, bios, support tickets and more | Markdown, emotes, \`!thread\` and \`!item\` |
| Website chat | Plain text and emotes only |

The forum only tags are \`[spoiler]\`, \`[color: red]\` (also green, orange, blue, dark or light), \`[center]\` and \`[video]\`. Close each one with its matching end tag, such as \`[/spoiler]\`.

Raw HTML does not work anywhere. It shows up as plain text.

Related: [Formatting docs](https://titan.tf/docs/formatting) · [Forum](/forum)
`,
		featured: false,
		legacy: false,
		number: 200,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "website-formatting",
		title: "How do I format text in posts, comments and my bio?",
	},
	{
		category: "website",
		content: `Go to [Settings > Look & Feel](/settings/customization). Changes show at once in the preview, and most of them follow you to every device you sign in on.

For a quick switch, click your avatar in the top bar and use **Theme** or **Accent colour**.

## Theme

- **Accent colour**: colours buttons, links, badges and highlights. Pick from 12 accents. The first four are the TF2 team colours.
- **Appearance**:

| Option | Looks like |
| --- | --- |
| **System** | Follows your device's light or dark mode |
| **Light** | Light pages |
| **Dark** | Soft graphite |
| **Lights out** | Pure black, best on OLED screens |

- **Navigation bar**: keep the default or paint the top bar in a colour and shade. **Inverse** keeps the bar plain and colours its words and icons instead.

## Layout and extras

| Switch | What it does |
| --- | --- |
| **Boxed layout** | A narrower column for easier reading on wide screens |
| **Quiet look** | One calm column with plain text menus, your device's font and no side panels |
| **Page background** | Puts a scene you filmed in [Easy SFM](/sfm) behind every page |
| **Snow** | Falling snow from 1 December to 15 January |
| **Sounds** | Plays sounds when you open crates and buy things |

**Quiet look**, **Page background** and **Snow** are saved on the device you set them on, so set them again on other devices.

## Profile flair

The **Profile flair** card shows the hats, frames, backdrops, nameplates, name styles, banners and effects other players see on your profile. You equip them from your [Loadout](/loadout).

Turn off **Show other players' flair** if you prefer a cleaner page. Yours still shows to you. This switch is saved on this device.

Related: [Settings](/settings) · [Formatting guide](/formatting)
`,
		featured: false,
		legacy: false,
		number: 201,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "website-look-and-feel",
		title: "How do I change the site's theme, colours and layout?",
	},
	{
		category: "website",
		content: `Click **Notifications** (the bell) in the site menu, or the bell tab at the bottom of the screen on a phone. It opens your [Notifications](/notifications) page.

The bell shows a dot when something new arrives. Opening the page clears the badge.

## Categories

Notifications are sorted into categories, each with its own count. Pick one from the list to see only those:

**Trading**, **Market**, **Items**, **Forum**, **Activity**, **Arcade**, **Store**, **Support** and **Titan**.

For example, when someone follows you or @mentions you on the activity feed, you get a notification.

## Finding and tidying notifications

- Switch between all and **Unread** only.
- Use the search box to find a notification by its text.
- Filter by year and sort by **Newest first** or **Oldest first**.
- **Clear filters** resets everything.
- Mark a single notification as read or unread.
- **Mark all as read** clears every unread notification at once.
- Click **Load more** at the bottom to see older notifications.

## In game

Type \`!notifications\` in chat to open your website notifications from the server. \`!inbox\`, \`!mail\`, \`!noti\` and \`!notification\` do the same.

In [Settings > Game](/settings/game), the **Unread Inbox** option under **Notifications** reminds you in game when you have unread notifications.

Related: [Activity feed](/) · [Commands](/commands)
`,
		featured: false,
		legacy: false,
		number: 202,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "website-notifications",
		title: "Where do I find my notifications?",
	},
	{
		category: "website",
		content: `A post you deleted yourself cannot be restored, not by you and not by our staff. Deleting a post wipes it from the activity feed for good.

## Why there is no undo

When you choose **Delete** in a post's menu, the site asks you to confirm with "Your post will be permanently wiped from the activity feed." You have to press and hold **Hold to delete** to go ahead, so a single slip of the mouse cannot remove a post.

If you deleted a post by mistake, the only option is to write it again as a new post.

## If a moderator removed your post

Posts removed by staff show as **deleted by an administrator**. These are different: staff can review them and put them back if the removal was a mistake.

1. Copy the link to the post if you still have it.
2. Open a [support ticket](/tickets/new).
3. Explain which post it was and why you think it should come back.

Staff decide based on the [Rules](/rules), so a post that breaks them will stay removed.

## Avoid deleting by accident

- Need to fix a typo? Use **Edit** in the post menu instead of deleting. Edited posts show "edited" next to the time.
- Comments cannot be edited, only deleted, so check them before you send.

Related: [Help center](/help) · [Activity feed docs](https://titan.tf/docs/community/activity-feed)
`,
		featured: false,
		legacy: true,
		number: 14,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "website-restore-deleted-post",
		title: "How do I restore an accidentally deleted post?",
	},
	{
		category: "website",
		content: `Press **Ctrl K** (or **⌘K** on a Mac) on any page, or click **Search** in the menu. A search box opens where you can find players, servers, items and pages.

On a phone, tap the **Search** button in the top bar or the bottom tabs.

## What you can search for

Type at least 3 characters. Results are grouped into sections:

- **Players**
- **Servers**
- **Items**
- **Activity** posts
- **Forum** threads
- **Blog** posts
- **Patch notes**

The same box also lists site pages, so you can type "settings" or "shop" and jump straight there without using the menu.

## Using the search box

1. Open it with **Ctrl K**.
2. Start typing.
3. Use the arrow keys to move through the results and **Enter** to open one.
4. Press **Esc** to close it.

## See every result

Choose **See all results for** your search to open the full [Search](/search) page. It shows players, servers, items, posts and forum threads, and you can keep refining your search there.

## Tips

- Search for a player by their name. Their profile opens from the result.
- If nothing shows up, try a shorter or different word.
- A search can be up to 64 characters long.

Related: [Profiles](/profiles) · [Commands](/commands)
`,
		featured: false,
		legacy: false,
		number: 203,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "website-search",
		title: "How do I search the site?",
	},
];
