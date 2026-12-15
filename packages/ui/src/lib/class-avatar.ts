/**
 * Placeholder avatars: a player with no picture gets a two-tone silhouette of
 * one of the nine TF2 classes on a TF2 paint colour. Both are picked from the
 * player's name, so the same player looks the same everywhere.
 *
 * The silhouettes live in `apps/web/public/avatars/class/<class>.svg`, traced from the
 * class portraits on the Official TF2 Wiki.
 */
export const TF_CLASSES = [
	"scout",
	"soldier",
	"pyro",
	"demoman",
	"heavy",
	"engineer",
	"medic",
	"sniper",
	"spy",
] as const;

export type TfClass = (typeof TF_CLASSES)[number];

/** True for the nine class names ("soldier"), as the game servers send them. */
export const isTfClass = (value: unknown): value is TfClass =>
	typeof value === "string" &&
	(TF_CLASSES as readonly string[]).includes(value);

export interface PaintTones {
	/** The paint colour itself. */
	base: string;
	/** Darker rim of the backdrop. */
	edge: string;
	/** Lighter spot behind the head. */
	glow: string;
	/** Shadow side of the figure. */
	ink: string;
	/** Lit side of the figure. */
	lit: string;
}

/** TF2 paint can colours, with the tones the avatar is drawn in. */
export const CLASS_PAINTS: readonly PaintTones[] = [
	// Team Spirit (RED)
	{
		base: "#b8383b",
		edge: "#8c2d2e",
		glow: "#cd706a",
		ink: "#3a1916",
		lit: "#5f2221",
	},
	// Team Spirit (BLU)
	{
		base: "#5885a2",
		edge: "#476578",
		glow: "#8aa6b2",
		ink: "#252a2c",
		lit: "#34454f",
	},
	// Australium Gold
	{
		base: "#e7b53b",
		edge: "#ae872e",
		glow: "#eec86a",
		ink: "#453416",
		lit: "#755a21",
	},
	// Mann Co. Orange
	{
		base: "#cf7336",
		edge: "#9c582a",
		glow: "#dd9966",
		ink: "#3f2614",
		lit: "#6a3d1e",
	},
	// Indubitably Green
	{
		base: "#729e42",
		edge: "#597733",
		glow: "#9cb86e",
		ink: "#2b2f17",
		lit: "#405024",
	},
	// A Deep Commitment to Purple
	{
		base: "#7d4071",
		edge: "#613355",
		glow: "#a4768f",
		ink: "#2d1b21",
		lit: "#452639",
	},
	// Peculiarly Drab Tincture
	{
		base: "#c5af91",
		edge: "#95836c",
		glow: "#d6c3a6",
		ink: "#3d3328",
		lit: "#655847",
	},
	// Muskelmannbraun
	{
		base: "#a57545",
		edge: "#7e5935",
		glow: "#c09b71",
		ink: "#362618",
		lit: "#573d25",
	},
];

/** Largest prime below 2^32, so the running value stays a safe integer. */
const HASH_MODULUS = 4_294_967_291;
const HASH_FACTOR = 131;

function hash(text: string): number {
	let h = 7;
	for (const char of text) {
		h = (h * HASH_FACTOR + (char.codePointAt(0) ?? 0)) % HASH_MODULUS;
	}
	return h;
}

/** The class and paint a player's placeholder avatar is drawn with. */
export function classAvatar(seed: string | null | undefined): {
	tfClass: TfClass;
	tones: PaintTones;
} {
	const h = hash((seed ?? "").trim().toLowerCase());
	return {
		tfClass: TF_CLASSES[h % TF_CLASSES.length] as TfClass,
		tones: CLASS_PAINTS[
			Math.floor(h / TF_CLASSES.length) % CLASS_PAINTS.length
		] as PaintTones,
	};
}
