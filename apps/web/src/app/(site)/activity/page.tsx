import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ActivityFeed } from "@/components/social/feed";
import { Timeline } from "@/components/social/timeline";
import { getMe } from "@/lib/session";

export const metadata: Metadata = {
	description: "Posts, events and announcements from the community.",
	title: "Home",
};

/**
 * The feed is Home. Signed in, `/` already shows it, so this sends you there.
 * Signed out, `/` is the landing page, so the feed stays reachable here (the
 * landing's "See what people post" link, old /posts links, the RSS page).
 */
export default async function ActivityPage() {
	if (await getMe()) {
		redirect("/");
	}
	return <Timeline Feed={ActivityFeed} variant="activity" />;
}
