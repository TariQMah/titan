// Browser mock of the old Titan 2 DLC cleanup (src-tauri/src/custom/legacy.rs
// and legacy/cleanup.rs), split out of mock.ts. Scenario: `legacy-dlc`, old
// Titan 2 DLC sits in tf/custom and Titan Core is not installed yet.
import type { Commands, CustomEntry, LegacyEntry, PackView } from "./types";

const MB = 1024 * 1024;
const CUSTOM_DIR =
	"/home/player/.local/share/Steam/steamapps/common/Team Fortress 2/tf/custom";

type LegacyCommands = {
	[K in
		| "remove_legacy_content"
		| "restore_legacy_content"
		| "scan_legacy_content"]: (
		args: Commands[K]["args"]
	) => Commands[K]["result"] | Promise<Commands[K]["result"]>;
};

/** A manual install and a GitHub download of the retired DLC. */
const FOUND: LegacyEntry[] = [
	{
		chunks: [],
		fileCount: 7273,
		kind: "folder",
		name: "Titan DLC",
		reason: "known_files",
		size: 1.18 * 1024 * MB,
	},
	{
		chunks: [],
		fileCount: 1613,
		kind: "folder",
		name: "Titan-DLC-main",
		reason: "known_name",
		size: 402 * MB,
	},
];

const asCustomEntry = (entry: LegacyEntry, now: number): CustomEntry => ({
	chunks: entry.chunks,
	conflicts: 0,
	contentType: "other",
	enabled: true,
	fileCount: entry.fileCount,
	kind: entry.kind,
	modified: now - 86_400 * 700,
	name: entry.name,
	size: entry.size,
});

export function createLegacyMock(options: {
	custom: { get: () => CustomEntry[]; set: (next: CustomEntry[]) => void };
	fail: (code: string, message: string) => Error;
	now: number;
	packs: PackView[];
	scenarios: ReadonlySet<string>;
	tf2NotFound: string;
}) {
	const { custom, fail, now, packs, scenarios, tf2NotFound } = options;
	let legacy: LegacyEntry[] = scenarios.has("legacy-dlc") ? [...FOUND] : [];
	/** Backup folder name to the entries moved there. */
	const backups = new Map<string, LegacyEntry[]>();

	if (legacy.length > 0) {
		const core = packs.find((p) => p.key === "core");
		if (core) {
			core.local = null;
			core.status = "not_installed";
		}
		custom.set([
			...custom.get().filter((e) => e.name !== "titan-core"),
			...legacy.map((e) => asCustomEntry(e, now)),
		]);
	}

	const needTf2 = () => {
		if (scenarios.has("no-tf2")) {
			throw fail("TF2_NOT_FOUND", tf2NotFound);
		}
	};

	const commands: LegacyCommands = {
		remove_legacy_content: ({ names }) => {
			needTf2();
			// Like Rust: every name must still be detected, or nothing moves.
			const moved = legacy.filter((e) => names.includes(e.name));
			const missing = names.find((n) => !moved.some((e) => e.name === n));
			if (missing) {
				throw fail(
					"INVALID",
					`invalid input: ${missing} is no longer detected as old Titan 2 DLC; refresh and try again`
				);
			}
			legacy = legacy.filter((e) => !names.includes(e.name));
			custom.set(custom.get().filter((e) => !names.includes(e.name)));
			const date = new Date().toISOString().slice(0, 10);
			const taken = [...backups.keys()].filter((b) => b.includes(date)).length;
			const backupName = `_titan_backup_${date}${taken > 0 ? `-${taken + 1}` : ""}`;
			backups.set(backupName, moved);
			return {
				backupDir: `${CUSTOM_DIR}/${backupName}`,
				backupName,
				moved: moved.map((e) => e.name),
				size: moved.reduce((s, e) => s + e.size, 0),
			};
		},
		restore_legacy_content: ({ backup }) => {
			needTf2();
			const moved = backups.get(backup);
			if (!moved) {
				throw fail("UNSAFE_PATH", `unsafe path rejected: ${backup}`);
			}
			backups.delete(backup);
			legacy = [...legacy, ...moved];
			custom.set([...custom.get(), ...moved.map((e) => asCustomEntry(e, now))]);
			return { restored: moved.map((e) => e.name) };
		},
		scan_legacy_content: () => {
			needTf2();
			return {
				customDir: CUSTOM_DIR,
				entries: legacy,
				totalSize: legacy.reduce((s, e) => s + e.size, 0),
			};
		},
	};
	return { commands };
}
