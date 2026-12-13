// titan-admin ban check (bans.sp): source pins for the join rules. A missing
// ban answer lets the player in (logged, retried with backoff); a known ban,
// live or cached, still kicks; the dev-server refusal uses the API's own
// error code and never the "could not check" message. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { DEV_RESTRICTED_ERROR } from "../../packages/game-contract/src";

const SCRIPTING = join(
	import.meta.dir,
	"..",
	"..",
	"game/tf/addons/sourcemod/scripting"
);
const read = (rel: string) =>
	readFileSync(join(SCRIPTING, rel), "utf8").replaceAll("\r\n", "\n");

/** Body of `name` (from its header to the next top-level closing brace). */
function fn(source: string, header: string): string {
	const start = source.indexOf(header);
	expect(start).toBeGreaterThan(-1);
	const end = source.indexOf("\n}\n", start);
	return source.slice(start, end);
}

describe("titan-admin ban check", () => {
	const bans = read("titan-admin/bans.sp");
	const check = fn(bans, "bool Bans_Check(int client, bool joining)");

	test("the dev-server refusal matches the API's section error", () => {
		expect(bans).toContain(
			`#define BAN_DEV_RESTRICTED "${DEV_RESTRICTED_ERROR}"`
		);
		expect(check).toContain("This is a staff test server.");
	});

	test("no join is refused for a missing answer", () => {
		for (const file of ["titan-admin/bans.sp", "titan-admin.sp"]) {
			const source = read(file);
			expect(source).not.toContain("could not check your ban status");
			expect(source).not.toContain("Bans_KickUnverified");
		}
		// Without bans data the join goes on: skip + retry, no kick.
		expect(check).toMatch(/if \(!known && joining\)\n\t\{\n\t\tBans_Skip\(/u);
		const skip = fn(bans, "static void Bans_Skip(int client");
		expect(skip).not.toContain("KickClient");
		expect(skip).toContain("Bans_LogSkipped(client, reason)");
		expect(skip).toContain("Timer_BansRetry");
	});

	test("a known ban (live or cached) kicks before anything else", () => {
		const known = check.indexOf(
			'bool known = TitanAPI_GetBool(client, "bans.banned", banned);'
		);
		const kick = check.indexOf(
			"if (known && banned && Bans_KickIfActive(client))"
		);
		expect(known).toBeGreaterThan(-1);
		expect(kick).toBeGreaterThan(known);
		expect(kick).toBeLessThan(check.indexOf("Bans_SectionError("));
		expect(fn(bans, "static bool Bans_KickIfActive(int client)")).toContain(
			"You are banned from Titan"
		);
	});

	test("the retry refetches the bans section with a doubling delay and a cap", () => {
		const retry = fn(bans, "public Action Timer_BansRetry(Handle timer");
		expect(retry).toContain('TitanAPI_RefreshPlayer(client, "bans");');
		expect(retry).toContain("Pow(2.0, float(g_iBanRetries[client]))");
		expect(retry).toContain("BAN_RETRY_MAX_TRIES");
		// A ban or restriction that arrived in the meantime kicks here.
		expect(retry).toContain("Bans_Check(client, false)");
	});

	test("the skip is logged with its reason", () => {
		const log = fn(bans, "static void Bans_LogSkipped(int client");
		expect(log).toContain('payload.SetString("kind", "banCheckSkipped");');
		expect(log).toContain('payload.SetString("message", reason);');
	});

	test("the admin check stops waiting once the API refused the player here", () => {
		expect(read("titan-admin/roles.sp")).toContain(
			"return (Roles_Available(client) && Bans_Known(client)) || Bans_Restricted(client);"
		);
	});
});
