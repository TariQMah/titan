// Shared helpers of the Steam sign-in test suites (test-only; never imported
// by the app): an in-memory Better Auth instance with Steam's
// check_authentication faked, and the requests a sign-in makes.
import { expect } from "bun:test";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { makeSignature } from "better-auth/crypto";

import { nativeRedirectGuard, STEAM_OPENID_ENDPOINT, steam } from "./steam";

export const BASE = "http://localhost:3000";
export const SECRET = "test-secret-test-secret-test-secret";
export const STEAM_ID = "76561198000000001";
export const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
export const DESKTOP_CALLBACK = "titan-desktop://auth?state=0123456789abcdef";
export const APP_CALLBACK = "hype://auth";
export const CODE_RE = /^[A-Za-z0-9]{48}$/u;
const CONTINUE_LINK_RE = /<a class="go" href="(?<href>[^"]+)"/u;

export const fakeSteam = (async () =>
	new Response(
		"ns:http://specs.openid.net/auth/2.0\nis_valid:true\n"
	)) as unknown as typeof fetch;

export function createTestAuth() {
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

export type Auth = ReturnType<typeof createTestAuth>;

export function cookiesOf(res: Response): string {
	return res.headers
		.getSetCookie()
		.map((c) => c.split(";")[0])
		.join("; ");
}

/** sign-in → Steam → callback; returns the callback's redirect response. */
export async function signIn(auth: Auth, query: Record<string, string>) {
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
export async function confirmTarget(res: Response): Promise<string> {
	expect(res.status).toBe(200);
	expect(res.headers.get("content-type")).toContain("text/html");
	expect(res.headers.get("cache-control")).toBe("no-store");
	expect(res.headers.get("location")).toBeNull();
	const html = await res.text();
	const href = CONTINUE_LINK_RE.exec(html)?.[1] ?? "";
	return href.replaceAll("&amp;", "&");
}

export function exchange(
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

/** The session row behind a cookie header, as Better Auth returns it. */
export async function sessionOf(auth: Auth, cookie: string) {
	const found = await auth.api.getSession({ headers: new Headers({ cookie }) });
	return found?.session as Record<string, unknown> | undefined;
}

/** A signed session cookie for a session created with `override` fields. */
export async function mintCookie(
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
