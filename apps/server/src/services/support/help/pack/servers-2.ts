// Help center pack: Servers & Maps (part 2 of 2). See ./types for how to edit.
import type { HelpPackArticle } from "./types";

export const servers2Articles: HelpPackArticle[] = [
	{
		category: "servers",
		content: `Type \`!version\` (or \`!v\`) in chat on any Titan server. The server replies with the build it is running and whether a newer one exists.

The game description in the Steam server browser no longer shows a version number. It shows the server's game mode instead.

## What \`!version\` tells you

| Reply | Meaning |
| --- | --- |
| **Server is running on build ...** | The Titan version this server runs right now, and the commit it was built from when the build has a separate number. |
| **Server is running the latest build on the network.** | Nothing to worry about: the server is up to date. |
| **A newer build was found on the network ...** | An update is out and the server installs it by itself. See [This server is running an older Titan version](/help/article/4). |
| **Server is running a build newer than the network's ...** | The server is testing a build that is not out yet. There is nothing to install. |
| **Server is running on a development build.** | The server is testing a build. Once a stable build is out, it goes back to it at the next map change. |
| **Attempting to discover newer builds on the global network..** | The server has not heard about the latest build yet. Try again in a minute. |

You can also type the command in the developer console as \`sm_version\`.

## What the game description shows

The game description column in the server browser shows the server's game mode. Wave-based modes add the current wave, for example **(Wave 3/7)**, and servers that rotate several modes add **(Multi-Mod)**.

Related: [What do the numbers in a Titan version mean?](/help/article/2)
`,
		featured: false,
		legacy: true,
		number: 3,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "servers-version-in-game-description",
		title: "How do I check which Titan version a server runs?",
	},
	{
		category: "servers",
		content: `A Titan version is read from left to right as **major.minor.revision**, with an optional fourth number, the **build**: **major.minor.revision.build**.

| Part | Example | What it means |
| --- | --- | --- |
| Major | **2**.1.100 | A new generation of Titan. It changes rarely. |
| Minor | 2.**1**.100 | A big update within that generation. |
| Revision | 2.1.**100** | A patch. Patch notes are numbered this way, for example Patch 2.1.100. |
| Build | 2.1.100.**4** | A smaller server build inside a patch. It goes up as changes are deployed. |

## How versions are compared

When a server checks for updates, it compares the numbers one part at a time, starting with the major number. A higher number in an earlier part always wins, so 2.2.0 is newer than 2.1.100.

## Development builds

A version with a word after the numbers, such as \`-dev\`, is a development build used for testing. A server running one tells you so when you type \`!version\`, and it goes back to the stable build at the next map change.

Related: [How do I check which version a server runs?](/help/article/3) and the [patch notes](/patches).
`,
		featured: false,
		legacy: true,
		number: 2,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "servers-version-numbers",
		title: "What do the numbers in a Titan version mean?",
	},
	{
		category: "servers",
		content: `Every patch note is on the [Patch Notes](/patches) page. It lists each change to the servers and the site, newest first.

## Finding a patch

1. Open [Patch Notes](/patches).
2. Pick a patch card. Each card shows the patch number and, when it has one, its name.
3. Read the full notes on the patch's own page. Use the links at the bottom to step to the previous or next patch.

You can also open a patch directly by its number: \`/patches/2.1.100\` opens Patch 2.1.100.

## Older patches

Patch notes from before version 2.1 were posted in the Titan Steam group. Press **Before 2.1** on the Patch Notes page, or open the [Steam group discussions](https://steamcommunity.com/groups/titantf/discussions).

## Changes before a patch note

Small changes go out to the servers as they are ready and are collected into a patch note later. To follow them as they happen, watch the dev log on the [forum](/forum) and Discord.

Related: [What do the numbers in a Titan version mean?](/help/article/2)
`,
		featured: false,
		legacy: true,
		number: 5,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "servers-where-are-patch-notes",
		title: "Where can I find the patch notes?",
	},
];
