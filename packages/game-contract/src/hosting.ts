/**
 * What a Titan game server gets from where it is hosted, as plain functions
 * without imports: the plugin's `api.cfg`, the SRCDS settings of a new
 * server, and what an Alchemy API can create right now.
 *
 * Two programs use this file: the website (`apps/server`, Admin → Servers →
 * Alchemy) and `tools/fleet`, a standalone tool with its own lockfile that
 * imports it by relative path. So it must stay free of imports.
 */

/** The titan-api config, relative to the server's data root (where `tf/` is). */
export const API_CFG_PATH = "tf/addons/sourcemod/configs/titan/api.cfg";

const API_CFG_HEADER =
	"// Written by hype for this server only. It holds the server's own token: never copy or commit it.";
const UNSAFE_CFG_VALUE = /["\r\n]/u;
const LOOPBACK_HTTP = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/u;

/**
 * `configs/titan/api.cfg` in the format of `api.example.cfg`: the game API
 * address of `site` (an origin, for example `https://titan.tf`) and the
 * server's `gs_` token. Plain http is allowed only for a site on this machine.
 */
export function renderApiCfg(site: string, token: string): string {
	if (UNSAFE_CFG_VALUE.test(site) || UNSAFE_CFG_VALUE.test(token)) {
		throw new Error("api.cfg values must not hold quotes or line breaks");
	}
	return [
		API_CFG_HEADER,
		'"TitanAPI"',
		"{",
		`\t"base_url"        "${site}/api/game/v1"`,
		`\t"token"           "${token}"`,
		`\t"allow_insecure"  "${LOOPBACK_HTTP.test(site) ? "1" : "0"}"`,
		'\t"timeout"         "10"',
		'\t"hibernation"     "0"',
		'\t"allowed_hosts"   ""',
		"}",
		"",
	].join("\n");
}

/** The settings of a TF2 server that Alchemy passes to SRCDS. */
export interface SrcdsSettings {
	/** Steam game server login token; left out when unset. */
	gslt?: string;
	/** The name in the server browser. */
	hostname: string;
	/** Alchemy location (`fsn1`, `hil`, ...). */
	location: string;
	maxPlayers: number;
	/** Website registry region (`EU`, `SEA`, ...). */
	region: string;
	startMap: string;
}

// Source's sv_region codes: 0 US East, 1 US West, 2 South America, 3 Europe,
// 4 Asia, 5 Australia, 255 world.
const SV_REGION: Record<string, string> = {
	AU: "5",
	BR: "2",
	EU: "3",
	RU: "3",
	SEA: "4",
	UK: "3",
	US: "0",
};
const US_WEST_LOCATION = "hil";

/** The Alchemy variables (`SRCDS_*`) of a TF2 server. */
export function srcdsVariables(
	settings: SrcdsSettings
): Record<string, string> {
	const variables: Record<string, string> = {
		SRCDS_HOSTNAME: settings.hostname,
		SRCDS_MAXPLAYERS: String(settings.maxPlayers),
		SRCDS_REGION:
			settings.location === US_WEST_LOCATION
				? "1"
				: (SV_REGION[settings.region] ?? "255"),
		SRCDS_STARTMAP: settings.startMap,
	};
	if (settings.gslt) {
		variables.SRCDS_TOKEN = settings.gslt;
	}
	return variables;
}

/* ------------------------------ Alchemy platform ----------------------------- */

/** What an Alchemy API can do right now; a fact it would not tell is null. */
export interface PlatformFacts {
	/** Plan id to the locations it can be created in. */
	offered: Record<string, string[]> | null;
	/** `alchemy` builds real machines; `local` is the simulated preview. */
	provisioner: string | null;
}

/** The provisioner of Alchemy's preview: servers are processes on 127.0.0.1. */
export const SIMULATED_PROVISIONER = "local";

/** The part of the SDK client `readPlatform` uses. */
export interface PlatformClient {
	readonly baseUrl: string;
	platform: {
		availability: () => Promise<{ plans: Record<string, string[]> }>;
	};
}

const HEALTH_TIMEOUT_MS = 10_000;

/** `/health` of an Alchemy API: public, and outside the SDK's contract. */
export async function readHealth(
	baseUrl: string
): Promise<{ billingMode: string | null; provisioner: string | null } | null> {
	try {
		const response = await fetch(`${baseUrl}/health`, {
			signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
		});
		if (!response.ok) {
			return null;
		}
		const body = (await response.json()) as Record<string, unknown>;
		const text = (value: unknown) => (typeof value === "string" ? value : null);
		return {
			billingMode: text(body.billingMode),
			provisioner: text(body.provisioner),
		};
	} catch {
		return null;
	}
}

/** Read the platform facts once; a read that fails leaves that fact null. */
export async function readPlatform(
	client: PlatformClient
): Promise<PlatformFacts> {
	const [health, offered] = await Promise.all([
		readHealth(client.baseUrl),
		client.platform
			.availability()
			.then((answer) => answer.plans)
			.catch(() => null),
	]);
	return { offered, provisioner: health?.provisioner ?? null };
}

/**
 * Why Alchemy cannot create a server of `plan` in `location` now; empty when
 * nothing stands in the way (or nothing is known).
 */
export function createBlockers(
	platform: PlatformFacts,
	plan: string,
	location: string
): string[] {
	const blockers: string[] = [];
	if (platform.provisioner === SIMULATED_PROVISIONER) {
		blockers.push(
			'this Alchemy runs its simulated provisioner ("local"): it cannot create real machines'
		);
	}
	const locations = platform.offered?.[plan];
	if (platform.offered && !locations?.includes(location)) {
		const open = locations?.length ? ` (open: ${locations.join(", ")})` : "";
		blockers.push(
			`Alchemy does not offer ${plan} in ${location} right now${open}`
		);
	}
	return blockers;
}
