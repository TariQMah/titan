/**
 * What the CI checks read from each vendored .smx of game/vendor/plugins.json,
 * recorded in game/vendor/plugins-bytecode.json.
 *
 * This repository carries no compiled plugins (several have no source or an
 * unclear licence), so a checkout has none of the vendored binaries.
 * scripts/game/plugin-deps.ts (required extensions and libraries) and
 * scripts/game/collisions.ts (commands, convars, natives, libraries, autoexec
 * configs) read a vendored plugin from its binary when it is under
 * game/tf/addons/sourcemod/plugins and from this record otherwise. Each record
 * is pinned to the manifest's sha256: a binary change without a new record
 * fails (vendored-record.test.ts, and every reader).
 *
 * Regenerate with scripts/game/vendored-record-gen.ts.
 */
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { SmxDependency } from "./smx";
import { readSmx } from "./smx";

const ROOT = resolve(import.meta.dir, "../..");
export const RECORD_PATH = join(ROOT, "game/vendor/plugins-bytecode.json");
const MANIFEST_PATH = join(ROOT, "game/vendor/plugins.json");
export const PLUGINS_DIR = join(ROOT, "game/tf/addons/sourcemod/plugins");

/** One registration found in the bytecode (collisions.ts `Reg` without `plugin`). */
export interface RecordedReg {
	approx?: boolean;
	detail: string;
	kind: "command" | "convar" | "native" | "library" | "autoexec";
	name: string;
	where: string;
}

type PluginReg = RecordedReg & { plugin: string };

export interface VendoredRecord {
	deps: SmxDependency[];
	regs: RecordedReg[];
	sha256: string;
}

export interface ManifestEntry {
	enabled: boolean;
	libraries?: string[];
	name: string;
	path: string;
	sha256: string;
}

let records: Record<string, VendoredRecord> | undefined;

export function vendoredRecords(): Record<string, VendoredRecord> {
	records ??= (
		JSON.parse(readFileSync(RECORD_PATH, "utf8")) as {
			plugins: Record<string, VendoredRecord>;
		}
	).plugins;
	return records;
}

/** The record of one plugins.json path; throws when it is missing or stale. */
export function vendoredRecord(path: string): VendoredRecord {
	const record = vendoredRecords()[path];
	if (!record) {
		throw new Error(
			`${path}: no binary under game/tf/addons/sourcemod/plugins and no record in game/vendor/plugins-bytecode.json`
		);
	}
	const sha256 = manifestEntries().find((e) => e.path === path)?.sha256;
	if (record.sha256 !== sha256) {
		throw new Error(
			`${path}: game/vendor/plugins-bytecode.json records sha256 ${record.sha256}, game/vendor/plugins.json ${sha256} (regenerate: bun scripts/game/vendored-record-gen.ts --write <plugins dir>)`
		);
	}
	return record;
}

/** Dependencies of a vendored plugin: from its binary in `dir`, else its record. */
export function vendoredDeps(
	entry: { path: string },
	dir = PLUGINS_DIR
): SmxDependency[] {
	const file = join(dir, entry.path);
	return existsSync(file)
		? readSmx(readFileSync(file)).deps
		: vendoredRecord(entry.path).deps;
}

/** Registrations of a vendored plugin: `read` of its binary, else its record. */
export function vendoredRegs(
	entry: { path: string },
	plugin: string,
	read: (file: string, plugin: string) => PluginReg[]
): PluginReg[] {
	const file = join(PLUGINS_DIR, entry.path);
	return existsSync(file)
		? read(file, plugin)
		: vendoredRecord(entry.path).regs.map((r) => ({ ...r, plugin }));
}

let manifest: ManifestEntry[] | undefined;

/** Every entry of game/vendor/plugins.json. */
export function manifestEntries(): ManifestEntry[] {
	manifest ??= (
		JSON.parse(readFileSync(MANIFEST_PATH, "utf8")) as {
			plugins: ManifestEntry[];
		}
	).plugins;
	return manifest;
}
