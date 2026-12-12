// Browser-only mock of the Rust backend (used when `isTauri()` is false).
// Keeps state in memory and simulates progress events so every screen can be
// exercised and screenshotted with `vite dev`.

import { createAccountMock } from "./mock-account";
import { createUpdaterMock } from "./mock-updates";
import type {
	Account,
	CommandName,
	Commands,
	CustomEntry,
	Events,
	PackView,
	Server,
	Settings,
} from "./types";

type Handler = (payload: never) => void;
const listeners = new Map<string, Set<Handler>>();

function emit<E extends keyof Events>(event: E, payload: Events[E]) {
	for (const handler of listeners.get(event) ?? []) {
		(handler as (p: Events[E]) => void)(payload);
	}
}

export function mockListen<E extends keyof Events>(
	event: E,
	handler: (payload: Events[E]) => void
): Promise<() => void> {
	const set = listeners.get(event) ?? new Set();
	// One entry per subscription, like Tauri's `listen` ids: the same handler
	// subscribed twice (StrictMode re-runs effects) must survive one unlisten.
	const subscription: Handler = (payload) =>
		(handler as (p: Events[E]) => void)(payload);
	set.add(subscription);
	listeners.set(event, set);
	return Promise.resolve(() => {
		set.delete(subscription);
	});
}

/**
 * Preview / e2e scenarios, from `?mock=a,b` on the page URL:
 * - `no-tf2`: TF2 isn't found (content and custom folder unavailable);
 * - `signed-in`: start with a session;
 * - `sign-in-waits`: a started sign-in never comes back from the browser;
 * - `account-offline`: a session exists but the API is unreachable;
 * - `servers-error`: the server list fails to load;
 * - `no-packs`, `no-servers`: the API answers with an empty pack / server list;
 * - `notifications-error`: the notifications fail to load (e.g. the
 *   response does not deserialize);
 * - `chat-error`: the chat channels fail to load;
 * - `chat-send-fails`: the first chat message is not sent (Retry works);
 * - `chat-offline`: a channel opens, then polling it fails (Reconnecting);
 * - `caption-custom`: the UI draws the window caption (Windows 10);
 * - `no-auto-update`: auto-update content is off;
 * - `update-downloading`, `update-ready`: see mock-updates.ts.
 */
const scenarios = new Set(
	typeof window === "undefined"
		? []
		: (new URLSearchParams(window.location.search).get("mock") ?? "")
				.split(",")
				.filter(Boolean)
);

const MB = 1024 * 1024;
const NOW = Math.floor(Date.now() / 1000);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const settings: Settings = {
	autoUpdateContent: !scenarios.has("no-auto-update"),
	closeToTray: true,
	concurrency: 4,
	favorites: [{ address: "us1.titan.tf:27015", name: "Titan US #1 — MvM" }],
	launchOptions: "-novid -high +exec autoexec",
	siteUrl: "https://hype.titan.tf",
	tf2Path: null,
};

const remote = (
	key: string,
	name: string,
	description: string,
	version: string,
	totalSize: number,
	fileCount: number
) => ({
	description,
	fileCount,
	key,
	name,
	publishedAt: "2026-10-20T12:00:00.000Z",
	totalSize,
	treeHash: `${key}-${version}`,
	version,
});

const packs: PackView[] = [
	{
		busy: false,
		description: "Materials, models and sounds used on every Titan server.",
		key: "core",
		local: {
			fileCount: 812,
			installedAt: NOW - 86_400 * 9,
			size: 241 * MB,
			treeHash: "old",
			version: "2026.10.11-91ab33e0",
		},
		name: "Titan Core",
		remote: remote(
			"core",
			"Titan Core",
			"Materials, models and sounds used on every Titan server.",
			"2026.10.20-3fd0a1c2",
			248 * MB,
			827
		),
		status: "outdated",
	},
	{
		busy: false,
		description: "Custom maps played on Titan servers.",
		key: "maps",
		local: null,
		name: "Titan Maps",
		remote: remote(
			"maps",
			"Titan Maps",
			"Custom maps played on Titan servers.",
			"2026.10.18-77c2d9b4",
			1.31 * 1024 * MB,
			46
		),
		status: "not_installed",
	},
	{
		busy: false,
		description: "Mann vs. Machine robots, missions and upgrades.",
		key: "mvm",
		local: {
			fileCount: 120,
			installedAt: NOW - 3600 * 5,
			size: 88 * MB,
			treeHash: "mvm-2026.10.19-0c1d2e3f",
			version: "2026.10.19-0c1d2e3f",
		},
		name: "Titan MvM",
		remote: remote(
			"mvm",
			"Titan MvM",
			"Mann vs. Machine robots, missions and upgrades.",
			"2026.10.19-0c1d2e3f",
			88 * MB,
			120
		),
		status: "installed",
	},
];

let custom: CustomEntry[] = [
	{
		chunks: [],
		conflicts: 2,
		contentType: "hud",
		enabled: true,
		fileCount: 412,
		kind: "folder",
		modified: NOW - 86_400 * 30,
		name: "toonhud",
		size: 18 * MB,
	},
	{
		chunks: ["hitsounds_000.vpk"],
		conflicts: 0,
		contentType: "hitsound",
		enabled: true,
		fileCount: 2,
		kind: "vpk",
		modified: NOW - 86_400 * 120,
		name: "hitsounds_dir.vpk",
		size: 0.4 * MB,
	},
	{
		chunks: [],
		conflicts: 2,
		contentType: "skin",
		enabled: true,
		fileCount: 96,
		kind: "folder",
		modified: NOW - 86_400 * 2,
		name: "australium-rocket",
		size: 42 * MB,
	},
	{
		chunks: [],
		conflicts: 0,
		contentType: "config",
		enabled: true,
		fileCount: 7,
		kind: "folder",
		modified: NOW - 3600,
		name: "mastercomfig",
		size: 0.2 * MB,
	},
	{
		chunks: [],
		conflicts: 0,
		contentType: "titan_pack",
		enabled: true,
		fileCount: 812,
		kind: "folder",
		modified: NOW - 86_400 * 9,
		name: "titan-core",
		size: 241 * MB,
	},
	{
		chunks: [],
		conflicts: 0,
		contentType: "hud",
		enabled: false,
		fileCount: 380,
		kind: "folder",
		modified: NOW - 86_400 * 400,
		name: "rayshud",
		size: 12 * MB,
	},
];

// Real payload shape: `alias` is the steam://connect target (often empty),
// the display name is the live `state.hostname`.
const servers: Server[] = [
	[
		"us1",
		"Titan US #1 — MvM",
		"74.91.123.229:27015",
		"North America",
		"us",
		"mvm_coaltown",
		"Coal Town",
		6,
		6,
	],
	[
		"us2",
		"Titan US #2 — Payload",
		"209.58.160.196:27015",
		"North America",
		"us",
		"pl_upward",
		"Upward",
		18,
		24,
	],
	[
		"eu1",
		"Titan EU #1 — MvM",
		"65.108.158.65:27015",
		"Europe",
		"de",
		"mvm_rottenburg",
		"Rottenburg",
		4,
		6,
	],
	[
		"eu2",
		"Titan EU #2 — Chill Zone",
		"116.203.180.109:27015",
		"Europe",
		"de",
		"ctf_2fort",
		"2Fort",
		21,
		32,
	],
	[
		"as1",
		"Titan Asia #1",
		"5.161.106.233:27015",
		"Asia",
		"sg",
		"koth_harvest_final",
		"Harvest",
		0,
		24,
	],
	[
		"br1",
		"Titan BR #1",
		"209.58.177.103:27015",
		"South America",
		"br",
		"",
		"",
		0,
		24,
	],
].map(
	(
		[id, hostname, address, region, countryId, map, mapName, players, slots],
		i
	) => ({
		address: address as string,
		alias: i % 2 === 0 ? `${id}.titan.tf:27015` : "",
		countryId: countryId as string,
		featured: i === 0,
		id: `#${i + 1}`,
		live: Boolean(map),
		region: region as string,
		serverId: id as string,
		state: map
			? {
					bots: 0,
					hostname: hostname as string,
					locked: false,
					map: map as string,
					mapName: mapName as string,
					players: players as number,
					slots: slots as number,
					status: "",
				}
			: null,
		tags: [],
	})
);

let account: Account | null = null;
const mockAccount: Account = {
	balances: { credits: 125_050, gems: 340, luckycoins: 12, tokens: 3 },
	level: 42,
	plus: true,
	unreadNotifications: 3,
	user: {
		id: "u1",
		image: null,
		name: "Heavy Weapons Guy",
		role: "user",
		steamId: "76561198000000000",
	},
};

if (scenarios.has("signed-in") || scenarios.has("account-offline")) {
	account = mockAccount;
}

const TF2_NOT_FOUND =
	"Team Fortress 2 installation not found — set the path in Settings";

/** Mirrors the Rust job registry: one operation per pack at a time. */
const running = new Set<string>();
const cancelled = new Set<string>();
const MAX_CONCURRENCY = 16;
const MAX_LAUNCH_OPTIONS = 512;
const CONTROL_CHARS_RE = /\p{Cc}/u;

/** Same shape as Rust command errors (`{ code, message }`). */
function mockError(code: string, message: string) {
	return Object.assign(new Error(message), { code });
}

/** Runs `work` as the pack's job (BUSY when one is running), like `begin_job`. */
async function withJob<T>(key: string, work: () => Promise<T>): Promise<T> {
	if (running.has(key)) {
		throw mockError(
			"BUSY",
			`an operation on the ${key} pack is already in progress`
		);
	}
	running.add(key);
	cancelled.delete(key);
	try {
		return await work();
	} finally {
		running.delete(key);
		cancelled.delete(key);
	}
}

async function simulateInstall(key: string, mode?: "install" | "repair") {
	const pack = packs.find((p) => p.key === key);
	if (!pack?.remote) {
		throw mockError("NOT_FOUND", "Unknown content pack");
	}
	pack.busy = true;
	let total = pack.remote.totalSize;
	if (mode === "repair") {
		total = 12 * MB;
	} else if (pack.status === "outdated") {
		total = 7 * MB;
	}
	const files =
		mode === "repair" ? 3 : Math.max(1, Math.round(pack.remote.fileCount / 10));
	const base = {
		bytesDone: 0,
		bytesPerSec: 0,
		bytesTotal: 0,
		filesDone: 0,
		filesTotal: 0,
		key,
		message: null,
	};
	emit("content://progress", { ...base, phase: "fetching" });
	await sleep(300);
	emit("content://progress", { ...base, phase: "planning" });
	await sleep(300);
	const steps = 40;
	for (let i = 1; i <= steps; i += 1) {
		if (cancelled.delete(key)) {
			pack.busy = false;
			emit("content://progress", { ...base, phase: "cancelled" });
			throw mockError("CANCELLED", "operation cancelled");
		}
		// biome-ignore lint/performance/noAwaitInLoops: sequential by design
		await sleep(120);
		emit("content://progress", {
			...base,
			bytesDone: Math.round((total * i) / steps),
			bytesPerSec: 24 * MB,
			bytesTotal: total,
			filesDone: Math.round((files * i) / steps),
			filesTotal: files,
			phase: "downloading",
		});
	}
	emit("content://progress", { ...base, phase: "verifying" });
	await sleep(300);
	emit("content://progress", { ...base, phase: "installing" });
	await sleep(200);
	pack.busy = false;
	pack.status = "installed";
	pack.local = {
		fileCount: pack.remote.fileCount,
		installedAt: Math.floor(Date.now() / 1000),
		size: pack.remote.totalSize,
		treeHash: pack.remote.treeHash,
		version: pack.remote.version,
	};
	emit("content://progress", {
		...base,
		bytesDone: total,
		bytesTotal: total,
		phase: "done",
	});
	return {
		downloadedBytes: total,
		downloadedFiles: files,
		key,
		removedFiles: 0,
		reusedFiles: pack.remote.fileCount - files,
		upToDate: false,
		version: pack.remote.version,
	};
}

type Impl = {
	[K in CommandName]: (
		args: Commands[K]["args"]
	) => Commands[K]["result"] | Promise<Commands[K]["result"]>;
};

const updater = createUpdaterMock(scenarios, emit, mockError);
const signedIn = createAccountMock(scenarios, mockError, {
	account: () => account,
	signIn: () => {
		account = mockAccount;
		emit("auth://changed", true);
	},
	signOut: () => {
		account = null;
		emit("auth://changed", false);
	},
});

const impl: Impl = {
	...updater.commands,
	...signedIn.commands,
	app_info: () => ({
		arch: "x86_64",
		logDir: "~/.local/share/tf.titan.desktop/logs",
		platform: "browser",
		updaterConfigured: updater.status().configured,
		version: updater.status().currentVersion,
	}),
	backup_custom_folder: async (args) => {
		for (let i = 0; i <= 10; i += 1) {
			emit("custom://backup", {
				filesDone: i * 50,
				filesTotal: 500,
				restoring: false,
			});
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			await sleep(80);
		}
		return {
			created: Math.floor(Date.now() / 1000),
			name: "custom-backup.zip",
			path:
				args.dest ??
				"~/.local/share/tf.titan.desktop/backups/custom-backup.zip",
			size: 61 * MB,
		};
	},
	cancel_content_operation: ({ key }) => {
		if (!running.has(key)) {
			return false;
		}
		cancelled.add(key);
		return true;
	},
	connect_server: () => null,
	delete_custom_entry: ({ name }) => {
		custom = custom.filter((e) => e.name !== name);
		return null;
	},
	detect_game: () =>
		scenarios.has("no-tf2")
			? {
					candidates: [],
					error: TF2_NOT_FOUND,
					install: null,
					libraries: [],
					platform: "linux",
					steamRoots: [],
				}
			: {
					candidates: [
						"/home/player/.local/share/Steam/steamapps/common/Team Fortress 2",
					],
					error: null,
					install: {
						customDir:
							"/home/player/.local/share/Steam/steamapps/common/Team Fortress 2/tf/custom",
						gameDir:
							"/home/player/.local/share/Steam/steamapps/common/Team Fortress 2",
						patchVersion: "9530000",
						source: settings.tf2Path ? "manual" : "auto",
						tfDir:
							"/home/player/.local/share/Steam/steamapps/common/Team Fortress 2/tf",
					},
					libraries: [
						{ hasTf2: true, path: "/home/player/.local/share/Steam" },
					],
					platform: "linux",
					steamRoots: ["/home/player/.local/share/Steam"],
				},
	get_account: () => {
		if (scenarios.has("account-offline")) {
			throw mockError(
				"NETWORK",
				"network error: error sending request for url (https://hype.titan.tf/api/core/me)"
			);
		}
		return account;
	},
	get_settings: () => settings,
	install_content_pack: ({ key, mode }) => {
		if (scenarios.has("no-tf2")) {
			throw mockError("TF2_NOT_FOUND", TF2_NOT_FOUND);
		}
		return withJob(key, () => simulateInstall(key, mode));
	},
	launch_tf2: () => null,
	list_backups: () => [
		{
			created: NOW - 86_400 * 3,
			name: "custom-1729000000.zip",
			path: "~/backups/custom-1729000000.zip",
			size: 58 * MB,
		},
	],
	list_content_packs: () => ({
		freeSpace: 84 * 1024 * MB,
		offlineReason: null,
		packs: scenarios.has("no-packs") ? [] : packs,
		tf2Found: !scenarios.has("no-tf2"),
	}),
	list_custom_entries: () => {
		if (scenarios.has("no-tf2")) {
			throw mockError("TF2_NOT_FOUND", TF2_NOT_FOUND);
		}
		return {
			conflictCount: 2,
			conflicts: [
				{
					entries: ["toonhud", "australium-rocket"],
					path: "resource/ui/hudplayerhealth.res",
				},
				{
					entries: ["toonhud", "australium-rocket"],
					path: "scripts/hudlayout.res",
				},
			],
			customDir:
				"/home/player/.local/share/Steam/steamapps/common/Team Fortress 2/tf/custom",
			disabledDir:
				"/home/player/.local/share/Steam/steamapps/common/Team Fortress 2/tf/custom_disabled",
			entries: custom,
			totalSize: custom.reduce((s, e) => s + e.size, 0),
		};
	},
	list_servers: () => {
		if (scenarios.has("servers-error")) {
			throw mockError(
				"NETWORK",
				"network error: error sending request for url (https://hype.titan.tf/api/servers)"
			);
		}
		return scenarios.has("no-servers") ? [] : servers;
	},
	open_custom_folder: () => null,
	open_logs_dir: () => null,
	quit_app: () => null,
	report_client_error: () => null,
	restore_custom_backup: () => ({
		files: 500,
		previous: "tf/titan_staging/pre-restore/1729000000",
	}),
	set_custom_entry_enabled: ({ enabled, name }) => {
		custom = custom.map((e) =>
			e.name === name ? { ...e, conflicts: 0, enabled } : e
		);
		return null;
	},
	toggle_favorite: ({ address, name }) => {
		const i = settings.favorites.findIndex((f) => f.address === address);
		if (i >= 0) {
			settings.favorites.splice(i, 1);
		} else {
			settings.favorites.push({ address, name });
		}
		return settings.favorites;
	},
	uninstall_content_pack: ({ key }) => {
		const pack = packs.find((p) => p.key === key);
		if (pack) {
			pack.local = null;
			pack.status = "not_installed";
		}
		return null;
	},
	update_settings: ({ patch }) => {
		// Same validation as `Settings::apply` (siteUrl is not patchable).
		const options = patch.launchOptions;
		if (options !== undefined) {
			if (options.length > MAX_LAUNCH_OPTIONS) {
				throw mockError(
					"INVALID",
					"invalid input: launch options are too long"
				);
			}
			if (CONTROL_CHARS_RE.test(options)) {
				throw mockError(
					"INVALID",
					"invalid input: launch options contain control characters"
				);
			}
			settings.launchOptions = options.trim();
		}
		if (patch.concurrency !== undefined) {
			settings.concurrency = Math.min(
				MAX_CONCURRENCY,
				Math.max(1, Math.round(patch.concurrency))
			);
		}
		if (patch.autoUpdateContent !== undefined) {
			settings.autoUpdateContent = patch.autoUpdateContent;
		}
		if (patch.closeToTray !== undefined) {
			settings.closeToTray = patch.closeToTray;
		}
		if (patch.tf2Path !== undefined) {
			settings.tf2Path = patch.tf2Path;
		}
		return settings;
	},
	validate_tf2_path: ({ path }) => ({
		customDir: `${path}/tf/custom`,
		gameDir: path,
		patchVersion: "9530000",
		source: "manual",
		tfDir: `${path}/tf`,
	}),
	verify_content_pack: ({ key }) =>
		withJob(key, async () => {
			const pack = packs.find((p) => p.key === key);
			const base = {
				bytesDone: 0,
				bytesPerSec: 0,
				bytesTotal: 0,
				filesDone: 0,
				filesTotal: 0,
				key,
				message: null,
			};
			emit("content://progress", { ...base, phase: "fetching" });
			await sleep(200);
			if (!pack?.local) {
				const message = `not found: pack ${key} is not installed`;
				emit("content://progress", { ...base, message, phase: "failed" });
				throw mockError("NOT_FOUND", message);
			}
			const files = pack.local.fileCount;
			for (let i = 1; i <= 10; i += 1) {
				if (cancelled.has(key)) {
					emit("content://progress", { ...base, phase: "cancelled" });
					throw mockError("CANCELLED", "operation cancelled");
				}
				// biome-ignore lint/performance/noAwaitInLoops: sequential by design
				await sleep(60);
				emit("content://progress", {
					...base,
					bytesDone: Math.round((pack.local.size * i) / 10),
					bytesTotal: pack.local.size,
					filesDone: Math.round((files * i) / 10),
					filesTotal: files,
					phase: "verifying",
				});
			}
			emit("content://progress", { ...base, phase: "done" });
			return {
				checked: files,
				corrupted: [],
				extra: [],
				key,
				missing: [],
				ok: true,
			};
		}),
};

/**
 * Like Tauri IPC, results are serialized: the UI (and the query cache) never
 * shares objects with the mock's state, so in-place updates here can't
 * defeat React Query's structural sharing.
 */
export async function mockCall<K extends CommandName>(
	command: K,
	args: Commands[K]["args"]
): Promise<Commands[K]["result"]> {
	await sleep(120);
	const result = await (
		impl[command] as (
			a: Commands[K]["args"]
		) => Commands[K]["result"] | Promise<Commands[K]["result"]>
	)(args);
	return structuredClone(result);
}
