// One open chat channel, the way the website's use-channel-feed.ts runs it:
// the first read, then the live stream (chat-stream.ts) for new messages,
// deletions and joins/leaves; polling (every 3 s, every minute while hidden)
// only while the stream is down; paging back through history. Mount it
// keyed by the channel id.
import type {
	ChatAuthor,
	ChatMessage,
	ChatPresence,
} from "@hype/contracts/chat";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { HIDDEN_POLL_MS, laterId, POLL_MS, unseen } from "./chat";
import type { StreamStatus } from "./chat-stream";
import { listenToChannel } from "./chat-transport";
import { call } from "./tauri";

interface Cursor {
	after: string | null;
	before: string | null;
	eventsAfter: string | null;
}

/** The player is not looking: new lines get the "New messages" marker. */
const away = () =>
	typeof document !== "undefined" && (document.hidden || !document.hasFocus());

const byId = (a: ChatMessage, b: ChatMessage) => (a.id < b.id ? -1 : 1);

export function useChatFeed(channel: string) {
	const [items, setItems] = useState<ChatMessage[]>([]);
	const [events, setEvents] = useState<ChatPresence[]>([]);
	const [players, setPlayers] = useState<ChatAuthor[]>([]);
	const [emotes, setEmotes] = useState<Record<string, string>>({});
	const [hasMore, setHasMore] = useState(false);
	const [loadingOlder, setLoadingOlder] = useState(false);
	const [olderError, setOlderError] = useState<unknown>(null);
	const [ready, setReady] = useState(false);
	const [status, setStatus] = useState<StreamStatus>("connecting");
	/** Stream cursor of the first read (a later refetch does not restart the stream). */
	const [live, setLive] = useState<string | null>(null);
	/** Id of the first message that arrived while the player was away. */
	const [markerBefore, setMarkerBefore] = useState<string | null>(null);
	const seen = useRef(new Set<string>());
	const seenEvents = useRef(new Set<string>());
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
		setPlayers(openData.players);
		setLive(openData.cursor.live ?? null);
		setReady(true);
	}, [openData, ready]);

	/** New lines from the stream or a poll, each shown once, in id order. */
	const addFresh = useCallback(
		(list: ChatMessage[], newEmotes: Record<string, string>) => {
			const fresh = unseen(list, seen.current);
			if (fresh.length === 0) {
				return;
			}
			for (const item of fresh) {
				cursor.current.after = laterId(cursor.current.after, item.id);
			}
			setEmotes((prev) => ({ ...prev, ...newEmotes }));
			setItems((prev) => [...prev, ...fresh].sort(byId));
			const theirs = fresh.find((m) => !m.mine);
			if (theirs && away()) {
				setMarkerBefore((prev) => prev ?? theirs.id);
			}
		},
		[]
	);

	const addEvents = useCallback((list: ChatPresence[]) => {
		const fresh = list.filter((e) => !seenEvents.current.has(e.id));
		if (fresh.length === 0) {
			return;
		}
		for (const ev of fresh) {
			seenEvents.current.add(ev.id);
		}
		setEvents((prev) => [...prev, ...fresh]);
		setPlayers((prev) => {
			let next = prev;
			for (const { author, kind } of fresh) {
				const present = next.some((p) => p.steamId === author.steamId);
				if (kind === "join" && !present) {
					next = [...next, author];
				} else if (kind === "leave" && present) {
					next = next.filter((p) => p.steamId !== author.steamId);
				}
			}
			return next;
		});
	}, []);

	const poll = useQuery({
		enabled: ready && status === "fallback",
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
		addFresh(pollData.items, pollData.emotes);
		addEvents(pollData.events);
	}, [pollData, addFresh, addEvents]);

	/** Drops a deleted line (a staff delete here, or one the stream reports). */
	const remove = useCallback((id: string) => {
		setItems((prev) => prev.filter((m) => m.id !== id));
	}, []);

	const refetchPoll = poll.refetch;
	useEffect(() => {
		if (!ready) {
			return;
		}
		return listenToChannel(channel, live, {
			onDelete: ({ id }) => remove(id),
			onMessage: ({ emotes: newEmotes, item }) => addFresh([item], newEmotes),
			onPresence: ({ item }) => addEvents([item]),
			// Missed events: one read of what came after the cursor.
			onResync: () => {
				call("chat_messages", {
					after: cursor.current.after,
					channel,
					eventsAfter: cursor.current.eventsAfter,
				})
					.then((data) => {
						cursor.current.eventsAfter =
							data.cursor.eventsAfter ?? cursor.current.eventsAfter;
						addFresh(data.items, data.emotes);
						addEvents(data.events);
					})
					.catch(() => refetchPoll());
			},
			onStatus: setStatus,
		});
	}, [channel, live, ready, addFresh, addEvents, refetchPoll, remove]);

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
	 * the stream or the next poll skips this one as seen.
	 */
	const appendOwn = useCallback(
		(item: ChatMessage, newEmotes: Record<string, string>) => {
			setEmotes((prev) => ({ ...prev, ...newEmotes }));
			if (!seen.current.has(item.id)) {
				seen.current.add(item.id);
				setItems((prev) => [...prev, item].sort(byId));
			}
		},
		[]
	);

	const clearMarker = useCallback(() => setMarkerBefore(null), []);

	return {
		appendOwn,
		clearMarker,
		emotes,
		events,
		hasMore,
		items,
		loadingOlder,
		loadOlder,
		markerBefore,
		olderError,
		open,
		players,
		/** The stream is down and polling fails too. */
		reconnecting: status === "fallback" && poll.isError,
		ready,
		remove,
		status,
	};
}
