// titan-admin ban check (bans.sp): source pins for the join rules, one per
// case. A missing ban answer (API unreachable, timed out, 5xx, refused, or
// the section missing / NOT_PRESENT) lets the player in, is logged and sent
// for the staff alert with its reason, and is retried with backoff; a known
// ban, live or cached, still kicks; the dev-server refusal uses the API's own
// error code and never the "could not check" message. Lifetime Titan+ is
// pinned in apps/server (protocol-snapshot.test.ts). `bun run game:test`.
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

const SKIP_BRANCH_RE =
	/if \(!known && joining\)\n\t\{\n\t\tchar reason\[64\];\n\t\tBans_SkipReason\(error, reason, sizeof\(reason\)\);\n\t\tBans_Skip\(client, reason\);/u;
const STATE_CASE_RE =
	/case (?<state>TitanApi_\w+): strcopy\(reason, maxlen, "(?<text>[^"]+)"\);/gu;
const DEFAULT_CASE_RE =
	/default: strcopy\(reason, maxlen, "(?<text>[^"]+)"\);/u;
const STUB_REASON_RE =
	/if \(error\[0\] != '\\0'\)\n\t\{\n\t\tstrcopy\(reason, maxlen, error\);\n\t\treturn;/u;
const DEV_KICK_RE =
	/^StrEqual\(error, BAN_DEV_RESTRICTED\)\)\n\t\{\n\t\tKickClient\(client, "This is a staff test server\./u;
const KICK_RE = /KickClient\(/gu;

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
	const skip = fn(bans, "static void Bans_Skip(int client");
	const reasonOf = fn(bans, "static void Bans_SkipReason(");
	const byState = new Map(
		[...reasonOf.matchAll(STATE_CASE_RE)].map((m) => [
			m.groups?.state,
			m.groups?.text,
		])
	);

	test("only a confirmed ban and the dev refusal kick", () => {
		expect(bans.match(KICK_RE)).toHaveLength(2);
		expect(skip).not.toContain("KickClient");
		for (const file of ["titan-admin/bans.sp", "titan-admin.sp"]) {
			const source = read(file);
			expect(source).not.toContain("could not check your ban status");
			expect(source).not.toContain("Bans_KickUnverified");
		}
	});

	test("dev-tier player outside the dev list: told it is a staff test server", () => {
		expect(bans).toContain(
			`#define BAN_DEV_RESTRICTED "${DEV_RESTRICTED_ERROR}"`
		);
		const dev = check.indexOf("StrEqual(error, BAN_DEV_RESTRICTED)");
		expect(dev).toBeGreaterThan(-1);
		expect(check.slice(dev)).toMatch(DEV_KICK_RE);
	});

	test("API unreachable or timed out: the player joins, reason says so", () => {
		expect(check).toMatch(SKIP_BRANCH_RE);
		expect(byState.get("TitanApi_Degraded")).toBe(
			"API unreachable (timeout or 5xx)"
		);
		// titan-api's breaker: failed or hung lane requests make it Degraded.
		const sync = read("titan-api/sync.sp");
		expect(fn(sync, "void Sync_Failure(")).toContain(
			"SetApiState(TitanApi_Degraded);"
		);
	});

	test("API refusal (401/403) or 5xx: the player joins, reason says so", () => {
		expect(byState.get("TitanApi_Misconfigured")).toBe(
			"API refused the server (401/403)"
		);
		const sync = read("titan-api/sync.sp");
		expect(fn(sync, "void Sync_OnAuthFailure(int status)")).toContain(
			"SetApiState(TitanApi_Misconfigured, reason);"
		);
		// A 5xx is a failure like a timeout: Degraded, the case above.
		expect(byState.get("TitanApi_Degraded")).toContain("5xx");
	});

	test("section missing or an error stub (NOT_PRESENT): the player joins with that reason", () => {
		expect(reasonOf.match(DEFAULT_CASE_RE)?.groups?.text).toBe(
			"section missing"
		);
		// A stub's own error (NOT_PRESENT, UNAVAILABLE) is the reason as is.
		expect(reasonOf).toMatch(STUB_REASON_RE);
		expect(byState.get("TitanApi_Starting")).toBeDefined();
	});

	test("a confirmed ban (live or cached) still kicks, before anything else", () => {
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

	test("every skip is logged and sent for the staff alert with its reason", () => {
		expect(skip).toContain("LogMessage(");
		expect(skip).toContain("Bans_LogSkipped(client, reason)");
		const log = fn(bans, "static void Bans_LogSkipped(int client");
		expect(log).toContain('payload.SetString("kind", "banCheckSkipped");');
		expect(log).toContain('payload.SetString("message", reason);');
		expect(log).toContain("TitanAPI_Emit(client, TITAN_EV_ADMIN_LOG");
	});

	test("the retry refetches the bans section with a doubling delay and a cap", () => {
		expect(skip).toContain("Timer_BansRetry");
		const retry = fn(bans, "public Action Timer_BansRetry(Handle timer");
		expect(retry).toContain('TitanAPI_RefreshPlayer(client, "bans");');
		expect(retry).toContain("Pow(2.0, float(g_iBanRetries[client]))");
		expect(retry).toContain("BAN_RETRY_MAX_TRIES");
		// A ban or restriction that arrived in the meantime kicks here.
		expect(retry).toContain("Bans_Check(client, false)");
	});

	test("a snapshot without the bans answer (NOT_PRESENT before session.start) does not end the wait", () => {
		const loaded = fn(
			read("titan-admin/roles.sp"),
			"void Roles_OnPlayerLoaded(int client)"
		);
		expect(loaded).toContain(
			"if (g_bRolesPending[client])\n\t{\n\t\tif (Roles_Ready(client))\n\t\t{\n\t\t\tRoles_Finish(client);"
		);
	});

	test("the admin check stops waiting once the API refused the player here", () => {
		expect(read("titan-admin/roles.sp")).toContain(
			"return (Roles_Available(client) && Bans_Known(client)) || Bans_Restricted(client);"
		);
	});
});
