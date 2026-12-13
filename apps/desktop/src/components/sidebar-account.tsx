import {
	Avatar,
	AvatarFallback,
	AvatarImage,
} from "@hype/ui/components/avatar";
import { Button } from "@hype/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import {
	ChevronsUpDownIcon,
	CloudOffIcon,
	ExternalLinkIcon,
	LogInIcon,
	LogOutIcon,
	SettingsIcon,
} from "lucide-react";

import { shownImage } from "../lib/images";
import { keys, useAccount, useCommand } from "../lib/queries";

/**
 * Sidebar footer: who is signed in, with their profile, settings and sign
 * out; when signed out, a way to the sign-in card on the Account page.
 */
export function SidebarAccount({
	onOpenAccount,
	onOpenSettings,
}: {
	onOpenAccount: () => void;
	onOpenSettings: () => void;
}) {
	const account = useAccount();
	const openSite = useCommand("open_site");
	const signOut = useCommand("sign_out", [keys.account]);
	const me = account.data;

	if (account.isPending) {
		return <div className="h-11" />;
	}
	// get_account is null only without a session (or on a 401). An error means
	// Titan is unreachable and the session is kept, so offering sign-in here
	// would replace a working session (same rule as the Account page).
	if (account.isError && me === undefined) {
		return (
			<Button
				className="w-full justify-start rounded-full"
				onClick={onOpenAccount}
				variant="ghost"
			>
				<CloudOffIcon data-icon="inline-start" />
				Can't reach Titan
			</Button>
		);
	}
	if (!me) {
		return (
			<Button
				className="w-full justify-start rounded-full"
				onClick={onOpenAccount}
				variant="ghost"
			>
				<LogInIcon data-icon="inline-start" />
				Sign in
			</Button>
		);
	}
	const { steamId } = me.user;
	const avatar = shownImage(me.user.image);
	return (
		<DropdownMenu>
			<DropdownMenuTrigger className="hover:bg-foreground/[0.04] data-popup-open:bg-foreground/[0.06] flex h-11 w-full items-center gap-2.5 rounded-full px-1.5 text-left transition-colors">
				{/* The name is the visible label (axe label-content-name-mismatch);
				    the initial in the avatar would only repeat it. */}
				<Avatar aria-hidden className="size-8">
					{avatar ? (
						<AvatarImage alt="" referrerPolicy="no-referrer" src={avatar} />
					) : null}
					<AvatarFallback>
						{me.user.name.slice(0, 1).toUpperCase()}
					</AvatarFallback>
				</Avatar>
				<span className="min-w-0 flex-1 truncate text-sm font-medium">
					<span className="sr-only">Account menu for </span>
					{me.user.name}
				</span>
				<ChevronsUpDownIcon className="text-muted-foreground mr-1.5 size-4" />
			</DropdownMenuTrigger>
			<DropdownMenuContent className="w-56" side="top">
				{steamId ? (
					<DropdownMenuItem
						onClick={() => openSite.mutate({ path: `/u/${steamId}` })}
					>
						<ExternalLinkIcon />
						Profile on titan.tf
					</DropdownMenuItem>
				) : null}
				<DropdownMenuItem onClick={onOpenSettings}>
					<SettingsIcon />
					Settings
				</DropdownMenuItem>
				<DropdownMenuSeparator />
				<DropdownMenuItem
					disabled={signOut.isPending}
					onClick={() => signOut.mutate(undefined)}
					variant="destructive"
				>
					<LogOutIcon />
					Sign out
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
