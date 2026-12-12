// The live stream of one chat channel (`GET /api/chat/stream`, Server-Sent
// Events), as the website's use-chat-stream.ts. Rust opens it (chat.rs
// `chat_stream`: the webview's CSP allows only IPC and the session cookie
// stays in Rust) and passes the body over a channel; this file parses it and
// resumes from the last event id. After three failed connects in a row the
// status turns `fallback` (the feed polls instead) and the stream is tried
// again every minute until it opens. Platform-free (bun-tested); the Tauri
// transport is chat-transport.ts.
import type { ChatStreamEvents } from "@hype/contracts/chat";
import { parseRetryAfter } from "@hype/contracts/http-client";
import type {
	LiveTimers,
	LiveTransportEnd,
} from "@hype/contracts/live-connection";
import { systemTimers } from "@hype/contracts/live-connection";
import type { SseEvent } from "@hype/contracts/live-sse";
import { createSseParser } from "@hype/contracts/live-sse";

/** `live`: events flow; `fallback`: the feed polls (the website's StreamStatus). */
export type StreamStatus = "connecting" | "live" | "fallback";

/** Failed connects in a row (no `ready` in between) before polling takes over. */
export const STREAM_FAILURES_BEFORE_FALLBACK = 3;
/** While polling as a fallback, try the stream again this often. */
export const STREAM_RETRY_AFTER_FALLBACK_MS = 60_000;
/** Reconnect delay unless the server asked for another (`retry:`, `Retry-After`). */
export const STREAM_RETRY_MS = 3000;
/** No byte, not even the 15 s heartbeat, for this long: the connection is dead. */
export const STREAM_IDLE_MS = 45_000;

/** What the channel does with each live event. */
export interface ChatStreamHandlers {
	onDelete: (data: ChatStreamEvents["delete"]) => void;
	onMessage: (data: ChatStreamEvents["message"]) => void;
	onPresence: (data: ChatStreamEvents["presence"]) => void;
	/** The stream could not replay what was missed: catch up another way. */
	onResync: () => void;
	onStatus: (status: StreamStatus) => void;
}

export interface ChatTransportHandlers {
	onEnd: (end: LiveTransportEnd) => void;
	onOpen: () => void;
	onText: (text: string) => void;
}

/** Opens one connection to a channel's stream; returns `close`. */
export interface ChatTransport {
	open: (
		target: {
			channel: string;
			lastEventId: string | null;
			live: string | null;
		},
		handlers: ChatTransportHandlers
	) => () => void;
}

interface Options {
	channel: string;
	handlers: ChatStreamHandlers;
	/** Stream cursor from the channel's first load (`cursor.live`). */
	live: string | null;
	now?: () => number;
	timers?: LiveTimers;
	transport: ChatTransport;
}

function parseData<T>(raw: string): T | null {
	try {
		return JSON.parse(raw) as T;
	} catch {
		return null;
	}
}

function dispatch(event: SseEvent, handlers: ChatStreamHandlers): boolean {
	switch (event.event) {
		case "message": {
			const data = parseData<ChatStreamEvents["message"]>(event.data);
			if (data?.item) {
				handlers.onMessage(data);
			}
			return false;
		}
		case "delete": {
			const data = parseData<ChatStreamEvents["delete"]>(event.data);
			if (data?.id) {
				handlers.onDelete(data);
			}
			return false;
		}
		case "presence": {
			const data = parseData<ChatStreamEvents["presence"]>(event.data);
			if (data?.item) {
				handlers.onPresence(data);
			}
			return false;
		}
		case "reset":
			handlers.onResync();
			return false;
		case "ready": {
			const data = parseData<ChatStreamEvents["ready"]>(event.data);
			if (data?.resumed !== true) {
				handlers.onResync();
			}
			return true;
		}
		default:
			// `typing` is not shown (the website does not show it either).
			return false;
	}
}

/** Listens to one channel until the returned `stop` is called. */
export function openChatStream({
	channel,
	handlers,
	live,
	now = Date.now,
	timers = systemTimers,
	transport,
}: Options): () => void {
	let status: StreamStatus | null = null;
	let failures = 0;
	let stopped = false;
	let generation = 0;
	let lastEventId: string | null = null;
	let retryMs = STREAM_RETRY_MS;
	let close: (() => void) | null = null;
	let retry: unknown = null;
	let idle: unknown = null;

	const setStatus = (next: StreamStatus) => {
		if (next !== status) {
			status = next;
			handlers.onStatus(next);
		}
	};
	const clearTimer = (handle: unknown) => {
		if (handle !== null) {
			timers.clear(handle);
		}
	};
	const closeCurrent = () => {
		generation += 1;
		clearTimer(idle);
		idle = null;
		const current = close;
		close = null;
		current?.();
	};

	function connect() {
		retry = null;
		if (stopped) {
			return;
		}
		closeCurrent();
		const mine = generation;
		const current = () => mine === generation && !stopped;
		const parser = createSseParser(lastEventId ?? "");
		if (failures < STREAM_FAILURES_BEFORE_FALLBACK) {
			setStatus("connecting");
		}
		const end = (result: LiveTransportEnd) => {
			if (!current()) {
				return;
			}
			closeCurrent();
			failures += 1;
			const fallback = failures >= STREAM_FAILURES_BEFORE_FALLBACK;
			let delay = fallback ? STREAM_RETRY_AFTER_FALLBACK_MS : retryMs;
			const asked = parseRetryAfter(result.retryAfter, now());
			if (asked !== undefined) {
				delay = Math.max(delay, asked);
			}
			setStatus(fallback ? "fallback" : "connecting");
			retry = timers.set(connect, delay);
		};
		const armIdle = () => {
			clearTimer(idle);
			idle = timers.set(
				() => end({ retryAfter: null, status: 0 }),
				STREAM_IDLE_MS
			);
		};
		const closeThis = transport.open(
			{ channel, lastEventId, live },
			{
				onEnd: end,
				onOpen: () => {
					if (current()) {
						armIdle();
					}
				},
				onText: (text) => {
					if (!current()) {
						return;
					}
					armIdle();
					for (const event of parser.feed(text)) {
						lastEventId = parser.lastEventId || lastEventId;
						if (dispatch(event, handlers)) {
							failures = 0;
							setStatus("live");
						}
						if (!current()) {
							return;
						}
					}
					lastEventId = parser.lastEventId || lastEventId;
					retryMs = parser.retryMs ?? retryMs;
				},
			}
		);
		if (current()) {
			close = closeThis;
		} else {
			closeThis();
		}
	}

	connect();
	return () => {
		stopped = true;
		clearTimer(retry);
		retry = null;
		closeCurrent();
	};
}
