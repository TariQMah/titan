// Slash commands: leaderboards, a player's rank, and the Discord to Steam link.
//
// Discord POSTs each interaction to the bot (server.ts), which verifies the
// signature and calls handleInteraction() here. Every command works in a
// server, in a DM with the bot and, when a user installed the app, in any DM
// or group DM (definitions.ts): the caller is `member.user` in a server and
// `user` everywhere else. /rank and /leaderboard answer with an image card
// (cards/), the others with text. Linking itself stays on the
// website (Settings > Connections, Discord OAuth), so a link always proves
// both the Steam sign-in and the Discord account. The bot only reads that
// link through the backend, and can remove the caller's own link or change
// the caller's own sharing setting.
//
// Privacy: /rank user shows another user only after that user turned sharing
// on (/sharing, off by default). Not linked, sharing off and a private profile
// all get the same reply, so the reply says nothing about the user. With user
// install, /rank user also works in DMs, so sharing means "anyone who uses
// /rank user on you", and the wording says so.
//
// Every reply sets allowed_mentions to none and escapes player names, so a
// name can never ping @everyone or carry a masked link.
import { z } from "zod";

import type { Backend, LeaderboardRow, PlayerCard, Sharing } from "./backend";
import type { CardSpec } from "./cards/frame";
import type { Board, SharingState } from "./definitions";
import { BOARD_TITLES, BOARDS, SHARING_STATES } from "./definitions";
import { cleanName, countryCode, num } from "./text";

/* ------------------------------ Discord types ----------------------------- */

export const InteractionType = { Command: 2, Ping: 1 } as const;
export const ResponseType = {
	ChannelMessage: 4,
	DeferredChannelMessage: 5,
	Pong: 1,
} as const;
const EPHEMERAL = 64;
/** A Discord user id (snowflake). */
const SNOWFLAKE = /^\d{15,22}$/u;

const optionSchema = z.object({
	name: z.string(),
	type: z.number(),
	value: z.unknown().optional(),
});

const discordUser = z.object({ id: z.string().regex(SNOWFLAKE) });

export const interactionSchema = z.object({
	/** For editing the reply through the interaction webhook (cards/deliver.ts). */
	application_id: z.string().max(32).nullish(),
	data: z
		.object({
			name: z.string(),
			options: z.array(optionSchema).optional(),
		})
		.optional(),
	/** The server the command ran in. Absent in a DM. */
	guild_id: z.string().regex(SNOWFLAKE).nullish(),
	/** Discord's id of this interaction, unique per interaction (replay.ts). */
	id: z.string().regex(SNOWFLAKE),
	/** Only in a server. */
	member: z.object({ user: discordUser }).nullish(),
	/**
	 * The interaction's webhook token: a credential for 15 minutes. Checked
	 * where it is used (cards/deliver.ts) and never logged.
	 */
	token: z.string().max(1000).nullish(),
	type: z.number().int(),
	/** Only outside a server (DMs, group DMs). */
	user: discordUser.nullish(),
});
export type Interaction = z.infer<typeof interactionSchema>;

export interface InteractionResponse {
	/**
	 * An image card to send in place of the embeds (cards/deliver.ts). Never
	 * sent to Discord as is: toWire() drops it.
	 */
	card?: CardSpec;
	data?: {
		allowed_mentions: { parse: never[] };
		components?: unknown[];
		content?: string;
		embeds?: unknown[];
		flags?: number;
	};
	type: number;
}

/** The response as Discord takes it. */
export const toWire = (r: InteractionResponse): InteractionResponse =>
	r.data ? { data: r.data, type: r.type } : { type: r.type };

/* --------------------------------- helpers -------------------------------- */

const MARKDOWN_RE = /[\\*_~`|>#[\]()<@:-]/gu;

/**
 * Player text as plain Discord text: no markdown, links, mentions, emoji codes
 * or direction overrides.
 */
export function escapeName(name: string): string {
	return cleanName(name).replace(MARKDOWN_RE, (ch) => `\\${ch}`) || "Unnamed";
}

const flag = (code: string | null | undefined) => {
	const cc = countryCode(code);
	return cc ? `:flag_${cc}: ` : "";
};

const reply = (
	body: Omit<NonNullable<InteractionResponse["data"]>, "allowed_mentions">,
	ephemeral = false
): InteractionResponse => ({
	data: {
		allowed_mentions: { parse: [] },
		...body,
		...(ephemeral ? { flags: EPHEMERAL } : {}),
	},
	type: ResponseType.ChannelMessage,
});

const notice = (content: string) => reply({ content }, true);

const linkButton = (label: string, url: string) => ({
	components: [{ label, style: 5, type: 2, url }],
	type: 1,
});

function option(i: Interaction, name: string): unknown {
	return i.data?.options?.find((o) => o.name === name)?.value;
}

const invoker = (i: Interaction) => i.member?.user ?? i.user ?? null;

export function leaderboardLine(board: Board, r: LeaderboardRow): string {
	const name = escapeName(r.name);
	if (board === "countries") {
		return `**${r.rank}.** ${flag(r.countryCode)}${name} · ${num(r.score)} XP · ${num(r.players)} players`;
	}
	if (board === "dodgeball") {
		return `**${r.rank}.** ${name} · ${num(r.skillRating)} SR · ${num(r.topSpeed)} mph`;
	}
	return `**${r.rank}.** ${flag(r.countryCode)}${name} · Lv ${r.level ?? 0} · ${num(r.score)} XP · ${(r.kdr ?? 0).toFixed(2)} KDR`;
}

/* --------------------------------- commands -------------------------------- */

export interface CommandDeps {
	backend: Backend;
	/** Embed colour as a number (0xRRGGBB). */
	color: number;
	siteName: string;
	/** Public website origin, no trailing slash. */
	siteUrl: string;
}

export type InteractionHandler = (
	i: Interaction,
	onError?: (err: unknown, command: string) => void
) => Promise<InteractionResponse>;

const TOP = 10;

export function createCommands(deps: CommandDeps): InteractionHandler {
	const { backend, color, siteName } = deps;
	const site = (path: string) => `${deps.siteUrl}${path}`;
	/** The website as the cards show it, e.g. titan.tf. */
	const siteHost = new URL(deps.siteUrl).host;
	const settingsUrl = site("/settings/connections");

	async function leaderboard(i: Interaction): Promise<InteractionResponse> {
		const raw = option(i, "board");
		const board: Board = BOARDS.includes(raw as Board)
			? (raw as Board)
			: "overall";
		const rows = (await backend.leaderboard(board)).slice(0, TOP);
		const path =
			board === "overall" ? "/leaderboards" : `/leaderboards/${board}`;
		const response = reply({
			components: [linkButton("Full leaderboard", site(path))],
			embeds: [
				{
					color,
					description: rows.length
						? rows.map((r) => leaderboardLine(board, r)).join("\n")
						: "No players yet.",
					title: `${siteName} · ${BOARD_TITLES[board]}`,
					url: site(path),
				},
			],
		});
		// An empty board has nothing to draw: the embed says so.
		return rows.length
			? {
					...response,
					card: { board, kind: "leaderboard", rows, site: siteHost },
				}
			: response;
	}

	function rankEmbed(p: PlayerCard, ephemeral = false): InteractionResponse {
		const profileUrl = site(`/u/${p.steamId}`);
		const fields = [
			{
				inline: true,
				name: "Rank",
				value: `#${num(p.rank.overall)} of ${num(p.rank.total)}`,
			},
			...(p.country && p.rank.country !== null
				? [
						{
							inline: true,
							name: "Country rank",
							value: `${flag(p.country.code)}#${num(p.rank.country)} in ${escapeName(p.country.name)}`,
						},
					]
				: []),
			{ inline: true, name: "Level", value: String(p.level) },
			{ inline: true, name: "XP", value: num(p.score) },
			{ inline: true, name: "Kills", value: num(p.kills) },
			{ inline: true, name: "KDR", value: p.kdr.toFixed(2) },
		];
		const avatar = p.avatar?.startsWith("https://") ? p.avatar : undefined;
		const response = reply(
			{
				components: [linkButton("View profile", profileUrl)],
				embeds: [
					{
						color,
						fields,
						...(avatar ? { thumbnail: { url: avatar } } : {}),
						title: escapeName(p.name),
						url: profileUrl,
					},
				],
			},
			ephemeral
		);
		return { ...response, card: { kind: "rank", player: p, site: siteHost } };
	}

	const howToLink = `sign in to ${siteName} with Steam, open Settings > Connections and press Connect next to Discord.`;

	const notLinked = (lead: string) =>
		reply(
			{
				components: [linkButton("Link my accounts", settingsUrl)],
				content: `${lead} To link it, ${howToLink}`,
			},
			true
		);

	async function rankByName(raw: string): Promise<InteractionResponse> {
		const query = raw.slice(0, 64);
		const found = await backend.player(query);
		// One answer for "no such player" and "private profile".
		return found.status === "ok"
			? rankEmbed(found.player)
			: notice(
					`No player found for "${escapeName(query)}". Private profiles are not shown.`
				);
	}

	async function rank(i: Interaction): Promise<InteractionResponse> {
		const me = invoker(i);
		const userOpt = option(i, "user");
		const playerOpt = option(i, "player");

		if (typeof playerOpt === "string" && playerOpt.trim()) {
			return rankByName(playerOpt.trim());
		}

		const targetId = typeof userOpt === "string" ? userOpt : me?.id;
		if (!(targetId && SNOWFLAKE.test(targetId))) {
			return notice("Tell me which player: use the user or player option.");
		}
		const self = targetId === me?.id;
		const found = await backend.linked(targetId, self);
		if (found.status === "ok") {
			// The owner of a private profile still sees their own numbers, privately.
			return rankEmbed(found.player, found.player.private);
		}
		if (self) {
			return notLinked(
				"Your Discord is not linked to a Steam account yet. You can also look someone up with the player option."
			);
		}
		// The same words whether the user is not linked, keeps sharing off or
		// has a private profile: the reply must not tell which.
		return notice(
			`There is no rank to show for <@${targetId}>. Someone shows up here only after linking a Steam account and turning sharing on with /sharing, and never with a private profile.`
		);
	}

	async function link(i: Interaction): Promise<InteractionResponse> {
		const me = invoker(i);
		if (!me) {
			return notice("Could not read your Discord account.");
		}
		const found = await backend.linked(me.id, true);
		if (found.status === "ok") {
			const p = found.player;
			return reply(
				{
					components: [linkButton("View profile", site(`/u/${p.steamId}`))],
					content: `Your Discord is linked to **${escapeName(p.name)}** (SteamID ${p.steamId}). Others can see it with /rank user only if you turn sharing on with /sharing. Use /unlink to remove the link.`,
				},
				true
			);
		}
		return reply(
			{
				components: [linkButton("Link my accounts", settingsUrl)],
				content: `To link your Discord to your Steam account: ${howToLink} Discord asks you to approve, and the link is done. Nobody can look you up with /rank user until you turn sharing on with /sharing.`,
			},
			true
		);
	}

	async function unlink(i: Interaction): Promise<InteractionResponse> {
		const me = invoker(i);
		if (!me) {
			return notice("Could not read your Discord account.");
		}
		// Only ever the caller's own id, taken from the signed interaction.
		const removed = await backend.unlink(me.id);
		return notice(
			removed
				? "Done. Your Discord is no longer linked to your Steam account. Use /link to link it again."
				: "Your Discord is not linked to any Steam account."
		);
	}

	const sharingNotice = (state: Sharing): InteractionResponse => {
		if (!state.linked) {
			return notLinked(
				"Your Discord is not linked to a Steam account, so there is nothing to share."
			);
		}
		return notice(
			state.shared
				? "Sharing is on. Anyone who uses /rank user on you, in a server or a DM, sees your Steam name, SteamID and stats. A private profile stays hidden. Turn it off with /sharing state:Off."
				: "Sharing is off. Nobody can look you up with /rank user. Turn it on with /sharing state:On."
		);
	};

	async function sharing(i: Interaction): Promise<InteractionResponse> {
		const me = invoker(i);
		if (!me) {
			return notice("Could not read your Discord account.");
		}
		const raw = option(i, "state");
		if (raw === undefined) {
			return sharingNotice(await backend.sharing(me.id));
		}
		if (!SHARING_STATES.includes(raw as SharingState)) {
			return notice("Choose On or Off.");
		}
		// Only ever the caller's own id, taken from the signed interaction.
		return sharingNotice(await backend.setSharing(me.id, raw === "on"));
	}

	const handlers: Record<
		string,
		(i: Interaction) => Promise<InteractionResponse>
	> = { leaderboard, link, rank, sharing, unlink };

	/** Answer one verified interaction. Never throws: failures become a private notice. */
	return async (i, onError) => {
		if (i.type === InteractionType.Ping) {
			return { type: ResponseType.Pong };
		}
		if (i.type !== InteractionType.Command || !i.data) {
			return notice("This action is not supported.");
		}
		const handler = Object.hasOwn(handlers, i.data.name)
			? handlers[i.data.name]
			: undefined;
		if (!handler) {
			return notice("Unknown command.");
		}
		try {
			return await handler(i);
		} catch (err) {
			onError?.(err, i.data.name);
			return notice("Something went wrong. Try again in a minute.");
		}
	};
}
