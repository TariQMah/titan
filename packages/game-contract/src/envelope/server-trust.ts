// What a game server may do (§9.2): the capability classes events declare,
// the trust tiers of a server, and the capabilities and value-flow budgets a
// tier grants unless an admin overrides them.
import { z } from "zod";

/** Capability classes (§9.2). Every event type declares exactly one. */
export const EVENT_CLASSES = [
	"session",
	"progress",
	"settings",
	"social",
	"value",
	"casino",
	"admin",
	"sso",
	"debug",
] as const;
export type EventClass = (typeof EVENT_CLASSES)[number];
export const EventClassSchema = z.enum(EVENT_CLASSES);

/** Trust tiers of a game server (§9.2). */
export const TRUST_TIERS = ["official", "community", "dev"] as const;
export type Trust = (typeof TRUST_TIERS)[number];
export const TrustSchema = z.enum(TRUST_TIERS);

/** Classes every tier gets: the player's own session, progress, settings and social events. */
const PLAYER_CLASSES = [
	"session",
	"progress",
	"settings",
	"social",
] as const satisfies readonly EventClass[];
/** Classes that move value (credits, items, stakes). */
const VALUE_CLASSES = [
	"value",
	"casino",
] as const satisfies readonly EventClass[];

/** Capabilities a server gets from its tier unless an admin overrides them. */
export const DEFAULT_CAPABILITIES: Readonly<
	Record<Trust, readonly EventClass[]>
> = {
	community: [...PLAYER_CLASSES],
	dev: [...PLAYER_CLASSES, ...VALUE_CLASSES, "debug"],
	official: [...PLAYER_CLASSES, ...VALUE_CLASSES, "admin", "sso"],
};

/**
 * Value-flow budgets per server and hour (§9.2). 0 = nothing allowed. The
 * same limits also bind per rolling 24 h at `BUDGET_DAILY_HOURS` × the hourly
 * value, and an alert is raised at `BUDGET_WARN_FRACTION` of either.
 */
export interface ServerBudgets {
	/** Battle-pass XP granted. */
	battlepassXpOut: number;
	/** Credits (cents) granted to players by the server's events. */
	creditsOutCents: number;
	/** Credits (cents) taken from players (purchases, fees, stakes). */
	creditsSpentCents: number;
	/** Gems granted. */
	gemsOut: number;
	/** Inventory rows destroyed (consumed, used, sold, deleted). */
	itemsDestroyed: number;
	/** Items granted. */
	itemsOut: number;
	/** Level-ups caused. */
	levelUps: number;
	/** Lucky coins granted (spent on website lotteries and safes). */
	luckycoinsOut: number;
	/** Users created by `ensureGamePlayer`. */
	newUsers: number;
	/** Credits (cents) moved between players (bounties, duels, …). */
	p2pTransfersCents: number;
	/** Tokens granted. */
	tokensOut: number;
	/** XP (leaderboard score) granted. */
	xpOut: number;
}

/** Daily (rolling 24 h) budget = this many hours at the hourly limit. */
export const BUDGET_DAILY_HOURS = 8;
/** Fraction of an hourly or daily budget at which admins are alerted. */
export const BUDGET_WARN_FRACTION = 0.8;

const COMMUNITY_BUDGETS: ServerBudgets = {
	battlepassXpOut: 50_000,
	creditsOutCents: 200_000,
	creditsSpentCents: 0,
	gemsOut: 2000,
	itemsDestroyed: 0,
	itemsOut: 200,
	levelUps: 200,
	luckycoinsOut: 2000,
	newUsers: 10,
	p2pTransfersCents: 0,
	tokensOut: 0,
	xpOut: 5_000_000,
};

export const DEFAULT_BUDGETS: Readonly<Record<Trust, ServerBudgets>> = {
	community: COMMUNITY_BUDGETS,
	/** Community volumes, with the flows community servers may not use opened for testing. */
	dev: {
		...COMMUNITY_BUDGETS,
		creditsSpentCents: 200_000,
		itemsDestroyed: 200,
		p2pTransfersCents: 200_000,
		tokensOut: 1000,
	},
	official: {
		battlepassXpOut: 500_000,
		creditsOutCents: 2_000_000,
		// Above the dearest store item (100,000,000 cents, 13 Dec 2026), so one
		// in-game purchase always fits an unused hour.
		creditsSpentCents: 250_000_000,
		gemsOut: 20_000,
		itemsDestroyed: 5000,
		itemsOut: 2000,
		levelUps: 2000,
		luckycoinsOut: 20_000,
		newUsers: 60,
		p2pTransfersCents: 500_000,
		tokensOut: 10_000,
		xpOut: 50_000_000,
	},
};
