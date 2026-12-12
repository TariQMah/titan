import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { RefreshCwIcon, WifiOffIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";

import { ChannelList } from "../components/chat-channel-list";
import { Conversation } from "../components/chat-conversation";
import { PageBody, PageHeader } from "../components/page";
import { SignInPrompt } from "../components/sign-in-prompt";
import { failedMessages, readMarks } from "../lib/chat-store";
import { keys, useAccount } from "../lib/queries";
import { call, errorMessage } from "../lib/tauri";

const CHANNELS_POLL_MS = 15_000;

/** The list and the thread while the first reads are on their way. */
function ChatSkeleton() {
	return (
		<div
			aria-busy="true"
			aria-label="Loading chat"
			className="flex h-full min-h-0 gap-4"
			role="status"
		>
			<Skeleton className="h-full w-[72px] shrink-0 rounded-2xl min-[1000px]:w-[280px]" />
			<div className="flex flex-1 flex-col justify-end gap-3 p-4">
				<Skeleton className="h-10 w-1/2 rounded-[20px]" />
				<Skeleton className="h-10 w-2/5 rounded-[20px]" />
				<Skeleton className="ml-auto h-10 w-1/3 rounded-[20px]" />
			</div>
		</div>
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

	// A failed line belongs to the player who wrote it.
	const signedOut = !account.isPending && me === null;
	useEffect(() => {
		if (signedOut) {
			failedMessages.clear();
		}
	}, [signedOut]);

	// On the first run, what is already there counts as read.
	const list = channels.data?.channels;
	useEffect(() => {
		if (list) {
			readMarks.seed(list);
		}
	}, [list]);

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
		const joinable = list.filter((c) => c.joinable);
		const current = joinable.find((c) => c.id === selected) ?? joinable[0];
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
			<p className="text-muted-foreground py-16 text-center text-sm">
				No chat channels yet.
			</p>
		);
	} else {
		content = <ChatSkeleton />;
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
