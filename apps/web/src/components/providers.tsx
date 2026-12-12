"use client";

import type { FeatureSwitches } from "@hype/contracts/feature-switches";
import { CSPProvider } from "@hype/ui/components/csp-provider";
import { TooltipProvider } from "@hype/ui/components/tooltip";
import {
	MutationCache,
	QueryCache,
	QueryClient,
	QueryClientProvider,
} from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { useRef, useState } from "react";

import { FEATURE_SWITCHES_QUERY_KEY } from "@/hooks/use-feature-switches";
import { errorMessage, isUnauthorized } from "@/lib/api-client";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";
import type { ErrorEffects } from "@/lib/query-policy";
import {
	mutationErrorEffects,
	queryRetryDelay,
	shouldRetryQuery,
} from "@/lib/query-policy";
import { toastSignedOut } from "@/lib/signed-out";
import { toast } from "@/lib/toast";
import type { Me } from "@/lib/types";

import { FlairViewerStyle } from "./flair/viewer-style";
import { LiveProvider } from "./live/live-provider";
import { ThemeProvider } from "./theme-provider";

/*
 * Sonner is a chunk of its own, mounted after hydration: an empty, fixed
 * region with nothing to server-render, and toasts created before it mounts
 * are replayed when it subscribes. lib/toast.ts loads Sonner on first use.
 */
const Toaster = dynamic(
	() => import("@hype/ui/components/sonner").then((m) => m.Toaster),
	{ ssr: false }
);

/** Page-level side effects the query client triggers (router refresh). */
export interface QueryClientHooks {
	refreshPage?: () => void;
}

function makeQueryClient(hooks: QueryClientHooks = {}) {
	let client: QueryClient;
	const applyEffects = (effects: ErrorEffects) => {
		if (effects.signedOut) {
			// The session ended: the shell must stop showing the user and
			// balances now, not at the next /viewer refetch.
			const wasSignedIn = Boolean(client.getQueryData(ME_QUERY_KEY));
			client.setQueryData(ME_QUERY_KEY, null);
			if (wasSignedIn) {
				toastSignedOut();
			}
		}
		for (const queryKey of effects.invalidate) {
			client.invalidateQueries({ queryKey }).catch(() => undefined);
		}
		if (effects.refreshPage) {
			hooks.refreshPage?.();
		}
	};
	client = new QueryClient({
		defaultOptions: {
			queries: {
				refetchOnWindowFocus: false,
				retry: shouldRetryQuery,
				retryDelay: queryRetryDelay,
				staleTime: 15_000,
			},
		},
		// Mutations without their own `onError` still surface failures; every
		// failed mutation updates the cache for what may have happened.
		mutationCache: new MutationCache({
			onError: (error, _variables, _context, mutation) => {
				applyEffects(
					mutationErrorEffects(error, {
						refreshed: mutation.meta?.refreshed === true,
					})
				);
				if (
					mutation.options.onError ||
					mutation.meta?.silent ||
					isUnauthorized(error)
				) {
					return;
				}
				toast.error(errorMessage(error));
			},
		}),
		queryCache: new QueryCache({
			onError: (error) => {
				if (isUnauthorized(error)) {
					applyEffects({ invalidate: [], refreshPage: false, signedOut: true });
				}
			},
		}),
	});
	return client;
}

/** What the server already knows when the page renders. */
export interface QueryClientSeed {
	/** The server's `getMe()`: `null` signed out, `undefined` when it failed. */
	me?: Me | null;
	/** The API's switches (`getFeatureSwitches()`), so links render on the server. */
	switches?: FeatureSwitches;
}

/**
 * Query client for this browser tab, seeded with what the server loaded:
 * `useMe()` and `useFeatureSwitches()` see the same answer in the server
 * render and the hydration pass (no link or user popping in afterwards).
 */
export function createQueryClient(
	seed: QueryClientSeed = {},
	hooks?: QueryClientHooks
) {
	const client = makeQueryClient(hooks);
	if (seed.me !== undefined) {
		client.setQueryData(ME_QUERY_KEY, seed.me);
	}
	if (seed.switches !== undefined) {
		client.setQueryData(FEATURE_SWITCHES_QUERY_KEY, seed.switches);
	}
	return client;
}

export default function Providers({
	children,
	initialMe,
	initialSwitches,
	nonce,
}: {
	children: ReactNode;
	initialMe?: Me | null;
	initialSwitches?: FeatureSwitches;
	nonce?: string;
}) {
	const router = useRouter();
	const routerRef = useRef(router);
	routerRef.current = router;
	const [queryClient] = useState(() =>
		createQueryClient(
			{ me: initialMe, switches: initialSwitches },
			{ refreshPage: () => routerRef.current.refresh() }
		)
	);
	return (
		<ThemeProvider
			attribute="class"
			defaultTheme="dark"
			disableTransitionOnChange
			enableSystem
			nonce={nonce}
		>
			<CSPProvider nonce={nonce}>
				<QueryClientProvider client={queryClient}>
					<FlairViewerStyle />
					<LiveProvider>
						<TooltipProvider delay={300}>{children}</TooltipProvider>
					</LiveProvider>
					<Toaster />
				</QueryClientProvider>
			</CSPProvider>
		</ThemeProvider>
	);
}
