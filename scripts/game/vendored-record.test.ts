import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";

import {
	manifestEntries,
	PLUGINS_DIR,
	vendoredRecord,
	vendoredRecords,
} from "./vendored-record";
import { buildRecords } from "./vendored-record-gen";

/** The binaries: in the private checkout, never in the public copy. */
const HAVE_BINARIES = manifestEntries().every((e) =>
	existsSync(join(PLUGINS_DIR, e.path))
);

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

	// vendored-record-gen.ts --check: a hand edit or a stale record fails.
	test.skipIf(!HAVE_BINARIES)("matches the binaries it was read from", () => {
		expect(JSON.stringify(buildRecords(PLUGINS_DIR), null, 1)).toBe(
			JSON.stringify(vendoredRecords(), null, 1)
		);
	});
});
