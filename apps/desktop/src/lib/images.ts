// Which remote images the launcher may load. Chat emotes are any https URL a
// player pasted, so loading them as-is would hand every viewer's IP address
// to whoever hosts the picture. The window's CSP (`img-src` in
// src-tauri/tauri.conf.json, kept equal to IMAGE_HOSTS by images.test.ts)
// blocks every other host; this filter keeps such pictures off the page
// entirely, so an emote from elsewhere stays its `:name:` text and an avatar
// from elsewhere shows initials instead of a broken image.

/** titan's media host and Steam's avatar hosts, https only. */
export const IMAGE_HOSTS: readonly string[] = [
	"media.titan.tf",
	"avatars.steamstatic.com",
	"avatars.akamai.steamstatic.com",
	"avatars.cloudflare.steamstatic.com",
	"avatars.fastly.steamstatic.com",
	"steamcdn-a.akamaihd.net",
];

const HOSTS = new Set(IMAGE_HOSTS);

/**
 * `url` when the launcher may show it: an https URL on IMAGE_HOSTS (default
 * port, no credentials) or an inline `data:image/` picture. Otherwise null.
 */
export function shownImage(url: string | null | undefined): string | null {
	if (!url) {
		return null;
	}
	if (url.startsWith("data:image/")) {
		return url;
	}
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		return null;
	}
	const allowed =
		parsed.protocol === "https:" &&
		parsed.port === "" &&
		parsed.username === "" &&
		parsed.password === "" &&
		HOSTS.has(parsed.hostname);
	return allowed ? parsed.href : null;
}
