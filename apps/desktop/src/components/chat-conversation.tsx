import type { ChatAuthor, ChatChannel } from "@hype/contracts/chat";
import { channelName, channelSubline } from "@hype/contracts/chat-view";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import {
	ArrowDownIcon,
	ArrowLeftIcon,
	LoaderCircleIcon,
	RefreshCwIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { chatRows } from "../lib/chat";
import { retryChat } from "../lib/chat-send";
import type { FailedMessage } from "../lib/chat-store";
import { useFailedMessages } from "../lib/chat-store";
import { useAccount } from "../lib/queries";
import { call, errorMessage } from "../lib/tauri";
import { useChatFeed } from "../lib/use-chat-feed";
import {
	FailedBubble,
	MessageBubbles,
	NewMessagesMarker,
	PresenceLine,
} from "./chat-bubbles";
import { ChannelAvatar, ChannelPlayersButton, Composer } from "./chat-parts";

/** Within this of the bottom the thread follows new lines. */
const FOLLOW_PX = 48;
/** Further than this from the bottom the "scroll to bottom" button shows (as on the website). */
const JUMP_PX = 600;
/** Seconds at the bottom, focused, before the "New messages" marker goes. */
const MARKER_SECONDS = 2;

/** Bubble-shaped placeholders while the first read is on its way. */
function ThreadSkeleton() {
	const rows = [
		{ own: false, width: "w-1/2" },
		{ own: false, width: "w-2/5" },
		{ own: true, width: "w-1/3" },
		{ own: false, width: "w-3/5" },
		{ own: true, width: "w-1/4" },
	];
	return (
		<div
			aria-busy="true"
			aria-label="Loading messages"
			className="flex flex-1 flex-col justify-end gap-3 px-4 pb-2"
			role="status"
		>
			{rows.map((row, i) => (
				<div
					className={cn("flex items-end gap-2", row.own && "justify-end")}
					// biome-ignore lint/suspicious/noArrayIndexKey: fixed placeholder rows
					key={i}
				>
					{row.own ? null : (
						<Skeleton className="size-8 shrink-0 rounded-full" />
					)}
					<Skeleton className={cn("h-10 rounded-[20px]", row.width)} />
				</div>
			))}
		</div>
	);
}

/** Staff roles that may delete chat lines (the server's `requireRole("mod")`). */
const MOD_ROLES = new Set(["admin", "mod", "root"]);

/** Whether the signed-in player is staff (may delete chat lines). */
function useCanModerate(): boolean {
	const role = useAccount().data?.user.role;
	return role ? MOD_ROLES.has(role) : false;
}

/** The channel's name, map and online count; "Back" when the list is hidden. */
function ConversationHeader({
	channel,
	onBack,
	players,
}: {
	channel: ChatChannel;
	onBack?: () => void;
	/** Who is in the channel, once it has loaded. */
	players: ChatAuthor[] | null;
}) {
	return (
		<header className="flex shrink-0 items-center gap-3 px-3 py-3 @min-[560px]:px-5">
			{onBack ? (
				<Button
					aria-label="Back to channels"
					className="rounded-full @min-[560px]:hidden"
					onClick={onBack}
					size="icon-lg"
					variant="ghost"
				>
					<ArrowLeftIcon />
				</Button>
			) : null}
			<ChannelAvatar channel={channel} size="md" />
			<div className="min-w-0 flex-1">
				<h2 className="truncate text-[17px] leading-tight font-bold">
					{channelName(channel)}
				</h2>
				<p className="text-muted-foreground truncate text-sm">
					{channelSubline(channel)}
				</p>
			</div>
			{players ? <ChannelPlayersButton players={players} /> : null}
		</header>
	);
}

/**
 * One channel's thread, like the website's conversation pane: the header
 * with the online count, the bubbles on the page background (the newest at
 * the bottom, older pages on request, the top line never faded or cut), the
 * player's failed lines kept per channel with Retry, and the message box.
 */
export function Conversation({
	channel,
	onBack,
}: {
	channel: ChatChannel;
	/** Back to the channel list, when the window is too narrow for both. */
	onBack?: () => void;
}) {
	const feed = useChatFeed(channel.id);
	const canModerate = useCanModerate();
	const name = channelName(channel);
	const failed = useFailedMessages(channel.id);
	const client = useQueryClient();
	const scroller = useRef<HTMLDivElement>(null);
	const content = useRef<HTMLDivElement>(null);
	const atBottom = useRef<boolean>(true);
	const prepend = useRef<number | null>(null);
	const [farFromBottom, setFarFromBottom] = useState(false);
	const [retrying, setRetrying] = useState<ReadonlySet<string>>(new Set());
	const rows = useMemo(
		() => chatRows(feed.items, feed.events, feed.markerBefore),
		[feed.items, feed.events, feed.markerBefore]
	);

	useLayoutEffect(() => {
		const el = scroller.current;
		if (!el || rows.length + failed.length === 0) {
			return;
		}
		if (prepend.current !== null) {
			el.scrollTop += el.scrollHeight - prepend.current;
			prepend.current = null;
		} else if (atBottom.current) {
			el.scrollTop = el.scrollHeight;
		}
	}, [rows, failed]);

	// Late height changes (avatars and emotes loading, the message box
	// growing) keep a thread that was at the bottom at the bottom.
	const { ready } = feed;
	useEffect(() => {
		const el = scroller.current;
		if (!(ready && el) || typeof ResizeObserver === "undefined") {
			return;
		}
		const observer = new ResizeObserver(() => {
			if (atBottom.current && prepend.current === null) {
				el.scrollTop = el.scrollHeight;
			}
		});
		observer.observe(el);
		if (content.current) {
			observer.observe(content.current);
		}
		return () => observer.disconnect();
	}, [ready]);

	// The marker goes once the player has been at the bottom, looking, a moment.
	const { clearMarker, markerBefore } = feed;
	useEffect(() => {
		if (!markerBefore) {
			return;
		}
		let seconds = 0;
		const timer = setInterval(() => {
			const looking = !document.hidden && document.hasFocus();
			seconds = looking && atBottom.current ? seconds + 1 : 0;
			if (seconds >= MARKER_SECONDS) {
				clearMarker();
			}
		}, 1000);
		return () => clearInterval(timer);
	}, [markerBefore, clearMarker]);

	const loadOlder = () => {
		prepend.current = scroller.current?.scrollHeight ?? null;
		feed.loadOlder();
	};

	const { olderError } = feed;
	useEffect(() => {
		if (olderError) {
			toast.error(`Couldn't load older messages: ${errorMessage(olderError)}`);
		}
	}, [olderError]);

	const toBottom = () => {
		const el = scroller.current;
		if (el) {
			atBottom.current = true;
			el.scrollTo({ behavior: "smooth", top: el.scrollHeight });
		}
	};

	const resend = (message: FailedMessage) => {
		setRetrying((prev) => new Set(prev).add(message.key));
		retryChat(channel.id, message, client)
			.then(({ emotes, item }) => {
				atBottom.current = true;
				feed.appendOwn(item, emotes);
			})
			.catch(() => undefined)
			.finally(() =>
				setRetrying((prev) => {
					const next = new Set(prev);
					next.delete(message.key);
					return next;
				})
			);
	};

	const { remove } = feed;
	const deleteMessage = (id: string) => {
		call("chat_delete", { id })
			.then(() => remove(id))
			.catch((error: unknown) =>
				toast.error(`Couldn't delete the message: ${errorMessage(error)}`)
			);
	};

	let body: ReactNode;
	if (feed.open.isError && !feed.ready) {
		body = (
			<div
				className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm"
				role="alert"
			>
				<p className="font-medium">Couldn't load this</p>
				<p className="text-muted-foreground">{errorMessage(feed.open.error)}</p>
				<Button
					className="rounded-full"
					disabled={feed.open.isFetching}
					onClick={() => feed.open.refetch()}
					size="sm"
					variant="outline"
				>
					<RefreshCwIcon />
					Retry
				</Button>
			</div>
		);
	} else if (feed.ready) {
		body = (
			<div className="relative flex min-h-0 flex-1 flex-col">
				<div
					aria-label={`${name} messages`}
					className="flex min-h-0 flex-1 flex-col overflow-y-auto [mask-image:linear-gradient(to_bottom,transparent,black_24px)] px-4 pt-6 pb-2"
					onScroll={(event) => {
						const el = event.currentTarget;
						const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
						atBottom.current = gap < FOLLOW_PX;
						setFarFromBottom(gap > JUMP_PX);
					}}
					ref={scroller}
					role="log"
				>
					<div className="flex shrink-0 grow flex-col" ref={content}>
						{feed.hasMore ? (
							<div className="flex justify-center pb-3">
								<Button
									className="rounded-full"
									disabled={feed.loadingOlder}
									onClick={loadOlder}
									size="sm"
									variant="outline"
								>
									{feed.loadingOlder ? (
										<LoaderCircleIcon
											aria-hidden="true"
											className="animate-spin"
										/>
									) : null}
									Older messages
								</Button>
							</div>
						) : null}
						{rows.length === 0 && failed.length === 0 ? (
							<p className="text-muted-foreground my-auto py-10 text-center text-sm">
								No messages yet. Say hi!
							</p>
						) : (
							<ul className="flex flex-col gap-3">
								{rows.map((row) => {
									if (row.kind === "marker") {
										return <NewMessagesMarker key="marker" />;
									}
									if (row.kind === "presence") {
										return <PresenceLine item={row.item} key={row.item.id} />;
									}
									return (
										<MessageBubbles
											canModerate={canModerate}
											emotes={feed.emotes}
											group={row.group}
											key={row.group.id}
											onDelete={deleteMessage}
											showServer={channel.kind === "global"}
										/>
									);
								})}
								{failed.map((message) => (
									<FailedBubble
										failed={message}
										key={message.key}
										onRetry={() => resend(message)}
										retrying={retrying.has(message.key)}
									/>
								))}
							</ul>
						)}
					</div>
				</div>
				{farFromBottom ? (
					<Button
						className="bg-card text-foreground hover:bg-tint absolute bottom-3 left-1/2 h-9 -translate-x-1/2 gap-1.5 rounded-full px-4 shadow-md"
						onClick={toBottom}
						size="sm"
						variant="ghost"
					>
						<ArrowDownIcon aria-hidden="true" />
						{feed.markerBefore ? "New messages" : "Scroll to bottom"}
					</Button>
				) : null}
			</div>
		);
	} else {
		body = <ThreadSkeleton />;
	}

	return (
		<section
			aria-label={name}
			className="flex min-w-0 flex-1 flex-col overflow-hidden"
		>
			<ConversationHeader
				channel={channel}
				onBack={onBack}
				players={feed.ready ? feed.players : null}
			/>
			<div className="relative flex min-h-0 flex-1 flex-col">
				{feed.reconnecting ? (
					<p
						className="bg-card text-foreground ring-border absolute top-1 left-1/2 z-10 -translate-x-1/2 rounded-full px-3 py-1 text-xs font-medium shadow-md ring-1"
						role="status"
					>
						Reconnecting…
					</p>
				) : null}
				{body}
			</div>
			{feed.ready ? (
				<Composer
					channel={channel.id}
					onFailed={() => {
						atBottom.current = true;
					}}
					onSent={({ emotes, item }) => {
						atBottom.current = true;
						feed.appendOwn(item, emotes);
					}}
				/>
			) : null}
		</section>
	);
}
