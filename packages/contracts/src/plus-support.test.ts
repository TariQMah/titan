import { describe, expect, test } from "bun:test";

import { hasActivePlus, PLUS_SUPPORT, PLUS_SUPPORT_TEXT } from "./plus-support";

describe("Titan+ support line", () => {
	test("is one honest sentence pair with the real page", () => {
		expect(PLUS_SUPPORT.href).toBe("/plus");
		expect(PLUS_SUPPORT_TEXT).toBe(
			"titan.tf runs on Titan+ subscriptions, not donations. Get Titan+ to keep the servers running."
		);
	});

	test("active Titan+ only while plusUntil is in the future", () => {
		const now = Date.UTC(2026, 11, 15);
		expect(hasActivePlus(null, now)).toBe(false);
		expect(hasActivePlus(undefined, now)).toBe(false);
		expect(hasActivePlus("not a date", now)).toBe(false);
		expect(hasActivePlus("2026-12-14T00:00:00.000Z", now)).toBe(false);
		expect(hasActivePlus("2026-12-16T00:00:00.000Z", now)).toBe(true);
		expect(hasActivePlus("9999-12-31T00:00:00.000Z", now)).toBe(true);
	});
});
