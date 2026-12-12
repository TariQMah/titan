/**
 * Name-collision checker for the game plugins that run together on a server.
 *
 * SourceMod keeps ONE global namespace per server for console commands
 * (case-insensitive), convars, natives, plugin libraries and the
 * `cfg/sourcemod/<name>.cfg` files written by AutoExecConfig. A collision is:
 *
 *   - command: two plugins (or two unrelated registrations of one plugin)
 *     register the same command name. Every hook runs, in plugin load order,
 *     so `!bp` opens two menus and the player sees whichever drew last.
 *     A RegAdminCmd + RegConsoleCmd pair shares one admin override, so the
 *     player command is silently gated by the admin flag (or vice versa).
 *   - convar: the second CreateConVar returns the first plugin's ConVar
 *     (default/description/bounds of the first loader win).
 *   - native: the second CreateNative fails, the plugin errors in
 *     AskPluginLoad2 and does not load.
 *   - library: RegPluginLibrary twice makes LibraryExists lie on unload.
 *   - autoexec: two plugins write the same cfg/sourcemod/<name>.cfg.
 *
 * Sources: the titan-* plugins of game/plugins.txt (static parse shared with
 * scripts/game/docs-gen.ts, plus RegServerCmd/CreateNative/RegPluginLibrary)
 * and every ENABLED vendored .smx of game/vendor/plugins.json (bytecode: the
 * string argument pushed right before `sysreq.n <native>`; plugins compiled
 * by an old spcomp fall back to a string-table scan and are marked "approx";
 * without the binary, its game/vendor/plugins-bytecode.json record).
 *
 *   bun scripts/game/collisions.ts           # report, exit 1 on any collision
 *   bun scripts/game/collisions.ts --json    # machine-readable
 *   bun scripts/game/collisions.ts --all     # include plugins/disabled/*.smx
 *   bun scripts/game/collisions.ts --stock DIR  # also the stock SourceMod
 *       # plugins a server keeps (game/vendor/stock-plugins.json), from the
 *       # sources in DIR (the pinned compiler's addons/sourcemod/scripting)
 *   bun scripts/game/collisions.ts --deps    # also fail on unmet required
 *       # extensions/libraries of the vendored binaries
 *
 * Intentional overlaps: game/collisions.allow.json (`<kind>:<name>`).
 * Wired as `bun run game:collisions` (check:hygiene runs it through
 * scripts/hygiene/game-collisions.test.ts; CI game / plugins adds --stock).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";

import {
	literal,
	pluginCommands,
	pluginConvars,
	pluginSources,
	readArgs,
} from "./docs-gen";
import {
	listedPlugins,
	providedExtensions,
	providedPlugins,
	ROOT,
} from "./plugin-deps";
import { manifestEntries, vendoredDeps, vendoredRegs } from "./vendored-record";

type Kind = "command" | "convar" | "native" | "library" | "autoexec";

interface Reg {
	approx?: boolean;
	/** Extra detail: admin flag, callback, conditional… */
	detail: string;
	kind: Kind;
	name: string;
	plugin: string;
	/** file:line, or `bytecode` for vendored binaries. */
	where: string;
}

/* ------------------------------ titan sources ----------------------------- */

const SERVER_CMD_RE = /\bRegServerCmd\s*\(/gu;
const NATIVE_RE = /\bCreateNative\s*\(/gu;
const LIBRARY_RE = /\bRegPluginLibrary\s*\(/gu;
const AUTOEXEC_RE = /\bAutoExecConfig\s*\(/gu;
const SP_EXT_RE = /\.sp$/u;
const DEFINE_STRING_RE =
	/^\s*#define\s+(?<name>\w+)\s+(?<value>"(?:[^"\\]|\\.)*")/gmu;

const lineOf = (code: string, index: number) =>
	code.slice(0, index).split("\n").length;

function titanRegs(pluginSource: string): Reg[] {
	const plugin = pluginSource.replace(SP_EXT_RE, "");
	const out: Reg[] = [];
	for (const c of pluginCommands(pluginSource)) {
		for (const name of c.names) {
			out.push({
				kind: "command",
				name,
				plugin,
				where: c.source,
				detail: `${c.admin === null ? "RegConsoleCmd" : `RegAdminCmd(${c.admin})`} → ${c.callback}`,
			});
		}
	}
	for (const v of pluginConvars(pluginSource)) {
		out.push({
			kind: "convar",
			name: v.name,
			plugin,
			where: v.source,
			detail: `default "${v.default}"`,
		});
	}
	const extra: [RegExp, Kind, string][] = [
		[SERVER_CMD_RE, "command", "RegServerCmd"],
		[NATIVE_RE, "native", "CreateNative"],
		[LIBRARY_RE, "library", "RegPluginLibrary"],
		[AUTOEXEC_RE, "autoexec", "AutoExecConfig"],
	];
	const files = pluginSources(pluginSource);
	const defines = new Map<string, string>();
	for (const file of files) {
		for (const m of file.code.matchAll(DEFINE_STRING_RE)) {
			defines.set(m[1] ?? "", literal(m[2]) ?? "");
		}
	}
	for (const file of files) {
		for (const [re, kind, fn] of extra) {
			for (const call of file.code.matchAll(re)) {
				const index = (call.index ?? 0) + call[0].length;
				const where = `${file.rel}:${lineOf(file.code, index)}`;
				const { args } = readArgs(file.code, index);
				// AutoExecConfig(autoCreate = true, name = "", folder = "sourcemod")
				const arg = kind === "autoexec" ? args[1] : args[0];
				let name = literal(arg) ?? defines.get((arg ?? "").trim()) ?? null;
				if (kind === "autoexec") {
					// Default name is "plugin.<filename>".
					name = name || `plugin.${plugin}`;
				}
				if (name === null) {
					throw new Error(`${where}: ${fn} name is not a literal: ${arg}`);
				}
				out.push({ kind, name, plugin, where, detail: fn });
			}
		}
	}
	return out;
}

/* ----------------------------- vendored .smx ------------------------------ */

const SYSREQ_N = 135; // smx-v1-opcodes.h OP_SYSREQ_N
const BYTECODE_NATIVES: Record<string, Kind> = {
	RegConsoleCmd: "command",
	RegAdminCmd: "command",
	RegServerCmd: "command",
	CreateConVar: "convar",
	CreateNative: "native",
	RegPluginLibrary: "library",
	AutoExecConfig: "autoexec",
};
const VENDOR_PREFIX_RE = /^vendor:/u;
const EXT_SUFFIX_RE = /\.ext(?:\..*)?$/u;
const CMD_NAME_RE = /^[A-Za-z0-9_+\-.]+$/u;
const PRINTABLE_RE = /^[\x20-\x7e\t\n]+$/u;
const OLD_STRING_RE = /^sm_[a-z0-9_]+$/u;

interface Smx {
	cells: Uint32Array;
	/** `__ext_*` / `__pl_*` dependencies: file + required flag. */
	deps: {
		kind: "extension" | "plugin";
		name: string;
		file: string;
		required: boolean;
	}[];
	myinfo: Record<string, string>;
	natives: string[];
	/** data offset → NUL-terminated string at a cell boundary */
	strings: Map<number, string>;
}

const cstr = (buf: Buffer, o: number) =>
	buf.subarray(o, buf.indexOf(0, o)).toString("latin1");

export function readSmx(path: string): Smx {
	let b = readFileSync(path);
	if (b.readUInt32LE(0) !== 0x53_50_46_46) {
		throw new Error(`${path}: not an .smx`);
	}
	const compression = b.readUInt8(6);
	const sections = b.readUInt8(15);
	const stringtab = b.readUInt32LE(16);
	const dataoffs = b.readUInt32LE(20);
	if (compression === 1) {
		b = Buffer.concat([
			b.subarray(0, dataoffs),
			inflateSync(b.subarray(dataoffs)),
		]);
	}
	const secs = new Map<string, [number, number]>();
	for (let i = 0; i < sections; i += 1) {
		const o = 24 + i * 12;
		secs.set(cstr(b, stringtab + b.readUInt32LE(o)), [
			b.readUInt32LE(o + 4),
			b.readUInt32LE(o + 8),
		]);
	}
	const sec = (n: string) => {
		const s = secs.get(n);
		if (!s) {
			throw new Error(`${path}: no ${n} section`);
		}
		return s;
	};
	const [namesOff] = sec(".names");
	const natives: string[] = [];
	if (secs.has(".natives")) {
		const [o, size] = sec(".natives");
		for (let i = 0; i < size / 4; i += 1) {
			natives.push(cstr(b, namesOff + b.readUInt32LE(o + i * 4)));
		}
	}
	const [dOff] = sec(".data");
	const dsize = b.readUInt32LE(dOff);
	const dstart = dOff + b.readUInt32LE(dOff + 8);
	const data = b.subarray(dstart, dstart + dsize);
	const strings = new Map<number, string>();
	for (let o = 0; o + 4 <= data.length; o += 4) {
		const end = data.indexOf(0, o);
		if (end > o + 1) {
			const s = data.subarray(o, end).toString("latin1");
			if (PRINTABLE_RE.test(s)) {
				strings.set(o, s);
			}
		}
	}
	const myinfo: Record<string, string> = {};
	const deps: Smx["deps"] = [];
	if (secs.has(".pubvars")) {
		const [po, psz] = sec(".pubvars");
		for (let i = 0; i < psz / 8; i += 1) {
			const addr = b.readUInt32LE(po + i * 8);
			const pub = cstr(b, namesOff + b.readUInt32LE(po + i * 8 + 4));
			if (pub.startsWith("__ext_")) {
				// struct Extension { name, file, autoload, required }
				deps.push({
					kind: "extension",
					name: cstr(data, data.readUInt32LE(addr)),
					file: cstr(data, data.readUInt32LE(addr + 4)),
					required: data.readInt32LE(addr + 12) !== 0,
				});
			} else if (pub.startsWith("__pl_")) {
				// struct SharedPlugin { name, file, required }
				deps.push({
					kind: "plugin",
					name: cstr(data, data.readUInt32LE(addr)),
					file: cstr(data, data.readUInt32LE(addr + 4)),
					required: data.readInt32LE(addr + 8) !== 0,
				});
			}
			if (pub === "myinfo") {
				["name", "description", "author", "version", "url"].forEach((f, k) => {
					const p = data.readUInt32LE(addr + 4 * k);
					myinfo[f] = p < data.length ? cstr(data, p) : "";
				});
			}
		}
	}
	const [cOff] = sec(".code");
	const csize = b.readUInt32LE(cOff);
	const cstart = cOff + b.readUInt32LE(cOff + 8);
	const code = Buffer.from(b.subarray(cstart, cstart + csize));
	const cells = new Uint32Array(
		code.buffer,
		code.byteOffset,
		Math.floor(code.length / 4)
	);
	return { cells, natives, strings, myinfo, deps };
}

export function smxRegs(path: string, plugin: string): Reg[] {
	const smx = readSmx(path);
	const out: Reg[] = [];
	for (const [native, kind] of Object.entries(BYTECODE_NATIVES)) {
		const idx = smx.natives.indexOf(native);
		if (idx === -1) {
			continue;
		}
		let calls = 0;
		for (let k = 1; k < smx.cells.length; k += 1) {
			if (smx.cells[k - 1] !== SYSREQ_N || smx.cells[k] !== idx) {
				continue;
			}
			calls += 1;
			// Arguments are pushed last-to-first: the name is the nearest
			// string constant pushed before the call (AutoExecConfig: the
			// nearest is the folder only when one is passed explicitly).
			for (let j = k - 2; j > Math.max(0, k - 40); j -= 1) {
				const s = smx.strings.get(smx.cells[j] ?? -1);
				if (s !== undefined && CMD_NAME_RE.test(s)) {
					// AutoExecConfig(true, "", "sourcemod"): the empty name is not
					// in the string map, so the folder is found: default name.
					const name =
						kind === "autoexec" && s === "sourcemod"
							? `plugin.${plugin.replace(VENDOR_PREFIX_RE, "")}`
							: s;
					out.push({ kind, name, plugin, where: "bytecode", detail: native });
					break;
				}
			}
		}
		if (calls === 0 && (kind === "command" || kind === "convar")) {
			// Old compiler (sysreq.c): approximate with the string table.
			for (const s of new Set(smx.strings.values())) {
				if (OLD_STRING_RE.test(s)) {
					out.push({
						kind,
						name: s,
						plugin,
						where: "strings",
						detail: `${native}? (old bytecode, string scan)`,
						approx: true,
					});
				}
			}
		}
	}
	return out;
}

interface VendorEntry {
	enabled: boolean;
	name: string;
	path: string;
}

function vendored(all: boolean): VendorEntry[] {
	return manifestEntries().filter((p) => all || p.enabled);
}

/* ------------------------------ stock sources ----------------------------- */

const STOCK_RE =
	/\b(?<kind>RegConsoleCmd|RegAdminCmd|RegServerCmd|CreateConVar|CreateNative|RegPluginLibrary)\s*\(\s*"(?<name>[^"]+)"/gu;
const STOCK_KIND: Record<string, Kind> = {
	RegConsoleCmd: "command",
	RegAdminCmd: "command",
	RegServerCmd: "command",
	CreateConVar: "convar",
	CreateNative: "native",
	RegPluginLibrary: "library",
};

interface StockPolicy {
	keep: string[];
	remove: Record<string, string>;
}

export function stockPolicy(): StockPolicy {
	return JSON.parse(
		readFileSync(join(ROOT, "game/vendor/stock-plugins.json"), "utf8")
	) as StockPolicy;
}

/**
 * Registrations of the stock plugins a server keeps: the `keep` list of
 * game/vendor/stock-plugins.json minus any replaced by a vendored .smx of the
 * same name (clientprefs).
 */
export function stockRegs(dir: string, vendoredNames: Set<string>): Reg[] {
	const kept = new Set(
		stockPolicy().keep.filter((name) => !vendoredNames.has(name))
	);
	return allStockRegs(dir).filter((r) =>
		kept.has(r.plugin.replace(STOCK_PREFIX_RE, ""))
	);
}

const STOCK_PREFIX_RE = /^stock:/u;

function allStockRegs(dir: string): Reg[] {
	const out: Reg[] = [];
	const walk = (d: string, plugin: string | null) => {
		for (const e of readdirSync(d, { withFileTypes: true })) {
			const p = join(d, e.name);
			if (e.isDirectory() && e.name !== "include" && e.name !== "testsuite") {
				walk(p, plugin ?? e.name);
			} else if (e.isFile() && e.name.endsWith(".sp")) {
				const code = readFileSync(p, "utf8");
				for (const m of code.matchAll(STOCK_RE)) {
					out.push({
						kind: STOCK_KIND[m[1] ?? ""] ?? "command",
						name: m[2] ?? "",
						plugin: `stock:${plugin ?? e.name.replace(SP_EXT_RE, "")}`,
						where: `${p.slice(dir.length + 1)}:${lineOf(code, m.index ?? 0)}`,
						detail: m[1] ?? "",
					});
				}
			}
		}
	};
	walk(dir, null);
	return out;
}

/* --------------------------------- report --------------------------------- */

export interface Collision {
	approx: boolean;
	kind: Kind;
	name: string;
	regs: Reg[];
}

export function allowlist(): Record<string, string> {
	return (
		JSON.parse(
			readFileSync(join(ROOT, "game/collisions.allow.json"), "utf8")
		) as { allow: Record<string, string> }
	).allow;
}

export function collisions(
	regs: Reg[],
	allow: Record<string, string> = {}
): Collision[] {
	const by = new Map<string, Reg[]>();
	for (const r of regs) {
		// Engine command and convar names are case-insensitive.
		const ns =
			r.kind === "command" || r.kind === "convar" ? "cmd|cvar" : r.kind;
		const key = `${ns}\u0000${r.name.toLowerCase()}`;
		by.set(key, [...(by.get(key) ?? []), r]);
	}
	const out: Collision[] = [];
	for (const rs of by.values()) {
		const owners = new Set(rs.map((r) => `${r.plugin}\u0000${r.detail}`));
		const plugins = new Set(rs.map((r) => r.plugin));
		// Same plugin + same callback registering a name twice is harmless.
		if (owners.size < 2) {
			continue;
		}
		// A convar and a command of one plugin with the same name is not a
		// collision we care about; across plugins it is (engine refuses one).
		if (plugins.size < 2 && new Set(rs.map((r) => r.kind)).size > 1) {
			continue;
		}
		// Overlaps between stock plugins are SourceMod's own business.
		if ([...plugins].every((p) => STOCK_PREFIX_RE.test(p))) {
			continue;
		}
		const name = rs[0]?.name.toLowerCase() ?? "";
		if (rs.some((r) => `${r.kind}:${name}` in allow)) {
			continue;
		}
		out.push({
			kind: rs[0]?.kind ?? "command",
			name: rs[0]?.name ?? "",
			regs: rs,
			approx: rs.some((r) => r.approx),
		});
	}
	return out.sort(
		(a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name)
	);
}

export interface Report {
	collisions: Collision[];
	registrations: number;
	unmet: string[];
}

/** Every registration of the titan, enabled vendored and (optionally) kept stock plugins. */
export function registrations(opts: { all?: boolean; stock?: string } = {}) {
	const regs: Reg[] = [];
	for (const p of listedPlugins()) {
		regs.push(...titanRegs(p));
	}
	const vend = vendored(opts.all ?? false);
	for (const v of vend) {
		regs.push(...vendoredRegs(v, `vendor:${v.name}`, smxRegs));
	}
	if (opts.stock) {
		regs.push(...stockRegs(opts.stock, new Set(vend.map((v) => v.name))));
	}
	return regs;
}

/** Required dependencies of the vendored binaries the runtime does not provide. */
export function unmetVendoredDeps(regs: Reg[], all = false): string[] {
	const exts = providedExtensions();
	// SourceMod satisfies a REQUIRE_PLUGIN dependency by library NAME
	// (RegPluginLibrary), not by file. The stock plugins vendor.sh installs
	// (adminmenu) count too, also when --stock is not given.
	const libraries = new Set([
		...regs.filter((r) => r.kind === "library").map((r) => r.name),
		...providedPlugins().libraries,
	]);
	const unmet: string[] = [];
	for (const v of vendored(all)) {
		for (const d of vendoredDeps(v)) {
			const ext = d.file.replace(EXT_SUFFIX_RE, ".ext");
			const ok =
				!d.required ||
				(d.kind === "extension"
					? ext === "core" || exts.has(ext)
					: libraries.has(d.name));
			if (!ok) {
				unmet.push(
					d.kind === "extension"
						? `${v.path}: requires extension ${d.file} (not provided by game/vendor/lock.json)`
						: `${v.path}: requires library "${d.name}" (${d.file}) that no installed plugin registers`
				);
			}
		}
	}
	return unmet;
}

export function report(opts: { all?: boolean; stock?: string } = {}): Report {
	const regs = registrations(opts);
	return {
		registrations: regs.length,
		collisions: collisions(regs, allowlist()),
		unmet: unmetVendoredDeps(regs, opts.all),
	};
}

if (import.meta.main) {
	const argv = process.argv.slice(2);
	const stockIdx = argv.indexOf("--stock");
	const stock = stockIdx === -1 ? undefined : argv[stockIdx + 1];
	if (stockIdx !== -1 && !stock) {
		console.error("collisions: --stock needs the SourceMod scripting dir");
		process.exit(2);
	}
	const failOnDeps = argv.includes("--deps");
	const r = report({ all: argv.includes("--all"), stock });
	if (argv.includes("--json")) {
		console.log(JSON.stringify(r, null, 2));
	} else {
		console.log(
			`${r.registrations} registrations, ${r.collisions.length} collisions`
		);
		for (const c of r.collisions) {
			console.log(`\n[${c.kind}] ${c.name}${c.approx ? " (approx)" : ""}`);
			for (const reg of c.regs) {
				console.log(
					`  ${reg.plugin.padEnd(26)} ${reg.where.padEnd(38)} ${reg.detail}`
				);
			}
		}
		if (r.unmet.length > 0) {
			console.log(
				`\n${r.unmet.length} unmet required dependencies of vendored plugins${failOnDeps ? "" : " (not failing; --deps)"}:`
			);
			for (const u of r.unmet) {
				console.log(`  ${u}`);
			}
		}
	}
	process.exit(
		r.collisions.length > 0 || (failOnDeps && r.unmet.length > 0) ? 1 : 0
	);
}
