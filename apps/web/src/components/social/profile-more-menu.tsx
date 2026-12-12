"use client";

// The "…" button beside Follow and Message in a profile header. Its menu
// (profile-more-popup.tsx) and the menu code under it are a chunk of their
// own, loaded on the first press (LazyMenu): a profile page that nobody opens
// the menu on never downloads them.
import { Button } from "@hype/ui/components/button";
import { EllipsisIcon } from "lucide-react";
import { lazy } from "react";

import { preloadChunk } from "@/components/core/lazy-dialog";
import { LazyMenu } from "@/components/core/lazy-menu";

const loadPopup = () => import("./profile-more-popup");
const ProfileMorePopup = lazy(() =>
	loadPopup().then((m) => ({ default: m.ProfileMorePopup }))
);
const preloadPopup = preloadChunk(loadPopup);

export function ProfileMoreMenu({
	name,
	serverIp,
	steamId,
}: {
	name: string;
	/** The game the player is in (or was last in); empty when unknown. */
	serverIp: string;
	steamId: string;
}) {
	return (
		<LazyMenu
			popup={
				<ProfileMorePopup name={name} serverIp={serverIp} steamId={steamId} />
			}
			preload={preloadPopup}
			trigger={
				<Button
					aria-label={`More for ${name}`}
					size="icon-sm"
					variant="outline"
				>
					<EllipsisIcon />
				</Button>
			}
		/>
	);
}
