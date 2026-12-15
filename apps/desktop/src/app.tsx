import { Button } from "@hype/ui/components/button";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import {
	FolderOpenIcon,
	MessagesSquareIcon,
	MoonIcon,
	PackageIcon,
	PlayIcon,
	ServerIcon,
	SettingsIcon,
	SunIcon,
	UserIcon,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { LegacyDlc } from "./components/legacy-dlc";
import { TitanMark } from "./components/logo";
import { Dot } from "./components/page";
import { SidebarAccount } from "./components/sidebar-account";
import { TitleBar } from "./components/title-bar";
import { UpdatePrompt } from "./components/update-prompt";
import { useLiveUpdates } from "./lib/live";
import {
	keys,
	useCommand,
	useContent,
	useContentProgressListener,
	useEvent,
	useGame,
	useSettings,
} from "./lib/queries";
import { call, errorCode, errorMessage, isTauri } from "./lib/tauri";
import { useTheme } from "./lib/theme";
import type { CaptionMode } from "./lib/types";
import { useCaptionMode, useWindowChromeSync } from "./lib/window-chrome";
import { AccountPage } from "./pages/account";
import { ChatPage } from "./pages/chat";
import { ContentPage } from "./pages/content";
import { CustomPage } from "./pages/custom";
import { ServersPage } from "./pages/servers";
import { SettingsPage } from "./pages/settings";

const PAGES = [
	{ icon: PackageIcon, id: "content", label: "Content" },
	{ icon: FolderOpenIcon, id: "custom", label: "Custom folder" },
	{ icon: ServerIcon, id: "servers", label: "Servers" },
	{ icon: MessagesSquareIcon, id: "chat", label: "Chat" },
	{ icon: UserIcon, id: "account", label: "Account" },
	{ icon: SettingsIcon, id: "settings", label: "Settings" },
] as const;
type PageId = (typeof PAGES)[number]["id"];

function initialPage(): PageId {
	const hash = window.location.hash.slice(1);
	return PAGES.some((p) => p.id === hash) ? (hash as PageId) : "content";
}

/**
 * Updates outdated packs once per session when enabled in settings — as soon
 * as the server is reachable (an offline start retries on the next refetch).
 * Failures are toasted; they don't depend on the Content page being open.
 */
function useAutoUpdate() {
	const settings = useSettings();
	const content = useContent();
	const started = useRef<boolean>(false);
	useEffect(() => {
		if (
			started.current ||
			!(settings.data?.autoUpdateContent && content.data) ||
			content.data.offlineReason
		) {
			return;
		}
		started.current = true;
		const outdated = content.data.packs.filter((p) => p.status === "outdated");
		if (outdated.length === 0) {
			return;
		}
		(async () => {
			for (const pack of outdated) {
				try {
					// biome-ignore lint/performance/noAwaitInLoops: sequential by design
					await call("install_content_pack", { key: pack.key });
					toast.success(`${pack.name} updated`);
				} catch (error) {
					if (errorCode(error) !== "CANCELLED") {
						toast.error(`Couldn't update ${pack.name}: ${errorMessage(error)}`);
					}
				}
			}
			await content.refetch();
		})();
	}, [settings.data, content.data, content]);
}

function GameStatus() {
	const game = useGame();
	const install = game.data?.install;
	let tone: "ok" | "err" | "off" = "off";
	if (install) {
		tone = "ok";
	} else if (game.data) {
		tone = "err";
	}
	let label = "Detecting TF2…";
	if (install) {
		label = install.patchVersion
			? `TF2 · patch ${install.patchVersion}`
			: "TF2 found";
	} else if (game.data) {
		label = "TF2 not found";
	}
	return (
		<div className="text-muted-foreground flex items-center gap-2 text-xs">
			<Dot tone={tone} />
			<span className="truncate">{label}</span>
		</div>
	);
}

/**
 * Sidebar top padding per caption mode: the Windows 11 caption already gives
 * the air, macOS leaves 44 px for the traffic lights.
 */
const SIDEBAR_TOP: Record<CaptionMode, string> = {
	custom: "pt-6",
	native: "pt-6",
	overlay: "pt-11",
	tinted: "pt-2",
};

export function App() {
	const [page, setPage] = useState<PageId>(initialPage);
	const { resolvedTheme, setTheme } = useTheme();
	const launch = useCommand("launch_tf2");
	const caption = useCaptionMode();
	useWindowChromeSync();
	useContentProgressListener();
	useLiveUpdates();
	useAutoUpdate();

	const go = useCallback((id: PageId) => {
		setPage(id);
		window.history.replaceState(null, "", `#${id}`);
	}, []);

	useEffect(() => {
		const onHash = () => setPage(initialPage());
		window.addEventListener("hashchange", onHash);
		return () => window.removeEventListener("hashchange", onHash);
	}, []);

	const onAuthError = useCallback((code: string) => {
		toast.error(`Sign-in failed (${code})`);
	}, []);
	useEvent("auth://error", onAuthError);

	// Signing in or out changes everything account-bound (chat included).
	const client = useQueryClient();
	const onAuthChanged = useCallback(
		(signedIn: boolean) => {
			client.resetQueries({ queryKey: keys.notifications });
			client.resetQueries({ queryKey: keys.sessions });
			client.resetQueries({ queryKey: ["chat"] });
			client
				.fetchQuery({
					queryFn: () => call("get_account"),
					queryKey: keys.account,
					staleTime: 0,
				})
				.then((account) => {
					if (signedIn && account) {
						toast.success(`Signed in as ${account.user.name}`);
					}
				})
				.catch(() => undefined);
		},
		[client]
	);
	useEvent("auth://changed", onAuthChanged);

	return (
		<div
			className="bg-background text-foreground flex h-full flex-col"
			data-caption={caption}
		>
			<div className="flex min-h-0 flex-1">
				<aside className="flex w-60 shrink-0 flex-col">
					<div
						className={cn(
							"flex items-center gap-2.5 px-5 pb-5 [&_*]:pointer-events-none",
							SIDEBAR_TOP[caption]
						)}
						data-tauri-drag-region
					>
						<TitanMark className="h-9" small />
						<div className="leading-none">
							<div className="font-display text-[15px] font-extrabold tracking-tight uppercase">
								titan
							</div>
							<div className="text-muted-foreground mt-1 text-[10px] font-semibold tracking-[0.14em] uppercase">
								Launcher
							</div>
						</div>
					</div>
					<nav className="flex flex-1 flex-col gap-1 px-3">
						{PAGES.map((item) => (
							<button
								aria-current={page === item.id ? "page" : undefined}
								className={cn(
									"ln-nav-row flex h-10 items-center gap-3 rounded-full px-4 text-left text-[15px] transition-colors",
									page === item.id
										? "bg-foreground/[0.06] text-foreground font-semibold"
										: "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground"
								)}
								key={item.id}
								onClick={() => go(item.id)}
								type="button"
							>
								<item.icon className="size-[18px]" />
								{item.label}
							</button>
						))}
					</nav>
					<div className="space-y-3 p-4">
						<button
							className="ln-play flex w-full items-center gap-3 rounded-2xl px-4 py-3.5 text-left"
							disabled={launch.isPending}
							onClick={() => launch.mutate(undefined)}
							type="button"
						>
							<span className="bg-brand-foreground text-brand flex size-9 shrink-0 items-center justify-center rounded-full">
								<PlayIcon className="size-4 translate-x-px fill-current" />
							</span>
							<span className="min-w-0">
								<span className="font-display block text-lg leading-none font-extrabold tracking-tight uppercase">
									Launch TF2
								</span>
								<span className="mt-1 block text-[12px] opacity-80">
									Team Fortress 2
								</span>
							</span>
						</button>
						<div className="flex items-center justify-between gap-2 px-1">
							<GameStatus />
							<Button
								aria-label="Toggle theme"
								className="rounded-full"
								onClick={() =>
									setTheme(resolvedTheme === "dark" ? "light" : "dark")
								}
								size="icon-sm"
								variant="ghost"
							>
								{resolvedTheme === "dark" ? <SunIcon /> : <MoonIcon />}
							</Button>
						</div>
						<SidebarAccount
							onOpenAccount={() => go("account")}
							onOpenSettings={() => go("settings")}
						/>
						{import.meta.env.DEV && !isTauri() ? (
							<p className="text-muted-foreground px-1 text-[11px]">
								Browser preview · mocked backend
							</p>
						) : null}
					</div>
				</aside>
				<div
					className={cn(
						"flex min-w-0 flex-1 flex-col",
						caption === "native" && "pt-2"
					)}
				>
					{caption === "custom" ? <TitleBar /> : null}
					{caption === "overlay" ? (
						// macOS: the strip above the page moves the window, like
						// the title bar the overlay replaces.
						<div className="h-8 shrink-0" data-tauri-drag-region />
					) : null}
					<main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
						<LegacyDlc />
						{page === "content" && <ContentPage />}
						{page === "custom" && <CustomPage />}
						{page === "servers" && <ServersPage />}
						{page === "chat" && <ChatPage />}
						{page === "account" && <AccountPage />}
						{page === "settings" && <SettingsPage />}
					</main>
				</div>
			</div>
			<UpdatePrompt />
		</div>
	);
}
