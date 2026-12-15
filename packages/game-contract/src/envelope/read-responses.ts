// Read endpoints of the game API (§7): player snapshot, ping and
// bootstrap (the calling server, its event catalogue and server sections).
import { z } from "zod";

import { ObjectIdString, SteamId64, UnixSeconds } from "../common";
import {
	ApiTuningSchema,
	FlatValues,
	SectionRevs,
	SeqFloor,
} from "./plugin-sync";
import { EventClassSchema, TrustSchema } from "./server-trust";

/* -------------------------------- snapshot --------------------------------- */

export const SECTION_ERROR = "UNAVAILABLE";
/**
 * Private section stub on a `dev`-trust server for a player outside its dev
 * list: the server will never serve them (session.start is refused), so the
 * plugin refuses the join instead of treating it as a missing answer.
 */
export const DEV_RESTRICTED_ERROR = "DEV_SERVER_RESTRICTED";

export const SnapshotResponseSchema = z.object({
	/** Same sections flattened into dot paths (string values, see `FlatValues`). */
	flat: z.record(z.string(), FlatValues),
	revs: SectionRevs,
	/** Section bodies; a failed section is `{ error: "UNAVAILABLE" }` (`NOT_PRESENT`, `DEV_SERVER_RESTRICTED` for private ones). */
	sections: z.record(z.string(), z.unknown()),
	serverTime: UnixSeconds,
	steamId: SteamId64,
	userId: ObjectIdString.nullable(),
});
export type SnapshotResponse = z.infer<typeof SnapshotResponseSchema>;

// `players:revs` and the other long-poll reads: ../long-poll.ts.

/* --------------------------------- server ---------------------------------- */

export const ServerInfoSchema = z.object({
	capabilities: z.array(EventClassSchema),
	id: ObjectIdString,
	name: z.string(),
	region: z.string(),
	tags: z.array(z.string()),
	trust: TrustSchema,
});

export const PingResponseSchema = z.object({
	/** With `?installId=` (an install of this server): its highest stored seq. */
	seqFloor: SeqFloor.optional(),
	server: ServerInfoSchema.pick({ id: true, name: true, trust: true }),
	serverTime: UnixSeconds,
});

/** Entry of the event catalogue served in bootstrap `api.events`. */
export const CatalogEntrySchema = z.object({
	class: EventClassSchema,
	immediate: z.boolean(),
	maxLatencyMs: z.number().int().nullable(),
	serverScoped: z.boolean(),
	v: z.number().int(),
});

export const BootstrapResponseSchema = z.object({
	api: z.object({
		events: z.record(z.string(), CatalogEntrySchema),
		tuning: ApiTuningSchema,
	}),
	/** Server sections flattened into dot paths (`welcome.text` → "…"), for SourcePawn. */
	flat: FlatValues,
	sections: z.record(z.string(), z.unknown()),
	server: ServerInfoSchema,
	serverTime: UnixSeconds,
	time: z.object({ serverTime: UnixSeconds, utcOffsetSeconds: z.number() }),
});
export type BootstrapResponse = z.infer<typeof BootstrapResponseSchema>;
