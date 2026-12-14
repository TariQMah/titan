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
import { PackIcon, packTeam } from "@hype/ui/components/pack-icon";
import { Progress } from "@hype/ui/components/progress";
import { Skeleton } from "@hype/ui/components/skeleton";
import {
	DownloadIcon,
	RefreshCwIcon,
	ShieldCheckIcon,
	Trash2Icon,
	WifiOffIcon,
	WrenchIcon,
	XIcon,
} from "lucide-react";
import type { CSSProperties } from "react";
import { toast } from "sonner";

import { TitanMark } from "../components/logo";
import { PageBody } from "../components/page";
import { contentHeroCopy, NO_PACKS } from "../lib/empty-states";
import { formatBytes, formatNumber, timeAgo } from "../lib/format";
import {
	clearContentProgress,
	isActivePhase,
	keys,
	useCommand,
	useContent,
	useContentProgress,
} from "../lib/queries";
import { errorCode } from "../lib/tauri";
import type { PackStatus, PackView, ProgressEvent } from "../lib/types";

const STATUS: Record<PackStatus, { className: string; label: string }> = {
	disabled: { className: "bg-muted text-muted-foreground", label: "Disabled" },
	installed: { className: "bg-success/15 text-success", label: "Up to date" },
	not_installed: {
		className: "bg-muted text-muted-foreground",
		label: "Not installed",
	},
	outdated: {
		className: "bg-brand text-brand-foreground",
		label: "Update available",
	},
	removed: {
		className: "bg-destructive/15 text-destructive",
		label: "No longer offered",
	},
};

/** Progress bars fill in the pack's team colour, or the brand colour for others. */
const LAUNCHER_TEAMS = new Set(["blu", "grn", "red", "ylw", "ink"]);
const packFill = (key: string) => {
	const team = packTeam(key);
	return LAUNCHER_TEAMS.has(team) ? `var(--ln-${team})` : "var(--brand)";
};

const PHASE_LABEL: Record<ProgressEvent["phase"], string> = {
	cancelled: "Cancelled",
	done: "Done",
	downloading: "Downloading",
	failed: "Failed",
	fetching: "Fetching manifest",
	installing: "Installing",
	planning: "Comparing files",
	staging: "Reusing unchanged files",
	verifying: "Verifying",
};

function ProgressRow({ event, name }: { event: ProgressEvent; name: string }) {
	const percent =
		event.bytesTotal > 0 ? (event.bytesDone / event.bytesTotal) * 100 : null;
	return (
		<div className="space-y-1.5">
			<div className="text-muted-foreground flex justify-between font-mono text-xs tabular-nums">
				<span>
					{PHASE_LABEL[event.phase]}
					{event.filesTotal > 0
						? ` · ${event.filesDone}/${event.filesTotal} files`
						: ""}
				</span>
				<span>
					{event.bytesTotal > 0
						? `${formatBytes(event.bytesDone)} / ${formatBytes(event.bytesTotal)}`
						: ""}
					{event.bytesPerSec > 0 && event.phase === "downloading"
						? ` · ${formatBytes(event.bytesPerSec)}/s`
						: ""}
				</span>
			</div>
			<Progress
				aria-label={`${name}: ${PHASE_LABEL[event.phase]}`}
				value={percent}
			/>
		</div>
	);
}

function PackMeta({ pack }: { pack: PackView }) {
	const { local, remote } = pack;
	return (
		<dl className="text-muted-foreground mt-2.5 flex flex-wrap gap-x-6 gap-y-1 font-mono text-xs tabular-nums">
			{remote ? (
				<div>
					<dt className="inline">latest </dt>
					<dd className="text-foreground inline">{remote.version}</dd>
				</div>
			) : null}
			{local ? (
				<div>
					<dt className="inline">installed </dt>
					<dd className="text-foreground inline">{local.version}</dd>
				</div>
			) : null}
			<div>
				<dt className="sr-only">size </dt>
				<dd className="inline">
					{formatBytes(remote?.totalSize ?? local?.size ?? 0)} ·{" "}
					{formatNumber(remote?.fileCount ?? local?.fileCount ?? 0)} files
				</dd>
			</div>
			{local ? (
				<div>
					<dt className="inline">updated </dt>
					<dd className="inline">{timeAgo(local.installedAt)}</dd>
				</div>
			) : null}
		</dl>
	);
}

/** A pack the backend reports busy or whose last progress event is running. */
export const isPackRunning = (pack: PackView, progress?: ProgressEvent) =>
	pack.busy || isActivePhase(progress?.phase);

function PackRow({
	pack,
	progress,
	tf2Found,
}: {
	pack: PackView;
	progress?: ProgressEvent;
	tf2Found: boolean;
}) {
	const invalidate = [keys.content, keys.custom];
	// A failed command must never leave the row locked on stale progress
	// (BUSY means another operation on this pack owns the progress).
	const unlock = (error: unknown) => {
		if (errorCode(error) !== "BUSY") {
			clearContentProgress(pack.key);
		}
	};
	const install = useCommand("install_content_pack", invalidate, {
		error: unlock,
		success: (r) =>
			r.upToDate
				? `${pack.name} is already up to date`
				: `${pack.name} ${r.version} installed (${formatBytes(r.downloadedBytes)} downloaded, ${r.reusedFiles} files reused)`,
	});
	const verify = useCommand("verify_content_pack", [], {
		error: unlock,
		success: (r) =>
			r.ok ? `${pack.name}: all ${r.checked} files verified` : null,
	});
	const uninstall = useCommand("uninstall_content_pack", invalidate, {
		success: () => `${pack.name} uninstalled`,
	});
	const cancel = useCommand("cancel_content_operation", [keys.content], {
		success: (cancelled) => {
			// Nothing was running (stale progress): unlock the row.
			if (!cancelled) {
				clearContentProgress(pack.key);
			}
			return null;
		},
	});

	const running =
		isPackRunning(pack, progress) || install.isPending || verify.isPending;
	const status = STATUS[pack.status];
	const { remote } = pack;
	const canFetch = Boolean(remote) && tf2Found;
	const installed = pack.local !== null;

	const onVerify = () =>
		verify.mutate(
			{ key: pack.key },
			{
				onSuccess: (r) => {
					if (!r.ok) {
						toast.warning(
							`${pack.name}: ${r.missing.length} missing, ${r.corrupted.length} corrupted. Run Repair.`
						);
					}
				},
			}
		);

	return (
		<div
			className="ln-pack bg-card rounded-2xl p-4"
			style={
				{
					"--ln-team-fill": packFill(pack.key),
				} as CSSProperties
			}
		>
			<div className="flex items-start gap-4">
				<PackIcon name={pack.name} pack={pack.key} />
				<div className="min-w-0 flex-1">
					<div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
						<h3 className="font-display text-lg leading-tight font-extrabold tracking-tight uppercase">
							{pack.name}
						</h3>
						<span
							className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${status.className}`}
						>
							{status.label}
						</span>
					</div>
					{pack.description ? (
						<p className="text-muted-foreground mt-1 text-sm">
							{pack.description}
						</p>
					) : null}
					<PackMeta pack={pack} />
				</div>
				<div className="flex shrink-0 gap-2">
					{running ? (
						<Button
							onClick={() => cancel.mutate({ key: pack.key })}
							variant="outline"
						>
							<XIcon data-icon="inline-start" />
							Cancel
						</Button>
					) : (
						<>
							{installed ? (
								<>
									<Button
										aria-label="Verify files"
										disabled={!canFetch}
										onClick={onVerify}
										size="icon"
										title="Verify"
										variant="ghost"
									>
										<ShieldCheckIcon />
									</Button>
									<Button
										aria-label="Repair"
										disabled={!canFetch}
										onClick={() =>
											install.mutate({ key: pack.key, mode: "repair" })
										}
										size="icon"
										title="Repair"
										variant="ghost"
									>
										<WrenchIcon />
									</Button>
									<AlertDialog>
										<AlertDialogTrigger
											render={
												<Button
													aria-label="Uninstall"
													size="icon"
													title="Uninstall"
													variant="ghost"
												/>
											}
										>
											<Trash2Icon />
										</AlertDialogTrigger>
										<AlertDialogContent>
											<AlertDialogHeader>
												<AlertDialogTitle>
													Uninstall {pack.name}?
												</AlertDialogTitle>
												<AlertDialogDescription>
													Removes tf/custom/titan-{pack.key}. You'll download it
													again when joining a Titan server.
												</AlertDialogDescription>
											</AlertDialogHeader>
											<AlertDialogFooter>
												<AlertDialogCancel>Keep</AlertDialogCancel>
												<AlertDialogAction
													onClick={() => uninstall.mutate({ key: pack.key })}
													variant="destructive"
												>
													Uninstall
												</AlertDialogAction>
											</AlertDialogFooter>
										</AlertDialogContent>
									</AlertDialog>
								</>
							) : null}
							{remote &&
							pack.status !== "installed" &&
							pack.status !== "disabled" ? (
								<Button
									className="rounded-full"
									disabled={!tf2Found}
									onClick={() => install.mutate({ key: pack.key })}
								>
									{pack.status === "outdated" ? (
										<RefreshCwIcon data-icon="inline-start" />
									) : (
										<DownloadIcon data-icon="inline-start" />
									)}
									{pack.status === "outdated" ? "Update" : "Install"}
								</Button>
							) : null}
						</>
					)}
				</div>
			</div>
			{progress && (running || progress.phase === "failed") ? (
				<div className="mt-4 pl-[4.5rem]">
					{progress.phase === "failed" ? (
						<p className="text-destructive text-sm">{progress.message}</p>
					) : (
						<ProgressRow event={progress} name={pack.name} />
					)}
				</div>
			) : null}
		</div>
	);
}

/** The three hero figures. */
function HeroFigures({ figures }: { figures: [string, string][] }) {
	return (
		<dl className="mt-7 flex flex-wrap gap-x-10 gap-y-4">
			{figures.map(([label, value]) => (
				<div className="flex flex-col-reverse" key={label}>
					<dt className="mt-1.5 text-[11px] font-semibold tracking-[0.08em] uppercase">
						{label}
					</dt>
					<dd className="ln-figure font-display text-[1.75rem] font-extrabold">
						{value}
					</dd>
				</div>
			))}
		</dl>
	);
}

export function ContentPage() {
	const content = useContent();
	const progress = useContentProgress();
	// BUSY: the pack was started elsewhere (auto-update, its own row) after
	// this list was computed; it is already being installed.
	const install = useCommand("install_content_pack", [keys.content], {
		quiet: (error) => errorCode(error) === "BUSY",
	});
	const { data } = content;
	const tf2Found = data?.tf2Found ?? false;
	const anyRunning =
		install.isPending ||
		(data?.packs.some((p) => isPackRunning(p, progress[p.key])) ?? false);
	const outdated =
		data?.packs.filter(
			(p) =>
				p.remote &&
				(p.status === "outdated" || p.status === "not_installed") &&
				!isPackRunning(p, progress[p.key])
		) ?? [];
	const installedSize =
		data?.packs.reduce((s, p) => s + (p.local?.size ?? 0), 0) ?? 0;

	const updateAll = async () => {
		for (const pack of outdated) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			await install.mutateAsync({ key: pack.key }).catch(() => undefined);
		}
	};

	const freeSpace =
		typeof data?.freeSpace === "number" ? formatBytes(data.freeSpace) : "-";
	const active = Object.values(progress).filter(
		(event): event is ProgressEvent =>
			Boolean(event) && isActivePhase(event?.phase)
	);
	const bytesTotal = active.reduce((sum, e) => sum + e.bytesTotal, 0);
	const bytesDone = active.reduce((sum, e) => sum + e.bytesDone, 0);
	const updates = outdated.filter((p) => p.status === "outdated").length;

	const { blurb, headline } = contentHeroCopy({
		hasData: Boolean(data),
		offline: Boolean(data?.offlineReason),
		packs: data?.packs.length ?? 0,
		running: anyRunning,
		toGet: outdated.length,
		tf2Found,
		updates,
	});

	return (
		<PageBody className="space-y-4 pt-6">
			<section className="ln-hero rounded-3xl px-7 pt-6 pb-7">
				<TitanMark className="ln-hero-mark" />
				<h1 className="text-xs font-semibold tracking-[0.14em] uppercase">
					Content
				</h1>
				<p className="font-display mt-3 text-[2.75rem] leading-[0.95] font-extrabold tracking-tight uppercase">
					{headline}
				</p>
				<p className="mt-3 max-w-md text-[15px] leading-snug">{blurb}</p>
				{anyRunning && bytesTotal > 0 ? (
					<div className="mt-5 max-w-md space-y-1.5">
						<Progress
							aria-label="All downloads"
							value={(bytesDone / bytesTotal) * 100}
						/>
						<p className="font-mono text-xs font-semibold tabular-nums">
							{formatBytes(bytesDone)} of {formatBytes(bytesTotal)}
						</p>
					</div>
				) : null}
				<div className="mt-6 flex flex-wrap items-center gap-2">
					<Button
						className="bg-brand-foreground text-brand hover:bg-brand-foreground/90 h-10 rounded-full px-5"
						disabled={!tf2Found || outdated.length === 0 || anyRunning}
						onClick={updateAll}
					>
						<DownloadIcon data-icon="inline-start" />
						Install all ({outdated.length})
					</Button>
					<Button
						className="border-brand-foreground text-brand-foreground hover:bg-brand-foreground/10 h-10 rounded-full border-2 bg-transparent px-5"
						onClick={() => content.refetch()}
						variant="outline"
					>
						<RefreshCwIcon data-icon="inline-start" />
						Refresh
					</Button>
				</div>
				<HeroFigures
					figures={[
						["Packs", data ? formatNumber(data.packs.length) : "-"],
						["Installed", formatBytes(installedSize)],
						["Free space", freeSpace],
					]}
				/>
			</section>
			{data?.offlineReason ? (
				<Alert role="alert">
					<WifiOffIcon />
					<AlertTitle>Can't reach Titan</AlertTitle>
					<AlertDescription>{data.offlineReason}</AlertDescription>
				</Alert>
			) : null}
			{data && !data.tf2Found ? (
				<Alert role="alert" variant="destructive">
					<AlertTitle>TF2 not found</AlertTitle>
					<AlertDescription>
						Set your Team Fortress 2 folder in Settings to install content.
					</AlertDescription>
				</Alert>
			) : null}
			<h2 className="text-muted-foreground px-1 pt-2 text-xs font-semibold tracking-[0.14em] uppercase">
				Packs
			</h2>
			{content.isPending ? (
				<div className="space-y-3">
					<Skeleton className="h-28" />
					<Skeleton className="h-28" />
				</div>
			) : (
				data?.packs.map((pack) => (
					<PackRow
						key={pack.key}
						pack={pack}
						progress={progress[pack.key]}
						tf2Found={tf2Found}
					/>
				))
			)}
			{data && data.packs.length === 0 && !data.offlineReason ? (
				<p className="bg-card text-muted-foreground rounded-2xl py-10 text-center text-sm">
					{NO_PACKS}
				</p>
			) : null}
		</PageBody>
	);
}
