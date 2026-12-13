// A `dev`-trust game server serves only the SteamIDs on its dev list, so it
// must never be open to the public (devTrustProblem in @hype/db). The model
// refuses it on create/save; the admin routes that change trust, address or
// `locked` by update query check it here first and answer 400
// DEV_TRUST_PUBLIC.
import { devTrustProblem } from "@hype/db";

import { HttpError } from "../../lib/http";

interface DevTrustFields {
	address?: string | null;
	locked?: boolean | null;
	trust?: string | null;
}

/** Throws 400 DEV_TRUST_PUBLIC when `server` would be a public dev server. */
export function assertDevTrustAllowed(server: DevTrustFields): void {
	const problem = devTrustProblem(server);
	if (problem) {
		throw new HttpError(400, "DEV_TRUST_PUBLIC", problem);
	}
}
