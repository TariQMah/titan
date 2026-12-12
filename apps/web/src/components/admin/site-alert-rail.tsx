"use client";

import dynamic from "next/dynamic";
import { useCarousel } from "@/components/core/step-player/use-carousel";
import { LoadingPart, SKULLET_BLOCK } from "@/components/site/skullet";
import { focusMainContent } from "@/lib/a11y";
import {
	dismissAnnouncement,
	GLOBAL_KEYS,
	HOME_KEYS,
	useSiteAlerts,
} from "./site-announcements";

/*
 * The cards and their carousel (site-alert-deck.tsx) are a chunk of their
 * own, as in site-alert-float.tsx: the column is only on wide screens, and
 * most visits have nothing up. The rail loads it once there is a card.
 */

/** Stands in for the card while its chunk loads. */
function DeckLoading() {
	return (
		<LoadingPart label="Loading the announcement" loading>
			<div className="h-40 w-full rounded-2xl" {...SKULLET_BLOCK} />
		</LoadingPart>
	);
}

const AnnouncementDeck = dynamic(
	() => import("./site-alert-deck").then((m) => m.AnnouncementDeck),
	{ loading: DeckLoading, ssr: false }
);

/**
 * Announcements at the top of a page's right column: one card, a carousel when
 * more than one is up (site-wide, home, the Renown card). While the column is on
 * screen (from `xl`) the floating corner card stays away: the shell hides it
 * on `data-announcement-rail`.
 */
export function SiteAlertRail({
	home = false,
	className,
}: {
	/** Also show the home page's own announcement. */
	home?: boolean;
	className?: string;
}) {
	const alerts = useSiteAlerts(home ? HOME_KEYS : GLOBAL_KEYS);
	const deck = useCarousel(alerts.length);
	if (alerts.length === 0) {
		return null;
	}
	return (
		<div className={className} data-announcement-rail>
			<AnnouncementDeck
				alerts={alerts}
				deck={deck}
				onDismiss={(item) => {
					dismissAnnouncement(item);
					deck.setStep(0);
					// The Dismiss button unmounts with the card: hand focus to the
					// page content instead of letting it fall back to <body>.
					focusMainContent();
				}}
			/>
		</div>
	);
}
