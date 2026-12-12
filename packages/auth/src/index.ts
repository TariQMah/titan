import { expo } from "@better-auth/expo";
import type { Database } from "@hype/db";
import { polar, portal, webhooks } from "@polar-sh/better-auth";
import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { admin } from "better-auth/plugins/admin";
import { getTrustedOrigins, isProductionEnv } from "./lib/origins";
import { createPolarCoreClient } from "./lib/payments";
import {
	onCustomerStateChanged,
	onOrderPaid,
	onOrderRefunded,
	onSubscriptionActive,
	onSubscriptionCanceled,
	onSubscriptionRevoked,
} from "./lib/polar-hooks";
import { ensureProfile } from "./lib/profile";
import { ac, roles } from "./lib/roles";
import type { FirstSignInHook } from "./lib/sign-in";
import { steamSignInHandler } from "./lib/sign-in";
import { nativeRedirectGuard, steam } from "./plugins/steam";

export interface AuthConfig {
	BETTER_AUTH_SECRET: string;
	BETTER_AUTH_URL: string;
	CORS_ORIGIN: string;
	DISCORD_CLIENT_ID?: string | undefined;
	DISCORD_CLIENT_SECRET?: string | undefined;
	/** `production` disables the Expo Go / Metro dev origins. */
	NODE_ENV?: string | undefined;
	POLAR_ACCESS_TOKEN?: string | undefined;
	POLAR_PRODUCT_EXP_PACK?: string | undefined;
	POLAR_PRODUCT_GIFTCARD?: string | undefined;
	POLAR_PRODUCT_TITAN_PLUS?: string | undefined;
	POLAR_SERVER?: string | undefined;
	POLAR_SUCCESS_URL: string;
	POLAR_WEBHOOK_SECRET?: string | undefined;
	STEAM_API_KEY?: string | undefined;
	/** Extra comma-separated trusted origins. */
	TRUSTED_ORIGINS?: string | undefined;
}

/** Polar product slugs (checkouts are created by `POST /api/commerce/checkout`). */
export const POLAR_PRODUCT_SLUGS = [
	"titan-plus",
	"giftcard",
	"exp-pack",
] as const;
export type PolarProductSlug = (typeof POLAR_PRODUCT_SLUGS)[number];

/**
 * Request header carrying the client IP the API server resolved (it always
 * overwrites any client-sent value before calling the auth handler). Better
 * Auth reads only this header for rate limits and session IPs, so the
 * spoofable X-Forwarded-For chain is never interpreted twice.
 */
export const CLIENT_IP_HEADER = "x-hype-client-ip";

/**
 * Better Auth endpoints browsers must not reach directly. Server code still
 * calls them through `auth.api.*` (no `ctx.request`), where the app's own
 * routes enforce the role hierarchy (`assertCanModerate`, root-only staff).
 * - `/admin/*`: the admin plugin only checks permission statements, not rank
 *   (an admin could make themselves root, a mod could ban root).
 * - `/update-user`: name/avatar come from Steam (`/api/core/settings`).
 * - `/delete-user`, `/change-email`, `/set-password`…: no such flows exist.
 */
const BLOCKED_HTTP_PATHS = [
	"/admin/",
	"/update-user",
	"/delete-user",
	"/change-email",
	"/change-password",
	"/set-password",
	"/revoke-other-sessions",
	// @better-auth/expo's OAuth bounce: redirects to any https URL and plants
	// an attacker-chosen OAuth state cookie. Unused (the native app signs in
	// with Steam PKCE), so it is an open redirect from our origin only.
	"/expo-authorization-proxy",
];

/** Exported for tests. */
export const isBlockedAuthPath = (
	path: string,
	body?: unknown
): "not-found" | "forbidden" | null => {
	if (BLOCKED_HTTP_PATHS.some((p) => path === p || path.startsWith(p))) {
		return "not-found";
	}
	// Steam is the account; it can never be unlinked (Discord can).
	if (
		path === "/unlink-account" &&
		(body as { providerId?: unknown } | undefined)?.providerId === "steam"
	) {
		return "forbidden";
	}
	return null;
};

/**
 * Where Better Auth's own log lines go (the API server forwards them to evlog
 * as structured events). Default: Better Auth's console logger.
 */
export interface AuthLogger {
	log: (
		level: "debug" | "info" | "warn" | "error",
		message: string,
		...args: unknown[]
	) => void;
}

export function createAuth(
	env: AuthConfig,
	database: Database,
	desktopOrigins: readonly string[] = [],
	{
		logger,
		onFirstSignIn,
	}: {
		logger?: AuthLogger;
		/**
		 * Runs once per player, on the Steam sign-in that created their login
		 * (the API server's welcome notification). Failures are logged, never
		 * thrown: sign-in does not depend on it.
		 */
		onFirstSignIn?: FirstSignInHook;
	} = {}
) {
	const secure = env.BETTER_AUTH_URL.startsWith("https://");
	const onSteamSignIn = steamSignInHandler({
		ensureProfile,
		logError: (message, error) =>
			logger
				? logger.log("error", message, error)
				: console.error(message, error),
		onFirstSignIn,
	});

	const isProduction = isProductionEnv(env);

	return betterAuth({
		account: {
			accountLinking: {
				// Steam users have a synthetic email, so Discord's email never matches.
				allowDifferentEmails: true,
				enabled: true,
				trustedProviders: ["steam", "discord"],
				updateUserInfoOnLink: false,
			},
		},
		advanced: {
			cookiePrefix: "hype",
			// Explicit, so the origin/CSRF check also runs under NODE_ENV=test
			// (Better Auth skips it in tests by default) and the suites exercise
			// what production does (auth-origin.test.ts).
			disableOriginCheck: false,
			ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
			defaultCookieAttributes: {
				httpOnly: true,
				sameSite: "lax",
				secure,
			},
			useSecureCookies: secure,
		},
		appName: "Hype",
		...(logger ? { logger: { level: "info" as const, log: logger.log } } : {}),
		baseURL: env.BETTER_AUTH_URL,
		database: mongodbAdapter(database),
		// Steam is the only way to create an account.
		emailAndPassword: { enabled: false },
		hooks: {
			before: createAuthMiddleware((ctx) => {
				// Only HTTP calls carry `ctx.request`; `auth.api.*` from the server does not.
				if (!ctx.request) {
					return Promise.resolve();
				}
				const blocked = isBlockedAuthPath(ctx.path, ctx.body);
				if (blocked === "not-found") {
					throw new APIError("NOT_FOUND");
				}
				if (blocked === "forbidden") {
					throw new APIError("FORBIDDEN", {
						message: "Steam can't be unlinked",
					});
				}
				return Promise.resolve();
			}),
		},
		plugins: [
			steam({ apiKey: env.STEAM_API_KEY, onSignIn: onSteamSignIn }),
			admin({
				ac,
				adminRoles: ["admin", "root"],
				defaultRole: "user",
				roles,
			}),
			polar({
				client: createPolarCoreClient(env),
				// Steam users have no real email; billing creates customers at checkout.
				createCustomerOnSignUp: false,
				// No `checkout()`: it forwards client-chosen products, discounts,
				// trials, metadata and redirect URLs to Polar. The API server
				// creates checkouts itself (POST /api/commerce/checkout).
				use: [
					portal(),
					webhooks({
						onCustomerStateChanged,
						onOrderPaid,
						onOrderRefunded,
						onSubscriptionActive,
						onSubscriptionCanceled,
						onSubscriptionRevoked,
						// Unset secret → random value so no forged payload can ever verify.
						secret:
							env.POLAR_WEBHOOK_SECRET ||
							crypto.getRandomValues(new Uint8Array(32)).join(""),
					}),
				],
			}),
			expo(),
			// Last: strips any `?cookie=` session hand-off from custom-scheme redirects.
			nativeRedirectGuard(),
		],
		rateLimit: {
			customRules: {
				"/sign-in/steam": { max: 10, window: 60 },
				"/steam/callback": { max: 20, window: 60 },
				"/steam/desktop/continue": { max: 10, window: 60 },
				"/steam/desktop/exchange": { max: 10, window: 60 },
				"/steam/exchange": { max: 10, window: 60 },
				"/steam/sign-in": { max: 10, window: 60 },
			},
			enabled: isProduction,
			max: 100,
			// Shared across instances (collection `rateLimit`).
			storage: "database",
			window: 60,
		},
		secret: env.BETTER_AUTH_SECRET,
		socialProviders:
			env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET
				? {
						discord: {
							clientId: env.DISCORD_CLIENT_ID,
							clientSecret: env.DISCORD_CLIENT_SECRET,
							disableImplicitSignUp: true,
							// Linking only: never create a user from Discord.
							disableSignUp: true,
						},
					}
				: {},
		// Web origins + hype:// + titan-desktop://auth (+ Expo Go / Metro outside production only).
		trustedOrigins: [...getTrustedOrigins(env), ...desktopOrigins],
		databaseHooks: {
			session: {
				update: {
					/**
					 * A scoped (`game-motd`) session is never extended by Better Auth's
					 * sliding refresh (game API §9.5): keep its original expiry.
					 */
					before: (data, ctx) => {
						const current = (
							ctx?.context as
								| {
										session?: {
											session?: { expiresAt?: Date; scope?: string | null };
										} | null;
								  }
								| undefined
						)?.session?.session;
						if (
							current?.scope === "game-motd" &&
							current.expiresAt &&
							"expiresAt" in data
						) {
							return Promise.resolve({
								data: { ...data, expiresAt: current.expiresAt },
							});
						}
						return Promise.resolve();
					},
				},
			},
		},
		session: {
			additionalFields: {
				/**
				 * Restricted session kind. `"game-motd"`: minted from an in-game MOTD
				 * token (game API §9.5) — read-only allow-list, role forced to `user`.
				 */
				scope: { input: false, required: false, type: "string" },
			},
		},
		user: {
			additionalFields: {
				steamId: { input: false, required: false, type: "string" },
			},
		},
	});
}

export type Auth = ReturnType<typeof createAuth>;
export type Session = Auth["$Infer"]["Session"];
export type AuthUser = Session["user"];
export type AuthSession = Session["session"];

export {
	DEV_NATIVE_ORIGINS,
	getTrustedOrigins,
	isProductionEnv,
	NATIVE_APP_ORIGIN,
	nativeReturnProtocols,
	type OriginEnv,
} from "./lib/origins";
export {
	ADMIN_ROLE_PATTERN,
	hasRole,
	highestRole,
	outranks,
	ROLES,
	type Role,
	STAFF_ROLE_PATTERN,
} from "./lib/roles";
