"use client";

import type { SiteAlerts } from "@hype/contracts/admin";
import { cn } from "@hype/ui/lib/utils";
import { ChevronUpIcon, MegaphoneIcon, XIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { useCarousel } from "@/components/core/step-player/use-carousel";
import { LoadingPart, SKULLET_BLOCK } from "@/components/site/skullet";
import { focusMainContent } from "@/lib/a11y";
import type { Announcement } from "./site-announcements";
import {
	announcementTitle,
	dismissAnnouncement,
	GLOBAL_KEYS,
	HOME_KEYS,
	useSiteAlerts,
} from "./site-announcements";

/*
 * The cards and their carousel (site-alert-deck.tsx) are a separate chunk:
 * the site shell only draws the corner pill, and the card loads when the pill
 * is pointed at, focused or opened.
 */
const loadDeck = () => import("./site-alert-deck");
const preloadDeck = () => {
	loadDeck().catch(() => undefined);
};

/** Stands in for the card while its chunk loads (a first open, rarely seen). */
function DeckLoading() {
	return (
		<LoadingPart label="Opening the announcement" loading>
			<div className="h-40 w-full rounded-2xl" {...SKULLET_BLOCK} />
		</LoadingPart>
	);
}

/** Pages whose own controls fill the bottom of the window. */
const FULL_WINDOW = ["/chat", "/arcade/farm", "/arcade/fortune"] as const;

const AnnouncementDeck = dynamic(
	() => loadDeck().then((m) => m.AnnouncementDeck),
	{ loading: DeckLoading, ssr: false }
);

/**
 * Announcements on every page that has no right column for them, and on
 * narrow windows: a small pill in the bottom right corner (above the phone's
 * tab bar) that opens the card over the page. Nothing sits on top of the page
 * any more. Mounted once, in the site shell; on `/` it carries the home
 * announcement too. Pages that fill the window down to their own controls have
 * none (FULL_WINDOW): the pill would sit on chat's composer, the farm's toolbelt or Fort Fortune's SPIN button.
 * The right column's own slot is SiteAlertRail (site-alert-rail.tsx).
 */
export function SiteAlertFloat({ initial }: { initial?: SiteAlerts | null }) {
	const pathname = usePathname();
	const alerts = useSiteAlerts(
		pathname === "/" ? HOME_KEYS : GLOBAL_KEYS,
		initial
	);
	const [open, setOpen] = useState(false);
	// The card here was opened to be read: it does not move on by itself.
	const deck = useCarousel(alerts.length, { autoPlay: false });
	const toggle = useRef<HTMLButtonElement>(null);
	const cardId = useId();
	const current = alerts[deck.at];

	useEffect(() => {
		if (!open) {
			return;
		}
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				setOpen(false);
				toggle.current?.focus();
			}
		};
		document.addEventListener("keydown", onKey);
		return () => document.removeEventListener("keydown", onKey);
	}, [open]);

	if (!current || FULL_WINDOW.some((path) => pathname.startsWith(path))) {
		return null;
	}
	const dismiss = (item: Announcement) => {
		const last = alerts.length === 1;
		dismissAnnouncement(item);
		deck.setStep(0);
		if (last) {
			setOpen(false);
			focusMainContent();
		} else {
			toggle.current?.focus();
		}
	};
	return (
		<div
			className="pointer-events-none fixed right-3 bottom-[calc(6.75rem+env(safe-area-inset-bottom))] z-30 flex max-w-[calc(100vw-1.5rem)] flex-col items-end gap-2 md:right-[max(1rem,var(--rail-pad))] md:bottom-4 xl:group-has-data-announcement-rail/shell:hidden print:hidden"
			data-announcement-float
		>
			{open ? (
				<div
					className="fade-in slide-in-from-bottom-2 animate-in pointer-events-auto max-h-[min(70svh,34rem)] w-80 max-w-full overflow-y-auto overscroll-contain rounded-2xl shadow-[0_18px_50px_-12px_rgb(0_0_0/0.45)] duration-200"
					id={cardId}
				>
					<AnnouncementDeck alerts={alerts} deck={deck} onDismiss={dismiss} />
				</div>
			) : null}
			<div className="bg-foreground text-background pointer-events-auto flex h-10 max-w-full items-center rounded-full px-1 shadow-[0_8px_24px_-8px_rgb(0_0_0/0.5)]">
				<button
					aria-controls={open ? cardId : undefined}
					aria-expanded={open}
					className="hover:bg-background/15 focus-visible:ring-background flex h-8 min-w-0 items-center gap-2 rounded-full pr-2 pl-2.5 text-sm font-bold transition-colors outline-none focus-visible:ring-2"
					onClick={() => setOpen((value) => !value)}
					onFocus={preloadDeck}
					onPointerEnter={preloadDeck}
					ref={toggle}
					type="button"
				>
					<MegaphoneIcon aria-hidden="true" className="size-4 shrink-0" />
					<span className="sr-only">Announcement: </span>
					<span className="max-w-44 truncate">
						{announcementTitle(current)}
					</span>
					{alerts.length > 1 ? (
						<span className="bg-background/20 shrink-0 rounded-full px-1.5 text-xs">
							<span aria-hidden="true">+{alerts.length - 1}</span>
							<span className="sr-only">and {alerts.length - 1} more</span>
						</span>
					) : null}
					<ChevronUpIcon
						aria-hidden="true"
						className={cn(
							"size-4 shrink-0 transition-transform",
							open && "rotate-180"
						)}
					/>
				</button>
				{open ? null : (
					<button
						aria-label={`Dismiss announcement: ${announcementTitle(current)}`}
						className="hover:bg-background/15 focus-visible:ring-background grid size-8 shrink-0 place-items-center rounded-full transition-colors outline-none focus-visible:ring-2"
						onClick={() => dismiss(current)}
						type="button"
					>
						<XIcon aria-hidden="true" className="size-4" />
					</button>
				)}
			</div>
		</div>
	);
}
