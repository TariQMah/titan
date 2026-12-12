"use client";

import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";
import type { ReactNode, RefObject } from "react";
import { useEffect, useRef, useState } from "react";

import { isSubmitEnter } from "@/lib/keys";
import type { ViewerItem } from "./media-viewer";

/**
 * The viewer is a chunk of its own, loaded when a picture is first opened:
 * post HTML (news, legal pages, the forum) ships none of it up front.
 */
const LightboxViewer = dynamic(
	() => import("./viewer-lightbox").then((m) => m.LightboxViewer),
	{ ssr: false }
);

/** Emotes, icons and linked pictures stay as they are: only pictures open. */
const SKIP = "img.emote, img.fm-emote, a img";
/** Smaller than this on both sides is an icon, not a picture. */
const ICON = 64;
/** Pictures that end in a file name say nothing as a caption. */
const FILE_NAME = /\.(?:avif|gif|jpe?g|png|webp)$/iu;
const HIDDEN_SPOILER = '.spoiler:not([aria-expanded="true"])';

/** The look of a picture in post HTML that opens the viewer. */
export const VIEWABLE_IMAGE_CLASSES = cn(
	"[&_img[data-viewer]]:cursor-zoom-in [&_img[data-viewer]]:transition-transform [&_img[data-viewer]]:duration-200 [&_img[data-viewer]]:ease-out",
	"[&_img[data-viewer]:hover]:scale-[1.02] motion-reduce:[&_img[data-viewer]:hover]:scale-100",
	"[&_img[data-viewer]:focus-visible]:outline-ring [&_img[data-viewer]:focus-visible]:outline-2 [&_img[data-viewer]:focus-visible]:outline-offset-2"
);

function isPicture(img: HTMLImageElement): boolean {
	if (img.matches(SKIP)) {
		return false;
	}
	const width = img.naturalWidth || Number(img.getAttribute("width"));
	const height = img.naturalHeight || Number(img.getAttribute("height"));
	return !(width && height && width < ICON && height < ICON);
}

function captionOf(img: HTMLImageElement): string | undefined {
	const figure = img.closest("figure")?.querySelector("figcaption");
	const text = figure?.textContent?.trim() || img.alt.trim();
	return text && !FILE_NAME.test(text) ? text : undefined;
}

function toItem(img: HTMLImageElement, index: number): ViewerItem {
	return {
		id: `picture-${index}`,
		src: img.currentSrc || img.src,
		width: img.naturalWidth || undefined,
		height: img.naturalHeight || undefined,
		alt: img.alt.trim(),
		caption: captionOf(img),
	};
}

/**
 * Pictures in server HTML (`root`) open in the site's image viewer, on a
 * click or on Enter or Space, with the other pictures of the same HTML to
 * page through. A picture in a hidden spoiler only reveals it. Returns the
 * viewer to render next to the HTML (nothing until a picture opens).
 */
export function useHtmlImageViewer(
	root: RefObject<HTMLElement | null>,
	html: string
): ReactNode {
	const [shown, setShown] = useState<ViewerItem[]>([]);
	const [open, setOpen] = useState(false);
	const [value, setValue] = useState<string | undefined>();
	// The pictures in the viewer by id, to give focus back to on close.
	const shownImages = useRef(new Map<string, HTMLImageElement>());

	useEffect(() => {
		const node = root.current;
		if (!(node && html)) {
			return;
		}
		const pictures = () =>
			Array.from(node.querySelectorAll("img")).filter(isPicture);
		for (const img of pictures()) {
			img.dataset.viewer = "";
			img.setAttribute("role", "button");
			if (!img.hasAttribute("tabindex")) {
				img.tabIndex = 0;
			}
		}
		const openAt = (img: HTMLImageElement): boolean => {
			const all = pictures().filter((each) => !each.closest(HIDDEN_SPOILER));
			const at = all.indexOf(img);
			if (at < 0) {
				return false;
			}
			const images = new Map<string, HTMLImageElement>();
			const items = all.map((each, index) => {
				const item = toItem(each, index);
				images.set(item.id, each);
				return item;
			});
			shownImages.current = images;
			setShown(items);
			setValue(items[at]?.id);
			setOpen(true);
			return true;
		};
		const pictureAt = (target: EventTarget | null) =>
			target instanceof HTMLImageElement && "viewer" in target.dataset
				? target
				: null;
		const onClick = (event: MouseEvent) => {
			const img = pictureAt(event.target);
			if (img && !event.defaultPrevented && openAt(img)) {
				// Not a click on the spoiler around it (site/spoiler-html).
				event.preventDefault();
				event.stopImmediatePropagation();
			}
		};
		const onKeyDown = (event: KeyboardEvent) => {
			const img = pictureAt(event.target);
			if ((isSubmitEnter(event) || event.key === " ") && img && openAt(img)) {
				event.preventDefault();
				event.stopImmediatePropagation();
			}
		};
		node.addEventListener("click", onClick);
		node.addEventListener("keydown", onKeyDown);
		return () => {
			node.removeEventListener("click", onClick);
			node.removeEventListener("keydown", onKeyDown);
		};
	}, [root, html]);

	if (shown.length === 0) {
		return null;
	}
	return (
		<LightboxViewer
			items={shown}
			onOpenChange={setOpen}
			onValueChange={setValue}
			open={open}
			returnFocus={(id) => (id ? shownImages.current.get(id) : undefined)}
			value={value}
		/>
	);
}

/**
 * Server-sanitized HTML whose pictures open in the image viewer, for HTML
 * without spoilers (the forum's formatter; site/spoiler-html has both).
 */
export function ViewableHtml({
	html,
	className,
}: {
	/** HTML that the API already sanitized. Never pass raw user input. */
	html: string;
	className?: string;
}) {
	const ref = useRef<HTMLDivElement>(null);
	const viewer = useHtmlImageViewer(ref, html);
	return (
		<>
			<div
				className={cn(VIEWABLE_IMAGE_CLASSES, className)}
				// biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized by the API (allow-list) before it gets here
				dangerouslySetInnerHTML={{ __html: html }}
				ref={ref}
			/>
			{viewer}
		</>
	);
}
