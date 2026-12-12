// Chat state that outlives one open channel: messages that failed to send
// (kept per channel, with Retry, until they go out or the player signs out)
// and how far the player has read each channel (the list's unread dots and
// the sidebar count, kept on this device).
import { useSyncExternalStore } from "react";

/** A message that didn't go out: kept, faded, with a way to send it again. */
export interface FailedMessage {
	/** The Idempotency-Key it was sent with, reused by Retry. */
	key: string;
	message: string;
}

const READ_KEY = "titan.chat.read";
const EMPTY: readonly FailedMessage[] = [];

type Listener = () => void;

function createStore<T>(initial: T) {
	let value = initial;
	const listeners = new Set<Listener>();
	return {
		get: () => value,
		set(next: T) {
			value = next;
			for (const listener of listeners) {
				listener();
			}
		},
		subscribe(listener: Listener) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
	};
}

const failedStore = createStore<
	Readonly<Record<string, readonly FailedMessage[]>>
>({});

export const failedMessages = {
	add(channel: string, message: FailedMessage) {
		const all = failedStore.get();
		failedStore.set({ ...all, [channel]: [...(all[channel] ?? []), message] });
	},
	/** Forget every failed message (sign-out). */
	clear() {
		if (Object.keys(failedStore.get()).length > 0) {
			failedStore.set({});
		}
	},
	remove(channel: string, key: string) {
		const all = failedStore.get();
		const rest = (all[channel] ?? []).filter((m) => m.key !== key);
		failedStore.set({ ...all, [channel]: rest });
	},
};

/** The failed messages of `channel`, in the order they were written. */
export function useFailedMessages(channel: string): readonly FailedMessage[] {
	return useSyncExternalStore(
		failedStore.subscribe,
		() => failedStore.get()[channel] ?? EMPTY
	);
}

/** Newest message time read per channel id; null until first seeded. */
type ReadMarks = Readonly<Record<string, string>>;

function loadReadMarks(): ReadMarks | null {
	try {
		const raw = globalThis.localStorage?.getItem(READ_KEY);
		const parsed: unknown = raw ? JSON.parse(raw) : null;
		return parsed && typeof parsed === "object" ? (parsed as ReadMarks) : null;
	} catch {
		return null;
	}
}

const readStore = createStore<ReadMarks | null>(loadReadMarks());
/** No marks were stored on this device before this run. */
let firstRun = readStore.get() === null;

const saveReadMarks = (marks: ReadMarks) => {
	readStore.set(marks);
	try {
		globalThis.localStorage?.setItem(READ_KEY, JSON.stringify(marks));
	} catch {
		// Storage full or blocked: the marks still hold for this run.
	}
};

export const readMarks = {
	/** Marks `channel` read up to `at` (never moves back). */
	mark(channel: string, at: string) {
		const marks = readStore.get() ?? {};
		const before = marks[channel];
		if (before === undefined || Date.parse(at) > Date.parse(before)) {
			saveReadMarks({ ...marks, [channel]: at });
		}
	},
	/**
	 * First run on this device: what is already there counts as read, so
	 * only messages that arrive from now on show as unread.
	 */
	seed(channels: { id: string; last: { at: string } | null }[]) {
		if (!firstRun) {
			return;
		}
		firstRun = false;
		// The open channel may have been marked already; the rest join it.
		const marks: Record<string, string> = { ...readStore.get() };
		for (const c of channels) {
			if (c.last && marks[c.id] === undefined) {
				marks[c.id] = c.last.at;
			}
		}
		saveReadMarks(marks);
	},
};

export function useReadMarks(): ReadMarks {
	return useSyncExternalStore(readStore.subscribe, readStore.get) ?? {};
}

/** The stores' current values (what the hooks read), for tests. */
export const failedSnapshot = failedStore.get;
export const readSnapshot = readStore.get;
