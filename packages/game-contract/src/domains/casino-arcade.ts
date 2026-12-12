// Domain contract: the in-game casino gate — owned by the casino domain
// (ARCHITECTURE.md §15.2; CEO, 12 Dec 2026).
//
// The game servers apply the website's casino rule (apps/server/src/lib/
// age-gate.ts `arcadeGate`): the `arcade` kill switch (/admin/flags) hides the
// in-game casino, and only a linked account whose stored answer is 18 or older
// may play, bet or open chests. The private `arcade` section carries both;
// include/titan/arcade.inc reads it, and a player without it (no linked
// account, no session yet, API down) is refused. Its rev rises when the
// player's answer changes (rev watch on `user.ageBracket`) and for every
// player in game when the flag is switched.
// After changing this file run `bun run game:gen-sp` and `bun run game:gen-docs`.
import { z } from "zod";

import { defineSection } from "../registry";

export const ArcadeSectionSchema = z.object({
	/** The linked account's stored age answer is 18 or older. */
	adult: z.boolean(),
	/** The `arcade` feature flag: off, the casino commands and menu rows are gone. */
	enabled: z.boolean(),
});
export type ArcadeSection = z.infer<typeof ArcadeSectionSchema>;

export const arcadeSection = defineSection({
	description:
		"The in-game casino gate, the website's rule: `enabled` is the `arcade` feature flag (off hides every casino, coinflip, bounty, farm and chest command and menu row) and `adult` is whether the linked account confirmed 18 or older. Refetched for every player in game when the flag is switched and for the player when the answer changes.",
	domain: "casino",
	name: "arcade",
	schema: ArcadeSectionSchema,
	visibility: "private",
});
