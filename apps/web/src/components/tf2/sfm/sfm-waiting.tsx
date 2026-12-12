"use client";

// What Easy SFM shows while it is still coming, all drawn by Skullet. While
// the screen's own code loads, the stage and the call sheet's four steps are
// laid out unseen in their real places and shown as their skeleton, so the
// page never sits blank and nothing jumps when the screen lands. While the
// stage builds a scene, a shimmer runs over it with how far the map is.

import type { CSSProperties } from "react";
import {
	LoadingBox,
	LoadingPart,
	SKULLET_BLOCK,
} from "@/components/site/skullet";

const STEPS = ["Set", "Cast", "Moment", "Look"];

/** Tiles in each step, as many as the step's choices take on a desktop. */
const TILES: Readonly<Record<string, number>> = {
	Cast: 9,
	Look: 4,
	Moment: 8,
	Set: 6,
};

export function SfmWaiting() {
	return (
		<LoadingPart label="Setting the stage" loading>
			<div className="grid gap-5 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
				<div className="min-w-0 space-y-3">
					<div className="aspect-video rounded-2xl" {...SKULLET_BLOCK} />
					<div className="h-12 rounded-xl" {...SKULLET_BLOCK} />
				</div>
				<div className="min-w-0 space-y-3">
					{STEPS.map((step, index) => (
						<section className="bg-muted/50 rounded-2xl p-3 sm:p-4" key={step}>
							<h2 className="font-display flex items-center gap-2.5 text-lg leading-none font-extrabold uppercase">
								<span className="size-7 rounded-full" {...SKULLET_BLOCK} />
								{`${index + 1} ${step}`}
							</h2>
							<div className="mt-3 grid grid-cols-3 gap-1.5">
								{Array.from({ length: TILES[step] ?? 3 }, (_, tile) => (
									<div
										className="h-9 rounded-lg"
										{...SKULLET_BLOCK}
										// biome-ignore lint/suspicious/noArrayIndexKey: fixed tiles, never reordered
										key={tile}
									/>
								))}
							</div>
						</section>
					))}
				</div>
			</div>
		</LoadingPart>
	);
}

/** Skullet's shimmer in the set's own light, so the stage keeps its colour. */
const SHIMMER = {
	"--skullet-base": "rgb(255 255 255 / 0.1)",
	"--skullet-highlight": "rgb(255 255 255 / 0.22)",
} as CSSProperties;

/** Over the stage while it builds a scene that takes a while. */
export function SfmStageWait({ line }: { line: string }) {
	return (
		<>
			<LoadingBox
				className="pointer-events-none absolute inset-0"
				height="100%"
				radius={0}
				style={SHIMMER}
				width="100%"
			/>
			<span
				className="absolute bottom-3 left-3 rounded-lg bg-black/55 px-2.5 py-1.5 text-sm font-medium text-white tabular-nums"
				role="status"
			>
				{line}
			</span>
		</>
	);
}
