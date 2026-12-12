import type { SessionItem } from "@hype/contracts/core";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "@hype/ui/components/alert-dialog";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { MonitorIcon, RefreshCwIcon, SmartphoneIcon } from "lucide-react";

import { timeAgo } from "../lib/format";
import { keys, useCommand } from "../lib/queries";
import { call, errorMessage } from "../lib/tauri";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function sessionDetails(session: SessionItem): string {
	const parts = [session.country, session.ip].filter(Boolean);
	parts.push(
		session.current ? "active now" : `active ${timeAgo(session.lastActiveAt)}`
	);
	return parts.join(" · ");
}

/** Devices signed in to this account: sign one out, or all but this one. */
export function AccountSessions() {
	const sessions = useQuery({
		queryFn: () => call("list_sessions"),
		queryKey: keys.sessions,
	});
	const revoke = useCommand("revoke_session", [keys.sessions], {
		success: (result) => (result.current ? null : "Device signed out"),
	});
	const revokeOthers = useCommand("revoke_other_sessions", [keys.sessions], {
		success: (count) => `Signed out ${plural(count, "other device")}`,
	});
	const items = sessions.data?.items ?? [];
	const others = items.filter((s) => !s.current).length;

	return (
		<section className="space-y-2">
			<div className="flex items-center justify-between gap-2">
				<h2 className="flex items-center gap-2 text-sm font-medium">
					<MonitorIcon className="size-4" />
					Signed-in devices
				</h2>
				{others > 0 ? (
					<AlertDialog>
						<AlertDialogTrigger
							render={
								<Button
									disabled={revokeOthers.isPending}
									size="sm"
									variant="ghost"
								>
									Sign out everywhere else
								</Button>
							}
						/>
						<AlertDialogContent>
							<AlertDialogHeader>
								<AlertDialogTitle>
									Sign out {plural(others, "other device")}?
								</AlertDialogTitle>
								<AlertDialogDescription>
									Every browser and app except this launcher has to sign in to
									titan.tf again.
								</AlertDialogDescription>
							</AlertDialogHeader>
							<AlertDialogFooter>
								<AlertDialogCancel>Keep them</AlertDialogCancel>
								<AlertDialogAction
									onClick={() => revokeOthers.mutate(undefined)}
									variant="destructive"
								>
									Sign out others
								</AlertDialogAction>
							</AlertDialogFooter>
						</AlertDialogContent>
					</AlertDialog>
				) : null}
			</div>
			<ul className="divide-y rounded-lg border">
				{items.map((s) => {
					const Icon = s.mobile ? SmartphoneIcon : MonitorIcon;
					return (
						<li className="flex items-center gap-3 px-4 py-3" key={s.id}>
							<Icon
								aria-hidden
								className="text-muted-foreground size-4 shrink-0"
							/>
							<div className="min-w-0 flex-1">
								<div className="flex items-center gap-2 text-sm font-medium">
									<span className="truncate">
										{s.name || `${s.browser} on ${s.os}`}
									</span>
									{s.current ? (
										<Badge variant="secondary">This device</Badge>
									) : null}
								</div>
								<div className="text-muted-foreground truncate text-xs">
									{sessionDetails(s)}
								</div>
							</div>
							{s.current ? null : (
								<Button
									aria-label={`Sign out ${s.name || s.browser}`}
									disabled={revoke.isPending}
									onClick={() => revoke.mutate({ id: s.id })}
									size="sm"
									variant="outline"
								>
									Sign out
								</Button>
							)}
						</li>
					);
				})}
				{sessions.isError ? (
					<li
						className="flex items-center justify-between gap-4 px-4 py-3 text-sm"
						role="alert"
					>
						<span className="text-destructive">
							Couldn't load devices: {errorMessage(sessions.error)}
						</span>
						<Button
							onClick={() => sessions.refetch()}
							size="sm"
							variant="outline"
						>
							<RefreshCwIcon />
							Try again
						</Button>
					</li>
				) : null}
				{sessions.isPending ? (
					<li className="text-muted-foreground px-4 py-6 text-center text-sm">
						Loading…
					</li>
				) : null}
			</ul>
		</section>
	);
}
