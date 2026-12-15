// biome-ignore-all lint/performance/useTopLevelRegex: each pattern is used once, next to the finding it pins
// In-game commands answer locally first (HK <-> API is ~0.4-1 s a round trip),
// and TitanAPI_Get never recurses (live HK / soak "Not enough space on the
// heap" in Http_SortStrings <- Http_CacheKey <- Http_Get <- Native_Get).
// Source pins on extracted function bodies, plus a model of the cache key
// bound, next to `scripts/game/compile.sh` (warnings as errors).
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPTING = join(
	import.meta.dir,
	"..",
	"..",
	"game/tf/addons/sourcemod/scripting"
);
const read = (rel: string) => readFileSync(join(SCRIPTING, rel), "utf8");

/** Body (between the outer braces) of a SourcePawn function definition. */
function body(name: string, source: string): string {
	const head = new RegExp(
		`^(?:public |static |stock )*[A-Za-z_][\\w:]* ${name}\\([^;{]*?\\)\\s*\\{`,
		"mu"
	);
	const m = head.exec(source);
	if (!m) {
		throw new Error(`function ${name} not found`);
	}
	let depth = 1;
	let i = m.index + m[0].length;
	const start = i;
	for (; i < source.length && depth > 0; i += 1) {
		if (source[i] === "{") {
			depth += 1;
		} else if (source[i] === "}") {
			depth -= 1;
		}
	}
	return source.slice(start, i - 1);
}

/** Top-level comma split of a call's argument text. */
function args(text: string): string[] {
	const out: string[] = [];
	let depth = 0;
	let quoted = false;
	let cur = "";
	for (const c of text) {
		if (c === '"') {
			quoted = !quoted;
		} else if (!quoted && c === "(") {
			depth += 1;
		} else if (!quoted && c === ")") {
			depth -= 1;
		} else if (!quoted && depth === 0 && c === ",") {
			out.push(cur.trim());
			cur = "";
			continue;
		}
		cur += c;
	}
	out.push(cur.trim());
	return out;
}

/** Every `TitanAPI_Get(...)` call of the plugin sources: file, args, offset. */
function getCalls(): {
	file: string;
	args: string[];
	at: number;
	src: string;
}[] {
	const calls: { file: string; args: string[]; at: number; src: string }[] = [];
	const files = readdirSync(SCRIPTING, { recursive: true, encoding: "utf8" })
		.filter((f) => f.endsWith(".sp") && !f.startsWith("include"))
		.map((f) => f.replaceAll("\\", "/"));
	for (const file of files) {
		const src = read(file);
		for (const m of src.matchAll(/TitanAPI_Get\(/gu)) {
			let depth = 1;
			let i = m.index + m[0].length;
			const start = i;
			for (; i < src.length && depth > 0; i += 1) {
				if (src[i] === "(") {
					depth += 1;
				} else if (src[i] === ")") {
					depth -= 1;
				}
			}
			calls.push({
				file,
				args: args(src.slice(start, i - 1)),
				at: m.index,
				src,
			});
		}
	}
	return calls;
}

const http = read("titan-api/http.sp");

/**
 * Model of Http_CacheKey: the key, or null when it would not fit (`maxlen`
 * from `char cacheKey[N]`, the 64/256 name/value buffers of the plugin).
 */
function cacheKey(
	path: string,
	query: Record<string, string>,
	maxlen: number
): string | null {
	let key = `get:${path}`;
	if (key.length >= maxlen - 1) {
		return null;
	}
	const names = Object.keys(query).sort();
	for (const [i, name] of names.entries()) {
		const value = query[name] ?? "";
		if (name.length >= 63 || value.length >= 255) {
			return null;
		}
		const next = `${key}${i === 0 ? "?" : "&"}${name}=${value}`;
		if (next.length >= maxlen - 1) {
			return null;
		}
		key = next;
	}
	return key;
}

describe("TitanAPI_Get: no recursion, bounded cache key (heap)", () => {
	const get = body("Http_Get", http);
	const key = body("Http_CacheKey", http);

	test("a local answer is delivered on the next frame, never inside the call", () => {
		expect(get).not.toContain("Http_Call(");
		expect(get.match(/Http_Defer\(/gu)?.length).toBe(2);
		expect(body("Http_Defer", http)).toContain(
			"RequestFrame(Frame_HttpDeliver, pack)"
		);
		const deliver = body("Frame_HttpDeliver", http);
		expect(deliver).toContain("Http_Call(fwd, status, body, error, data)");
		expect(deliver).toContain("delete body;");
		expect(deliver).toContain("delete fwd;");
	});

	test("no plugin sort comparator (the frame the heap ran out in)", () => {
		expect(http).not.toMatch(/SortCustom\(/u);
		expect(http).not.toMatch(/Http_SortStrings\(/u);
		expect(key).toContain("names.Sort(Sort_Ascending, Sort_String)");
	});

	test("a key that would be cut is never cached", () => {
		expect(key).toContain(
			"snap.GetKey(i, name, sizeof(name)) >= sizeof(name) - 1"
		);
		expect(key).toContain(
			"query.GetString(name, value, sizeof(value), valueLen)"
		);
		expect(key).toContain("valueLen >= sizeof(value) - 1 || len >= maxlen - 1");
		expect(key).toContain("char name[64], value[256];");
		expect(get).toMatch(
			/if \(waitSeconds > 0 \|\| !Http_CacheKey\(path, query, cacheKey, sizeof\(cacheKey\)\)\)\s*\{\s*cacheKey\[0\] = '\\0';\s*cacheSeconds = 0;\s*freshSeconds = 0;/u
		);
		// The response side reads back the same key size.
		const sizes = [...http.matchAll(/char cacheKey\[(?<size>\d+)\]/gu)].map(
			(m) => Number(m.groups?.size)
		);
		expect(sizes).toEqual([512, 512]);
	});

	test("many or large query params: not cached, distinct small queries keep distinct keys", () => {
		const max = 512;
		const many: Record<string, string> = {};
		for (let i = 0; i < 200; i += 1) {
			many[`param${i}`] = `value${i}`;
		}
		expect(cacheKey("/server/commands", many, max)).toBeNull();
		expect(cacheKey("/news", { q: "x".repeat(300) }, max)).toBeNull();
		expect(cacheKey("/news", { ["n".repeat(80)]: "1" }, max)).toBeNull();
		expect(cacheKey(`/${"p".repeat(600)}`, {}, max)).toBeNull();
		// A query that just fits stays whole; one more byte and it is not cached.
		const fit = cacheKey("/a", { q: "y".repeat(254) }, max);
		expect(fit).toBe(`get:/a?q=${"y".repeat(254)}`);
		const near: Record<string, string> = {};
		for (let i = 0; i < 40; i += 1) {
			near[`k${String(i).padStart(2, "0")}`] = "v".repeat(6);
		}
		const whole = cacheKey("/b", near, max);
		expect(whole?.length).toBeLessThan(max - 1);
		const more = { ...near, k99: "v".repeat(200) };
		expect(cacheKey("/b", more, max)).toBeNull();
		// Order-independent and never truncated into a shared prefix.
		expect(cacheKey("/c", { b: "2", a: "1" }, max)).toBe("get:/c?a=1&b=2");
		expect(cacheKey("/c", { a: "1" }, max)).not.toBe(
			cacheKey("/c", { a: "1", b: "2" }, max)
		);
	});

	test("freshSeconds: optional 7th native param, local first only when online", () => {
		const natives = read("titan-api/natives.sp");
		expect(body("Native_Get", natives)).toContain(
			"numParams >= 7 ? GetNativeCell(7) : 0"
		);
		expect(read("include/titan/api.inc")).toMatch(
			/native void TitanAPI_Get\([^;]*int freshSeconds = 0\);/u
		);
		expect(get.indexOf("Http_Cached(cacheKey, freshSeconds)")).toBeGreaterThan(
			get.indexOf("if (offline || path[0] != '/')")
		);
		expect(get).toContain("if (freshSeconds > cacheSeconds)");
	});

	test("freshSeconds only on server-wide reads (never a player's own data)", () => {
		const fresh = getCalls().filter((c) => c.args.length >= 7);
		expect(fresh.length).toBeGreaterThanOrEqual(15);
		for (const call of fresh) {
			let path = call.args[0] ?? "";
			if (!path.startsWith('"')) {
				// A built path: the last Format into it before the call.
				const before = call.src.slice(0, call.at);
				const formats = [
					...before.matchAll(
						new RegExp(`Format\\(${path}, sizeof\\(${path}\\), ("[^"]*")`, "gu")
					),
				];
				path = formats.at(-1)?.[1] ?? "";
			}
			expect(`${call.file}: ${path}`).toMatch(/: "\/(?!players|me\b)/u);
			expect(Number.isNaN(Number(call.args[5]))).toBe(false);
			expect(call.args[5]).toBe("0"); // never on a long poll
		}
	});
});

describe("outbox: an immediate row does not wait for the 1 s tick", () => {
	test("an urgent row queued while a batch flew goes out on the next frame", () => {
		const handle = body("Sync_HandleBatch", read("titan-api/sync.sp"));
		const tail = handle.slice(handle.lastIndexOf("Sync_ApplyTuning(config)"));
		expect(tail).toMatch(
			/if \(g_bUrgent\)\s*\{\s*RequestFrame\(Frame_Flush\);/u
		);
	});
});

describe("!inv: backpack pages from memory", () => {
	const cache = read("titan-items/invcache.sp");

	test("opening the backpack reads the cache before the API", () => {
		const open = body("Backpack_Open", read("titan-items/backpack.sp"));
		expect(open.indexOf("InvCache_Get(")).toBeGreaterThan(-1);
		expect(open.indexOf("InvCache_Get(")).toBeLessThan(
			open.indexOf("InvCache_Fetch(")
		);
		expect(open).not.toContain("TitanAPI_Get(");
	});

	test("any resolved event, section change or disconnect drops the pages", () => {
		expect(
			body("TitanAPI_OnEventResult", read("titan-items/actions.sp"))
		).toContain("InvCache_OnEventResult(steamId64, status)");
		const items = read("titan-items.sp");
		expect(body("OnClientDisconnect", items)).toContain("InvCache_Reset(");
		expect(body("TitanAPI_OnPlayerLoaded", items)).toContain("InvCache_Drop(");
		expect(items).toMatch(/"inventory"[\s\S]*InvCache_Drop\(/u);
		const result = body("InvCache_OnEventResult", cache);
		expect(result).toContain("status == TitanEvent_Retry");
		expect(result).toContain("InvCache_Drop(client)");
	});

	test("a page read before a drop is never stored (epoch)", () => {
		expect(body("InvCache_Drop", cache)).toContain("s_Epoch[client]++");
		expect(body("InvCache_Fetch", cache)).toContain(
			"pack.WriteCell(s_Epoch[client])"
		);
		const onPage = body("InvCache_OnPage", cache);
		expect(onPage).toContain("epoch == s_Epoch[client]");
		expect(onPage).toContain("CloneHandle(body)");
		expect(body("InvCache_Get", cache)).toContain("INVCACHE_SECONDS");
	});
});
