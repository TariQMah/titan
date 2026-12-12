import { describe, expect, test } from "bun:test";
import type { ChatMessage } from "@hype/contracts/chat";

import {
	channelPreview,
	laterId,
	messageParts,
	startsGroup,
	unseen,
	uuidV4,
} from "./chat";

const HAPPY = "https://media.titan.tf/emotes/happy.webp";
const UUID_V4_RE =
	/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

const msg = (id: string, steamId: string, at: string) =>
	({
		author: { steamId },
		createdAt: at,
		id,
	}) as ChatMessage;

describe("chat helpers", () => {
	test("emote tokens become images, unknown tokens stay text", () => {
		expect(
			messageParts("hi :happy: and :nope: ok", { ":happy:": HAPPY })
		).toEqual([
			{ text: "hi " },
			{ emote: HAPPY, text: ":happy:" },
			{ text: " and :nope: ok" },
		]);
		expect(messageParts("12:30 today", {})).toEqual([{ text: "12:30 today" }]);
	});

	test("cursors keep the newest id", () => {
		expect(laterId(null, "b")).toBe("b");
		expect(laterId("6ade0002", "6ade0001")).toBe("6ade0002");
		expect(laterId("6ade0001", null)).toBe("6ade0001");
	});

	test("polls never repeat a message", () => {
		const seen = new Set(["a"]);
		const a = msg("a", "1", "2026-12-12T10:00:00Z");
		const b = msg("b", "1", "2026-12-12T10:01:00Z");
		expect(unseen([a, b], seen)).toEqual([b]);
		expect(unseen([b], seen)).toEqual([]);
	});

	test("one author within five minutes shares a header", () => {
		const a = msg("a", "1", "2026-12-12T10:00:00Z");
		expect(startsGroup(a, undefined)).toBe(true);
		expect(startsGroup(msg("b", "1", "2026-12-12T10:04:00Z"), a)).toBe(false);
		expect(startsGroup(msg("c", "2", "2026-12-12T10:01:00Z"), a)).toBe(true);
		expect(startsGroup(msg("d", "1", "2026-12-12T10:06:00Z"), a)).toBe(true);
	});

	test("idempotency keys are UUID v4", () => {
		const key = uuidV4();
		expect(key).toMatch(UUID_V4_RE);
		expect(uuidV4()).not.toBe(key);
	});

	test("channel previews", () => {
		const base = { last: null, map: "ctf_2fort", players: 3, slots: 24 };
		expect(channelPreview(base)).toBe("3/24 · ctf_2fort");
		expect(
			channelPreview({
				...base,
				last: { author: "Scout", message: "gg", mine: true },
			})
		).toBe("You: gg");
	});
});
