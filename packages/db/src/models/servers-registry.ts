// Work package: servers. The game server registry (legacy `heartbeat_nodes`):
// one row per game server, its plugin token hashes, trust tier and budgets,
// and the Alchemy server it runs on. Everything else of the package:
// ./servers.ts and ./servers-heartbeat.ts.
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/** Legacy `heartbeat_nodes.region_id` values (server-browser sections). */
export const GAME_SERVER_REGIONS = [
	"SEA",
	"EU",
	"US",
	"BR",
	"UK",
	"AU",
	"RU",
] as const;
export type GameServerRegion = (typeof GAME_SERVER_REGIONS)[number];

const IPV4_RE = /^(?<a>\d{1,3})\.(?<b>\d{1,3})\.(?<c>\d{1,3})\.(?<d>\d{1,3})$/u;
const PORT_RE = /:\d{1,5}$/u;

/** Whether a `host:port` only this network reaches: loopback, RFC 1918, CGNAT, link-local or `localhost`. */
export function isPrivateServerAddress(address: string): boolean {
	const host = address.trim().replace(PORT_RE, "").toLowerCase();
	if (host === "localhost") {
		return true;
	}
	const octets = IPV4_RE.exec(host)?.slice(1).map(Number);
	if (!octets || octets.some((o) => o > 255)) {
		return false;
	}
	const [a, b] = octets as [number, number];
	return (
		a === 10 ||
		a === 127 ||
		(a === 172 && b >= 16 && b <= 31) ||
		(a === 192 && b === 168) ||
		(a === 100 && b >= 64 && b <= 127) ||
		(a === 169 && b === 254)
	);
}

/**
 * Why a server may not be on `dev` trust, or null. A dev server serves only the
 * SteamIDs on its dev list and refuses everyone else, so it must not be open to
 * the public: it needs a private address, or `locked` (join password, staff
 * only). A public dev server refuses and kicks every normal player; that
 * happened on 13 Dec 2026 to a test box that became the public server.
 */
export function devTrustProblem(server: {
	address?: string | null;
	locked?: boolean | null;
	trust?: string | null;
}): string | null {
	if (
		server.trust !== "dev" ||
		server.locked === true ||
		isPrivateServerAddress(server.address ?? "")
	) {
		return null;
	}
	return `A dev-trust server serves only its dev list, so ${server.address || "it"} must not be open to the public: mark it locked (join password) or use a private address, or give it community or official trust.`;
}

/* -------------------------------------------------------------------------- */
/* GameServer — legacy `heartbeat_nodes` (server registry).                    */
/* -------------------------------------------------------------------------- */
const gameServerSchema = new Schema(
	{
		...legacyField, // id (INT) — also the "#<id>" shown in the browser
		address: { required: true, trim: true, type: String }, // serverip ("host:port")
		/**
		 * Id of the Alchemy server this row is (new; Admin → Servers → Alchemy,
		 * docs/ops/game-servers.md). Unset for servers hosted elsewhere.
		 */
		alchemyId: { trim: true, type: String },
		alias: { default: "", trim: true, type: String }, // alias (steam://connect target)
		/** sha256(hex) of the game-server API token (Bearer) used by the plugin. Never returned. */
		apiKeyHash: { select: false, type: String },
		/**
		 * Game API v1 value-flow budgets per hour (docs/game/ARCHITECTURE.md §9.2).
		 * Unset fields fall back to the trust tier's defaults.
		 */
		budgets: {
			default: () => ({}),
			type: new Schema(
				{
					battlepassXpOut: { min: 0, type: Number },
					creditsOutCents: { min: 0, type: Number },
					creditsSpentCents: { min: 0, type: Number },
					gemsOut: { min: 0, type: Number },
					itemsDestroyed: { min: 0, type: Number },
					itemsOut: { min: 0, type: Number },
					levelUps: { min: 0, type: Number },
					luckycoinsOut: { min: 0, type: Number },
					newUsers: { min: 0, type: Number },
					p2pTransfersCents: { min: 0, type: Number },
					tokensOut: { min: 0, type: Number },
					xpOut: { min: 0, type: Number },
				},
				{ _id: false }
			),
		},
		/** Game API v1 event classes this token may emit (empty = the trust tier's defaults). */
		capabilities: { default: undefined, type: [String] },
		/** `dev` servers only accept these SteamID64s (§9.2). */
		devSteamIds: { default: [], type: [String] },
		countryId: { default: "", trim: true, type: String }, // country_id (SG, FR, DE, FI, NY, VA, ...)
		enabled: { default: true, type: Boolean }, // new: hide from browser without deleting
		featured: { default: false, type: Boolean }, // featured
		flagId: { default: "", trim: true, type: String }, // flag_id (flag image code, e.g. "sg")
		host: { default: "", trim: true, type: String }, // host (hosting provider)
		/** Denormalised from the latest ping (dead servers show "Last heartbeat"). */
		lastHeartbeatAt: { type: Date },
		lastPingId: { ref: "HeartbeatPing", type: ObjectId },
		locked: { default: false, type: Boolean }, // locked (password protected)
		nodeId: { default: "", trim: true, type: String }, // node_id
		/**
		 * https ping point on this server's machine (new, docs/ops/game-servers.md
		 * §2b). The server browser times it to show each player's own ping.
		 * Empty: no ping shown. Checked with `pingUrlSchema` (@hype/contracts).
		 */
		pingUrl: { default: "", maxlength: 200, trim: true, type: String },
		/** Previous token hash, accepted until `previousKeyExpiresAt` (rotation grace, §9.1). */
		previousApiKeyHash: { select: false, type: String },
		previousKeyExpiresAt: { type: Date },
		region: { default: "SEA", trim: true, type: String }, // region_id (see GAME_SERVER_REGIONS)
		/** Set when the game API suspended the token (budget breach) or an admin did; every request gets 403 SUSPENDED. */
		suspendedAt: { default: null, type: Date },
		suspendReason: { default: "", type: String },
		tags: { default: [], type: [String] }, // tags (csv → array: new, highperformance, machineattacks, mvm, afk)
		/** Game API v1 trust tier (§9.2): official | community | dev. New registrations are community; dev only when private or locked (devTrustProblem). */
		trust: {
			default: "community",
			enum: ["official", "community", "dev"],
			type: String,
		},
	},
	{ collection: "game_servers", timestamps: true }
);
gameServerSchema.plugin(legacyPlugin);
gameServerSchema.index({ address: 1 }, { unique: true });
// One registry row per Alchemy server; rows hosted elsewhere have none.
gameServerSchema.index({ alchemyId: 1 }, { sparse: true, unique: true });
gameServerSchema.index(
	{ apiKeyHash: 1 },
	{
		partialFilterExpression: { apiKeyHash: { $gt: "" } },
		unique: true,
	}
);
gameServerSchema.index(
	{ previousApiKeyHash: 1 },
	{
		partialFilterExpression: { previousApiKeyHash: { $type: "string" } },
		unique: true,
	}
);
gameServerSchema.index({ enabled: 1, region: 1 });
// "validate" runs for save(), create() and insertMany(), so scripts cannot
// create a public dev server either. Update queries skip it: the admin routes
// check devTrustProblem before they update.
gameServerSchema.pre("validate", function refusePublicDevTrust() {
	const problem = devTrustProblem(this);
	if (problem) {
		this.invalidate("trust", problem);
	}
});

export const GameServerModel = defineModel("GameServer", gameServerSchema);
export type GameServer = InferSchemaType<typeof gameServerSchema>;
