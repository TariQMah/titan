// Parts every card shares: the black page, the card surface and the header
// with the Titan mark and wordmark.

import type { LeaderboardRow, PlayerCard } from "../backend";
import type { Board } from "../definitions";
import type { CardNode, Child } from "./h";
import { h, img } from "./h";
import { COLORS, FONT, markSvg, svgDataUri, WORDMARK } from "./theme";

/** Card width in CSS pixels; the PNG is drawn at SCALE times this. */
export const CARD_WIDTH = 800;
export const SCALE = 2;
const PAGE_PAD = 20;

/** What a card shows. Only real data from the backend goes in here. */
export type CardSpec =
	| {
			kind: "rank";
			player: PlayerCard;
			/** Host of the website, shown in the header (e.g. titan.tf). */
			site: string;
	  }
	| {
			board: Board;
			kind: "leaderboard";
			rows: LeaderboardRow[];
			site: string;
	  };

/** Pictures a card needs, already loaded (render.ts). Null: not available. */
export interface CardAssets {
	/** The player's avatar as a data URI. */
	avatar: string | null;
	/** A flag as a data URI, by lower-case country code. */
	flag: (code: string) => string | null;
}

const MARK = svgDataUri(markSvg(COLORS.foreground));

/** The black page with the card surface on it. */
export function page(height: number, ...children: Child[]): CardNode {
	return h(
		{
			backgroundColor: COLORS.background,
			boxSizing: "border-box",
			fontFamily: FONT.text,
			height,
			padding: PAGE_PAD,
			width: CARD_WIDTH,
		},
		h(
			{
				backgroundColor: COLORS.card,
				border: `1px solid ${COLORS.border}`,
				borderRadius: 28,
				boxSizing: "border-box",
				color: COLORS.foreground,
				flexDirection: "column",
				flexGrow: 1,
				minWidth: 0,
				overflow: "hidden",
				padding: "26px 30px",
			},
			...children
		)
	);
}

/** Mark and wordmark on the left, `right` (a label or the site) on the right. */
export function header(right: Child): CardNode {
	return h(
		{ alignItems: "center", justifyContent: "space-between", width: "100%" },
		h(
			{ alignItems: "center", gap: 12 },
			img(MARK, 22, 30),
			h(
				{
					color: COLORS.foreground,
					fontFamily: FONT.display,
					fontSize: 18,
					fontWeight: 800,
					letterSpacing: 1,
					textTransform: "uppercase",
				},
				WORDMARK
			)
		),
		right
	);
}

/** Small muted capitals: labels over figures, column heads, the site. */
export function label(
	text: string,
	style: Record<string, string | number> = {}
) {
	return h(
		{
			color: COLORS.mutedForeground,
			fontSize: 13,
			fontWeight: 700,
			letterSpacing: 1.4,
			textTransform: "uppercase",
			...style,
		},
		text
	);
}

/** A flag the size of a line of text, or nothing when there is none. */
export function flagImage(
	assets: CardAssets,
	code: string | null,
	width: number
): CardNode | null {
	const src = code ? assets.flag(code) : null;
	return src
		? img(src, width, Math.round((width * 2) / 3), {
				borderRadius: 4,
				objectFit: "cover",
			})
		: null;
}
