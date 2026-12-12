import type {
	ChatAuthor,
	ChatMessage,
	ChatPresence,
} from "@hype/contracts/chat";
import {
	Avatar,
	AvatarFallback,
	AvatarImage,
} from "@hype/ui/components/avatar";
import { cn } from "cn";
import type { CSSProperties } from "react";

import type { BubblePosition, MessageGroup } from "../lib/chat";
import { bubblePosition, messageParts, originText } from "../lib/chat";
import type { FailedMessage } from "../lib/chat-store";
import { shownImage } from "../lib/images";

// The thread's pieces, shaped like the website's chat
// (apps/web/src/components/chat/message-bubbles.tsx). The web components
// need Next and the site's flair, so the launcher has its own copies of their
// classes. Others' bubbles sit on --card, the player's own on --brand
// (Designer 2's launcher spec, section 4); times show on hover.

const BADGES: Record<string, string> = {
	admin: "Admin",
	mod: "Mod",
	plus: "Titan+",
	root: "Chief Admin",
};
const timeOf = (iso: string) =>
	new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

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

export function AuthorAvatar({
	author,
	className,
}: {
	author: Pick<ChatAuthor, "avatar" | "name">;
	className?: string;
}) {
	const avatar = shownImage(author.avatar);
	return (
		<Avatar className={className}>
			{avatar ? (
				<AvatarImage alt="" referrerPolicy="no-referrer" src={avatar} />
			) : null}
			<AvatarFallback className="text-[11px]">
				{author.name.slice(0, 2).toUpperCase()}
			</AvatarFallback>
		</Avatar>
	);
}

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
	const badge = author.badge ? BADGES[author.badge] : null;
	return (
		<div className="mb-0.5 flex flex-wrap items-center gap-1.5 px-1 text-xs">
			<span
				className="ln-name font-semibold"
				style={
					author.nameColor
						? ({ "--name": `#${author.nameColor}` } as CSSProperties)
						: undefined
				}
			>
				{author.name}
			</span>
			<span className="text-muted-foreground font-semibold tabular-nums">
				Lv {author.level}
			</span>
			{badge ? (
				<span
					className={cn(
						"inline-flex h-4 items-center rounded-sm px-1 text-[10px] font-medium tracking-wide uppercase",
						author.badge === "plus"
							? "bg-tint-strong text-muted-foreground"
							: "bg-foreground text-background"
					)}
				>
					{badge}
				</span>
			) : null}
			{origin ? (
				<span className="bg-tint text-muted-foreground rounded-full px-2 py-0.5">
					{origin}
				</span>
			) : null}
		</div>
	);
}

/** One bubble; its time shows beside it on hover. */
function Bubble({
	emotes,
	item,
	own,
	position,
	who,
}: {
	emotes: Record<string, string>;
	item: Pick<ChatMessage, "createdAt" | "message">;
	own: boolean;
	position: BubblePosition;
	who: string;
}) {
	return (
		<div
			className={cn(
				"group/msg flex max-w-full items-center gap-2",
				own && "flex-row-reverse"
			)}
		>
			<p
				className={cn(
					"selectable min-w-0 rounded-[20px] px-3.5 py-2 text-[15px] leading-snug break-words whitespace-pre-wrap",
					CORNERS[own ? "own" : "other"][position],
					own ? "bg-brand text-brand-foreground" : "bg-card"
				)}
				title={new Date(item.createdAt).toLocaleString()}
			>
				<span className="sr-only">{who}: </span>
				<MessageText emotes={emotes} text={item.message} />
			</p>
			<time
				aria-hidden="true"
				className="text-muted-foreground shrink-0 text-[11px] tabular-nums opacity-0 transition-opacity group-hover/msg:opacity-100"
				dateTime={item.createdAt}
			>
				{timeOf(item.createdAt)}
			</time>
		</div>
	);
}

/**
 * One author's run of messages as the website's bubbles: the player's own on
 * the right in the brand fill, others on the left in a quiet fill with their
 * avatar beside the last bubble and their name, level and role above the
 * first.
 */
export function MessageBubbles({
	emotes,
	group,
	showServer,
}: {
	emotes: Record<string, string>;
	group: MessageGroup;
	showServer: boolean;
}) {
	const { author, items, own } = group;
	const [first] = items;
	if (!first) {
		return null;
	}
	return (
		<li className="flex w-full items-end gap-2">
			{own ? null : (
				<span aria-hidden="true" className="shrink-0">
					<AuthorAvatar author={author} className="size-8" />
				</span>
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
					<Bubble
						emotes={emotes}
						item={item}
						key={item.id}
						own={own}
						position={bubblePosition(i, items.length)}
						who={own ? "You" : author.name}
					/>
				))}
			</div>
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
