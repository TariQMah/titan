import { RssIcon } from "lucide-react";
import { LiveBadge } from "@/components/forum/forum-list-page";
import { ForumMobileNav } from "@/components/forum/forum-mobile-nav";
import { ForumNav } from "@/components/forum/forum-nav";
import {
	SAMPLE_CATEGORIES,
	SAMPLE_PINNED,
	SAMPLE_THREADS,
} from "@/components/forum/samples";
import { PinnedThreadCard } from "@/components/forum/thread-card";
import { ThreadRows } from "@/components/forum/thread-feed";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { LoadingPart } from "@/components/site/skullet";

/**
 * The forum's own layout (ForumListPage) drawn from layout samples, which
 * Skullet measures into its skeleton and never shows: a bar per line and a
 * block per picture and control, so nothing moves when the threads land.
 */
export default function ForumLoading() {
	return (
		<PageContainer>
			<LoadingPart id="forum-feed" label="Loading the forum" loading>
				<PageHeader
					actions={
						<span className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-sm">
							<RssIcon className="size-4" />
							RSS
						</span>
					}
					description="Discussions, guides, suggestions and announcements."
					title="Community Forum"
				/>
				<ForumMobileNav
					activeCategory={null}
					activeFeed="overview"
					categories={SAMPLE_CATEGORIES}
				/>
				<div className="grid grid-cols-[minmax(0,1fr)] gap-6 md:grid-cols-[200px_minmax(0,1fr)]">
					<aside className="hidden md:block md:self-start">
						<ForumNav
							activeCategory={null}
							activeFeed="overview"
							categories={SAMPLE_CATEGORIES}
						/>
					</aside>
					<section className="min-w-0 space-y-4">
						<div className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2">
							{SAMPLE_PINNED.map((t) => (
								<PinnedThreadCard key={t.id} thread={t} />
							))}
						</div>
						<div className="flex items-center justify-between">
							<h2 className="text-sm font-medium">Overview</h2>
							<LiveBadge />
						</div>
						<ThreadRows threads={SAMPLE_THREADS} />
					</section>
				</div>
			</LoadingPart>
		</PageContainer>
	);
}
