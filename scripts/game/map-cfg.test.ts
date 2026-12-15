// Old Hub map-cfg loader (game/server/plugins/titan-mapconfigs.sp), replayed
// over the configs in game/custom/hub/map-cfg: on each map unload_gamemodes.cfg
// runs, then every <prefix>.cfg whose name starts the map, in path order. The
// server keeps loaded plugins and cvar values across map changes, so these
// tests carry both from map to map and check that nothing one mode sets leaks
// into the next (issue #40: x1000 left on under Freak Fortress and Dodgeball).
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const MAP_CFG = join(ROOT, "game", "custom", "hub", "map-cfg");
const MAP_CYCLE = join(ROOT, "game", "custom", "hub", "umc_mapcycle.txt");
const EXEC_PREFIX = "sourcemod/map-cfg/";
const TOKEN_RE = /"(?<quoted>[^"]*)"|(?<bare>\S+)/gu;
const CYCLE_RE =
	/^\s*"(?<map>[^"]+)"\s*\{\s*(?:"display"\s*"(?<display>[^"]+)"\s*)?\}/u;
const LINE_RE = /\r?\n/u;
// Plugin cvars: only the plugin reads them, and the mode that loads the plugin
// sets them. hostname: every mode config sets it and titan-server formats it.
const NOT_ENGINE = [
	"cv_bumpercar_",
	"hale_",
	"mgemod_",
	"mtf2_",
	"pb_",
	"portalgun_",
	"sb_",
	"sbox_",
	"sf2_",
	"sm_",
	"tf2x10", // tf2x10_, tf2x100_, tf2x1000_
];
const isEngineCvar = (name: string) =>
	name !== "hostname" && !NOT_ENGINE.some((p) => name.startsWith(p));

const X1000 = "ctf_2fort";
const FF2 = "vsh_manncohq_v14";
const DODGEBALL = "tfdb_box_night_a3";
const X1000_PLUGIN = "disabled/tf2x1000";
const FF2_PLUGIN = "disabled/freakfortress/freak_fortress_2";
const DB_PLUGIN = "disabled/dodgeball/tf2_dodgeball";

interface Server {
	cvars: Map<string, string>;
	plugins: Set<string>;
}

const texts = new Map<string, string[]>();
function lines(rel: string): string[] {
	let cached = texts.get(rel);
	if (!cached) {
		cached = readFileSync(join(MAP_CFG, rel), "utf8").split(LINE_RE);
		texts.set(rel, cached);
	}
	return cached;
}

function tokens(line: string): string[] {
	const out: string[] = [];
	for (const m of line.matchAll(TOKEN_RE)) {
		const { quoted, bare } = m.groups ?? {};
		const word = quoted ?? bare ?? "";
		if (bare?.startsWith("//")) {
			break;
		}
		out.push(word);
	}
	return out;
}

/** Runs one config file the way the engine does, with SourceMod's commands. */
function exec(server: Server, rel: string, depth = 0): void {
	if (depth > 8) {
		throw new Error(`exec loop at ${rel}`);
	}
	for (const line of lines(rel)) {
		const t = tokens(line.trim());
		const [cmd, a, b, c] = t;
		if (!cmd || cmd.startsWith("#")) {
			continue;
		}
		if (cmd === "exec") {
			// server.cfg and other files outside the tree set none of these cvars
			if (a?.startsWith(EXEC_PREFIX)) {
				exec(server, a.slice(EXEC_PREFIX.length), depth + 1);
			}
		} else if (cmd === "sm" && a === "plugins" && c) {
			if (b === "load") {
				server.plugins.add(c);
			} else if (b === "unload") {
				server.plugins.delete(c);
			}
		} else if (cmd === "sm_cvar" && a !== undefined && b !== undefined) {
			server.cvars.set(a, b);
		} else if (a !== undefined) {
			server.cvars.set(cmd, a);
		}
	}
}

function walk(dir: string): string[] {
	const out: string[] = [];
	for (const name of readdirSync(dir)) {
		const full = join(dir, name);
		if (statSync(full).isDirectory()) {
			out.push(...walk(full));
		} else if (name.toLowerCase().endsWith(".cfg")) {
			out.push(relative(MAP_CFG, full).replaceAll("\\", "/"));
		}
	}
	return out;
}
const ALL = walk(MAP_CFG);

/** The configs titan-mapconfigs runs for a map, in its order. */
function configsFor(map: string): string[] {
	const lower = map.toLowerCase();
	return ALL.filter((rel) => {
		const name = rel.slice(rel.lastIndexOf("/") + 1, -4);
		return !name.includes("load_") && lower.startsWith(name.toLowerCase());
	}).sort((x, y) => (x < y ? -1 : Number(x > y)));
}

function changeLevel(server: Server, map: string): Server {
	exec(server, "unload_gamemodes.cfg");
	for (const rel of configsFor(map)) {
		exec(server, rel);
	}
	return server;
}

function play(...maps: string[]): Server {
	const server: Server = { cvars: new Map(), plugins: new Set() };
	for (const map of maps) {
		changeLevel(server, map);
	}
	return server;
}

function engineCvars(server: Server): Record<string, string> {
	return Object.fromEntries(
		[...server.cvars].filter(([name]) => isEngineCvar(name)).sort()
	);
}

function cycleMaps(): string[] {
	const maps = new Set<string>();
	for (const line of readFileSync(MAP_CYCLE, "utf8").split(LINE_RE)) {
		const m = CYCLE_RE.exec(line);
		if (m?.groups?.map) {
			maps.add(m.groups.display ?? m.groups.map);
		}
	}
	return [...maps];
}

describe("hub map-cfg: x1000, Freak Fortress and Dodgeball (issue #40)", () => {
	test("each mode is found from its map prefix", () => {
		expect(configsFor(X1000)).toContain("x1000/ctf_2fort.cfg");
		expect(configsFor(FF2)).toEqual(["freakfortress/vsh_.cfg"]);
		expect(configsFor("ff2_example_map")).toEqual(["freakfortress/ff2_.cfg"]);
		expect(configsFor(DODGEBALL)).toEqual(["dodgeball/tfdb_.cfg"]);
	});

	test("x1000 -> Freak Fortress: x1000 off, its cvars back, FF2 on", () => {
		const s = play(X1000, FF2);
		expect(s.plugins.has(X1000_PLUGIN)).toBe(false);
		expect(s.plugins.has(FF2_PLUGIN)).toBe(true);
		expect(s.plugins.has(DB_PLUGIN)).toBe(false);
		expect(s.cvars.get("sv_airaccelerate")).toBe("10");
		expect(s.cvars.get("tf_grapplinghook_enable")).toBe("0");
		expect(s.cvars.get("tf_bot_quota")).toBe("2");
		expect(s.cvars.get("mp_timelimit")).toBe("60");
		expect(s.cvars.get("tf_arena_round_time")).toBe("450");
	});

	test("Freak Fortress -> Dodgeball: FF2 off, its round time and team names back", () => {
		const s = play(X1000, FF2, DODGEBALL);
		expect(s.plugins.has(X1000_PLUGIN)).toBe(false);
		expect(s.plugins.has(FF2_PLUGIN)).toBe(false);
		expect(s.plugins.has(DB_PLUGIN)).toBe(true);
		expect(s.cvars.get("tf_arena_round_time")).toBe("0");
		expect(s.cvars.get("mp_tournament_blueteamname")).toBe("BLU");
		expect(s.cvars.get("sv_airaccelerate")).toBe("10");
	});

	test("Dodgeball -> x1000: x1000 back on with its own cvars", () => {
		const s = play(X1000, FF2, DODGEBALL, X1000);
		expect(s.plugins.has(X1000_PLUGIN)).toBe(true);
		expect(s.plugins.has(FF2_PLUGIN)).toBe(false);
		expect(s.plugins.has(DB_PLUGIN)).toBe(false);
		expect(s.cvars.get("sv_airaccelerate")).toBe("150");
		expect(s.cvars.get("tf_grapplinghook_enable")).toBe("1");
		expect(s.cvars.get("tf_bot_quota")).toBe("10");
	});

	test("x1000 / x10 mode cvars are on only with their plugin (they outlive it)", () => {
		expect(play(DODGEBALL, X1000).cvars.get("tf2x1000_enabled")).toBe("1");
		const ff2 = play(X1000, FF2);
		expect(ff2.cvars.get("tf2x1000_enabled")).toBe("0");
		expect(ff2.cvars.get("tf2x10_enabled")).toBe("1");
		const db = play(X1000, FF2, DODGEBALL);
		expect(db.cvars.get("tf2x1000_enabled")).toBe("0");
		expect(db.cvars.get("tf2x10_enabled")).toBe("0");
		const vsh = play(FF2, "vsh_distillery");
		expect(vsh.plugins.has("disabled/tf2x10")).toBe(false);
		expect(vsh.cvars.get("tf2x10_enabled")).toBe("0");
	});

	test("every engine cvar a map config sets is reset by unload_gamemodes.cfg", () => {
		const reset = play().cvars;
		exec({ cvars: reset, plugins: new Set() }, "unload_gamemodes.cfg");
		const missing = new Set<string>();
		for (const rel of ALL) {
			const s: Server = { cvars: new Map(), plugins: new Set() };
			exec(s, rel);
			for (const name of s.cvars.keys()) {
				if (isEngineCvar(name) && !reset.has(name)) {
					missing.add(`${name} (${rel})`);
				}
			}
		}
		expect([...missing].sort()).toEqual([]);
	});

	test("after any mode, x1000, Freak Fortress and Dodgeball maps start as on a fresh server", () => {
		const before = new Map<string, string>();
		for (const map of cycleMaps()) {
			before.set(configsFor(map).join(" "), map);
		}
		const leaks: string[] = [];
		for (const target of [X1000, FF2, DODGEBALL]) {
			const fresh = play(target);
			for (const prev of before.values()) {
				const s = play(prev, target);
				if (
					JSON.stringify(engineCvars(s)) !== JSON.stringify(engineCvars(fresh))
				) {
					leaks.push(`cvars: ${prev} -> ${target}`);
				}
				const extra = [...s.plugins].filter((p) => !fresh.plugins.has(p));
				if (extra.length) {
					leaks.push(`plugins: ${prev} -> ${target}: ${extra.join(", ")}`);
				}
			}
		}
		expect(leaks).toEqual([]);
	});
});
