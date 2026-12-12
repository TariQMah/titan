/**
 * Required runtime dependencies of the titan plugins (game/plugins.txt) and
 * of the enabled vendored binaries (game/vendor/plugins.json).
 *
 * SourceMod refuses to load a plugin whose REQUIRED extension is not running
 * or whose REQUIRED library plugin is not loaded. A dependency is required
 * when its include (`public Extension __ext_*` / `public SharedPlugin __pl_*`)
 * is reached while `REQUIRE_EXTENSIONS` / `REQUIRE_PLUGIN` is defined (both
 * are defined by core.inc). This walks each plugin's include graph in source
 * order, tracking `#define` / `#undef` of those two symbols, and reports every
 * required dependency the pinned runtime does not provide:
 *   - extensions: the SourceMod build of game/vendor/lock.json (`sourcemod`)
 *     plus the extension artifacts vendor.sh installs (`ripext`);
 *   - plugins (libraries): the titan plugins listed in game/plugins.txt, the
 *     enabled vendored .smx (their `libraries` in game/vendor/plugins.json)
 *     and the stock SourceMod plugins vendor.sh installs (`adminmenu`).
 *
 * Vendored binaries have no source: their `__ext_*` / `__pl_*` public
 * variables are read from the .smx itself (scripts/game/smx.ts), with the
 * `required` flag SourceMod checks at load time.
 *
 * Optional dependencies (included with the symbol undefined) are fine: the
 * plugin must then check LibraryExists / GetExtensionFileStatus before use.
 *
 *   bun scripts/game/plugin-deps.ts      # exit 1 when a plugin cannot load
 *   bun scripts/game/plugin-deps.ts --installed <tf-dir>
 *       # also: after `vendor.sh install <tf-dir>`, every lock.json install
 *       # path exists and the stock plugins it installed have their deps
 *   bun scripts/game/plugin-deps.ts --includes [--sm-include DIR [--write]]
 *       # exit 1 when a file under scripting/include is not reached by any
 *       # listed plugin (resolved in compile.sh's order); with --sm-include,
 *       # also when game/vendor/sourcemod-includes.json does not describe DIR
 *       # (--write regenerates it from DIR)
 *
 * Includes resolve like compile.sh's spcomp call: a quoted name next to the
 * including file, then the pinned compiler's include dir, then the repo's
 * scripting/include. The compiler's own includes are not in the repo:
 * game/vendor/sourcemod-includes.json records, per file, its includes and the
 * extensions/plugins it declares, so the walk needs no SourceMod checkout.
 */
import {
	existsSync,
	readdirSync,
	readFileSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

import { pathInside, toPosix } from "../lib/posix-path";
import { readSmx } from "./smx";
import { vendoredDeps } from "./vendored-record";

export const ROOT = resolve(import.meta.dir, "../..");
export const SCRIPTING = join(ROOT, "game/tf/addons/sourcemod/scripting");
const INCLUDE = join(SCRIPTING, "include");
export const VENDORED_PLUGINS = join(ROOT, "game/tf/addons/sourcemod/plugins");

/**
 * Extensions shipped in the SourceMod runtime tarball pinned as `sourcemod`
 * in game/vendor/lock.json (addons/sourcemod/extensions, TF2 builds). `core`
 * is the `__ext_core` of core.inc.
 */
const SOURCEMOD_EXTENSIONS = new Set([
	"core",
	"bintools.ext",
	"clientprefs.ext",
	"dbi.mysql.ext",
	"dbi.pgsql.ext",
	"dbi.sqlite.ext",
	"dhooks.ext",
	"game.tf2.ext",
	"geoip.ext",
	"regex.ext",
	"sdkhooks.ext",
	"sdktools.ext",
	"topmenus.ext",
	"updater.ext",
	"webternet.ext",
]);

/** Libraries registered by the stock SourceMod plugins lock.json installs. */
const STOCK_LIBRARIES: Record<string, string[]> = {
	"adminmenu.smx": ["adminmenu"],
};

/** Extension files provided by the other runtime artifacts of lock.json. */
const ARTIFACT_EXTENSIONS: Record<string, string> = {
	ripext: "rip.ext",
};

export interface Dependency {
	/** Extension file (`rip.ext`) or plugin file (`titan-api.smx`). */
	file: string;
	kind: "extension" | "plugin";
	name: string;
	required: boolean;
	/** Include that declares it. */
	via: string;
}

export interface PluginDeps {
	deps: Dependency[];
	plugin: string;
}

const INCLUDE_RE =
	/^\s*#\s*(?:try)?include\s*(?<bracket>[<"])(?<name>[^>"]+)[>"]/u;
const DEFINE_RE =
	/^\s*#\s*(?<directive>define|undef)\s+(?<name>REQUIRE_EXTENSIONS|REQUIRE_PLUGIN)\b/u;
const EXT_RE =
	/public\s+Extension(?::|\s+)__ext_\w+\s*=\s*\{(?<body>[\s\S]*?)\}\s*;?/gu;
const PL_RE =
	/public\s+SharedPlugin(?::|\s+)__pl_\w+\s*=\s*\{(?<body>[\s\S]*?)\}\s*;?/gu;
const DIR_PREFIX = /^.*\//u;
const SP_EXT = /\.sp$/u;
const SMX_EXT = /\.smx$/u;
const FIELD = (block: string, field: string) =>
	block.match(new RegExp(`${field}\\s*=\\s*"([^"]+)"`, "u"))?.[1] ?? "";

export function resolveInclude(
	from: string,
	bracket: string,
	name: string
): string | null {
	const candidates =
		bracket === '"'
			? [join(dirname(from), name), join(INCLUDE, name)]
			: [join(INCLUDE, name)];
	for (const base of candidates) {
		for (const file of [base, `${base}.inc`, `${base}.sp`]) {
			if (existsSync(file) && statSync(file).isFile()) {
				return file;
			}
		}
	}
	return null;
}

/** Walk one plugin's include graph (each file once, like spcomp). */
export function pluginDependencies(pluginSource: string): Dependency[] {
	const state = { ext: true, pl: true };
	const seen = new Set<string>();
	const deps: Dependency[] = [];
	const sm = sourcemodIncludeTable();
	const smNames = new Set(Object.keys(sm));

	const walk = (file: string) => {
		if (seen.has(file)) {
			return;
		}
		seen.add(file);
		if (file.startsWith(SM_PREFIX)) {
			const name = file.slice(SM_PREFIX.length);
			const entry = sm[name];
			for (const d of entry?.deps ?? []) {
				deps.push({
					...d,
					required: d.kind === "extension" ? state.ext : state.pl,
					via: file,
				});
			}
			for (const inc of entry?.includes ?? []) {
				const target = resolveCompiled(file, "<", inc, smNames);
				if (target) {
					walk(target);
				}
			}
			return;
		}
		const text = readFileSync(file, "latin1");
		const rel = toPosix(file.slice(SCRIPTING.length + 1));
		for (const d of declaredDependencies(text)) {
			deps.push({
				...d,
				required: d.kind === "extension" ? state.ext : state.pl,
				via: rel,
			});
		}
		for (const line of text.split("\n")) {
			const def = line.match(DEFINE_RE);
			if (def) {
				const on = def[1] === "define";
				if (def[2] === "REQUIRE_EXTENSIONS") {
					state.ext = on;
				} else {
					state.pl = on;
				}
				continue;
			}
			const inc = line.match(INCLUDE_RE);
			if (inc) {
				const target = resolveCompiled(
					file,
					inc[1] ?? "<",
					inc[2] ?? "",
					smNames
				);
				if (target) {
					walk(target);
				}
			}
		}
	};
	walk(join(SCRIPTING, pluginSource));
	return deps;
}

type Declared = Pick<Dependency, "file" | "kind" | "name">;

/** `public Extension __ext_*` / `public SharedPlugin __pl_*` of one file. */
function declaredDependencies(text: string): Declared[] {
	const out: Declared[] = [];
	for (const m of text.matchAll(EXT_RE)) {
		out.push({
			kind: "extension",
			file: FIELD(m[1] ?? "", "file"),
			name: FIELD(m[1] ?? "", "name"),
		});
	}
	for (const m of text.matchAll(PL_RE)) {
		out.push({
			kind: "plugin",
			file: FIELD(m[1] ?? "", "file"),
			name: FIELD(m[1] ?? "", "name"),
		});
	}
	return out;
}

export function listedPlugins(): string[] {
	return readFileSync(join(ROOT, "game/plugins.txt"), "utf8")
		.split("\n")
		.map((l) => l.trim())
		.filter((l) => l && !l.startsWith("#"));
}

export function providedExtensions(): Set<string> {
	const lock = JSON.parse(
		readFileSync(join(ROOT, "game/vendor/lock.json"), "utf8")
	) as { artifacts: Record<string, unknown> };
	const out = new Set(SOURCEMOD_EXTENSIONS);
	for (const [artifact, file] of Object.entries(ARTIFACT_EXTENSIONS)) {
		if (artifact in lock.artifacts) {
			out.add(file);
		}
	}
	return out;
}

interface Lock {
	artifacts: Partial<Record<string, { install?: string[] }>>;
}

export interface VendoredPlugin {
	enabled: boolean;
	libraries?: string[];
	path: string;
}

export function vendoredPlugins(): VendoredPlugin[] {
	return (
		JSON.parse(
			readFileSync(join(ROOT, "game/vendor/plugins.json"), "utf8")
		) as { plugins: VendoredPlugin[] }
	).plugins;
}

/** Stock SourceMod plugins installed by vendor.sh (lock.json `install`). */
export function stockPlugins(): string[] {
	const lock = JSON.parse(
		readFileSync(join(ROOT, "game/vendor/lock.json"), "utf8")
	) as Lock;
	return (lock.artifacts.sourcemod?.install ?? [])
		.filter((p) => p.endsWith(".smx"))
		.map((p) => basename(p));
}

/** Plugin files and library names a server installed per the runbook has. */
export function providedPlugins(): {
	files: Set<string>;
	libraries: Set<string>;
} {
	const files = new Set<string>();
	const libraries = new Set<string>();
	for (const p of listedPlugins()) {
		const file = p.replace(DIR_PREFIX, "").replace(SP_EXT, ".smx");
		files.add(file);
		libraries.add(file.replace(SMX_EXT, ""));
	}
	for (const v of vendoredPlugins()) {
		if (v.enabled) {
			files.add(basename(v.path));
			for (const lib of v.libraries ?? []) {
				libraries.add(lib);
			}
		}
	}
	for (const stock of stockPlugins()) {
		files.add(stock);
		for (const lib of STOCK_LIBRARIES[stock] ?? []) {
			libraries.add(lib);
		}
	}
	return { files, libraries };
}

function isProvided(
	dep: { file: string; kind: "extension" | "plugin"; name: string },
	extensions: Set<string>,
	plugins: { files: Set<string>; libraries: Set<string> }
): boolean {
	if (dep.kind === "extension") {
		return extensions.has(dep.file);
	}
	// SourceMod resolves a SharedPlugin by its library name (RegPluginLibrary).
	return plugins.libraries.has(dep.name) || plugins.files.has(dep.file);
}

/** Required dependencies of every listed plugin the runtime does not provide. */
export function missingDependencies(): (Dependency & { plugin: string })[] {
	const extensions = providedExtensions();
	const plugins = providedPlugins();
	const missing: (Dependency & { plugin: string })[] = [];
	for (const plugin of listedPlugins()) {
		for (const dep of pluginDependencies(plugin)) {
			if (dep.required && !isProvided(dep, extensions, plugins)) {
				missing.push({ ...dep, plugin });
			}
		}
	}
	return missing;
}

/**
 * Required dependencies of every ENABLED vendored .smx (read from the
 * bytecode, or its record: vendored-record.ts) the runtime does not provide.
 */
export function missingVendoredDependencies(
	dir = VENDORED_PLUGINS,
	manifest = vendoredPlugins()
): (Dependency & { plugin: string })[] {
	const extensions = providedExtensions();
	const plugins = providedPlugins();
	const missing: (Dependency & { plugin: string })[] = [];
	for (const entry of manifest) {
		if (!entry.enabled) {
			continue;
		}
		for (const dep of vendoredDeps(entry, dir)) {
			if (dep.required && !isProvided(dep, extensions, plugins)) {
				missing.push({
					file: dep.file,
					kind: dep.kind,
					name: dep.name,
					plugin: entry.path,
					required: true,
					via: `${entry.path} (${dep.symbol})`,
				});
			}
		}
	}
	return missing;
}

/**
 * Checks a `vendor.sh install` result: every `install` path of lock.json
 * exists, and every stock plugin it installed has its required deps.
 */
export function checkInstalled(tf: string): string[] {
	const lock = JSON.parse(
		readFileSync(join(ROOT, "game/vendor/lock.json"), "utf8")
	) as Lock;
	const problems: string[] = [];
	for (const [name, artifact] of Object.entries(lock.artifacts)) {
		for (const path of artifact?.install ?? []) {
			if (!existsSync(join(tf, path))) {
				problems.push(`${name}: ${path} was not installed`);
			}
		}
	}
	const extensions = providedExtensions();
	const plugins = providedPlugins();
	for (const stock of stockPlugins()) {
		const file = join(tf, "addons/sourcemod/plugins", stock);
		if (!existsSync(file)) {
			continue; // reported above
		}
		for (const dep of readSmx(readFileSync(file)).deps) {
			if (dep.required && !isProvided(dep, extensions, plugins)) {
				problems.push(
					`${stock}: requires ${dep.kind} ${dep.name} (${dep.file})`
				);
			}
		}
	}
	return problems;
}

/* ------------------------- include reachability -------------------------- */

const SM_INCLUDES_TABLE = join(ROOT, "game/vendor/sourcemod-includes.json");
const SM_PREFIX = "sm:";

interface SmInclude {
	deps: Declared[];
	/** Names of the files it includes (all `<…>`). */
	includes: string[];
}

/** The pinned compiler's include files (game/vendor/sourcemod-includes.json). */
export function sourcemodIncludeTable(): Record<string, SmInclude> {
	return (
		JSON.parse(readFileSync(SM_INCLUDES_TABLE, "utf8")) as {
			files: Record<string, SmInclude>;
		}
	).files;
}

/** File names of the pinned compiler's include dir. */
export function sourcemodIncludes(): Set<string> {
	return new Set(Object.keys(sourcemodIncludeTable()));
}

/** Describe a SourceMod include dir the way sourcemod-includes.json does. */
export function describeSourcemodIncludes(
	dir: string
): Record<string, SmInclude> {
	const files: Record<string, SmInclude> = {};
	for (const name of readdirSync(dir).sort()) {
		const text = readFileSync(join(dir, name), "latin1");
		const includes: string[] = [];
		for (const line of text.split("\n")) {
			const inc = line.match(INCLUDE_RE);
			if (inc && !includes.includes(inc[2] ?? "")) {
				includes.push(inc[2] ?? "");
			}
		}
		files[name] = { includes, deps: declaredDependencies(text) };
	}
	return files;
}

/** Every file under scripting/include, repo-relative to that dir. */
export function repoIncludes(dir = INCLUDE, prefix = ""): string[] {
	const out: string[] = [];
	for (const e of readdirSync(dir, { withFileTypes: true })) {
		const rel = prefix ? `${prefix}/${e.name}` : e.name;
		if (e.isDirectory()) {
			out.push(...repoIncludes(join(dir, e.name), rel));
		} else if (e.isFile()) {
			out.push(rel);
		}
	}
	return out.sort();
}

const withExtensions = (base: string) => [base, `${base}.inc`, `${base}.sp`];
const isFile = (p: string) => existsSync(p) && statSync(p).isFile();

/**
 * Resolve an include the way compile.sh's spcomp call does: a quoted name
 * next to the including file first, then the SourceMod include dir (`-i`
 * $SM_INCLUDE), then the repo's scripting/include. Returns the repo file, or
 * `sm:<name>` for the compiler's own include, or null.
 */
export function resolveCompiled(
	from: string,
	bracket: string,
	name: string,
	sm: Set<string>
): string | null {
	if (bracket === '"') {
		for (const f of withExtensions(join(dirname(from), name))) {
			if (isFile(f)) {
				return f;
			}
		}
	}
	for (const f of withExtensions(name)) {
		if (sm.has(f)) {
			return `${SM_PREFIX}${f}`;
		}
	}
	for (const f of withExtensions(join(INCLUDE, name))) {
		if (isFile(f)) {
			return f;
		}
	}
	return null;
}

/**
 * Repo include files (relative to scripting/include) that at least one
 * plugin of game/plugins.txt reaches through #include / #tryinclude.
 * Conditional includes count as reached (over-approximation).
 */
export function reachableIncludes(sm = sourcemodIncludes()): Set<string> {
	const seen = new Set<string>();
	const walk = (file: string) => {
		if (seen.has(file)) {
			return;
		}
		seen.add(file);
		for (const line of readFileSync(file, "latin1").split("\n")) {
			const inc = line.match(INCLUDE_RE);
			if (!inc) {
				continue;
			}
			const target = resolveCompiled(file, inc[1] ?? "<", inc[2] ?? "", sm);
			if (target && !target.startsWith(SM_PREFIX)) {
				walk(target);
			}
		}
	};
	for (const plugin of listedPlugins()) {
		walk(join(SCRIPTING, plugin));
	}
	// Repo files under scripting/include, relative to it with forward slashes.
	return new Set([...seen].flatMap((f) => pathInside(INCLUDE, f) ?? []));
}

/**
 * First-party interfaces (titan/*: the plugin APIs and the generated
 * titan/events/* of packages/game-contract) stay even while no listed plugin
 * includes one of them yet.
 */
const FIRST_PARTY_INCLUDE = /^titan\//u;

/** Files under scripting/include that no listed plugin compiles. */
export function unreachableIncludes(sm = sourcemodIncludes()): string[] {
	const reached = reachableIncludes(sm);
	return repoIncludes().filter(
		(f) => !(reached.has(f) || FIRST_PARTY_INCLUDE.test(f))
	);
}

function mainIncludes(argv: string[]): never {
	const smIdx = argv.indexOf("--sm-include");
	let sm = sourcemodIncludes();
	let failed = false;
	if (smIdx !== -1) {
		const dir = argv[smIdx + 1] ?? "";
		const actual = describeSourcemodIncludes(dir);
		if (argv.includes("--write")) {
			const doc = {
				$comment:
					"Generated by `bun run game:includes --sm-include <compiler>/addons/sourcemod/scripting/include --write` from the pinned compiler (game/vendor/lock.json `compiler`): every SourceMod include file, the files it includes and the extensions/plugins it declares. compile.sh searches that dir BEFORE scripting/include; scripts/game/plugin-deps.ts walks it from this table. CI game / plugins checks it against the fetched SourceMod.",
				files: actual,
			};
			writeFileSync(SM_INCLUDES_TABLE, `${JSON.stringify(doc, null, 2)}\n`);
			sm = new Set(Object.keys(actual));
		} else if (
			JSON.stringify(actual) !== JSON.stringify(sourcemodIncludeTable())
		) {
			console.error(
				`game/vendor/sourcemod-includes.json does not describe ${dir}: rerun with --write`
			);
			failed = true;
		}
	}
	const unreachable = unreachableIncludes(sm);
	for (const f of unreachable) {
		console.error(
			`scripting/include/${f}: no plugin of game/plugins.txt includes it (move it to scripting/legacy/include)`
		);
	}
	if (failed || unreachable.length > 0) {
		process.exit(1);
	}
	console.log(
		`plugin-deps: all ${repoIncludes().length} files under scripting/include are reached by a listed plugin`
	);
	process.exit(0);
}

if (import.meta.main && process.argv.includes("--includes")) {
	mainIncludes(process.argv.slice(2));
}

if (import.meta.main) {
	const installedAt = process.argv.indexOf("--installed");
	if (installedAt !== -1) {
		const tf = process.argv[installedAt + 1] ?? "";
		const problems = checkInstalled(tf);
		for (const p of problems) {
			console.error(`plugin-deps --installed: ${p}`);
		}
		if (problems.length > 0) {
			process.exit(1);
		}
		console.log(`plugin-deps: runtime installed in ${tf} is complete`);
	}
	const missing = [...missingDependencies(), ...missingVendoredDependencies()];
	for (const m of missing) {
		console.error(
			`${m.plugin}: requires ${m.kind} ${m.name} (${m.file}, via ${m.via}), which the pinned runtime does not provide`
		);
	}
	if (missing.length > 0) {
		process.exit(1);
	}
	console.log(
		`plugin-deps: ${listedPlugins().length} titan plugins and ${vendoredPlugins().filter((v) => v.enabled).length} enabled vendored plugins, every required dependency is provided`
	);
}
