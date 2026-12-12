"use client";

// Every loading state is drawn by Skullet (skullet.lochie.me): it lays the
// real component out unseen and draws a bar for each line of text and a
// block for each picture or control in its place, so nothing moves when the
// content lands. A component drawn from sample data only sets that layout:
// the sample is never shown, and a part inside it asks useIsSample() to skip
// its fetches, renders and pictures.
//
// The engine is a chunk of its own (skullet-engine.tsx), loaded by the first
// skeleton a page draws: a page that draws none never downloads it, and a
// skeleton in the server HTML is already drawn by Skullet's inline script
// before the chunk arrives (the chunk is preloaded and hydrates it after).

import dynamic from "next/dynamic";
import type { ComponentProps, ReactNode } from "react";
import { Suspense, useContext } from "react";
import type { SkeletonBox } from "skullet/react";

import type { LoadingPartProps, SkeletonOfProps } from "./skullet-context";
import { SampleContext, SkulletNonce } from "./skullet-context";

export type { LoadingPartProps, SkeletonOfProps } from "./skullet-context";

/**
 * Spread on an element Skullet should draw as one solid block while it
 * loads, even when it holds children. A spread keeps the linter happy with
 * the library's bare attribute name.
 */
export const SKULLET_BLOCK = { "skullet-block": "" } as const;

/**
 * Skullet's settings for the whole site: the nonce. The theme is a style
 * tag the server writes once (skullet-shell.tsx).
 */
export function SiteSkullet({
	children,
	nonce,
}: {
	children: ReactNode;
	nonce?: string;
}) {
	return <SkulletNonce value={nonce}>{children}</SkulletNonce>;
}

/** True inside a skeleton drawn from sample data: fetch, render and load nothing. */
export function useIsSample(): boolean {
	return useContext(SampleContext);
}

const loadEngine = () => import("./skullet-engine");
const EngineSkeletonOf = dynamic(() =>
	loadEngine().then((m) => m.EngineSkeletonOf)
) as <T>(props: SkeletonOfProps<T>) => ReactNode;
const EngineLoadingPart = dynamic(() =>
	loadEngine().then((m) => m.EngineLoadingPart)
);
const EngineLoadingBox = dynamic(() =>
	loadEngine().then((m) => m.EngineLoadingBox)
);

/** Content, or its unseen layout, until the engine's chunk has loaded. */
function Waiting({
	busy,
	children,
	className,
	label,
}: {
	busy: boolean;
	children: ReactNode;
	className?: string;
	label: string;
}) {
	if (!busy) {
		return <div className={className}>{children}</div>;
	}
	return (
		<div aria-busy className={className}>
			<span className="sr-only">{label}</span>
			<div aria-hidden className="invisible" inert>
				{children}
			</div>
		</div>
	);
}

/**
 * Skullet's skeleton over what `children` draws from `data`; while `data` is
 * empty it is measured from `sample`, which is never shown.
 */
export function SkeletonOf<T>(props: SkeletonOfProps<T>) {
	const { children, className, data, error, label, sample } = props;
	const failed = error !== null && error !== undefined;
	const busy = !failed && (data === null || data === undefined);
	let waiting: ReactNode = error;
	if (!failed) {
		const value = data ?? sample;
		waiting = (
			<SampleContext value={busy}>{children(value, busy)}</SampleContext>
		);
	}
	return (
		<Suspense
			fallback={
				<Waiting busy={busy} className={className} label={label}>
					{waiting}
				</Waiting>
			}
		>
			<EngineSkeletonOf {...props} />
		</Suspense>
	);
}

/**
 * One part whose own content is still coming (a picture being drawn, icons
 * being read): Skullet's skeleton over it while `loading`. Inside a sample it
 * is the part itself, which the outer skeleton already measures.
 */
export function LoadingPart(props: LoadingPartProps) {
	const sample = useIsSample();
	if (sample) {
		return <div className={props.className}>{props.children}</div>;
	}
	return (
		<Suspense
			fallback={
				<Waiting
					busy={props.loading}
					className={props.className}
					label={props.label}
				>
					{props.children}
				</Waiting>
			}
		>
			<EngineLoadingPart {...props} />
		</Suspense>
	);
}

/**
 * Skullet's shimmer as a box of its own (its SkeletonBox): over a stage or
 * a picture still being drawn. Empty until the engine's chunk has loaded.
 */
export function LoadingBox(props: ComponentProps<typeof SkeletonBox>) {
	return (
		<Suspense
			fallback={<span className={props.className} style={props.style} />}
		>
			<EngineLoadingBox {...props} />
		</Suspense>
	);
}
