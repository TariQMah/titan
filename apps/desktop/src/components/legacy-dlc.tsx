import { Alert } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { useQueryClient } from "@tanstack/react-query";
import { ArchiveIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { formatBytes } from "../lib/format";
import { keys, useCommand, useContent, useLegacy } from "../lib/queries";
import { call, errorCode, errorMessage } from "../lib/tauri";
import type { LegacyCleanup, PackView } from "../lib/types";

/** Set once the player undid a move: from then on only offer it. */
const KEPT_KEY = "titan.legacy-dlc.kept";
/**
 * Set by a move until Titan content was downloaded again from scratch, so an
 * offline start or a closed launcher still gets a clean copy next time.
 */
const FRESH_KEY = "titan.legacy-dlc.fresh";
const INVALIDATE = [keys.legacy, keys.custom, keys.content];
/** How long a fresh download waits for another job on the same pack. */
const BUSY_RETRIES = 300;
const BUSY_WAIT_MS = 2000;

type Fresh = "idle" | "running" | "done" | "failed";

const items = (n: number) => (n === 1 ? "1 item" : `${n} items`);
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

function flag(key: string) {
	try {
		return localStorage.getItem(key) === "1";
	} catch {
		return false;
	}
}

function setFlag(key: string, on: boolean) {
	try {
		if (on) {
			localStorage.setItem(key, "1");
		} else {
			localStorage.removeItem(key);
		}
	} catch {
		// No storage: the launcher asks again next launch.
	}
}

/** Downloads one pack from scratch, waiting while another job holds it. */
async function installFresh(key: string) {
	for (let attempt = 0; ; attempt += 1) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: retries one pack
			await call("install_content_pack", { key, mode: "fresh" });
			return;
		} catch (error) {
			if (errorCode(error) !== "BUSY" || attempt >= BUSY_RETRIES) {
				throw error;
			}
			await wait(BUSY_WAIT_MS);
		}
	}
}

/**
 * Every pack the server offers, except ones the player turned off, is
 * downloaded again into a new folder and swapped in, so nothing from the old
 * DLC or an older install is left behind. Returns false when one failed.
 */
async function downloadFresh(packs: PackView[]) {
	let ok = true;
	for (const pack of packs.filter((p) => p.remote && p.status !== "disabled")) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one pack at a time
			await installFresh(pack.key);
		} catch (error) {
			if (errorCode(error) !== "CANCELLED") {
				ok = false;
				toast.error(`Couldn't download ${pack.name}: ${errorMessage(error)}`);
			}
		}
	}
	return ok;
}

function Notice({ actions, text }: { actions: ReactNode; text: string }) {
	return (
		<div className="shrink-0 px-8 pt-5">
			<Alert role="status">
				<div className="flex min-w-0 items-center gap-3">
					<ArchiveIcon aria-hidden className="size-4 shrink-0" />
					<p className="text-foreground min-w-0 flex-1 truncate" title={text}>
						{text}
					</p>
					<div className="flex shrink-0 gap-2">{actions}</div>
				</div>
			</Alert>
		</div>
	);
}

/** After a move: get Titan content again from scratch once the API answers. */
function useFreshContent(wanted: boolean, done: () => void) {
	const content = useContent();
	const client = useQueryClient();
	const [fresh, setFresh] = useState<Fresh>("idle");
	const running = useRef(false);
	const { data } = content;
	const ready = Boolean(data?.tf2Found && !data.offlineReason);
	useEffect(() => {
		if (!wanted) {
			return;
		}
		if (fresh === "done") {
			// Moved again after a fresh download this session: nothing to redo.
			setFlag(FRESH_KEY, false);
			done();
			return;
		}
		if (!(ready && data) || running.current || fresh === "failed") {
			return;
		}
		running.current = true;
		setFresh("running");
		downloadFresh(data.packs).then(async (ok) => {
			running.current = false;
			if (ok) {
				setFlag(FRESH_KEY, false);
				done();
			}
			setFresh(ok ? "done" : "failed");
			await client.invalidateQueries({ queryKey: keys.content });
		});
	}, [wanted, ready, data, fresh, client, done]);
	return fresh;
}

const FRESH_TEXT: Record<Fresh, string> = {
	done: " Downloaded a fresh copy of Titan content.",
	failed: " The fresh download of Titan content tries again next launch.",
	idle: " A fresh copy of Titan content downloads once Titan is reachable.",
	running: " Downloading a fresh copy of Titan content…",
};

/**
 * Old Titan 2 DLC in tf/custom clashes with current Titan content. Checked
 * when the launcher starts, on every page: the first time it is found it is
 * moved to tf/custom/_titan_backup_<date> (with Undo) and Titan content is
 * downloaded again from scratch. After an Undo it is only offered.
 */
export function LegacyDlc() {
	const tf2Found = useContent().data?.tf2Found ?? false;
	const legacy = useLegacy(tf2Found);
	const [moved, setMoved] = useState<LegacyCleanup | null>(null);
	const [hidden, setHidden] = useState<string | null>(null);
	const tried = useRef(false);
	const [wanted, setWanted] = useState(() => flag(FRESH_KEY));
	const fresh = useFreshContent(
		wanted,
		useCallback(() => setWanted(false), [])
	);
	const remove = useCommand("remove_legacy_content", INVALIDATE, {
		success: (r) => {
			setMoved(r);
			setFlag(FRESH_KEY, true);
			setWanted(true);
			return null;
		},
	});
	const restore = useCommand("restore_legacy_content", INVALIDATE, {
		success: () => {
			setFlag(KEPT_KEY, true);
			setMoved(null);
			return "Moved the old Titan 2 DLC back to tf/custom";
		},
	});

	const entries = legacy.data?.entries ?? [];
	const key = entries.map((e) => e.name).join("\n");
	const { mutate } = remove;
	useEffect(() => {
		if (!key || tried.current || flag(KEPT_KEY)) {
			return;
		}
		tried.current = true;
		mutate({ names: key.split("\n") });
	}, [key, mutate]);

	if (moved) {
		return (
			<Notice
				actions={
					<>
						<Button
							className="rounded-full"
							disabled={restore.isPending}
							onClick={() => restore.mutate({ backup: moved.backupName })}
							size="sm"
						>
							Undo
						</Button>
						<Button
							className="rounded-full"
							disabled={restore.isPending}
							onClick={() => setMoved(null)}
							size="sm"
							variant="ghost"
						>
							Dismiss
						</Button>
					</>
				}
				text={`Old Titan 2 DLC moved to tf/custom/${moved.backupName} (${items(moved.moved.length)}, ${formatBytes(moved.size)}).${FRESH_TEXT[fresh]}`}
			/>
		);
	}
	if (remove.isPending) {
		return <Notice actions={null} text="Moving old Titan 2 DLC to a backup…" />;
	}
	if (!tf2Found || entries.length === 0 || hidden === key) {
		return null;
	}
	return (
		<Notice
			actions={
				<>
					<Button
						className="rounded-full"
						onClick={() => mutate({ names: key.split("\n") })}
						size="sm"
					>
						Move to backup
					</Button>
					<Button
						className="rounded-full"
						onClick={() => setHidden(key)}
						size="sm"
						variant="outline"
					>
						Not now
					</Button>
				</>
			}
			text={`Old Titan 2 DLC in tf/custom: ${entries.map((e) => e.name).join(", ")} (${formatBytes(legacy.data?.totalSize ?? 0)}).`}
		/>
	);
}
