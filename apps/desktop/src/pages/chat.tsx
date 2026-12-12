import type { ChatChannel } from "@hype/contracts/chat";
import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { RefreshCwIcon, WifiOffIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";

import type { FailedMessage } from "../components/chat-parts";
import {
	ChannelAvatar,
	ChannelPlayersButton,
	Composer,
	FailedBubble,
	MessageBubbles,
} from "../components/chat-parts";
import { PageBody, PageHeader } from "../components/page";
import { SignInPrompt } from "../components/sign-in-prompt";
import { channelPreview, groupMessages } from "../lib/chat";
import { timeAgo } from "../lib/format";
import { keys, useAccount, useCommand } from "../lib/queries";
import { call, errorMessage } from "../lib/tauri";
import { useChatFeed } from "../lib/use-chat-feed";

const CHANNELS_POLL_MS = 15_000;

/** "3m", "2h", "now": the time beside a channel's newest message. */
const AGO_SUFFIX = / ago$/u;
const shortAgo = (iso: string) =>
	timeAgo(iso).replace(AGO_SUFFIX, "").replace("just now", "now");

function Conversation({ channel }: { channel: ChatChannel }) {
	const feed = useChatFeed(channel.id);
	const scroller = useRef<HTMLDivElement>(null);
	const atBottom = useRef<boolean>(true);
	const prepend = useRef<number | null>(null);
	const [failed, setFailed] = useState<FailedMessage[]>([]);
	const retry = useCommand("chat_send", [keys.chatChannels]);
	const groups = useMemo(() => groupMessages(feed.items), [feed.items]);

	useLayoutEffect(() => {
		const el = scroller.current;
		if (!el || (feed.items.length === 0 && failed.length === 0)) {
			return;
		}
		if (prepend.current !== null) {
			el.scrollTop += el.scrollHeight - prepend.current;
			prepend.current = null;
		} else if (atBottom.current) {
			el.scrollTop = el.scrollHeight;
		}
	}, [feed.items, failed]);

	const loadOlder = () => {
		prepend.current = scroller.current?.scrollHeight ?? null;
		feed.loadOlder();
	};

	const resend = (message: FailedMessage) => {
		retry.mutate(
			{ channel: channel.id, key: message.key, message: message.message },
			{
				onSuccess: ({ emotes, item }) => {
					atBottom.current = true;
					setFailed((prev) => prev.filter((f) => f.key !== message.key));
					feed.appendOwn(item, emotes);
				},
			}
		);
	};

	let body: ReactNode;
	if (feed.open.isError) {
		body = (
			<div
				className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm"
				role="alert"
			>
				<p className="text-destructive">
					Couldn't open this channel: {errorMessage(feed.open.error)}
				</p>
				<Button onClick={() => feed.open.refetch()} size="sm" variant="outline">
					<RefreshCwIcon />
					Try again
				</Button>
			</div>
		);
	} else if (feed.ready) {
		body = (
			<div
				aria-label={`${channel.name} messages`}
				// The list fades out under the header instead of being cut.
				className="min-h-0 flex-1 overflow-y-auto [mask-image:linear-gradient(to_bottom,transparent,#000_16px)] px-4 pt-4 pb-2"
				onScroll={(event) => {
					const el = event.currentTarget;
					atBottom.current =
						el.scrollHeight - el.scrollTop - el.clientHeight < 48;
				}}
				ref={scroller}
				role="log"
			>
				{feed.hasMore ? (
					<div className="flex justify-center pb-3">
						<Button
							disabled={feed.loadingOlder}
							onClick={loadOlder}
							size="sm"
							variant="ghost"
						>
							{feed.olderError
								? "Couldn't load, try again"
								: "Load older messages"}
						</Button>
					</div>
				) : null}
				{feed.items.length === 0 && failed.length === 0 ? (
					<p className="text-muted-foreground py-10 text-center text-sm">
						No messages yet. Say hi.
					</p>
				) : (
					<ul className="flex flex-col gap-3">
						{groups.map((group) => (
							<MessageBubbles
								emotes={feed.emotes}
								group={group}
								key={group.id}
								showServer={channel.kind === "global"}
							/>
						))}
						{failed.map((message) => (
							<FailedBubble
								failed={message}
								key={message.key}
								onRetry={() => resend(message)}
								retrying={
									retry.isPending && retry.variables?.key === message.key
								}
							/>
						))}
					</ul>
				)}
			</div>
		);
	} else {
		body = (
			<div className="flex-1 space-y-3 p-4">
				<Skeleton className="h-10 w-1/2 rounded-[20px]" />
				<Skeleton className="h-10 w-2/5 rounded-[20px]" />
				<Skeleton className="ml-auto h-10 w-1/3 rounded-[20px]" />
			</div>
		);
	}

	return (
		<section
			aria-label={channel.name}
			className="bg-card flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl"
		>
			<header className="flex h-14 shrink-0 items-center gap-3 px-4">
				<ChannelAvatar channel={channel} />
				<div className="min-w-0 flex-1">
					<h2 className="truncate text-[15px] leading-tight font-bold">
						{channel.name}
					</h2>
					<p className="text-muted-foreground truncate text-xs">
						{channel.kind === "global"
							? "Every Titan server and titan.tf"
							: `${channel.players}/${channel.slots} playing${channel.map ? ` · ${channel.map}` : ""}`}
					</p>
				</div>
				{feed.open.data ? (
					<ChannelPlayersButton players={feed.open.data.players} />
				) : null}
			</header>
			{feed.pollFailed ? (
				<p
					className="bg-tint text-muted-foreground flex shrink-0 items-center justify-center gap-1.5 py-1 text-xs"
					role="status"
				>
					<WifiOffIcon className="size-3.5" />
					Reconnecting…
				</p>
			) : null}
			{body}
			{feed.ready ? (
				<Composer
					channel={channel.id}
					onFailed={(message) => {
						atBottom.current = true;
						setFailed((prev) => [...prev, message]);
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

/**
 * Channels like the website's list: round avatar, name, newest line and its
 * time. Below 1000 px wide it is a 72 px rail of avatars (names stay the
 * buttons' accessible names and tooltips).
 */
function ChannelList({
	channels,
	onSelect,
	selected,
}: {
	channels: ChatChannel[];
	onSelect: (id: string) => void;
	selected: string;
}) {
	return (
		<nav
			aria-label="Chat channels"
			className="flex w-[72px] shrink-0 flex-col items-center gap-1 overflow-y-auto min-[1000px]:w-[280px] min-[1000px]:items-stretch"
		>
			{channels.map((c) => (
				<button
					aria-current={c.id === selected ? "true" : undefined}
					className={cn(
						"focus-visible:ring-ring flex shrink-0 items-center gap-3 rounded-2xl text-left transition-colors outline-none focus-visible:ring-2",
						"size-14 justify-center min-[1000px]:h-auto min-[1000px]:w-full min-[1000px]:justify-start min-[1000px]:px-3 min-[1000px]:py-2.5",
						c.id === selected ? "bg-tint" : "hover:bg-tint"
					)}
					key={c.id}
					onClick={() => onSelect(c.id)}
					title={c.name}
					type="button"
				>
					<ChannelAvatar channel={c} />
					<span className="min-w-0 flex-1 max-[999px]:sr-only">
						<span className="flex items-baseline justify-between gap-2">
							<span className="truncate text-[15px] font-semibold">
								{c.name}
							</span>
							{c.last ? (
								<span className="text-muted-foreground shrink-0 text-xs tabular-nums">
									{shortAgo(c.last.at)}
								</span>
							) : null}
						</span>
						<span className="text-muted-foreground block truncate text-sm">
							{channelPreview(c)}
						</span>
					</span>
				</button>
			))}
		</nav>
	);
}

export function ChatPage() {
	const account = useAccount();
	const me = account.data;
	const [selected, setSelected] = useState("global");
	const channels = useQuery({
		enabled: Boolean(me),
		queryFn: () => call("chat_channels"),
		queryKey: keys.chatChannels,
		refetchInterval: CHANNELS_POLL_MS,
	});

	let content: ReactNode;
	if (account.isPending) {
		content = <Skeleton className="h-full" />;
	} else if (account.isError && me === undefined) {
		content = (
			<Alert role="alert">
				<WifiOffIcon />
				<AlertTitle>Can't reach Titan</AlertTitle>
				<AlertDescription>
					<span className="block">
						Chat needs titan.tf. Retry once it's reachable again.
					</span>
					<Button
						className="mt-3"
						disabled={account.isFetching}
						onClick={() => account.refetch()}
						size="sm"
						variant="outline"
					>
						<RefreshCwIcon />
						Retry
					</Button>
				</AlertDescription>
			</Alert>
		);
	} else if (!me) {
		content = (
			<div className="flex h-full items-center justify-center">
				<SignInPrompt />
			</div>
		);
	} else if (channels.isError && !channels.data) {
		content = (
			<div
				className="flex items-center justify-between gap-4 rounded-2xl border px-4 py-3 text-sm"
				role="alert"
			>
				<span className="text-destructive">
					Couldn't load chat: {errorMessage(channels.error)}
				</span>
				<Button onClick={() => channels.refetch()} size="sm" variant="outline">
					<RefreshCwIcon />
					Try again
				</Button>
			</div>
		);
	} else if (channels.data) {
		const list = channels.data.channels.filter((c) => c.joinable);
		const current = list.find((c) => c.id === selected) ?? list[0];
		content = current ? (
			<div className="flex h-full min-h-0 gap-4">
				<ChannelList
					channels={list}
					onSelect={setSelected}
					selected={current.id}
				/>
				<Conversation channel={current} key={current.id} />
			</div>
		) : (
			<p className="text-muted-foreground py-10 text-center text-sm">
				No chat channels are open right now.
			</p>
		);
	} else {
		content = <Skeleton className="h-full" />;
	}

	return (
		<>
			<PageHeader title="Chat" />
			<PageBody className="flex min-h-0 flex-col overflow-hidden">
				{content}
			</PageBody>
		</>
	);
}
