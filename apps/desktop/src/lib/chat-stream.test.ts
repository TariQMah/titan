import { describe, expect, test } from "bun:test";
import type { LiveTimers } from "@hype/contracts/live-connection";

import type { ChatTransportHandlers, StreamStatus } from "./chat-stream";
import {
	openChatStream,
	STREAM_RETRY_AFTER_FALLBACK_MS,
	STREAM_RETRY_MS,
} from "./chat-stream";

/** Timers run by hand: `next()` fires the earliest pending one. */
function fakeTimers() {
	let seq = 0;
	const pending = new Map<number, { ms: number; run: () => void }>();
	const timers: LiveTimers = {
		clear: (handle) => {
			pending.delete(handle as number);
		},
		set: (run, ms) => {
			seq += 1;
			pending.set(seq, { ms, run });
			return seq;
		},
	};
	/** Fires the pending timer of `ms` (the retry, not the idle check). */
	const fire = (ms: number) => {
		for (const [id, timer] of pending) {
			if (timer.ms === ms) {
				pending.delete(id);
				timer.run();
				return true;
			}
		}
		return false;
	};
	return { fire, pending, timers };
}

function fakeTransport() {
	const opened: {
		closed: boolean;
		handlers: ChatTransportHandlers;
		target: {
			channel: string;
			lastEventId: string | null;
			live: string | null;
		};
	}[] = [];
	return {
		last: () => opened.at(-1),
		opened,
		transport: {
			open: (
				target: {
					channel: string;
					lastEventId: string | null;
					live: string | null;
				},
				handlers: ChatTransportHandlers
			) => {
				const entry = { closed: false, handlers, target };
				opened.push(entry);
				return () => {
					entry.closed = true;
				};
			},
		},
	};
}

function setup() {
	const time = fakeTimers();
	const net = fakeTransport();
	const statuses: StreamStatus[] = [];
	const log: string[] = [];
	const stop = openChatStream({
		channel: "global",
		handlers: {
			onDelete: ({ id }) => log.push(`delete ${id}`),
			onMessage: ({ item }) => log.push(`message ${item.id}`),
			onPresence: ({ item }) => log.push(`presence ${item.id}`),
			onResync: () => log.push("resync"),
			onStatus: (s) => statuses.push(s),
		},
		live: "a.0",
		now: () => 0,
		timers: time.timers,
		transport: net.transport,
	});
	return { log, net, statuses, stop, time };
}

const ready = (resumed: boolean) =>
	`event: ready\ndata: {"live":"a.0","resumed":${resumed}}\n\n`;
const failed = { retryAfter: null, status: 0 };

describe("chat stream", () => {
	test("opens with the channel's cursor and goes live on ready", () => {
		const { log, net, statuses } = setup();
		expect(net.last()?.target).toEqual({
			channel: "global",
			lastEventId: null,
			live: "a.0",
		});
		const h = net.last()?.handlers;
		h?.onOpen();
		h?.onText(ready(true));
		h?.onText(
			'id: a.1\nevent: message\ndata: {"emotes":{},"item":{"id":"m1"}}\n\n'
		);
		h?.onText('event: delete\ndata: {"id":"m0"}\n\n');
		h?.onText(
			': heartbeat\n\nevent: typing\ndata: {"name":"x","steamId":"1"}\n\n'
		);
		expect(statuses).toEqual(["connecting", "live"]);
		expect(log).toEqual(["message m1", "delete m0"]);
	});

	test("a ready that could not resume asks for a resync", () => {
		const { log, net } = setup();
		net.last()?.handlers.onText(ready(false));
		net.last()?.handlers.onText('event: reset\ndata: {"live":"b.0"}\n\n');
		expect(log).toEqual(["resync", "resync"]);
	});

	test("reconnects from the last event id", () => {
		const { net, time } = setup();
		net.last()?.handlers.onText(ready(true));
		net
			.last()
			?.handlers.onText(
				'id: a.7\nevent: message\ndata: {"emotes":{},"item":{"id":"m7"}}\n\n'
			);
		net.last()?.handlers.onEnd(failed);
		expect(net.opened[0]?.closed).toBe(true);
		expect(time.fire(STREAM_RETRY_MS)).toBe(true);
		expect(net.last()?.target.lastEventId).toBe("a.7");
	});

	test("three failed connects in a row fall back to polling, then retry each minute", () => {
		const { net, statuses, time } = setup();
		net.last()?.handlers.onEnd(failed);
		time.fire(STREAM_RETRY_MS);
		net.last()?.handlers.onEnd(failed);
		time.fire(STREAM_RETRY_MS);
		net.last()?.handlers.onEnd(failed);
		expect(statuses.at(-1)).toBe("fallback");
		expect(time.fire(STREAM_RETRY_MS)).toBe(false);
		expect(time.fire(STREAM_RETRY_AFTER_FALLBACK_MS)).toBe(true);
		// Still polling while the retry connects; live again once it is ready.
		expect(statuses.at(-1)).toBe("fallback");
		net.last()?.handlers.onText(ready(true));
		expect(statuses.at(-1)).toBe("live");
	});

	test("an old connection's late events are ignored after stop", () => {
		const { log, net, stop, time } = setup();
		const first = net.last()?.handlers;
		stop();
		first?.onText(
			'event: message\ndata: {"emotes":{},"item":{"id":"late"}}\n\n'
		);
		first?.onEnd(failed);
		expect(log).toEqual([]);
		expect(net.opened.length).toBe(1);
		expect(time.pending.size).toBe(0);
	});
});
