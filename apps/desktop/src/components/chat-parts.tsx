import type {
	ChatAuthor,
	ChatChannel,
	ChatMessage,
} from "@hype/contracts/chat";
import {
	Avatar,
	AvatarFallback,
	AvatarImage,
} from "@hype/ui/components/avatar";
import { Button } from "@hype/ui/components/button";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@hype/ui/components/popover";
import { cn } from "cn";
import { ArrowUpIcon, GlobeIcon, ServerIcon, UsersIcon } from "lucide-react";
import type { CSSProperties, KeyboardEvent } from "react";
import { useRef, useState } from "react";

import type { BubblePosition, MessageGroup } from "../lib/chat";
import {
	bubblePosition,
	CHAT_MAX,
	messageParts,
	originText,
	uuidV4,
} from "../lib/chat";
import { formatNumber } from "../lib/format";
import { shownImage } from "../lib/images";
import { keys, useCommand } from "../lib/queries";

// The Chat page's pieces, shaped like the website's chat
// (apps/web/src/components/chat: message-bubbles, composer, channel-avatar,
// channel-header-actions). The web components need Next and the site's flair,
// so the launcher has its own copies of their classes.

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

function AuthorAvatar({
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
					own ? "bg-brand text-brand-foreground" : "bg-tint-strong"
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
				{own ? null : (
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

/** A message that didn't go out: kept, faded, with a way to send it again. */
export interface FailedMessage {
	/** The Idempotency-Key it was sent with, reused by Retry. */
	key: string;
	message: string;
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
			<button
				className="text-destructive px-1 text-xs font-medium hover:underline disabled:opacity-50"
				disabled={retrying}
				onClick={onRetry}
				type="button"
			>
				{retrying ? "Sending…" : "Not sent. Retry"}
			</button>
		</li>
	);
}

/** A channel's round avatar: the globe on the brand fill, a server on a tint. */
export function ChannelAvatar({
	channel,
	className,
}: {
	channel: Pick<ChatChannel, "kind">;
	className?: string;
}) {
	const global = channel.kind === "global";
	const Icon = global ? GlobeIcon : ServerIcon;
	return (
		<span
			aria-hidden="true"
			className={cn(
				"grid size-9 shrink-0 place-items-center rounded-full",
				global ? "bg-brand text-brand-foreground" : "bg-tint-strong",
				className
			)}
		>
			<Icon className="size-[18px]" />
		</span>
	);
}

/** The header's online count; opens the list of who is in the channel. */
export function ChannelPlayersButton({ players }: { players: ChatAuthor[] }) {
	return (
		<Popover>
			<PopoverTrigger
				render={
					<Button
						aria-label={`Players in this channel: ${players.length}`}
						className="text-foreground h-9 gap-1.5 rounded-full px-3 tabular-nums"
						variant="ghost"
					/>
				}
			>
				<UsersIcon aria-hidden="true" />
				{formatNumber(players.length)}
			</PopoverTrigger>
			<PopoverContent align="end" className="w-72 rounded-xl p-3">
				<p className="text-sm font-bold">In this channel</p>
				{players.length === 0 ? (
					<p className="text-muted-foreground text-sm">
						Nobody is playing here right now.
					</p>
				) : (
					<ul className="-mx-1 max-h-72 space-y-0.5 overflow-y-auto">
						{players.map((player) => (
							<li
								className="flex items-center gap-2.5 rounded-lg px-1 py-1"
								key={player.steamId}
							>
								<span aria-hidden="true">
									<AuthorAvatar author={player} className="size-6" />
								</span>
								<span className="min-w-0 truncate text-sm font-medium">
									{player.name}
								</span>
							</li>
						))}
					</ul>
				)}
			</PopoverContent>
		</Popover>
	);
}

export function Composer({
	channel,
	onFailed,
	onSent,
}: {
	channel: string;
	onFailed: (failed: FailedMessage) => void;
	onSent: (sent: { emotes: Record<string, string>; item: ChatMessage }) => void;
}) {
	const [text, setText] = useState("");
	// One key per message, kept while retrying it: a resend after a lost
	// answer is not posted twice.
	const key = useRef(uuidV4());
	const send = useCommand("chat_send", [keys.chatChannels]);
	const trimmed = text.trim();
	const tooLong = text.length > CHAT_MAX;
	const submit = () => {
		if (!trimmed || tooLong || send.isPending) {
			return;
		}
		const sending = { key: key.current, message: trimmed };
		// Sent or not, the line leaves the box: a failed one stays in the
		// thread (faded, with Retry and its own key).
		const clear = () => {
			key.current = uuidV4();
			setText("");
		};
		send.mutate(
			{ channel, key: sending.key, message: sending.message },
			{
				onError: () => {
					clear();
					onFailed(sending);
				},
				onSuccess: (sent) => {
					clear();
					onSent(sent);
				},
			}
		);
	};
	const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
		if (
			event.key === "Enter" &&
			!event.shiftKey &&
			!event.nativeEvent.isComposing
		) {
			event.preventDefault();
			submit();
		}
	};
	return (
		<form
			className="flex items-end gap-2 px-4 pt-2 pb-4"
			onSubmit={(event) => {
				event.preventDefault();
				submit();
			}}
		>
			<div className="bg-input focus-within:ring-ring flex min-w-0 flex-1 items-end rounded-[22px] transition-shadow focus-within:ring-2">
				<textarea
					aria-invalid={tooLong || undefined}
					aria-label="Message"
					className="placeholder:text-muted-foreground field-sizing-content max-h-[8.5rem] min-h-10 min-w-0 flex-1 resize-none bg-transparent px-4 py-2 text-[15px] leading-6 outline-none"
					onChange={(event) => {
						setText(event.target.value);
						key.current = uuidV4();
					}}
					onKeyDown={onKeyDown}
					placeholder="Message"
					rows={1}
					value={text}
				/>
				{text.length > CHAT_MAX - 100 ? (
					<span
						aria-live="polite"
						className={cn(
							"shrink-0 self-center text-[11px] tabular-nums",
							tooLong ? "text-destructive" : "text-muted-foreground"
						)}
					>
						{text.length}/{CHAT_MAX}
					</span>
				) : null}
				<Button
					aria-label="Send"
					className="bg-brand text-brand-foreground hover:bg-brand/85 m-1 size-8 shrink-0 rounded-full"
					disabled={!trimmed || tooLong || send.isPending}
					size="icon"
					type="submit"
				>
					<ArrowUpIcon />
				</Button>
			</div>
		</form>
	);
}
