import type { ChatAuthor, ChatBadge } from "@hype/contracts/chat";
import {
	Avatar,
	AvatarFallback,
	AvatarImage,
} from "@hype/ui/components/avatar";
import { cn } from "cn";
import type { CSSProperties } from "react";
import { toast } from "sonner";

import { shownImage } from "../lib/images";
import { call, errorMessage } from "../lib/tauri";
import { classLook } from "../lib/web-assets";

// The author pieces of the website's chat (apps/web/src/components/chat/
// author.tsx) for the launcher: the avatar with the class silhouette when a
// player has no picture and the Santa hat in December, the name in the
// player's colour linking to their profile on titan.tf, and the role badge.

const BADGE_LABEL: Record<Exclude<ChatBadge, null>, string> = {
	admin: "Admin",
	mod: "Mod",
	plus: "Titan+",
	root: "Chief Admin",
};

/** The website's Christmas decor runs through December. */
const isChristmas = () => new Date().getMonth() === 11;

/** A Santa hat worn by a round avatar (the website's seasonal/santa-hat.tsx). */
function SantaHat() {
	if (!isChristmas()) {
		return null;
	}
	return (
		<svg
			aria-hidden="true"
			className="pointer-events-none absolute inset-0 z-10 size-full overflow-visible drop-shadow-[0_1px_1px_rgb(0_0_0/0.3)]"
			fill="none"
			viewBox="0 0 100 100"
			xmlns="http://www.w3.org/2000/svg"
		>
			<g transform="rotate(-20 50 50)">
				<g transform="translate(50 14) scale(0.92 1)">
					<path
						d="M29 1.6C29-17 22-34 4-41C-12-47-34-42.5-44-30.6C-47-27-46-23-42-23C-34-30.6-24-32-22-25.5C-27-19-29-8.5-29 1.6A45 45 0 0 1 29 1.6Z"
						fill="rgb(220 38 38)"
					/>
					<circle cx="-45.5" cy="-25.5" fill="rgb(244 244 245)" r="7.5" />
				</g>
				<path
					d="M22.3 14.5A45 45 0 0 1 77.7 14.5"
					stroke="rgb(244 244 245)"
					strokeLinecap="round"
					strokeWidth="12"
				/>
			</g>
		</svg>
	);
}

export function AuthorAvatar({
	author,
	className,
}: {
	author: Pick<ChatAuthor, "avatar" | "name">;
	className?: string;
}) {
	const avatar = shownImage(author.avatar);
	const look = classLook(author.name);
	return (
		<Avatar className={className}>
			{avatar ? (
				<AvatarImage alt="" referrerPolicy="no-referrer" src={avatar} />
			) : null}
			<AvatarFallback className="overflow-hidden" style={look.style}>
				{look.href ? (
					<svg aria-hidden="true" className="block size-full" focusable="false">
						<use href={look.href} />
					</svg>
				) : null}
			</AvatarFallback>
			<SantaHat />
		</Avatar>
	);
}

/** Staff / Titan+ badge (Chief Admin > Admin > Mod > Titan+). */
export function RoleBadge({ badge }: { badge: ChatBadge }) {
	if (!badge) {
		return null;
	}
	return (
		<span
			className={cn(
				"inline-flex h-4 items-center rounded-sm px-1 text-[10px] font-medium tracking-wide uppercase",
				badge === "plus"
					? "bg-tint-strong text-muted-foreground"
					: "bg-foreground text-background"
			)}
		>
			{BADGE_LABEL[badge]}
		</span>
	);
}

/** Opens a player's profile on titan.tf in the browser. */
export function openProfile(steamId: string) {
	call("open_site", { path: `/u/${steamId}` }).catch((error: unknown) =>
		toast.error(`Couldn't open the profile: ${errorMessage(error)}`)
	);
}

/** The player's name in their site colour; opens their profile. */
export function AuthorName({
	author,
	className,
}: {
	author: ChatAuthor;
	className?: string;
}) {
	return (
		<button
			className={cn(
				"ln-name focus-visible:ring-ring rounded-sm font-medium outline-none hover:underline focus-visible:ring-2",
				className
			)}
			onClick={() => openProfile(author.steamId)}
			style={
				author.nameColor
					? ({ "--name": `#${author.nameColor}` } as CSSProperties)
					: undefined
			}
			title={`${author.name}'s profile on titan.tf`}
			type="button"
		>
			{author.name}
		</button>
	);
}
