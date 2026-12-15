// Help center pack: Troubleshoot. See ./types for how to edit.
import type { HelpPackArticle } from "./types";

export const troubleshootArticles: HelpPackArticle[] = [
	{
		category: "troubleshoot",
		content: `Most often it is caused by having a lot of upgrades or by changing class between waves in Mann vs. Machine. In other cases the cause is unknown.

Titan's Mann vs. Machine moved to our sister community [Renown](https://renown.tf) on 30 Nov 2026. The tips below come from years of Titan MvM players and apply to any MvM server.

## Prevent it

- Only upgrade weapons you actually use. Upgrades on a melee you never pull out still count.
- Avoid changing class between waves. If you want to switch, go to an upgrade station first and press **Refund Upgrades**, then change class.

## Fix it after a disconnect

1. Before you reconnect, empty the loadout of the class you were playing: remove its weapons and cosmetics.
2. Reconnect and spawn as that same class.
3. Go to an upgrade station and press **Refund Upgrades**. This button does not work while a wave is running, so wait for the break.
4. Change to the class you want.

If you had very few upgrades and still got this disconnect, the cause may be the map itself, and there is nothing to fix on your side.

## Finding MvM

When you play on a Titan server, type \`!hop\` and pick **Mann vs. Machine: play on Renown** to join Renown's MvM server.

Related: [Machine Attacks](/help/article/30)
`,
		featured: false,
		legacy: true,
		number: 25,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "troubleshoot-buffer-overflow-net-message",
		title:
			"Why do I get disconnected with Buffer overflow in net message in MvM?",
	},
	{
		category: "troubleshoot",
		content: `Usually because the Titan content pack is missing or out of date. Titan only plays custom sounds for players who have the latest pack.

## How to tell

When you play on a Titan server without the pack, chat says you are unable to hear a sound because you have not installed the custom content pack, or have not updated it. At the end of a round, players with the pack also see either **Your content pack is up to date** or **A new content update was released**.

## 1. Install or update the content pack

1. Open [Downloads](/downloads).
2. Under **Titan DLC / Content Pack**, use **One-step install**. Your game connects to the content distributor, which installs the latest pack for you.
3. Restart Team Fortress 2 when it is done.

Joining the content distributor also switches custom item sounds back on for your account.

## 2. Check your sound settings

1. Sign in and open [Settings](/settings/game), then the **Game** tab.
2. Under **Sounds**, make sure **Custom Item Sounds** is on. This covers Battle Calls, Dispenser Themes and REMs.
3. Check that **Volume** is not set to 0%.

Only switch this on once you have the latest content pack. When a new content update is released, the sounds stay off for you until you update.

## 3. Restart the sound system

Open the developer console and type:

\`\`\`
snd_restart
\`\`\`

No console yet? Enable it in **Options** > **Keyboard** > **Advanced** > **Enable developer console**, then press the \`~\` key in game.

## Still silent?

Run the one-step install again and restart the game. If nothing helps, open a ticket at [/tickets/new](/tickets/new).

Related: [Where can I download the optional DLC?](/help/article/12)
`,
		featured: false,
		legacy: true,
		number: 11,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "troubleshoot-cant-hear-dlc-sounds",
		title: "Why can't I hear DLC sounds?",
	},
	{
		category: "troubleshoot",
		content: `On the [Downloads](/downloads) page. The Titan DLC (content pack) is free and optional, but you need it to see and hear custom content on Titan servers: item sounds, particles and models.

## Install the content pack

1. Open [Downloads](/downloads).
2. Under **Titan DLC / Content Pack**, press **One-step install**.
3. Steam opens Team Fortress 2 and connects you to the **Content Distributor** server, which downloads the pack for you. You only need to join once.
4. Restart the game when it is done.

You can also paste this into your browser to start the same install:

\`\`\`
steam://connect/download.titan.tf:11111
\`\`\`

## After installing

Joining the Content Distributor turns on **Custom Item Sounds** for your account. You can check it any time in [Settings](/settings/game) under **Game** > **Sounds**.

When a new content update is released, Titan servers tell you at the end of a round. Join the Content Distributor again to update.

## Other downloads

The same page also has HUDs and mods for Machine Attacks, the mysthud2 HUD, sprays, the brand kit and wallpapers. HUDs and mods go in your \`tf/custom\` folder. See [How do I find my tf folder?](/help/article/26) if you are not sure where that is.

Install guides for each download are in the [Downloads docs](https://titan.tf/docs/help/downloads).

Related: [Why can't I hear DLC sounds?](/help/article/11)
`,
		featured: true,
		legacy: true,
		number: 12,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "troubleshoot-download-optional-dlc",
		title: "Where can I download the optional DLC?",
	},
	{
		category: "troubleshoot",
		content: `Open it from Steam: right-click Team Fortress 2, choose **Manage**, then **Browse local files**, and open the \`tf\` folder inside.

## Steps

1. Open Steam and go to your **Library**.
2. Right-click **Team Fortress 2**.
3. Choose **Manage** > **Browse local files**.
4. A folder window opens. Double-click \`tf\`.

## Default location on Windows

If you installed Steam in the default place, the folder is here:

\`\`\`
C:\\Program Files (x86)\\Steam\\steamapps\\common\\Team Fortress 2\\tf
\`\`\`

If you moved your Steam library to another drive, the steps above still take you to the right place.

## Useful folders inside tf

| Folder | What goes there |
| --- | --- |
| \`custom\` | HUDs and mods. Create it if it is missing. |
| \`maps\` | Map files (\`.bsp\`). |
| \`cfg\` | Config files, such as \`autoexec.cfg\`. |
| \`download\` | Files the game downloaded from servers. |

Related: [Where can I download the optional DLC?](/help/article/12)
`,
		featured: false,
		legacy: true,
		number: 26,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "troubleshoot-find-tf-folder",
		title: "How do I find my tf folder?",
	},
	{
		category: "troubleshoot",
		content: `High ping usually comes from the route your internet provider (ISP) takes to reach the server, not from the server itself. The more stops (hops) your connection makes on the way, the longer each message takes.

## Check your own connection first

- Use a cable instead of Wi-Fi if you can.
- Close downloads, streams and updates running in the background.
- Pick a server close to you. A server on another continent always has higher ping.

## How the route affects ping

This is an example trace from a home Wi-Fi connection to a server. The route goes through a long list of hops before it reaches the destination, which adds latency.

![A trace route with many hops through the ISP network](https://media.titan.tf/legacy/discord/210139351600857089-813285988213587988-unknown.png)

The same trace taken through a VPN went a different way, with fewer hops and lower latency.

![A trace route through a VPN with fewer hops](https://media.titan.tf/legacy/discord/210139351600857089-813285683254788116-unknown.png)

## Should I use a VPN?

It depends. A VPN changes the route your traffic takes. Sometimes that route is shorter, sometimes it is longer, so it can lower or raise your ping. If you want to try one, compare your ping with and without it on the same server. Titan does not recommend any particular VPN service.

If your ping is only high on Titan servers and not on others in the same region, open a ticket at [/tickets/new](/tickets/new) and tell us which server and where you play from.
`,
		featured: false,
		legacy: true,
		number: 36,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "troubleshoot-high-ping",
		title: "Why is my ping high on Titan servers?",
	},
	{
		category: "troubleshoot",
		content: `Missing models (big red ERROR signs), purple and black checker textures or silent sounds usually mean your game did not download the server's custom files. Start with your download setting.

## 1. Allow downloads

1. In Team Fortress 2, open **Options** and go to the **Multiplayer** tab.
2. Find **When a game server tries to download custom content to your computer**.
3. Select **Allow all custom files from server**.
4. Click **Apply** and join the server again.

![The download setting in the Multiplayer options](https://media.titan.tf/legacy/discord/210139351600857089-806099337003532318-unknown.png)

## 2. Install the Titan content pack

Titan's custom item sounds, particles and models come with the free Titan content pack, and you need it to see and hear them. Open [Downloads](/downloads) and use **One-step install** under **Titan DLC / Content Pack**.

## 3. Report it

If everyone on the server sees the same missing file, the server is probably not sending it. That is a problem on our side, so please send a [bug report](/support/report?type=bug) with:

- the server and map you were on,
- what is missing (a model, texture or sound) and where you saw it.

Related: [Where can I download the optional DLC?](/help/article/12) and [Why can't I join because of a missing map?](/help/article/27)
`,
		featured: false,
		legacy: true,
		number: 28,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "troubleshoot-missing-files",
		title: "Why are models, textures or sounds missing?",
	},
	{
		category: "troubleshoot",
		content: `Your game is most likely set to block custom files from servers. Titan servers send you any map you do not have, but only if your game allows downloads.

## Allow downloads

1. In Team Fortress 2, open **Options** and go to the **Multiplayer** tab.
2. Find **When a game server tries to download custom content to your computer**.
3. Select **Allow all custom files from server**.
4. Click **Apply** and join the server again. The map starts downloading while you connect.

![The download setting in the Multiplayer options](https://media.titan.tf/legacy/discord/210139351600857089-806099337003532318-unknown.png)

## Download the map yourself

If the download still fails, get the map from its page in the [Map Database](/maps).

1. Search for the map name shown in the error.
2. On the map page, press **Download .bsp.bz2** (not every map has this button).
3. Extract the file with an archive tool such as 7-Zip. You get a \`.bsp\` file.
4. Move the \`.bsp\` file into the \`maps\` folder inside your \`tf\` folder.
5. Join the server again.

Not sure where your \`tf\` folder is? See [How do I find my tf folder?](/help/article/26)

## Still missing?

If the map is not in the Map Database or the download is broken, let us know through a [bug report](/support/report?type=bug) with the map name.

Related: [Why are models, textures or sounds missing?](/help/article/28)
`,
		featured: false,
		legacy: true,
		number: 27,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "troubleshoot-missing-map",
		title: "Why can't I join because of a missing map?",
	},
	{
		category: "troubleshoot",
		content: `Because your 0 key is not bound to the menu's last slot. Server menus, like the ones from \`!hop\` or \`!settings\`, use 0 for **Exit**, and that only works when 0 is bound to \`slot10\`.

## Fix it

1. Open the developer console with the \`~\` key.
2. Type this and press **Enter**:

\`\`\`
bind 0 "slot10"
\`\`\`

3. Open a menu again and press 0. It should close now.

No console yet? Turn it on in **Options** > **Keyboard** > **Advanced** > **Enable developer console**.

## Why it happens

Custom configs sometimes bind 0 to another action. The game then runs that action instead of closing the menu. The bind above puts 0 back on the menu slot, and the game saves it for next time.

If a config you installed keeps changing it back, add the same line to your \`autoexec.cfg\` in \`tf/cfg\`. See [How do I find my tf folder?](/help/article/26) to find it.

Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: true,
		number: 21,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "troubleshoot-pressing-0-does-not-close-menu",
		title: "Why does pressing 0 not close the menu?",
	},
	{
		category: "troubleshoot",
		content: `Use the [bug report form](/support/report?type=bug). Sign in with Steam, show how to make the bug happen, and staff follow up with you in a support ticket.

## What to send

1. **Evidence:** a link to a video or screenshots (YouTube, imgur, Dropbox and so on) that shows the bug step by step.
2. **Description:** what you did, what you expected and what happened instead. Name the server, the map and the time if the bug was in game.
3. Press **Submit report**.

## Exploits

Exploits go through the same form. Do not use an exploit or share it with other players: doing so still gets you a penalty, even if you report it.

To report a player or anything else, see [Reports](/support/report) and the [reporting docs](https://titan.tf/docs/help/reporting).

Related: [Why is this server running an older Titan version?](/help/article/4)
`,
		featured: false,
		legacy: false,
		number: 119,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "troubleshoot-report-a-bug",
		title: "How do I report a bug on a server or the website?",
	},
	{
		category: "troubleshoot",
		content: `Titan servers send custom maps and files through a fast download server (FastDL), so downloads are normally quick. If they crawl, the cause is usually your download setting or your connection.

## How it works

When you join a Titan server that runs a map you do not have, your game downloads it from Titan's FastDL server over the web instead of from the game server itself. That is much faster than the game's own slow transfer.

## Speed it up

1. **Allow all custom files.** In **Options** > **Multiplayer**, set **When a game server tries to download custom content to your computer** to **Allow all custom files from server** and click **Apply**. Other settings can block the files you need.
2. **Install the content pack.** The Titan DLC from [Downloads](/downloads) already holds the custom item sounds, particles and models, so there is less to fetch.
3. **Download big maps ahead.** Open the map in the [Map Database](/maps), press **Download .bsp.bz2**, extract it and put the \`.bsp\` in \`tf/maps\`.
4. **Check your connection.** Pause other downloads, streams and updates while you join.

## A download is stuck or fails

- Disconnect, wait a moment and join again.
- If one file always fails, send a [bug report](/support/report?type=bug) with the server, the map and the file name from the console.

Related: [Why can't I join because of a missing map?](/help/article/27)
`,
		featured: false,
		legacy: false,
		number: 120,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "troubleshoot-slow-downloads-fastdl",
		title: "Why are map and file downloads slow when I join?",
	},
	{
		category: "troubleshoot",
		content: `Restarting Windows Explorer fixes it in most cases. It is safe: your open programs and the game keep running, only the taskbar and desktop reload for a moment.

## Restart Windows Explorer

1. Right-click the taskbar and choose **Task Manager**. You can also press **Ctrl** + **Shift** + **Esc**.
2. Find **Windows Explorer** in the list of processes.
3. Right-click it and choose **Restart**.

The taskbar disappears for a second and comes back. Switch back to Team Fortress 2 and it should cover the whole screen again.

If it comes back later, restart Windows Explorer again, then switch to the game with **Alt** + **Tab**.

The same fix also works when the taskbar shows over fullscreen videos in your browser.

Still stuck? Open a ticket at [/tickets/new](/tickets/new).
`,
		featured: false,
		legacy: true,
		number: 18,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "troubleshoot-taskbar-overlapping-game",
		title: "Why is the Windows taskbar showing over my game?",
	},
];
