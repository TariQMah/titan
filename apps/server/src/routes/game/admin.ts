// Staff views of the game API (ARCHITECTURE.md §8): cookie session +
// `requireRole("admin")`, mounted before the Bearer middleware.
import { GameServerModel } from "@hype/db";
import { cursorQuerySchema } from "@hype/db/lib/pagination";
import { EVENT_CLASSES, SteamId64, TRUST_TIERS } from "@hype/game-contract";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import {
	HttpError,
	notFound,
	objectId,
	requireRole,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { logStaffAction } from "../../services/admin/logs";
import { listEvents, serverSync } from "../../services/game/core/audit";
import { unsuspendServer } from "../../services/game/core/budgets";
import { resolveDevServerAlert } from "../../services/game/core/dev-guard";
import { rebindInstall } from "../../services/game/core/install";
import { assertDevTrustAllowed } from "../../services/servers/dev-trust";
import { actorOf } from "../admin/shared";

/** `address (id)` of a game server for the staff audit log. */
async function serverLabel(id: string): Promise<string | null> {
	const server = await GameServerModel.findById(id)
		.select("address")
		.lean<{ address?: string }>();
	return server ? `${server.address || "server"} (${id})` : null;
}

const budgetsSchema = z
	.object({
		battlepassXpOut: z.number().int().min(0),
		creditsOutCents: z.number().int().min(0),
		creditsSpentCents: z.number().int().min(0),
		gemsOut: z.number().int().min(0),
		itemsDestroyed: z.number().int().min(0),
		itemsOut: z.number().int().min(0),
		levelUps: z.number().int().min(0),
		luckycoinsOut: z.number().int().min(0),
		newUsers: z.number().int().min(0),
		p2pTransfersCents: z.number().int().min(0),
		tokensOut: z.number().int().min(0),
		xpOut: z.number().int().min(0),
	})
	.partial();

export const adminGameRoutes = new Hono<AppEnv>()
	.use(requireRole("admin"))
	.get(
		"/events",
		validate(
			"query",
			cursorQuerySchema.extend({
				flagged: z
					.enum(["1", "0"])
					.optional()
					.transform((v) => v === "1"),
				serverId: objectId.optional(),
				status: z.enum(["applied", "rejected", "expired"]).optional(),
				steamId: SteamId64.optional(),
				type: z.string().max(64).optional(),
			})
		),
		async (c) => c.json(await listEvents(c.req.valid("query")))
	)
	.get(
		"/servers/:id/sync",
		validate("param", z.object({ id: objectId })),
		async (c) => {
			const view = await serverSync(c.req.valid("param").id);
			if (!view) {
				throw notFound("Server not found");
			}
			return c.json(view);
		}
	)
	.post(
		"/servers/:id/trust",
		idempotent(),
		validate("param", z.object({ id: objectId })),
		validate(
			"json",
			z.object({
				budgets: budgetsSchema.optional(),
				capabilities: z.array(z.enum(EVENT_CLASSES)).max(16).optional(),
				devSteamIds: z.array(SteamId64).max(64).optional(),
				/** Required when changing the trust tier (audit log). */
				reason: z.string().trim().min(3).max(500).optional(),
				trust: z.enum(TRUST_TIERS).optional(),
			})
		),
		async (c) => {
			const body = c.req.valid("json");
			if (body.trust && !body.reason) {
				throw new HttpError(
					400,
					"REASON_REQUIRED",
					"Give a reason for the trust change."
				);
			}
			if (body.trust === "dev") {
				const server = await GameServerModel.findById(c.req.valid("param").id)
					.select("address locked")
					.lean();
				if (server) {
					assertDevTrustAllowed({ ...server, trust: "dev" });
				}
			}
			const $set: Record<string, unknown> = {};
			if (body.trust) {
				$set.trust = body.trust;
			}
			if (body.capabilities) {
				$set.capabilities = body.capabilities;
			}
			if (body.devSteamIds) {
				$set.devSteamIds = body.devSteamIds;
			}
			for (const [k, v] of Object.entries(body.budgets ?? {})) {
				$set[`budgets.${k}`] = v;
			}
			const { id } = c.req.valid("param");
			const before = await GameServerModel.findOneAndUpdate(
				{ _id: id },
				{ $set },
				{ projection: { trust: 1 } }
			).lean<{ trust?: string }>();
			if (!before) {
				throw notFound("Server not found");
			}
			const change = body.trust
				? `trust ${before.trust ?? "?"} → ${body.trust}`
				: Object.keys($set).join(", ") || "nothing";
			await logStaffAction(
				actorOf(c),
				`changed game API trust of ${await serverLabel(id)}: ${change}${body.reason ? ` (${body.reason})` : ""}`
			);
			if (body.trust && body.trust !== "dev") {
				await resolveDevServerAlert(id, new Date());
			}
			return c.json({ ok: true });
		}
	)
	.post(
		"/servers/:id/unsuspend",
		idempotent(),
		validate("param", z.object({ id: objectId })),
		async (c) => {
			const { id } = c.req.valid("param");
			if (!(await unsuspendServer(id))) {
				throw notFound("Server not found");
			}
			await logStaffAction(
				actorOf(c),
				`unsuspended game server ${await serverLabel(id)}`
			);
			return c.json({ ok: true });
		}
	)
	.post(
		"/installs/:installId/bind",
		idempotent(),
		validate("param", z.object({ installId: z.uuid() })),
		validate("json", z.object({ serverId: objectId })),
		async (c) => {
			const { serverId } = c.req.valid("json");
			const { installId } = c.req.valid("param");
			const label = await serverLabel(serverId);
			if (!label) {
				throw notFound("Server not found");
			}
			if (!(await rebindInstall(installId, serverId))) {
				throw notFound("Install not found");
			}
			await logStaffAction(
				actorOf(c),
				`bound game API install ${installId} to ${label}`
			);
			return c.json({ ok: true });
		}
	);
