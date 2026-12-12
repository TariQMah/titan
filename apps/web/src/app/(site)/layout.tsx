import type { SiteAlerts } from "@hype/contracts/admin";
// The provider module itself: a server component importing the sidebar
// barrel (a "use client" module) would ship every sidebar part with the shell.
import { SidebarProvider } from "@hype/ui/components/sidebar/provider";
import type { ReactNode } from "react";
import { SiteAlertFloat } from "@/components/admin/site-alert";
import { PresenceHeartbeat } from "@/components/core/presence-heartbeat";
import { NotifyLayer } from "@/components/notify/notify-layer";
import { SeasonalLayer } from "@/components/seasonal/seasonal-layer";
import { AppSidebar } from "@/components/site/app-sidebar";
import { BottomTabs } from "@/components/site/bottom-tabs";
import { LookSync } from "@/components/site/look-sync";
import { PublicFooter } from "@/components/site/public-footer";
import { SeenBadges } from "@/components/site/seen-badges";
import { MAIN_CONTENT_ID, SkipLink } from "@/components/site/skip-link";
import { SkulletShell } from "@/components/site/skullet-shell";
import { PageBackgroundLayer } from "@/components/tf2/backdrop/page-background";
import { apiGetPublicOrNull } from "@/lib/api";

/** Public site alerts for the first HTML (no post-hydration layout shift). */
async function loadAlerts(): Promise<SiteAlerts | null> {
	try {
		return await apiGetPublicOrNull<SiteAlerts>("/api/admin/alerts");
	} catch {
		return null; // the client query retries
	}
}

/**
 * App shell, without a frame or rules: the content column sits in the middle
 * of the window and the navigation rail (nav from src/config/nav.ts) is an
 * icon column fixed to the left edge, which opens over the page on hover. The
 * column keeps the rail's closed width free on the left, and from `xl` on the
 * right too, so it is centred in the window, not in what the rail leaves.
 * A page that wants the full width marks an element with `data-shell-wide`.
 * "Boxed layout" in Settings (`data-boxed` on <html>) narrows the column.
 * Phones have no header: one floating bar at the bottom (bottom-tabs.tsx),
 * whose last button opens the nav and the account as a drawer.
 * Announcements are never a strip on top of the page: a page with a right
 * column shows them there (SiteAlertRail), and everywhere else they are a
 * pill in the bottom right corner that opens a card (SiteAlertFloat).
 * `--rail-pad` is the rail's gap to the screen edge; `--shell-chrome` is the
 * height the phone bar and the screen's safe areas take, for full-height pages.
 * `--page-top` is the space above every page's first heading or panel (24px
 * on a phone, 40px from `md`). It lives here, on <main>, once: pages add no
 * top space of their own. Only a full-screen scene that fills the window
 * edge to edge opts out, with PAGE_FLUSH (components/site/page-header.tsx),
 * and keeps its own words clear of the top. A full-height page
 * subtracts `--page-top` as well as `--shell-chrome`.
 * The public reading pages (help, news, legal) end with the site footer
 * (PublicFooter); app pages do not.
 */
export default async function SiteLayout({
	children,
}: {
	children: ReactNode;
}) {
	const alerts = await loadAlerts();
	return (
		<SkulletShell>
			<SidebarProvider className="[--page-top:1.5rem] [--rail-pad:1rem] [--shell-chrome:calc(5rem+env(safe-area-inset-top)+env(safe-area-inset-bottom))] min-[1700px]:[--rail-pad:2.5rem] md:[--page-top:2.5rem] md:[--shell-chrome:0rem]">
				<SkipLink />
				<PageBackgroundLayer />
				<AppSidebar />
				<div
					className="group/shell relative flex min-w-0 flex-1 flex-col pt-[env(safe-area-inset-top)] pb-[calc(5rem+env(safe-area-inset-bottom))] md:pt-0 md:pb-0 md:pl-[calc(var(--rail-pad)+4rem)] xl:pr-[calc(var(--rail-pad)+4rem)] has-data-shell-wide:xl:pr-0"
					data-shell=""
				>
					<div className="shell-column mx-auto flex w-full max-w-6xl flex-1 flex-col has-data-shell-wide:max-w-none">
						<SiteAlertFloat initial={alerts} />
						<main
							className="flex-1 pt-(--page-top) outline-none has-data-page-flush:pt-0"
							id={MAIN_CONTENT_ID}
							tabIndex={-1}
						>
							{children}
						</main>
						<PublicFooter />
					</div>
					<PresenceHeartbeat />
					<NotifyLayer />
					<LookSync />
					<SeenBadges />
					<SeasonalLayer />
				</div>
				<BottomTabs />
			</SidebarProvider>
		</SkulletShell>
	);
}
