/**
 * Native-app hand-off of the Steam sign-in (the flow is described in
 * steam.ts): PKCE one-time codes and their redemption, and Titan Desktop's
 * signed-in shortcut, whose page holds no code and whose Continue POST
 * issues it.
 */

import { createHash, timingSafeEqual } from "node:crypto";
import type { GenericEndpointContext } from "@better-auth/core";
import { APIError, getSessionFromCtx } from "better-auth/api";
import { generateRandomString } from "better-auth/crypto";
import { z } from "zod";

import { DESKTOP_APP_ORIGIN } from "../lib/origins";
import {
	nativeConfirmPage,
	nativeMessagePage,
	schemeOf,
} from "./steam-confirm-page";
import type { SteamUser } from "./steam-user";

export const SIGN_IN_PATH = "/steam/sign-in";
export const DESKTOP_CONTINUE_PATH = "/steam/desktop/continue";
const CODE_PREFIX = "steam-desktop-code:";
const CONTINUE_PREFIX = "steam-desktop-continue:";
const CODE_TTL_SECONDS = 60;
/** The shortcut page stays usable as long as a Steam sign-in state would. */
const CONTINUE_TTL_SECONDS = 600;
const CODE_RE = /^[A-Za-z0-9]{48}$/u;
/** Single-use Continue token of the signed-in shortcut (same shape as a code). */
const CONTINUE_TOKEN_RE = CODE_RE;
/** RFC 7636: S256(verifier) as base64url without padding. */
const CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/u;
const VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/u;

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

type Ctx = GenericEndpointContext;

export const signInQuerySchema = z.object({
	callbackURL: z.string().max(2048).optional(),
	codeChallenge: z.string().regex(CHALLENGE_RE).optional(),
	codeChallengeMethod: z.literal("S256").optional(),
	errorCallbackURL: z.string().max(2048).optional(),
	/** `login`: always go through Steam, even with a titan.tf session. */
	prompt: z.literal("login").optional(),
});

export const continueBodySchema = z.object({
	token: z.string().regex(CONTINUE_TOKEN_RE),
});

export const exchangeBodySchema = z.object({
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
export function withParams(
	url: string,
	params: Record<string, string>
): string {
	const target = new URL(url);
	for (const [key, value] of Object.entries(params)) {
		target.searchParams.set(key, value);
	}
	return target.toString();
}

export function assertTrusted(ctx: Ctx, url: string, label: string): void {
	if (!ctx.context.isTrustedOrigin(url, { allowRelativePaths: true })) {
		throw APIError.from("FORBIDDEN", {
			code: "INVALID_CALLBACK_URL",
			message: `Invalid ${label}`,
		});
	}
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
 * Native code exchange: no cookie and no session at the callback, a one-time
 * code bound to the challenge and the user instead (the session is created
 * when it is redeemed). A claimed https callback (App Link / Universal Link)
 * gets it by redirect; a custom scheme only after the user confirms.
 */
export async function handOffCode(
	ctx: Ctx,
	input: {
		codeChallenge: string;
		steamId: string;
		stored: { callbackURL: string; errorCallbackURL: string };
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

/**
 * Consume a one-time code and check its PKCE verifier; only then create
 * the session (ban checks and session hooks run here).
 */
export async function redeemCode(
	ctx: Ctx,
	body: z.infer<typeof exchangeBodySchema>
) {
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
 * Only Titan Desktop's callback takes the shortcut (`isDesktopCallback`).
 * `prompt=login`, a web callback, an account without a SteamID or no session
 * keep the Steam flow, and so does a session that is not the player's own
 * sign-in: a staff member viewing as the player (`impersonatedBy`) or a
 * restricted in-game session (`scope`). The session the code later creates is
 * marked `signInVia: "browser-session"`, so it never passes the fresh sign-in
 * check for account export or deletion.
 */
export async function signedInHandOff(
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
		expiresAt: new Date(Date.now() + CONTINUE_TTL_SECONDS * 1000),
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
export async function continueSignedIn(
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
