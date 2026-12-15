import type { QueryKey } from "@tanstack/react-query";

/** TanStack Query keys of the desktop UI (re-exported by queries.ts). */
export const keys = {
	account: ["account"],
	backups: ["backups"],
	chatChannels: ["chat", "channels"],
	content: ["content"],
	custom: ["custom"],
	game: ["game"],
	info: ["info"],
	legacy: ["legacy"],
	notifications: ["notifications"],
	servers: ["servers"],
	sessions: ["sessions"],
	settings: ["settings"],
	update: ["update"],
	windowChrome: ["window-chrome"],
} as const satisfies Record<string, QueryKey>;
