"use client";

// Skullet's engine (the `skullet/react` components), loaded by the first
// skeleton a page draws (skullet.tsx). Each outermost skeleton has its own
// SkulletProvider for the nonce; skeletons inside it share that one. The
// theme is not set here: the server writes it once (skullet-shell.tsx).

import type { ReactNode } from "react";
import { createContext, useContext } from "react";
import { Skeleton, SkeletonBox, SkulletProvider } from "skullet/react";

import type { LoadingPartProps, SkeletonOfProps } from "./skullet-context";
import { SampleContext, SkulletNonce } from "./skullet-context";

const Provided = createContext(false);

/** The provider once per tree of skeletons. */
function Engine({ children }: { children: ReactNode }) {
	const nonce = useContext(SkulletNonce);
	if (useContext(Provided)) {
		return children;
	}
	return (
		<SkulletProvider nonce={nonce}>
			<Provided value>{children}</Provided>
		</SkulletProvider>
	);
}

export function EngineSkeletonOf<T>({
	children,
	className,
	data,
	error,
	label,
	sample,
}: SkeletonOfProps<T>) {
	return (
		<Engine>
			<Skeleton
				className={className}
				data={data}
				error={error}
				label={label}
				sample={sample}
			>
				{(value) => (
					<SampleContext value={value === sample}>
						{children(value, value === sample)}
					</SampleContext>
				)}
			</Skeleton>
		</Engine>
	);
}

/** A shimmer box needs no provider: its style tag takes no nonce (style-src allows inline). */
export const EngineLoadingBox = SkeletonBox;

export function EngineLoadingPart({
	children,
	className,
	id,
	label,
	loading,
}: LoadingPartProps) {
	return (
		<Engine>
			<Skeleton className={className} id={id} label={label} loading={loading}>
				{children}
			</Skeleton>
		</Engine>
	);
}
