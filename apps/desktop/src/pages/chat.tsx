import { GLOBAL_CHANNEL } from "@hype/contracts/chat-limits";
import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { RefreshCwIcon, WifiOffIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";

import { ChannelList } from "../components/chat-channel-list";
import { Conversation } from "../components/chat-conversation";
import { PageBody } from "../components/page";
import { SignInPrompt } from "../components/sign-in-prompt";
import { failedMessages } from "../lib/chat-store";
import { keys, useAccount } from "../lib/queries";
import { call, errorMessage } from "../lib/tauri";

const CHANNELS_POLL_MS = 15_000;

/**
 * Both panes side by side once the page is 560 px wide (the smallest
 * window), the list on a card as on the website; narrower, the list comes
 * first and a channel opens full width with a back button, as on a phone.
 */
const LIST_PANE =
	"min-h-0 w-full shrink-0 @min-[560px]:block @min-[560px]:w-[260px] @min-[560px]:rounded-3xl @min-[560px]:bg-card @min-[760px]:w-[300px] @min-[860px]:w-[340px] @min-[1100px]:w-[372px]";

/** The list and the thread while the first reads are on their way. */
function ChatSkeleton() {
	return (
		<div
			aria-busy="true"
			aria-label="Loading chat"
			className="flex h-full min-h-0 gap-3"
			role="status"
		>
			<Skeleton className="h-full w-full shrink-0 rounded-3xl @min-[560px]:w-[260px] @min-[760px]:w-[300px] @min-[860px]:w-[340px] @min-[1100px]:w-[372px]" />
			<div className="hidden flex-1 flex-col justify-end gap-3 p-4 @min-[560px]:flex">
				<Skeleton className="h-10 w-1/2 rounded-[20px]" />
				<Skeleton className="h-10 w-2/5 rounded-[20px]" />
				<Skeleton className="ml-auto h-10 w-1/3 rounded-[20px]" />
			</div>
		</div>
	);
}

/** Nothing picked yet: one title, one line, one button (the website's). */
function Welcome({ onStart }: { onStart: () => void }) {
	return (
		<div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
			<h2 className="font-display max-w-md text-[clamp(2rem,4vw,3rem)] leading-[0.95] font-extrabold uppercase">
				Chat with every server
			</h2>
			<p className="text-muted-foreground max-w-sm">
				Global reaches players on all servers. Pick a server on the left to talk
				to just its players.
			</p>
			<Button
				className="bg-brand text-brand-foreground hover:bg-brand/85 mt-2 h-11 rounded-full px-6 text-[15px] font-bold"
				onClick={onStart}
			>
				Start chatting
			</Button>
		</div>
	);
}

export function ChatPage() {
	const account = useAccount();
	const me = account.data;
	const [selected, setSelected] = useState<string | null>(null);
	const channels = useQuery({
		enabled: Boolean(me),
		queryFn: () => call("chat_channels"),
		queryKey: keys.chatChannels,
		refetchInterval: CHANNELS_POLL_MS,
	});

	// A failed line belongs to the player who wrote it.
	const signedOut = !account.isPending && me === null;
	useEffect(() => {
		if (signedOut) {
			failedMessages.clear();
		}
	}, [signedOut]);

	const list = channels.data?.channels;

	let content: ReactNode;
	if (account.isPending) {
		content = <ChatSkeleton />;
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
	} else if (channels.isError && !list) {
		content = (
			<div
				className="flex flex-col items-center justify-center gap-3 py-16 text-center text-sm"
				role="alert"
			>
				<p className="font-medium">Couldn't load this</p>
				<p className="text-muted-foreground">{errorMessage(channels.error)}</p>
				<Button
					className="rounded-full"
					disabled={channels.isFetching}
					onClick={() => channels.refetch()}
					size="sm"
					variant="outline"
				>
					<RefreshCwIcon />
					Retry
				</Button>
			</div>
		);
	} else if (list) {
		// A channel that went offline (or left the list) closes.
		const current = list.find((c) => c.id === selected && c.joinable) ?? null;
		content = (
			<div className="flex h-full min-h-0 gap-3">
				<aside className={cn(LIST_PANE, current ? "hidden" : "block")}>
					<ChannelList
						channels={list}
						onSelect={setSelected}
						selected={current?.id ?? null}
					/>
				</aside>
				<section
					aria-label="Conversation"
					className={cn(
						"min-h-0 min-w-0 flex-1 flex-col @min-[560px]:flex",
						current ? "flex" : "hidden"
					)}
				>
					{current ? (
						<Conversation
							channel={current}
							key={current.id}
							onBack={() => setSelected(null)}
						/>
					) : (
						<Welcome onStart={() => setSelected(GLOBAL_CHANNEL)} />
					)}
				</section>
			</div>
		);
	} else {
		content = <ChatSkeleton />;
	}

	return (
		<>
			{/* The list pane's "Chat" is the visible title, as on the website. */}
			<h1 className="sr-only">Chat</h1>
			<PageBody className="@container flex min-h-0 flex-col overflow-hidden pt-6 pb-6">
				{content}
			</PageBody>
		</>
	);
}
