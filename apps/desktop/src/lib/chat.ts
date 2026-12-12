// Pure helpers of the chat page (pages/chat.tsx), kept apart for unit tests.
import type { ChatMessage } from "@hype/contracts/chat";

import { shownImage } from "./images";

/** Max length of a chat message (`CHAT_MESSAGE_MAX`, @hype/contracts). */
export const CHAT_MAX = 500;
/** Poll interval while the window is visible, the same as the website. */
export const POLL_MS = 3000;
/** Poll interval while it is hidden or minimised. */
export const HIDDEN_POLL_MS = 60_000;
/** Lines closer than this from one author share one header. */
const GROUP_MS = 5 * 60_000;

/** `:name:` tokens, the same pattern as the website's chat. */
const EMOTE_RE = /(?<emote>:[^:\s]*(?:::[^:\s]*)*:)/u;

export type Part = { emote: string; text: string } | { text: string };

/**
 * Splits a message into text and emote parts. Unknown tokens, and emotes whose
 * image the launcher may not load (lib/images.ts), stay text.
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
		const url = shownImage(emotes[piece]);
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

/** True when `item` starts a new group (another author or a long gap). */
export function startsGroup(
	item: ChatMessage,
	previous: ChatMessage | undefined
): boolean {
	if (!previous || previous.author.steamId !== item.author.steamId) {
		return true;
	}
	return (
		new Date(item.createdAt).getTime() -
			new Date(previous.createdAt).getTime() >
		GROUP_MS
	);
}

/** A random UUID v4 for the Idempotency-Key of one message. */
export function uuidV4(): string {
	const random = crypto.getRandomValues(new Uint8Array(16));
	const hex = [...random].map((b) => b.toString(16).padStart(2, "0")).join("");
	// Version digit 4 and the RFC 4122 variant digit (8, 9, a or b).
	const variant = "89ab"[(random[8] ?? 0) % 4] ?? "8";
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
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
