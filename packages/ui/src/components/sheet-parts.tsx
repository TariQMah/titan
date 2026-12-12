import { cn } from "cn";
import type { ReactNode } from "react";

/*
 * The inside of a BottomSheet (bottom-sheet.tsx): the list that scrolls and
 * the pinned footer. Plain markup in a module of its own, so a component that
 * lays itself out for the sheet does not ship the sheet (gestures, dialog).
 */

/**
 * No divider lines in the sheet: the list fades out at both edges instead
 * (Shared/design/feed-sheet-spec-1211.md, the same on Update Night).
 */
const EDGE_FADE =
	"linear-gradient(to bottom, transparent, #000 16px, #000 calc(100% - 16px), transparent)";

/** The part of the sheet that scrolls. */
export function SheetBody({
	children,
	className,
}: {
	children: ReactNode;
	className?: string;
}) {
	return (
		<div
			className={cn(
				"min-h-0 flex-1 overflow-y-auto overscroll-contain",
				className
			)}
			data-sheet-body=""
			style={{ maskImage: EDGE_FADE, WebkitMaskImage: EDGE_FADE }}
		>
			{children}
		</div>
	);
}

/** Pinned under the body, on top of the keyboard while it is up. */
export function SheetFooter({
	children,
	className,
}: {
	children: ReactNode;
	className?: string;
}) {
	return (
		<div
			className={cn("sheet-footer shrink-0 bg-popover px-3 pt-1.5", className)}
			data-sheet-footer=""
		>
			{children}
		</div>
	);
}
