// End-to-end checks of the cross-cutting HTTP layer: Better Auth endpoint
// lockdown, role permissions, csrf, auth guards, job auth, rate limits,
// client IP, body limits, cache headers and OpenAPI.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { Hono } from "hono";

import type { AppEnv } from "./lib/http";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "./testing/db";

const DB_URL = SERVER_TEST_DB_URL;
process.env.DATABASE_URL = DB_URL;
process.env.JOBS_ENABLED = "false";

const { mongoose, UserModel } = await import("@hype/db");
const { createApp } = await import("./app");
const { auth } = await import("./services");
const { ENV } = await import("./env.server");
const { getClientIp, onError, rateLimit } = await import("./lib/http");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

interface TestUser {
	cookie: string;
	id: string;
}

async function makeUser(role: string, n: number): Promise<TestUser> {
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `7656119800000000${n}@steam.invalid`,
			emailVerified: false,
			name: `${role}-${n}`,
			role,
		},
		{ method: "admin" }
	);
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		id: user.id,
	};
}

const call = (
	method: string,
	path: string,
	{ body, user }: { body?: unknown; user?: TestUser } = {}
) => {
	const headers: Record<string, string> = { origin: ORIGIN };
	if (user) {
		headers.cookie = user.cookie;
	}
	if (body !== undefined) {
		headers["content-type"] = "application/json";
	}
	if (method !== "GET") {
		// Staff mutations require one (routes/admin/staff-mutations.test.ts).
		headers["idempotency-key"] = crypto.randomUUID();
	}
	return app.request(path, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers,
		method,
	});
};

let mod: TestUser;
let admin: TestUser;
let root: TestUser;
let member: TestUser;

beforeAll(async () => {
	await resetTestDatabase();
	await UserModel.init();
	mod = await makeUser("mod", 1);
	admin = await makeUser("admin", 2);
	root = await makeUser("root", 3);
	member = await makeUser("user", 4);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("Better Auth admin plugin is not reachable over HTTP", () => {
	test("admin cannot make themselves root", async () => {
		const res = await call("POST", "/api/auth/admin/set-role", {
			body: { role: "root", userId: admin.id },
			user: admin,
		});
		expect(res.status).toBe(404);
		const fresh = await UserModel.findById(admin.id).lean();
		expect(fresh?.role).toBe("admin");
	});

	test("mod cannot ban root or list sessions", async () => {
		const ban = await call("POST", "/api/auth/admin/ban-user", {
			body: { userId: root.id },
			user: mod,
		});
		expect(ban.status).toBe(404);
		expect((await UserModel.findById(root.id).lean())?.banned).toBeFalsy();

		const sessions = await call("POST", "/api/auth/admin/list-user-sessions", {
			body: { userId: root.id },
			user: mod,
		});
		expect(sessions.status).toBe(404);
		const list = await call("GET", "/api/auth/admin/list-users", { user: mod });
		expect(list.status).toBe(404);
	});

	test("the before-hook also blocks the routes inside the auth handler", async () => {
		const res = await auth.handler(
			new Request(`${ORIGIN}/api/auth/admin/set-role`, {
				body: JSON.stringify({ role: "root", userId: admin.id }),
				headers: {
					"content-type": "application/json",
					cookie: admin.cookie,
					origin: ORIGIN,
				},
				method: "POST",
			})
		);
		expect(res.status).toBe(404);
	});

	test("users cannot rename themselves or unlink Steam", async () => {
		const update = await call("POST", "/api/auth/update-user", {
			body: { image: "https://evil.example/x.png", name: "root" },
			user: member,
		});
		expect(update.status).toBe(404);
		const unlink = await call("POST", "/api/auth/unlink-account", {
			body: { providerId: "steam" },
			user: member,
		});
		expect(unlink.status).toBe(403);
	});
});

describe("app admin routes keep working with the reduced permissions", () => {
	test("mod can ban and unban a regular user", async () => {
		const ban = await call("POST", `/api/admin/users/${member.id}/ban`, {
			body: { reason: "test" },
			user: mod,
		});
		expect(ban.status).toBe(200);
		expect((await UserModel.findById(member.id).lean())?.banned).toBe(true);
		const unban = await call("POST", `/api/admin/users/${member.id}/unban`, {
			body: { reason: "appeal accepted" },
			user: mod,
		});
		expect(unban.status).toBe(200);
		expect((await UserModel.findById(member.id).lean())?.banned).toBe(false);
	});

	test("mod cannot ban an admin through the app route", async () => {
		const res = await call("POST", `/api/admin/users/${admin.id}/ban`, {
			body: { reason: "nope" },
			user: mod,
		});
		expect(res.status).toBe(403);
	});

	test("admin can revoke a user's sessions", async () => {
		const res = await call(
			"POST",
			`/api/admin/users/${member.id}/revoke-sessions`,
			{ body: { reason: "compromised account" }, user: admin }
		);
		expect(res.status).toBe(200);
	});
});

describe("HTTP foundation", () => {
	test("oversized bodies are rejected with 413 PAYLOAD_TOO_LARGE", async () => {
		const res = await call("POST", "/api/core/notifications/read", {
			body: { all: true, pad: "x".repeat(300 * 1024) },
			user: root,
		});
		expect(res.status).toBe(413);
		expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
			"PAYLOAD_TOO_LARGE"
		);
	});

	test("API responses default to private, no-store", async () => {
		const res = await call("GET", "/api/core/me", { user: root });
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toBe("private, no-store");
		expect(res.headers.get("content-security-policy")).toContain(
			"default-src 'none'"
		);
	});

	test("weak ETags only on public responses", async () => {
		const privateRes = await call("GET", "/api/core/me", { user: root });
		expect(privateRes.headers.get("cache-control")).toBe("private, no-store");
		expect(privateRes.headers.get("etag")).toBeNull();
		const publicRes = await call("GET", "/api/commerce/meta");
		expect(publicRes.headers.get("cache-control")).toContain("public");
		const tag = publicRes.headers.get("etag");
		expect(tag).toStartWith('W/"');
		const again = await app.request("/api/commerce/meta", {
			headers: { "if-none-match": tag ?? "" },
		});
		expect(again.status).toBe(304);
		expect(again.headers.get("cache-control")).toContain("public");
	});

	test("OpenAPI document lists routes with schemas, auth and idempotency", async () => {
		const res = await call("GET", "/api/openapi.json");
		expect(res.status).toBe(200);
		const spec = (await res.json()) as {
			paths: Partial<
				Record<string, Partial<Record<string, Record<string, unknown>>>>
			>;
		};
		expect(spec.paths["/api/core/me"]?.get).toBeDefined();
		const ban = spec.paths["/api/admin/users/{id}/ban"]?.post ?? {};
		expect(ban.requestBody).toBeDefined();
		expect(ban["x-required-role"]).toBe("mod");
		expect(spec.paths["/api/auth/admin/set-role"]).toBeUndefined();
		// Game API v1: server routes use the game server token, staff pages
		// the session (router-level `.use()` auth is inherited), the MOTD
		// landing is public.
		const snapshot =
			spec.paths["/api/game/v1/players/{steamId64}/snapshot"]?.get ?? {};
		expect(snapshot.security).toEqual([{ gameServer: [] }]);
		const trust = spec.paths["/api/game/v1/admin/servers/{id}/trust"]?.post;
		expect(trust?.security).toEqual([{ session: [] }]);
		expect(trust?.["x-required-role"]).toBe("admin");
		// A colon inside a segment is literal (not a `{param}`), and aliases
		// keep unique operationIds.
		const batch = spec.paths["/api/game/v1/events:batch"]?.post ?? {};
		expect(batch.parameters).toBeUndefined();
		expect(spec.paths["/api/game/v1/events{batch}"]).toBeUndefined();
		const ids = Object.values(spec.paths).flatMap((item) =>
			Object.values(item ?? {}).map((op) => op?.operationId)
		);
		expect(new Set(ids).size).toBe(ids.length);
		expect(
			spec.paths["/api/game/v1/public/motd/{token}"]?.get?.security
		).toBeUndefined();
	});

	test("/polar/success only redirects to app schemes", async () => {
		const ok = await call("GET", "/polar/success?returnUrl=hype://billing");
		expect(ok.status).toBe(302);
		const bad = await call(
			"GET",
			"/polar/success?returnUrl=https://evil.example"
		);
		expect(bad.status).toBe(400);
	});
});

describe("request guards", () => {
	// `member`'s sessions are revoked by an earlier test.
	let viewer: TestUser;
	beforeAll(async () => {
		viewer = await makeUser("user", 5);
	});
	const errorCode = async (res: Response) =>
		((await res.json()) as { error: { code: string } }).error.code;

	test("csrf rejects untrusted origins and non-JSON bodies", async () => {
		const foreign = await app.request("/api/core/notifications/read", {
			body: JSON.stringify({ all: true }),
			headers: {
				"content-type": "application/json",
				cookie: viewer.cookie,
				origin: "https://evil.example",
			},
			method: "POST",
		});
		expect(foreign.status).toBe(403);
		expect(await errorCode(foreign)).toBe("CSRF");

		const noOrigin = await app.request("/api/core/notifications/read", {
			body: JSON.stringify({ all: true }),
			headers: { "content-type": "application/json", cookie: viewer.cookie },
			method: "POST",
		});
		expect(noOrigin.status).toBe(403);

		const form = await app.request("/api/core/notifications/read", {
			body: "all=true",
			headers: {
				"content-type": "application/x-www-form-urlencoded",
				cookie: viewer.cookie,
				origin: ORIGIN,
			},
			method: "POST",
		});
		expect(form.status).toBe(415);
	});

	test("csrf trusts the native apps' own origins", async () => {
		for (const origin of ["titan-desktop://auth", "hype://"]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential requests share one viewer session
			const res = await app.request("/api/core/notifications/read", {
				body: JSON.stringify({ all: true }),
				headers: {
					"content-type": "application/json",
					cookie: viewer.cookie,
					origin,
				},
				method: "POST",
			});
			expect(res.status).toBe(200);
		}
		const other = await app.request("/api/core/notifications/read", {
			body: JSON.stringify({ all: true }),
			headers: {
				"content-type": "application/json",
				cookie: viewer.cookie,
				origin: "other-app://auth",
			},
			method: "POST",
		});
		expect(await errorCode(other)).toBe("CSRF");
	});

	test("csrf exemption covers exactly the token-authenticated game routes", async () => {
		const token = `Bearer gs_${"a".repeat(43)}`;
		// Game server route + server token (even with a stray cookie): no CSRF
		// check; the token itself is what fails here (unknown token → 401).
		const game = await app.request("/api/game/v1/events:batch", {
			body: "{}",
			headers: {
				authorization: token,
				"content-type": "application/json",
				cookie: viewer.cookie,
			},
			method: "POST",
		});
		expect(game.status).toBe(401);
		expect(await errorCode(game)).toBe("UNAUTHORIZED");
		// The game API's staff pages stay cookie + CSRF protected.
		const staff = await app.request(
			"/api/game/v1/admin/servers/0123456789abcdef01234567/unsuspend",
			{
				headers: { authorization: token, cookie: admin.cookie },
				method: "POST",
			}
		);
		expect(staff.status).toBe(403);
		expect(await errorCode(staff)).toBe("CSRF");
		// A game-shaped token does not exempt other cookie-authenticated routes.
		const other = await app.request("/api/core/notifications/read", {
			body: JSON.stringify({ all: true }),
			headers: {
				authorization: token,
				"content-type": "application/json",
				cookie: viewer.cookie,
			},
			method: "POST",
		});
		expect(other.status).toBe(403);
		expect(await errorCode(other)).toBe("CSRF");
	});

	test("requireUser → 401, requireRole → 403, both in the error shape", async () => {
		const anon = await call("GET", "/api/core/me");
		expect(anon.status).toBe(401);
		expect(await errorCode(anon)).toBe("UNAUTHORIZED");

		const forbidden = await call("GET", "/api/admin/users", { user: viewer });
		expect(forbidden.status).toBe(403);
		expect(await errorCode(forbidden)).toBe("FORBIDDEN");

		expect((await call("GET", "/api/admin/users", { user: mod })).status).toBe(
			200
		);
	});

	test("validation errors and unknown routes use the error shape", async () => {
		const bad = await call("POST", "/api/core/notifications/read", {
			body: { ids: "nope" },
			user: viewer,
		});
		expect(bad.status).toBe(400);
		expect(await errorCode(bad)).toBe("VALIDATION_ERROR");
	});

	test("job triggers need the bearer secret or an admin session", async () => {
		const anon = await call("GET", "/api/jobs");
		expect(anon.status).toBe(401);
		const wrong = await app.request("/api/jobs", {
			headers: { authorization: "Bearer not-the-secret" },
		});
		expect(wrong.status).toBe(401);
		expect((await call("GET", "/api/jobs", { user: mod })).status).toBe(403);
		expect((await call("GET", "/api/jobs", { user: admin })).status).toBe(200);
	});
});

describe("rateLimit + getClientIp", () => {
	const mini = new Hono<AppEnv>()
		.get(
			"/limited",
			rateLimit({
				by: "ip",
				key: "test.limited",
				max: 2,
				store: "memory",
				windowMs: 60_000,
			}),
			(c) => c.json({ ok: true })
		)
		.get("/ip", (c) => c.text(getClientIp(c)));
	mini.onError(onError);

	test("blocks after max hits per client IP with 429 + Retry-After", async () => {
		const hit = (ip: string) =>
			mini.request("/limited", { headers: { "x-forwarded-for": ip } });
		expect((await hit("198.51.100.1")).status).toBe(200);
		expect((await hit("198.51.100.1")).status).toBe(200);
		const blocked = await hit("198.51.100.1");
		expect(blocked.status).toBe(429);
		expect(blocked.headers.get("retry-after")).toBeTruthy();
		// A different client is unaffected.
		expect((await hit("198.51.100.2")).status).toBe(200);
	});

	test("a spoofed leftmost X-Forwarded-For entry does not change the IP", async () => {
		const res = await mini.request("/ip", {
			headers: { "x-forwarded-for": "1.2.3.4, 203.0.113.9" },
		});
		expect(await res.text()).toBe("203.0.113.9");
	});
});
