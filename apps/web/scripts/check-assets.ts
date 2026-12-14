// Requests every TF2 asset file the site can ask for on an origin and expects
// 200 with the right content type. The list is what the code names
// (src/lib/asset-names.ts) plus everything the indexes it reads name, read
// from the same origin: the item catalogs (models, second models, style
// models, icons), the BLU skin index (textures), the maps index (GLBs, skies,
// baked light), the test conversion's effects (their sprite sheets) and each
// tf2 conversion manifest the site can load (models and effects).
//
//   bun apps/web/scripts/check-assets.ts [origin] [--out report.json]
//     [--concurrency 24] [--rate 5] [--only /assets/tf2/spike/]
//
// The origin defaults to https://titan.tf. Every request, index reads
// included, starts at most `--rate` a second (default 5, the pace AGENTS.md
// allows against the live site; raise it only for your own dev origin).
// `--only` keeps the files whose path starts with that prefix. Exits 1 when a
// file fails.
import { writeFileSync } from "node:fs";
import type { ClassCatalog, MapsIndex } from "@hype/tf-stage";
import {
	catalogFiles,
	catalogUrl,
	DEFAULT_ASSET_BASE,
	mapFiles,
	mapsIndexUrl,
	SKIN_TEAMS,
	skinFiles,
	skinIndexUrl,
	TF_CLASSES,
} from "@hype/tf-stage";
import type { CheckResult } from "../src/lib/asset-check";
import { assetChecks, checkFiles, rateLimited } from "../src/lib/asset-check";
import { namedAssets } from "../src/lib/asset-names";

const args = process.argv.slice(2);
const flag = (name: string) => {
	const at = args.indexOf(name);
	return at === -1 ? undefined : args.splice(at, 2)[1];
};
const out = flag("--out");
const concurrency = Number(flag("--concurrency") ?? 24);
const only = flag("--only") ?? "/";
const limitedFetch = rateLimited(fetch, Number(flag("--rate") ?? 5));
const TRAILING_SLASHES = /\/+$/u;
const EFFECT_FILE = /\/fx\/\d+\.json$/u;
const origin = (args[0] ?? "https://titan.tf").replace(TRAILING_SLASHES, "");

/** The tf2 conversions whose manifest the site can load (render-params.ts). */
const TF2_MANIFESTS = ["/assets/tf2/real/manifest.json"];

const getJson = async <T>(path: string): Promise<T | null> => {
	const answer = await limitedFetch(`${origin}${path}`);
	return answer.ok ? ((await answer.json()) as T) : null;
};

interface Tf2Manifest {
	classes: Record<string, { model: string }>;
	effects?: Record<string, unknown>;
	items: Record<string, { models: Record<string, string> }>;
}

interface Effect {
	materials: Record<string, { png: string }>;
}

/** A tf2 conversion's models and effect files, from its manifest. */
function tf2Files(manifestPath: string, manifest: Tf2Manifest): string[] {
	const base = manifestPath.slice(0, manifestPath.lastIndexOf("/") + 1);
	return [
		...Object.values(manifest.classes).map((c) => `${base}${c.model}`),
		...Object.values(manifest.items).flatMap((item) =>
			Object.values(item.models).map((model) => `${base}${model}`)
		),
		...Object.keys(manifest.effects ?? {}).map((id) => `${base}fx/${id}.json`),
	];
}

/** The sprite sheets of every effect file in `paths`. */
async function effectSheets(paths: string[]): Promise<string[]> {
	const effects = paths.filter((file) => EFFECT_FILE.test(file));
	const sheets = await Promise.all(
		effects.map(async (file) => {
			const effect = await getJson<Effect>(file);
			const base = file.slice(0, file.lastIndexOf("fx/"));
			return Object.values(effect?.materials ?? {}).map(
				(m) => `${base}${m.png}`
			);
		})
	);
	return sheets.flat();
}

/** Everything an index on the origin names, beside the files the code names. */
async function everyFile(): Promise<string[]> {
	const base = DEFAULT_ASSET_BASE;
	const [catalogs, skins, maps, tf2] = await Promise.all([
		Promise.all(
			TF_CLASSES.map((cls) => getJson<ClassCatalog>(catalogUrl(base, cls)))
		),
		Promise.all(
			SKIN_TEAMS.map((team) =>
				getJson<Parameters<typeof skinFiles>[1]>(skinIndexUrl(base, team))
			)
		),
		getJson<MapsIndex>(mapsIndexUrl(base)),
		Promise.all(
			TF2_MANIFESTS.map(async (path) => {
				const manifest = await getJson<Tf2Manifest>(path);
				return manifest ? tf2Files(path, manifest) : [];
			})
		),
	]);
	const files = new Set([
		...namedAssets().files,
		...catalogs.flatMap((catalog) =>
			catalog ? catalogFiles(base, catalog) : []
		),
		...skins.flatMap((index) => (index ? skinFiles(base, index) : [])),
		...(maps ? mapFiles(base, maps) : []),
		...tf2.flat(),
	]);
	for (const sheet of await effectSheets([...files])) {
		files.add(sheet);
	}
	return [...files].sort();
}

const files = (await everyFile()).filter((file) => file.startsWith(only));
console.log(`${files.length} files to check on ${origin}`);
const results: CheckResult[] = await checkFiles(
	origin,
	files,
	concurrency,
	limitedFetch
);
const summary = assetChecks(results);
for (const [kind, count] of Object.entries(summary.byKind)) {
	console.log(`  ${kind}: ${count.ok} ok, ${count.failed} failed`);
}
for (const failure of summary.failures) {
	console.log(
		`FAIL ${failure.status} ${failure.type || "(no type)"} ${origin}${failure.path}`
	);
}
console.log(
	`${summary.ok} ok, ${summary.failures.length} failed of ${results.length}`
);
if (out) {
	writeFileSync(
		out,
		`${JSON.stringify({ checkedAt: new Date().toISOString(), origin, ...summary }, null, "\t")}\n`
	);
}
process.exit(summary.failures.length > 0 ? 1 : 0);
