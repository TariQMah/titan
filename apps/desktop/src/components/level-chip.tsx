import { fullNumber } from "@hype/contracts/number-format";
import { cn } from "cn";
import { useId } from "react";

// The website's chat level chip (apps/web/src/components/progression/
// level-badge.tsx, LevelChip with the career badge): a 16 px career badge with
// the level beside it. At that size the badge carries no number, so only the
// shield or medal art is drawn here; colours and shapes are the website's.

const VIEW_BOX = "-8 -6 64 62";
const NUMERALS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"] as const;
const GRADES = [
	"Civilian",
	"Freelance",
	"Mercenary",
	"Commando",
	"Assassin",
	"Elite",
] as const;
const METALS = ["Bronze", "Silver", "Gold", "Platinum", "Diamond"] as const;

const GRADE_COLORS: [string, string][] = [
	["oklch(0.7 0.04 250)", "oklch(0.44 0.05 255)"],
	["oklch(0.76 0.11 192)", "oklch(0.47 0.09 205)"],
	["oklch(0.68 0.16 252)", "oklch(0.42 0.16 262)"],
	["oklch(0.66 0.2 296)", "oklch(0.4 0.18 292)"],
	["oklch(0.68 0.23 340)", "oklch(0.42 0.18 345)"],
	["oklch(0.74 0.19 48)", "oklch(0.5 0.19 30)"],
];
const METAL_COLORS: [string, string, string][] = [
	["oklch(0.72 0.12 58)", "oklch(0.45 0.09 45)", "oklch(0.88 0.08 70)"],
	["oklch(0.88 0.01 250)", "oklch(0.58 0.02 250)", "oklch(0.98 0 0)"],
	["oklch(0.88 0.15 90)", "oklch(0.6 0.13 70)", "oklch(0.97 0.08 100)"],
	["oklch(0.9 0.04 195)", "oklch(0.6 0.06 215)", "oklch(0.98 0.03 190)"],
	["oklch(0.92 0.07 225)", "oklch(0.62 0.14 255)", "oklch(0.99 0.02 220)"],
];
const SPECTRUM = [
	"oklch(0.831 0.139 72)",
	"oklch(0.699 0.226 351.9)",
	"oklch(0.674 0.289 320.6)",
	"oklch(0.649 0.189 276)",
	"oklch(0.878 0.138 202.9)",
	"oklch(0.896 0.184 152.9)",
	"oklch(0.938 0.2 122.8)",
];

const SHIELD =
	"M24 2L44 10.5V27C44 38.5 35.5 45.5 24 50C12.5 45.5 4 38.5 4 27V10.5Z";
const FEATHER = "M0 0C-6-1-11-5-13-11C-8-9-3-5 0 0Z";
const CROWN = "M16 3L18-4L21.5 1L24-5L26.5 1L30-4L32 3Z";
const TAILS =
	"M14 40L9 55L14.5 52L18 56L22 43ZM34 40L39 55L33.5 52L30 56L26 43Z";
const FEATHER_ANGLES = [-9, 8, 25, 42];

type CareerRank =
	| { kind: "grade"; grade: number; tier: number }
	| { kind: "prestige"; metal: number; stars: number; top: boolean };

const PRESTIGE_FROM = 1201;
const PRESTIGE_STEPS = 25;

/** The career badge of a level (the website's level-badge-model.ts). */
function careerRank(n: number): CareerRank {
	if (n >= PRESTIGE_FROM) {
		const step = Math.min(
			PRESTIGE_STEPS - 1,
			Math.floor((n - PRESTIGE_FROM) / 100)
		);
		return {
			kind: "prestige",
			metal: Math.floor(step / 5),
			stars: (step % 5) + 1,
			top: step === PRESTIGE_STEPS - 1,
		};
	}
	if (n <= 150) {
		return { grade: Math.floor((n - 1) / 25), kind: "grade", tier: 1 };
	}
	return {
		grade: Math.floor(((n - 151) % 150) / 25),
		kind: "grade",
		tier: 2 + Math.floor((n - 151) / 150),
	};
}

function rankName(rank: CareerRank): string {
	if (rank.kind === "prestige") {
		return `${METALS[rank.metal]} ${"★".repeat(rank.stars)}`;
	}
	return `${GRADES[rank.grade]} ${NUMERALS[rank.tier - 1]}`;
}

function polygon(
	points: number,
	outer: number,
	inner: number,
	cx = 24,
	cy = 26
) {
	const out: string[] = [];
	for (let i = 0; i < points * 2; i += 1) {
		const r = i % 2 === 0 ? outer : inner;
		const a = (Math.PI * i) / points - Math.PI / 2;
		out.push(
			`${i === 0 ? "M" : "L"}${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`
		);
	}
	return `${out.join("")}Z`;
}
const ROSETTE = polygon(16, 25, 21.5);

function Shield({
	id,
	rank,
}: {
	id: string;
	rank: Extract<CareerRank, { kind: "grade" }>;
}) {
	const [light, dark] = GRADE_COLORS[rank.grade] ?? GRADE_COLORS[0] ?? ["", ""];
	const wings = Math.ceil((rank.tier - 1) / 2);
	const feathers = FEATHER_ANGLES.slice(0, wings).map((angle) => (
		<path
			d={FEATHER}
			fill={angle % 2 === 0 ? light : dark}
			key={angle}
			transform={`translate(6 30) rotate(${angle})`}
		/>
	));
	return (
		<>
			<defs>
				<linearGradient id={`${id}-g`} x1="0" x2="0" y1="0" y2="1">
					<stop offset="0" stopColor={light} />
					<stop offset="1" stopColor={dark} />
				</linearGradient>
			</defs>
			{wings > 0 ? (
				<>
					<g>{feathers}</g>
					<g transform="translate(48 0) scale(-1 1)">{feathers}</g>
				</>
			) : null}
			<path d={SHIELD} fill={`url(#${id}-g)`} />
			<path
				d={SHIELD}
				fill="none"
				stroke="white"
				strokeOpacity={0.35}
				strokeWidth={1.4}
				transform="translate(24 27) scale(.82) translate(-24 -27)"
			/>
			<path
				d="M8 12.5L24 5.5L40 12.5V18C31 14 17 14 8 18Z"
				fill="white"
				opacity={0.16}
			/>
			{rank.tier === 8 ? (
				<path
					d={CROWN}
					fill="oklch(0.88 0.15 90)"
					stroke={dark}
					strokeWidth={0.8}
				/>
			) : null}
		</>
	);
}

function Medal({
	id,
	rank,
}: {
	id: string;
	rank: Extract<CareerRank, { kind: "prestige" }>;
}) {
	const [light, dark, shine] = METAL_COLORS[rank.metal] ??
		METAL_COLORS[0] ?? ["", "", ""];
	const left = 24 - ((rank.stars - 1) * 5.4) / 2;
	const stars = Array.from({ length: rank.stars }, (_, i) =>
		polygon(5, 2.6, 2.6 * 0.45, left + i * 5.4, 26)
	).join("");
	return (
		<>
			<defs>
				<linearGradient id={`${id}-m`} x1="0" x2="1" y1="0" y2="1">
					{rank.top ? (
						SPECTRUM.map((color, i) => (
							<stop
								key={color}
								offset={i / (SPECTRUM.length - 1)}
								stopColor={color}
							/>
						))
					) : (
						<>
							<stop offset="0" stopColor={shine} />
							<stop offset=".45" stopColor={light} />
							<stop offset="1" stopColor={dark} />
						</>
					)}
				</linearGradient>
				<radialGradient cx=".5" cy=".35" id={`${id}-d`} r=".75">
					<stop offset="0" stopColor={light} />
					<stop offset="1" stopColor={dark} />
				</radialGradient>
			</defs>
			<path d={TAILS} fill={dark} />
			<path d={ROSETTE} fill={`url(#${id}-m)`} />
			<circle cx={24} cy={26} fill={`url(#${id}-d)`} r={17} />
			<circle
				cx={24}
				cy={26}
				fill="none"
				r={15}
				stroke="white"
				strokeOpacity={0.4}
				strokeWidth={1}
			/>
			<path d={stars} fill={rank.metal === 4 ? "white" : shine} />
		</>
	);
}

/** A small career badge with the level beside it, for chat rows. */
export function LevelChip({
	className,
	level,
}: {
	className?: string;
	level: number;
}) {
	const id = `lc${useId().replace(/[^a-zA-Z0-9]/gu, "")}`;
	const n = Number.isFinite(level) ? Math.max(1, Math.floor(level)) : 1;
	const rank = careerRank(n);
	const label = `Level ${fullNumber(n)}, ${rankName(rank)}`;
	return (
		<span
			className={cn(
				"text-muted-foreground inline-flex items-center gap-1 text-xs leading-none font-semibold tabular-nums",
				className
			)}
		>
			<svg
				aria-label={label}
				className="inline-block shrink-0 overflow-visible drop-shadow-[0_1px_1px_rgb(0_0_0/0.25)]"
				height={16}
				role="img"
				viewBox={VIEW_BOX}
				width={(16 * 64) / 62}
				xmlns="http://www.w3.org/2000/svg"
			>
				<title>{label}</title>
				{rank.kind === "prestige" ? (
					<Medal id={id} rank={rank} />
				) : (
					<Shield id={id} rank={rank} />
				)}
			</svg>
			<span aria-hidden="true">{fullNumber(n)}</span>
		</span>
	);
}
