// bun test packages/auth/src/plugins
// Titan Desktop's signed-in shortcut: a browser already signed in to titan.tf
// skips Steam, and only the Continue POST issues the one-time code.
import { describe, expect, test } from "bun:test";

import {
	isDesktopCallback,
	pkceChallenge,
	SIGN_IN_VIA_BROWSER_SESSION,
	STEAM_OPENID_ENDPOINT,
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
	mintCookie,
	sessionOf,
	signIn,
	VERIFIER,
} from "./steam.testing";

const CONTINUE_FORM_RE =
	/<form method="post" action="(?<action>[^"]+)"><input type="hidden" name="token" value="(?<token>[^"]+)">/u;
const DESKTOP_CODE_RE = /code=|[A-Za-z0-9]{48}(?![A-Za-z0-9])/u;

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
