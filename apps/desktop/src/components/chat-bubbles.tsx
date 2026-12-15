import type {
	ChatAuthor,
	ChatMessage,
	ChatPresence,
} from "@hype/contracts/chat";
import { Button } from "@hype/ui/components/button";
import { cn } from "cn";
import { Trash2Icon } from "lucide-react";
import { useEffect, useState } from "react";

import type { BubblePosition, MessageGroup } from "../lib/chat";
import { bubblePosition, messageParts, originText } from "../lib/chat";
import type { FailedMessage } from "../lib/chat-store";
import {
	AuthorAvatar,
	AuthorName,
	openProfile,
	RoleBadge,
} from "./chat-author";
import { LevelChip } from "./level-chip";

// The thread's pieces, shaped like the website's chat
// (apps/web/src/components/chat/message-bubbles.tsx): others' bubbles on
// --tint-strong, the player's own on --brand, the relative time of the last
// message under each group (the full date on hover), staff delete on hover.

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
	["year", 31_536_000],
	["month", 2_592_000],
	["week", 604_800],
	["day", 86_400],
	["hour", 3600],
	["minute", 60],
	["second", 1],
];
const DATE_TIME = new Intl.DateTimeFormat("en-US", {
	day: "numeric",
	hour: "numeric",
	minute: "2-digit",
	month: "short",
	year: "numeric",
});

/** "3 minutes ago", as the website's RelativeTime prints it. */
function timeAgo(iso: string): string {
	const at = Date.parse(iso);
	if (Number.isNaN(at)) {
		return "";
	}
	const seconds = (at - Date.now()) / 1000;
	for (const [unit, size] of UNITS) {
		if (Math.abs(seconds) >= size || unit === "second") {
			return rtf.format(Math.round(seconds / size), unit);
		}
	}
	return "";
}

const fullDate = (iso: string) => {
	const at = Date.parse(iso);
	return Number.isNaN(at) ? "" : DATE_TIME.format(at);
};

/** A relative time, refreshed every 30 s; the full date on hover. */
function RelativeTime({ date }: { date: string }) {
	const [label, setLabel] = useState(() => timeAgo(date));
	useEffect(() => {
		const update = () => setLabel(timeAgo(date));
		update();
		const timer = setInterval(update, 30_000);
		return () => clearInterval(timer);
	}, [date]);
	return (
		<time
			className="text-muted-foreground text-xs"
			dateTime={date}
			title={fullDate(date)}
		>
			{label}
		</time>
	);
}

/**
 * Rounded 20 px; inside a group the corners on the avatar's side (left for
 * others, right for the player) tighten where bubbles meet.
 */
const CORNERS: Record<"own" | "other", Record<BubblePosition, string>> = {
	other: {
		first: "rounded-bl-md",
		last: "rounded-tl-md",
		middle: "rounded-l-md",
		single: "",
	},
	own: {
		first: "rounded-br-md",
		last: "rounded-tr-md",
		middle: "rounded-r-md",
		single: "",
	},
};

function MessageText({
	emotes,
	text,
}: {
	emotes: Record<string, string>;
	text: string;
}) {
	return messageParts(text, emotes).map((part, i) =>
		"emote" in part ? (
			// biome-ignore lint/performance/noImgElement: a Vite app, no next/image; emotes from titan media only (lib/images.ts)
			<img
				alt={part.text}
				className="mx-px inline-block size-5 align-text-bottom"
				height={20}
				// biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed string
				key={i}
				referrerPolicy="no-referrer"
				src={part.emote}
				title={part.text}
				width={20}
			/>
		) : (
			// biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed string
			<span key={i}>{part.text}</span>
		)
	);
}

function NameRow({
	author,
	first,
	showServer,
}: {
	author: ChatAuthor;
	first: ChatMessage;
	showServer: boolean;
}) {
	const origin = originText(first, showServer);
	return (
		<div className="mb-0.5 flex flex-wrap items-center gap-1.5 px-1 text-xs">
			<AuthorName author={author} className="font-semibold" />
			<LevelChip level={author.level} />
			<RoleBadge badge={author.badge} />
			{origin ? (
				<span className="bg-tint text-muted-foreground rounded-full px-2 py-0.5">
					{origin}
				</span>
			) : null}
		</div>
	);
}

/**
 * One author's run of messages as the website's bubbles: the player's own on
 * the right in the brand fill, others on the left in a quiet fill with their
 * avatar beside the last bubble and their name, level and role above the
 * first. The time of the last message sits under the group. Staff see a
 * delete button beside each bubble on hover.
 */
export function MessageBubbles({
	canModerate,
	emotes,
	group,
	onDelete,
	showServer,
}: {
	canModerate: boolean;
	emotes: Record<string, string>;
	group: MessageGroup;
	onDelete: (id: string) => void;
	showServer: boolean;
}) {
	const { author, items, own } = group;
	const [first] = items;
	const last = items.at(-1);
	if (!(first && last)) {
		return null;
	}
	return (
		<li className={cn("flex flex-col", own ? "items-end" : "items-start")}>
			<div className="flex w-full items-end gap-2">
				{own ? null : (
					// Decorative (the name opens the profile too): out of the Tab
					// order and the log's spoken text, a click still opens it.
					<button
						aria-hidden="true"
						className="shrink-0 rounded-full"
						onClick={() => openProfile(author.steamId)}
						tabIndex={-1}
						type="button"
					>
						<AuthorAvatar author={author} />
					</button>
				)}
				<div
					className={cn(
						"flex max-w-[75%] min-w-0 flex-col gap-0.5",
						own ? "ml-auto items-end" : "items-start"
					)}
				>
					{own || group.sameAuthorAbove ? null : (
						<NameRow author={author} first={first} showServer={showServer} />
					)}
					{items.map((item, i) => (
						<div
							className={cn(
								"group/msg flex max-w-full items-center gap-1",
								own && "flex-row-reverse"
							)}
							key={item.id}
						>
							<p
								className={cn(
									"selectable min-w-0 rounded-[20px] px-3.5 py-2 text-[15px] leading-snug break-words whitespace-pre-wrap",
									CORNERS[own ? "own" : "other"][
										bubblePosition(i, items.length)
									],
									own ? "bg-brand text-brand-foreground" : "bg-tint-strong"
								)}
								title={fullDate(item.createdAt)}
							>
								<span className="sr-only">{own ? "You" : author.name}: </span>
								<MessageText emotes={emotes} text={item.message} />
							</p>
							{canModerate ? (
								<Button
									aria-label="Delete message"
									className="text-muted-foreground shrink-0 rounded-full opacity-0 group-hover/msg:opacity-100 focus-visible:opacity-100"
									onClick={() => onDelete(item.id)}
									size="icon-xs"
									variant="ghost"
								>
									<Trash2Icon />
								</Button>
							) : null}
						</div>
					))}
				</div>
			</div>
			<span aria-hidden="true" className={cn("mt-1 px-1", own ? "" : "pl-10")}>
				<RelativeTime date={last.createdAt} />
			</span>
		</li>
	);
}

export function FailedBubble({
	failed,
	onRetry,
	retrying,
}: {
	failed: FailedMessage;
	onRetry: () => void;
	retrying: boolean;
}) {
	return (
		<li className="flex flex-col items-end gap-1">
			<p
				className="selectable bg-brand text-brand-foreground max-w-[75%] min-w-0 rounded-[20px] px-3.5 py-2 text-[15px] leading-snug break-words whitespace-pre-wrap opacity-50"
				title="Not sent"
			>
				<span className="sr-only">You (not sent): </span>
				{failed.message}
			</p>
			{retrying ? (
				<p className="text-muted-foreground px-1 text-xs" role="status">
					Sending…
				</p>
			) : (
				<p className="flex items-center gap-1 px-1 text-xs">
					<span aria-hidden="true" className="text-destructive/80">
						Not sent.
					</span>
					<button
						aria-label="Not sent. Retry"
						className="text-destructive focus-visible:ring-ring rounded-sm px-0.5 font-semibold underline-offset-2 outline-none hover:underline focus-visible:ring-2"
						onClick={onRetry}
						type="button"
					>
						Retry
					</button>
				</p>
			)}
		</li>
	);
}

/** "Name joined Server.": a join or leave line, as on the website. */
export function PresenceLine({ item }: { item: ChatPresence }) {
	const verb = item.kind === "join" ? "joined" : "left";
	return (
		<li className="text-muted-foreground flex items-center justify-center gap-1.5 text-center text-xs">
			<span aria-hidden="true">
				<AuthorAvatar author={item.author} className="size-4" />
			</span>
			{item.author.name} {verb}
			{item.serverName ? ` ${item.serverName}` : ""}.
		</li>
	);
}

/** Where the unread messages start: a thin centred label, no rule. */
export function NewMessagesMarker() {
	return (
		<li className="bg-brand/15 text-brand-text mx-auto w-fit rounded-full px-3 py-0.5 text-xs font-semibold">
			New messages
		</li>
	);
}
