"use client";

// The menu of the "…" button in a profile header (profile-more-menu.tsx), a
// chunk of its own: the links that used to sit in the sidebar's status card
// and Featured Items card, plus copying the profile link. It mounts open.
import { Button } from "@hype/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import {
	BackpackIcon,
	EllipsisIcon,
	LibraryIcon,
	LinkIcon,
	PlugIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { SteamIcon } from "@/components/site/steam-sign-in-button";
import { toast } from "@/lib/toast";

import { steamProfileUrl } from "./profile-links";

export function ProfileMorePopup({
	name,
	serverIp,
	steamId,
}: {
	name: string;
	/** The game the player is in (or was last in); empty when unknown. */
	serverIp: string;
	steamId: string;
}) {
	const copyLink = async () => {
		try {
			await navigator.clipboard.writeText(
				`${window.location.origin}/u/${steamId}`
			);
			toast.success("Link copied");
		} catch {
			toast.error("Could not copy the link");
		}
	};
	return (
		<DropdownMenu defaultOpen>
			<DropdownMenuTrigger
				render={
					<Button
						aria-label={`More for ${name}`}
						size="icon-sm"
						variant="outline"
					/>
				}
			>
				<EllipsisIcon />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-52">
				<DropdownMenuItem onClick={copyLink}>
					<LinkIcon /> Copy profile link
				</DropdownMenuItem>
				<DropdownMenuItem
					render={
						<a
							href={steamProfileUrl(steamId)}
							rel="noopener noreferrer"
							target="_blank"
						/>
					}
				>
					<SteamIcon className="size-4" /> Steam profile
				</DropdownMenuItem>
				{serverIp ? (
					<DropdownMenuItem render={<a href={`steam://connect/${serverIp}`} />}>
						<PlugIcon /> Join {name}'s game
					</DropdownMenuItem>
				) : null}
				<DropdownMenuItem
					render={<Link href={`/inventory/${steamId}` as Route} />}
				>
					<BackpackIcon /> Inventory
				</DropdownMenuItem>
				<DropdownMenuItem
					render={<Link href={`/collection/${steamId}` as Route} />}
				>
					<LibraryIcon /> Collection
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
