#!/usr/bin/env bun
/**
 * Dependency audit gate (`bun run audit:deps`, CI job "Dependency audit").
 *
 * - Every high/critical advisory `bun audit` reports must be accepted in
 *   .github/audit-allowlist.txt, one line per GHSA id:
 *       GHSA-xxxx-xxxx-xxxx  owner=<area>  expires=YYYY-MM-DD  # why it is accepted
 *   An entry without owner, expiry or reason, with an expiry more than a year
 *   out, or past its expiry fails the gate: re-review it, then fix or renew.
 * - Moderate/low advisories in the trade bot's production dependency closure
 *   (it holds the Steam session and the key inventory) are reported as
 *   warnings (GitHub annotations in CI) without failing the build.
 * - Allowlisted ids that no longer match anything are reported as stale.
 *
 * Pure parts are tested by scripts/hygiene/audit-gate.test.ts.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { JSONC, semver, spawnSync } from "bun";

export interface AllowEntry {
	expires: string;
	id: string;
	line: number;
	owner: string;
	reason: string;
}

export interface Advisory {
	id: string;
	package: string;
	severity: string;
	title: string;
	vulnerableVersions: string;
}

const GHSA = /^GHSA(?:-[a-z0-9]{4}){3}$/u;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/u;
const GHSA_IN_URL = /GHSA(?:-[a-z0-9]{4}){3}/u;
const DAY_MS = 86_400_000;
const WHITESPACE = /\s+/u;
const COMMA = /\s*,\s*/gu;
export const MAX_EXPIRY_DAYS = 366;
/** Directories with a bun.lock whose tree `bun audit` checks. */
export const AUDITED_LOCKFILES = [".", "tools/mcp", "scripts/release/signer"];
const BLOCKING = new Set(["high", "critical"]);

/** Parses the allowlist; returns entries and every format problem found. */
export function parseAllowlist(
	text: string,
	today: Date
): { entries: AllowEntry[]; errors: string[] } {
	const entries: AllowEntry[] = [];
	const errors: string[] = [];
	const seen = new Set<string>();
	text.split("\n").forEach((raw, index) => {
		const line = index + 1;
		const hash = raw.indexOf("#");
		const body = (hash === -1 ? raw : raw.slice(0, hash)).trim();
		const reason = hash === -1 ? "" : raw.slice(hash + 1).trim();
		if (!body) {
			return;
		}
		const [id = "", ...fields] = body.split(WHITESPACE);
		const where = `audit-allowlist.txt:${line}`;
		if (!GHSA.test(id)) {
			errors.push(`${where}: "${id}" is not a GHSA id`);
			return;
		}
		const kv = new Map<string, string>();
		for (const field of fields) {
			const eq = field.indexOf("=");
			if (eq <= 0) {
				errors.push(`${where}: unexpected "${field}" (want key=value)`);
				continue;
			}
			kv.set(field.slice(0, eq), field.slice(eq + 1));
		}
		const owner = kv.get("owner") ?? "";
		const expires = kv.get("expires") ?? "";
		if (!owner) {
			errors.push(`${where}: ${id} has no owner=`);
		}
		if (!reason) {
			errors.push(`${where}: ${id} has no "# reason"`);
		}
		const expiry = ISO_DATE.test(expires)
			? new Date(`${expires}T00:00:00Z`)
			: null;
		if (!expiry || Number.isNaN(expiry.getTime())) {
			errors.push(`${where}: ${id} needs expires=YYYY-MM-DD`);
		} else if (expiry.getTime() < startOfDay(today)) {
			errors.push(
				`${where}: ${id} expired on ${expires} — re-review it, then fix the dependency or renew the entry`
			);
		} else if (
			expiry.getTime() - startOfDay(today) >
			MAX_EXPIRY_DAYS * DAY_MS
		) {
			errors.push(
				`${where}: ${id} expires more than ${MAX_EXPIRY_DAYS} days out`
			);
		}
		if (seen.has(id)) {
			errors.push(`${where}: ${id} is listed twice`);
		}
		seen.add(id);
		entries.push({ id, owner, expires, reason, line });
	});
	return { entries, errors };
}

function startOfDay(date: Date): number {
	return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

/** `bun audit --json` → flat advisories (keyed by package name). */
export function parseAudit(json: string): Advisory[] {
	const data = JSON.parse(json) as Record<
		string,
		{
			severity: string;
			title: string;
			url: string;
			vulnerable_versions: string;
		}[]
	>;
	return Object.entries(data).flatMap(([pkg, list]) =>
		list.map((advisory) => ({
			id: GHSA_IN_URL.exec(advisory.url)?.[0] ?? advisory.url,
			package: pkg,
			severity: advisory.severity,
			title: advisory.title,
			vulnerableVersions: advisory.vulnerable_versions,
		}))
	);
}

type LockEntry = [
	string,
	string,
	{
		dependencies?: Record<string, string>;
		optionalDependencies?: Record<string, string>;
		peerDependencies?: Record<string, string>;
		optionalPeers?: string[];
	}?,
	string?,
];

interface Lockfile {
	packages: Record<string, LockEntry>;
	workspaces: Record<
		string,
		{
			dependencies?: Record<string, string>;
			name?: string;
		}
	>;
}

/** name@version of every package a workspace needs at runtime (bun.lock). */
export function productionClosure(
	lock: Lockfile,
	workspace: string
): Map<string, Set<string>> {
	const ws = lock.workspaces[workspace];
	if (!ws) {
		throw new Error(`workspace ${workspace} is not in bun.lock`);
	}
	const versions = new Map<string, Set<string>>();
	const visited = new Set<string>();
	const resolve = (path: string[], dep: string): string | null => {
		for (let i = path.length; i >= 0; i -= 1) {
			const key = [...path.slice(0, i), dep].join("/");
			if (lock.packages[key]) {
				return key;
			}
		}
		return null;
	};
	const walk = (path: string[], deps: Record<string, string>) => {
		for (const dep of Object.keys(deps)) {
			const key = resolve(path, dep);
			if (!key || visited.has(key)) {
				continue;
			}
			visited.add(key);
			const [spec, , meta] = lock.packages[key] as LockEntry;
			const at = spec.lastIndexOf("@");
			const name = spec.slice(0, at);
			const version = spec.slice(at + 1);
			if (!version.startsWith("workspace:")) {
				const set = versions.get(name) ?? new Set<string>();
				set.add(version);
				versions.set(name, set);
			}
			const optionalPeers = new Set(meta?.optionalPeers ?? []);
			const peers = Object.fromEntries(
				Object.entries(meta?.peerDependencies ?? {}).filter(
					([peer]) => !optionalPeers.has(peer)
				)
			);
			walk(key.split("/").reduce<string[]>(joinScoped, []), {
				...meta?.dependencies,
				...meta?.optionalDependencies,
				...peers,
			});
		}
	};
	walk([ws.name ?? workspace], ws.dependencies ?? {});
	return versions;
}

/** Re-joins "@scope" and "name" segments of a bun.lock key path. */
function joinScoped(acc: string[], segment: string): string[] {
	const last = acc.at(-1);
	if (last?.startsWith("@") && !last.includes("/")) {
		acc[acc.length - 1] = `${last}/${segment}`;
	} else {
		acc.push(segment);
	}
	return acc;
}

export function affects(
	closure: Map<string, Set<string>>,
	advisory: Advisory
): string[] {
	return [...(closure.get(advisory.package) ?? [])].filter((version) => {
		try {
			return semver.satisfies(
				version,
				advisory.vulnerableVersions.replace(COMMA, " ")
			);
		} catch {
			return true;
		}
	});
}

export interface GateResult {
	failures: string[];
	stale: string[];
	warnings: string[];
}

export function evaluate(input: {
	advisories: Advisory[];
	allowlist: AllowEntry[];
	allowlistErrors: string[];
	tradeBot: Map<string, Set<string>>;
}): GateResult {
	const allowed = new Set(input.allowlist.map((e) => e.id));
	const failures = [...input.allowlistErrors];
	const warnings: string[] = [];
	const seenIds = new Set(input.advisories.map((a) => a.id));
	for (const advisory of input.advisories) {
		if (BLOCKING.has(advisory.severity)) {
			if (!allowed.has(advisory.id)) {
				failures.push(
					`${advisory.severity} ${advisory.id} in ${advisory.package} (${advisory.vulnerableVersions}): ${advisory.title} — fix it or accept it in .github/audit-allowlist.txt`
				);
			}
			continue;
		}
		const versions = affects(input.tradeBot, advisory);
		if (versions.length > 0) {
			warnings.push(
				`trade-bot runtime: ${advisory.severity} ${advisory.id} in ${advisory.package}@${versions.join(",")}: ${advisory.title}`
			);
		}
	}
	const stale = input.allowlist
		.filter((entry) => !seenIds.has(entry.id))
		.map(
			(entry) =>
				`${entry.id} (audit-allowlist.txt:${entry.line}) no longer matches any advisory — remove it`
		);
	return { failures, warnings, stale };
}

if (import.meta.main) {
	const root = join(import.meta.dir, "..", "..");
	const { entries, errors } = parseAllowlist(
		readFileSync(join(root, ".github/audit-allowlist.txt"), "utf8"),
		new Date()
	);
	// Every lockfile we run code from: the workspaces and the MCP servers.
	const advisories: Advisory[] = [];
	for (const dir of AUDITED_LOCKFILES) {
		const audit = spawnSync(["bun", "audit", "--json"], {
			cwd: join(root, dir),
		});
		const out = audit.stdout.toString().trim();
		if (!out.startsWith("{")) {
			console.error(
				`${dir}: ${audit.stderr.toString() || "bun audit produced no JSON"}`
			);
			process.exit(1);
		}
		advisories.push(...parseAudit(out));
	}
	const lock = JSONC.parse(
		readFileSync(join(root, "bun.lock"), "utf8")
	) as Lockfile;
	const result = evaluate({
		advisories,
		allowlist: entries,
		allowlistErrors: errors,
		tradeBot: productionClosure(lock, "apps/trade-bot"),
	});
	const annotate = process.env.GITHUB_ACTIONS === "true";
	for (const line of [...result.warnings, ...result.stale]) {
		console.log(annotate ? `::warning::${line}` : `warning: ${line}`);
	}
	for (const line of result.failures) {
		console.log(annotate ? `::error::${line}` : `error: ${line}`);
	}
	console.log(
		`audit gate: ${result.failures.length} failure(s), ${result.warnings.length} trade-bot warning(s), ${entries.length} accepted, ${result.stale.length} stale`
	);
	process.exit(result.failures.length > 0 ? 1 : 0);
}
