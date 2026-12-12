"use client";

import dynamic from "next/dynamic";

/**
 * The board as a chunk of its own. The page is dev only and production
 * answers 404 before drawing it, so production does not list the board
 * (loadout, flair settings, backpack) in the route's first-load scripts.
 */
export const LookPreviewChunk = dynamic(() =>
	import("./look-preview-board").then((m) => m.LookPreviewBoard)
);
