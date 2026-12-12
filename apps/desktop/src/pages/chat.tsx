import type { ChatChannel } from "@hype/contracts/chat";
import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import {
	GlobeIcon,
	RefreshCwIcon,
	ServerIcon,
	WifiOffIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { useLayoutEffect, useRef, useState } from "react";

import { Composer, MessageRow } from "../components/chat-parts";
import { PageBody, PageHeader } from "../components/page";
import { SignInPrompt } from "../components/sign-in-prompt";
import { channelPreview, startsGroup } from "../lib/chat";
import { keys, useAccount } from "../lib/queries";
import { call, errorMessage } from "../lib/tauri";
import { useChatFeed } from "../lib/use-chat-feed";

const CHANNELS_POLL_MS = 15_000;

function Conversation({ channel }: { channel: ChatChannel }) {
	const feed = useChatFeed(channel.id);
	const scroller = useRef<HTMLDivElement>(null);
	const atBottom = useRef<boolean>(true);
	const prepend = useRef<number | null>(null);

	useLayoutEffect(() => {
		const el = scroller.current;
		if (!el || feed.items.length === 0) {
			return;
		}
		if (prepend.current !== null) {
			el.scrollTop += el.scrollHeight - prepend.current;
			prepend.current = null;
		} else if (atBottom.current) {
			el.scrollTop = el.scrollHeight;
		}
	}, [feed.items]);

	const loadOlder = () => {
		prepend.current = scroller.current?.scrollHeight ?? null;
		feed.loadOlder();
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
				className="min-h-0 flex-1 overflow-y-auto px-4 pb-3"
				onScroll={(event) => {
					const el = event.currentTarget;
					atBottom.current =
						el.scrollHeight - el.scrollTop - el.clientHeight < 48;
				}}
				ref={scroller}
				role="log"
			>
				{feed.hasMore ? (
					<div className="flex justify-center pt-3">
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
				{feed.items.length === 0 ? (
					<p className="text-muted-foreground py-10 text-center text-sm">
						No messages yet. Say hi.
					</p>
				) : (
					<ul>
						{feed.items.map((item, i) => (
							<MessageRow
								emotes={feed.emotes}
								first={startsGroup(item, feed.items[i - 1])}
								item={item}
								key={item.id}
							/>
						))}
					</ul>
				)}
			</div>
		);
	} else {
		body = (
			<div className="flex-1 space-y-3 p-4">
				<Skeleton className="h-10" />
				<Skeleton className="h-10" />
				<Skeleton className="h-10 w-2/3" />
			</div>
		);
	}

	return (
		<section
			aria-label={channel.name}
			className="bg-card flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl"
		>
			<header className="flex items-center justify-between gap-3 border-b px-4 py-2.5">
				<div className="min-w-0">
					<h2 className="truncate text-sm font-semibold">{channel.name}</h2>
					<p className="text-muted-foreground truncate text-xs">
						{channel.kind === "global"
							? "Every Titan server and titan.tf"
							: `${channel.players}/${channel.slots} playing${channel.map ? ` · ${channel.map}` : ""}`}
					</p>
				</div>
				{feed.pollFailed ? (
					<span
						className="text-muted-foreground flex shrink-0 items-center gap-1.5 text-xs"
						role="status"
					>
						<WifiOffIcon className="size-3.5" />
						Reconnecting…
					</span>
				) : null}
			</header>
			{body}
			{feed.ready ? (
				<Composer
					channel={channel.id}
					onSent={({ emotes, item }) => {
						atBottom.current = true;
						feed.appendOwn(item, emotes);
					}}
				/>
			) : null}
		</section>
	);
}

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
			className="flex w-56 shrink-0 flex-col gap-1 overflow-y-auto"
		>
			{channels.map((c) => (
				<button
					aria-current={c.id === selected ? "true" : undefined}
					className={cn(
						"flex items-start gap-2.5 rounded-xl px-3 py-2 text-left transition-colors",
						c.id === selected ? "bg-accent" : "hover:bg-accent/60"
					)}
					key={c.id}
					onClick={() => onSelect(c.id)}
					type="button"
				>
					{c.kind === "global" ? (
						<GlobeIcon className="text-muted-foreground mt-0.5 size-4 shrink-0" />
					) : (
						<ServerIcon className="text-muted-foreground mt-0.5 size-4 shrink-0" />
					)}
					<span className="min-w-0">
						<span className="block truncate text-sm font-medium">{c.name}</span>
						<span className="text-muted-foreground block truncate text-xs">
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
				<SignInPrompt
					text="Chat with players in game and on titan.tf. Opens titan.tf in your browser to sign in."
					title="Sign in to chat"
				/>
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
