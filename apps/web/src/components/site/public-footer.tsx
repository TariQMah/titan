"use client";

import { usePathname } from "next/navigation";

import { SiteFooter } from "./site-footer";

/**
 * The reading pages a visitor reaches without signing in: news (blog,
 * patches, Return of the Legends), help and support. The legal pages are
 * not in this shell: app/(legal) frames them with the footer itself.
 * Editors (`/blog/new`, `/help/article/1/edit`) and app pages keep the shell
 * clean. The landing (`/` when signed out) renders the footer itself, since
 * `/` is the timeline once signed in.
 */
const PUBLIC_PAGE_RES: readonly RegExp[] = [
	/^\/(?:help|support|support\/report|apply|sponsorship|startups|downloads|formatting|return-of-the-legends|blog|patches)$/u,
	/^\/help\/(?:topics|article)\/[^/]+$/u,
	/^\/(?:blog|patches)\/(?!new$)[^/]+$/u,
];

const TRAILING_SLASH_RE = /\/+$/u;

/** Whether the page at `pathname` ends with the site footer. */
export function hasPublicFooter(pathname: string | null): boolean {
	if (!pathname) {
		return false;
	}
	const path = pathname.replace(TRAILING_SLASH_RE, "") || "/";
	return PUBLIC_PAGE_RES.some((re) => re.test(path));
}

/** The site footer under the public reading pages (`hasPublicFooter`). */
export function PublicFooter() {
	const pathname = usePathname();
	return hasPublicFooter(pathname) ? <SiteFooter /> : null;
}
