import { describe, expect, test } from "bun:test";

import {
	failedMessages,
	failedSnapshot,
	readMarks,
	readSnapshot,
} from "./chat-store";

describe("chat store", () => {
	test("failed messages are kept per channel until sent or signed out", () => {
		failedMessages.add("global", { key: "k1", message: "one" });
		failedMessages.add("us1", { key: "k2", message: "two" });
		failedMessages.add("global", { key: "k3", message: "three" });
		const snapshot = failedSnapshot;
		expect(snapshot().global?.map((m) => m.key)).toEqual(["k1", "k3"]);
		expect(snapshot().us1?.map((m) => m.key)).toEqual(["k2"]);
		failedMessages.remove("global", "k1");
		expect(snapshot().global?.map((m) => m.key)).toEqual(["k3"]);
		expect(snapshot().us1?.map((m) => m.key)).toEqual(["k2"]);
		failedMessages.clear();
		expect(snapshot()).toEqual({});
	});

	test("read marks seed once and never move back", () => {
		readMarks.mark("global", "2026-12-12T10:05:00Z");
		readMarks.seed([
			{ id: "global", last: { at: "2026-12-12T10:01:00Z" } },
			{ id: "us1", last: { at: "2026-12-12T10:02:00Z" } },
			{ id: "eu1", last: null },
		]);
		expect(readSnapshot()).toEqual({
			global: "2026-12-12T10:05:00Z",
			us1: "2026-12-12T10:02:00Z",
		});
		// Seeding happens on the first run only.
		readMarks.seed([{ id: "eu1", last: { at: "2026-12-12T10:03:00Z" } }]);
		expect(readSnapshot()?.eu1).toBeUndefined();
		readMarks.mark("us1", "2026-12-12T10:00:00Z");
		expect(readSnapshot()?.us1).toBe("2026-12-12T10:02:00Z");
		readMarks.mark("us1", "2026-12-12T10:09:00Z");
		expect(readSnapshot()?.us1).toBe("2026-12-12T10:09:00Z");
	});
});
