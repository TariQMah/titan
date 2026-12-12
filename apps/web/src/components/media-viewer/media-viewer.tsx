"use client";

import { cn } from "@hype/ui/lib/utils";
import type { LightboxHandle } from "@ramka/react/lightbox";
import { createHandle, Trigger } from "@ramka/react/lightbox";
import dynamic from "next/dynamic";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import {
	createContext,
	useCallback,
	useContext,
	useMemo,
	useRef,
	useState,
} from "react";

import type { MediaViewerProps } from "./viewer-parts";

export type { MediaViewerProps, ViewerItem } from "./viewer-parts";
export { VIEWER_BUTTON, viewerCaption, viewerCount } from "./viewer-parts";

/** A thumbnail that opens the viewer: zoom cursor, a 2% lift on hover. */
export const VIEWER_THUMB =
	"transition-transform duration-200 ease-out group-hover/viewer:scale-[1.02] motion-reduce:transition-none motion-reduce:group-hover/viewer:scale-100";

/**
 * The viewer (slides, zoom, gestures: most of @ramka/react) is a chunk of its
 * own, loaded when a picture is first opened or pointed at. Pages with
 * pictures ship only the Triggers and the handle that connects them to it.
 */
const loadViewer = () => import("./viewer-lightbox");
const LightboxViewer = dynamic(
	() => loadViewer().then((m) => m.LightboxViewer),
	{ ssr: false }
);

/** Starts loading the viewer before the click (hover, focus, touch). */
const preloadViewer = () => {
	loadViewer().catch(() => undefined);
};

interface ViewerHost {
	handle: LightboxHandle;
	/** A Trigger was clicked: load the viewer and open `itemId` in it. */
	request: (itemId: string) => void;
}

const ViewerContext = createContext<ViewerHost | null>(null);

/**
 * A picture that opens the viewer at `itemId`. `children` gets the ref for
 * the thumbnail <img>, so the open grows out of it and the small file shows
 * while the big one loads.
 */
export function ViewerTrigger({
	itemId,
	className,
	children,
	onClick,
	onFocus,
	onPointerEnter,
	onTouchStart,
	...props
}: Omit<ComponentPropsWithoutRef<"button">, "children"> & {
	itemId: string;
	children: (imageRef: (node: HTMLImageElement | null) => void) => ReactNode;
}) {
	const host = useContext(ViewerContext);
	if (!host) {
		throw new Error("ViewerTrigger must be used within a MediaViewer");
	}
	return (
		<Trigger
			{...props}
			className={cn("group/viewer cursor-zoom-in", className)}
			handle={host.handle}
			itemId={itemId}
			onClick={(event) => {
				onClick?.(event);
				host.request(itemId);
			}}
			onFocus={(event) => {
				onFocus?.(event);
				preloadViewer();
			}}
			onPointerEnter={(event) => {
				onPointerEnter?.(event);
				preloadViewer();
			}}
			onTouchStart={(event) => {
				onTouchStart?.(event);
				preloadViewer();
			}}
		>
			{({ imageRef }) => children(imageRef)}
		</Trigger>
	);
}

/**
 * The site's image viewer (@ramka/react): pictures over a dark backdrop,
 * with swipe, pinch and double-click zoom, pull down to close, arrow keys,
 * Esc, and a thumbnail row for 4 or more pictures. `children` are the
 * thumbnails that open it (`ViewerTrigger`); `open` and `value` (the open
 * picture's id) may be controlled. `total` counts pictures that are not
 * loaded yet ("12 of 1,574"); `actions` adds buttons for the open picture.
 * Opened without a `ViewerTrigger`, focus goes back on close to
 * `returnFocus(id of the open picture)` or else to what had it on open.
 * Nothing of the viewer loads until it first opens.
 */
export function MediaViewer({ children, ...viewer }: MediaViewerProps) {
	const [handle] = useState(() => createHandle());
	// Set once: the viewer stays mounted after its first open, so it can close
	// with its animation and the next open is instant.
	const [wanted, setWanted] = useState(false);
	const [openAt, setOpenAt] = useState<string | null>(null);
	// The viewer's Root is bound to the handle: Triggers open it themselves.
	const ready = useRef<boolean>(false);
	if (viewer.open && !wanted) {
		setWanted(true);
	}
	const host = useMemo<ViewerHost>(
		() => ({
			handle,
			request: (itemId) => {
				if (!ready.current) {
					setOpenAt(itemId);
					setWanted(true);
				}
			},
		}),
		[handle]
	);
	const onReady = useCallback(() => {
		ready.current = true;
	}, []);
	return (
		<ViewerContext.Provider value={host}>
			{children}
			{wanted ? (
				<LightboxViewer
					{...viewer}
					handle={handle}
					onReady={onReady}
					openAt={openAt}
				/>
			) : null}
		</ViewerContext.Provider>
	);
}
