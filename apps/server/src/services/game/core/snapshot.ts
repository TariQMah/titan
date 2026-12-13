// Player snapshot (ARCHITECTURE.md §7.1) and `players:revs` (§7.2). Sections
// come from the registered section providers, each loaded in parallel with a
// 2 s timeout; a failing section is `{ error: "UNAVAILABLE" }` and the
// response then carries no ETag. Private sections are only served to servers
// that may read them (`privateReadsAllowed`, never community) while the player
// has an open session on the calling server (or ended < 10 min ago); before
// that they are `{ error: "NOT_PRESENT" }` (no ETag, never cached), so a
// snapshot fetched before `session.start` applied is refetched. A `dev`
// server never serves players outside its dev list: their private sections
// are `{ error: "DEV_SERVER_RESTRICTED" }` (also without a profile), so the
// plugin can tell "not allowed here" from "no answer".

import { createHash } from "node:crypto";
import { DomainError } from "@hype/contracts/errors";
import type { FlatValues, SnapshotResponse } from "@hype/game-contract";
import {
	DEV_RESTRICTED_ERROR,
	LIMITS,
	SECTION_ERROR,
} from "@hype/game-contract";

import { flatValue } from "./hot-values";
import { logGameError } from "./log";
import { findGameProfile } from "./players";
import { presentOnServer, privateReadsAllowed } from "./presence";
import type { RegisteredSection } from "./registry";
import { getSnapshotSection, registeredSnapshotSections } from "./registry";
import { getRevs, ZERO_REV } from "./revs";
import { steamIdAllowed } from "./trust";
import type { GameServerCtx, ObjectId } from "./types";

/** Flatten a section body into dot paths with string values (`wallet.credits` → "125"). */
export function flatten(
	value: unknown,
	prefix: string,
	out: FlatValues = {},
	depth = 0
): FlatValues {
	if (depth > 8) {
		return out;
	}
	if (value === null || value === undefined) {
		out[prefix] = "";
		return out;
	}
	if (Array.isArray(value)) {
		out[`${prefix}.length`] = String(value.length);
		value.forEach((v, i) => {
			flatten(v, `${prefix}.${i}`, out, depth + 1);
		});
		return out;
	}
	if (typeof value === "object") {
		for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
			flatten(v, `${prefix}.${k}`, out, depth + 1);
		}
		return out;
	}
	if (
		typeof value === "number" ||
		typeof value === "boolean" ||
		typeof value === "string"
	) {
		out[prefix] = flatValue(value);
	}
	return out;
}

function stable(value: unknown): string {
	if (value === undefined) {
		return "null";
	}
	if (value === null || typeof value !== "object") {
		return JSON.stringify(value);
	}
	if (Array.isArray(value)) {
		return `[${value.map(stable).join(",")}]`;
	}
	const obj = value as Record<string, unknown>;
	return `{${Object.keys(obj)
		.filter((k) => obj[k] !== undefined)
		.sort()
		.map((k) => `${JSON.stringify(k)}:${stable(obj[k])}`)
		.join(",")}}`;
}

export const weakEtag = (value: unknown) =>
	`W/"${createHash("sha256").update(stable(value)).digest("base64url")}"`;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error("section timeout")), ms);
		p.then(
			(v) => {
				clearTimeout(timer);
				resolve(v);
			},
			(e: unknown) => {
				clearTimeout(timer);
				reject(e);
			}
		);
	});
}

/** Unknown section requested → HTTP 400 UNKNOWN_SECTION. */
export class UnknownSection extends DomainError {
	readonly section: string;
	constructor(section: string) {
		super(400, "UNKNOWN_SECTION", `Unknown section ${section}`);
		this.name = "UnknownSection";
		this.section = section;
	}
}

/** Section stub while the player has no session on the calling server. */
export const NOT_PRESENT_ERROR = "NOT_PRESENT";

export interface SnapshotResult {
	body: SnapshotResponse;
	/** Null when a section failed (never cache a partial snapshot). */
	etag: string | null;
}

/** Only the private stubs of a player this dev server does not serve. */
function restrictedSnapshot(
	providers: readonly RegisteredSection[],
	steamId: string,
	now: Date
): SnapshotResult {
	const names = providers
		.filter((p) => p.visibility === "private")
		.map((p) => p.name);
	return {
		body: {
			flat: {},
			revs: Object.fromEntries(names.map((n) => [n, ZERO_REV])),
			sections: Object.fromEntries(
				names.map((n) => [n, { error: DEV_RESTRICTED_ERROR }])
			),
			serverTime: Math.floor(now.getTime() / 1000),
			steamId,
			userId: null,
		},
		etag: null,
	};
}

/**
 * `null` when the player has no profile yet (never connected), unless this
 * is a dev server that does not serve them (restricted stubs instead).
 */
export async function buildSnapshot(
	server: GameServerCtx,
	steamId: string,
	requested: readonly string[] | null,
	options: {
		log?: (m: string, e?: unknown) => void;
		now?: Date;
	} = {}
): Promise<SnapshotResult | null> {
	const now = options.now ?? new Date();
	const log = options.log ?? logGameError;
	let providers: RegisteredSection[];
	if (requested && requested.length > 0) {
		providers = requested.map((name) => {
			const p = getSnapshotSection(name);
			if (!p) {
				throw new UnknownSection(name);
			}
			return p;
		});
	} else {
		providers = registeredSnapshotSections();
	}
	const canPrivate = privateReadsAllowed(server);
	const restricted = !steamIdAllowed(server, steamId);
	// Profile, presence and revs do not depend on each other: one round trip.
	// Revs are still read before any section loads, so a section changed while
	// it loads carries an older rev and is refetched (never stale content under
	// a new rev).
	const [profile, presentIds, revsBySteamId] = await Promise.all([
		findGameProfile(steamId),
		canPrivate
			? presentOnServer(server._id, [steamId], now)
			: Promise.resolve(new Set<string>()),
		getRevs([steamId]),
	]);
	if (!profile) {
		return restricted ? restrictedSnapshot(providers, steamId, now) : null;
	}
	const present = canPrivate && presentIds.has(steamId);
	const visible = providers.filter(
		(p) => p.visibility === "public" || canPrivate || restricted
	);
	const stored = revsBySteamId[steamId] ?? {};
	const ctx = {
		profile,
		steamId,
		userId: (profile.userId as ObjectId | undefined) ?? null,
	};
	let failed = false;
	const loaded = await Promise.all(
		visible.map(async (p) => {
			if (p.visibility === "private" && (restricted || !present)) {
				failed = true;
				const error = restricted ? DEV_RESTRICTED_ERROR : NOT_PRESENT_ERROR;
				return [p.name, { error }] as const;
			}
			try {
				const raw = await withTimeout(p.load(ctx), LIMITS.sectionTimeoutMs);
				const parsed = p.schema.safeParse(raw);
				if (!parsed.success) {
					throw parsed.error;
				}
				return [p.name, parsed.data] as const;
			} catch (error) {
				failed = true;
				log(`[game] snapshot section ${p.name} failed`, error);
				return [p.name, { error: SECTION_ERROR }] as const;
			}
		})
	);
	const sections = Object.fromEntries(loaded) as Record<string, unknown>;
	const revs: Record<string, string> = {};
	const flat: Record<string, FlatValues> = {};
	for (const [name, body] of loaded) {
		revs[name] = stored[name] ?? ZERO_REV;
		if (!(body && typeof body === "object" && "error" in body)) {
			flat[name] = flatten(body, name);
		}
	}
	const etag = failed ? null : weakEtag({ revs, sections });
	return {
		body: {
			flat,
			revs,
			sections,
			serverTime: Math.floor(now.getTime() / 1000),
			steamId,
			userId: profile.userId ? String(profile.userId) : null,
		},
		etag,
	};
}

/**
 * Revs of the requested players that have an open session on the calling
 * server. Every section the server may read is listed (`ZERO_REV` when it
 * never changed), so a section the plugin never received is always fetched.
 */
export async function revsForServer(
	server: GameServerCtx,
	steamIds: readonly string[],
	now = new Date()
): Promise<Record<string, Record<string, string>>> {
	const present = await presentOnServer(server._id, [...steamIds], now, 0);
	const ids = [...present];
	const revs = await getRevs(ids);
	const canPrivate = privateReadsAllowed(server);
	const names = registeredSnapshotSections()
		.filter((p) => p.visibility === "public" || canPrivate)
		.map((p) => p.name);
	return Object.fromEntries(
		ids.map((id) => {
			const own = revs[id] ?? {};
			const all: Record<string, string> = {};
			for (const name of names) {
				all[name] = own[name] ?? ZERO_REV;
			}
			return [id, all];
		})
	);
}
