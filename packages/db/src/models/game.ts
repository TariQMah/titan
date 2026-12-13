// Work package: game (foundation of the game API v1, docs/game/ARCHITECTURE.md).
//
// Idempotency/audit log of game-server events and the state the game API keeps
// next to it: install identity, connection-scoped presence, section revs,
// rate windows, value-flow budgets, per-player accrual and persisted rolls.
// There is no legacy table behind these collections (`gameLegacyTableMap` is
// empty): legacy plugins wrote MySQL directly, without an event log.
//
// TTL / retention policy
// - GameEvent: `expiresAt = receivedAt + retention(class)` with a TTL index:
//   value/casino/admin/sso 400 d (full payload); progress/session/settings
//   30 d; social and debug 14 d. Never below 14 d, so a plugin retry (≤ 7 d)
//   can never land after its idempotency key expired. `payloadUntil`
//   (receivedAt + 24 h for progress/session/settings/debug) drives the hourly
//   `game-event-compact` job, which unsets `payload`, `touched` and `notices`;
//   `{installId, seq, payloadHash, status, code, result}` stay for idempotency.
// - GameEventAttempt: 2 days (counts unexpected errors before INTERNAL).
// - GameRateWindow: 2 hours after the window. GameServerBudget: 35 days.
// - GameMotdToken: 60 s after creation (single use).
// - GamePresence: 90 days after it ended (history for admin/audit).
// - GameInstall, GamePlayerRev, GameRevCursor, GamePlayerState,
//   GameLoadoutRoll: no TTL (small, one document per install/player/slot).
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId, Mixed } = Schema.Types;

/** Stored (terminal) statuses of a game event. `duplicate`/`retry` are never stored. */
export const GAME_EVENT_STATUSES = ["applied", "rejected", "expired"] as const;
export type GameEventStatus = (typeof GAME_EVENT_STATUSES)[number];

/** How a presence ended: `session.end` event, the sweep job (provisional), or another server's session.start. */
export const GAME_PRESENCE_END_REASONS = [
	"event",
	"sweep",
	"superseded",
] as const;
export type GamePresenceEndReason = (typeof GAME_PRESENCE_END_REASONS)[number];

/* -------------------------------------------------------------------------- */
/* GameEvent — one row per processed (installId, seq). Idempotency + audit.    */
/* -------------------------------------------------------------------------- */
const touchedSchema = new Schema(
	{ sections: { default: [], type: [String] }, steamId: String },
	{ _id: false }
);

const gameEventSchema = new Schema(
	{
		appliedAt: { type: Date },
		/** Capability class of the type (session, progress, value, …). */
		class: { required: true, type: String },
		/** Counter deltas were clamped by plausibility caps. */
		clamped: { type: Boolean },
		code: { type: String },
		durationMs: { default: 0, type: Number },
		/** Plugin boot that sent the event first (tells a seq rewind from a conflict). */
		bootId: { type: String },
		/** `<installId>:<seq>` — the plugin's idempotency key. */
		eventId: { required: true, type: String },
		/** TTL (retention by class). */
		expiresAt: { required: true, type: Date },
		/** Free-form audit fields merged by handlers (`ctx.audit`). */
		extra: { type: Mixed },
		/** The per-player chain predecessor was skipped after 15 min (audited). */
		gapSkipped: { type: Boolean },
		/**
		 * Sections whose change reached the plugin as hot values (not touched):
		 * the rev watcher does not re-announce them for this commit (§7.2).
		 */
		hotSections: { type: [touchedSchema], default: undefined },
		installId: { required: true, type: String },
		message: { type: String },
		notices: { type: [Mixed], default: undefined },
		occurredAt: { required: true, type: Date },
		payload: { type: Mixed },
		/** sha256 over type, v, steamId, sessionId, occurredAt, prevSeq and payload. */
		payloadHash: { required: true, type: String },
		/** When `game-event-compact` may drop payload/touched/notices (null = keep). */
		payloadUntil: { default: null, type: Date },
		prevSeq: { default: null, type: Number },
		receivedAt: { required: true, type: Date },
		result: { type: Mixed },
		seq: { required: true, type: Number },
		serverId: { ref: "GameServer", required: true, type: ObjectId },
		sessionId: { default: null, type: String },
		status: { enum: GAME_EVENT_STATUSES, required: true, type: String },
		steamId: { default: null, type: String },
		touched: { type: [touchedSchema], default: undefined },
		type: { required: true, type: String },
		userId: { ref: "User", type: ObjectId },
		v: { default: 1, type: Number },
	},
	{ collection: "game_events", versionKey: false }
);
gameEventSchema.index({ installId: 1, seq: 1 }, { unique: true });
gameEventSchema.index({ serverId: 1, receivedAt: -1 });
gameEventSchema.index({ steamId: 1, receivedAt: -1 });
gameEventSchema.index({ class: 1, type: 1, receivedAt: -1 });
gameEventSchema.index({ status: 1, receivedAt: -1 });
gameEventSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
gameEventSchema.index(
	{ payloadUntil: 1 },
	// `$gt: epoch` (not `$type`): compactEvents' `{ $gt: epoch, $lte: now }`
	// implies it, so the hourly job reads only due rows instead of a COLLSCAN.
	{ partialFilterExpression: { payloadUntil: { $gt: new Date(0) } } }
);

export const GameEventModel = defineModel("GameEvent", gameEventSchema);
export type GameEvent = InferSchemaType<typeof gameEventSchema>;

/* -------------------------------------------------------------------------- */
/* GameEventAttempt — unexpected-error attempts per event (→ INTERNAL).        */
/* -------------------------------------------------------------------------- */
const gameEventAttemptSchema = new Schema(
	{
		attempts: { default: 0, type: Number },
		expiresAt: { required: true, type: Date },
		/** When the server first received this event (retry windows start here). */
		firstSeenAt: { type: Date },
		installId: { required: true, type: String },
		lastError: { default: "", type: String },
		seq: { required: true, type: Number },
	},
	{ collection: "game_event_attempts", versionKey: false }
);
gameEventAttemptSchema.index({ installId: 1, seq: 1 }, { unique: true });
gameEventAttemptSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const GameEventAttemptModel = defineModel(
	"GameEventAttempt",
	gameEventAttemptSchema
);

/* -------------------------------------------------------------------------- */
/* GameInstall — identity of one plugin install (SQLite file).                 */
/* -------------------------------------------------------------------------- */
const bootSchema = new Schema(
	{ bootId: String, firstSeenAt: Date, lastSeenAt: Date },
	{ _id: false }
);

const gameInstallSchema = new Schema(
	{
		/** Last 10 boots in first-seen order (clone detection). */
		bootHistory: { default: [], type: [bootSchema] },
		firstSeenAt: { default: Date.now, type: Date },
		/**
		 * One `events:batch` in flight per install (titan-api has one lane): the
		 * request holding the lease until this time applies; an overlapping copy
		 * answers `retry BATCH_IN_PROGRESS`. Expires on its own after a crash.
		 */
		batchLeaseId: { default: null, type: String },
		batchLeaseUntil: { default: null, type: Date },
		/** Highest seq accepted so far (monitoring / admin sync view). */
		highestSeq: { default: 0, type: Number },
		installId: { required: true, type: String },
		lastBatchAt: { type: Date },
		lastBootId: { default: "", type: String },
		/** Highest seq the server stored for this install (`seqFloor` of responses). */
		maxSeq: { default: 0, type: Number },
		map: { default: "", type: String },
		/** Outbox health from the latest heartbeat (titan-api; null for old plugins). */
		outbox: {
			default: null,
			type: new Schema(
				{
					at: Date,
					breaker: String,
					deadLetter24h: Number,
					depth: Number,
					oldestAgeS: Number,
				},
				{ _id: false }
			),
		},
		pluginVersion: { default: "", type: String },
		serverId: { ref: "GameServer", required: true, type: ObjectId },
		/** Set when a superseded boot (clone) was seen; cleared by an admin re-bind. */
		supersededAt: { default: null, type: Date },
	},
	{ collection: "game_installs", timestamps: true }
);
gameInstallSchema.index({ installId: 1 }, { unique: true });
gameInstallSchema.index({ serverId: 1 });

export const GameInstallModel = defineModel("GameInstall", gameInstallSchema);
export type GameInstall = InferSchemaType<typeof gameInstallSchema>;

/* -------------------------------------------------------------------------- */
/* GamePresence — a connection-scoped session of a player on a server.         */
/* -------------------------------------------------------------------------- */
const gamePresenceSchema = new Schema(
	{
		/**
		 * Counter amounts credited per key in this session (`counters.delta`,
		 * §9.3 item 5): the plausibility allowance is cumulative per session.
		 */
		credited: { default: undefined, type: Mixed },
		/** Unix seconds up to which counter windows were credited (never re-credited). */
		creditedTo: { default: null, type: Number },
		endedAt: { default: null, type: Date },
		endedBy: {
			default: null,
			enum: [...GAME_PRESENCE_END_REASONS, null],
			type: String,
		},
		/** TTL: set 90 days after the end. */
		expiresAt: { default: null, type: Date },
		installId: { required: true, type: String },
		lastSeenAt: { required: true, type: Date },
		map: { default: "", type: String },
		name: { default: "", type: String },
		serverId: { ref: "GameServer", required: true, type: ObjectId },
		/** `<installId>:<seq of session.start>`. */
		sessionId: { required: true, type: String },
		startedAt: { required: true, type: Date },
		steamId: { required: true, type: String },
		userId: { ref: "User", type: ObjectId },
	},
	{ collection: "game_presences", timestamps: true }
);
gamePresenceSchema.index({ installId: 1, sessionId: 1 }, { unique: true });
gamePresenceSchema.index({ steamId: 1, endedAt: 1, startedAt: -1 });
gamePresenceSchema.index({ serverId: 1, endedAt: 1 });
gamePresenceSchema.index({ endedAt: 1, lastSeenAt: 1 });
gamePresenceSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const GamePresenceModel = defineModel(
	"GamePresence",
	gamePresenceSchema
);
export type GamePresence = InferSchemaType<typeof gamePresenceSchema>;

/* -------------------------------------------------------------------------- */
/* GamePlayerRev — per player, per section rev (`$max` of commit cluster time). */
/* -------------------------------------------------------------------------- */
const gamePlayerRevSchema = new Schema(
	{
		/** section → `<10-digit seconds><6-digit increment>` (fixed width, compare as strings). */
		revs: { default: () => ({}), type: Mixed },
		steamId: { required: true, type: String },
	},
	{ collection: "game_player_revs", minimize: false, versionKey: false }
);
gamePlayerRevSchema.index({ steamId: 1 }, { unique: true });

export const GamePlayerRevModel = defineModel(
	"GamePlayerRev",
	gamePlayerRevSchema
);

/* -------------------------------------------------------------------------- */
/* GameRevCursor — change-stream resume token of the rev watcher.              */
/* -------------------------------------------------------------------------- */
const gameRevCursorSchema = new Schema(
	{
		key: { required: true, type: String },
		resumeToken: { type: Mixed },
		updatedAt: { default: Date.now, type: Date },
	},
	{ collection: "game_rev_cursors", versionKey: false }
);
gameRevCursorSchema.index({ key: 1 }, { unique: true });

export const GameRevCursorModel = defineModel(
	"GameRevCursor",
	gameRevCursorSchema
);

/* -------------------------------------------------------------------------- */
/* GameRateWindow — per-minute counters of applied events (per player/server). */
/* -------------------------------------------------------------------------- */
const gameRateWindowSchema = new Schema(
	{
		count: { default: 0, type: Number },
		expiresAt: { required: true, type: Date },
		/** `p:<steamId>:<type>` or `s:<serverId>:<type>`. */
		key: { required: true, type: String },
		/** Start of the minute. */
		window: { required: true, type: Date },
	},
	{ collection: "game_rate_windows", versionKey: false }
);
gameRateWindowSchema.index({ key: 1, window: 1 }, { unique: true });
gameRateWindowSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const GameRateWindowModel = defineModel(
	"GameRateWindow",
	gameRateWindowSchema
);

/* -------------------------------------------------------------------------- */
/* GameServerBudget — value flow per server and hour (§9.2).                   */
/* -------------------------------------------------------------------------- */
const gameServerBudgetSchema = new Schema(
	{
		battlepassXpOut: { default: 0, type: Number },
		creditsOutCents: { default: 0, type: Number },
		creditsSpentCents: { default: 0, type: Number },
		gemsOut: { default: 0, type: Number },
		/** Start of the UTC hour. */
		hour: { required: true, type: Date },
		itemsDestroyed: { default: 0, type: Number },
		itemsOut: { default: 0, type: Number },
		levelUps: { default: 0, type: Number },
		luckycoinsOut: { default: 0, type: Number },
		newUsers: { default: 0, type: Number },
		p2pTransfersCents: { default: 0, type: Number },
		tokensOut: { default: 0, type: Number },
		xpOut: { default: 0, type: Number },
		serverId: { ref: "GameServer", required: true, type: ObjectId },
	},
	{ collection: "game_server_budgets", versionKey: false }
);
gameServerBudgetSchema.index({ serverId: 1, hour: 1 }, { unique: true });
gameServerBudgetSchema.index({ hour: 1 }, { expireAfterSeconds: 35 * 86_400 });

export const GameServerBudgetModel = defineModel(
	"GameServerBudget",
	gameServerBudgetSchema
);
export type GameServerBudget = InferSchemaType<typeof gameServerBudgetSchema>;

/* -------------------------------------------------------------------------- */
/* GamePlayerState — per-player accrual remainders and daily plausibility.     */
/* -------------------------------------------------------------------------- */
const gamePlayerStateSchema = new Schema(
	{
		/** Fractional remainders of derived rewards (e.g. `{ gems: 0.37 }`). */
		accrual: { default: () => ({}), type: Mixed },
		/** Per wall-clock day (UTC, from `receivedAt`) amounts per counter key / type. */
		daily: {
			day: { default: "", type: String },
			totals: { default: () => ({}), type: Mixed },
		},
		/** Totals of the foundation's `debug:*` self-test counters (dev servers only). */
		debugCounters: { default: undefined, type: Mixed },
		steamId: { required: true, type: String },
		userId: { ref: "User", type: ObjectId },
	},
	{
		collection: "game_player_states",
		minimize: false,
		timestamps: true,
	}
);
gamePlayerStateSchema.index({ steamId: 1 }, { unique: true });

export const GamePlayerStateModel = defineModel(
	"GamePlayerState",
	gamePlayerStateSchema
);

/* -------------------------------------------------------------------------- */
/* GameLoadoutRoll — persisted random choice per loadout slot (deterministic). */
/* -------------------------------------------------------------------------- */
const gameLoadoutRollSchema = new Schema(
	{
		eventId: { default: "", type: String },
		inventoryId: { ref: "InventoryItem", type: ObjectId },
		itemRef: { default: "", type: String },
		rolledAt: { default: Date.now, type: Date },
		slot: { required: true, type: String },
		steamId: { required: true, type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "game_loadout_rolls", versionKey: false }
);
gameLoadoutRollSchema.index({ userId: 1, slot: 1 }, { unique: true });

export const GameLoadoutRollModel = defineModel(
	"GameLoadoutRoll",
	gameLoadoutRollSchema
);

/* -------------------------------------------------------------------------- */
/* GameMotdToken — one-time MOTD sign-in token (§9.5).                         */
/* -------------------------------------------------------------------------- */
const gameMotdTokenSchema = new Schema(
	{
		createdAt: { default: Date.now, type: Date },
		expiresAt: { required: true, type: Date },
		redirect: { default: "/", type: String },
		serverId: { ref: "GameServer", required: true, type: ObjectId },
		steamId: { required: true, type: String },
		/** sha256 of the token; the token itself is never stored. */
		tokenHash: { required: true, type: String },
		usedAt: { default: null, type: Date },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "game_motd_tokens", versionKey: false }
);
gameMotdTokenSchema.index({ tokenHash: 1 }, { unique: true });
gameMotdTokenSchema.index({ steamId: 1, createdAt: -1 });
gameMotdTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const GameMotdTokenModel = defineModel(
	"GameMotdToken",
	gameMotdTokenSchema
);

/* -------------------------------------------------------------------------- */
/* GameAlert — things admins must look at (suspension, clones, presence).      */
/* -------------------------------------------------------------------------- */
export const GAME_ALERT_KINDS = [
	"suspended",
	"bootSuperseded",
	"installBound",
	"presenceUncorroborated",
	"presenceConflict",
	"installLimit",
	"budgetWarning",
	"budgetExceeded",
	"internalError",
	"outboxDrops",
	"devServerPublic",
	"banCheckSkipped",
] as const;

const gameAlertSchema = new Schema(
	{
		data: { type: Mixed },
		installId: { type: String },
		kind: { enum: GAME_ALERT_KINDS, required: true, type: String },
		message: { default: "", type: String },
		resolvedAt: { default: null, type: Date },
		serverId: { ref: "GameServer", type: ObjectId },
		steamId: { type: String },
	},
	{ collection: "game_alerts", timestamps: true }
);
gameAlertSchema.index({ resolvedAt: 1, createdAt: -1 });
gameAlertSchema.index({ serverId: 1, createdAt: -1 });

export const GameAlertModel = defineModel("GameAlert", gameAlertSchema);

/* -------------------------------------------------------------------------- */
/* Legacy table map (migration tooling): none, see header.                     */
/* -------------------------------------------------------------------------- */
export const gameLegacyTableMap = {} as const;
