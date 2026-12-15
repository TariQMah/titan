import type { EmoteItem } from "@hype/contracts/chat";
import { Button } from "@hype/ui/components/button";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@hype/ui/components/popover";
import { ScrollArea } from "@hype/ui/components/scroll-area";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { SettingsIcon, SmileIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { shownImage } from "../lib/images";
import { call, errorMessage } from "../lib/tauri";

// The emote menu, laid out like the website's (chat/emote-popover.tsx):
// My Emotes, My Favourites, All Emotes, and "Manage emotes" on titan.tf.

export const EMOTES_QUERY_KEY = ["chat", "emotes"] as const;

export function useEmotes() {
	return useQuery({
		queryFn: () => call("chat_emotes"),
		queryKey: EMOTES_QUERY_KEY,
		staleTime: 60_000,
	});
}

function EmoteGrid({
	items,
	onPick,
	title,
}: {
	items: EmoteItem[];
	onPick: (name: string) => void;
	title: string;
}) {
	return (
		<div className="space-y-1.5">
			<p className="text-muted-foreground text-xs font-medium">{title}</p>
			{items.length === 0 ? (
				<p className="text-muted-foreground text-xs">None yet.</p>
			) : (
				<div className="grid grid-cols-8 gap-1">
					{items.map((emote) => {
						const src = shownImage(emote.image);
						return (
							<button
								aria-label={`:${emote.name}:`}
								className="hover:bg-muted focus-visible:ring-ring flex size-8 items-center justify-center rounded-md outline-none focus-visible:ring-2"
								key={emote.id}
								onClick={() => onPick(emote.name)}
								title={`:${emote.name}:`}
								type="button"
							>
								{src ? (
									// biome-ignore lint/performance/noImgElement: a Vite app, no next/image; emotes from titan media only (lib/images.ts)
									<img
										alt=""
										className="size-6 object-contain"
										decoding="async"
										height={24}
										loading="lazy"
										referrerPolicy="no-referrer"
										src={src}
										width={24}
									/>
								) : (
									<span className="text-muted-foreground truncate text-[10px]">
										{emote.name}
									</span>
								)}
							</button>
						);
					})}
				</div>
			)}
		</div>
	);
}

function EmotesLoading() {
	return (
		<div
			aria-busy="true"
			aria-label="Loading emotes"
			className="space-y-3"
			role="status"
		>
			{["My Emotes", "My Favourites", "All Emotes"].map((title) => (
				<div className="space-y-1.5" key={title}>
					<p className="text-muted-foreground text-xs font-medium">{title}</p>
					<div className="grid grid-cols-8 gap-1">
						{Array.from({ length: 8 }, (_, i) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: fixed loading cells
							<Skeleton className="size-8 rounded-md" key={i} />
						))}
					</div>
				</div>
			))}
		</div>
	);
}

/**
 * The composer's emote button: picking one inserts `:name:` at the cursor.
 * `className` styles the round trigger.
 */
export function EmotePicker({
	className,
	onPick,
}: {
	className?: string;
	onPick: (token: string) => void;
}) {
	const [open, setOpen] = useState(false);
	const emotes = useEmotes();
	const items = emotes.data?.items;
	const pick = (name: string) => {
		onPick(`:${name}:`);
		setOpen(false);
	};
	const manage = () => {
		setOpen(false);
		call("open_site", { path: "/emotes" }).catch((error: unknown) =>
			toast.error(`Couldn't open emotes: ${errorMessage(error)}`)
		);
	};
	return (
		<Popover onOpenChange={setOpen} open={open}>
			<PopoverTrigger
				render={
					<Button
						aria-label="Emotes"
						className={className}
						size="icon-sm"
						type="button"
						variant="ghost"
					/>
				}
			>
				<SmileIcon />
			</PopoverTrigger>
			<PopoverContent align="start" className="w-80 p-0">
				<ScrollArea className="max-h-80">
					<div className="space-y-3 p-3">
						{emotes.isError ? (
							<div className="text-muted-foreground space-y-2 text-center text-xs">
								<p>Couldn't load emotes.</p>
								<Button
									onClick={() => emotes.refetch()}
									size="xs"
									variant="outline"
								>
									Retry
								</Button>
							</div>
						) : null}
						{items ? (
							<div className="space-y-3">
								<EmoteGrid
									items={items.filter((e) => e.mine)}
									onPick={pick}
									title="My Emotes"
								/>
								<EmoteGrid
									items={items.filter((e) => e.isFavourite)}
									onPick={pick}
									title="My Favourites"
								/>
								<EmoteGrid
									items={items.filter((e) => !(e.mine || e.isFavourite))}
									onPick={pick}
									title="All Emotes"
								/>
							</div>
						) : null}
						{items || emotes.isError ? null : <EmotesLoading />}
					</div>
				</ScrollArea>
				<div className="bg-tint p-1">
					<Button
						className="w-full justify-start"
						onClick={manage}
						size="sm"
						variant="ghost"
					>
						<SettingsIcon /> Manage emotes
					</Button>
				</div>
			</PopoverContent>
		</Popover>
	);
}
