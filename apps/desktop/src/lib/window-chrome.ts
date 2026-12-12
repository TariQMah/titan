// Keeps the window frame in the app's colours (src-tauri/src/window_chrome.rs):
// on Windows 11 DWM paints the native caption in the sidebar colour, so the
// minimise/maximise/close strip reads as part of the app; on Windows 10 the UI
// draws its own caption (components/title-bar.tsx).
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";

import { keys } from "./keys";
import { call } from "./tauri";
import { useTheme } from "./theme";
import type { CaptionMode } from "./types";

const HEX_RE = /^#[0-9a-f]{6}$/u;

/**
 * The computed colour of a CSS variable as `#rrggbb` (the theme uses oklch,
 * which DWM can't take): painted on a 1×1 canvas and read back.
 */
export function cssColorHex(variable: string): string | null {
	const probe = document.createElement("div");
	probe.style.cssText = `position:absolute;visibility:hidden;background:var(${variable})`;
	document.body.append(probe);
	const colour = getComputedStyle(probe).backgroundColor;
	probe.remove();
	const ctx = document.createElement("canvas").getContext("2d", {
		willReadFrequently: true,
	});
	if (!ctx) {
		return null;
	}
	ctx.fillStyle = "#000";
	ctx.fillStyle = colour;
	ctx.fillRect(0, 0, 1, 1);
	const [r = 0, g = 0, b = 0] = ctx.getImageData(0, 0, 1, 1).data;
	const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
	return HEX_RE.test(hex) ? hex : null;
}

/** How the frame is drawn; `native` until the backend answers. */
export function useCaptionMode(): CaptionMode {
	const mode = useQuery({
		queryFn: () => call("window_chrome"),
		queryKey: keys.windowChrome,
		staleTime: Number.POSITIVE_INFINITY,
	});
	return mode.data ?? "native";
}

/** Mount once: follows theme changes with the native frame. */
export function useWindowChromeSync() {
	const { resolvedTheme, theme } = useTheme();
	useEffect(() => {
		const caption = cssColorHex("--sidebar");
		if (!caption) {
			return;
		}
		call("set_window_chrome", {
			caption,
			dark: resolvedTheme === "dark",
			system: theme === "system",
		}).catch(() => {
			// Cosmetic: the frame keeps its previous colours.
		});
	}, [resolvedTheme, theme]);
}
