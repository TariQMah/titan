/**
 * Reads what a live test run left behind: the `[TITAN TEST]` lines the test
 * plugins print to the server console (console.log via -condebug), and the
 * SourceMod error log. Pure functions, unit tested in report.test.ts.
 *
 * Line format (game/tests/include/titan/test.inc):
 *   [TITAN TEST] PASS <suite>: <check>
 *   [TITAN TEST] FAIL <suite>: <check> (<detail>)
 *   [TITAN TEST] DONE <suite> checks=<n> failed=<n>
 */

export const TEST_TAG = "[TITAN TEST]";

export interface SuiteResult {
	done: { checks: number; failed: number } | null;
	failed: { check: string; detail: string }[];
	name: string;
	passed: string[];
}

const LINE =
	/\[TITAN TEST\] (?<verdict>PASS|FAIL) (?<name>[\w.-]+): (?<rest>.*)$/u;
const DONE =
	/\[TITAN TEST\] DONE (?<suite>[\w.-]+) checks=(?<checks>\d+) failed=(?<failed>\d+)/u;
const DETAIL = /^(?<text>.*) \((?<detail>.*)\)$/u;
const NEWLINE = /\r?\n/u;
const LOG_LINE = /^L \d\d\/\d\d\/\d{4} - \d\d:\d\d:\d\d: (?<body>.*)$/u;
const SESSION_LINE =
	/(?:Error log file|SourceMod error) session (?:started|closed)/u;
const MAP_INFO_LINE = /^Info \(map ".*"\) \(file ".*"\)$/u;
const FAILED_EXTENSION = /<FAILED>|<NO FILE>/u;
const SIGSCAN_FAILED = /\[(?<ext>[^\]]+)\] Sigscan for (?<name>\S+) failed/u;

export function parseTestLines(text: string): Map<string, SuiteResult> {
	const suites = new Map<string, SuiteResult>();
	const suite = (name: string) => {
		let s = suites.get(name);
		if (!s) {
			s = { done: null, failed: [], name, passed: [] };
			suites.set(name, s);
		}
		return s;
	};
	for (const raw of text.split(NEWLINE)) {
		const done = DONE.exec(raw);
		if (done) {
			suite(done[1]).done = {
				checks: Number(done[2]),
				failed: Number(done[3]),
			};
			continue;
		}
		const m = LINE.exec(raw);
		if (!m) {
			continue;
		}
		const [, verdict, name, rest] = m;
		if (verdict === "PASS") {
			suite(name).passed.push(rest.trim());
		} else {
			const d = DETAIL.exec(rest.trim());
			suite(name).failed.push({
				check: d ? d[1] : rest.trim(),
				detail: d ? d[2] : "",
			});
		}
	}
	return suites;
}

/** Problems of one suite: failed checks, a missing DONE, or counts that disagree. */
export function suiteProblems(
	s: SuiteResult | undefined,
	name: string
): string[] {
	if (!s) {
		return [`${name}: the suite printed nothing`];
	}
	const out = s.failed.map(
		(f) => `${name}: ${f.check}${f.detail ? ` (${f.detail})` : ""}`
	);
	if (!s.done) {
		out.push(`${name}: the suite did not finish (no DONE line)`);
	} else if (s.done.checks !== s.passed.length + s.failed.length) {
		out.push(
			`${name}: DONE reports ${s.done.checks} checks, the log has ${s.passed.length + s.failed.length}`
		);
	} else if (s.done.checks === 0) {
		out.push(`${name}: the suite ran no checks`);
	}
	return out;
}

/**
 * SourceMod error log entries (`L 12/01/2026 - 16:40:02: [SM] ...`), without
 * the session banner lines. Continuation lines (stack traces) are joined to
 * their entry.
 */
export function parseErrorLog(text: string): string[] {
	const entries: string[] = [];
	for (const raw of text.split(NEWLINE)) {
		const line = raw.trimEnd();
		if (!line) {
			continue;
		}
		const m = LOG_LINE.exec(line);
		if (!m) {
			if (entries.length > 0) {
				entries[entries.length - 1] += `\n${line}`;
			}
			continue;
		}
		const [, body] = m;
		if (SESSION_LINE.test(body)) {
			continue;
		}
		if (MAP_INFO_LINE.test(body)) {
			continue;
		}
		entries.push(body);
	}
	return entries;
}

/**
 * Gamedata signatures that did not resolve ("[SDKTOOLS] Sigscan for FireOutput
 * failed"), one "EXT name" each, without repeats. Every one is a feature that
 * is off (HookEntityOutput throws without FireOutput) or, with gamedata from a
 * different SourceMod build, a call into the wrong code (docs/game/VENDOR.md).
 */
export function failedSigscans(text: string): string[] {
	const out = new Set<string>();
	for (const line of text.split(NEWLINE)) {
		const m = SIGSCAN_FAILED.exec(line);
		if (m?.groups) {
			out.add(`${m.groups.ext} ${m.groups.name}`);
		}
	}
	return [...out];
}

/** Extensions `sm exts list` reports as failed or not running. */
export function failedExtensions(text: string): string[] {
	return text
		.split(NEWLINE)
		.filter((l) => FAILED_EXTENSION.test(l))
		.map((l) => l.trim());
}
