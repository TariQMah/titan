import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { LockIcon, PlayIcon, RefreshCwIcon, StarIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useMemo, useState } from "react";

import { Dot, PageBody, PageHeader } from "../components/page";
import { PlusSupport } from "../components/plus-support";
import { serversEmptyText } from "../lib/empty-states";
import { keys, useCommand, useServers, useSettings } from "../lib/queries";
import { errorMessage } from "../lib/tauri";
import type { Server, Settings } from "../lib/types";

/** Display name: the live hostname, else the connect alias, else the address. */
function serverName(server: Server) {
	return server.state?.hostname || server.alias || server.address;
}

/** What `steam://connect/` dials — same rule as the website (`alias || address`). */
function connectTarget(server: Server) {
	return server.alias || server.address;
}

/** Favorites store the connect target (older ones the raw address). */
function isFavoriteIn(favorites: ReadonlySet<string>, server: Server) {
	return favorites.has(connectTarget(server)) || favorites.has(server.address);
}

function playersLabel(server: Server) {
	if (!server.state) {
		return "offline";
	}
	return `${server.state.players}/${server.state.slots}`;
}

function ServerRow({
	favorite: fav,
	onConnect,
	onFavorite,
	server,
}: {
	favorite: boolean;
	onConnect: () => void;
	onFavorite: () => void;
	server: Server;
}) {
	const full = server.state
		? server.state.players >= server.state.slots
		: false;
	return (
		<tr className="hover:bg-tint transition-colors" key={server.serverId}>
			<td className="py-3 pl-4">
				<button
					aria-label={fav ? "Remove favorite" : "Add favorite"}
					aria-pressed={fav}
					className="text-muted-foreground hover:text-foreground"
					onClick={onFavorite}
					type="button"
				>
					<StarIcon
						className={cn(
							"size-4",
							fav && "fill-accent-yellow text-accent-yellow"
						)}
					/>
				</button>
			</td>
			<td className="max-w-0 py-3 pr-3">
				<div className="flex min-w-0 items-center gap-2">
					<Dot tone={server.live ? "ok" : "off"} />
					<span
						className="min-w-0 truncate text-[15px] font-semibold"
						data-part="server-name"
						title={serverName(server)}
					>
						{serverName(server)}
					</span>
					{server.state?.locked ? (
						<LockIcon className="text-muted-foreground size-3.5 shrink-0" />
					) : null}
				</div>
				<div className="flex min-w-0 items-center gap-2 pl-4">
					<span
						className="selectable text-muted-foreground min-w-0 truncate font-mono text-xs"
						data-part="server-address"
					>
						{connectTarget(server)}
					</span>
					{server.featured ? (
						<span className="bg-brand/15 text-brand-text shrink-0 rounded-full px-2 py-px text-[11px] font-semibold">
							Featured
						</span>
					) : null}
				</div>
			</td>
			<td className="text-muted-foreground truncate py-3 pr-3">
				{server.state?.mapName || server.state?.map || "-"}
			</td>
			<td className="text-muted-foreground hidden py-3 pr-3 min-[1100px]:table-cell">
				<span
					className="block truncate"
					title={server.regionName || server.region}
				>
					{server.regionName || server.region || "-"}
				</span>
				{server.host ? (
					<span className="block truncate text-xs" data-part="server-host">
						{server.host}
					</span>
				) : null}
			</td>
			<td className="font-display py-3 pr-3 text-right font-extrabold tabular-nums">
				{playersLabel(server)}
			</td>
			<td className="py-3 pr-4 text-right">
				<Button
					className={cn(
						"rounded-full",
						!full && "bg-brand text-brand-foreground hover:bg-brand/90"
					)}
					disabled={!server.live}
					onClick={onConnect}
					size="sm"
					variant={full ? "outline" : "default"}
				>
					<PlayIcon data-icon="inline-start" />
					{full ? "Full" : "Connect"}
				</Button>
			</td>
		</tr>
	);
}

/** One region (or All, or Favorites) as a tile with its players bar, like the website's. */
function RegionTile({
	active,
	children,
	label,
	onSelect,
	players,
	slots,
}: {
	active: boolean;
	children?: ReactNode;
	label: string;
	onSelect: () => void;
	players: number;
	slots: number;
}) {
	const fill = slots > 0 ? Math.min(100, (players / slots) * 100) : 0;
	return (
		<button
			aria-pressed={active}
			className={cn(
				"flex min-w-0 flex-col gap-2.5 rounded-2xl px-4 py-3 text-left transition-colors",
				active
					? "bg-brand/15 ring-brand ring-2"
					: "bg-card hover:bg-tint-strong"
			)}
			onClick={onSelect}
			title={label}
			type="button"
		>
			<span className="flex items-center justify-between gap-2">
				<span className="flex min-w-0 items-center gap-1.5 text-sm font-semibold">
					{children}
					<span className="truncate">{label}</span>
				</span>
				<span className="text-muted-foreground shrink-0 font-mono text-xs tabular-nums">
					{players}/{slots}
				</span>
			</span>
			<span
				aria-hidden="true"
				className="bg-tint-strong block h-1 overflow-hidden rounded-full"
			>
				<span
					className="bg-brand block h-full rounded-full"
					style={{ width: `${Math.max(fill, 4)}%` }}
				/>
			</span>
		</button>
	);
}

const sumPlayers = (list: Server[]) =>
	list.reduce(
		(acc, s) => ({
			players: acc.players + (s.live ? (s.state?.players ?? 0) : 0),
			slots: acc.slots + (s.live ? (s.state?.slots ?? 0) : 0),
		}),
		{ players: 0, slots: 0 }
	);

export function ServersPage() {
	const servers = useServers();
	const settings = useSettings();
	const client = useQueryClient();
	const connect = useCommand("connect_server");
	const toggle = useCommand("toggle_favorite", [], {
		success: () => null,
	});
	const [region, setRegion] = useState("all");
	const [query, setQuery] = useState("");
	const favorites = useMemo(
		() => new Set(settings.data?.favorites.map((f) => f.address) ?? []),
		[settings.data]
	);
	const isFavorite = (s: Server) => isFavoriteIn(favorites, s);

	/** Region code to its display name (the code when the API has none). */
	const regions = useMemo(() => {
		const names = new Map<string, string>();
		for (const s of servers.data ?? []) {
			if (s.region && !names.get(s.region)) {
				names.set(s.region, s.regionName || s.region);
			}
		}
		return [...names].sort(([a], [b]) => a.localeCompare(b));
	}, [servers.data]);

	const list = useMemo(() => {
		const q = query.trim().toLowerCase();
		return (servers.data ?? [])
			.filter((s) => {
				if (region === "favorites") {
					return isFavoriteIn(favorites, s);
				}
				return region === "all" || s.region === region;
			})
			.filter(
				(s) =>
					!q ||
					[
						serverName(s),
						s.alias,
						s.address,
						s.state?.map ?? "",
						s.state?.mapName ?? "",
					].some((field) => field.toLowerCase().includes(q))
			)
			.sort(
				(a, b) =>
					Number(b.live) - Number(a.live) ||
					(b.state?.players ?? 0) - (a.state?.players ?? 0)
			);
	}, [servers.data, region, query, favorites]);

	const onFavorite = (server: Server) =>
		toggle.mutate(
			{ address: connectTarget(server), name: serverName(server) },
			{
				onSuccess: (next) =>
					client.setQueryData<Settings>(keys.settings, (prev) =>
						prev ? { ...prev, favorites: next } : prev
					),
			}
		);

	// An error with nothing cached shows only the alert, not an empty table.
	const showTable = !(servers.isPending || (servers.error && !servers.data));

	const totalPlayers = (servers.data ?? []).reduce(
		(s, x) => s + (x.state?.players ?? 0),
		0
	);

	return (
		<>
			<PageHeader
				actions={
					<>
						<Input
							aria-label="Search servers"
							className="w-56 rounded-full"
							onChange={(e) => setQuery(e.target.value)}
							placeholder="Search name or map"
							value={query}
						/>
						<Button
							className="rounded-full"
							disabled={servers.isFetching}
							onClick={() => servers.refetch()}
							variant="outline"
						>
							<RefreshCwIcon
								className={cn(servers.isFetching && "animate-spin")}
								data-icon="inline-start"
							/>
							Refresh
						</Button>
					</>
				}
				description={
					servers.data
						? `${servers.data.filter((s) => s.live).length} servers online · ${totalPlayers} players`
						: "Live Titan servers"
				}
				title="Servers"
			/>
			<PageBody className="space-y-4">
				<fieldset className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-2.5">
					<legend className="sr-only">Region</legend>
					<RegionTile
						active={region === "all"}
						label="All"
						onSelect={() => setRegion("all")}
						{...sumPlayers(servers.data ?? [])}
					/>
					<RegionTile
						active={region === "favorites"}
						label="Favorites"
						onSelect={() => setRegion("favorites")}
						{...sumPlayers(
							(servers.data ?? []).filter((s) => isFavoriteIn(favorites, s))
						)}
					>
						<StarIcon className="fill-accent-yellow text-accent-yellow size-3.5" />
					</RegionTile>
					{regions.map(([r, name]) => (
						<RegionTile
							active={region === r}
							key={r}
							label={name}
							onSelect={() => setRegion(r)}
							{...sumPlayers(
								(servers.data ?? []).filter((s) => s.region === r)
							)}
						/>
					))}
				</fieldset>
				{servers.error ? (
					<Alert role="alert" variant="destructive">
						<AlertTitle>Couldn't load servers</AlertTitle>
						<AlertDescription>{errorMessage(servers.error)}</AlertDescription>
					</Alert>
				) : null}
				{servers.isPending ? <Skeleton className="h-72" /> : null}
				{showTable ? (
					<div className="bg-card overflow-hidden rounded-2xl">
						<table className="w-full table-fixed text-sm">
							<thead className="text-muted-foreground text-left text-[11px] font-semibold tracking-[0.08em] uppercase">
								<tr>
									<th className="w-10 pt-3.5 pb-1 pl-4" />
									<th className="pt-3.5 pr-3 pb-1 font-semibold">Server</th>
									<th className="w-32 pt-3.5 pr-3 pb-1 font-semibold min-[1100px]:w-44">
										Map
									</th>
									<th className="hidden w-44 pt-3.5 pr-3 pb-1 font-semibold min-[1100px]:table-cell">
										Region
									</th>
									<th className="w-20 pt-3.5 pr-3 pb-1 text-right font-semibold">
										Players
									</th>
									<th className="w-28 pt-3.5 pr-4 pb-1">
										<span className="sr-only">Connect</span>
									</th>
								</tr>
							</thead>
							<tbody>
								{list.map((server) => (
									<ServerRow
										favorite={isFavorite(server)}
										key={server.serverId}
										onConnect={() =>
											connect.mutate({ address: connectTarget(server) })
										}
										onFavorite={() => onFavorite(server)}
										server={server}
									/>
								))}
								{list.length === 0 ? (
									<tr>
										<td
											className="text-muted-foreground py-10 text-center"
											colSpan={6}
										>
											{serversEmptyText({
												region,
												total: servers.data?.length ?? 0,
											})}
										</td>
									</tr>
								) : null}
							</tbody>
						</table>
					</div>
				) : null}
				<PlusSupport />
			</PageBody>
		</>
	);
}
