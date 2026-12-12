import type { ChatMessage } from "@hype/contracts/chat";
import {
	Avatar,
	AvatarFallback,
	AvatarImage,
} from "@hype/ui/components/avatar";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { Textarea } from "@hype/ui/components/textarea";
import { cn } from "cn";
import { SendIcon } from "lucide-react";
import type { CSSProperties, KeyboardEvent } from "react";
import { useRef, useState } from "react";

import { CHAT_MAX, messageParts, uuidV4 } from "../lib/chat";
import { shownImage } from "../lib/images";
import { keys, useCommand } from "../lib/queries";

// One chat line and the message box, used by the Chat page.

const BADGES: Record<string, string> = {
	admin: "Admin",
	mod: "Mod",
	plus: "Titan+",
	root: "Admin",
};
const timeOf = (iso: string) =>
	new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

function MessageText({
	emotes,
	text,
}: {
	emotes: Record<string, string>;
	text: string;
}) {
	return (
		<p className="selectable text-sm break-words whitespace-pre-wrap">
			{messageParts(text, emotes).map((part, i) =>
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
			)}
		</p>
	);
}

export function MessageRow({
	emotes,
	first,
	item,
}: {
	emotes: Record<string, string>;
	first: boolean;
	item: ChatMessage;
}) {
	const { author } = item;
	const avatar = shownImage(author.avatar);
	const badge = author.badge ? BADGES[author.badge] : null;
	if (!first) {
		return (
			<li
				className="group flex gap-3 py-0.5 pl-11"
				title={new Date(item.createdAt).toLocaleString()}
			>
				<MessageText emotes={emotes} text={item.message} />
			</li>
		);
	}
	return (
		<li className="flex gap-3 pt-3 pb-0.5">
			<Avatar className="size-8">
				{avatar ? (
					<AvatarImage alt="" referrerPolicy="no-referrer" src={avatar} />
				) : null}
				<AvatarFallback className="text-[11px]">
					{author.name.slice(0, 2).toUpperCase()}
				</AvatarFallback>
			</Avatar>
			<div className="min-w-0 flex-1">
				<div className="flex items-baseline gap-2">
					<span
						className="ln-name truncate text-sm font-semibold"
						style={
							author.nameColor
								? ({ "--name": `#${author.nameColor}` } as CSSProperties)
								: undefined
						}
					>
						{author.name}
					</span>
					<span className="text-muted-foreground shrink-0 text-[11px]">
						Lv {author.level}
					</span>
					{badge ? (
						<Badge className="h-4 px-1.5 text-[10px]" variant="secondary">
							{badge}
						</Badge>
					) : null}
					<time
						className="text-muted-foreground ml-auto shrink-0 text-[11px]"
						dateTime={item.createdAt}
						title={new Date(item.createdAt).toLocaleString()}
					>
						{timeOf(item.createdAt)}
					</time>
				</div>
				{item.serverName && !item.web ? (
					<div className="text-muted-foreground truncate text-[11px]">
						in {item.serverName}
					</div>
				) : null}
				<MessageText emotes={emotes} text={item.message} />
			</div>
		</li>
	);
}

export function Composer({
	channel,
	onSent,
}: {
	channel: string;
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
		send.mutate(
			{ channel, key: key.current, message: trimmed },
			{
				onSuccess: (sent) => {
					key.current = uuidV4();
					setText("");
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
			className="flex items-end gap-2 border-t p-3"
			onSubmit={(event) => {
				event.preventDefault();
				submit();
			}}
		>
			<div className="relative min-w-0 flex-1">
				<Textarea
					aria-invalid={tooLong || undefined}
					aria-label="Message"
					className="max-h-32 min-h-9 resize-none"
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
							"absolute right-2 bottom-1.5 text-[11px]",
							tooLong ? "text-destructive" : "text-muted-foreground"
						)}
					>
						{text.length}/{CHAT_MAX}
					</span>
				) : null}
			</div>
			<Button
				aria-label="Send"
				disabled={!trimmed || tooLong || send.isPending}
				size="icon"
				type="submit"
			>
				<SendIcon />
			</Button>
		</form>
	);
}
