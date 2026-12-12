import type {
	ChatAuthor,
	ChatChannel,
	ChatMessage,
} from "@hype/contracts/chat";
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
	UsersIcon,
} from "lucide-react";
import type { KeyboardEvent } from "react";
import { useRef, useState } from "react";

import { CHAT_MAX, channelInitials, uuidV4 } from "../lib/chat";
import { sendChat } from "../lib/chat-send";
import type { FailedMessage } from "../lib/chat-store";
import { formatNumber } from "../lib/format";
import { AuthorAvatar } from "./chat-bubbles";

// The channel avatar, the header's player list and the composer, shaped like
// the website's chat (channel-avatar, channel-header-actions, composer).

/**
 * A channel's round avatar: the globe on the brand fill for Global, a
 * server's initials (US, DE, SG) on a tint, so servers tell apart in the rail.
 */
export function ChannelAvatar({
	channel,
	className,
}: {
	channel: Pick<ChatChannel, "kind" | "name">;
	className?: string;
}) {
	if (channel.kind === "global") {
		return (
			<span
				aria-hidden="true"
				className={cn(
					"bg-brand text-brand-foreground grid size-9 shrink-0 place-items-center rounded-full",
					className
				)}
			>
				<GlobeIcon className="size-[18px]" />
			</span>
		);
	}
	return (
		<span
			aria-hidden="true"
			className={cn(
				"bg-tint-strong grid size-9 shrink-0 place-items-center rounded-full text-xs font-bold tracking-wide",
				className
			)}
		>
			{channelInitials(channel.name)}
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

/** Whether focus last moved by keyboard (Tab) rather than a pointer. */
let focusByKeyboard = false;
if (typeof window !== "undefined") {
	window.addEventListener(
		"keydown",
		(event) => {
			if (event.key === "Tab") {
				focusByKeyboard = true;
			}
		},
		true
	);
	window.addEventListener(
		"pointerdown",
		() => {
			focusByKeyboard = false;
		},
		true
	);
}

/**
 * The message box: a round field on --card with the round brand send button
 * inside (Designer 2's launcher spec; the website's composer shape). Enter
 * sends, Shift+Enter makes a new line, an IME composition is never sent. A
 * line that fails leaves the box and stays in the thread, faded, with Retry.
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
	const [focusRing, setFocusRing] = useState(false);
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
			className="shrink-0 px-4 pt-2 pb-4"
			onSubmit={(event) => {
				event.preventDefault();
				submit();
			}}
		>
			<div
				className={cn(
					"bg-card ring-ring flex min-w-0 items-end rounded-[22px] transition-[background-color,box-shadow]",
					// A text field matches :focus-visible on a click too, so the
					// ring follows how focus came: keys get the ring, a pointer a
					// soft fill shift.
					focusRing
						? "ring-2"
						: "focus-within:bg-[color-mix(in_oklab,var(--card),var(--foreground)_5%)]"
				)}
			>
				<textarea
					aria-invalid={tooLong || undefined}
					aria-label="Message"
					className="placeholder:text-muted-foreground field-sizing-content max-h-[8.5rem] min-h-11 min-w-0 flex-1 resize-none bg-transparent py-2.5 pr-2 pl-4 text-[15px] leading-6 outline-none"
					onBlur={() => setFocusRing(false)}
					onChange={(event) => {
						setText(event.target.value);
						key.current = uuidV4();
					}}
					onFocus={() => setFocusRing(focusByKeyboard)}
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
				<Button
					aria-label="Send"
					className="bg-brand text-brand-foreground hover:bg-brand/85 m-1.5 size-8 shrink-0 rounded-full"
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
			</div>
		</form>
	);
}
