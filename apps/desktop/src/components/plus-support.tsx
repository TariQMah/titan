import { PLUS_SUPPORT } from "@hype/contracts/plus-support";

import { useAccount, useCommand } from "../lib/queries";

/**
 * The Titan+ line under the server list (same words as the site,
 * packages/contracts plus-support.ts). Subscribers read a thank-you; nothing
 * shows until the account is known, so it never flashes the upsell.
 */
export function PlusSupport() {
	const account = useAccount();
	const openSite = useCommand("open_site");
	if (account.isPending) {
		return null;
	}
	if (account.data?.plus) {
		return (
			<p
				className="text-muted-foreground px-1 text-xs"
				data-plus-support="thanks"
			>
				{PLUS_SUPPORT.thanks}
			</p>
		);
	}
	return (
		<p
			className="text-muted-foreground px-1 text-xs"
			data-plus-support="upsell"
		>
			{PLUS_SUPPORT.lead}{" "}
			<button
				className="text-foreground hover:text-brand-text focus-visible:ring-ring rounded-sm font-semibold underline underline-offset-2 transition-colors outline-none focus-visible:ring-2"
				onClick={() => openSite.mutate({ path: PLUS_SUPPORT.href })}
				type="button"
			>
				{PLUS_SUPPORT.cta}
			</button>{" "}
			{PLUS_SUPPORT.rest}
		</p>
	);
}
