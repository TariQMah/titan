import { describe, expect, test } from "bun:test";

import {
	manifestEntries,
	vendoredRecord,
	vendoredRecords,
} from "./vendored-record";

describe("game/vendor/plugins-bytecode.json", () => {
	test("records every plugins.json entry at its sha256", () => {
		for (const entry of manifestEntries()) {
			expect(() => vendoredRecord(entry.path)).not.toThrow();
		}
	});

	test("records nothing plugins.json does not list", () => {
		const listed = new Set(manifestEntries().map((e) => e.path));
		expect(
			Object.keys(vendoredRecords()).filter((p) => !listed.has(p))
		).toEqual([]);
	});

	test("each plugin registers the libraries plugins.json says it provides", () => {
		for (const entry of manifestEntries()) {
			const registered = vendoredRecord(entry.path)
				.regs.filter((r) => r.kind === "library")
				.map((r) => r.name);
			for (const library of entry.libraries ?? []) {
				expect(registered).toContain(library);
			}
		}
	});
});
