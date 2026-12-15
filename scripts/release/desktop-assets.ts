#!/usr/bin/env bun
/**
 * Desktop release assets (.github/workflows/desktop.yml).
 *
 * The signed build runs with a read-only token and hands its bundles to a
 * separate publish job (the only one with `contents: write`, which installs
 * and builds nothing). This script is the glue, with no dependencies:
 *
 *   bun scripts/release/desktop-assets.ts stage --artifacts '<json>' --key darwin-aarch64 --out <dir>
 *     Copies tauri-action's `artifactPaths` (files only) into <dir> with
 *     release-safe names and writes <dir>/updater-<key>.json (updater bundle +
 *     its minisign signature) when the build produced updater artifacts.
 *
 *   bun scripts/release/desktop-assets.ts fragment --dir <platform dir> --key darwin-aarch64
 *     Writes <dir>/updater-<key>.json for a platform directory whose bundles
 *     were signed after the build (the sign job of desktop.yml): the updater
 *     bundle and its `.sig`.
 *
 *   bun scripts/release/desktop-assets.ts manifest --dir <dir> --repo owner/name --tag <tag> --version <v> [--base-url <origin>]
 *     Flattens every staged platform directory into <dir>/release and writes:
 *     - `<installer>.sha256` beside every installer (exe, msi, AppImage, deb,
 *       rpm, dmg): one sha256sum line, `<hash>  <file>`;
 *     - latest.json, the Tauri v2 updater manifest: the `<os>-<arch>` entry
 *       of each updater-*.json fragment plus an `<os>-<arch>-<bundle>` entry
 *       (nsis, msi, appimage, deb, rpm, app) for every bundle with a `.sig`
 *       beside it; each entry also carries `sha256` and `size` of the file
 *       in <dir>/release, the bytes that are uploaded;
 *     - SHA256SUMS over every release file, sidecars and latest.json included.
 *     Entry urls are GitHub release downloads of <tag>; with --base-url they
 *     are `<origin>/launcher/releases/<version>/<file>`, the downloads origin
 *     layout the website promo accepts (scripts/release/launcher-feed.ts).
 *     <dir>/release must be missing or empty. Only real directories of
 *     regular, non-empty, release-safe files are taken (symlinks fail). Duplicate asset names, staged files named
 *     latest.json, SHA256SUMS or like a sidecar, duplicate keys, empty
 *     signatures and a fragment whose signature is not its bundle's `.sig`
 *     fail.
 *
 * Tested by scripts/hygiene/desktop-release.test.ts (`bun run check:hygiene`).
 */
import { createHash } from "node:crypto";
import {
	copyFileSync,
	existsSync,
	lstatSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import {
	isInstaller,
	releaseUrls,
	SIDECAR_SUFFIX,
	sha256sumLine,
	signedBundles,
} from "./launcher-feed";

/** Updater platform keys built by desktop.yml's matrix. */
export const UPDATER_KEYS = [
	"darwin-aarch64",
	"darwin-x86_64",
	"linux-x86_64",
	"windows-x86_64",
] as const;
export type UpdaterKey = (typeof UPDATER_KEYS)[number];

export interface UpdaterFragment {
	file: string;
	key: UpdaterKey;
	signature: string;
}

const WHITESPACE = /\s+/gu;
const APP_TAR = /\.app\.tar\.gz(?<sig>\.sig)?$/u;
const SAFE_NAME = /^[A-Za-z0-9._+-]+$/u;
const FRAGMENT = /^updater-(?<key>.+)\.json$/u;

export function isUpdaterKey(value: string): value is UpdaterKey {
	return (UPDATER_KEYS as readonly string[]).includes(value);
}

/**
 * Release asset name for a bundle: spaces become dots (what GitHub would do
 * on upload, so the URLs in latest.json are predictable) and the macOS
 * updater tarball, whose name carries no architecture, gets the key's arch so
 * the two macOS builds don't collide.
 */
export function releaseAssetName(path: string, key: UpdaterKey): string {
	let name = basename(path).replace(WHITESPACE, ".");
	if (APP_TAR.test(name)) {
		const arch = key.slice(key.indexOf("-") + 1);
		name = name.replace(APP_TAR, (_m, sig = "") => `_${arch}.app.tar.gz${sig}`);
	}
	if (!SAFE_NAME.test(name)) {
		throw new Error(`unexpected characters in release asset name: ${name}`);
	}
	return name;
}

/** The bundle the updater downloads for a platform (signed `.sig` beside it). */
export function updaterBundle(names: string[], key: UpdaterKey): string | null {
	let suffixes = ["-setup.exe", ".msi"];
	if (key.startsWith("darwin")) {
		suffixes = [".app.tar.gz"];
	} else if (key.startsWith("linux")) {
		suffixes = [".AppImage"];
	}
	for (const suffix of suffixes) {
		const bundle = names.find(
			(name) => name.endsWith(suffix) && names.includes(`${name}.sig`)
		);
		if (bundle) {
			return bundle;
		}
	}
	return null;
}

export interface LatestJson {
	notes: string;
	platforms: Record<string, LatestEntry>;
	pub_date: string;
	version: string;
}

/** One platform of latest.json: Tauri's {signature, url} plus the file's digest. */
export interface LatestEntry {
	sha256: string;
	signature: string;
	size: number;
	url: string;
}

/** A platform entry to publish: what it points at and that file's digest. */
export interface FeedEntry {
	file: string;
	key: string;
	sha256: string;
	signature: string;
	size: number;
}

export const sha256Hex = (data: Uint8Array) =>
	createHash("sha256").update(data).digest("hex");

export function buildLatestJson(input: {
	baseUrl?: string;
	entries: FeedEntry[];
	notes: string;
	now: Date;
	repo: string;
	tag: string;
	version: string;
}): LatestJson {
	const urlOf = releaseUrls(input);
	const platforms: LatestJson["platforms"] = {};
	for (const entry of input.entries) {
		if (platforms[entry.key]) {
			throw new Error(`two updater bundles for ${entry.key}`);
		}
		if (!entry.signature) {
			throw new Error(`empty signature for ${entry.key}`);
		}
		platforms[entry.key] = {
			signature: entry.signature,
			url: urlOf(entry.file),
			sha256: entry.sha256,
			size: entry.size,
		};
	}
	return {
		version: input.version,
		notes: input.notes,
		pub_date: input.now.toISOString(),
		platforms,
	};
}

export function sha256sums(
	files: { name: string; data: Uint8Array }[]
): string {
	return files
		.map(({ name, data }) => ({ name, hash: sha256Hex(data) }))
		.sort((a, b) => a.name.localeCompare(b.name))
		.map(({ name, hash }) => sha256sumLine(hash, name))
		.join("");
}

/** The minisign signature tauri-cli wrote beside a bundle (`<file>.sig`). */
const readSignature = (dir: string, file: string) =>
	readFileSync(join(dir, `${file}.sig`), "utf8").trim();

export function stage(
	artifacts: string[],
	key: UpdaterKey,
	out: string
): string[] {
	mkdirSync(out, { recursive: true });
	const names: string[] = [];
	for (const path of artifacts) {
		// artifactPaths also lists the .app bundle directory on macOS; the
		// release carries its .app.tar.gz instead.
		if (!(existsSync(path) && statSync(path).isFile())) {
			continue;
		}
		const name = releaseAssetName(path, key);
		if (names.includes(name)) {
			throw new Error(`duplicate asset name ${name}`);
		}
		copyFileSync(path, join(out, name));
		names.push(name);
	}
	if (names.length === 0) {
		throw new Error("no build artifacts to stage");
	}
	const bundle = updaterBundle(names, key);
	if (bundle) {
		const fragment: UpdaterFragment = {
			key,
			file: bundle,
			signature: readSignature(out, bundle),
		};
		writeFileSync(join(out, `updater-${key}.json`), JSON.stringify(fragment));
	}
	return names;
}

/**
 * Writes `updater-<key>.json` in a platform directory whose bundles were
 * signed after the build: the updater bundle with its `.sig` beside it.
 */
export function writeFragment(dir: string, key: UpdaterKey): string {
	const names = readdirSync(dir);
	const bundle = updaterBundle(names, key);
	if (!bundle) {
		throw new Error(`no signed updater bundle for ${key} in ${dir}`);
	}
	const fragment: UpdaterFragment = {
		key,
		file: bundle,
		signature: readSignature(dir, bundle),
	};
	writeFileSync(join(dir, `updater-${key}.json`), JSON.stringify(fragment));
	return bundle;
}

/** A platform's updater fragment and the files staged beside it. */
interface StagedPlatform {
	fragment: UpdaterFragment;
	staged: string[];
}

/** Files manifest writes itself; a staged file of that name fails. */
const GENERATED = new Set(["latest.json", "SHA256SUMS"]);

const isNonEmptyString = (value: unknown): value is string =>
	typeof value === "string" && value.length > 0;

/**
 * An updater-<key>.json fragment, checked: its key is the one in its file
 * name, and its file and signature are non-empty strings. Whether the
 * signature is the bundle's own `.sig` is checked once the files are copied.
 */
function parseFragment(text: string, key: string, where: string) {
	const parsed: unknown = JSON.parse(text);
	const fragment = (parsed ?? {}) as Record<string, unknown>;
	if (
		!(
			typeof parsed === "object" &&
			typeof fragment.key === "string" &&
			isUpdaterKey(fragment.key) &&
			fragment.key === key &&
			isNonEmptyString(fragment.file) &&
			isNonEmptyString(fragment.signature)
		)
	) {
		throw new Error(`bad updater fragment ${where}`);
	}
	return {
		key: fragment.key,
		file: fragment.file,
		signature: fragment.signature,
	} satisfies UpdaterFragment;
}

/**
 * Copies every staged platform directory under `dir` into `release` and
 * reads the updater fragments. Only real directories and, inside them,
 * regular non-empty files with release-safe names are accepted (lstat: a
 * symlink is never followed); duplicate asset names, files named like a
 * generated one and a fragment whose signature is not its bundle's `.sig`
 * fail the run.
 */
function flatten(
	dir: string,
	release: string
): { names: Set<string>; platforms: StagedPlatform[] } {
	const platforms: StagedPlatform[] = [];
	const names = new Set<string>();
	for (const sub of readdirSync(dir).sort()) {
		const subdir = join(dir, sub);
		if (sub === "release") {
			continue;
		}
		if (!lstatSync(subdir).isDirectory()) {
			throw new Error(`not a directory: ${sub}`);
		}
		const staged: string[] = [];
		const fragments: UpdaterFragment[] = [];
		for (const name of readdirSync(subdir).sort()) {
			const where = `${sub}/${name}`;
			const stat = lstatSync(join(subdir, name));
			if (!stat.isFile()) {
				throw new Error(`not a regular file: ${where}`);
			}
			if (!SAFE_NAME.test(name)) {
				throw new Error(
					`unexpected characters in release asset name: ${where}`
				);
			}
			const fragment = FRAGMENT.exec(name);
			if (fragment) {
				const text = readFileSync(join(subdir, name), "utf8");
				fragments.push(parseFragment(text, fragment[1] ?? "", where));
				continue;
			}
			if (stat.size === 0) {
				throw new Error(`empty release file ${where}`);
			}
			if (GENERATED.has(name)) {
				throw new Error(`staged ${where} clashes with a generated file`);
			}
			if (names.has(name)) {
				throw new Error(`duplicate release asset ${name}`);
			}
			names.add(name);
			staged.push(name);
			copyFileSync(join(subdir, name), join(release, name));
		}
		for (const fragment of fragments) {
			if (!staged.includes(fragment.file)) {
				throw new Error(`updater bundle ${fragment.file} is not staged`);
			}
			if (!staged.includes(`${fragment.file}.sig`)) {
				throw new Error(`no ${fragment.file}.sig beside the updater bundle`);
			}
			if (fragment.signature !== readSignature(release, fragment.file)) {
				throw new Error(
					`updater-${fragment.key}.json signature is not ${fragment.file}.sig`
				);
			}
			platforms.push({ fragment, staged });
		}
	}
	if (names.size === 0) {
		throw new Error(`nothing to release under ${dir}`);
	}
	return { names, platforms };
}

/** SHA-256 and size of files in `dir`, each read and hashed once. */
function digests(
	dir: string
): (file: string) => { sha256: string; size: number } {
	const seen = new Map<string, { sha256: string; size: number }>();
	return (file) => {
		let digest = seen.get(file);
		if (!digest) {
			const data = readFileSync(join(dir, file));
			digest = { sha256: sha256Hex(data), size: data.byteLength };
			seen.set(file, digest);
		}
		return digest;
	};
}

export function manifest(input: {
	baseUrl?: string;
	dir: string;
	notes: string;
	now: Date;
	repo: string;
	tag: string;
	version: string;
}): string[] {
	// A bad --base-url or --version fails before anything is written.
	releaseUrls(input);
	const release = join(input.dir, "release");
	if (existsSync(release) && !lstatSync(release).isDirectory()) {
		throw new Error(`not a directory: ${release}`);
	}
	// Fresh output only: nothing stale goes up, nothing is written through a
	// link left inside an old folder.
	if (existsSync(release) && readdirSync(release).length > 0) {
		throw new Error(`release folder is not empty: ${release}`);
	}
	mkdirSync(release, { recursive: true });
	const { names, platforms } = flatten(input.dir, release);
	const digestOf = digests(release);
	for (const name of [...names].filter(isInstaller)) {
		const sidecar = `${name}${SIDECAR_SUFFIX}`;
		if (names.has(sidecar)) {
			throw new Error(`staged ${sidecar} clashes with the sidecar of ${name}`);
		}
		writeFileSync(
			join(release, sidecar),
			sha256sumLine(digestOf(name).sha256, name)
		);
		names.add(sidecar);
	}
	const entryOf = (key: string, file: string, signature: string) => ({
		key,
		file,
		signature,
		...digestOf(file),
	});
	if (platforms.length > 0) {
		const entries = platforms.flatMap(({ fragment, staged }): FeedEntry[] => [
			entryOf(fragment.key, fragment.file, fragment.signature),
			...signedBundles(staged, fragment.key).map((bundle) =>
				entryOf(bundle.key, bundle.file, readSignature(release, bundle.file))
			),
		]);
		const latest = buildLatestJson({ ...input, entries });
		writeFileSync(
			join(release, "latest.json"),
			`${JSON.stringify(latest, null, 2)}\n`
		);
		names.add("latest.json");
	}
	const files = [...names].map((name) => ({
		name,
		data: readFileSync(join(release, name)),
	}));
	writeFileSync(join(release, "SHA256SUMS"), sha256sums(files));
	return [...names, "SHA256SUMS"].sort();
}

/** A flag's value; undefined when the flag is absent, an error when its value is. */
function optionalArg(args: string[], name: string): string | undefined {
	const index = args.indexOf(`--${name}`);
	if (index === -1) {
		return undefined;
	}
	const value = args[index + 1];
	if (value === undefined) {
		throw new Error(`missing value for --${name}`);
	}
	return value;
}

function arg(args: string[], name: string, fallback?: string): string {
	const value = optionalArg(args, name) ?? fallback;
	if (value === undefined) {
		throw new Error(`missing --${name}`);
	}
	return value;
}

if (import.meta.main) {
	const [command, ...args] = process.argv.slice(2);
	if (command === "stage") {
		const key = arg(args, "key");
		if (!isUpdaterKey(key)) {
			throw new Error(`unknown updater key ${key}`);
		}
		const artifacts = JSON.parse(arg(args, "artifacts")) as string[];
		const names = stage(artifacts, key, arg(args, "out"));
		console.log(names.join("\n"));
	} else if (command === "fragment") {
		const key = arg(args, "key");
		if (!isUpdaterKey(key)) {
			throw new Error(`unknown updater key ${key}`);
		}
		console.log(writeFragment(arg(args, "dir"), key));
	} else if (command === "manifest") {
		const names = manifest({
			dir: arg(args, "dir"),
			repo: arg(args, "repo"),
			tag: arg(args, "tag"),
			version: arg(args, "version"),
			baseUrl: optionalArg(args, "base-url"),
			notes: arg(
				args,
				"notes",
				"See the assets below to download Titan Desktop for your platform."
			),
			now: new Date(),
		});
		console.log(names.join("\n"));
	} else {
		console.error("usage: desktop-assets.ts stage|fragment|manifest …");
		process.exit(2);
	}
}
