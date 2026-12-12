import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import {
	Avatar,
	AvatarFallback,
	AvatarImage,
} from "@hype/ui/components/avatar";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { LogOutIcon, RefreshCwIcon, WifiOffIcon } from "lucide-react";

import { AccountNotifications } from "../components/account-notifications";
import { AccountSessions } from "../components/account-sessions";
import { PageBody, PageHeader, Stat } from "../components/page";
import { SignInPrompt } from "../components/sign-in-prompt";
import { formatCredits, formatNumber } from "../lib/format";
import { keys, useAccount, useCommand } from "../lib/queries";
import { errorMessage } from "../lib/tauri";

export function AccountPage() {
	const account = useAccount();
	const signOut = useCommand("sign_out", [keys.account]);
	const me = account.data;

	if (account.isPending) {
		return (
			<>
				<PageHeader title="Account" />
				<PageBody>
					<Skeleton className="h-40" />
				</PageBody>
			</>
		);
	}

	// A failed load (offline, 5xx) is not "signed out": `get_account` answers
	// null only without a session (or on a 401). Offering sign-in here would
	// replace — and revoke — a working session.
	if (account.isError && me === undefined) {
		return (
			<>
				<PageHeader title="Account" />
				<PageBody className="space-y-4">
					<Alert role="alert">
						<WifiOffIcon />
						<AlertTitle>Can't reach Titan</AlertTitle>
						<AlertDescription>
							<span className="block">
								Your session is kept. Retry once Titan is reachable again.
							</span>
							<span className="mt-1 block font-mono text-xs">
								{errorMessage(account.error)}
							</span>
						</AlertDescription>
					</Alert>
					<div className="flex gap-2">
						<Button
							disabled={account.isFetching}
							onClick={() => account.refetch()}
						>
							<RefreshCwIcon data-icon="inline-start" />
							Retry
						</Button>
						<Button
							disabled={signOut.isPending}
							onClick={() => signOut.mutate(undefined)}
							variant="outline"
						>
							<LogOutIcon data-icon="inline-start" />
							Sign out
						</Button>
					</div>
				</PageBody>
			</>
		);
	}

	if (!me) {
		return (
			<>
				<PageHeader
					description="Optional. Content and servers work without an account."
					title="Account"
				/>
				<PageBody className="flex items-center justify-center">
					<SignInPrompt
						text="Opens titan.tf in your browser. Your session is stored in the system keychain, never in plain files."
						title="Sign in with Steam"
					/>
				</PageBody>
			</>
		);
	}

	const { balances } = me;
	return (
		<>
			<PageHeader
				actions={
					<Button onClick={() => signOut.mutate(undefined)} variant="outline">
						<LogOutIcon data-icon="inline-start" />
						Sign out
					</Button>
				}
				title="Account"
			/>
			<PageBody className="space-y-6">
				<div className="flex items-center gap-4">
					<Avatar className="size-14">
						{me.user.image ? <AvatarImage alt="" src={me.user.image} /> : null}
						<AvatarFallback>
							{me.user.name.slice(0, 2).toUpperCase()}
						</AvatarFallback>
					</Avatar>
					<div>
						<div className="flex items-center gap-2">
							<h2 className="text-lg font-semibold">{me.user.name}</h2>
							<Badge variant="outline">Level {me.level}</Badge>
							{me.plus ? <Badge>Titan+</Badge> : null}
							{me.user.role === "user" ? null : (
								<Badge variant="outline">{me.user.role}</Badge>
							)}
						</div>
						<p className="selectable text-muted-foreground font-mono text-xs">
							{me.user.steamId}
						</p>
					</div>
				</div>
				<div className="grid grid-cols-4 gap-3">
					<Stat label="Credits" value={formatCredits(balances.credits ?? 0)} />
					<Stat label="Gems" value={formatNumber(balances.gems ?? 0)} />
					<Stat
						label="Lucky coins"
						value={formatNumber(balances.luckycoins ?? 0)}
					/>
					<Stat label="Tokens" value={formatNumber(balances.tokens ?? 0)} />
				</div>
				<AccountNotifications unread={me.unreadNotifications} />
				<AccountSessions />
			</PageBody>
		</>
	);
}
