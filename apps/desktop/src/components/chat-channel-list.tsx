import type { ChatChannel } from "@hype/contracts/chat";
import { cn } from "cn";
import { SearchIcon } from "lucide-react";
import { useState } from "react";

import { channelPreview, isUnread, matchesSearch } from "../lib/chat";
import { useReadMarks } from "../lib/chat-store";
import { timeAgo } from "../lib/format";
import { ChannelAvatar } from "./chat-parts";

/** "3m", "2h", "now": the time beside a channel's newest message. */
const AGO_SUFFIX = / ago$/u;
const shortAgo = (iso: string) =>
	timeAgo(iso).replace(AGO_SUFFIX, "").replace("just now", "now");

const ROW =
	"flex shrink-0 items-center gap-3 rounded-2xl text-left size-14 justify-center min-[1000px]:h-auto min-[1000px]:w-full min-[1000px]:justify-start min-[1000px]:px-3 min-[1000px]:py-2.5";

/** The unread dot, on the avatar in the rail and at the row's end otherwise. */
function UnreadDot({ className }: { className?: string }) {
	return (
		<span
			aria-hidden="true"
			className={cn("bg-brand size-2.5 shrink-0 rounded-full", className)}
		/>
	);
}

/**
 * Channels on a card, like the website's list pane: a search pill on top,
 * then rows with a round avatar, the name, the newest line and its time, and
 * a brand dot when there is something new. Servers that are offline stay
 * listed, dimmed, as on the website. Below 1000 px wide it is a 72 px rail of
 * avatars (names stay the buttons' accessible names and tooltips).
 */
export function ChannelList({
	channels,
	onSelect,
	selected,
}: {
	channels: ChatChannel[];
	onSelect: (id: string) => void;
	selected: string;
}) {
	const [query, setQuery] = useState("");
	const read = useReadMarks();
	const shown = channels.filter((c) => matchesSearch(c, query));
	return (
		<nav
			aria-label="Chat channels"
			className="bg-card flex w-[72px] shrink-0 flex-col gap-1 overflow-hidden rounded-2xl py-2 min-[1000px]:w-[280px]"
		>
			<label className="bg-input focus-within:ring-ring mx-3 mb-1 hidden h-10 shrink-0 items-center gap-2 rounded-full px-3.5 focus-within:ring-2 min-[1000px]:flex">
				<SearchIcon
					aria-hidden="true"
					className="text-muted-foreground size-4 shrink-0"
				/>
				<input
					aria-label="Search servers"
					className="placeholder:text-muted-foreground min-w-0 flex-1 bg-transparent text-sm outline-none"
					onChange={(event) => setQuery(event.target.value)}
					placeholder="Search servers"
					type="search"
					value={query}
				/>
			</label>
			<ul className="flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto px-2 min-[1000px]:items-stretch">
				{shown.length === 0 ? (
					<li className="text-muted-foreground px-3 py-6 text-center text-sm">
						No servers match "{query.trim()}".
					</li>
				) : null}
				{shown.map((c) => {
					const unread = c.id !== selected && isUnread(c, read[c.id]);
					if (!c.joinable) {
						return (
							<li
								className={cn(ROW, "opacity-60")}
								key={c.id}
								title={`${c.name}: server is offline`}
							>
								<ChannelAvatar channel={c} />
								<span className="min-w-0 flex-1 max-[999px]:sr-only">
									<span className="block truncate text-[15px] font-semibold">
										{c.name}
									</span>
									<span className="text-muted-foreground block truncate text-sm">
										Unavailable · server is offline
									</span>
								</span>
							</li>
						);
					}
					return (
						<li className="contents" key={c.id}>
							<button
								aria-current={c.id === selected ? "true" : undefined}
								aria-label={unread ? `${c.name}, unread` : c.name}
								className={cn(
									ROW,
									"focus-visible:ring-ring relative transition-colors outline-none focus-visible:ring-2",
									c.id === selected ? "bg-tint" : "hover:bg-tint"
								)}
								onClick={() => onSelect(c.id)}
								title={c.name}
								type="button"
							>
								<ChannelAvatar channel={c} />
								{unread ? (
									<UnreadDot className="ring-card absolute top-2.5 right-2.5 ring-2 min-[1000px]:hidden" />
								) : null}
								<span className="min-w-0 flex-1 max-[999px]:sr-only">
									<span className="flex items-baseline justify-between gap-2">
										<span className="truncate text-[15px] font-semibold">
											{c.name}
										</span>
										{c.last ? (
											<span className="text-muted-foreground shrink-0 text-xs tabular-nums">
												{shortAgo(c.last.at)}
											</span>
										) : null}
									</span>
									<span className="flex items-center gap-2">
										<span
											className={cn(
												"block min-w-0 flex-1 truncate text-sm",
												unread
													? "text-foreground font-medium"
													: "text-muted-foreground"
											)}
										>
											{channelPreview(c)}
										</span>
										{unread ? (
											<UnreadDot className="max-[999px]:hidden" />
										) : null}
									</span>
								</span>
							</button>
						</li>
					);
				})}
			</ul>
		</nav>
	);
}
