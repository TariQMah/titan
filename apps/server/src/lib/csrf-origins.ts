// Origins the API's CSRF guard (lib/http.ts `csrf`) accepts for cookie
// mutations, and how it reads a request's Origin. Dependency-free (no env, no
// database) so it can be tested on its own.
import type { OriginEnv } from "@hype/auth/lib/origins";
import {
	DESKTOP_APP_ORIGIN,
	DEV_NATIVE_ORIGINS,
	getTrustedOrigins,
	isProductionEnv,
	NATIVE_APP_ORIGIN,
} from "@hype/auth/lib/origins";

/**
 * A request's Origin (or Referer) as the guard compares it: the web origin
 * for http(s), only the scheme (`hype://`) for anything else, null when absent
 * or unparsable.
 */
export function requestOrigin(value: string | null | undefined): string | null {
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
 * Web origins exactly as configured (CORS_ORIGIN, BETTER_AUTH_URL's origin,
 * TRUSTED_ORIGINS), plus our own native apps by scheme: `hype://`,
 * `titan-desktop://` (Titan Desktop sends `Origin: titan-desktop://auth`) and,
 * outside production, Expo Go / Metro. Only these built-in native origins are
 * reduced to their scheme; a custom-scheme TRUSTED_ORIGINS entry stays exact
 * and so never matches a scheme-only request origin. A web page cannot send a
 * custom-scheme Origin.
 */
export function csrfOriginsFor(env: OriginEnv): Set<string> {
	const native = [
		NATIVE_APP_ORIGIN,
		DESKTOP_APP_ORIGIN,
		...(isProductionEnv(env) ? [] : DEV_NATIVE_ORIGINS),
	].map((origin) => requestOrigin(origin) ?? origin);
	return new Set([
		...getTrustedOrigins(env, { includeNative: false }),
		...native,
	]);
}
