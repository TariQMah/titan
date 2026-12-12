// Pure helpers of the chat page (pages/chat.tsx), kept apart for unit tests.
import type { ChatMessage, ChatPresence } from "@hype/contracts/chat";

import { shownImage } from "./images";

/** Max length of a chat message (`CHAT_MESSAGE_MAX`, @hype/contracts). */
export const CHAT_MAX = 500;
/** Poll interval while the stream is down, the same as the website. */
export const POLL_MS = 3000;
/** Poll interval while it is hidden or minimised. */
export const HIDDEN_POLL_MS = 60_000;
/** Lines closer than this from one author share one group (the website's GROUP_GAP_MS). */
const GROUP_MS = 5 * 60_000;

/** `:name:` tokens, the same pattern as the website's chat. */
const EMOTE_RE = /(?<emote>:[^:\s]*(?:::[^:\s]*)*:)/u;

export type Part = { emote: string; text: string } | { text: string };

/**
 * Splits a message into text and emote parts. The API's emote map is keyed
 * by the lowercased name without colons (`:Happy:` uses `happy`), as the
 * website reads it. Unknown tokens, and emotes whose image the launcher may
 * not load (lib/images.ts), stay text.
 */
export function messageParts(
	message: string,
	emotes: Record<string, string>
): Part[] {
	const parts: Part[] = [];
	for (const piece of message.split(EMOTE_RE)) {
		if (!piece) {
			continue;
		}
		const name = piece.replaceAll(":", "").trim().toLowerCase();
		const url =
			piece.startsWith(":") && piece.endsWith(":") && name
				? shownImage(emotes[name])
				: null;
		const last = parts.at(-1);
		if (url) {
			parts.push({ emote: url, text: piece });
		} else if (last && !("emote" in last)) {
			last.text += piece;
		} else {
			parts.push({ text: piece });
		}
	}
	return parts;
}

/** The later of two object ids (they sort by creation time). */
export function laterId(a: string | null, b: string | null): string | null {
	if (!a) {
		return b;
	}
	if (!b) {
		return a;
	}
	return b > a ? b : a;
}

/** Messages not seen yet, in order; marks them seen. */
export function unseen(items: ChatMessage[], seen: Set<string>): ChatMessage[] {
	const fresh: ChatMessage[] = [];
	for (const item of items) {
		if (!seen.has(item.id)) {
			seen.add(item.id);
			fresh.push(item);
		}
	}
	return fresh;
}

/** Consecutive messages of one author, shown as one group of bubbles. */
export interface MessageGroup {
	author: ChatMessage["author"];
	id: string;
	items: ChatMessage[];
	/** The player's own messages sit on the right, everyone else's on the left. */
	own: boolean;
	/**
	 * The row above is the same author from the same place, split off only by
	 * a pause: the run keeps its one name line, so this group shows none.
	 */
	sameAuthorAbove?: boolean;
}

/** One line of the thread: a run of bubbles, a join/leave line or the unread marker. */
export type ChatRow =
	| { group: MessageGroup; kind: "group" }
	| { item: ChatPresence; kind: "presence" }
	| { kind: "marker" };

const timeOf = (iso: string) => Date.parse(iso) || 0;

/**
 * The thread as the website shows it (message-groups.ts `groupEntries`):
 * messages and join/leave lines in time order, bubbles grouped, and the
 * "New messages" marker before message `markerBefore`.
 */
export function chatRows(
	items: readonly ChatMessage[],
	events: readonly ChatPresence[],
	markerBefore: string | null
): ChatRow[] {
	type Entry =
		| { at: number; item: ChatMessage; kind: "msg" }
		| { at: number; item: ChatPresence; kind: "presence" };
	const entries: Entry[] = [
		...items.map((item) => ({
			at: timeOf(item.createdAt),
			item,
			kind: "msg" as const,
		})),
		...events.map((item) => ({
			at: timeOf(item.at),
			item,
			kind: "presence" as const,
		})),
	];
	// Stable: messages keep their id order, a line at the same time goes after.
	entries.sort((a, b) => a.at - b.at);
	const rows: ChatRow[] = [];
	for (const entry of entries) {
		if (entry.kind === "presence") {
			rows.push({ item: entry.item, kind: "presence" });
			continue;
		}
		const { item } = entry;
		if (item.id === markerBefore) {
			rows.push({ kind: "marker" });
		}
		const last = rows.at(-1);
		const prev = last?.kind === "group" ? last.group.items.at(-1) : undefined;
		if (last?.kind === "group" && prev && continues(prev, item)) {
			last.group.items.push(item);
		} else {
			rows.push({
				group: {
					author: item.author,
					id: item.id,
					items: [item],
					own: item.mine,
					sameAuthorAbove: Boolean(prev && samePlace(prev, item)),
				},
				kind: "group",
			});
		}
	}
	return rows;
}

/** Same author, written from the same place. */
function samePlace(prev: ChatMessage, next: ChatMessage): boolean {
	return (
		prev.author.steamId === next.author.steamId &&
		prev.serverName === next.serverName &&
		prev.web === next.web
	);
}

const INITIALS_SPLIT = /[\s\-–—|·:/]+/u;
const ALNUM = /[\p{L}\p{N}]/u;
const REGION = /^[A-Z]{2,3}$/u;

/**
 * A server's initials for its round avatar: a leading region code as written
 * ("US - MvM x100" is US), otherwise the first letters of its first two words.
 */
export function channelInitials(name: string): string {
	const words = name.split(INITIALS_SPLIT).filter((word) => ALNUM.test(word));
	const [first = "", second = ""] = words;
	if (REGION.test(first)) {
		return first;
	}
	return `${first.charAt(0)}${second.charAt(0)}`.toUpperCase() || "?";
}

/** Where a bubble sits in its group (its corners follow). */
export type BubblePosition = "single" | "first" | "middle" | "last";

/** Same author, written from the same place, close enough in time. */
function continues(prev: ChatMessage, next: ChatMessage): boolean {
	return (
		samePlace(prev, next) &&
		Date.parse(next.createdAt) - Date.parse(prev.createdAt) <= GROUP_MS
	);
}

/**
 * Groups consecutive messages by one author the way the website's chat does
 * (apps/web/src/components/chat/message-groups.ts): split where the place
 * they were written from changes or after a pause of five minutes.
 */
export function groupMessages(items: readonly ChatMessage[]): MessageGroup[] {
	const groups: MessageGroup[] = [];
	for (const item of items) {
		const last = groups.at(-1);
		const prev = last?.items.at(-1);
		if (last && prev && continues(prev, item)) {
			last.items.push(item);
		} else {
			groups.push({
				author: item.author,
				id: item.id,
				items: [item],
				own: item.mine,
			});
		}
	}
	return groups;
}

export function bubblePosition(index: number, count: number): BubblePosition {
	if (count <= 1) {
		return "single";
	}
	if (index === 0) {
		return "first";
	}
	return index === count - 1 ? "last" : "middle";
}

/** Where a message was written: the server (in Global) and/or the website. */
export function originText(item: ChatMessage, showServer: boolean): string {
	const parts: string[] = [];
	if (showServer && item.serverName) {
		parts.push(item.serverName);
	}
	if (item.web) {
		parts.push("Web");
	}
	return parts.join(" · ");
}

/** A random UUID v4 for the Idempotency-Key of one message. */
export function uuidV4(): string {
	const random = crypto.getRandomValues(new Uint8Array(16));
	const hex = [...random].map((b) => b.toString(16).padStart(2, "0")).join("");
	// Version digit 4 and the RFC 4122 variant digit (8, 9, a or b).
	const variant = "89ab"[(random[8] ?? 0) % 4] ?? "8";
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** A channel with a newest message from someone else, newer than the player read. */
export function isUnread(
	channel: { last: { at: string; mine: boolean } | null },
	readAt: string | undefined
): boolean {
	const { last } = channel;
	if (!last || last.mine) {
		return false;
	}
	return readAt === undefined || timeOf(last.at) > timeOf(readAt);
}

/** The channel list's search: name or map, any case. */
export function matchesSearch(
	channel: { map: string; name: string },
	query: string
): boolean {
	const q = query.trim().toLowerCase();
	return (
		q === "" ||
		channel.name.toLowerCase().includes(q) ||
		channel.map.toLowerCase().includes(q)
	);
}

/** The channel row's second line: newest message, else who is playing. */
export function channelPreview(channel: {
	last: { author: string; message: string; mine: boolean } | null;
	map: string;
	players: number;
	slots: number;
}): string {
	if (channel.last) {
		const who = channel.last.mine ? "You" : channel.last.author;
		return `${who}: ${channel.last.message}`;
	}
	return channel.map
		? `${channel.players}/${channel.slots} · ${channel.map}`
		: "No messages yet";
}
