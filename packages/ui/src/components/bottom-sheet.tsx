"use client";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import {
	placeSheet,
	type SheetHeights,
	type SheetStop,
	settleSheet,
	sheetHeights,
	sheetTypingHeight,
} from "@hype/ui/lib/sheet-snap";
import { cn } from "cn";
import {
	type CSSProperties,
	type ReactNode,
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";

/*
 * A sheet from the bottom of a phone screen, like Instagram's comments: it
 * opens at half the screen over the page and never grows past that (12 Dec
 * 2026 rule: no page-tall drawers), its list scrolls inside, the handle (or
 * the list, from its top) pulls it down to close, a flick does the same, the
 * backdrop or Esc closes it, and its footer (a composer) stays pinned on top
 * of the keyboard. The page under it keeps its scroll position. Styles:
 * `.bottom-sheet` in sheet-motion.css; stops: lib/sheet-snap.ts.
 *
 * Put a `SheetBody` (scrolls) and optionally a `SheetFooter` inside
 * (sheet-parts.tsx: plain markup, so a list can use them without this file).
 */

export { SheetBody, SheetFooter } from "./sheet-parts";

/** A keyboard is up when it covers more than this (px). */
const KEYBOARD_MIN = 80;
/** A move shorter than this (px) is still a tap. */
const SLOP = 6;
/** A finger that stopped this long (ms) before letting go was not flicking. */
const STILL_MS = 90;
const INTERACTIVE =
	"a,button,input,textarea,select,label,[role=button],[contenteditable=true]";

interface Viewport {
	/** Height of the part of the page that shows (px). */
	height: number;
	/** How much of the window the on-screen keyboard covers (px). */
	keyboard: number;
}

function readViewport(): Viewport {
	const vv = window.visualViewport;
	if (!vv) {
		return { height: window.innerHeight, keyboard: 0 };
	}
	return {
		height: Math.round(vv.height),
		keyboard: Math.max(
			0,
			Math.round(window.innerHeight - vv.height - vv.offsetTop)
		),
	};
}

/** The visible screen and the keyboard over it, kept current while active. */
function useViewport(active: boolean): Viewport | null {
	const [viewport, setViewport] = useState<Viewport | null>(null);
	useEffect(() => {
		if (!active) {
			return;
		}
		const update = () =>
			setViewport((old) => {
				const next = readViewport();
				return old?.height === next.height && old.keyboard === next.keyboard
					? old
					: next;
			});
		update();
		const vv = window.visualViewport;
		vv?.addEventListener("resize", update);
		vv?.addEventListener("scroll", update);
		window.addEventListener("resize", update);
		return () => {
			vv?.removeEventListener("resize", update);
			vv?.removeEventListener("scroll", update);
			window.removeEventListener("resize", update);
		};
	}, [active]);
	return viewport;
}

interface Live {
	heights: SheetHeights;
	/** The visible height the sheet rests at now. */
	rest: number;
	stop: SheetStop;
	typing: boolean;
}

const px = (n: number) => `${Math.round(n)}px`;

/** Finger drags on the handle, and on the list when it is at its top. */
function attachGestures(
	popup: HTMLElement,
	live: () => Live,
	settle: (to: SheetStop | "closed") => void
): () => void {
	let drag: {
		body: HTMLElement | null;
		lastT: number;
		lastY: number;
		mode: "pending" | "sheet" | "native";
		speed: number;
		startH: number;
		startY: number;
	} | null = null;

	const place = (visible: number) => {
		const { height, shift } = placeSheet(visible, live().heights);
		popup.style.height = px(height);
		popup.style.transform = shift > 0 ? `translateY(${px(shift)})` : "";
	};

	const onStart = (e: TouchEvent) => {
		const touch = e.touches[0];
		const target = e.target as Element | null;
		if (e.touches.length !== 1 || !touch || !target) {
			drag = null;
			return;
		}
		const handle = target.closest("[data-sheet-drag]");
		const body = target.closest<HTMLElement>("[data-sheet-body]");
		if (!(handle || body) || (handle && target.closest(INTERACTIVE))) {
			drag = null;
			return;
		}
		drag = {
			body,
			lastT: e.timeStamp,
			lastY: touch.clientY,
			mode: handle ? "sheet" : "pending",
			speed: 0,
			startH: live().rest,
			startY: touch.clientY,
		};
		if (handle) {
			popup.style.transition = "none";
		}
	};

	const onMove = (e: TouchEvent) => {
		const touch = e.touches[0];
		if (!(drag && touch) || drag.mode === "native") {
			return;
		}
		if (drag.mode === "pending") {
			const dy = touch.clientY - drag.startY;
			if (Math.abs(dy) < SLOP) {
				return;
			}
			const atTop = (drag.body?.scrollTop ?? 0) <= 0;
			const { heights, stop, typing } = live();
			// Down from the list's top moves the sheet; so does up at half,
			// when there is a taller stop to go to. Otherwise the list scrolls.
			const canGrow = stop === "half" && !typing && heights.full > heights.half;
			if (!((dy > 0 && atTop) || (dy < 0 && canGrow))) {
				drag.mode = "native";
				return;
			}
			drag.mode = "sheet";
			drag.startY = touch.clientY;
			popup.style.transition = "none";
		}
		e.preventDefault();
		const dt = Math.max(1, e.timeStamp - drag.lastT);
		drag.speed = (touch.clientY - drag.lastY) / dt;
		drag.lastY = touch.clientY;
		drag.lastT = e.timeStamp;
		place(drag.startH - (touch.clientY - drag.startY));
	};

	const onEnd = (e: TouchEvent) => {
		const done = drag;
		drag = null;
		if (done?.mode !== "sheet") {
			return;
		}
		const speed = e.timeStamp - done.lastT > STILL_MS ? 0 : done.speed;
		const to = settleSheet(
			done.startH - (done.lastY - done.startY),
			speed,
			live().heights
		);
		popup.style.transition = "";
		if (to === "closed") {
			// Slide on down from where the finger let go.
			popup.style.transform = "translateY(calc(100% + var(--sheet-kb, 0px)))";
		} else {
			popup.style.transform = "";
			popup.style.height = px(live().heights[to]);
		}
		settle(to);
	};

	popup.addEventListener("touchstart", onStart, { passive: true });
	popup.addEventListener("touchmove", onMove, { passive: false });
	popup.addEventListener("touchend", onEnd);
	popup.addEventListener("touchcancel", onEnd);
	return () => {
		popup.removeEventListener("touchstart", onStart);
		popup.removeEventListener("touchmove", onMove);
		popup.removeEventListener("touchend", onEnd);
		popup.removeEventListener("touchcancel", onEnd);
	};
}

export function BottomSheet({
	open,
	onOpenChange,
	title,
	aside,
	children,
	className,
	finalFocus,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** The sheet's name, centred under the handle. */
	title: ReactNode;
	/** Shown after the title (a count). */
	aside?: ReactNode;
	/** A `SheetBody`, then optionally a `SheetFooter`. */
	children: ReactNode;
	className?: string;
	finalFocus?: DialogPrimitive.Popup.Props["finalFocus"];
}) {
	const viewport = useViewport(open);
	const [stop, setStop] = useState<SheetStop>("half");
	const typing = (viewport?.keyboard ?? 0) > KEYBOARD_MIN;
	const screen =
		viewport?.height ??
		(typeof window === "undefined" ? 0 : window.innerHeight);
	const heights = sheetHeights(screen);
	// With the keyboard up the sheet takes all the room that is left.
	const rest = typing ? sheetTypingHeight(screen) : heights[stop];
	const live = useRef<Live>({ heights, rest, stop, typing });
	live.current = { heights, rest, stop, typing };

	const close = useCallback(() => {
		setStop("half");
		onOpenChange(false);
	}, [onOpenChange]);
	const closeRef = useRef(close);
	closeRef.current = close;

	const popup = useRef<HTMLDivElement | null>(null);
	const detach = useRef<(() => void) | null>(null);
	const setPopup = useCallback((el: HTMLDivElement | null) => {
		detach.current?.();
		detach.current = null;
		popup.current = el;
		if (!el) {
			return;
		}
		el.style.height = px(live.current.rest);
		detach.current = attachGestures(
			el,
			() => live.current,
			(to) => {
				if (to === "closed") {
					closeRef.current();
					return;
				}
				if (live.current.typing && to === "half") {
					// Pulled down while typing: the keyboard goes first.
					(document.activeElement as HTMLElement | null)?.blur();
				}
				setStop(to);
			}
		);
	}, []);

	useLayoutEffect(() => {
		const el = popup.current;
		if (el && !el.style.transform) {
			el.style.height = px(rest);
		}
	}, [rest]);

	return (
		<DialogPrimitive.Root
			onOpenChange={(next) => (next ? onOpenChange(true) : close())}
			open={open}
		>
			<DialogPrimitive.Portal>
				<DialogPrimitive.Backdrop
					className="motion-backdrop fixed inset-0 isolate z-50 bg-black/40"
					data-slot="sheet-backdrop"
				/>
				<DialogPrimitive.Popup
					className={cn(
						"bottom-sheet fixed inset-x-0 z-50 mx-auto flex w-[calc(100%-2*var(--sheet-gap))] max-w-xl flex-col overflow-hidden rounded-(--sheet-radius) bg-popover text-popover-foreground shadow-[0_-12px_40px_-16px_rgb(0_0_0/0.35)] outline-none",
						className
					)}
					data-keyboard={typing ? "" : undefined}
					data-slot="bottom-sheet"
					data-stop={typing ? "full" : stop}
					finalFocus={finalFocus}
					ref={setPopup}
					style={{ "--sheet-kb": px(viewport?.keyboard ?? 0) } as CSSProperties}
				>
					<div
						className="relative flex min-h-11 shrink-0 cursor-grab touch-none select-none flex-col items-center px-12 pt-2 pb-2 active:cursor-grabbing"
						data-sheet-drag=""
					>
						<span
							aria-hidden="true"
							className="h-1 w-10 rounded-full bg-foreground/20"
						/>
						<DialogPrimitive.Title className="mt-3 flex items-baseline gap-1.5 font-semibold text-[15px]">
							{title}
							{aside}
						</DialogPrimitive.Title>
						<DialogPrimitive.Close className="sr-only">
							Close
						</DialogPrimitive.Close>
					</div>
					{children}
				</DialogPrimitive.Popup>
			</DialogPrimitive.Portal>
		</DialogPrimitive.Root>
	);
}
