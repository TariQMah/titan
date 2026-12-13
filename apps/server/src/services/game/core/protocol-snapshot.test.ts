// Foundation tests, part 2 (ARCHITECTURE.md §14.1): snapshots, revs and hot
// values, settings LWW, MOTD single sign-on and the v1 aliases. Shared
// pieces in protocol.fixtures.ts.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	GameMotdTokenModel,
	GamePlayerRevModel,
	GamePresenceModel,
	mongoose,
	PLUS_LIFETIME,
	ProfileModel,
	SessionModel,
	UserModel,
} from "@hype/db";
import { SNAPSHOT_SECTIONS } from "@hype/game-contract";

import type { App } from "../../../app";
import { registerTestEvents } from "../testing/fixtures";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import type { Sections } from "./protocol.fixtures";
import { A, B, REV_RE } from "./protocol.fixtures";

let app: App;

beforeAll(async () => {
	app = await setupGameTests();
	registerTestEvents();
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

describe("snapshot, revs and hot values", () => {
	test("snapshot ETag/304, private sections only for present players, hot values and revs", async () => {
		const sim = await createSimServer(app);
		const other = await createSimServer(app);
		sim.connect(A, "Alice");
		await sim.flush();
		const s1 = await sim.snapshot(A);
		expect(s1.status).toBe(200);
		expect(s1.etag).toBeString();
		const sections = (s1.body?.sections ?? {}) as Sections;
		expect(sections.profile?.steamId).toBe(A);
		expect(sections.profile?.level).toBe(1);
		expect(sections.settings?.volume).toBe(100);
		const flat = (s1.body?.flat ?? {}) as Record<
			string,
			Record<string, string> | undefined
		>;
		expect(flat.settings?.["settings.globalChat"]).toBe("1");
		expect((await sim.snapshot(A, { etag: s1.etag as string })).status).toBe(
			304
		);
		// Another server gets public sections; private ones are NOT_PRESENT
		// stubs (no ETag, so the snapshot is never cached as complete).
		const foreign = await other.snapshot(A);
		expect(foreign.etag).toBeNull();
		const foreignSections = (foreign.body?.sections ?? {}) as Record<
			string,
			unknown
		>;
		expect(Object.keys(foreignSections)).toContain("profile");
		for (const [name, body] of Object.entries(foreignSections)) {
			const visibility =
				SNAPSHOT_SECTIONS[name as keyof typeof SNAPSHOT_SECTIONS]?.visibility;
			if (visibility === "private") {
				expect(body).toEqual({ error: "NOT_PRESENT" });
			}
		}
		expect(foreignSections.settings).toEqual({ error: "NOT_PRESENT" });
		expect(foreign.body?.flat).not.toHaveProperty("settings");
		// A community server never gets private sections at all.
		const community = await createSimServer(app, { trust: "community" });
		const fromCommunity = await community.snapshot(A);
		for (const name of Object.keys(fromCommunity.body?.sections as object)) {
			expect(
				SNAPSHOT_SECTIONS[name as keyof typeof SNAPSHOT_SECTIONS]?.visibility
			).toBe("public");
		}

		// Hot values from the kernel.
		sim.emit("debug.testGrant", A, { cents: 125 });
		const grant = await sim.flush();
		expect(grant.responses[0]?.body?.hot[A]?.["wallet.credits"]).toBe("125");

		// player.settings.set touches the settings section → rev in the batch and in players:revs.
		sim.emit("player.settings.set", A, { patch: { volume: 40 } });
		const set = await sim.flush();
		const rev = set.responses[0]?.body?.revs[A]?.settings;
		expect(rev).toMatch(REV_RE);
		// Every readable section is listed (ZERO_REV when it never changed), so a
		// section the plugin never received is always fetched.
		const polled = (await sim.revs([A, B])).revs;
		expect(Object.keys(polled)).toEqual([A]);
		expect(polled).toMatchObject({
			[A]: { settings: rev as string, wallet: "0000000000000000" },
		});
		const s2 = await sim.snapshot(A, { etag: s1.etag as string });
		expect(s2.status).toBe(200);
		const s2Sections = (s2.body?.sections ?? {}) as Sections;
		expect(s2Sections.settings?.volume).toBe(40);
		const s2Revs = (s2.body?.revs ?? {}) as Record<string, string | undefined>;
		expect(s2Revs.settings).toBe(rev as string);
	});

	test("snapshot starts the profile, presence and revs reads together", async () => {
		const sim = await createSimServer(app);
		sim.connect(A, "Alice");
		await sim.flush();
		const profiles = ProfileModel.collection.collectionName;
		const others = [
			GamePresenceModel.collection.collectionName,
			GamePlayerRevModel.collection.collectionName,
		];
		const started = new Set<string>();
		const first: { othersStarted?: boolean } = {};
		let release: () => void = () => undefined;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		const { exec } = mongoose.Query.prototype;
		// Hold the profile read until the other two reads have started (or
		// 500 ms passed): a sequential snapshot starts them only afterwards.
		mongoose.Query.prototype.exec = async function (
			this: mongoose.Query<unknown, unknown>,
			...args: unknown[]
		) {
			const name = this.model.collection.collectionName;
			started.add(name);
			if (others.every((o) => started.has(o))) {
				release();
			}
			// Only the first profile read is the snapshot's own lookup.
			if (name === profiles && first.othersStarted === undefined) {
				await Promise.race([
					gate,
					new Promise((resolve) => setTimeout(resolve, 500)),
				]);
				first.othersStarted = others.every((o) => started.has(o));
			}
			return exec.apply(this, args as []);
		} as typeof exec;
		try {
			expect((await sim.snapshot(A)).status).toBe(200);
		} finally {
			mongoose.Query.prototype.exec = exec;
		}
		expect(first.othersStarted).toBe(true);
	});

	test("player.settings.set is last-write-wins per key against website edits", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		await ProfileModel.updateOne(
			{ steamId: A },
			{
				$set: {
					"gameSettings.volume": 10,
					"gameSettingsUpdatedAt.volume": new Date(Date.now() + 60_000),
				},
			}
		);
		const row = sim.emit("player.settings.set", A, {
			patch: { snow: false, volume: 90 },
		});
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(row.seq))?.result).toEqual({
			applied: ["snow"],
			ignored: ["volume"],
		});
		const p = await ProfileModel.findOne({ steamId: A }).lean();
		expect(p?.gameSettings?.volume).toBe(10);
		expect(p?.gameSettings?.snow).toBe(false);
	});

	test("lifetime Titan+ is expiresAt null in the profile section, which keeps its ETag", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		// The lifetime sentinel (year 9999) is past the contract's UnixSeconds.
		await ProfileModel.updateOne(
			{ steamId: A },
			{ $set: { plusUntil: PLUS_LIFETIME } }
		);
		const snap = await sim.snapshot(A);
		expect(snap.status).toBe(200);
		expect(snap.etag).toBeString();
		const sections = (snap.body?.sections ?? {}) as Sections;
		expect(sections.profile?.plus).toEqual({ active: true, expiresAt: null });
		expect((await sim.snapshot(A, { etag: snap.etag as string })).status).toBe(
			304
		);
	});

	test("bootstrap answers with the server identity, the event catalogue and an ETag", async () => {
		const sim = await createSimServer(app, { trust: "community" });
		const res = await sim.request("GET", "/bootstrap");
		expect(res.status).toBe(200);
		const etag = res.headers.get("etag");
		const body = (await res.json()) as {
			api: { events: Record<string, { class: string } | undefined> };
			server: { capabilities: string[]; trust: string };
		};
		expect(body.server.trust).toBe("community");
		expect(body.server.capabilities).not.toContain("value");
		expect(body.api.events["session.start"]?.class).toBe("session");
		const again = await sim.request("GET", "/bootstrap", undefined, {
			"if-none-match": etag as string,
		});
		expect(again.status).toBe(304);
	});
});

describe("MOTD single sign-on", () => {
	test("token rules and the scoped session", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		const mint = await sim.request("POST", `/players/${A}/motd-token`, {
			redirect: "/inventory",
		});
		expect(mint.status).toBe(200);
		const { url } = (await mint.json()) as { url: string };
		const again = await sim.request("POST", `/players/${A}/motd-token`, {});
		expect(again.status).toBe(429);
		const absent = await sim.request("POST", `/players/${B}/motd-token`, {});
		expect(absent.status).toBe(404);

		const community = await createSimServer(app, { trust: "community" });
		const forbidden = await community.request(
			"POST",
			`/players/${A}/motd-token`,
			{}
		);
		expect(forbidden.status).toBe(403);

		const path = new URL(url).pathname;
		const exchange = await app.request(path);
		expect(exchange.status).toBe(302);
		expect(exchange.headers.get("location")).toEndWith("/inventory");
		const setCookie = exchange.headers.get("set-cookie") ?? "";
		const cookie = setCookie.split(";")[0] as string;
		expect(cookie).toContain("session_token=");

		const me = await app.request("/api/core/me", { headers: { cookie } });
		expect(me.status).toBe(200);
		const admin = await app.request("/api/game/v1/admin/events", {
			headers: { cookie },
		});
		expect(admin.status).toBe(403);
		expect(
			((await admin.json()) as { error: { code: string } }).error.code
		).toBe("SCOPE");
		const reuse = await app.request(path);
		expect(reuse.headers.get("location")).toContain("error=motd_expired");
	});

	test("the scoped session is never refreshed and never blocks the next exchange", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		const exchange = async (browserCookie?: string) => {
			await GameMotdTokenModel.deleteMany({ steamId: A });
			const mint = await sim.request("POST", `/players/${A}/motd-token`, {});
			const { url } = (await mint.json()) as { url: string };
			return app.request(new URL(url).pathname, {
				headers: browserCookie ? { cookie: browserCookie } : {},
			});
		};
		const first = await exchange();
		expect(first.status).toBe(302);
		const cookie = (first.headers.getSetCookie?.() ?? [])
			.map((c) => c.split(";")[0])
			.join("; ");
		expect(cookie).toContain("session_token=");
		expect(cookie).toContain("dont_remember=");
		const before = await SessionModel.collection.findOne({
			scope: "game-motd",
		});
		expect(before?.expiresAt).toBeInstanceOf(Date);
		expect(
			(await app.request("/api/core/me", { headers: { cookie } })).status
		).toBe(200);
		expect(
			(await app.request("/api/auth/get-session", { headers: { cookie } }))
				.status
		).toBe(200);
		// A copied session cookie alone (no dont_remember) is not refreshed either.
		const tokenOnly = cookie
			.split("; ")
			.filter((c) => c.includes("session_token="))
			.join("; ");
		await app.request("/api/core/me", { headers: { cookie: tokenOnly } });
		await app.request("/api/auth/get-session", {
			headers: { cookie: tokenOnly },
		});
		const after = await SessionModel.collection.findOne({
			token: before?.token,
		});
		expect(after?.expiresAt.getTime()).toBe(before?.expiresAt.getTime());

		// The next MOTD link works with the first cookie still in the browser,
		// and replaces the old scoped session.
		const second = await exchange(cookie);
		expect(second.status).toBe(302);
		expect(second.headers.get("location")).not.toContain("error");
		expect(await SessionModel.countDocuments({ token: before?.token })).toBe(0);

		// Past its hard lifetime a scoped session is revoked, whatever expiresAt says.
		const newest = await SessionModel.collection.findOne({
			scope: "game-motd",
		});
		await SessionModel.collection.updateOne(
			{ _id: newest?._id },
			{
				$set: {
					createdAt: new Date(Date.now() - 3 * 3_600_000),
					expiresAt: new Date(Date.now() + 86_400_000),
				},
			}
		);
		const newCookie = (second.headers.getSetCookie?.() ?? [])
			.map((c) => c.split(";")[0])
			.join("; ");
		const me = await app.request("/api/core/me", {
			headers: { cookie: newCookie },
		});
		expect(me.status).toBe(401);
		expect(
			await SessionModel.collection.countDocuments({ _id: newest?._id })
		).toBe(0);
	});

	test("never for staff accounts", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		await UserModel.updateOne({ steamId: A }, { $set: { role: "mod" } });
		const res = await sim.request("POST", `/players/${A}/motd-token`, {});
		expect(res.status).toBe(403);
	});
});

describe("aliases", () => {
	test("v1 heartbeat and the legacy /api/servers/game alias accept the same token", async () => {
		const sim = await createSimServer(app);
		expect((await sim.heartbeat()).status).toBe(200);
		const legacy = await app.request("/api/servers/game/version", {
			headers: { authorization: `Bearer ${sim.token}` },
		});
		expect(legacy.status).toBe(200);
		expect((await sim.request("GET", "/version")).status).toBe(200);
	});
});
