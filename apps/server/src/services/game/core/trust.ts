// Per-server privilege model (ARCHITECTURE.md §9.2): trust tier, capability
// classes and value-flow budgets, resolved once per request.
import { devTrustProblem } from "@hype/db";
import type { EventClass, ServerBudgets, Trust } from "@hype/game-contract";
import {
	DEFAULT_BUDGETS,
	DEFAULT_CAPABILITIES,
	EVENT_CLASSES,
	TRUST_TIERS,
} from "@hype/game-contract";

import type { GameServerCtx, ObjectId } from "./types";

export interface GameServerDoc {
	_id: ObjectId;
	address: string;
	alias?: string | null;
	budgets?: Partial<Record<keyof ServerBudgets, number | null>> | null;
	capabilities?: string[] | null;
	devSteamIds?: string[] | null;
	locked?: boolean | null;
	region?: string | null;
	tags?: string[] | null;
	trust?: string | null;
}

const isTrust = (v: unknown): v is Trust =>
	typeof v === "string" && (TRUST_TIERS as readonly string[]).includes(v);

const isEventClass = (v: unknown): v is EventClass =>
	typeof v === "string" && (EVENT_CLASSES as readonly string[]).includes(v);

/** Capabilities: the admin override when set, else the tier's defaults. `admin`/`sso` never leave `official`. */
export function effectiveCapabilities(
	trust: Trust,
	override: readonly string[] | null | undefined
): EventClass[] {
	const base =
		override && override.length > 0
			? override.filter(isEventClass)
			: [...DEFAULT_CAPABILITIES[trust]];
	return base.filter(
		(c) => (c !== "admin" && c !== "sso") || trust === "official"
	);
}

export function effectiveBudgets(
	trust: Trust,
	override: GameServerDoc["budgets"]
): ServerBudgets {
	const merged = { ...DEFAULT_BUDGETS[trust] };
	for (const key of Object.keys(merged) as (keyof ServerBudgets)[]) {
		const v = override?.[key];
		if (typeof v === "number" && Number.isFinite(v) && v >= 0) {
			merged[key] = v;
		}
	}
	return merged;
}

/**
 * The tier a request runs on. A `dev` row on a public, unlocked address runs
 * as `community`: the model and the admin routes refuse such a row, but a
 * record written straight into the database skips them (13 Dec 2026), and a
 * dev server would refuse every player who is not on its dev list.
 */
export function effectiveTrust(
	doc: Pick<GameServerDoc, "address" | "locked" | "trust">
): Trust {
	if (!isTrust(doc.trust) || devTrustProblem(doc)) {
		return "community";
	}
	return doc.trust;
}

export function toServerCtx(doc: GameServerDoc): GameServerCtx {
	const trust = effectiveTrust(doc);
	return {
		_id: doc._id,
		address: doc.address,
		budgets: effectiveBudgets(trust, doc.budgets),
		capabilities: effectiveCapabilities(trust, doc.capabilities),
		devSteamIds: doc.devSteamIds ?? [],
		name: doc.alias || doc.address,
		region: doc.region ?? "",
		tags: doc.tags ?? [],
		trust,
	};
}

export const hasCapability = (server: GameServerCtx, cls: EventClass) =>
	server.capabilities.includes(cls);

/** `dev` servers may only act for allow-listed SteamIDs (§9.2). */
export const steamIdAllowed = (server: GameServerCtx, steamId: string) =>
	server.trust !== "dev" || server.devSteamIds.includes(steamId);
