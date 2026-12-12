// Fresh sign-in (account export / deletion): only a normal Steam sign-in from
// the last 10 minutes counts. A session Titan Desktop got from a signed-in
// browser (`signInVia`), a scoped session and an impersonation never do.
import { describe, expect, test } from "bun:test";
import { SIGN_IN_VIA_BROWSER_SESSION, steam } from "@hype/auth/plugins/steam";
import { FRESH_SIGNIN_SECONDS } from "@hype/contracts/account-data";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { makeSignature } from "better-auth/crypto";
import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";

import { DomainError } from "./errors";
import { isFreshSignIn, requireFreshSignIn } from "./fresh-sign-in";
import type { AppEnv } from "./http";

const BASE = "http://localhost:3000";
const SECRET = "test-secret-test-secret-test-secret";

function guardedApp(session: Record<string, unknown> | null) {
	const app = new Hono<AppEnv>();
	app.use(async (c, next) => {
		c.set("session", session as AppEnv["Variables"]["session"]);
		await next();
	});
	app.post("/export", requireFreshSignIn, (c) => c.json({ ok: true }));
	app.onError((error, c) =>
		error instanceof DomainError
			? c.json({ code: error.code }, error.status as ContentfulStatusCode)
			: c.json({ code: "INTERNAL" }, 500)
	);
	return app;
}

async function codeOf(res: Response) {
	return ((await res.json()) as { code?: string }).code;
}

describe("isFreshSignIn", () => {
	const now = Date.now();

	test("a Steam sign-in from the last 10 minutes counts", () => {
		expect(isFreshSignIn({ createdAt: new Date(now - 60_000) }, now)).toBe(
			true
		);
		expect(
			isFreshSignIn(
				{ createdAt: new Date(now - (FRESH_SIGNIN_SECONDS + 1) * 1000) },
				now
			)
		).toBe(false);
	});

	test("a browser-session hand-off, a scope or an impersonation never counts", () => {
		const createdAt = new Date(now);
		expect(
			isFreshSignIn({ createdAt, signInVia: SIGN_IN_VIA_BROWSER_SESSION }, now)
		).toBe(false);
		expect(isFreshSignIn({ createdAt, scope: "game-motd" }, now)).toBe(false);
		expect(isFreshSignIn({ createdAt, impersonatedBy: "staff-id" }, now)).toBe(
			false
		);
	});
});

describe("requireFreshSignIn with Better Auth sessions", () => {
	test("a session minted by the desktop shortcut gets 403 REAUTH_REQUIRED", async () => {
		const auth = betterAuth({
			baseURL: BASE,
			database: memoryAdapter({
				account: [],
				session: [],
				user: [],
				verification: [],
			}),
			plugins: [steam()],
			secret: SECRET,
		});
		const ctx = await auth.$context;
		const user = await ctx.internalAdapter.createUser(
			{
				email: "76561198000000001@steam.invalid",
				emailVerified: false,
				name: "Player",
			},
			{ method: "admin" }
		);
		const sessionFor = async (override?: Record<string, unknown>) => {
			const created = await ctx.internalAdapter.createSession(
				user.id,
				false,
				override
			);
			const signature = await makeSignature(created.token, SECRET);
			const found = await auth.api.getSession({
				headers: new Headers({
					cookie: `better-auth.session_token=${encodeURIComponent(`${created.token}.${signature}`)}`,
				}),
			});
			return found?.session as unknown as Record<string, unknown>;
		};

		const handedOff = await sessionFor({
			signInVia: SIGN_IN_VIA_BROWSER_SESSION,
		});
		expect(handedOff.signInVia).toBe(SIGN_IN_VIA_BROWSER_SESSION);
		const refused = await guardedApp(handedOff).request("/export", {
			method: "POST",
		});
		expect(refused.status).toBe(403);
		expect(await codeOf(refused)).toBe("REAUTH_REQUIRED");

		const steamSignIn = await sessionFor();
		const allowed = await guardedApp(steamSignIn).request("/export", {
			method: "POST",
		});
		expect(allowed.status).toBe(200);
	});

	test("no session gets 403 REAUTH_REQUIRED", async () => {
		const res = await guardedApp(null).request("/export", { method: "POST" });
		expect(res.status).toBe(403);
		expect(await codeOf(res)).toBe("REAUTH_REQUIRED");
	});
});
