import type { BetterAuthClientPlugin } from "better-auth";

import type { steam } from "./steam";

/**
 * Client plugin for the Steam OpenID plugin.
 * `authClient.signIn.steam({ callbackURL })` POSTs to /sign-in/steam and the
 * Better Auth client follows the returned `{ url, redirect: true }` to Steam.
 * Plain links can use `${origin}/api/auth/steam/sign-in?callbackURL=/x`.
 */
export const steamClient = () =>
	({
		$InferServerPlugin: {} as ReturnType<typeof steam>,
		id: "steam",
		pathMethods: {
			"/sign-in/steam": "POST",
			"/steam/callback": "GET",
			"/steam/desktop/continue": "POST",
			"/steam/desktop/exchange": "POST",
			"/steam/exchange": "POST",
			"/steam/sign-in": "GET",
		},
	}) satisfies BetterAuthClientPlugin;
