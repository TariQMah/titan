// bun test packages/auth/src/plugins
// Steam sign-in with the desktop PKCE code exchange, end to end against an
// in-memory Better Auth instance (Steam's check_authentication is faked).
import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import type { BetterAuthPlugin } from "better-auth";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { APIError, createAuthMiddleware } from "better-auth/api";

import { BAN_TOKEN_TTL_SECONDS, verifyBanToken } from "../lib/ban-token";
import type { SteamCodeExchangeResult } from "./steam";
import {
	isCustomScheme,
	nativeRedirectGuard,
	pkceChallenge,
	steam,
	verifyPkce,
} from "./steam";
import type { Auth } from "./steam.testing";
import {
	APP_CALLBACK,
	BASE,
	CODE_RE,
	confirmTarget,
	cookiesOf,
	createTestAuth,
	DESKTOP_CALLBACK,
	exchange,
	fakeSteam,
	SECRET,
	STEAM_ID,
	signIn,
	VERIFIER,
} from "./steam.testing";

const EXPIRED_STATE_COOKIE_RE = /steam_state=;.*Max-Age=0/iu;

describe("PKCE helpers", () => {
	test("S256 matches RFC 7636 appendix B", () => {
		expect(pkceChallenge(VERIFIER)).toBe(
			"E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
		);
		expect(verifyPkce(VERIFIER, pkceChallenge(VERIFIER))).toBe(true);
		expect(verifyPkce(`${VERIFIER}x`, pkceChallenge(VERIFIER))).toBe(false);
	});
});

describe("desktop code exchange", () => {
	test("desktop callbacks require a code challenge", async () => {
		const auth = createTestAuth();
		const res = await signIn(auth, { callbackURL: DESKTOP_CALLBACK });
		expect(res.status).toBe(400);
		const unpinned = await signIn(auth, {
			callbackURL: "titan-desktop://x",
			codeChallenge: pkceChallenge(VERIFIER),
			codeChallengeMethod: "S256",
		});
		expect(unpinned.status).toBe(403);
	});

	test("the redirect carries a one-time code, never the session", async () => {
		const auth = createTestAuth();
		const res = await signIn(auth, {
			callbackURL: DESKTOP_CALLBACK,
			codeChallenge: pkceChallenge(VERIFIER),
			codeChallengeMethod: "S256",
		});
		const location = await confirmTarget(res);
		expect(location.startsWith("titan-desktop://auth?")).toBe(true);
		expect(location).not.toContain("cookie");
		expect(location).not.toContain("session_token");
		expect(cookiesOf(res)).not.toContain("session_token");
		const target = new URL(location);
		expect(target.searchParams.get("state")).toBe("0123456789abcdef");
		const code = target.searchParams.get("code") ?? "";
		expect(code).toMatch(CODE_RE);

		// Wrong verifier: rejected, and the code is burnt.
		const wrong = await exchange(auth, code, `${VERIFIER}x`);
		expect(wrong.status).toBe(401);
		const retry = await exchange(auth, code, VERIFIER);
		expect(retry.status).toBe(401);
	});

	test("the right verifier gets the session cookie exactly once", async () => {
		const auth = createTestAuth();
		const res = await signIn(auth, {
			callbackURL: DESKTOP_CALLBACK,
			codeChallenge: pkceChallenge(VERIFIER),
			codeChallengeMethod: "S256",
		});
		const code = new URL(await confirmTarget(res)).searchParams.get("code");
		const ok = await exchange(auth, code ?? "", VERIFIER);
		expect(ok.status).toBe(200);
		const cookie = cookiesOf(ok);
		expect(cookie).toContain(".session_token=");

		const session = await auth.api.getSession({
			headers: new Headers({ cookie }),
		});
		expect((session?.user as { steamId?: string } | undefined)?.steamId).toBe(
			STEAM_ID
		);

		const replay = await exchange(auth, code ?? "", VERIFIER);
		expect(replay.status).toBe(401);
	});

	test("no custom scheme can sign in without a code challenge", async () => {
		const auth = createTestAuth();
		for (const callbackURL of [
			APP_CALLBACK,
			"hype://",
			"titan-desktop://auth",
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sign-ins share one auth instance
			const res = await signIn(auth, { callbackURL });
			expect(res.status).toBe(400);
			expect(((await res.json()) as { code?: string }).code).toBe(
				"CODE_CHALLENGE_REQUIRED"
			);
		}
		// A challenge without S256 is not enough.
		const plain = await signIn(auth, {
			callbackURL: APP_CALLBACK,
			codeChallenge: pkceChallenge(VERIFIER),
		});
		expect(plain.status).toBe(400);
	});
});

async function appCode(auth: Auth): Promise<string> {
	const res = await signIn(auth, {
		callbackURL: APP_CALLBACK,
		codeChallenge: pkceChallenge(VERIFIER),
		codeChallengeMethod: "S256",
	});
	const location = await confirmTarget(res);
	expect(location.startsWith("hype://auth?code=")).toBe(true);
	expect(location).not.toContain("cookie");
	expect(location).not.toContain("session_token");
	expect(res.headers.getSetCookie().join(";")).not.toContain("session_token");
	return new URL(location).searchParams.get("code") ?? "";
}

describe("mobile code exchange (hype://auth)", () => {
	afterEach(() => {
		setSystemTime();
	});

	test("the right verifier gets the session in the body exactly once", async () => {
		const auth = createTestAuth();
		const code = await appCode(auth);
		expect(code).toMatch(CODE_RE);
		const ok = await exchange(auth, code, VERIFIER, "/steam/exchange");
		expect(ok.status).toBe(200);
		expect(ok.headers.getSetCookie()).toEqual([]);
		expect(ok.headers.get("cache-control")).toBe("no-store");
		const body = (await ok.json()) as SteamCodeExchangeResult;
		expect(body.user.steamId).toBe(STEAM_ID);
		expect(body.cookieName).toBe("better-auth.session_token");
		expect(body.setCookie.startsWith(`${body.cookieName}=${body.token};`)).toBe(
			true
		);
		expect(new Date(body.expiresAt).getTime()).toBeGreaterThan(Date.now());

		const session = await auth.api.getSession({
			headers: new Headers({ cookie: `${body.cookieName}=${body.token}` }),
		});
		expect(session?.user.id).toBe(body.user.id);

		const replay = await exchange(auth, code, VERIFIER, "/steam/exchange");
		expect(replay.status).toBe(401);
	});

	test("custom-scheme callbacks ask before handing the code to the app", async () => {
		const auth = createTestAuth();
		const res = await signIn(auth, {
			callbackURL: APP_CALLBACK,
			codeChallenge: pkceChallenge(VERIFIER),
			codeChallengeMethod: "S256",
		});
		expect(res.status).toBe(200);
		// No silent redirect: an app that merely claims hype:// gets nothing
		// unless the user confirms on our origin.
		expect(res.headers.get("location")).toBeNull();
		expect(res.headers.get("x-frame-options")).toBe("DENY");
		// The single-use state cookie is still cleared on the page response.
		expect(res.headers.getSetCookie().join(";")).toMatch(
			EXPIRED_STATE_COOKIE_RE
		);
		const html = await res.text();
		expect(html).toContain("the titan.tf app");
		expect(html).toContain(STEAM_ID);
		expect(html).toContain('class="no" href="hype://auth?error=access_denied"');
	});

	test("a claimed https callback gets the code without the prompt", async () => {
		const auth = createTestAuth();
		const res = await signIn(auth, {
			callbackURL: `${BASE}/app/auth`,
			codeChallenge: pkceChallenge(VERIFIER),
			codeChallengeMethod: "S256",
		});
		expect(res.status).toBe(302);
		const location = new URL(res.headers.get("location") ?? "");
		expect(location.pathname).toBe("/app/auth");
		const code = location.searchParams.get("code") ?? "";
		expect(code).toMatch(CODE_RE);
		expect(res.headers.getSetCookie().join(";")).not.toContain("session_token");
		const ok = await exchange(auth, code, VERIFIER, "/steam/exchange");
		expect(ok.status).toBe(200);
	});

	test("an unredeemed code leaves no session behind", async () => {
		const auth = createTestAuth();
		await appCode(auth);
		const ctx = await auth.$context;
		expect(await ctx.adapter.findMany({ model: "session" })).toHaveLength(0);
		const verifications = await ctx.adapter.findMany<{ value: string }>({
			model: "verification",
		});
		expect(verifications.map((v) => v.value).join("")).not.toContain(
			"sessionToken"
		);
	});

	test("a wrong verifier burns the code and revokes the session", async () => {
		const auth = createTestAuth();
		const code = await appCode(auth);
		const wrong = await exchange(auth, code, "x".repeat(43), "/steam/exchange");
		expect(wrong.status).toBe(401);
		expect(((await wrong.json()) as { code?: string }).code).toBe(
			"INVALID_CODE"
		);
		const retry = await exchange(auth, code, VERIFIER, "/steam/exchange");
		expect(retry.status).toBe(401);
		const ctx = await auth.$context;
		const sessions = await ctx.adapter.findMany({ model: "session" });
		expect(sessions).toHaveLength(0);
	});

	test("codes expire after 60 seconds", async () => {
		const auth = createTestAuth();
		const code = await appCode(auth);
		setSystemTime(new Date(Date.now() + 61_000));
		const late = await exchange(auth, code, VERIFIER, "/steam/exchange");
		expect(late.status).toBe(401);
	});

	test("malformed codes and verifiers are rejected", async () => {
		const auth = createTestAuth();
		const res = await exchange(auth, "short", "short", "/steam/exchange");
		expect(res.status).toBe(400);
	});

	test("the desktop alias shares codes but answers with Set-Cookie", async () => {
		const auth = createTestAuth();
		const code = await appCode(auth);
		const ok = await exchange(auth, code, VERIFIER);
		expect(ok.status).toBe(200);
		expect(cookiesOf(ok)).toContain(".session_token=");
	});
});

describe("native redirect guard", () => {
	test("custom schemes are detected", () => {
		expect(isCustomScheme("hype://auth")).toBe(true);
		expect(isCustomScheme("exp://192.168.1.2:8081/--/")).toBe(true);
		expect(isCustomScheme("https://hype.gg/x")).toBe(false);
		expect(isCustomScheme("/settings")).toBe(false);
	});

	test("strips a cookie hand-off added by another plugin", async () => {
		const leaky = {
			endpoints: {},
			hooks: {
				after: [
					{
						// biome-ignore lint/suspicious/useAwait: createAuthMiddleware expects an async handler
						handler: createAuthMiddleware(async (ctx) => {
							ctx.setHeader(
								"location",
								"hype://auth?cookie=hype.session_token%3Dx&a=1"
							);
						}),
						matcher: () => true,
					},
				],
			},
			id: "leaky",
		} satisfies BetterAuthPlugin;
		const auth = betterAuth({
			baseURL: BASE,
			database: memoryAdapter({
				account: [],
				session: [],
				user: [],
				verification: [],
			}),
			plugins: [leaky, nativeRedirectGuard()],
			secret: SECRET,
		});
		const res = await auth.handler(new Request(`${BASE}/api/auth/ok`));
		expect(res.headers.get("location")).toBe("hype://auth?a=1");
	});
});

describe("banned sign-in", () => {
	test("the redirect carries a short-lived token for the verified SteamID", async () => {
		const secret = "test-secret-test-secret-test-secret";
		const auth = betterAuth({
			baseURL: BASE,
			database: memoryAdapter({
				account: [],
				session: [],
				user: [],
				verification: [],
			}),
			plugins: [
				steam({
					fetch: fakeSteam,
					onSignIn: () => {
						throw APIError.from("FORBIDDEN", {
							code: "BANNED_USER",
							message: "You have been banned",
						});
					},
				}),
			],
			secret,
			user: {
				additionalFields: {
					steamId: { input: false, required: false, type: "string" },
				},
			},
		});
		const res = await signIn(auth as unknown as Auth, { callbackURL: "/" });
		expect(res.status).toBe(302);
		const location = new URL(res.headers.get("location") ?? "", BASE);
		expect(location.searchParams.get("error")).toBe("banned_user");
		const token = location.searchParams.get("ban");
		expect(verifyBanToken(secret, token)).toBe(STEAM_ID);
		// Forged or expired tokens are refused.
		expect(verifyBanToken("other-secret", token)).toBeNull();
		expect(
			verifyBanToken(
				secret,
				token,
				new Date(Date.now() + (BAN_TOKEN_TTL_SECONDS + 1) * 1000)
			)
		).toBeNull();
		expect(
			verifyBanToken(secret, token?.replace(STEAM_ID, "76561198000000002"))
		).toBeNull();
		expect(cookiesOf(res)).not.toContain("session_token=");
	});
});
