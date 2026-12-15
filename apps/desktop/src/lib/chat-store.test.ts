import { describe, expect, test } from "bun:test";

import { failedMessages, failedSnapshot } from "./chat-store";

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
});
