// server-admin: a fail-open ban check (`admin.log {kind: banCheckSkipped}`,
// sent by titan-admin when a player joins without a ban answer) is a server
// log row and opens or bumps the server's `banCheckSkipped` alert, one per
// reason the plugin reports: API unreachable / timeout / 5xx, API refusal,
// section missing, and an error stub such as NOT_PRESENT.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import { GameAlertModel, ServerLogModel } from "@hype/db";

import type { App } from "../../../app";
import {
	allResultsOf,
	MOD,
	PLAYER,
	resetServerAdmin,
	setupServerAdmin,
	staffed as staffedServer,
} from "./testing";

let app: App;

beforeAll(async () => {
	app = await setupServerAdmin();
}, 120_000);

beforeEach(async () => {
	await resetServerAdmin();
});

const staffed = (name?: string) => staffedServer(app, name);
const OPEN = { kind: "banCheckSkipped" as const, resolvedAt: null };
const UNREACHABLE = "API unreachable (timeout or 5xx)";
const REFUSED = "API refused the server (401/403)";

interface SkipAlert {
	data?: { joins?: number; lastReason?: string };
	message?: string;
}

const skipped = (reason: string) => ({
	kind: "banCheckSkipped" as const,
	message: reason,
	name: "Victim",
});

async function skipOnce(reason: string) {
	const sim = await staffed("Titan.TF | Skip");
	const row = sim.emit("admin.log", PLAYER, skipped(reason));
	const flush = await sim.flush({ duplicate: true });
	const [first, again] = allResultsOf(sim, flush, row);
	expect(first?.status).toBe("applied");
	expect(again?.status).toBe("duplicate");
	const alerts = await GameAlertModel.find({
		...OPEN,
		serverId: sim.serverId,
	}).lean<SkipAlert[]>();
	const logs = await ServerLogModel.find({ steamId: PLAYER }).lean();
	return { alerts, logs, sim };
}

describe("banCheckSkipped alert", () => {
	test("API unreachable or timed out: one alert, counted once, with the reason", async () => {
		const { alerts, logs } = await skipOnce(UNREACHABLE);
		expect(alerts).toHaveLength(1);
		expect(alerts[0]?.data?.joins).toBe(1);
		expect(alerts[0]?.data?.lastReason).toBe(UNREACHABLE);
		expect(alerts[0]?.message).toContain("without a ban check");
		expect(logs).toHaveLength(1);
		expect(logs[0]?.message).toContain("API unreachable");
	});

	test("API refusal (401/403): an alert with the reason", async () => {
		const { alerts } = await skipOnce(REFUSED);
		expect(alerts[0]?.data?.lastReason).toBe(REFUSED);
	});

	test("section missing: an alert with the reason", async () => {
		const { alerts } = await skipOnce("section missing");
		expect(alerts[0]?.data?.lastReason).toBe("section missing");
	});

	test("NOT_PRESENT stub: an alert with the reason", async () => {
		const { alerts, sim } = await skipOnce("NOT_PRESENT");
		expect(alerts[0]?.data?.lastReason).toBe("NOT_PRESENT");

		// More skips on the same server bump the same alert. Two players of one
		// batch are applied in parallel, so each skip gets its own flush to
		// make the last reason deterministic.
		sim.emit("admin.log", PLAYER, skipped("section missing"));
		await sim.flush();
		sim.emit("admin.log", MOD, skipped(UNREACHABLE));
		await sim.flush();
		const all = await GameAlertModel.find(OPEN).lean<SkipAlert[]>();
		expect(all).toHaveLength(1);
		expect(all[0]?.data?.joins).toBe(3);
		expect(all[0]?.data?.lastReason).toBe(UNREACHABLE);
	});

	test("an alert quiet for a day is closed by the next skip, which opens a new one", async () => {
		const { sim } = await skipOnce("section missing");
		await GameAlertModel.updateMany(OPEN, {
			$set: { "data.lastAt": new Date(Date.now() - 25 * 3_600_000) },
		});
		sim.emit("admin.log", PLAYER, skipped("NOT_PRESENT"));
		await sim.flush();
		const open = await GameAlertModel.find(OPEN).lean<SkipAlert[]>();
		expect(open).toHaveLength(1);
		expect(open[0]?.data?.joins).toBe(1);
		const closed = await GameAlertModel.countDocuments({
			kind: "banCheckSkipped",
			resolvedAt: { $ne: null },
		});
		expect(closed).toBe(1);
	});

	test("a staff action log opens no alert", async () => {
		const sim = await staffed("Titan.TF | Skip");
		sim.emit("admin.log", MOD, {
			kind: "action",
			message: "turned on godmode",
			name: "Mod",
		});
		await sim.flush();
		expect(await GameAlertModel.countDocuments(OPEN)).toBe(0);
	});
});
