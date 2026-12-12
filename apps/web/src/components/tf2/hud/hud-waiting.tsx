"use client";

// What the HUD builder shows while it is still coming, drawn by Skullet: the
// screen tabs, the board and its tools, and the builder's steps are laid
// out unseen in their real places and shown as their skeleton, so the page
// never sits blank and nothing jumps when the builder lands.

import { LoadingPart, SKULLET_BLOCK } from "@/components/site/skullet";

import { BUILDER_STEPS } from "./steps";

/** Rows in each step, as many as the step shows on a desktop. */
const ROWS = [3, 6, 4, 2];

export function HudWaiting() {
	return (
		<LoadingPart label="Loading the HUD builder" loading>
			<BuilderFrame />
		</LoadingPart>
	);
}

/** The builder's frame with blocks where its parts go. */
function BuilderFrame() {
	return (
		<div className="grid gap-5 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
			<div className="min-w-0 space-y-3">
				<div className="flex gap-1.5 overflow-hidden">
					{Array.from({ length: 9 }, (_, tab) => (
						<div
							className="h-9 w-20 shrink-0 rounded-lg"
							{...SKULLET_BLOCK}
							// biome-ignore lint/suspicious/noArrayIndexKey: fixed tabs, never reordered
							key={tab}
						/>
					))}
				</div>
				<div className="aspect-video rounded-2xl" {...SKULLET_BLOCK} />
				<div className="h-10 rounded-xl" {...SKULLET_BLOCK} />
			</div>
			<div className="min-w-0 space-y-3">
				{BUILDER_STEPS.map((step, index) => (
					<section className="bg-muted/50 rounded-2xl p-3 sm:p-4" key={step}>
						<h2 className="font-display flex items-center gap-2.5 text-lg leading-none font-extrabold uppercase">
							<span className="size-7 rounded-full" {...SKULLET_BLOCK} />
							{`${index + 1} ${step}`}
						</h2>
						<div className="mt-3 space-y-1.5">
							{Array.from({ length: ROWS[index] ?? 2 }, (_, row) => (
								<div
									className="h-9 rounded-lg"
									{...SKULLET_BLOCK}
									// biome-ignore lint/suspicious/noArrayIndexKey: fixed rows, never reordered
									key={row}
								/>
							))}
						</div>
					</section>
				))}
			</div>
		</div>
	);
}
