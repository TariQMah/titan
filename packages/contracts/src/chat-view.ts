// How a chat channel is shown (its avatar mark, name, counts, busy state),
// the channel list's filters and the chat's short times. Pure, shared by the
// website's chat (apps/web/src/components/chat) and the launcher's.
import type { ChatChannel } from "./chat";
import { GLOBAL_CHANNEL } from "./chat-limits";

/**
 * A channel known only by its id (a `?channel=` link, Start chatting) until
 * the channel list has it: Global, or a server with no live numbers yet.
 */
export function channelStub(
	id: string,
	info?: { name: string; map: string }
): ChatChannel {
	const global = id === GLOBAL_CHANNEL;
	return {
		connecting: 0,
		countryId: "",
		flagId: "",
		id,
		joinable: true,
		kind: global ? "global" : "server",
		last: null,
		map: info?.map ?? "",
		name: info?.name ?? (global ? "Global" : ""),
		online: true,
		players: 0,
		slots: 0,
	};
}

/**
 * How busy a channel is, for the small dot beside the map. The dot is never
 * the only signal: the row also prints the player count.
 */
export type ChannelState = "unavailable" | "playing" | "filling" | "empty";

export function channelState(channel: ChatChannel): ChannelState {
	if (!channel.joinable) {
		return "unavailable";
	}
	if (channel.players > 0) {
		return "playing";
	}
	return channel.connecting > 0 ? "filling" : "empty";
}

const ISO2_RE = /^[A-Za-z]{2}$/u;
const MODE_RE = /^(?<mode>[a-z]+)_/iu;

/** What a channel's round avatar shows. */
export type ChannelMark =
	| { kind: "global" }
	| { kind: "flag"; code: string }
	| { kind: "mode"; letter: string; team: "red" | "blue" }
	| { kind: "server" };

/** Two-letter country code of a server, upper case, or null. */
export function countryCode(channel: ChatChannel): string | null {
	const raw = (channel.flagId || channel.countryId).trim().toUpperCase();
	return ISO2_RE.test(raw) ? raw : null;
}

/** Game mode prefix of a map ("pl_upward" is "pl"), or null. */
export function mapMode(map: string): string | null {
	return MODE_RE.exec(map)?.[1]?.toLowerCase() ?? null;
}

/** A stable team colour per channel, so the same server keeps its colour. */
function teamOf(id: string): "red" | "blue" {
	let sum = 0;
	for (const ch of id) {
		sum += ch.charCodeAt(0);
	}
	return sum % 2 === 0 ? "red" : "blue";
}

/**
 * Global is the globe on the brand fill; a server is its country flag, or
 * the initial of its map's game mode on a team colour when it has no
 * country, or a plain server mark when it has neither.
 */
export function channelMark(channel: ChatChannel): ChannelMark {
	if (channel.kind === "global") {
		return { kind: "global" };
	}
	const code = countryCode(channel);
	if (code) {
		return { code, kind: "flag" };
	}
	const mode = mapMode(channel.map);
	if (mode) {
		return {
			kind: "mode",
			letter: mode.charAt(0).toUpperCase(),
			team: teamOf(channel.id),
		};
	}
	return { kind: "server" };
}

/** The name a row shows: offline servers have none, so they say so. */
export const channelName = (channel: ChatChannel): string =>
	channel.joinable ? channel.name || channel.id : "Unavailable";

/** The line under the name: the map, or what Global is. */
export const channelSubline = (channel: ChatChannel): string =>
	channel.kind === "global" ? "Every server" : channel.map || "Map unknown";

/** "12/24", with the players still connecting as "(+2)". */
export function slotsText(channel: ChatChannel): string {
	const connecting = channel.connecting > 0 ? ` (+${channel.connecting})` : "";
	return `${channel.players}${connecting}/${channel.slots}`;
}

/** The same count, spelled out for screen readers. */
export function slotsLabel(channel: ChatChannel): string {
	const connecting =
		channel.connecting > 0 ? `, ${channel.connecting} connecting` : "";
	return `${channel.players} of ${channel.slots} playing${connecting}`;
}

/** The list pane's filter (X's "All" dropdown). Client side over the loaded list. */
export type ChannelFilter = "all" | "players" | "empty";

export const CHANNEL_FILTERS: readonly { id: ChannelFilter; label: string }[] =
	[
		{ id: "all", label: "All" },
		{ id: "players", label: "Has players" },
		{ id: "empty", label: "Empty" },
	];

/** Players on the server plus the ones still connecting. */
const headcount = (channel: ChatChannel) =>
	channel.players + channel.connecting;

/**
 * Does `channel` belong under `filter`? "Has players": somebody is on it or
 * connecting. "Empty": open but nobody there. Unavailable servers only show
 * under "All" (nothing to filter them by).
 */
export function inFilter(channel: ChatChannel, filter: ChannelFilter): boolean {
	if (filter === "all") {
		return true;
	}
	if (!channel.joinable) {
		return false;
	}
	return filter === "players"
		? headcount(channel) > 0
		: headcount(channel) === 0;
}

export const filterChannels = (
	channels: readonly ChatChannel[],
	filter: ChannelFilter
): ChatChannel[] => channels.filter((c) => inFilter(c, filter));

/** How many channels each filter shows (the numbers in the dropdown). */
export function filterCounts(
	channels: readonly ChatChannel[]
): Record<ChannelFilter, number> {
	const counts: Record<ChannelFilter, number> = {
		all: 0,
		empty: 0,
		players: 0,
	};
	for (const channel of channels) {
		for (const { id } of CHANNEL_FILTERS) {
			if (inFilter(channel, id)) {
				counts[id] += 1;
			}
		}
	}
	return counts;
}

/**
 * The mini chat's channel dropdown: Global first, then servers with players
 * (fullest first), then the open empty ones in list order. Unavailable
 * servers are left out: they cannot be opened.
 */
export function pickerOrder(channels: readonly ChatChannel[]): ChatChannel[] {
	const global = channels.filter((c) => c.kind === "global");
	const servers = channels.filter((c) => c.kind !== "global" && c.joinable);
	const busy = servers
		.filter((c) => headcount(c) > 0)
		.sort((a, b) => headcount(b) - headcount(a));
	const quiet = servers.filter((c) => headcount(c) === 0);
	return [...global, ...busy, ...quiet];
}

/** The dropdown shows its own search field when it lists more channels than this. */
export const PICKER_SEARCH_ABOVE = 8;

/** Client-side search of the dropdown: name, map or country code. */
export function matchesChannel(channel: ChatChannel, query: string): boolean {
	const q = query.trim().toLowerCase();
	if (!q) {
		return true;
	}
	return [channel.name, channel.map, channel.countryId].some((field) =>
		field.toLowerCase().includes(q)
	);
}

/**
 * Short times of the chat channel list, as messaging apps show them:
 * "now", "5m", "3h", "Yesterday", "Sun", "Nov 9", "Nov 9, 2025".
 * Pure (the clock is a parameter) so it is testable and renders the same
 * on every call within one tick.
 */
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const startOfDay = (d: Date) =>
	new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export function chatTime(date: string | number | Date, now: Date): string {
	const at = new Date(date);
	const ms = at.getTime();
	if (Number.isNaN(ms)) {
		return "";
	}
	const ago = now.getTime() - ms;
	if (ago < MINUTE) {
		return "now";
	}
	if (ago < HOUR) {
		return `${Math.floor(ago / MINUTE)}m`;
	}
	if (ago < DAY) {
		return `${Math.floor(ago / HOUR)}h`;
	}
	const days = Math.round((startOfDay(now) - startOfDay(at)) / DAY);
	if (days === 1) {
		return "Yesterday";
	}
	if (days < 7) {
		return at.toLocaleDateString("en-US", { weekday: "short" });
	}
	return at.toLocaleDateString("en-US", {
		day: "numeric",
		month: "short",
		...(at.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
	});
}
