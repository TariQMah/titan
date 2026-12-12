import type { Metadata } from "next";

import type { HomeResponse } from "@/components/core/types";
import { Landing } from "@/components/landing/landing";
import type { LandingReads } from "@/components/landing/landing-reads";
import type { BrowserResponse } from "@/components/servers/types";
import { ActivityFeedChunk } from "@/components/social/feed-chunk";
import { Timeline } from "@/components/social/timeline";
import { apiGet, apiGetOrNull } from "@/lib/api";
import { getFeatureSwitches } from "@/lib/feature-switches";
import { getMe } from "@/lib/session";

export const metadata: Metadata = { title: { absolute: "titan.tf" } };

/** The landing's API reads (components/landing/landing-reads.ts). */
const LANDING_READS: LandingReads = {
	home: () => apiGetOrNull<HomeResponse>("/api/core/home"),
	servers: () => apiGet<BrowserResponse>("/api/servers"),
	switches: getFeatureSwitches,
};

/** Home: the timeline when signed in, the landing page for everyone else. */
export default async function HomePage() {
	const me = await getMe();
	return me ? (
		<Timeline Feed={ActivityFeedChunk} variant="home" />
	) : (
		<Landing reads={LANDING_READS} />
	);
}
