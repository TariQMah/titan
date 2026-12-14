import type {
	ChatAuthor,
	ChatChannel,
	ChatMessage,
} from "@hype/contracts/chat";
import { channelMark } from "@hype/contracts/chat-view";
import { Button } from "@hype/ui/components/button";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@hype/ui/components/popover";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import {
	ArrowUpIcon,
	GlobeIcon,
	LoaderCircleIcon,
	ServerIcon,
	UsersIcon,
} from "lucide-react";
import type { KeyboardEvent } from "react";
import { useRef, useState } from "react";

import { CHAT_MAX, uuidV4 } from "../lib/chat";
import { sendChat } from "../lib/chat-send";
import type { FailedMessage } from "../lib/chat-store";
import { formatNumber } from "../lib/format";
import { flagUrl } from "../lib/web-assets";
import { AuthorAvatar } from "./chat-author";
import { EmotePicker } from "./chat-emotes";

// The channel avatar, the header's player list and the composer, shaped like
// the website's chat (channel-avatar, channel-header-actions, composer).

export type ChannelAvatarSize = "lg" | "md" | "sm";

/** Circle, and the size of a letter or icon in it (the website's sizes). */
const SIZES: Record<
	ChannelAvatarSize,
	{ circle: string; icon: string; letter: string }
> = {
	lg: { circle: "size-11", icon: "size-5", letter: "text-base" },
	md: { circle: "size-10", icon: "size-5", letter: "text-[15px]" },
	sm: { circle: "size-7", icon: "size-3.5", letter: "text-xs" },
};

const TEAM_FILL = {
	blue: "bg-accent-blue text-white",
	red: "bg-accent-red text-white",
} as const;

/**
 * A channel's round avatar, as on the website: the globe on the brand fill
 * for Global, the server's country flag cropped round, the map's game mode
 * initial on a team colour when there is no country, else a server icon.
 * Decorative: the name is always written beside it.
 */
export function ChannelAvatar({
	channel,
	className,
	size = "lg",
}: {
	channel: ChatChannel;
	className?: string;
	size?: ChannelAvatarSize;
}) {
	const mark = channelMark(channel);
	const s = SIZES[size];
	const base = cn(
		"font-display grid shrink-0 place-items-center overflow-hidden rounded-full leading-none font-bold",
		s.circle,
		className
	);
	if (mark.kind === "global") {
		return (
			<span
				aria-hidden="true"
				className={cn(base, "bg-brand text-brand-foreground")}
			>
				<GlobeIcon className={s.icon} />
			</span>
		);
	}
	const flag = mark.kind === "flag" ? flagUrl(mark.code) : null;
	if (flag) {
		return (
			<span aria-hidden="true" className={cn(base, "bg-tint-strong")}>
				{/* biome-ignore lint/performance/noImgElement: a Vite app, no next/image; a bundled flag */}
				<img
					alt=""
					className="h-full w-full object-cover"
					height={44}
					src={flag}
					width={44}
				/>
			</span>
		);
	}
	if (mark.kind === "mode") {
		return (
			<span
				aria-hidden="true"
				className={cn(base, TEAM_FILL[mark.team], s.letter)}
			>
				{mark.letter}
			</span>
		);
	}
	return (
		<span
			aria-hidden="true"
			className={cn(base, "bg-tint-strong text-muted-foreground")}
		>
			<ServerIcon className={s.icon} />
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

/**
 * The message box, as on the website's page composer: the round emote
 * button, then a round field on --input with the round brand send button
 * inside once there is text. Enter sends, Shift+Enter makes a new line, an
 * IME composition is never sent. A line that fails leaves the box and stays
 * in the thread, faded, with Retry.
 */
export function Composer({
	channel,
	onFailed,
	onSent,
}: {
	channel: string;
	/** After the line was kept as failed (chat-send.ts). */
	onFailed: (failed: FailedMessage) => void;
	onSent: (sent: { emotes: Record<string, string>; item: ChatMessage }) => void;
}) {
	const [text, setText] = useState("");
	const box = useRef<HTMLTextAreaElement>(null);
	// One key per message, kept while retrying it: a resend after a lost
	// answer is not posted twice.
	const key = useRef(uuidV4());
	const [sending, setSending] = useState(false);
	const client = useQueryClient();
	const trimmed = text.trim();
	const tooLong = text.length > CHAT_MAX;
	const submit = () => {
		if (!trimmed || tooLong || sending) {
			return;
		}
		const message = { key: key.current, message: trimmed };
		// Sent or not, the line leaves the box: a failed one stays in the
		// thread (faded, with Retry and its own key).
		key.current = uuidV4();
		setText("");
		box.current?.focus();
		setSending(true);
		// Not a per-call mutation callback: those are dropped when the player
		// switches channel mid-send, and a failed line must still be kept.
		sendChat(channel, message, client)
			.then(onSent, () => onFailed(message))
			.finally(() => setSending(false));
	};
	const insertEmote = (token: string) => {
		const el = box.current;
		const start = el?.selectionStart ?? text.length;
		const end = el?.selectionEnd ?? text.length;
		setText(`${text.slice(0, start)}${token}${text.slice(end)}`);
		key.current = uuidV4();
		requestAnimationFrame(() => {
			el?.focus();
			el?.setSelectionRange(start + token.length, start + token.length);
		});
	};
	const showSend = trimmed !== "" || sending;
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
			className="flex shrink-0 items-end gap-2 px-4 pt-2 pb-4"
			onSubmit={(event) => {
				event.preventDefault();
				submit();
			}}
		>
			<EmotePicker
				className="bg-tint hover:bg-tint-strong size-10 rounded-full"
				onPick={insertEmote}
			/>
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
					ref={box}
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
				{showSend ? (
					<Button
						aria-label="Send message"
						className="bg-brand text-brand-foreground hover:bg-brand/85 m-1 size-8 shrink-0 rounded-full"
						disabled={!trimmed || tooLong}
						size="icon"
						type="submit"
					>
						{sending ? (
							<LoaderCircleIcon aria-hidden="true" className="animate-spin" />
						) : (
							<ArrowUpIcon aria-hidden="true" />
						)}
					</Button>
				) : null}
			</div>
		</form>
	);
}
