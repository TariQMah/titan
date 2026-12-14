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
import { Progress } from "@hype/ui/components/progress";
import { ArchiveIcon, ArchiveRestoreIcon } from "lucide-react";
import { useCallback, useState } from "react";

import { formatBytes, formatNumber } from "../lib/format";
import { keys, useCommand, useEvent } from "../lib/queries";
import { pickZip } from "../lib/tauri";
import type { BackupProgress } from "../lib/types";

/** Back up or restore the custom folders, with progress (the Custom page header). */
export function BackupBar({ unavailable }: { unavailable: boolean }) {
	const [progress, setProgress] = useState<BackupProgress | null>(null);
	const onProgress = useCallback((p: BackupProgress) => setProgress(p), []);
	useEvent("custom://backup", onProgress);
	const backup = useCommand("backup_custom_folder", [], {
		success: (b) => `Backup saved: ${b.path} (${formatBytes(b.size)})`,
	});
	const restore = useCommand(
		"restore_custom_backup",
		[keys.custom, keys.content],
		{
			success: (r) =>
				`Restored ${formatNumber(r.files)} files${r.previous ? `. Previous folder kept in ${r.previous}` : ""}`,
		}
	);
	const busy = backup.isPending || restore.isPending;
	const restoring = restore.isPending;

	const onBackup = async () => {
		const dest = await pickZip(true);
		if (dest) {
			backup.mutate(
				{ dest, includeTitanPacks: false },
				{ onSettled: () => setProgress(null) }
			);
		}
	};
	const onRestore = async () => {
		const path = await pickZip(false);
		if (path) {
			restore.mutate({ path }, { onSettled: () => setProgress(null) });
		}
	};

	return (
		<div className="flex items-center gap-2">
			{busy && progress ? (
				<div className="w-40">
					<Progress
						aria-label={restoring ? "Restore progress" : "Backup progress"}
						value={
							progress.filesTotal
								? (progress.filesDone / progress.filesTotal) * 100
								: null
						}
					/>
				</div>
			) : null}
			<Button
				disabled={busy || unavailable}
				onClick={onBackup}
				variant="outline"
			>
				<ArchiveIcon data-icon="inline-start" />
				Back up
			</Button>
			<AlertDialog>
				<AlertDialogTrigger
					render={<Button disabled={busy || unavailable} variant="outline" />}
				>
					<ArchiveRestoreIcon data-icon="inline-start" />
					Restore
				</AlertDialogTrigger>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>Restore a backup?</AlertDialogTitle>
						<AlertDialogDescription>
							Your current custom and custom_disabled folders are replaced by
							the backup; installed Titan packs stay as they are. The replaced
							folders are kept in tf/titan_staging/pre-restore (the three most
							recent restores).
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>Cancel</AlertDialogCancel>
						<AlertDialogAction onClick={onRestore}>
							Choose backup…
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</div>
	);
}
