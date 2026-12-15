// The one Titan+ support line players see on the site, in Titan Desktop and in
// game (titan-server plugin keeps the same words). titan.tf is paid for by
// Titan+ subscriptions, not donations; subscribers get the thank-you instead.

export const PLUS_SUPPORT = {
	/** Where the call to action goes (site path). */
	href: "/plus",
	/** Linked words, then `rest` finishes the sentence. */
	cta: "Get Titan+",
	lead: "titan.tf runs on Titan+ subscriptions, not donations.",
	rest: "to keep the servers running.",
	/** Shown instead of the upsell to an active Titan+ subscriber. */
	thanks: "Thanks for keeping titan.tf running with Titan+.",
} as const;

/** The whole upsell as plain text (metadata, tooltips, tests). */
export const PLUS_SUPPORT_TEXT = `${PLUS_SUPPORT.lead} ${PLUS_SUPPORT.cta} ${PLUS_SUPPORT.rest}`;

/** Active Titan+ from a `plusUntil` date string (lifetime is a far date). */
export function hasActivePlus(
	plusUntil: string | null | undefined,
	now = Date.now()
): boolean {
	if (typeof plusUntil !== "string") {
		return false;
	}
	const until = new Date(plusUntil).getTime();
	return Number.isFinite(until) && until > now;
}
