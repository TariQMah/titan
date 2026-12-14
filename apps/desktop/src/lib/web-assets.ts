// Pictures the launcher shares with the website, bundled from apps/web/public
// at build time, so there is no second copy in the repo: the country flags of
// the chat's server avatars and the class silhouettes drawn for players with
// no avatar. Both lists come from @hype/ui, as the website reads them.
import { classAvatar } from "@hype/ui/lib/class-avatar";
import { flagFile } from "@hype/ui/lib/flags";
import type { CSSProperties } from "react";

const FLAGS = import.meta.glob<string>("../../../web/public/flags/*.svg", {
	eager: true,
	import: "default",
	query: "?url",
});
const CLASSES = import.meta.glob<string>(
	"../../../web/public/avatars/class/*.svg",
	{ eager: true, import: "default", query: "?url" }
);

/** File name without `.svg` to its bundled URL. */
function byName(files: Record<string, string>): Map<string, string> {
	return new Map(
		Object.entries(files).map(([path, url]) => [
			path.slice(path.lastIndexOf("/") + 1, -".svg".length),
			url,
		])
	);
}

const FLAG_URLS = byName(FLAGS);
const CLASS_URLS = byName(CLASSES);

/** The flag picture of a two-letter country code, or null. */
export function flagUrl(code: string | null | undefined): string | null {
	const file = flagFile(code);
	return file ? (FLAG_URLS.get(file) ?? null) : null;
}

/**
 * The website's placeholder avatar for `seed` (the player's name): a TF2
 * class silhouette on a paint colour (components/core/class-avatar.tsx).
 */
export function classLook(seed: string | null | undefined): {
	href: string | null;
	style: CSSProperties;
} {
	const { tfClass, tones } = classAvatar(seed);
	const url = CLASS_URLS.get(tfClass);
	return {
		href: url ? `${url}#s` : null,
		style: {
			"--lit": tones.lit,
			background: `radial-gradient(72% 72% at 50% 36%, ${tones.glow}, ${tones.base} 55%, ${tones.edge})`,
			color: tones.ink,
		} as CSSProperties,
	};
}
