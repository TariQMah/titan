// What the light MediaViewer (media-viewer.tsx) and the lazy viewer chunk
// (viewer-lightbox.tsx) share: the picture type, the props, the control class
// and the caption and counter text. A module of its own, so neither of the
// two imports the other.
import type { ReactNode } from "react";

import { formatNumber } from "@/lib/format";

/** One picture in the viewer. */
export interface ViewerItem {
	/** What the picture shows, for screen readers ("" when unknown). */
	alt: string;
	/** Real caption text only: nothing shows without it. */
	caption?: string;
	height?: number;
	id: string;
	/** Drawn on white: a transparent picture made for a light page. */
	matte?: boolean;
	/** A second fact after the caption, such as the date. */
	meta?: string;
	/** The full-size file. */
	src: string;
	/** A small version for the thumbnail row (else `src`). */
	thumb?: string;
	width?: number;
}

/** What `MediaViewer` takes; viewer-lightbox.tsx draws the open viewer from it. */
export interface MediaViewerProps {
	actions?: (item: ViewerItem) => ReactNode;
	children?: ReactNode;
	items: readonly ViewerItem[];
	label?: string;
	onOpenChange?: (open: boolean) => void;
	onValueChange?: (id: string) => void;
	open?: boolean;
	returnFocus?: (id: string | undefined) => HTMLElement | null | undefined;
	total?: number;
	value?: string;
}

/**
 * The viewer's round control: 40 px, and 44 px for a thumb on a phone. Dark
 * and blurred so it stays readable over a zoomed-in white picture.
 */
export const VIEWER_BUTTON =
	"flex size-11 shrink-0 items-center justify-center rounded-full bg-black/55 text-white outline-none ring-1 ring-white/15 backdrop-blur-sm transition-colors hover:bg-black/75 focus-visible:ring-2 focus-visible:ring-2 focus-visible:ring-brand disabled:pointer-events-none disabled:opacity-40 data-disabled:pointer-events-none data-disabled:opacity-40 sm:size-10 [&_svg]:size-5";

/** The caption line: the caption, then the date or other fact. */
export const viewerCaption = (item: ViewerItem): string | undefined =>
	[item.caption, item.meta].filter(Boolean).join(" · ") || undefined;

/** "3 of 12". */
export const viewerCount = (at: number, total: number) =>
	`${formatNumber(at)} of ${formatNumber(total)}`;
