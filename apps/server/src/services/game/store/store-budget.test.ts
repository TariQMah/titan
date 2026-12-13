// The creditsSpentCents budget and store purchases (13 Dec 2026 HK lockout):
// one purchase that is larger than the whole hourly limit by itself is
// rejected without suspending the server token, while a purchase that only
// overflows an hour already in use still suspends it (a drain).
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_store_budget?replicaSet=rs0 bun test src/services/game/store/store-budget.test.ts
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import { GameAlertModel, GameServerModel } from "@hype/db";

import type { App } from "../../../app";
import { setupGameTests } from "../testing/setup";
import type { SimServer } from "../testing/sim";
import { createSimServer } from "../testing/sim";
import {
	A,
	join,
	only,
	profileOf,
	resetStore,
	SHOP_ITEM,
	STORE_MODELS,
	seedCatalog,
} from "./test-kit";

let app: App;

setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests([...STORE_MODELS]);
}, 120_000);

beforeEach(resetStore);

async function buy(sim: SimServer, quantity: number) {
	const row = sim.emit(
		"store.purchase",
		A,
		{ expectedUnitPriceCents: 800, itemRef: String(SHOP_ITEM), quantity },
		{ immediate: true }
	);
	const { results } = await sim.flush();
	return only(results, sim, row.seq);
}

async function official(spentLimitCents: number) {
	const sim = await createSimServer(app);
	await GameServerModel.updateOne(
		{ _id: sim.serverId },
		{ $set: { "budgets.creditsSpentCents": spentLimitCents } }
	);
	await join(sim, A, 100_000);
	return sim;
}

describe("store.purchase and the creditsSpentCents budget", () => {
	test("one purchase above the whole hourly limit is rejected; the token stays usable", async () => {
		await seedCatalog();
		const sim = await official(3000);
		// 5 × 800 × 0.95 = 3800 cents, above the 3000 limit on its own.
		expect(await buy(sim, 5)).toMatchObject({
			code: "BUDGET_EXCEEDED",
			status: "rejected",
		});
		expect((await profileOf(A))?.credits).toBe(100_000);
		const server = await GameServerModel.findById(sim.serverId).lean();
		expect(server?.suspendedAt ?? null).toBeNull();
		expect((await sim.request("GET", "/ping")).status).toBe(200);
		expect(
			await GameAlertModel.countDocuments({
				"data.field": "creditsSpentCents",
				kind: "budgetExceeded",
				serverId: sim.serverId,
			})
		).toBe(1);
		// The same player can still buy something that fits.
		expect((await buy(sim, 1)).status).toBe("applied");
		expect((await profileOf(A))?.credits).toBe(100_000 - 800);
	});

	test("a purchase that overflows an hour already in use still suspends the token", async () => {
		await seedCatalog();
		const sim = await official(2000);
		expect((await buy(sim, 1)).status).toBe("applied");
		expect((await buy(sim, 1)).status).toBe("applied");
		// 1600 used; 800 more would make 2400, above 2000: a drain, not one oversize buy.
		expect(await buy(sim, 1)).toMatchObject({
			code: "BUDGET_EXCEEDED",
			status: "rejected",
		});
		const server = await GameServerModel.findById(sim.serverId).lean();
		expect(server?.suspendedAt).toBeInstanceOf(Date);
		expect((await sim.request("GET", "/ping")).status).toBe(403);
	});
});
