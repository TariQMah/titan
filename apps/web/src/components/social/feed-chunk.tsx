"use client";

import dynamic from "next/dynamic";
import { LoadingPart, SKULLET_BLOCK } from "@/components/site/skullet";

/** The feed's place while its chunk downloads (a client-side visit). */
function FeedLoading() {
	return (
		<LoadingPart label="Loading the feed" loading>
			<div className="h-96 rounded-md" {...SKULLET_BLOCK} />
		</LoadingPart>
	);
}

/**
 * ActivityFeed (./feed) as a chunk of its own, for a page where the feed is
 * one of the things it may show: `/` (the landing page when signed out) and a
 * profile (the Activity tab of eight). It still renders on the server, and the
 * chunk is preloaded with the page when the feed is on it.
 */
export const ActivityFeedChunk = dynamic(
	() => import("./feed").then((m) => m.ActivityFeed),
	{ loading: FeedLoading }
);
