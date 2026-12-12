// A fresh Steam sign-in as the re-authentication for account data (Security
// decision 2, 7 Dec 2026): asking for an export, downloading it and
// confirming a deletion need a session created by a normal Steam sign-in in
// the last 10 minutes. Better Auth's sliding refresh moves `expiresAt`, never
// `createdAt`, so `createdAt` is the sign-in time. A scoped (in-game MOTD)
// session or an admin impersonating the player never counts.
import { FRESH_SIGNIN_SECONDS } from "@hype/contracts/account-data";
import type { MiddlewareHandler } from "hono";

import { HttpError } from "./errors";
import type { AppEnv } from "./http";

/** Clock skew tolerated for a `createdAt` slightly in the future. */
const SKEW_MS = 60_000;

interface SessionLike {
	createdAt?: Date | string | null;
	impersonatedBy?: string | null;
	scope?: string | null;
	signInVia?: string | null;
}

/** True when `session` is a normal sign-in younger than FRESH_SIGNIN_SECONDS. */
export function isFreshSignIn(
	session: SessionLike | null | undefined,
	now = Date.now()
): boolean {
	if (
		!session?.createdAt ||
		session.scope ||
		session.impersonatedBy ||
		session.signInVia
	) {
		return false;
	}
	const created = new Date(session.createdAt).getTime();
	if (Number.isNaN(created) || created > now + SKEW_MS) {
		return false;
	}
	return now - created <= FRESH_SIGNIN_SECONDS * 1000;
}

/** 403 REAUTH_REQUIRED unless the session is a fresh sign-in. Put after requireUser. */
export const requireFreshSignIn: MiddlewareHandler<AppEnv> = async (
	c,
	next
) => {
	if (!isFreshSignIn(c.get("session") as SessionLike | null)) {
		throw new HttpError(
			403,
			"REAUTH_REQUIRED",
			"Sign in with Steam again to continue. This step needs a sign-in from the last 10 minutes."
		);
	}
	await next();
};
