import { timingSafeEqual } from "node:crypto";
import { zValidator } from "@hono/zod-validator";
import type { AuthSession, AuthUser, Role } from "@hype/auth";
import { getTrustedOrigins, hasRole, highestRole } from "@hype/auth";
import { findPublicRead, PUBLIC_READS } from "@hype/contracts/public-reads";
import type { mongoose, Profile } from "@hype/db";
import { ProfileModel, SessionModel } from "@hype/db";
import { identifyUser } from "evlog/better-auth";
import type { EvlogVariables } from "evlog/hono";
import type { Context, MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import type { ZodType } from "zod";
import { z } from "zod";
import { ENV } from "../env.server";
import { auth } from "../services";
import { staffGrantExpired } from "../services/core/roles";
import { forbidden, HttpError, unauthorized } from "./errors";
import { tagRoute } from "./route-meta";
import { markStaffAudited, staffAuditTrail } from "./staff-audit";

/* --------------------------------- types ---------------------------------- */

export type ProfileDoc = Profile & { _id: mongoose.Types.ObjectId };

export type AppVariables = EvlogVariables["Variables"] & {
	user: AuthUser | null;
	session: AuthSession | null;
	profile: ProfileDoc | null;
};

/** Hono env for every router: `new Hono<AppEnv>()`. */
export interface AppEnv {
	Variables: AppVariables;
}

export type AppContext = Context<AppEnv>;

/* --------------------------------- errors --------------------------------- */

export {
	CONFLICT_RETRY_AFTER_SECONDS,
	DATABASE_RETRY_AFTER_SECONDS,
	isDatabaseUnavailable,
	isTransactionConflict,
	OUTCOME_UNKNOWN_RETRY_AFTER_SECONDS,
	onError,
	onNotFound,
} from "./error-response";
export {
	badRequest,
	conflict,
	DomainError,
	errorBody,
	forbidden,
	HttpError,
	notFound,
	tooManyRequests,
	unauthorized,
} from "./errors";

/* ------------------------------- validation ------------------------------- */

type Target = "json" | "query" | "param" | "form" | "header" | "cookie";

/**
 * zod validation middleware. Read the parsed value with `c.req.valid(target)`.
 * @example
 * routes.post("/x", requireUser, validate("json", z.object({ n: z.number() })), (c) => {
 *   const { n } = c.req.valid("json");
 * });
 */
export const validate = <T extends Target, S extends ZodType>(
	target: T,
	schema: S
) =>
	tagRoute(
		zValidator(target, schema, (result) => {
			if (!result.success) {
				throw new HttpError(
					400,
					"VALIDATION_ERROR",
					"Invalid input",
					z.flattenError(result.error as unknown as z.ZodError)
				);
			}
		}),
		{ kind: "validate", schema, target }
	);

/** 24-hex ObjectId string (use in params: `z.object({ id: objectId })`). */
export const objectId = z.string().regex(/^[a-f0-9]{24}$/iu, "Invalid id");

/* ----------------------------- session / auth ----------------------------- */

/** Session scope of a web session minted from an in-game MOTD token (game API §9.5). */
export const MOTD_SCOPE = "game-motd";

/**
 * Hard lifetime of a scoped session counted from its creation (seconds; same
 * as `MOTD_SESSION_SECONDS` of the game API). Scoped sessions are never
 * refreshed: past this age they are revoked, whatever `expiresAt` says.
 */
export const MOTD_SESSION_MAX_SECONDS = 2 * 3600;

/** A scoped session older than `MOTD_SESSION_MAX_SECONDS`. */
export function motdSessionExpired(
	session: { createdAt?: Date | string | null },
	now = Date.now()
): boolean {
	const created = session.createdAt ? new Date(session.createdAt).getTime() : 0;
	return (
		!Number.isFinite(created) ||
		created + MOTD_SESSION_MAX_SECONDS * 1000 <= now
	);
}

/** Better Auth would refresh this session now (`expiresAt - expiresIn + updateAge <= now`). */
async function refreshDue(expiresAt: Date | string): Promise<boolean> {
	const { sessionConfig } = await auth.$context;
	return (
		new Date(expiresAt).getTime() -
			sessionConfig.expiresIn * 1000 +
			sessionConfig.updateAge * 1000 <=
		Date.now()
	);
}

/** Revoke a scoped session that outlived its hard lifetime (best effort). */
async function revokeSession(token: string | undefined): Promise<void> {
	if (token) {
		await SessionModel.deleteOne({ token }).catch(() => undefined);
	}
}

const GAME_V1 = "/api/game/v1/";
const GAME_V1_STAFF = `${GAME_V1}admin/`;
const GAME_V1_PUBLIC = `${GAME_V1}public/`;

/**
 * Game API v1 server-to-server routes: everything under `/api/game/v1/`
 * except the staff pages (`/admin/*`, cookie + role) and the MOTD browser
 * landing (`/public/*`). They authenticate with the game server's Bearer
 * token only (`routes/game/auth.ts`), never with cookies, so they skip the
 * web session, user CSRF, `idempotent()` and the generic ETag middleware
 * (snapshot ETags are part of the game contract).
 */
export const isGameServerRoute = (path: string): boolean =>
	path.startsWith(GAME_V1) &&
	!path.startsWith(GAME_V1_STAFF) &&
	!path.startsWith(GAME_V1_PUBLIC);

/** `Authorization: Bearer gs_…` (game server token shape). */
const GAME_TOKEN_RE = /^Bearer gs_/u;

/**
 * Viewer-independent reads that signed-in tabs poll but that are not in the
 * web's `PUBLIC_READS` registry (their responses are `no-store`): the server
 * browser payload (every 5 s) and the home activity feed (every 15 s).
 */
const SESSION_FREE_EXTRA: readonly string[] = [
	"/api/servers",
	"/api/core/activities",
];

/**
 * Route patterns whose GET answers the same for every caller, so the session
 * middleware does not load a session for them: `PUBLIC_READS`
 * (`@hype/contracts/public-reads`) plus `SESSION_FREE_EXTRA`. A handler on
 * this list sees `user`, `session` and `profile` as null even when the
 * request carries a valid cookie, so it must never read them (also not
 * through `requireUser`, `requireRole` or a per-user `rateLimit`):
 * `lib/session-free-reads.test.ts` walks the list and fails when one does.
 */
export const SESSION_FREE_READS: readonly string[] = [
	...PUBLIC_READS.map((entry) => entry.path),
	...SESSION_FREE_EXTRA,
];

/** True for a GET (or HEAD, which Hono routes as GET) of a `SESSION_FREE_READS` path. */
export const isSessionFreeRead = (method: string, path: string): boolean =>
	(method === "GET" || method === "HEAD") &&
	(SESSION_FREE_EXTRA.includes(path) || findPublicRead(path) !== undefined);

/**
 * Only the game API's staff pages use the web session. Loading one for the
 * server routes is wasted work, and the MOTD landing reads (and replaces) the
 * scoped cookie itself: a scoped MOTD cookie must not block the next MOTD
 * exchange (403 SCOPE). Viewer-independent public reads skip it too: two to
 * three MongoDB round trips per poll for an answer that ignores the viewer.
 */
const skipsWebSession = (method: string, path: string): boolean =>
	path.startsWith("/api/auth/") ||
	isGameServerRoute(path) ||
	path.startsWith(GAME_V1_PUBLIC) ||
	isSessionFreeRead(method, path);

/**
 * Routes a scoped (`game-motd`) session may use: read-only views plus marking
 * notifications read. Everything else answers 403 `SCOPE`.
 */
const SCOPE_ALLOW: readonly { method: string; prefix: string }[] = [
	{ method: "GET", prefix: "/api/core/me" },
	{ method: "GET", prefix: "/api/core/notifications" },
	{ method: "POST", prefix: "/api/core/notifications/read" },
	{ method: "GET", prefix: "/api/social/profiles" },
	{ method: "GET", prefix: "/api/stats" },
	{ method: "GET", prefix: "/api/inventory" },
	{ method: "GET", prefix: "/api/progression" },
	{ method: "GET", prefix: "/api/challenges" },
	{ method: "GET", prefix: "/api/support/help" },
	// The live stream gives a scoped session public hints only (routes/live.ts).
	{ method: "GET", prefix: "/api/live" },
];

/**
 * True when a scoped session may call `method path`. The session-free public
 * reads never load the session, so they answer a scoped cookie exactly like
 * a signed-out request.
 */
export function scopeAllows(method: string, path: string): boolean {
	const m = method === "HEAD" ? "GET" : method;
	return (
		isSessionFreeRead(m, path) ||
		SCOPE_ALLOW.some(
			(a) =>
				a.method === m && (path === a.prefix || path.startsWith(`${a.prefix}/`))
		)
	);
}

/** Better Auth endpoints a scoped session may call (no linking, no account changes). */
export const scopeAllowsAuth = (path: string): boolean =>
	path === "/api/auth/sign-out" || path === "/api/auth/get-session";

/**
 * Only the user id and role go on the wide event: no name, email, session IP
 * or user agent (PII on every authenticated request).
 */
function identifyOnEvent(
	c: Context<AppEnv>,
	result: { session: AuthSession; user: AuthUser },
	scope: string | null
) {
	const log = c.get("log");
	if (!log) {
		return;
	}
	identifyUser(log, result, { fields: ["id"], session: false });
	log.set({
		user: {
			role: highestRole(result.user.role),
			...(scope === MOTD_SCOPE ? { scope } : {}),
		},
	});
}

/** Loads `user`, `session` and `profile` (or nulls) for every request. */
export const sessionMiddleware = createMiddleware<AppEnv>(async (c, next) => {
	c.set("user", null);
	c.set("session", null);
	c.set("profile", null);
	if (skipsWebSession(c.req.method, c.req.path)) {
		return next();
	}
	// Read without Better Auth's sliding refresh first: a scoped MOTD session
	// must never be extended (§9.5). Ordinary sessions are then refreshed the
	// way Better Auth would (once `updateAge` has passed).
	let result = await auth.api.getSession({
		headers: c.req.raw.headers,
		query: { disableRefresh: true },
	});
	if (result) {
		const scope = (result.session as { scope?: string | null }).scope ?? null;
		if (scope !== MOTD_SCOPE && (await refreshDue(result.session.expiresAt))) {
			result =
				(await auth.api.getSession({ headers: c.req.raw.headers })) ?? result;
		}
		if (scope === MOTD_SCOPE) {
			if (motdSessionExpired(result.session)) {
				await revokeSession(result.session.token);
				return next();
			}
			if (!scopeAllows(c.req.method, c.req.path)) {
				throw new HttpError(403, "SCOPE", "Sign in with Steam for full access");
			}
			// A scoped session never carries staff privileges.
			result.user = { ...result.user, role: "user" };
		}
		// An expired staff grant loses every staff power on the next request —
		// also the inline `hasRole(user.role, …)` checks behind requireUser —
		// not at the next hourly sync (the check demotes User.role at once).
		if (
			hasRole(result.user.role, "mod") &&
			(await staffGrantExpired(
				(result.user as { steamId?: string | null }).steamId
			))
		) {
			result.user = { ...result.user, role: "user" };
		}
		identifyOnEvent(c, result, scope);
		c.set("user", result.user);
		c.set("session", result.session);
		// Large per-campaign progress is never needed per request; routes that
		// need it load it themselves.
		const profile = await ProfileModel.findOne({ userId: result.user.id })
			.select({ campaignProgress: 0 })
			.lean<ProfileDoc>();
		c.set("profile", profile ?? null);
	}
	return next();
});

/** 401 unless signed in. */
export const requireUser: MiddlewareHandler<AppEnv> = tagRoute(
	async (c, next) => {
		if (!c.get("user")) {
			throw unauthorized();
		}
		await next();
	},
	{ kind: "auth", role: "user" }
);

/**
 * 401 unless signed in, 403 unless `user.role` ≥ min (user < mod < admin < root).
 * Staff mutations behind it are written to the staff log (`lib/staff-audit.ts`).
 */
export const requireRole = (min: Role): MiddlewareHandler<AppEnv> =>
	markStaffAudited(
		tagRoute<MiddlewareHandler<AppEnv>>(
			async (c, next) => {
				const user = c.get("user");
				if (!user) {
					throw unauthorized();
				}
				if (!hasRole(user.role, min)) {
					throw forbidden();
				}
				// The session middleware already demotes an expired grant
				// (cached 60 s); re-checked here for routes that need staff.
				if (
					hasRole(user.role, "mod") &&
					(await staffGrantExpired(user.steamId as string | null | undefined))
				) {
					throw forbidden("Your staff role has expired");
				}
				await staffAuditTrail(c, next);
			},
			{ kind: "auth", role: min }
		)
	);

/** Non-null user (throws 401). Use inside handlers instead of `c.get("user")!`. */
export function currentUser(c: Context<AppEnv>): AuthUser {
	const user = c.get("user");
	if (!user) {
		throw unauthorized();
	}
	return user;
}

/** Non-null profile of the signed-in user (throws 401 / 404). */
export function currentProfile(c: Context<AppEnv>): ProfileDoc {
	currentUser(c);
	const profile = c.get("profile");
	if (!profile) {
		throw new HttpError(404, "PROFILE_NOT_FOUND", "Profile not found");
	}
	return profile;
}

/* ---------------------------------- csrf ---------------------------------- */

/**
 * Origins allowed to send cookie-authenticated mutations (and CORS): the same
 * list Better Auth trusts (`getTrustedOrigins` — web origins, `hype://`, and
 * Expo Go / Metro outside production only).
 */
export const trustedOrigins = new Set(getTrustedOrigins(ENV));

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
/** `POST /api/core/client-errors` (routes/core/client-errors.ts). */
export const CLIENT_ERRORS_PATH = "/api/core/client-errors";
const ALLOWED_CONTENT_TYPES = ["application/json", "multipart/form-data"];

function originOf(value: string | null | undefined): string | null {
	if (!value) {
		return null;
	}
	try {
		const url = new URL(value);
		return url.protocol === "http:" || url.protocol === "https:"
			? url.origin
			: `${url.protocol}//`;
	} catch {
		return null;
	}
}

/**
 * `trustedOrigins` as `originOf` reads a request: a native origin keeps only
 * its scheme (`titan-desktop://auth` → `titan-desktop://`), so Titan Desktop's
 * `Origin: titan-desktop://auth` passes like the app's `hype://`. A web page
 * cannot send a custom-scheme Origin.
 */
const csrfOrigins = new Set(
	[...trustedOrigins].map((origin) => originOf(origin) ?? origin)
);

/**
 * CSRF protection for state-changing requests (applied to /api/* except
 * /api/auth/*, which Better Auth protects itself):
 * - Origin (or Referer, or Better Auth's `expo-origin`) must be a trusted origin;
 * - a body content-type, when present, must be JSON or multipart.
 * Requests with no cookies that authenticate with `Authorization: Bearer`
 * (server-to-server, e.g. jobs) are exempt, and so are game server routes
 * (`isGameServerRoute`) carrying a game server token — nothing else under
 * `/api/game/v1` (the staff pages stay cookie + CSRF protected).
 */
export const csrf = createMiddleware<AppEnv>((c, next) => {
	if (SAFE_METHODS.has(c.req.method)) {
		return next();
	}
	const { headers } = c.req.raw;
	const authorization = headers.get("authorization") ?? "";
	if (!headers.has("cookie") && authorization.startsWith("Bearer ")) {
		return next();
	}
	// Game servers authenticate with their token only (cookies are never read
	// on these routes), so a stray cookie must not make them origin-checked.
	if (isGameServerRoute(c.req.path) && GAME_TOKEN_RE.test(authorization)) {
		return next();
	}
	// Crash reports are anonymous log lines (rate-limited, no state): a
	// cookie-less report needs no web origin — the extension popup
	// (chrome-extension://…) reports with credentials omitted.
	if (!headers.has("cookie") && c.req.path === CLIENT_ERRORS_PATH) {
		return next();
	}
	const origin =
		originOf(headers.get("origin")) ??
		originOf(headers.get("referer")) ??
		originOf(headers.get("expo-origin"));
	if (!(origin && csrfOrigins.has(origin))) {
		throw new HttpError(403, "CSRF", "Untrusted origin");
	}
	const contentType = headers.get("content-type");
	if (
		contentType &&
		!ALLOWED_CONTENT_TYPES.some((t) => contentType.toLowerCase().startsWith(t))
	) {
		throw new HttpError(415, "UNSUPPORTED_MEDIA_TYPE", "Use application/json");
	}
	return next();
});

/* ------------------------------- rate limit ------------------------------- */

export {
	CLIENT_IP_FORWARD_HEADER,
	getClientIp,
	memoryRateLimits,
	type RateLimitOptions,
	rateLimit,
} from "./rate-limit";

/* --------------------------------- caching -------------------------------- */

export { cacheFor, noStoreByDefault } from "./cache-control";

/* --------------------------------- misc ----------------------------------- */

/** Constant-time string comparison (for shared secrets). */
export function safeEqual(a: string, b: string): boolean {
	const ab = Buffer.from(a);
	const bb = Buffer.from(b);
	return ab.length === bb.length && timingSafeEqual(ab, bb);
}
