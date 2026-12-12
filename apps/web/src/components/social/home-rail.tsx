import { cn } from "@hype/ui/lib/utils";
import { ArrowRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { SiteAlertRail } from "@/components/admin/site-alert-rail";
import { DOCS_URL } from "@/components/core/docs-link";
import { Flag } from "@/components/core/flag";
import { OpenSection } from "@/components/core/open-section";
import type { HomeResponse } from "@/components/core/types";
import { SnowCap } from "@/components/seasonal/snow-cap";
import type { BrowserResponse, ServerView } from "@/components/servers/types";
import { formatNumber } from "@/lib/format";
import { AuthorAvatar, profileHref } from "./author";
import { CommunityStats } from "./community-stats";
import { DailyCard } from "./daily-card";
import { PlusUpsell } from "./plus-upsell";
import type { HomePanel } from "./types";

const fmtDate = (iso: string) =>
	new Date(iso).toLocaleDateString("en-US", {
		day: "numeric",
		month: "short",
	});

/** A block of the right column: filled, borderless, with a display heading. */
export function RailBlock({
	title,
	action,
	children,
	className,
}: {
	title: ReactNode;
	action?: ReactNode;
	children: ReactNode;
	className?: string;
}) {
	return (
		<section className={cn("bg-muted/60 relative rounded-2xl p-4", className)}>
			<SnowCap />
			<div className="mb-3 flex items-baseline justify-between gap-3">
				<h2 className="font-display text-[22px] leading-none font-extrabold uppercase">
					{title}
				</h2>
				{action}
			</div>
			{children}
		</section>
	);
}

/** Servers that answer right now, fullest first. */
export function liveServers(data: BrowserResponse | null): ServerView[] {
	return (data?.servers ?? [])
		.filter((server) => server.live && server.state)
		.sort((a, b) => (b.state?.players ?? 0) - (a.state?.players ?? 0));
}

/** Players and servers across every region (the "ALL" aggregate). */
export function liveTotals(data: BrowserResponse | null): {
	players: number;
	servers: number;
} {
	const all = data?.regions.find((region) => region.region === "ALL");
	return { players: all?.players ?? 0, servers: all?.servers ?? 0 };
}

export function LiveDot() {
	return (
		<span aria-hidden="true" className="relative flex size-2.5 shrink-0">
			<span className="bg-success absolute inline-flex size-full animate-ping rounded-full opacity-60" />
			<span className="bg-success relative inline-flex size-2.5 rounded-full" />
		</span>
	);
}

function ServerRow({ server }: { server: ServerView }) {
	const players = server.state?.players ?? 0;
	const slots = server.state?.slots ?? 0;
	const fill = slots > 0 ? Math.min(100, (players / slots) * 100) : 0;
	return (
		<li>
			<Link
				className="hover:bg-background/70 focus-visible:ring-ring -mx-2 block rounded-xl px-2 py-2 transition-colors outline-none focus-visible:ring-2"
				href={"/servers" as Route}
				prefetch={false}
			>
				<div className="flex items-baseline justify-between gap-3">
					<span className="min-w-0 truncate text-sm font-semibold">
						<Flag className="mr-1.5" code={server.flagId || server.countryId} />
						{server.state?.hostname || server.address}
					</span>
					<span className="shrink-0 font-mono text-sm font-bold">
						{players}
						<span className="text-muted-foreground font-normal">/{slots}</span>
					</span>
				</div>
				<div className="mt-1 flex items-center gap-3">
					<span className="text-muted-foreground min-w-0 flex-1 truncate text-xs">
						{server.state?.mapName || server.state?.map || "Loading map"}
					</span>
					<span
						aria-hidden="true"
						className="bg-foreground/10 h-1 w-20 shrink-0 overflow-hidden rounded-full"
					>
						<span
							className="bg-brand block h-full rounded-full"
							style={{ width: `${fill}%` }}
						/>
					</span>
				</div>
			</Link>
		</li>
	);
}

const FOOTER_LINKS = [
	{ href: "/terms", title: "Terms" },
	{ href: "/privacy", title: "Privacy" },
	{ href: "/rules", title: "Rules" },
	{ href: "/help", title: "Help" },
] as const;

/**
 * Right column of the timeline: announcements first, then what is live right
 * now (servers while the server list is open, people), news and the
 * community numbers. All figures come from the API. `announcements` is the page: `/` also shows its own one.
 */
export function HomeRail({
	announcements,
	home,
	panel,
	servers,
	signedIn,
}: {
	announcements: "home" | "activity";
	home: HomeResponse | null;
	panel: HomePanel | null;
	servers: BrowserResponse | null;
	signedIn: boolean;
}) {
	const live = liveServers(servers).slice(0, 5);
	const totals = liveTotals(servers);
	const news = panel
		? [
				...panel.news.blogs.map((b) => ({
					banner: b.banner,
					date: b.publishedAt,
					href: `/blog/${b.id}` as Route,
					id: `b${b.id}`,
					kind: "Blog",
					title: b.title,
				})),
				...panel.news.patches.map((p) => ({
					banner: p.banner,
					date: p.publishedAt,
					href: `/patches/${encodeURIComponent(p.number)}` as Route,
					id: `p${p.id}`,
					kind: "Patch notes",
					title: `Patch ${p.number}${p.title ? ` (${p.title})` : ""}`,
				})),
			]
				.sort((a, b) => b.date.localeCompare(a.date))
				.slice(0, 4)
		: [];
	const online = home?.online.users ?? [];

	return (
		<div className="space-y-4">
			<SiteAlertRail home={announcements === "home"} />
			<OpenSection href="/servers">
				<RailBlock
					action={
						<Link
							className="text-brand-text flex shrink-0 items-center gap-1 text-xs font-semibold hover:underline"
							href="/servers"
						>
							All servers{" "}
							<ArrowRightIcon aria-hidden="true" className="size-3" />
						</Link>
					}
					title={
						<span className="flex items-center gap-2">
							<LiveDot />
							{formatNumber(totals.players)} playing now
						</span>
					}
				>
					{live.length > 0 ? (
						<ul>
							{live.map((server) => (
								<ServerRow key={server.id} server={server} />
							))}
						</ul>
					) : (
						<p className="text-muted-foreground text-sm">
							No server is reporting right now.
						</p>
					)}
				</RailBlock>
			</OpenSection>

			{signedIn ? (
				<>
					<DailyCard />
					<PlusUpsell />
				</>
			) : null}

			{news.length > 0 ? (
				<RailBlock title="News">
					<ul className="space-y-3">
						{news.map((n) => (
							<li key={n.id}>
								<Link
									className="group focus-visible:ring-ring flex items-center gap-3 rounded-xl outline-none focus-visible:ring-2"
									href={n.href}
								>
									<span className="min-w-0 flex-1">
										<span className="text-muted-foreground block text-xs">
											{n.kind} · {fmtDate(n.date)}
										</span>
										<span className="line-clamp-2 text-sm leading-snug font-semibold group-hover:underline">
											{n.title}
										</span>
									</span>
									{n.banner ? (
										// biome-ignore lint/performance/noImgElement: banners are uploads on arbitrary hosts
										<img
											alt=""
											className="h-14 w-20 shrink-0 rounded-lg object-cover"
											height={56}
											loading="lazy"
											src={n.banner}
											width={80}
										/>
									) : null}
								</Link>
							</li>
						))}
					</ul>
				</RailBlock>
			) : null}

			{home ? (
				<RailBlock title="The community">
					<CommunityStats
						newToday={home.stats.newUsers.day}
						players={home.stats.totalUsers}
						visitorsToday={home.stats.webUsers.day}
					/>
					{online.length > 0 ? (
						<div className="mt-5">
							<p className="text-muted-foreground mb-2 text-xs">
								{formatNumber(home.online.count)} on the website right now
							</p>
							<div className="flex flex-wrap gap-1.5">
								{online.slice(0, 18).map((u) => (
									<Link
										aria-label={u.name}
										href={profileHref(u.steamId)}
										key={u.steamId}
										prefetch={false}
										title={`${u.name} · Level ${u.level}`}
									>
										<AuthorAvatar author={{ ...u, plus: false }} />
									</Link>
								))}
							</div>
						</div>
					) : null}
					<Link
						className="text-brand-text mt-3 inline-flex items-center gap-1 text-xs font-semibold hover:underline"
						href="/stats"
					>
						More statistics{" "}
						<ArrowRightIcon aria-hidden="true" className="size-3" />
					</Link>
				</RailBlock>
			) : null}

			<nav
				aria-label="Legal"
				className="text-muted-foreground flex flex-wrap gap-x-3 gap-y-1 px-4 pb-6 text-xs"
			>
				{FOOTER_LINKS.map((link) => (
					<Link
						className="hover:text-foreground hover:underline"
						href={link.href}
						key={link.href}
					>
						{link.title}
					</Link>
				))}
				<a
					className="hover:text-foreground hover:underline"
					href={DOCS_URL}
					rel="noopener"
					target="_blank"
				>
					Docs
				</a>
				<span>© {new Date().getFullYear()} titan.tf</span>
			</nav>
		</div>
	);
}
