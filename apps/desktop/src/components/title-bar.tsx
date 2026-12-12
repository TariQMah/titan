// The window caption the UI draws itself where the platform can't tint its
// own (Windows 10, `window_chrome` = "custom"): a drag strip in the frame
// colour with Windows-style 46×32 minimise / maximise / close buttons, like
// Orchard's caption. Double-clicking the strip maximises (Tauri's drag
// region handles it).
import type { Window as AppWindow } from "@tauri-apps/api/window";
import { useEffect, useState } from "react";

import { isTauri } from "../lib/tauri";

async function appWindow(): Promise<AppWindow | null> {
	if (!isTauri()) {
		return null;
	}
	const { getCurrentWindow } = await import("@tauri-apps/api/window");
	return getCurrentWindow();
}

/** Window state for the buttons: maximised (restore glyph) and focused. */
function useWindowState() {
	const [maximized, setMaximized] = useState(false);
	const [focused, setFocused] = useState(true);
	useEffect(() => {
		let disposed = false;
		const cleanups: (() => void)[] = [];
		appWindow().then(async (win) => {
			if (!win || disposed) {
				return;
			}
			const sync = async () => setMaximized(await win.isMaximized());
			await sync();
			setFocused(await win.isFocused());
			const offResize = await win.onResized(sync);
			const offFocus = await win.onFocusChanged(({ payload }) =>
				setFocused(payload)
			);
			if (disposed) {
				offResize();
				offFocus();
				return;
			}
			cleanups.push(offResize, offFocus);
		});
		return () => {
			disposed = true;
			for (const off of cleanups) {
				off();
			}
		};
	}, []);
	return { focused, maximized, setMaximized };
}

const GLYPH = {
	className: "size-2.5",
	fill: "none",
	shapeRendering: "crispEdges",
	stroke: "currentColor",
	strokeWidth: 1,
	viewBox: "0 0 10 10",
} as const;

export function TitleBar() {
	const { focused, maximized, setMaximized } = useWindowState();
	const run = (action: (win: AppWindow) => Promise<void>) => {
		appWindow().then((win) => (win ? action(win) : undefined));
	};
	return (
		<div
			className="flex h-8 shrink-0 items-stretch"
			data-tauri-drag-region
			data-window-focused={focused}
		>
			<div className="flex-1" data-tauri-drag-region />
			<button
				aria-label="Minimise"
				className="ln-caption-btn"
				onClick={() => run((win) => win.minimize())}
				type="button"
			>
				<svg aria-hidden {...GLYPH}>
					<path d="M0 5.5h10" />
				</svg>
			</button>
			<button
				aria-label={maximized ? "Restore" : "Maximise"}
				className="ln-caption-btn"
				onClick={() =>
					isTauri()
						? run((win) => win.toggleMaximize())
						: setMaximized((value) => !value)
				}
				type="button"
			>
				{maximized ? (
					<svg aria-hidden {...GLYPH}>
						<path d="M2.5 2.5V.5h7v7h-2" />
						<rect height="7" width="7" x=".5" y="2.5" />
					</svg>
				) : (
					<svg aria-hidden {...GLYPH}>
						<rect height="9" width="9" x=".5" y=".5" />
					</svg>
				)}
			</button>
			<button
				aria-label="Close"
				className="ln-caption-btn ln-caption-close"
				onClick={() => run((win) => win.close())}
				type="button"
			>
				<svg aria-hidden {...GLYPH}>
					<path d="M.5.5l9 9M9.5.5l-9 9" shapeRendering="geometricPrecision" />
				</svg>
			</button>
		</div>
	);
}
