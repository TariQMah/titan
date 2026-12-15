// A `dev`-trust server only serves the players on its dev list (§9.2): every
// other session.start is refused with DEV_STEAMID_NOT_ALLOWED. When that
// happens the server is most likely public by mistake, so it gets an open
// `devServerPublic` alert (shown on the staff game API page with the other
// alerts) with a running count, and one error log line when the alert opens.
// Setting the server's trust away from `dev` resolves it (routes/game/admin).
import { GameAlertModel } from "@hype/db";
import type { EventResult } from "@hype/game-contract";

import { logGameError } from "./log";
import type { GameServerCtx, ObjectId } from "./types";

const KIND = "devServerPublic" as const;

/** session.start events of a batch refused because the player is not on the dev list. */
export function countDevRefusedStarts(
	events: readonly Record<string, unknown>[],
	results: readonly (EventResult | undefined)[]
): number {
	let refused = 0;
	events.forEach((event, index) => {
		const r = results[index];
		if (
			event.type === "session.start" &&
			r?.status === "rejected" &&
			r.code === "DEV_STEAMID_NOT_ALLOWED"
		) {
			refused += 1;
		}
	});
	return refused;
}

/** Open (or bump) the `devServerPublic` alert of a dev server that refused strangers. */
export async function flagDevServerStrangers(
	server: GameServerCtx,
	refused: number,
	at: Date,
	log: (message: string, error?: unknown) => void = logGameError
): Promise<void> {
	if (server.trust !== "dev" || refused <= 0) {
		return;
	}
	const res = await GameAlertModel.updateOne(
		{ kind: KIND, resolvedAt: null, serverId: server._id },
		{
			$inc: { "data.refusedStarts": refused },
			$set: { "data.lastAt": at },
			$setOnInsert: {
				message:
					"Dev-trust server refused session.start for players outside its dev list: is it public? Set its trust to community or official.",
			},
		},
		{ upsert: true }
	);
	if (res.upsertedCount > 0) {
		log(
			`[game] dev-trust server ${String(server._id)} (${server.name}) refused session.start for players outside its dev list`
		);
	}
}

/** Close the open `devServerPublic` alert once the server is no longer `dev`. */
export async function resolveDevServerAlert(
	serverId: ObjectId | string,
	at: Date
): Promise<void> {
	await GameAlertModel.updateMany(
		{ kind: KIND, resolvedAt: null, serverId },
		{ $set: { resolvedAt: at } }
	);
}
