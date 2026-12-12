// One open chat channel: the first read, polling for new lines (every 3 s
// while the window is visible, every minute while it is hidden) and paging
// back through history. Mount it keyed by the channel id.
import type { ChatMessage } from "@hype/contracts/chat";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { HIDDEN_POLL_MS, laterId, POLL_MS, unseen } from "./chat";
import { call } from "./tauri";

interface Cursor {
	after: string | null;
	before: string | null;
	eventsAfter: string | null;
}

export function useChatFeed(channel: string) {
	const [items, setItems] = useState<ChatMessage[]>([]);
	const [emotes, setEmotes] = useState<Record<string, string>>({});
	const [hasMore, setHasMore] = useState(false);
	const [loadingOlder, setLoadingOlder] = useState(false);
	const [olderError, setOlderError] = useState<unknown>(null);
	const [ready, setReady] = useState(false);
	const seen = useRef(new Set<string>());
	const cursor = useRef<Cursor>({
		after: null,
		before: null,
		eventsAfter: null,
	});

	const open = useQuery({
		gcTime: 0,
		queryFn: () => call("chat_open", { channel }),
		queryKey: ["chat", "open", channel],
		refetchOnMount: "always",
		staleTime: 0,
	});

	const openData = open.data;
	useEffect(() => {
		if (!openData || ready) {
			return;
		}
		seen.current = new Set(openData.items.map((m) => m.id));
		cursor.current = {
			after: openData.cursor.after,
			before: openData.cursor.before,
			eventsAfter: openData.cursor.eventsAfter,
		};
		setItems(openData.items);
		setEmotes(openData.emotes);
		setHasMore(openData.hasMore);
		setReady(true);
	}, [openData, ready]);

	const poll = useQuery({
		enabled: ready,
		gcTime: 0,
		queryFn: () =>
			call("chat_messages", {
				after: cursor.current.after,
				channel,
				eventsAfter: cursor.current.eventsAfter,
			}),
		queryKey: ["chat", "poll", channel],
		refetchInterval: () => (document.hidden ? HIDDEN_POLL_MS : POLL_MS),
		refetchIntervalInBackground: true,
		retry: false,
		staleTime: 0,
	});

	const pollData = poll.data;
	useEffect(() => {
		if (!pollData) {
			return;
		}
		cursor.current.after = laterId(cursor.current.after, pollData.cursor.after);
		cursor.current.eventsAfter =
			pollData.cursor.eventsAfter ?? cursor.current.eventsAfter;
		const fresh = unseen(pollData.items, seen.current);
		if (fresh.length > 0) {
			setEmotes((prev) => ({ ...prev, ...pollData.emotes }));
			// Ids sort by time: a line sent just before our own goes above it.
			setItems((prev) =>
				[...prev, ...fresh].sort((a, b) => (a.id < b.id ? -1 : 1))
			);
		}
	}, [pollData]);

	const loadOlder = useCallback(async () => {
		const { before } = cursor.current;
		if (!before || loadingOlder) {
			return;
		}
		setLoadingOlder(true);
		setOlderError(null);
		try {
			const data = await call("chat_messages", { before, channel });
			cursor.current.before = data.cursor.before ?? before;
			const older = unseen(data.items, seen.current);
			setEmotes((prev) => ({ ...prev, ...data.emotes }));
			setItems((prev) => [...older, ...prev]);
			setHasMore(data.hasMore);
		} catch (error) {
			setOlderError(error);
		} finally {
			setLoadingOlder(false);
		}
	}, [channel, loadingOlder]);

	/**
	 * Adds the player's own message (from the send response) once. The poll
	 * cursor stays put: lines others sent just before it still arrive, and
	 * the next poll skips this one as seen.
	 */
	const appendOwn = useCallback(
		(item: ChatMessage, newEmotes: Record<string, string>) => {
			setEmotes((prev) => ({ ...prev, ...newEmotes }));
			if (!seen.current.has(item.id)) {
				seen.current.add(item.id);
				setItems((prev) => [...prev, item]);
			}
		},
		[]
	);

	return {
		appendOwn,
		emotes,
		hasMore,
		items,
		loadingOlder,
		loadOlder,
		olderError,
		open,
		pollFailed: poll.isError,
		ready,
	};
}
