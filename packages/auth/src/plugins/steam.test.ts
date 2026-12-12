// bun test packages/auth/src/plugins
// Steam sign-in with the desktop PKCE code exchange, end to end against an
// in-memory Better Auth instance (Steam's check_authentication is faked).
import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import type { BetterAuthPlugin } from "better-auth";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { makeSignature } from "better-auth/crypto";

import { BAN_TOKEN_TTL_SECONDS, verifyBanToken } from "../lib/ban-token";
import type { SteamCodeExchangeResult } from "./steam";
import {
	isCustomScheme,
	isDesktopCallback,
	nativeRedirectGuard,
	pkceChallenge,
	SIGN_IN_VIA_BROWSER_SESSION,
	STEAM_OPENID_ENDPOINT,
	steam,
	verifyPkce,
} from "./steam";

const BASE = "http://localhost:3000";
const SECRET = "test-secret-test-secret-test-secret";
const STEAM_ID = "76561198000000001";
const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const DESKTOP_CALLBACK = "titan-desktop://auth?state=0123456789abcdef";
const APP_CALLBACK = "hype://auth";
const CODE_RE = /^[A-Za-z0-9]{48}$/u;
const CONTINUE_LINK_RE = /<a class="go" href="(?<href>[^"]+)"/u;
const CONTINUE_FORM_RE =
	/<form method="post" action="(?<action>[^"]+)"><input type="hidden" name="token" value="(?<token>[^"]+)">/u;
const DESKTOP_CODE_RE = /code=|[A-Za-z0-9]{48}(?![A-Za-z0-9])/u;
const EXPIRED_STATE_COOKIE_RE = /steam_state=;.*Max-Age=0/iu;

const fakeSteam = (async () =>
	new Response(
		"ns:http://specs.openid.net/auth/2.0\nis_valid:true\n"
	)) as unknown as typeof fetch;

function createTestAuth() {
	return betterAuth({
		baseURL: BASE,
		database: memoryAdapter({
			account: [],
			session: [],
			user: [],
			verification: [],
		}),
		plugins: [steam({ fetch: fakeSteam }), nativeRedirectGuard()],
		secret: SECRET,
		// What the admin plugin (`impersonatedBy`) and the app (`scope`) add.
		session: {
			additionalFields: {
				impersonatedBy: { input: false, required: false, type: "string" },
				scope: { input: false, required: false, type: "string" },
			},
		},
		trustedOrigins: ["titan-desktop://auth", "hype://"],
		user: {
			additionalFields: {
				steamId: { input: false, required: false, type: "string" },
			},
		},
	});
}

type Auth = ReturnType<typeof createTestAuth>;

function cookiesOf(res: Response): string {
	return res.headers
		.getSetCookie()
		.map((c) => c.split(";")[0])
		.join("; ");
}

/** sign-in → Steam → callback; returns the callback's redirect response. */
async function signIn(auth: Auth, query: Record<string, string>) {
	const start = await auth.handler(
		new Request(`${BASE}/api/auth/steam/sign-in?${new URLSearchParams(query)}`)
	);
	if (start.status !== 302) {
		return start;
	}
	const steamUrl = new URL(start.headers.get("location") ?? "");
	const returnTo = steamUrl.searchParams.get("openid.return_to") ?? "";
	const claimed = `https://steamcommunity.com/openid/id/${STEAM_ID}`;
	const callback = new URL(returnTo);
	for (const [key, value] of Object.entries({
		"openid.assoc_handle": "1",
		"openid.claimed_id": claimed,
		"openid.identity": claimed,
		"openid.mode": "id_res",
		"openid.ns": "http://specs.openid.net/auth/2.0",
		"openid.op_endpoint": STEAM_OPENID_ENDPOINT,
		"openid.response_nonce": "n",
		"openid.return_to": returnTo,
		"openid.sig": "s",
		"openid.signed":
			"signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle",
	})) {
		callback.searchParams.set(key, value);
	}
	return auth.handler(
		new Request(callback.toString(), { headers: { cookie: cookiesOf(start) } })
	);
}

/** The confirmation page's "Continue" target (custom-scheme callbacks). */
async function confirmTarget(res: Response): Promise<string> {
	expect(res.status).toBe(200);
	expect(res.headers.get("content-type")).toContain("text/html");
	expect(res.headers.get("cache-control")).toBe("no-store");
	expect(res.headers.get("location")).toBeNull();
	const html = await res.text();
	const href = CONTINUE_LINK_RE.exec(html)?.[1] ?? "";
	return href.replaceAll("&amp;", "&");
}

function exchange(
	auth: Auth,
	code: string,
	codeVerifier: string,
	path = "/steam/desktop/exchange"
) {
	return auth.handler(
		new Request(`${BASE}/api/auth${path}`, {
			body: JSON.stringify({ code, codeVerifier }),
			headers: {
				"content-type": "application/json",
				origin: "titan-desktop://auth",
			},
			method: "POST",
		})
	);
}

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

describe("desktop sign-in from a browser already signed in to titan.tf", () => {
	const desktopQuery = {
		callbackURL: DESKTOP_CALLBACK,
		codeChallenge: pkceChallenge(VERIFIER),
		codeChallengeMethod: "S256",
	};
	const start = (auth: Auth, query: Record<string, string>, cookie: string) =>
		auth.handler(
			new Request(
				`${BASE}/api/auth/steam/sign-in?${new URLSearchParams(query)}`,
				{ headers: { cookie } }
			)
		);

	/** The page's Continue form: where it posts and its single-use token. */
	async function continueForm(res: Response) {
		expect(res.status).toBe(200);
		expect(res.headers.get("location")).toBeNull();
		const html = await res.text();
		const match = CONTINUE_FORM_RE.exec(html);
		expect(match).not.toBeNull();
		return {
			action: match?.groups?.action ?? "",
			html,
			token: match?.groups?.token ?? "",
		};
	}

	/** Taps Continue: the form POST from our origin with `cookie`. */
	function tapContinue(
		auth: Auth,
		form: { action: string; token: string },
		cookie: string
	) {
		return auth.handler(
			new Request(form.action, {
				body: new URLSearchParams({ token: form.token }).toString(),
				headers: {
					"content-type": "application/x-www-form-urlencoded",
					cookie,
					origin: BASE,
					"sec-fetch-site": "same-origin",
				},
				method: "POST",
			})
		);
	}

	/** Shortcut page → Continue → the app link the redirect carries. */
	async function shortcutTarget(auth: Auth, cookie: string): Promise<URL> {
		const form = await continueForm(await start(auth, desktopQuery, cookie));
		const res = await tapContinue(auth, form, cookie);
		expect(res.status).toBe(302);
		return new URL(res.headers.get("location") ?? "");
	}

	test("skips Steam and asks to continue as the signed-in account", async () => {
		const auth = createTestAuth();
		const web = await signIn(auth, { callbackURL: "/" });
		expect(web.status).toBe(302);
		const cookie = cookiesOf(web);
		expect(cookie).toContain(".session_token=");

		const res = await start(auth, desktopQuery, cookie);
		const html = await res.clone().text();
		expect(html).toContain("Use another Steam account");
		expect(html).toContain("prompt=login");
		const target = await shortcutTarget(auth, cookie);
		expect(target.protocol).toBe("titan-desktop:");
		expect(target.searchParams.get("state")).toBe("0123456789abcdef");
		const ok = await exchange(
			auth,
			target.searchParams.get("code") ?? "",
			VERIFIER
		);
		expect(ok.status).toBe(200);
		expect(cookiesOf(ok)).toContain(".session_token=");
	});

	test("the session it hands over is marked and never a fresh sign-in", async () => {
		const auth = createTestAuth();
		const cookie = cookiesOf(await signIn(auth, { callbackURL: "/" }));
		const target = await shortcutTarget(auth, cookie);
		const ok = await exchange(
			auth,
			target.searchParams.get("code") ?? "",
			VERIFIER
		);
		const handedOff = await sessionOf(auth, cookiesOf(ok));
		expect(handedOff?.signInVia).toBe(SIGN_IN_VIA_BROWSER_SESSION);

		// A Steam sign-in for the desktop carries no marker.
		const viaSteam = await signIn(auth, desktopQuery);
		const steamCode = new URL(await confirmTarget(viaSteam)).searchParams.get(
			"code"
		);
		const steamOk = await exchange(auth, steamCode ?? "", VERIFIER);
		expect((await sessionOf(auth, cookiesOf(steamOk)))?.signInVia).toBeFalsy();
	});

	test("the page holds no code; only the Continue POST issues one", async () => {
		const auth = createTestAuth();
		const cookie = cookiesOf(await signIn(auth, { callbackURL: "/" }));
		const res = await start(auth, desktopQuery, cookie);
		const csp = res.headers.get("content-security-policy") ?? "";
		expect(csp).toContain("form-action 'self' titan-desktop:");
		expect(res.headers.get("cross-origin-opener-policy")).toBe("same-origin");
		expect(res.headers.get("referrer-policy")).toBe("same-origin");
		const form = await continueForm(res);
		expect(form.action).toBe(`${BASE}/api/auth/steam/desktop/continue`);
		expect(form.html.replace(form.token, "")).not.toMatch(DESKTOP_CODE_RE);
		// No code exists until Continue: nothing to redeem yet.
		const ctx = await auth.$context;
		const pending = await ctx.adapter.findMany<{ identifier: string }>({
			model: "verification",
		});
		expect(
			pending.some((v) => v.identifier.startsWith("steam-desktop-code:"))
		).toBe(false);
		// The token is not a code.
		expect((await exchange(auth, form.token, VERIFIER)).status).toBe(401);

		const go = await tapContinue(auth, form, cookie);
		expect(go.status).toBe(302);
		const code =
			new URL(go.headers.get("location") ?? "").searchParams.get("code") ?? "";
		expect(code).toMatch(CODE_RE);
		// Single use.
		const again = await tapContinue(auth, form, cookie);
		expect(again.status).toBe(400);
		expect(again.headers.get("location")).toBeNull();
		expect(await again.text()).toContain("Sign-in expired");
	});

	test("the Continue token works only for the session that was shown the page", async () => {
		const auth = createTestAuth();
		const cookie = cookiesOf(await signIn(auth, { callbackURL: "/" }));
		const userId = String((await sessionOf(auth, cookie))?.userId);
		const form = await continueForm(await start(auth, desktopQuery, cookie));
		const otherSession = await mintCookie(auth, userId, {});
		const refused = await tapContinue(auth, form, otherSession);
		expect(refused.status).toBe(400);
		expect(refused.headers.get("location")).toBeNull();
		// Burnt by the refused attempt.
		expect((await tapContinue(auth, form, cookie)).status).toBe(400);

		const signedOut = await continueForm(
			await start(auth, desktopQuery, cookie)
		);
		expect((await tapContinue(auth, signedOut, "")).status).toBe(400);
	});

	test("staff viewing as the player and scoped sessions go through Steam", async () => {
		const auth = createTestAuth();
		const web = await sessionOf(
			auth,
			cookiesOf(await signIn(auth, { callbackURL: "/" }))
		);
		const userId = String(web?.userId);
		for (const override of [
			{ impersonatedBy: "staff-user-id" },
			{ scope: "game-motd" },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential requests share one auth instance
			const cookie = await mintCookie(auth, userId, override);
			expect(await sessionOf(auth, cookie)).toMatchObject(override);
			const res = await start(auth, desktopQuery, cookie);
			expect(res.status).toBe(302);
			expect(res.headers.get("location")).toStartWith(STEAM_OPENID_ENDPOINT);
		}
	});

	test("only Titan Desktop's callback takes the shortcut; the phone app goes through Steam", async () => {
		const auth = createTestAuth();
		const cookie = cookiesOf(await signIn(auth, { callbackURL: "/" }));
		for (const query of [
			{ ...desktopQuery, callbackURL: APP_CALLBACK },
			{ ...desktopQuery, callbackURL: "hype://" },
			{ ...desktopQuery, errorCallbackURL: APP_CALLBACK },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential requests share one auth instance
			const res = await start(auth, query, cookie);
			expect(res.status).toBe(302);
			expect(res.headers.get("location")).toStartWith(STEAM_OPENID_ENDPOINT);
		}
		expect(isDesktopCallback(DESKTOP_CALLBACK)).toBe(true);
		expect(isDesktopCallback("titan-desktop://auth")).toBe(true);
		for (const url of [
			"hype://auth",
			"exp://192.168.1.2:8081/--/",
			"titan-desktop://other",
			"titan-desktop://auth/x",
			"titan-desktop://user@auth",
			`${BASE}/auth`,
			"/auth",
		]) {
			expect(isDesktopCallback(url), url).toBe(false);
		}
	});

	test("prompt=login, a missing challenge or no session keep the Steam flow", async () => {
		const auth = createTestAuth();
		const cookie = cookiesOf(await signIn(auth, { callbackURL: "/" }));
		const forced = await start(
			auth,
			{ ...desktopQuery, prompt: "login" },
			cookie
		);
		expect(forced.status).toBe(302);
		expect(forced.headers.get("location")).toStartWith(STEAM_OPENID_ENDPOINT);
		const noChallenge = await start(
			auth,
			{ callbackURL: DESKTOP_CALLBACK },
			cookie
		);
		expect(noChallenge.status).toBe(400);
		const signedOut = await start(auth, desktopQuery, "");
		expect(signedOut.status).toBe(302);
		expect(signedOut.headers.get("location")).toStartWith(
			STEAM_OPENID_ENDPOINT
		);
	});
});

/** The session row behind a cookie header, as Better Auth returns it. */
async function sessionOf(auth: Auth, cookie: string) {
	const found = await auth.api.getSession({ headers: new Headers({ cookie }) });
	return found?.session as Record<string, unknown> | undefined;
}

/** A signed session cookie for a session created with `override` fields. */
async function mintCookie(
	auth: Auth,
	userId: string,
	override: Record<string, unknown>
): Promise<string> {
	const ctx = await auth.$context;
	const session = await ctx.internalAdapter.createSession(
		userId,
		false,
		override
	);
	const signature = await makeSignature(session.token, SECRET);
	return `better-auth.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`;
}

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
