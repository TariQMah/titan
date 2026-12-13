// Dev-trust servers (ARCHITECTURE.md §9.2): players outside the dev list get
// DEV_SERVER_RESTRICTED section stubs (not NOT_PRESENT, which the plugin
// treats as "no answer yet").
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import { DEV_RESTRICTED_ERROR, SNAPSHOT_SECTIONS } from "@hype/game-contract";

import type { App } from "../../../app";
import { registerTestEvents } from "../testing/fixtures";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import type { Sections } from "./protocol.fixtures";
import { A, B, C } from "./protocol.fixtures";

/** C never connects in the snapshot tests: no profile. */
const NEVER_SEEN = C;

let app: App;

beforeAll(async () => {
	app = await setupGameTests();
	registerTestEvents();
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

const isPrivate = (name: string) =>
	SNAPSHOT_SECTIONS[name as keyof typeof SNAPSHOT_SECTIONS]?.visibility ===
	"private";

describe("dev server snapshots", () => {
	test("a player outside the dev list gets DEV_SERVER_RESTRICTED stubs, an allowed one NOT_PRESENT", async () => {
		const official = await createSimServer(app);
		official.connect(A);
		official.connect(B);
		await official.flush();
		const dev = await createSimServer(app, { devSteamIds: [B], trust: "dev" });

		const outside = await dev.snapshot(A);
		expect(outside.status).toBe(200);
		expect(outside.etag).toBeNull();
		const sections = (outside.body?.sections ?? {}) as Sections;
		expect(sections.bans).toEqual({ error: DEV_RESTRICTED_ERROR });
		expect(sections.profile?.steamId).toBe(A);
		for (const [name, body] of Object.entries(sections)) {
			if (isPrivate(name)) {
				expect(body).toEqual({ error: DEV_RESTRICTED_ERROR });
			}
		}

		// On the dev list but no session here (yet): the usual NOT_PRESENT.
		const allowed = await dev.snapshot(B);
		expect((allowed.body?.sections as Sections).bans).toEqual({
			error: "NOT_PRESENT",
		});
	});

	test("a never-seen player outside the dev list gets the restricted stubs instead of a 404", async () => {
		const dev = await createSimServer(app, { devSteamIds: [B], trust: "dev" });
		const full = await dev.snapshot(NEVER_SEEN);
		expect(full.status).toBe(200);
		expect(full.etag).toBeNull();
		expect(full.body?.userId).toBeNull();
		expect(full.body?.flat).toEqual({});
		const sections = (full.body?.sections ?? {}) as Sections;
		expect(sections.bans).toEqual({ error: DEV_RESTRICTED_ERROR });
		expect(Object.keys(sections).every(isPrivate)).toBe(true);

		// The plugin's retry asks for `bans` only.
		const bans = await dev.snapshot(NEVER_SEEN, { sections: ["bans"] });
		expect(bans.body?.sections).toEqual({
			bans: { error: DEV_RESTRICTED_ERROR },
		});

		// Everywhere else an unknown player is still a 404.
		const official = await createSimServer(app);
		expect((await official.snapshot(NEVER_SEEN)).status).toBe(404);
		const allowedDev = await createSimServer(app, {
			devSteamIds: [NEVER_SEEN],
			trust: "dev",
		});
		expect((await allowedDev.snapshot(NEVER_SEEN)).status).toBe(404);
	});
});
