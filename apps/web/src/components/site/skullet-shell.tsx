import { headers } from "next/headers";
import type { ReactNode } from "react";
import { skulletCSS } from "skullet";

import { SiteSkullet } from "./skullet";

/**
 * The skeleton is the site's muted fill with a sweep a shade off it. Both
 * colours are the theme's own custom properties, so the one set follows the
 * light and dark themes on <html> by itself.
 */
const THEME_CSS = skulletCSS({
	mode: "light",
	theme: {
		light: {
			base: "var(--muted)",
			highlight: "color-mix(in oklch, var(--foreground) 7%, var(--muted))",
		},
	},
});

/**
 * Skullet's settings (components/site/skullet.tsx) for the two shells whose
 * pages draw skeletons: the site and the staff console. It is not in the
 * root providers: the sign-in, status, render and 404 pages draw none, and
 * there its engine was a fifth of the JS every route loads. The inline
 * script Skullet writes carries the request's CSP nonce (src/proxy.ts). The
 * theme is written here, on the server, so no page loads the engine for it.
 */
export async function SkulletShell({ children }: { children: ReactNode }) {
	const nonce = (await headers()).get("x-nonce") ?? undefined;
	return (
		<SiteSkullet nonce={nonce}>
			<style nonce={nonce}>{THEME_CSS}</style>
			{children}
		</SiteSkullet>
	);
}
