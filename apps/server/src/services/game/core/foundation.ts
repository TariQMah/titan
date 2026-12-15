// Registers everything the foundation owns: session/settings/counters/debug
// event handlers and the `profile` + `settings` snapshot sections. The `api`
// and `time` bootstrap blocks are built by ./bootstrap.ts itself.
import { GamePlayerStateModel, UserModel } from "@hype/db";
import {
	debugEcho,
	ProfileSectionSchema,
	UNIX_SECONDS_MAX,
} from "@hype/game-contract";
import { isPlusActive } from "../../core/badges";
import { isBirthdayToday } from "../../core/birthday";
import { gameTitleOf } from "../../titles/game-tag";

import { registerCounters } from "./counters";
import {
	registerCounterPrefix,
	registerEvent,
	registerRevWatch,
	registerSnapshotSection,
} from "./registry";
import { levelForScore } from "./rewards";
import { registerSessions } from "./session";
import { registerSettings } from "./settings";

/**
 * Unix seconds; null for "never": past the contract's `UnixSeconds` range,
 * like the lifetime Titan+ sentinel (`PLUS_LIFETIME`, year 9999), which the
 * plugin reads as lifetime.
 */
function unix(d: Date | null | undefined): number | null {
	if (!d) {
		return null;
	}
	const s = Math.floor(d.getTime() / 1000);
	return s > UNIX_SECONDS_MAX ? null : s;
}

let registered = false;

export function registerFoundation(): void {
	if (registered) {
		return;
	}
	registered = true;
	registerSessions();
	registerSettings();
	registerCounters();

	registerEvent(debugEcho, (ctx, payload) => {
		// Only `dev` servers have the `debug` capability (§9.2); double-check.
		if (ctx.server.trust !== "dev") {
			ctx.reject("FORBIDDEN_TYPE");
		}
		return Promise.resolve({ data: payload.data, n: payload.n });
	});

	// `debug:*` self-test counters: summed on dev servers, ignored elsewhere.
	registerCounterPrefix("debug", async (ctx, entries) => {
		if (ctx.server.trust !== "dev") {
			return { ignored: entries.map((e) => e.key) };
		}
		const inc: Record<string, number> = {};
		for (const e of entries) {
			inc[`debugCounters.${e.parts.join("_") || "default"}`] = e.delta;
		}
		await GamePlayerStateModel.updateOne(
			{ steamId: ctx.steamId as string },
			{ $inc: inc, $setOnInsert: { steamId: ctx.steamId } },
			{ session: ctx.session, upsert: true }
		);
		return {};
	});

	registerSnapshotSection("profile", {
		load: async ({ profile, steamId }) => {
			if (!profile) {
				return null;
			}
			const user = await UserModel.findById(profile.userId)
				.select("role")
				.lean<{ role?: string }>();
			const { level, progress } = levelForScore(profile.score ?? 0);
			const plusUntil = profile.plusUntil ?? null;
			return ProfileSectionSchema.parse({
				birthday: isBirthdayToday(profile),
				country: profile.country ?? "",
				description: profile.statusText ?? "",
				joinedAt: unix(profile.joinedAt),
				level,
				levelProgress: progress,
				name: profile.name ?? "",
				plus: {
					active: isPlusActive(plusUntil),
					expiresAt: unix(plusUntil),
				},
				score: profile.score ?? 0,
				siteRole: user?.role ?? "user",
				steamId,
				title: await gameTitleOf(profile.userId),
				userId: String(profile.userId),
			});
		},
	});
	// Saving or removing a birthday, or a new time zone, on the website moves
	// `profile.birthday`; the clock moving it is ./birthday-revs.ts.
	registerRevWatch({
		collection: "profiles",
		fields: ["birthday", "settings.timezone"],
		keyOf: (doc) =>
			typeof doc.steamId === "string" ? { steamId: doc.steamId } : null,
		sections: ["profile"],
	});
}
