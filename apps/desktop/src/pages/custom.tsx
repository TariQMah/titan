import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "@hype/ui/components/alert-dialog";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Skeleton } from "@hype/ui/components/skeleton";
import { Switch } from "@hype/ui/components/switch";
import { cn } from "cn";
import {
	FileIcon,
	FolderIcon,
	FolderOpenIcon,
	PackageIcon,
	Trash2Icon,
	TriangleAlertIcon,
} from "lucide-react";
import { useMemo, useState } from "react";
import type { BranchedMenuSection } from "../components/branched-menu";
import { BranchedMenu } from "../components/branched-menu";
import { BackupBar } from "../components/custom-backup-bar";
import { PageBody, PageHeader, Stat } from "../components/page";
import {
	formatBytes,
	formatNumber,
	formatNumberFull,
	timeAgo,
} from "../lib/format";
import { keys, useCommand, useCustom } from "../lib/queries";
import { errorMessage } from "../lib/tauri";
import type { ContentType, CustomEntry } from "../lib/types";

const TYPE_LABEL: Record<ContentType, string> = {
	config: "Config",
	hitsound: "Hitsound",
	hud: "HUD",
	map: "Map",
	other: "Other",
	skin: "Skin / model",
	sound: "Sounds",
	titan_pack: "Titan pack",
};

/** Type chips in the team colours (index.css `.ln-team`), the rest plain. */
const TYPE_TEAM: Partial<Record<ContentType, "blu" | "grn" | "red" | "ylw">> = {
	hitsound: "ylw",
	hud: "blu",
	map: "grn",
	skin: "red",
};

function TypeChip({ type }: { type: ContentType }) {
	const team = TYPE_TEAM[type];
	return (
		<span
			className={cn(
				"inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold",
				team && "ln-team",
				!team && type === "titan_pack" && "bg-brand text-brand-foreground",
				!team && type !== "titan_pack" && "bg-muted text-muted-foreground"
			)}
			data-team={team}
		>
			{TYPE_LABEL[type]}
		</span>
	);
}

const KIND_ICON = {
	file: FileIcon,
	folder: FolderIcon,
	vpk: PackageIcon,
} as const;

function EntryRow({ entry }: { entry: CustomEntry }) {
	const invalidate = [keys.custom, keys.content];
	const toggle = useCommand("set_custom_entry_enabled", invalidate);
	const remove = useCommand("delete_custom_entry", invalidate, {
		success: () => `Deleted ${entry.name}`,
	});
	const open = useCommand("open_custom_folder");
	const Icon = KIND_ICON[entry.kind];
	return (
		<tr className="hover:bg-tint transition-colors">
			<td className="py-2 pr-3 pl-4">
				<Switch
					aria-label={
						entry.enabled ? `Disable ${entry.name}` : `Enable ${entry.name}`
					}
					checked={entry.enabled}
					disabled={toggle.isPending}
					onCheckedChange={(enabled) =>
						toggle.mutate({ enabled, name: entry.name })
					}
				/>
			</td>
			<td className="max-w-0 py-2 pr-3">
				<div className="flex items-center gap-2">
					<Icon className="text-muted-foreground size-4 shrink-0" />
					<span
						className={
							entry.enabled
								? "truncate"
								: "text-muted-foreground truncate line-through"
						}
					>
						{entry.name}
					</span>
					{entry.chunks.length > 0 ? (
						<span className="text-muted-foreground shrink-0 text-xs whitespace-nowrap max-lg:hidden">
							+{entry.chunks.length} chunks
						</span>
					) : null}
					{entry.conflicts > 0 ? (
						<span
							className="bg-warning/15 text-warning inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold [&_svg]:size-3"
							title="Files also provided by another entry"
						>
							<TriangleAlertIcon />
							{entry.conflicts}
						</span>
					) : null}
				</div>
			</td>
			<td className="py-2 pr-3">
				<TypeChip type={entry.contentType} />
			</td>
			<td className="text-muted-foreground py-2 pr-3 text-right font-mono text-xs tabular-nums">
				{formatBytes(entry.size)}
			</td>
			<td className="text-muted-foreground py-2 pr-3 text-right font-mono text-xs tabular-nums max-lg:hidden">
				{entry.modified ? timeAgo(entry.modified) : "-"}
			</td>
			<td className="py-2 pr-4">
				<div className="flex justify-end gap-1">
					<Button
						aria-label={`Show ${entry.name}`}
						onClick={() =>
							open.mutate({ enabled: entry.enabled, name: entry.name })
						}
						size="icon-sm"
						variant="ghost"
					>
						<FolderOpenIcon />
					</Button>
					{entry.contentType === "titan_pack" ? (
						// Titan packs are removed from the Content page
						// (uninstall), so installs and updates stay consistent.
						<span
							className="text-muted-foreground flex size-7 items-center justify-center"
							title="Uninstall from the Content page"
						>
							<PackageIcon className="size-4" />
						</span>
					) : (
						<AlertDialog>
							<AlertDialogTrigger
								render={
									<Button
										aria-label={`Delete ${entry.name}`}
										size="icon-sm"
										variant="ghost"
									/>
								}
							>
								<Trash2Icon />
							</AlertDialogTrigger>
							<AlertDialogContent>
								<AlertDialogHeader>
									<AlertDialogTitle>Delete {entry.name}?</AlertDialogTitle>
									<AlertDialogDescription>
										This permanently removes {formatNumberFull(entry.fileCount)}{" "}
										files ({formatBytes(entry.size)}) from your custom folder.
										Consider a backup or disabling it instead.
									</AlertDialogDescription>
								</AlertDialogHeader>
								<AlertDialogFooter>
									<AlertDialogCancel>Cancel</AlertDialogCancel>
									<AlertDialogAction
										onClick={() =>
											remove.mutate({
												enabled: entry.enabled,
												name: entry.name,
											})
										}
										variant="destructive"
									>
										Delete
									</AlertDialogAction>
								</AlertDialogFooter>
							</AlertDialogContent>
						</AlertDialog>
					)}
				</div>
			</td>
		</tr>
	);
}

type Filter = "all" | "enabled" | "disabled" | "conflicts";

const FILTERS: [Filter, string][] = [
	["all", "All"],
	["enabled", "Enabled"],
	["disabled", "Disabled"],
	["conflicts", "Conflicts"],
];

export function CustomPage() {
	const custom = useCustom();
	const open = useCommand("open_custom_folder");
	const [filter, setFilter] = useState<Filter>("all");
	const [query, setQuery] = useState("");
	const { data } = custom;
	// The folder could not be listed (TF2 missing, permissions): nothing to act on.
	const unavailable = Boolean(custom.error) && !data;

	const entries = useMemo(() => {
		const q = query.trim().toLowerCase();
		return (data?.entries ?? []).filter((e) => {
			if (q && !e.name.toLowerCase().includes(q)) {
				return false;
			}
			if (filter === "enabled") {
				return e.enabled;
			}
			if (filter === "disabled") {
				return !e.enabled;
			}
			if (filter === "conflicts") {
				return e.conflicts > 0;
			}
			return true;
		});
	}, [data, filter, query]);

	// One branch per entry that ships the file. Entries come sorted the way TF2
	// searches tf/custom, so the first one is the copy the game loads.
	const conflictTree = useMemo<BranchedMenuSection[]>(
		() =>
			(data?.conflicts ?? []).slice(0, 100).map((c) => ({
				active: c.entries[0],
				children: c.entries.map((name, i) => ({
					label: name,
					meta:
						i === 0 ? (
							<span className="bg-success/15 text-success rounded-full px-2 py-0.5 text-[11px] font-semibold">
								Loaded
							</span>
						) : (
							<span className="text-muted-foreground text-[11px]">
								Overridden
							</span>
						),
					title: `Show ${name} in its folder`,
					value: name,
				})),
				key: c.path,
				label: c.path,
				meta: `${c.entries.length} entries`,
				title: c.path,
			})),
		[data]
	);

	return (
		<>
			<PageHeader
				actions={
					<>
						<Button
							disabled={unavailable}
							onClick={() => open.mutate({})}
							variant="outline"
						>
							<FolderOpenIcon data-icon="inline-start" />
							Open folder
						</Button>
						<BackupBar unavailable={unavailable} />
					</>
				}
				description={
					<span className="selectable font-mono text-xs">
						{data?.customDir ?? "tf/custom"}
					</span>
				}
				title="Custom folder"
			/>
			<PageBody className="space-y-4">
				{custom.error ? (
					<Alert role="alert" variant="destructive">
						<AlertTitle>Custom folder unavailable</AlertTitle>
						<AlertDescription>{errorMessage(custom.error)}</AlertDescription>
					</Alert>
				) : null}
				<div className="grid grid-cols-4 gap-3">
					<Stat
						label="Entries"
						value={data ? formatNumber(data.entries.length) : "-"}
					/>
					<Stat
						label="Enabled"
						value={
							data
								? formatNumber(data.entries.filter((e) => e.enabled).length)
								: "-"
						}
					/>
					<Stat
						label="Total size"
						value={data ? formatBytes(data.totalSize) : "-"}
					/>
					<Stat
						label="Conflicting files"
						value={data ? formatNumber(data.conflictCount) : "-"}
					/>
				</div>
				<div className="flex items-center justify-between gap-3">
					<fieldset className="flex flex-wrap gap-1.5">
						<legend className="sr-only">Show</legend>
						{FILTERS.map(([value, label]) => (
							<button
								aria-pressed={filter === value}
								className={cn(
									"h-8 rounded-full px-3.5 text-sm font-semibold transition-colors",
									filter === value
										? "bg-foreground text-background"
										: "bg-card text-foreground hover:bg-tint-strong"
								)}
								key={value}
								onClick={() => setFilter(value)}
								type="button"
							>
								{label}
							</button>
						))}
					</fieldset>
					<Input
						aria-label="Filter entries"
						className="max-w-56 rounded-full"
						onChange={(e) => setQuery(e.target.value)}
						placeholder="Filter…"
						value={query}
					/>
				</div>
				{custom.isPending ? <Skeleton className="h-64" /> : null}
				{custom.isPending || unavailable ? null : (
					<div className="bg-card overflow-hidden rounded-2xl">
						<table className="w-full table-fixed text-sm">
							<thead className="text-muted-foreground text-left text-[11px] font-semibold tracking-[0.08em] uppercase">
								<tr>
									<th className="w-14 pt-3.5 pb-1 pl-4 font-semibold">On</th>
									<th className="pt-3.5 pr-3 pb-1 font-semibold">Name</th>
									<th className="w-32 pt-3.5 pr-3 pb-1 font-semibold">Type</th>
									<th className="w-24 pt-3.5 pr-3 pb-1 text-right font-semibold">
										Size
									</th>
									<th className="w-24 pt-3.5 pr-3 pb-1 text-right font-semibold max-lg:hidden">
										Modified
									</th>
									<th className="w-24 pt-3.5 pr-4 pb-1" />
								</tr>
							</thead>
							<tbody>
								{entries.map((entry) => (
									<EntryRow
										entry={entry}
										key={`${entry.enabled}:${entry.name}`}
									/>
								))}
								{entries.length === 0 ? (
									<tr>
										<td
											className="text-muted-foreground py-10 text-center"
											colSpan={6}
										>
											Nothing here.
										</td>
									</tr>
								) : null}
							</tbody>
						</table>
					</div>
				)}
				{data &&
				data.conflicts.length > 0 &&
				(filter === "conflicts" || filter === "all") ? (
					<section className="space-y-2">
						<h2 className="text-muted-foreground px-1 text-xs font-semibold tracking-[0.14em] uppercase">
							Conflicts
						</h2>
						<p className="text-muted-foreground text-xs">
							These files are in more than one enabled entry. TF2 loads the
							first one alphabetically. Click an entry to show it in its folder.
						</p>
						<div className="bg-card rounded-2xl px-4 py-2">
							<BranchedMenu
								aria-label="Conflicting files"
								defaultOpen={[0, 1, 2]}
								onSelect={(_, child) =>
									open.mutate({ enabled: true, name: child.value })
								}
								sections={conflictTree}
							/>
						</div>
						{data.conflictCount > 100 ? (
							<p className="text-muted-foreground text-xs">
								…and {formatNumber(data.conflictCount - 100)} more
							</p>
						) : null}
					</section>
				) : null}
			</PageBody>
		</>
	);
}
