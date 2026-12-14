import type { QueryKey } from "@tanstack/react-query";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { keys } from "./keys";
import { useLivePoll } from "./live";
import { call, errorMessage, onEvent } from "./tauri";
import type { CommandName, Commands, Events, ProgressEvent } from "./types";

export { keys } from "./keys";

export const useSettings = () =>
	useQuery({ queryFn: () => call("get_settings"), queryKey: keys.settings });
export const useGame = () =>
	useQuery({ queryFn: () => call("detect_game"), queryKey: keys.game });
export const useContent = () =>
	useQuery({
		queryFn: () => call("list_content_packs"),
		queryKey: keys.content,
	});
export const useCustom = () =>
	useQuery({
		queryFn: () => call("list_custom_entries"),
		queryKey: keys.custom,
		retry: false,
	});
/** Old Titan 2 DLC in tf/custom; scanned only once TF2 is found. */
export const useLegacy = (enabled: boolean) =>
	useQuery({
		enabled,
		queryFn: () => call("scan_legacy_content"),
		queryKey: keys.legacy,
		retry: false,
	});
/** Polled every 30 s only while the live stream is not open; `servers` hints refresh it. */
export function useServers() {
	const refetchInterval = useLivePoll(30_000);
	return useQuery({
		queryFn: () => call("list_servers"),
		queryKey: keys.servers,
		refetchInterval,
	});
}
export const useAccount = () =>
	useQuery({ queryFn: () => call("get_account"), queryKey: keys.account });
export const useAppInfo = () =>
	useQuery({ queryFn: () => call("app_info"), queryKey: keys.info });

/** Runs a command, toasts failures and invalidates the given queries. */
export function useCommand<K extends CommandName>(
	command: K,
	invalidate: readonly QueryKey[] = [],
	options: {
		error?: (error: unknown) => void;
		/** Errors the caller handles itself: no error toast. */
		quiet?: (error: unknown) => boolean;
		success?: (result: Commands[K]["result"]) => string | null;
	} = {}
) {
	const client = useQueryClient();
	return useMutation({
		mutationFn: (args: Commands[K]["args"]) =>
			(
				call as (
					c: K,
					a?: Commands[K]["args"]
				) => Promise<Commands[K]["result"]>
			)(command, args),
		onError: (error) => {
			if (
				(error as { code?: string }).code !== "CANCELLED" &&
				!options.quiet?.(error)
			) {
				toast.error(errorMessage(error));
			}
			options.error?.(error);
		},
		onSettled: async () => {
			await Promise.all(
				invalidate.map((queryKey) => client.invalidateQueries({ queryKey }))
			);
		},
		onSuccess: (result) => {
			const message = options.success?.(result);
			if (message) {
				toast.success(message);
			}
		},
	});
}

export function useEvent<E extends keyof Events>(
	event: E,
	handler: (payload: Events[E]) => void
) {
	useEffect(() => {
		let unlisten: (() => void) | undefined;
		let disposed = false;
		onEvent(event, handler).then((fn) => {
			if (disposed) {
				fn();
			} else {
				unlisten = fn;
			}
		});
		return () => {
			disposed = true;
			unlisten?.();
		};
	}, [event, handler]);
}

/* Content progress lives in a module-level store fed by one app-wide
 * listener, so events (e.g. a failed auto-update) are kept whatever page is
 * shown. */
let progressState: Record<string, ProgressEvent> = {};
const progressSubscribers = new Set<() => void>();

function setProgress(next: Record<string, ProgressEvent>) {
	progressState = next;
	for (const notify of progressSubscribers) {
		notify();
	}
}

const TERMINAL_PHASES = new Set<ProgressEvent["phase"]>([
	"cancelled",
	"done",
	"failed",
]);

/**
 * Forgets a pack's progress when it is stuck in a running phase (its command
 * failed or nothing is running); final events (e.g. "failed") are kept.
 */
export function clearContentProgress(key: string) {
	const current = progressState[key];
	if (current && !TERMINAL_PHASES.has(current.phase)) {
		const { [key]: _removed, ...rest } = progressState;
		setProgress(rest);
	}
}

const subscribeProgress = (notify: () => void) => {
	progressSubscribers.add(notify);
	return () => progressSubscribers.delete(notify);
};
const progressSnapshot = () => progressState;

/** True while a progress event says the pack's operation is still running. */
export const isActivePhase = (phase: ProgressEvent["phase"] | undefined) =>
	phase !== undefined && !TERMINAL_PHASES.has(phase);

/** Mount once at the app root: records `content://progress` events. */
export function useContentProgressListener() {
	const record = useCallback((event: ProgressEvent) => {
		setProgress({ ...progressState, [event.key]: event });
	}, []);
	useEvent("content://progress", record);
}

/** Latest progress event per content pack. */
export function useContentProgress() {
	return useSyncExternalStore(subscribeProgress, progressSnapshot);
}
