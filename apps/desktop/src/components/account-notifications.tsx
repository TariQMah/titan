import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import {
	BellIcon,
	CheckCheckIcon,
	ExternalLinkIcon,
	RefreshCwIcon,
} from "lucide-react";

import { timeAgo } from "../lib/format";
import { keys, useCommand } from "../lib/queries";
import { call, errorMessage } from "../lib/tauri";
import type { NotificationItem } from "../lib/types";

function Row({
	item,
	onOpen,
}: {
	item: NotificationItem;
	onOpen: (item: NotificationItem) => void;
}) {
	const inner = (
		<>
			<span
				aria-hidden
				className={cn(
					"mt-1.5 size-2 shrink-0 rounded-full",
					item.read ? "bg-transparent" : "bg-brand"
				)}
			/>
			<span className="min-w-0 flex-1">
				<span className={cn("block text-sm", !item.read && "font-medium")}>
					{item.title}
					{item.read ? null : <span className="sr-only"> (unread)</span>}
				</span>
				{item.message ? (
					<span className="text-muted-foreground block truncate text-sm">
						{item.message}
					</span>
				) : null}
			</span>
			<span className="text-muted-foreground shrink-0 text-xs">
				{timeAgo(item.createdAt)}
			</span>
			{item.href ? (
				<ExternalLinkIcon
					aria-hidden
					className="text-muted-foreground mt-0.5 size-3.5 shrink-0"
				/>
			) : null}
		</>
	);
	// A row does something only when it links somewhere or is still unread.
	if (!(item.href || !item.read)) {
		return <li className="flex items-start gap-3 px-4 py-3">{inner}</li>;
	}
	return (
		<li>
			<button
				className="hover:bg-accent/60 flex w-full items-start gap-3 px-4 py-3 text-left transition-colors"
				onClick={() => onOpen(item)}
				title={item.href ? "Open on titan.tf" : "Mark as read"}
				type="button"
			>
				{inner}
			</button>
		</li>
	);
}

/** The latest notifications: open one on titan.tf, mark read, mark all read. */
export function AccountNotifications({ unread }: { unread: number }) {
	const notifications = useQuery({
		queryFn: () => call("get_notifications"),
		queryKey: keys.notifications,
	});
	const markRead = useCommand("mark_notifications_read", [
		keys.notifications,
		keys.account,
	]);
	const openSite = useCommand("open_site");

	const onOpen = (item: NotificationItem) => {
		if (!item.read) {
			markRead.mutate({ ids: [item.id] });
		}
		if (item.href) {
			openSite.mutate({ path: item.href });
		}
	};

	return (
		<section className="space-y-2">
			<div className="flex items-center justify-between gap-2">
				<h2 className="flex items-center gap-2 text-sm font-medium">
					<BellIcon className="size-4" />
					Notifications
					{unread > 0 ? (
						<Badge variant="secondary">{unread} unread</Badge>
					) : null}
				</h2>
				<div className="flex gap-1">
					{unread > 0 ? (
						<Button
							disabled={markRead.isPending}
							onClick={() => markRead.mutate({ all: true })}
							size="sm"
							variant="ghost"
						>
							<CheckCheckIcon />
							Mark all read
						</Button>
					) : null}
					<Button
						onClick={() => openSite.mutate({ path: "/notifications" })}
						size="sm"
						variant="ghost"
					>
						<ExternalLinkIcon />
						See all
					</Button>
				</div>
			</div>
			<ul className="divide-y overflow-hidden rounded-lg border">
				{(notifications.data ?? []).map((n) => (
					<Row item={n} key={n.id} onOpen={onOpen} />
				))}
				{notifications.isError ? (
					<li
						className="flex items-center justify-between gap-4 px-4 py-3 text-sm"
						role="alert"
					>
						<span className="text-destructive">
							Couldn't load notifications: {errorMessage(notifications.error)}
						</span>
						<Button
							onClick={() => notifications.refetch()}
							size="sm"
							variant="outline"
						>
							<RefreshCwIcon />
							Try again
						</Button>
					</li>
				) : null}
				{notifications.data?.length === 0 ? (
					<li className="text-muted-foreground px-4 py-6 text-center text-sm">
						You're all caught up.
					</li>
				) : null}
				{notifications.isPending ? (
					<li className="text-muted-foreground px-4 py-6 text-center text-sm">
						Loading…
					</li>
				) : null}
			</ul>
		</section>
	);
}
