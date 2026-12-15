// Chat state that outlives one open channel: messages that failed to send,
// kept per channel, with Retry, until they go out or the player signs out.
import { useSyncExternalStore } from "react";

/** A message that didn't go out: kept, faded, with a way to send it again. */
export interface FailedMessage {
	/** The Idempotency-Key it was sent with, reused by Retry. */
	key: string;
	message: string;
}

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

/** The store's current value (what the hook reads), for tests. */
export const failedSnapshot = failedStore.get;
