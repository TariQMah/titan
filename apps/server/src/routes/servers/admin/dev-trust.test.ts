// A dev-trust game server serves only its dev list, so it may never be open to
// the public (13 Dec 2026: a dev record inserted straight into the database for
// a staff test box stayed on it when the box became the public server, and
// every normal player was refused and kicked). The GameServer model refuses a
// public dev server on create/save, the trust route refuses `dev` for one, and
// the registry edit refuses to unlock a dev server or move it to a public
// address: all with DEV_TRUST_PUBLIC (400), nothing changed. A public dev row
// that skipped all of that (a raw insert) still runs as community.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type { Hono as HonoType } from "hono";

import type { AppEnv } from "../../../lib/http";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";

const DB_URL = process.env.TEST_DATABASE_URL_DEV_TRUST ?? SERVER_TEST_DB_URL;
process.env.DATABASE_URL = DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	devTrustProblem,
	GameServerModel,
	isPrivateServerAddress,
	mongoose,
	ServerLogModel,
} = await import("@hype/db");
const { Hono } = await import("hono");
const { onError } = await import("../../../lib/http");
const { adminRoutes } = await import("../admin");
const { adminGameRoutes } = await import("../../game/admin");
const { steamIdAllowed, toServerCtx } = await import(
	"../../../services/game/core/trust"
);
const { hashServerToken, serverFromToken } = await import(
	"../../../services/servers/tokens"
);

const USER_ID = new mongoose.Types.ObjectId();
const PUBLIC = "203.0.113.7:27015"; // TEST-NET-3: public, never routed
const DEV_IDS = ["76561198000000001"];
const REGISTERED_RE = /registered game server/u;

function buildApp(): HonoType<AppEnv> {
	const app = new Hono<AppEnv>();
	app.use(async (c, next) => {
		c.set("user", {
			id: String(USER_ID),
			name: "Staff",
			role: "admin",
		} as unknown as NonNullable<AppEnv["Variables"]["user"]>);
		c.set("profile", {
			_id: new mongoose.Types.ObjectId(),
			name: "Staff",
			steamId: "76561198000000009",
			userId: USER_ID,
		} as unknown as NonNullable<AppEnv["Variables"]["profile"]>);
		await next();
	});
	app.route("/admin", adminRoutes);
	app.route("/game-admin", adminGameRoutes);
	app.onError(onError);
	return app;
}

const app = buildApp();

const send = (method: string, path: string, body?: unknown) =>
	app.request(path, {
		...(body === undefined ? {} : { body: JSON.stringify(body) }),
		headers: {
			"content-type": "application/json",
			"idempotency-key": crypto.randomUUID(),
		},
		method,
	});

async function errorCode(res: Response): Promise<string | undefined> {
	const body = (await res.json()) as {
		code?: string;
		error?: { code?: string };
	};
	return body.error?.code ?? body.code;
}

const trustOf = async (id: unknown) =>
	(await GameServerModel.findById(id).select("trust").lean())?.trust;

beforeAll(async () => {
	if (mongoose.connection.readyState === 0) {
		await mongoose.connect(DB_URL);
	}
	await mongoose.connection.asPromise();
	await resetTestDatabase();
	await GameServerModel.init();
}, 60_000);

beforeEach(async () => {
	await GameServerModel.deleteMany({});
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("devTrustProblem", () => {
	test("private addresses: loopback, RFC 1918, CGNAT, link-local, localhost", () => {
		for (const a of [
			"10.0.0.5:27015",
			"127.0.0.1:27015",
			"172.16.0.1:27015",
			"172.31.255.255:27015",
			"192.168.1.20:27015",
			"100.64.0.1:27015",
			"169.254.10.10:27015",
			"localhost:27015",
		]) {
			expect({ a, private: isPrivateServerAddress(a) }).toEqual({
				a,
				private: true,
			});
		}
		for (const a of [
			PUBLIC,
			"172.32.0.1:27015",
			"100.128.0.1:27015",
			"8.8.8.8:27015",
			"10.0.0.256:27015",
			"play.example.com:27015",
		]) {
			expect({ a, private: isPrivateServerAddress(a) }).toEqual({
				a,
				private: false,
			});
		}
	});

	test("only dev on a public, unlocked address is a problem", () => {
		expect(devTrustProblem({ address: PUBLIC, trust: "dev" })).toContain(
			"must not be open to the public"
		);
		expect(
			devTrustProblem({ address: PUBLIC, locked: true, trust: "dev" })
		).toBeNull();
		expect(
			devTrustProblem({ address: "10.1.2.3:27015", trust: "dev" })
		).toBeNull();
		for (const trust of ["community", "official"]) {
			expect(devTrustProblem({ address: PUBLIC, trust })).toBeNull();
		}
	});
});

describe("GameServer model (scripts that create rows)", () => {
	test("create refuses a public, unlocked dev server; nothing is stored", async () => {
		const error = await GameServerModel.create({
			address: PUBLIC,
			alias: "Test box",
			devSteamIds: DEV_IDS,
			trust: "dev",
		}).catch((e: unknown) => e);
		expect(error).toBeInstanceOf(mongoose.Error.ValidationError);
		expect(
			(error as InstanceType<typeof mongoose.Error.ValidationError>).errors
				.trust?.message
		).toContain("must not be open to the public");
		expect(await GameServerModel.countDocuments({})).toBe(0);
	});

	test("a locked or private dev server, and a public community one, are fine", async () => {
		await GameServerModel.create({
			address: PUBLIC,
			devSteamIds: DEV_IDS,
			locked: true,
			trust: "dev",
		});
		await GameServerModel.create({
			address: "10.0.0.9:27015",
			devSteamIds: DEV_IDS,
			trust: "dev",
		});
		await GameServerModel.create({ address: "203.0.113.8:27015" });
		expect(await GameServerModel.countDocuments({})).toBe(3);
	});

	test("save() refuses unlocking a dev server", async () => {
		const doc = await GameServerModel.create({
			address: PUBLIC,
			locked: true,
			trust: "dev",
		});
		doc.locked = false;
		await expect(doc.save()).rejects.toBeInstanceOf(
			mongoose.Error.ValidationError
		);
		expect(
			(await GameServerModel.findById(doc._id).select("locked").lean())?.locked
		).toBe(true);
	});
});

describe("POST /game-admin/servers/:id/trust", () => {
	test("dev on a public, unlocked server → 400 DEV_TRUST_PUBLIC, trust unchanged", async () => {
		const doc = await GameServerModel.create({ address: PUBLIC });
		const res = await send("POST", `/game-admin/servers/${doc._id}/trust`, {
			devSteamIds: DEV_IDS,
			reason: "staff test box",
			trust: "dev",
		});
		expect(res.status).toBe(400);
		expect(await errorCode(res)).toBe("DEV_TRUST_PUBLIC");
		expect(await trustOf(doc._id)).toBe("community");
		const stored = await GameServerModel.findById(doc._id)
			.select("devSteamIds")
			.lean();
		expect(stored?.devSteamIds).toEqual([]);
	});

	test("dev on a locked server passes; community and official always do", async () => {
		const locked = await GameServerModel.create({
			address: PUBLIC,
			locked: true,
		});
		const res = await send("POST", `/game-admin/servers/${locked._id}/trust`, {
			devSteamIds: DEV_IDS,
			reason: "staff test box",
			trust: "dev",
		});
		expect(res.status).toBe(200);
		expect(await trustOf(locked._id)).toBe("dev");

		const open = await GameServerModel.create({ address: "203.0.113.8:27015" });
		for (const trust of ["official", "community"]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential changes
			const r = await send("POST", `/game-admin/servers/${open._id}/trust`, {
				reason: "goes public",
				trust,
			});
			expect({ status: r.status, trust }).toEqual({ status: 200, trust });
		}
	});
});

describe("PATCH /admin/registry/:id", () => {
	test("unlocking a dev server → 400 DEV_TRUST_PUBLIC, still locked", async () => {
		const doc = await GameServerModel.create({
			address: PUBLIC,
			locked: true,
			trust: "dev",
		});
		const res = await send("PATCH", `/admin/registry/${doc._id}`, {
			locked: false,
		});
		expect(res.status).toBe(400);
		expect(await errorCode(res)).toBe("DEV_TRUST_PUBLIC");
		expect(
			(await GameServerModel.findById(doc._id).select("locked").lean())?.locked
		).toBe(true);
	});

	test("moving a private dev server to a public address → 400, address kept", async () => {
		const doc = await GameServerModel.create({
			address: "10.0.0.9:27015",
			trust: "dev",
		});
		const res = await send("PATCH", `/admin/registry/${doc._id}`, {
			address: PUBLIC,
		});
		expect(res.status).toBe(400);
		expect(await errorCode(res)).toBe("DEV_TRUST_PUBLIC");
		expect(
			(await GameServerModel.findById(doc._id).select("address").lean())
				?.address
		).toBe("10.0.0.9:27015");
	});

	test("after the trust is promoted, the same edits pass", async () => {
		const doc = await GameServerModel.create({
			address: PUBLIC,
			locked: true,
			trust: "dev",
		});
		const promote = await send("POST", `/game-admin/servers/${doc._id}/trust`, {
			reason: "goes public",
			trust: "community",
		});
		expect(promote.status).toBe(200);
		const res = await send("PATCH", `/admin/registry/${doc._id}`, {
			locked: false,
		});
		expect(res.status).toBe(200);
	});
});

describe("POST /admin/registry", () => {
	test("the staff log names the trust tier of the new server", async () => {
		const res = await send("POST", "/admin/registry", {
			address: PUBLIC,
			region: "SEA",
		});
		expect(res.status).toBe(201);
		const log = await ServerLogModel.findOne({
			message: REGISTERED_RE,
		}).lean();
		expect(log?.message).toContain("trust community");
	});
});

describe("a public dev row written straight into the database", () => {
	const STRANGER = "76561198000000077";

	test("runs as community, so no player is refused", async () => {
		const token = `gs_${crypto.randomUUID()}${crypto.randomUUID()}`;
		const { insertedId } = await GameServerModel.collection.insertOne({
			address: PUBLIC,
			alias: "raw insert",
			apiKeyHash: hashServerToken(token),
			devSteamIds: DEV_IDS,
			enabled: true,
			locked: false,
			trust: "dev",
		});
		expect(await trustOf(insertedId)).toBe("dev");
		const doc = await serverFromToken(token);
		if (!doc) {
			throw new Error("token did not resolve");
		}
		const ctx = toServerCtx(doc);
		expect(ctx.trust).toBe("community");
		expect(steamIdAllowed(ctx, STRANGER)).toBe(true);
	});

	test("stays dev when locked or on a private address", () => {
		const _id = new mongoose.Types.ObjectId();
		const base = { _id, devSteamIds: DEV_IDS, trust: "dev" };
		for (const doc of [
			{ ...base, address: PUBLIC, locked: true },
			{ ...base, address: "10.1.2.3:27015", locked: false },
		]) {
			const ctx = toServerCtx(doc);
			expect(ctx.trust).toBe("dev");
			expect(steamIdAllowed(ctx, STRANGER)).toBe(false);
			expect(steamIdAllowed(ctx, DEV_IDS[0] as string)).toBe(true);
		}
		expect(toServerCtx({ _id, address: PUBLIC, trust: "official" }).trust).toBe(
			"official"
		);
	});
});
