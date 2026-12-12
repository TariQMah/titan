import { Button } from "@hype/ui/components/button";
import { LogInIcon, ShieldIcon } from "lucide-react";

import { useCommand } from "../lib/queries";

/** Signed-out state: sign in through Steam in the system browser. */
export function SignInPrompt({ text, title }: { text: string; title: string }) {
	const signIn = useCommand("start_sign_in", [], {
		success: () => "Continue in your browser. You'll be brought back here.",
	});
	return (
		<div className="max-w-sm space-y-4 text-center">
			<div className="mx-auto flex size-12 items-center justify-center rounded-full border">
				<ShieldIcon className="size-5" />
			</div>
			<div>
				<h2 className="font-medium">{title}</h2>
				<p className="text-muted-foreground mt-1 text-sm">{text}</p>
			</div>
			<Button
				disabled={signIn.isPending}
				onClick={() => signIn.mutate(undefined)}
			>
				<LogInIcon data-icon="inline-start" />
				Sign in through Steam
			</Button>
		</div>
	);
}
