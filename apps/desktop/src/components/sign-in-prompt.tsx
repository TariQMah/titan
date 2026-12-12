import { Button } from "@hype/ui/components/button";
import { ExternalLinkIcon, LogInIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { useCommand, useEvent } from "../lib/queries";
import { call } from "../lib/tauri";
import { TitanMark } from "./logo";

/** Matches the app's own limit on a sign-in started in the browser. */
const SIGN_IN_TIMEOUT_MS = 10 * 60 * 1000;

/**
 * Signed-out state, one centred card: sign in with titan in the system
 * browser (PKCE, deep link back). While the browser is open it waits, with a
 * way to reopen the page or give up.
 */
export function SignInPrompt() {
	const [waiting, setWaiting] = useState(false);
	const signIn = useCommand("start_sign_in", [], {
		error: () => setWaiting(false),
	});
	const start = () => {
		setWaiting(true);
		signIn.mutate(undefined);
	};
	const cancel = useCallback(() => {
		setWaiting(false);
		call("cancel_sign_in").catch(() => undefined);
	}, []);

	useEffect(() => {
		if (!waiting) {
			return;
		}
		const timer = setTimeout(() => {
			cancel();
			toast.error("Sign-in timed out. Try again.");
		}, SIGN_IN_TIMEOUT_MS);
		return () => clearTimeout(timer);
	}, [waiting, cancel]);

	const stopWaiting = useCallback(() => setWaiting(false), []);
	useEvent("auth://error", stopWaiting);
	useEvent("auth://changed", stopWaiting);

	return (
		<div className="bg-card w-full max-w-[400px] space-y-5 rounded-2xl p-8 text-center">
			<TitanMark className="mx-auto h-14" small />
			{waiting ? (
				<>
					<div>
						<h2 className="text-lg font-semibold">Finish in your browser</h2>
						<p className="text-muted-foreground mt-1 text-sm">
							Sign in on titan.tf. This window picks it up when you're done.
						</p>
					</div>
					<div className="flex justify-center gap-2">
						<Button
							disabled={signIn.isPending}
							onClick={() => signIn.mutate(undefined)}
							variant="secondary"
						>
							<ExternalLinkIcon data-icon="inline-start" />
							Open browser again
						</Button>
						<Button onClick={cancel} variant="ghost">
							Cancel
						</Button>
					</div>
				</>
			) : (
				<>
					<div>
						<h2 className="text-lg font-semibold">Sign in to titan</h2>
						<p className="text-muted-foreground mt-1 text-sm">
							You finish in your browser and come straight back.
						</p>
					</div>
					<Button
						className="bg-brand text-brand-foreground hover:bg-brand/90 h-10 rounded-full px-5"
						disabled={signIn.isPending}
						onClick={start}
					>
						<LogInIcon data-icon="inline-start" />
						Sign in with titan
					</Button>
				</>
			)}
		</div>
	);
}
