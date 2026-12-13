// Game-server Bearer tokens: a random `gs_` token per server whose sha256 is
// stored on GameServer.apiKeyHash (rotation keeps the previous one for a
// grace period), the lookup from a token to its server, and a short
// in-process cache of accepted tokens (./game.ts re-exports all of it).
import { createHash, randomBytes } from "node:crypto";
import type { mongoose } from "@hype/db";
import { GameServerModel } from "@hype/db";

type ObjectId = mongoose.Types.ObjectId;

export const hashServerToken = (token: string): string =>
	createHash("sha256").update(token).digest("hex");

/** Seconds the previous token stays valid after a rotation (game API §9.1). */
export const TOKEN_GRACE_SECONDS = 15 * 60;

/**
 * New plugin token (shown once to the admin); stores only its hash. The
 * previous hash stays valid for `graceSeconds` (default 15 min) so in-flight
 * batches and the operator's deploy window never see a 401 (§9.1).
 */
export async function rotateServerToken(
	serverId: ObjectId | string,
	graceSeconds = TOKEN_GRACE_SECONDS,
	now = new Date()
) {
	const token = `gs_${randomBytes(32).toString("base64url")}`;
	const current = await GameServerModel.findById(serverId)
		.select("+apiKeyHash")
		.lean();
	if (!current) {
		return null;
	}
	const keepPrevious = Boolean(current.apiKeyHash) && graceSeconds > 0;
	try {
		const res = await GameServerModel.updateOne(
			{ _id: serverId },
			keepPrevious
				? {
						$set: {
							apiKeyHash: hashServerToken(token),
							previousApiKeyHash: current.apiKeyHash,
							previousKeyExpiresAt: new Date(
								now.getTime() + graceSeconds * 1000
							),
						},
					}
				: {
						$set: { apiKeyHash: hashServerToken(token) },
						$unset: { previousApiKeyHash: 1, previousKeyExpiresAt: 1 },
					}
		);
		return res.matchedCount === 1 ? token : null;
	} finally {
		// A rotated or revoked token must not live on in this process's cache,
		// also when the outcome of the write is unknown.
		forgetServerTokens(serverId);
	}
}

const SERVER_TOKEN_FIELDS =
	"address alias apiKeyHash previousKeyExpiresAt countryId flagId region nodeId legacyId locked tags trust capabilities budgets devSteamIds suspendedAt suspendReason";

const tokenShapeOk = (token: string): boolean =>
	Boolean(token) && token.length >= 16 && token.length <= 200;

/**
 * Resolve the calling game server from its Bearer token (null if unknown or
 * disabled). Accepts the previous token until `previousKeyExpiresAt`
 * (rotation grace). Suspension (`suspendedAt`) is reported, not filtered:
 * callers answer 403 SUSPENDED.
 */
export function serverFromToken(token: string, now = new Date()) {
	if (!tokenShapeOk(token)) {
		return Promise.resolve(null);
	}
	return serverFromTokenHash(hashServerToken(token), now);
}

async function serverFromTokenHash(hash: string, now: Date) {
	const current = await GameServerModel.findOne({
		apiKeyHash: hash,
		enabled: true,
	})
		.select(SERVER_TOKEN_FIELDS)
		.lean();
	if (current) {
		return current;
	}
	return GameServerModel.findOne({
		enabled: true,
		previousApiKeyHash: hash,
		previousKeyExpiresAt: { $gt: now },
	})
		.select(SERVER_TOKEN_FIELDS)
		.lean();
}

/* ------------------------------- token cache ------------------------------ */

/** Longest a resolved token is answered from memory before MongoDB is asked again. */
export const SERVER_TOKEN_CACHE_MS = 5000;

/**
 * Upper bound on cached tokens. Only tokens MongoDB accepted are stored (at
 * most two per game server: the current one and one in its rotation grace),
 * so unknown tokens can never fill it.
 */
export const SERVER_TOKEN_CACHE_MAX = 512;

type TokenServer = NonNullable<Awaited<ReturnType<typeof serverFromTokenHash>>>;

/** Keyed by the sha256 of the token, never by the token. */
const tokenCache = new Map<string, { expires: number; server: TokenServer }>();
/** Bumped by every invalidation, so a lookup that was in flight is not stored. */
let tokenCacheEpoch = 0;

/** Keys of the cached tokens, oldest first (tests). */
export const serverTokenCacheKeys = (): string[] => [...tokenCache.keys()];

/**
 * Drop the cached tokens of one server (or of all servers). Call it right
 * after any write to a `GameServer` row that changes what its token may do:
 * rotation and revocation (`rotateServerToken` does), suspension, trust,
 * capabilities, budgets, the dev allow-list, disabling or deleting the row.
 */
export function forgetServerTokens(serverId?: ObjectId | string): void {
	tokenCacheEpoch += 1;
	if (serverId === undefined) {
		tokenCache.clear();
		return;
	}
	const id = String(serverId);
	for (const [hash, entry] of tokenCache) {
		if (String(entry.server._id) === id) {
			tokenCache.delete(hash);
		}
	}
}

function rememberServerToken(
	hash: string,
	server: TokenServer,
	readAt: number
): void {
	let expires = readAt + SERVER_TOKEN_CACHE_MS;
	if (server.apiKeyHash !== hash) {
		// Matched as the previous token: never past the end of its grace.
		expires = Math.min(expires, server.previousKeyExpiresAt?.getTime() ?? 0);
	}
	if (expires <= readAt) {
		return;
	}
	tokenCache.delete(hash);
	if (tokenCache.size >= SERVER_TOKEN_CACHE_MAX) {
		for (const [key, entry] of tokenCache) {
			if (entry.expires <= readAt) {
				tokenCache.delete(key);
			}
		}
	}
	// Still full: drop the oldest insertions (Map keeps insertion order).
	for (const key of tokenCache.keys()) {
		if (tokenCache.size < SERVER_TOKEN_CACHE_MAX) {
			break;
		}
		tokenCache.delete(key);
	}
	tokenCache.set(hash, { expires, server });
}

/**
 * `serverFromToken` answered from memory for at most `SERVER_TOKEN_CACHE_MS`
 * after the row was read. Only a token MongoDB accepted for a server that is
 * not suspended is stored: unknown tokens and suspended servers are looked up
 * every time, as before. A change made by another process (or straight in
 * the database) is seen once the entry expires, so a revoked, suspended or
 * re-tiered token keeps its old answer for up to 5 s. A change made through
 * this process must call `forgetServerTokens`, which also discards lookups
 * that were in flight.
 */
export async function cachedServerFromToken(token: string, now = Date.now()) {
	if (!tokenShapeOk(token)) {
		return null;
	}
	const hash = hashServerToken(token);
	const hit = tokenCache.get(hash);
	if (hit) {
		if (hit.expires > now) {
			return hit.server;
		}
		tokenCache.delete(hash);
	}
	const epoch = tokenCacheEpoch;
	const server = await serverFromTokenHash(hash, new Date(now));
	if (server && !server.suspendedAt && epoch === tokenCacheEpoch) {
		rememberServerToken(hash, server, now);
	}
	return server;
}

/**
 * `serverFromToken` for requests that write: always asks MongoDB. An answer
 * that ends the token's standing (unknown, disabled or suspended) also drops
 * its cached entry, so reads stop on the spot instead of at the next expiry.
 */
export async function freshServerFromToken(token: string, now = new Date()) {
	if (!tokenShapeOk(token)) {
		return null;
	}
	const hash = hashServerToken(token);
	const server = await serverFromTokenHash(hash, now);
	if (!server || server.suspendedAt) {
		tokenCacheEpoch += 1;
		tokenCache.delete(hash);
	}
	return server;
}

/**
 * Hashes of every token `serverFromToken` would accept right now (current
 * and in-grace previous tokens of enabled servers). Used by the game API's
 * failed-token throttle; the registry is small (one row per game server).
 */
export async function activeServerTokenHashes(
	now = new Date()
): Promise<Set<string>> {
	const rows = await GameServerModel.find({ enabled: true })
		.select("+apiKeyHash +previousApiKeyHash previousKeyExpiresAt")
		.lean();
	const hashes = new Set<string>();
	for (const row of rows) {
		if (row.apiKeyHash) {
			hashes.add(row.apiKeyHash);
		}
		if (
			row.previousApiKeyHash &&
			row.previousKeyExpiresAt &&
			row.previousKeyExpiresAt > now
		) {
			hashes.add(row.previousApiKeyHash);
		}
	}
	return hashes;
}
