/**
 * Steam OpenID 2.0 sign-in for Better Auth.
 *
 * Flow:
 *  1. GET  /api/auth/steam/sign-in?callbackURL=/x   → 302 to Steam
 *     POST /api/auth/sign-in/steam {callbackURL}    → { url, redirect: true } (used by `authClient.signIn.steam`)
 *     A random `state` is stored in the verification table (with the callback
 *     URLs) and in a signed, httpOnly cookie that binds it to this browser.
 *  2. Steam redirects to GET /api/auth/steam/callback?state=…&openid.*
 *     We validate return_to / op_endpoint / claimed_id, verify the assertion
 *     directly with Steam (`check_authentication` must answer `is_valid:true`),
 *     find-or-create the user + `steam` account, create a session, set the
 *     cookie and redirect to the (trusted) callbackURL.
 *
 * Native apps (every custom-scheme callbackURL: `hype://auth` for the Expo
 * app, `titan-desktop://auth` for Titan Desktop, `exp://` in dev) must use a
 * PKCE code exchange (RFC 7636 / RFC 8252) and never receive the session in
 * the redirect URL — any app can register a custom scheme on Android:
 *  - sign-in carries `codeChallenge` (+ `codeChallengeMethod=S256`); a custom
 *    scheme without one is rejected with 400 CODE_CHALLENGE_REQUIRED;
 *  - the callback redirects to `callbackURL?code=<one-time code>` (60 s,
 *    single use, bound to the challenge) and sets no cookie;
 *  - POST /api/auth/steam/exchange {code, codeVerifier} returns the session
 *    in the JSON body (no Set-Cookie), only when S256(verifier) matches;
 *    POST /api/auth/steam/desktop/exchange is the same exchange answering
 *    with `Set-Cookie` (Titan Desktop reads the cookie pair).
 * Whoever else receives the deep link (another app claiming the scheme,
 * process lists, browser history) cannot use the code without the verifier.
 * PKCE only protects flows the real app started, though: an app that claims
 * the scheme can start its own flow with its own verifier (RFC 8252 §8.6).
 * So custom-scheme callbacks never redirect silently — the callback answers
 * with a confirmation page on our origin naming the account and the app, and
 * only the user's tap on "Continue" opens `callbackURL?code=…`. Claimed https
 * callbacks (App Links / Universal Links on a trusted origin) skip it.
 * Titan Desktop's signed-in shortcut (no Steam round trip) puts no code in its
 * page at all: Continue POSTs a single-use token to
 * /api/auth/steam/desktop/continue, which answers with the redirect.
 * The session itself is created only when a code is redeemed with the right
 * verifier, so an unredeemed or intercepted code leaves no credential behind.
 * `nativeRedirectGuard()` strips any `?cookie=` hand-off other plugins (e.g.
 * `@better-auth/expo` on OAuth callbacks) add to custom-scheme redirects.
 */

import { createHash, timingSafeEqual } from "node:crypto";
import type { GenericEndpointContext } from "@better-auth/core";
import type { BetterAuthPlugin } from "better-auth";
import {
	APIError,
	createAuthEndpoint,
	createAuthMiddleware,
	getSessionFromCtx,
} from "better-auth/api";
import { expireCookie, setSessionCookie } from "better-auth/cookies";
import { generateRandomString, makeSignature } from "better-auth/crypto";
import { z } from "zod";

import { signBanToken } from "../lib/ban-token";
import { DESKTOP_APP_ORIGIN } from "../lib/origins";
import {
	nativeConfirmPage,
	nativeMessagePage,
	schemeOf,
} from "./steam-confirm-page";
import type { OpenIdFields } from "./steam-openid-fields";
import {
	checkAuthenticationBody,
	readOpenIdFields,
} from "./steam-openid-fields";
import type { SteamUser } from "./steam-user";
import { findOrCreateSteamUser } from "./steam-user";

export {
	NATIVE_APP_NAMES,
	nativeConfirmPage,
	nativeMessagePage,
} from "./steam-confirm-page";

export const STEAM_OPENID_ENDPOINT = "https://steamcommunity.com/openid/login";
const OPENID_NS = "http://specs.openid.net/auth/2.0";
const IDENTIFIER_SELECT = "http://specs.openid.net/auth/2.0/identifier_select";
const CLAIMED_ID_RE =
	/^https:\/\/steamcommunity\.com\/openid\/id\/(?<steamId>\d{17})$/u;
const STATE_RE = /^[A-Za-z0-9]{32}$/u;
const STATE_TTL_SECONDS = 600;
const STATE_PREFIX = "steam-openid:";
const STATE_COOKIE = "steam_state";
const CALLBACK_PATH = "/steam/callback";
const SIGN_IN_PATH = "/steam/sign-in";
const EXCHANGE_PATH = "/steam/exchange";
const DESKTOP_EXCHANGE_PATH = "/steam/desktop/exchange";
const DESKTOP_CONTINUE_PATH = "/steam/desktop/continue";
const CODE_PREFIX = "steam-desktop-code:";
const CONTINUE_PREFIX = "steam-desktop-continue:";
const CODE_TTL_SECONDS = 60;
const CODE_RE = /^[A-Za-z0-9]{48}$/u;
/** Single-use Continue token of the signed-in shortcut (same shape as a code). */
const CONTINUE_TOKEN_RE = CODE_RE;
/** RFC 7636: S256(verifier) as base64url without padding. */
const CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/u;
const VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/u;
const REQUIRED_SIGNED = [
	"op_endpoint",
	"claimed_id",
	"identity",
	"return_to",
	"response_nonce",
	"assoc_handle",
];

export interface SteamPlayerSummary {
	avatarfull?: string;
	avatarmedium?: string;
	loccountrycode?: string;
	personaname?: string;
	profileurl?: string;
	steamid: string;
}

export interface SteamSignInEvent {
	/** This sign-in created the `steam` account row (see steam-user.ts). */
	firstSignIn: boolean;
	isNewUser: boolean;
	steamId: string;
	summary: SteamPlayerSummary | null;
	user: SteamUser;
}

export interface SteamPluginOptions {
	/** Steam Web API key. When set, persona name + avatar are fetched on sign-in. */
	apiKey?: string | undefined;
	/** Default redirect after sign-in when no callbackURL is given. Default "/". */
	defaultCallbackURL?: string;
	/** Override for tests. */
	fetch?: typeof fetch;
	/** Called after the user/account exist and before the session is created (e.g. upsert Profile). */
	onSignIn?: (event: SteamSignInEvent) => Promise<void> | void;
}

interface StoredState {
	callbackURL: string;
	/** PKCE S256 challenge: the callback hands out a code, not a cookie. */
	codeChallenge?: string;
	errorCallbackURL: string;
}

/**
 * `session.signInVia` of a session that did not come from a Steam sign-in
 * itself: Titan Desktop's shortcut minted it from a titan.tf browser session.
 * Such a session never counts as a fresh sign-in (the server's
 * `isFreshSignIn`), so a borrowed or stolen site cookie cannot be turned into
 * one that may export or delete the account.
 */
export const SIGN_IN_VIA_BROWSER_SESSION = "browser-session";

/** A one-time code: the session is created only when it is redeemed. */
interface StoredCode {
	codeChallenge: string;
	userId: string;
	/** Set when the code came from an existing session, not from Steam. */
	via?: typeof SIGN_IN_VIA_BROWSER_SESSION;
}

/**
 * The signed-in shortcut's pending Continue: what the code will be issued for,
 * bound to the browser session that was shown the page.
 */
interface StoredContinue {
	callbackURL: string;
	codeChallenge: string;
	sessionId: string;
	userId: string;
}

/** Body of `POST /api/auth/steam/exchange`. */
export interface SteamCodeExchangeResult {
	/** Session cookie name (`hype.session_token`, `__Secure-` prefixed over https). */
	cookieName: string;
	expiresAt: string;
	/** `Set-Cookie` line for the session (feed it to the Expo client's cookie jar). */
	setCookie: string;
	/** Signed session token: the session cookie's value. */
	token: string;
	user: {
		id: string;
		image: string | null;
		name: string;
		steamId: string | null;
	};
}

type Ctx = GenericEndpointContext;

const signInQuerySchema = z.object({
	callbackURL: z.string().max(2048).optional(),
	codeChallenge: z.string().regex(CHALLENGE_RE).optional(),
	codeChallengeMethod: z.literal("S256").optional(),
	errorCallbackURL: z.string().max(2048).optional(),
	/** `login`: always go through Steam, even with a titan.tf session. */
	prompt: z.literal("login").optional(),
});

const continueBodySchema = z.object({
	token: z.string().regex(CONTINUE_TOKEN_RE),
});

const exchangeBodySchema = z.object({
	code: z.string().regex(CODE_RE),
	codeVerifier: z.string().regex(VERIFIER_RE),
});

/** base64url(sha256(verifier)) — RFC 7636 S256. */
export function pkceChallenge(verifier: string): string {
	return createHash("sha256").update(verifier).digest("base64url");
}

/** Constant-time check of a verifier against a stored challenge. */
export function verifyPkce(verifier: string, challenge: string): boolean {
	const a = Buffer.from(pkceChallenge(verifier));
	const b = Buffer.from(challenge);
	return a.length === b.length && timingSafeEqual(a, b);
}

function parseStoredCode(value: string): StoredCode | null {
	try {
		const parsed = JSON.parse(value) as Partial<StoredCode>;
		if (
			!(
				typeof parsed.codeChallenge === "string" &&
				typeof parsed.userId === "string"
			)
		) {
			return null;
		}
		return {
			codeChallenge: parsed.codeChallenge,
			userId: parsed.userId,
			...(parsed.via === SIGN_IN_VIA_BROWSER_SESSION
				? { via: SIGN_IN_VIA_BROWSER_SESSION }
				: {}),
		};
	} catch {
		return null;
	}
}

/**
 * True for native deep links (`hype:`, `titan-desktop:`, `exp:` …): every
 * scheme other than http(s). These must use the PKCE code exchange.
 */
export function isCustomScheme(url: string): boolean {
	const scheme = schemeOf(url);
	return scheme !== null && scheme !== "http:" && scheme !== "https:";
}

const DESKTOP_CALLBACK = new URL(DESKTOP_APP_ORIGIN);

/**
 * True only for Titan Desktop's own callback (`titan-desktop://auth`, any
 * query). The signed-in shortcut is limited to it: the phone app (`hype:`),
 * Expo Go (`exp:`) and every other scheme keep the Steam flow.
 */
export function isDesktopCallback(url: string): boolean {
	try {
		const target = new URL(url);
		return (
			target.protocol === DESKTOP_CALLBACK.protocol &&
			target.host === DESKTOP_CALLBACK.host &&
			(target.pathname === "" || target.pathname === "/") &&
			!target.username &&
			!target.password
		);
	} catch {
		return false;
	}
}

/** Appends query parameters to a (possibly custom-scheme) URL, keeping its query. */
function withParams(url: string, params: Record<string, string>): string {
	const target = new URL(url);
	for (const [key, value] of Object.entries(params)) {
		target.searchParams.set(key, value);
	}
	return target.toString();
}

async function fetchPlayerSummary(
	apiKey: string,
	steamId: string,
	doFetch: typeof fetch
): Promise<SteamPlayerSummary | null> {
	try {
		const url = new URL(
			"https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/"
		);
		url.searchParams.set("key", apiKey);
		url.searchParams.set("steamids", steamId);
		const res = await doFetch(url, { signal: AbortSignal.timeout(8000) });
		if (!res.ok) {
			return null;
		}
		const json = (await res.json()) as {
			response?: { players?: SteamPlayerSummary[] };
		};
		return json.response?.players?.find((p) => p.steamid === steamId) ?? null;
	} catch {
		return null;
	}
}

/**
 * Local checks of the positive assertion. Returns the claimed SteamID64.
 * Reads the same `fields` that `checkWithSteam` sends, never the raw query.
 */
function parseAssertion(
	fields: OpenIdFields,
	expectedReturnTo: string
): string | null {
	const claimedId = fields.get("openid.claimed_id") ?? "";
	const match = CLAIMED_ID_RE.exec(claimedId);
	const signed = (fields.get("openid.signed") ?? "").split(",");
	const valid =
		fields.get("openid.ns") === OPENID_NS &&
		fields.get("openid.mode") === "id_res" &&
		fields.get("openid.op_endpoint") === STEAM_OPENID_ENDPOINT &&
		fields.get("openid.return_to") === expectedReturnTo &&
		fields.get("openid.identity") === claimedId &&
		REQUIRED_SIGNED.every((field) => signed.includes(field));
	return valid && match ? (match[1] ?? null) : null;
}

/** Ask Steam to verify the signature (`check_authentication` → `is_valid:true`). */
async function checkWithSteam(
	fields: OpenIdFields,
	doFetch: typeof fetch
): Promise<boolean> {
	const body = checkAuthenticationBody(fields);
	try {
		const res = await doFetch(STEAM_OPENID_ENDPOINT, {
			body,
			headers: { "Content-Type": "application/x-www-form-urlencoded" },
			method: "POST",
			signal: AbortSignal.timeout(10_000),
		});
		if (!res.ok) {
			return false;
		}
		const text = await res.text();
		return text.split("\n").some((line) => line.trim() === "is_valid:true");
	} catch {
		return false;
	}
}

function assertTrusted(ctx: Ctx, url: string, label: string): void {
	if (!ctx.context.isTrustedOrigin(url, { allowRelativePaths: true })) {
		throw APIError.from("FORBIDDEN", {
			code: "INVALID_CALLBACK_URL",
			message: `Invalid ${label}`,
		});
	}
}

/** Redirect to `url` with `?error=code` (relative URLs stay relative). */
function errorRedirect(
	ctx: Ctx,
	url: string,
	code: string,
	extra: Record<string, string> = {}
) {
	const target = new URL(url, ctx.context.baseURL);
	target.searchParams.set("error", code);
	for (const [k, v] of Object.entries(extra)) {
		target.searchParams.set(k, v);
	}
	const isRelative = url.startsWith("/") && !url.startsWith("//");
	return ctx.redirect(
		isRelative
			? `${target.pathname}${target.search}${target.hash}`
			: target.toString()
	);
}

/**
 * Redirect for a sign-in refused after Steam verified the SteamID. A banned
 * player gets a short-lived token so /banned can show their own ban (reason,
 * expiry, ID) and take an appeal without a session.
 */
function signInFailedRedirect(
	ctx: Ctx,
	url: string,
	steamId: string,
	error: unknown
) {
	const code =
		error instanceof APIError && typeof error.body?.code === "string"
			? error.body.code.toLowerCase()
			: "steam_sign_in_failed";
	const extra =
		code === "banned_user"
			? { ban: signBanToken(ctx.context.secret, steamId) }
			: undefined;
	return errorRedirect(ctx, url, code, extra);
}

/** Consume the stored state (single use) and re-check its URLs. */
async function consumeState(
	ctx: Ctx,
	state: string
): Promise<StoredState | null> {
	const verification =
		await ctx.context.internalAdapter.consumeVerificationValue(
			`${STATE_PREFIX}${state}`
		);
	if (!verification) {
		return null;
	}
	try {
		const stored = JSON.parse(verification.value) as StoredState;
		assertTrusted(ctx, stored.callbackURL, "callbackURL");
		assertTrusted(ctx, stored.errorCallbackURL, "errorCallbackURL");
		return stored;
	} catch {
		return null;
	}
}

/**
 * Native code exchange: no cookie and no session at the callback, a one-time
 * code bound to the challenge and the user instead (the session is created
 * when it is redeemed). A claimed https callback (App Link / Universal Link)
 * gets it by redirect; a custom scheme only after the user confirms.
 */
async function handOffCode(
	ctx: Ctx,
	input: {
		codeChallenge: string;
		steamId: string;
		stored: StoredState;
		user: SteamUser;
	}
) {
	const { stored, user } = input;
	const code = await issueCode(ctx, {
		codeChallenge: input.codeChallenge,
		userId: user.id,
	});
	const continueURL = withParams(stored.callbackURL, { code });
	if (!isCustomScheme(stored.callbackURL)) {
		return ctx.redirect(continueURL);
	}
	return nativeConfirmPage({
		account: { image: user.image, name: user.name, steamId: input.steamId },
		cancelURL: withParams(stored.errorCallbackURL, { error: "access_denied" }),
		proceed: { kind: "link", url: continueURL },
	});
}

/** Stores a one-time code (60 s) for `value` and returns it. */
async function issueCode(ctx: Ctx, value: StoredCode): Promise<string> {
	const code = generateRandomString(48, "a-z", "A-Z", "0-9");
	await ctx.context.internalAdapter.createVerificationValue({
		expiresAt: new Date(Date.now() + CODE_TTL_SECONDS * 1000),
		identifier: `${CODE_PREFIX}${code}`,
		value: JSON.stringify(value),
	});
	return code;
}

/**
 * True for a session the player got by signing in themselves: not staff
 * viewing as the player, not a restricted (scoped) session.
 */
function isOwnSignIn(session: Record<string, unknown>): boolean {
	return !(session.impersonatedBy || session.scope);
}

/**
 * Native sign-in from a browser that already holds a titan.tf session: no
 * Steam round trip, straight to a confirmation page for that account (the
 * user still taps Continue, and the code still needs the app's PKCE
 * verifier). The page holds no code: Continue POSTs a single-use token bound
 * to this session, and only that POST issues the code, in a redirect
 * (`continueSignedIn`), so no script on our origin can read it from the page.
 * Only Titan Desktop's callback takes the shortcut (`isDesktopCallback`). `prompt=login`, a web callback, an account without a SteamID or
 * no session keep the Steam flow, and so does a session that is not the
 * player's own sign-in: a staff member viewing as the player
 * (`impersonatedBy`) or a restricted in-game session (`scope`). The session
 * the code later creates is marked `signInVia: "browser-session"`, so it never
 * passes the fresh sign-in check for account export or deletion.
 */
async function signedInHandOff(
	ctx: Ctx,
	input: z.infer<typeof signInQuerySchema>
) {
	const { callbackURL, codeChallenge } = input;
	if (
		input.prompt === "login" ||
		!(callbackURL && isDesktopCallback(callbackURL)) ||
		!(codeChallenge && input.codeChallengeMethod === "S256")
	) {
		return null;
	}
	const errorCallbackURL = input.errorCallbackURL || callbackURL;
	if (!isDesktopCallback(errorCallbackURL)) {
		return null;
	}
	assertTrusted(ctx, callbackURL, "callbackURL");
	assertTrusted(ctx, errorCallbackURL, "errorCallbackURL");
	const session = await getSessionFromCtx(ctx).catch(() => null);
	if (!(session && isOwnSignIn(session.session))) {
		return null;
	}
	const user = session.user as SteamUser;
	const { steamId } = user;
	if (typeof steamId !== "string") {
		return null;
	}
	const switchURL = new URL(
		`${ctx.context.baseURL}${SIGN_IN_PATH}`,
		ctx.context.baseURL
	);
	for (const [key, value] of Object.entries({
		...input,
		prompt: "login",
	})) {
		if (value) {
			switchURL.searchParams.set(key, value);
		}
	}
	const token = generateRandomString(48, "a-z", "A-Z", "0-9");
	const pending: StoredContinue = {
		callbackURL,
		codeChallenge,
		sessionId: session.session.id,
		userId: user.id,
	};
	await ctx.context.internalAdapter.createVerificationValue({
		expiresAt: new Date(Date.now() + STATE_TTL_SECONDS * 1000),
		identifier: `${CONTINUE_PREFIX}${token}`,
		value: JSON.stringify(pending),
	});
	return nativeConfirmPage({
		account: { image: user.image, name: user.name, steamId },
		cancelURL: withParams(errorCallbackURL, { error: "access_denied" }),
		proceed: {
			action: `${ctx.context.baseURL}${DESKTOP_CONTINUE_PATH}`,
			appURL: callbackURL,
			kind: "post",
			token,
		},
		switchURL: switchURL.toString(),
	});
}

function parseStoredContinue(value: string): StoredContinue | null {
	try {
		const parsed = JSON.parse(value) as Partial<StoredContinue>;
		return typeof parsed.callbackURL === "string" &&
			typeof parsed.codeChallenge === "string" &&
			typeof parsed.sessionId === "string" &&
			typeof parsed.userId === "string"
			? {
					callbackURL: parsed.callbackURL,
					codeChallenge: parsed.codeChallenge,
					sessionId: parsed.sessionId,
					userId: parsed.userId,
				}
			: null;
	} catch {
		return null;
	}
}

/**
 * The shortcut page's Continue (form POST from our origin): consumes the
 * single-use token, checks it belongs to the session making the request, and
 * only then issues the code, straight into a redirect to the app.
 */
async function continueSignedIn(
	ctx: Ctx,
	body: z.infer<typeof continueBodySchema>
) {
	const expired = () =>
		nativeMessagePage({
			message:
				"This sign-in page has expired or was already used. Start the sign-in again from Titan Desktop.",
			status: 400,
			title: "Sign-in expired",
		});
	const verification =
		await ctx.context.internalAdapter.consumeVerificationValue(
			`${CONTINUE_PREFIX}${body.token}`
		);
	const pending = verification ? parseStoredContinue(verification.value) : null;
	if (!pending) {
		return expired();
	}
	const session = await getSessionFromCtx(ctx).catch(() => null);
	if (
		!(
			session &&
			session.session.id === pending.sessionId &&
			session.user.id === pending.userId &&
			isOwnSignIn(session.session)
		)
	) {
		return expired();
	}
	assertTrusted(ctx, pending.callbackURL, "callbackURL");
	if (!isDesktopCallback(pending.callbackURL)) {
		return expired();
	}
	const code = await issueCode(ctx, {
		codeChallenge: pending.codeChallenge,
		userId: pending.userId,
		via: SIGN_IN_VIA_BROWSER_SESSION,
	});
	ctx.setHeader("cache-control", "no-store");
	return ctx.redirect(withParams(pending.callbackURL, { code }));
}

export const steam = (options: SteamPluginOptions = {}) => {
	const doFetch = options.fetch ?? fetch;
	const defaultCallbackURL = options.defaultCallbackURL ?? "/";

	/** Persist state and build the Steam login URL. */
	const begin = async (
		ctx: Ctx,
		input: z.infer<typeof signInQuerySchema>
	): Promise<string> => {
		const callbackURL = input.callbackURL || defaultCallbackURL;
		const errorCallbackURL = input.errorCallbackURL || callbackURL;
		assertTrusted(ctx, callbackURL, "callbackURL");
		assertTrusted(ctx, errorCallbackURL, "errorCallbackURL");
		if (
			isCustomScheme(callbackURL) &&
			!(input.codeChallenge && input.codeChallengeMethod === "S256")
		) {
			throw APIError.from("BAD_REQUEST", {
				code: "CODE_CHALLENGE_REQUIRED",
				message: "This callback requires a PKCE code challenge (S256)",
			});
		}

		const state = generateRandomString(32, "a-z", "A-Z", "0-9");
		const stored: StoredState = {
			callbackURL,
			errorCallbackURL,
			...(input.codeChallenge ? { codeChallenge: input.codeChallenge } : {}),
		};
		await ctx.context.internalAdapter.createVerificationValue({
			expiresAt: new Date(Date.now() + STATE_TTL_SECONDS * 1000),
			identifier: `${STATE_PREFIX}${state}`,
			value: JSON.stringify(stored),
		});
		const cookie = ctx.context.createAuthCookie(STATE_COOKIE, {
			maxAge: STATE_TTL_SECONDS,
		});
		await ctx.setSignedCookie(
			cookie.name,
			state,
			ctx.context.secret,
			cookie.attributes
		);

		const url = new URL(STEAM_OPENID_ENDPOINT);
		url.searchParams.set("openid.ns", OPENID_NS);
		url.searchParams.set("openid.mode", "checkid_setup");
		url.searchParams.set(
			"openid.return_to",
			`${ctx.context.baseURL}${CALLBACK_PATH}?state=${state}`
		);
		url.searchParams.set("openid.realm", new URL(ctx.context.baseURL).origin);
		url.searchParams.set("openid.identity", IDENTIFIER_SELECT);
		url.searchParams.set("openid.claimed_id", IDENTIFIER_SELECT);
		return url.toString();
	};

	/** Verify the callback and sign the user in; returns the redirect target. */
	const complete = async (ctx: Ctx, requestUrl: string) => {
		const params = new URL(requestUrl).searchParams;
		const state = params.get("state") ?? "";
		const cookie = ctx.context.createAuthCookie(STATE_COOKIE);
		const cookieState = await ctx.getSignedCookie(
			cookie.name,
			ctx.context.secret
		);
		expireCookie(ctx, cookie);

		if (!(STATE_RE.test(state) && cookieState === state)) {
			return errorRedirect(ctx, defaultCallbackURL, "steam_state_mismatch");
		}
		const stored = await consumeState(ctx, state);
		if (!stored) {
			return errorRedirect(ctx, defaultCallbackURL, "steam_state_expired");
		}
		const expectedReturnTo = `${ctx.context.baseURL}${CALLBACK_PATH}?state=${state}`;
		// One read of the openid.* fields feeds both the local checks and the
		// body Steam verifies; a repeated or look-alike key refuses the callback.
		const openId = readOpenIdFields(params);
		if (!openId.ok) {
			ctx.context.logger.warn(
				`steam callback refused: ${openId.reason} openid parameter`
			);
		}
		const steamId = openId.ok
			? parseAssertion(openId.fields, expectedReturnTo)
			: null;
		if (
			!(openId.ok && steamId && (await checkWithSteam(openId.fields, doFetch)))
		) {
			return errorRedirect(
				ctx,
				stored.errorCallbackURL,
				"steam_verification_failed"
			);
		}
		try {
			const summary = options.apiKey
				? await fetchPlayerSummary(options.apiKey, steamId, doFetch)
				: null;
			const found = await findOrCreateSteamUser(ctx, steamId, summary);
			const { user } = found;
			await options.onSignIn?.({ ...found, steamId, summary });
			if (stored.codeChallenge) {
				return await handOffCode(ctx, {
					codeChallenge: stored.codeChallenge,
					stored,
					steamId,
					user,
				});
			}
			const session = await ctx.context.internalAdapter.createSession(user.id);
			await setSessionCookie(ctx, { session, user });
		} catch (error) {
			ctx.context.logger.error("Steam sign-in failed", error);
			return signInFailedRedirect(ctx, stored.errorCallbackURL, steamId, error);
		}
		return ctx.redirect(stored.callbackURL);
	};

	/**
	 * Consume a one-time code and check its PKCE verifier; only then create
	 * the session (ban checks and session hooks run here).
	 */
	const redeemCode = async (
		ctx: Ctx,
		body: z.infer<typeof exchangeBodySchema>
	) => {
		const invalid = () =>
			APIError.from("UNAUTHORIZED", {
				code: "INVALID_CODE",
				message: "Invalid or expired sign-in code",
			});
		const verification =
			await ctx.context.internalAdapter.consumeVerificationValue(
				`${CODE_PREFIX}${body.code}`
			);
		if (!verification) {
			throw invalid();
		}
		const stored = parseStoredCode(verification.value);
		if (!stored) {
			throw invalid();
		}
		if (!verifyPkce(body.codeVerifier, stored.codeChallenge)) {
			// Wrong verifier: the code is burnt (consumed above); no session exists.
			throw invalid();
		}
		const user = await ctx.context.internalAdapter.findUserById(stored.userId);
		if (!user) {
			throw invalid();
		}
		const session = await ctx.context.internalAdapter.createSession(
			user.id,
			false,
			stored.via ? { signInVia: stored.via } : undefined
		);
		return { session, user };
	};

	return {
		endpoints: {
			/**
			 * Native code exchange (Expo app): `{code, codeVerifier}` → the
			 * session in the JSON body, never in `Set-Cookie` or a URL. `token`
			 * is the signed session cookie value; `setCookie` is the same as a
			 * `Set-Cookie` header line for `@better-auth/expo`'s cookie jar.
			 */
			steamCodeExchange: createAuthEndpoint(
				EXCHANGE_PATH,
				{ body: exchangeBodySchema, method: "POST" },
				async (ctx) => {
					const { session, user } = await redeemCode(ctx, ctx.body);
					const cookie = ctx.context.authCookies.sessionToken;
					const signature = await makeSignature(
						session.token,
						ctx.context.secret
					);
					const token = encodeURIComponent(`${session.token}.${signature}`);
					const maxAge = Math.max(
						0,
						Math.floor(
							(new Date(session.expiresAt).getTime() - Date.now()) / 1000
						)
					);
					const attributes = [
						`Max-Age=${maxAge}`,
						"Path=/",
						"HttpOnly",
						cookie.attributes.secure ? "Secure" : null,
						"SameSite=Lax",
					].filter(Boolean);
					ctx.setHeader("cache-control", "no-store");
					ctx.setHeader("pragma", "no-cache");
					const result: SteamCodeExchangeResult = {
						cookieName: cookie.name,
						expiresAt: new Date(session.expiresAt).toISOString(),
						setCookie: [`${cookie.name}=${token}`, ...attributes].join("; "),
						token,
						user: {
							id: user.id,
							image: user.image ?? null,
							name: user.name,
							steamId:
								typeof (user as SteamUser).steamId === "string"
									? ((user as SteamUser).steamId as string)
									: null,
						},
					};
					return ctx.json(result);
				}
			),
			/**
			 * Desktop code exchange (Titan Desktop): same as `/steam/exchange`
			 * but answers with the session cookie in `Set-Cookie`.
			 */
			/**
			 * Continue on the signed-in shortcut's page (form POST): issues the
			 * code and redirects to the app with it.
			 */
			steamDesktopContinue: createAuthEndpoint(
				DESKTOP_CONTINUE_PATH,
				{
					body: continueBodySchema,
					// The confirm page's own <form> posts here; nothing else does.
					metadata: {
						allowedMediaTypes: ["application/x-www-form-urlencoded"],
					},
					method: "POST",
				},
				async (ctx) => {
					const result = await continueSignedIn(ctx, ctx.body);
					if (result instanceof Response) {
						return result;
					}
					throw result;
				}
			),
			steamDesktopExchange: createAuthEndpoint(
				DESKTOP_EXCHANGE_PATH,
				{ body: exchangeBodySchema, method: "POST" },
				async (ctx) => {
					const found = await redeemCode(ctx, ctx.body);
					ctx.setHeader("cache-control", "no-store");
					await setSessionCookie(ctx, {
						session: found.session,
						user: found.user,
					});
					return ctx.json({ ok: true });
				}
			),
			/** JSON entry point used by `authClient.signIn.steam()`. */
			signInSteam: createAuthEndpoint(
				"/sign-in/steam",
				{ body: signInQuerySchema, method: "POST" },
				async (ctx) => {
					const url = await begin(ctx, ctx.body);
					return ctx.json({ redirect: true, url });
				}
			),
			/** Steam's return_to target. */
			steamCallback: createAuthEndpoint(
				CALLBACK_PATH,
				{ method: "GET", requireRequest: true },
				async (ctx) => {
					if (!ctx.request) {
						throw APIError.from("BAD_REQUEST", {
							code: "REQUEST_REQUIRED",
							message: "Request required",
						});
					}
					const result = await complete(ctx, ctx.request.url);
					if (result instanceof Response) {
						return result;
					}
					throw result;
				}
			),
			/** Browser navigation entry point: 302 to Steam. */
			steamSignInRedirect: createAuthEndpoint(
				SIGN_IN_PATH,
				{ method: "GET", query: signInQuerySchema },
				async (ctx) => {
					const signedIn = await signedInHandOff(ctx, ctx.query);
					if (signedIn) {
						return signedIn;
					}
					const url = await begin(ctx, ctx.query);
					throw ctx.redirect(url);
				}
			),
		},
		id: "steam",
		schema: {
			session: {
				fields: {
					/** `browser-session` (SIGN_IN_VIA_BROWSER_SESSION); unset for a Steam sign-in. */
					signInVia: { input: false, required: false, type: "string" },
				},
			},
		},
	} satisfies BetterAuthPlugin;
};

/**
 * Must be the LAST plugin: removes a `?cookie=` session hand-off from any
 * redirect to a custom scheme (`@better-auth/expo` appends one on OAuth
 * callbacks). Native apps sign in through the PKCE code exchange instead.
 */
export const nativeRedirectGuard = () =>
	({
		hooks: {
			after: [
				{
					// biome-ignore lint/suspicious/useAwait: createAuthMiddleware expects an async handler
					handler: createAuthMiddleware(async (ctx) => {
						const location = ctx.context.responseHeaders?.get("location");
						if (!(location && isCustomScheme(location))) {
							return;
						}
						let target: URL;
						try {
							target = new URL(location);
						} catch {
							return;
						}
						if (!target.searchParams.has("cookie")) {
							return;
						}
						target.searchParams.delete("cookie");
						ctx.setHeader("location", target.toString());
					}),
					matcher: () => true,
				},
			],
		},
		id: "native-redirect-guard",
	}) satisfies BetterAuthPlugin;
