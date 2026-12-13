import { describe, expect, test } from "bun:test";

import {
	failedExtensions,
	failedSigscans,
	parseErrorLog,
	parseTestLines,
	suiteProblems,
} from "./report";

describe("parseTestLines", () => {
	test("reads PASS, FAIL with a detail, and DONE per suite", () => {
		const text = [
			"some engine noise",
			"[TITAN TEST] BEGIN taunts",
			"[TITAN TEST] PASS taunts: taunt table: item ids are unique",
			"[TITAN TEST] FAIL taunts: Kazotsky Kick (1196) plays for class 3 (not taunting)",
			"[TITAN TEST] FAIL boot: titan-law.smx runs",
			"[TITAN TEST] DONE taunts checks=2 failed=1",
		].join("\r\n");
		const suites = parseTestLines(text);
		const taunts = suites.get("taunts");
		expect(taunts?.passed).toEqual(["taunt table: item ids are unique"]);
		expect(taunts?.failed).toEqual([
			{
				check: "Kazotsky Kick (1196) plays for class 3",
				detail: "not taunting",
			},
		]);
		expect(taunts?.done).toEqual({ checks: 2, failed: 1 });
		expect(suites.get("boot")?.failed).toEqual([
			{ check: "titan-law.smx runs", detail: "" },
		]);
		expect(suites.get("boot")?.done).toBeNull();
	});

	test("finds lines with a console prefix in front", () => {
		const suites = parseTestLines(
			"12:00:01 [TITAN TEST] PASS api: titan-api is Online within 90s"
		);
		expect(suites.get("api")?.passed).toEqual([
			"titan-api is Online within 90s",
		]);
	});
});

describe("suiteProblems", () => {
	test("a suite that printed nothing is a problem", () => {
		expect(suiteProblems(undefined, "api")).toEqual([
			"api: the suite printed nothing",
		]);
	});

	test("a clean suite has no problems", () => {
		const s = parseTestLines(
			"[TITAN TEST] PASS boot: a\n[TITAN TEST] PASS boot: b\n[TITAN TEST] DONE boot checks=2 failed=0"
		).get("boot");
		expect(suiteProblems(s, "boot")).toEqual([]);
	});

	test("failed checks, a missing DONE, wrong counts and empty suites are problems", () => {
		const failed = parseTestLines("[TITAN TEST] FAIL x: c (why)").get("x");
		expect(suiteProblems(failed, "x")).toEqual([
			"x: c (why)",
			"x: the suite did not finish (no DONE line)",
		]);
		const miscount = parseTestLines(
			"[TITAN TEST] PASS x: a\n[TITAN TEST] DONE x checks=3 failed=0"
		).get("x");
		expect(suiteProblems(miscount, "x")).toEqual([
			"x: DONE reports 3 checks, the log has 1",
		]);
		const empty = parseTestLines("[TITAN TEST] DONE x checks=0 failed=0").get(
			"x"
		);
		expect(suiteProblems(empty, "x")).toEqual(["x: the suite ran no checks"]);
	});
});

describe("parseErrorLog", () => {
	test("keeps real errors with their stack, drops session banners", () => {
		const log = [
			"L 12/01/2026 - 16:40:00: SourceMod error session started",
			'L 12/01/2026 - 16:40:00: Info (map "cp_badlands") (file "errors_20261201.log")',
			"L 12/01/2026 - 16:40:02: [SM] Exception reported: Invalid client index 0",
			"L 12/01/2026 - 16:40:02: [SM] Blaming: titan-hud.smx",
			"[SM]   [0] GetClientTeam",
			"L 12/01/2026 - 16:41:00: SourceMod error session closed",
		].join("\n");
		expect(parseErrorLog(log)).toEqual([
			"[SM] Exception reported: Invalid client index 0",
			"[SM] Blaming: titan-hud.smx\n[SM]   [0] GetClientTeam",
		]);
	});

	test("an empty log has no entries", () => {
		expect(parseErrorLog("")).toEqual([]);
	});
});

describe("failedExtensions", () => {
	test("lists only failed or missing extensions", () => {
		const list = [
			"[SM] Displaying 3 extensions:",
			"[01] REST in Pawn (1.3.2): Provides HTTP and JSON natives for plugins",
			'[02] <FAILED> file "dhooks.ext.dll": not found',
			'[03] <NO FILE> "steamtools.ext"',
		].join("\n");
		expect(failedExtensions(list)).toEqual([
			'[02] <FAILED> file "dhooks.ext.dll": not found',
			'[03] <NO FILE> "steamtools.ext"',
		]);
	});
});

describe("failedSigscans", () => {
	test("lists each failed signature once, with its extension", () => {
		const log = [
			"L 12/13/2026 - 08:16:40: [SM] Exception reported: [SDKTOOLS] Sigscan for FireOutput failed",
			"L 12/13/2026 - 08:27:49: [TF2] Sigscan for CanPlayerBeTeleported failed",
			"L 12/13/2026 - 08:27:49: [TF2] Sigscan for CanPlayerBeTeleported failed",
			"L 12/13/2026 - 08:27:50: [SM] Loaded plugin titan-law.smx",
		].join("\r\n");
		expect(failedSigscans(log)).toEqual([
			"SDKTOOLS FireOutput",
			"TF2 CanPlayerBeTeleported",
		]);
		expect(failedSigscans("[SM] nothing failed here")).toEqual([]);
	});
});
