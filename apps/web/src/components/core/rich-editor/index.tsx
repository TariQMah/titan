"use client";

import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";
import { useCallback, useState } from "react";

import { proseClassName } from "@/components/site/prose-class";

import type { RichEditorHandle, RichEditorProps } from "./types";

export type { RichEditorHandle, RichEditorProps } from "./types";

// The editor is a large piece of code that only a composer needs, so it
// loads on its own, after the page.
const Editor = dynamic(
	() => import("./rich-editor").then((module) => module.RichEditor),
	{ ssr: false }
);

/**
 * The rich text box of the composers. Until its code has loaded, the draft
 * (or the prompt) stands in its place at the same size, so nothing jumps.
 */
export function RichEditor({
	className,
	typography,
	onReady,
	...props
}: RichEditorProps) {
	const [ready, setReady] = useState(false);
	const handleReady = useCallback(
		(handle: RichEditorHandle) => {
			setReady(true);
			onReady?.(handle);
		},
		[onReady]
	);
	return (
		<>
			{ready ? null : (
				<div
					aria-hidden="true"
					className={cn(
						typography ?? proseClassName("sm"),
						"whitespace-pre-wrap",
						!props.value && "text-muted-foreground",
						className
					)}
					data-slot="rich-editor-loading"
				>
					{props.value || props.placeholder || " "}
				</div>
			)}
			<Editor
				{...props}
				className={className}
				onReady={handleReady}
				typography={typography}
			/>
		</>
	);
}
