import { ArrowRightIcon, RssIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ComponentProps, ComponentType, ReactNode } from "react";

import { BirthdayBand } from "@/components/birthday/birthday-band";
import { OpenSection } from "@/components/core/open-section";
import type { HomeResponse } from "@/components/core/types";
import { SeasonalSeparator } from "@/components/seasonal/seasonal-separator";
import type { BrowserResponse } from "@/components/servers/types";
import { apiGet, apiGetOrNull } from "@/lib/api";
import { formatNumber } from "@/lib/format";
import { getMe } from "@/lib/session";

import type { ActivityFeed } from "./feed";
import { HomeRail, LiveDot, liveTotals } from "./home-rail";
import type { FeedPage, HomePanel } from "./types";

async function safe<T>(fn: () => Promise<T>): Promise<T | null> {
	try {
		return await fn();
	} catch {
		return null;
	}
}

function Title({
	children,
	action,
}: {
	children: ReactNode;
	action?: ReactNode;
}) {
	return (
		<div className="flex items-end justify-between gap-3 px-4 pb-3">
			<h1 className="font-display text-[clamp(1.75rem,8.6vw,2.5rem)] leading-[0.95] font-extrabold uppercase">
				{children}
			</h1>
			{action}
		</div>
	);
}

/**
 * The timeline: public feed in the middle column, live servers / news /
 * community numbers in the right column (from `xl`). `/` (signed in) and
 * `/activity` share it, both titled Home. Signed-out visitors of `/` get the
 * landing page instead (components/landing); `/activity` is their way to the feed.
 * `Feed` is ActivityFeed, or ActivityFeedChunk (./feed-chunk) on `/`, where
 * signed-out visitors get the landing and should not download the feed.
 */
export async function Timeline({
	Feed,
	variant,
}: {
	Feed: ComponentType<ComponentProps<typeof ActivityFeed>>;
	variant: "home" | "activity";
}) {
	const [me, home, initial, panel, servers] = await Promise.all([
		getMe(),
		apiGetOrNull<HomeResponse>("/api/core/home"),
		safe(() => apiGet<FeedPage>("/api/social/feed", { limit: 25 })),
		safe(() => apiGet<HomePanel>("/api/social/home")),
		safe(() => apiGet<BrowserResponse>("/api/servers")),
	]);
	const totals = liveTotals(servers);

	const heading = (
		<Title
			action={
				<a
					className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring inline-flex items-center gap-1.5 self-center rounded-full px-3 py-1 text-sm font-semibold transition-colors outline-none focus-visible:ring-2"
					href="/api/social/rss/activity"
				>
					<RssIcon aria-hidden="true" className="size-4" /> RSS
				</a>
			}
		>
			Home
		</Title>
	);

	return (
		<div className="flex md:px-2" data-quiet-narrow="">
			<div className="relative min-w-0 flex-1">
				{variant === "home" ? (
					// The string starts after the title, so no bulb hangs on "Home",
					// and hangs from the top of the window, above the page gap.
					<SeasonalSeparator
						className="left-48 hidden lg:block"
						drift={false}
						edge="top"
						pageTop
					/>
				) : null}
				{heading}
				{home?.viewer?.needsSetup ? (
					<Link
						className="group bg-brand/10 hover:bg-brand/15 focus-visible:ring-ring mx-4 mb-2 flex items-center justify-between gap-3 rounded-2xl px-4 py-3 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset"
						href={"/setup" as Route}
					>
						<span>
							<span className="block text-[15px] font-bold">
								Welcome to the new site
							</span>
							<span className="text-muted-foreground block text-sm">
								Take a quick tour of what changed and set up your profile.
							</span>
						</span>
						<span className="text-brand-text inline-flex shrink-0 items-center gap-1 text-sm font-bold">
							Get started
							<ArrowRightIcon
								aria-hidden="true"
								className="size-4 transition-transform group-hover:translate-x-0.5"
							/>
						</span>
					</Link>
				) : null}
				{variant === "home" ? (
					<BirthdayBand
						birthdays={home?.birthdays}
						viewer={
							me && home?.viewer
								? {
										birthday: home.viewer.birthday,
										name: me.profile?.name || me.user.name,
										steamId: me.user.steamId,
									}
								: null
						}
					/>
				) : null}
				{/* The right column is hidden below xl: keep its headline here,
				    while the server list is open. */}
				<OpenSection href="/servers">
					<Link
						className="bg-muted/60 hover:bg-muted focus-visible:ring-ring mx-4 mb-1 flex items-center gap-2.5 rounded-full px-4 py-2.5 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset xl:hidden"
						// The quiet look has no right column: this line shows on wide screens too.
						data-quiet-flat=""
						data-quiet-show=""
						href="/servers"
					>
						<LiveDot />
						<span className="min-w-0 flex-1 truncate">
							<span className="font-bold">
								{formatNumber(totals.players)} playing
							</span>{" "}
							<span className="text-muted-foreground">
								on {formatNumber(totals.servers)} servers right now
							</span>
						</span>
						<ArrowRightIcon
							aria-hidden="true"
							className="text-muted-foreground size-4"
						/>
					</Link>
				</OpenSection>
				<Feed initial={initial ?? undefined} showComposer showScope />
			</div>
			<aside className="hidden w-[380px] shrink-0 xl:block" data-side-panel="">
				<div className="sticky top-(--page-top) max-h-[calc(100svh-var(--page-top))] [scrollbar-gutter:stable] overflow-y-auto overscroll-contain pr-1.5 pl-5">
					<HomeRail
						announcements={variant}
						home={home}
						panel={panel}
						servers={servers}
						signedIn={Boolean(me)}
					/>
				</div>
			</aside>
		</div>
	);
}
