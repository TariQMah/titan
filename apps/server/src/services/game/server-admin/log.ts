// server-admin: `admin.log` — staff actions logged in game (legacy
// titan/event.sp `OnLogAction` → `INSERT INTO serverlogs`) and fail-open ban
// checks while the API was degraded (§7.5: every such join is reviewable).
// A fail-open join also opens (or bumps) the server's `banCheckSkipped`
// alert, shown with the other alerts on the staff game API page; a new alert
// is posted to the staff Discord channel. An alert quiet for 24 h is closed
// by the next skip, which opens a fresh one.
import type { mongoose } from "@hype/db";
import { GameAlertModel, ServerLogModel } from "@hype/db";
import { adminLog } from "@hype/game-contract";

import { registerEvent } from "../core/registry";
import type { GameServerCtx } from "../core/types";
import { postAdminDiscord } from "./notify";

const SKIP_KIND = "banCheckSkipped" as const;
const SKIP_QUIET_MS = 24 * 60 * 60 * 1000;

/** Open or bump the server's `banCheckSkipped` alert. True when it was opened. */
export async function flagBanCheckSkipped(
	server: GameServerCtx,
	reason: string,
	at: Date,
	session?: mongoose.ClientSession
): Promise<boolean> {
	const open = { kind: SKIP_KIND, resolvedAt: null, serverId: server._id };
	const quietSince = new Date(at.getTime() - SKIP_QUIET_MS);
	await GameAlertModel.updateMany(
		{ ...open, "data.lastAt": { $lt: quietSince } },
		{ $set: { resolvedAt: at } },
		{ session }
	);
	const res = await GameAlertModel.updateOne(
		open,
		{
			$inc: { "data.joins": 1 },
			$set: { "data.lastAt": at, "data.lastReason": reason || "unknown" },
			$setOnInsert: {
				message:
					"Players joined without a ban check (game API degraded or the bans section missing): bans were not enforced for them.",
			},
		},
		{ session, upsert: true }
	);
	return res.upsertedCount > 0;
}

export function registerAdminLog(): void {
	registerEvent(adminLog, async (ctx, p, session) => {
		if (!ctx.steamId) {
			return ctx.reject("NO_ACTOR");
		}
		const name = p.name || ctx.profile?.name || "";
		const skipped = p.kind === SKIP_KIND;
		const message = skipped
			? `"${name} <${ctx.steamId}><>" joined without a ban check (game API degraded)${p.message ? `: ${p.message}` : ""}`
			: p.message;
		const [doc] = await ServerLogModel.create(
			[
				{
					actorId: ctx.userId ?? undefined,
					createdAt: ctx.occurredAt,
					hostname: ctx.server.name,
					message,
					name,
					status: "optional",
					steamId: ctx.steamId,
				},
			],
			{ session }
		);
		const opened =
			skipped &&
			(await flagBanCheckSkipped(
				ctx.server,
				p.message,
				ctx.occurredAt,
				session
			));
		if (opened) {
			// Best effort, outside the transaction's fate: never throws.
			postAdminDiscord(
				"Ban checks skipped",
				`${ctx.server.name}: players are joining without a ban check (${p.message || "unknown"}). Bans are not enforced until the API answers.`
			).catch(() => undefined);
		}
		ctx.audit({
			kind: p.kind,
			...(p.targetSteamId ? { targetSteamId: p.targetSteamId } : {}),
		});
		return { logId: doc ? String(doc._id) : null };
	});
}
