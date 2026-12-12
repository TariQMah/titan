import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { LookPreviewChunk } from "./look-preview-chunk";

export const metadata: Metadata = {
	robots: { follow: false, index: false },
	title: "Look preview",
};

/**
 * Dev only: the profile look in Loadout and the backpack's Cosmetics, from
 * sample data (no API call). Used for screenshots and design review.
 * Production answers 404.
 */
export default function LookPreviewPage() {
	if (process.env.NODE_ENV === "production") {
		notFound();
	}
	return <LookPreviewChunk />;
}
