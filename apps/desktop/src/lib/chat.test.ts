import { describe, expect, test } from "bun:test";
import type { ChatMessage } from "@hype/contracts/chat";

import {
	bubblePosition,
	channelPreview,
	groupMessages,
	laterId,
	messageParts,
	originText,
	unseen,
	uuidV4,
} from "./chat";

const HAPPY = "https://media.titan.tf/emotes/happy.webp";
const UUID_V4_RE =
	/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

const msg = (
	id: string,
	steamId: string,
	at: string,
	extra: Partial<ChatMessage> = {}
) =>
	({
		author: { steamId },
		createdAt: at,
		id,
		mine: false,
		serverName: "",
		web: false,
		...extra,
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

	test("one author, one place, within five minutes is one group", () => {
		const a = msg("a", "1", "2026-12-12T10:00:00Z");
		const groups = groupMessages([
			a,
			msg("b", "1", "2026-12-12T10:04:00Z"),
			msg("c", "2", "2026-12-12T10:05:00Z"),
			msg("d", "2", "2026-12-12T10:11:00Z"),
			msg("e", "2", "2026-12-12T10:12:00Z", { serverName: "Titan US #1" }),
			msg("f", "3", "2026-12-12T10:13:00Z", { mine: true }),
		]);
		expect(groups.map((g) => g.items.map((m) => m.id))).toEqual([
			["a", "b"],
			["c"],
			["d"],
			["e"],
			["f"],
		]);
		expect(groups.map((g) => g.own)).toEqual([
			false,
			false,
			false,
			false,
			true,
		]);
	});

	test("bubble corners follow the place in the group", () => {
		expect(bubblePosition(0, 1)).toBe("single");
		expect(bubblePosition(0, 3)).toBe("first");
		expect(bubblePosition(1, 3)).toBe("middle");
		expect(bubblePosition(2, 3)).toBe("last");
	});

	test("origin: the server in Global, and Web", () => {
		const m = msg("a", "1", "2026-12-12T10:00:00Z", {
			serverName: "Titan US #1",
			web: true,
		});
		expect(originText(m, true)).toBe("Titan US #1 · Web");
		expect(originText(m, false)).toBe("Web");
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
