"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Input } from "@hype/ui/components/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@hype/ui/components/select";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { cn } from "@hype/ui/lib/utils";
import type {
	InfiniteData,
	UseInfiniteQueryResult,
} from "@tanstack/react-query";
import { useInfiniteQuery, useMutation } from "@tanstack/react-query";
import {
	HeartIcon,
	LockIcon,
	PackageIcon,
	SearchIcon,
	ShoppingCartIcon,
	Trash2Icon,
	XIcon,
	ZapIcon,
} from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import { creditsToastIcon } from "@/components/core/credits-toast";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { BackpackCosmetics } from "@/components/flair/backpack-cosmetics";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { QueryState } from "@/components/site/query-state";
import { useMe } from "@/hooks/use-me";
import { ApiError, api } from "@/lib/api-client";
import { formatCredits, formatNumber } from "@/lib/format";
import { toast } from "@/lib/toast";
import {
	INVENTORY_FIRST_PAGE,
	INVENTORY_ORDERS,
	ITEM_CATEGORIES,
} from "./constants";
import {
	INVENTORY_KEY,
	toastError,
	useDebounced,
	useInvalidateInventory,
} from "./hooks";

import { ItemGrid, ItemGridSkeleton, ItemTile } from "./item-tile";
import type { InventoryMode, InventoryPage, InventoryRow } from "./types";

/* The inspect dialog (and its owner actions) loads the first time it opens. */
const InspectDialog = dynamic(
	() => import("./inspect-dialog").then((m) => m.InspectDialog),
	{ ssr: false }
);

const MODES: {
	mode: InventoryMode;
	label: string;
	hint: string;
	icon: typeof HeartIcon;
}[] = [
	{
		hint: "Quicksell mode: click on an item to instantly sell it back to the shop",
		icon: ShoppingCartIcon,
		label: "Quicksell",
		mode: "sell",
	},
	{
		hint: "Quick delete mode: click on an item to instantly and permanently delete it",
		icon: Trash2Icon,
		label: "Quick delete",
		mode: "delete",
	},
	{
		hint: "Quick favourite mode: click on an item to instantly (un)favourite it",
		icon: HeartIcon,
		label: "Quick favourite",
		mode: "favourite",
	},
	{
		hint: "Speed favourite mode: similar items are grouped together; click to (un)favourite every copy",
		icon: ZapIcon,
		label: "Speed favourite",
		mode: "group",
	},
];

/** The category of profile cosmetics (Flair and the Wardrobe kinds). */
export const COSMETICS = "Cosmetics";

const PAGE_SIZE = INVENTORY_FIRST_PAGE.limit;

/** inventory.php + load_inventory_items.php */
/** Tiles above the fold get eager, high-priority images. */
const PRIORITY_TILES = 12;

export function InventoryBrowser({
	user,
	mode = "inspect",
	initialPage,
	initialCategory = "Any",
}: {
	user: string;
	mode?: InventoryMode;
	/**
	 * First page of the default view (category Any, order 1, no search),
	 * fetched by the server page so the grid is in the first HTML.
	 */
	initialPage?: InventoryPage;
	/** "Cosmetics" opens on the profile cosmetics (own backpack only). */
	initialCategory?: string;
}) {
	const isMine = user === "me";
	const { data: me } = useMe();
	const [search, setSearch] = useState("");
	const [category, setCategory] = useState(() =>
		openingCategory(isMine, initialCategory)
	);
	const cosmetics = category === COSMETICS;
	const [order, setOrder] = useState(1);
	const [inspecting, setInspecting] = useState<string | null>(null);
	const inspectMounted = useOpenedOnce(inspecting !== null);
	const debouncedSearch = useDebounced(search, 400);
	const invalidate = useInvalidateInventory();

	const isDefaultView =
		category === INVENTORY_FIRST_PAGE.category &&
		order === INVENTORY_FIRST_PAGE.order &&
		!debouncedSearch;
	const query = useInfiniteQuery({
		// Cosmetics are not backpack rows: they come from the Flair API.
		enabled: !cosmetics,
		getNextPageParam: (last: InventoryPage) =>
			last.page < last.pages ? last.page + 1 : undefined,
		initialData:
			initialPage && isDefaultView
				? { pageParams: [1], pages: [initialPage] }
				: undefined,
		initialPageParam: 1,
		queryFn: ({ pageParam }) =>
			api.get<InventoryPage>(
				`/api/inventory/users/${encodeURIComponent(user)}/items`,
				{
					category,
					limit: PAGE_SIZE,
					mode,
					order,
					page: pageParam,
					search: debouncedSearch || undefined,
				}
			),
		queryKey: [
			...INVENTORY_KEY,
			"items",
			user,
			{ category, mode, order, search: debouncedSearch },
		],
		// `initialData` is optional: the result can still be pending.
	}) as UseInfiniteQueryResult<InfiniteData<InventoryPage>>;

	const quick = useMutation({
		mutationFn: async (row: InventoryRow) => {
			if (mode === "sell") {
				const res = await api.post<{ payout: number }>(
					`/api/inventory/items/${row.id}/sell`
				);
				return `${row.quality} ${plainText(row.name)} was successfully sold for ${formatCredits(res.payout)}.`;
			}
			if (mode === "delete") {
				await api.delete(`/api/inventory/items/${row.id}`);
				return `${row.quality} ${plainText(row.name)} was deleted.`;
			}
			if (mode === "group") {
				await api.post("/api/inventory/items/favourite", {
					favourite: !row.favourite,
					itemId: row.itemId,
				});
			} else {
				await api.post(`/api/inventory/items/${row.id}/favourite`, {
					favourite: !row.favourite,
				});
			}
			return `${row.quality} ${plainText(row.name)} ${row.favourite ? "unfavourited" : "favourited"}.`;
		},
		onError: toastError,
		onSuccess: async (message) => {
			toast.success(message, {
				icon: mode === "sell" ? creditsToastIcon : undefined,
			});
			await invalidate();
		},
	});

	const first = query.data?.pages[0];
	const owner = first?.owner;
	const items = query.data?.pages.flatMap((p) => p.items) ?? [];
	const error = query.error instanceof ApiError ? query.error : null;
	const activeMode = MODES.find((m) => m.mode === mode);
	const resultLabel = `${
		debouncedSearch ? `Results: "${debouncedSearch}" in ${category}` : category
	}${first ? ` · ${formatNumber(first.total)}` : ""}`;

	if (error?.status === 403 || error?.status === 404) {
		return <InventoryUnavailable error={error} />;
	}

	return (
		<PageContainer>
			<PageHeader
				actions={owner?.isOwner ? <ModeToggles mode={mode} /> : null}
				description={
					first
						? `${formatNumber(first.summary.total)} items${
								owner?.isOwner
									? ` · ${formatNumber(first.summary.held)} in games`
									: ""
							}`
						: "Browse and manage your inventory."
				}
				title={inventoryTitle(owner)}
			/>

			{activeMode && owner?.isOwner ? (
				<Alert className="mb-4">
					<activeMode.icon />
					<AlertTitle>{activeMode.label}</AlertTitle>
					<AlertDescription className="flex flex-wrap items-center justify-between gap-2">
						{activeMode.hint}
						<Button
							nativeButton={false}
							render={<Link href="/inventory" />}
							size="sm"
							variant="outline"
						>
							<XIcon />
							Exit {activeMode.label.toLowerCase()}
						</Button>
					</AlertDescription>
				</Alert>
			) : null}

			<div className="mb-3 flex flex-wrap items-center gap-2">
				<div className="relative min-w-56 flex-1">
					<SearchIcon className="text-muted-foreground absolute top-2 left-2.5 size-4" />
					<Input
						aria-label="Search items"
						className="pl-8"
						onChange={(e) => setSearch(e.target.value)}
						placeholder="Search items…"
						value={search}
					/>
				</div>
				<Select
					onValueChange={(v) => setOrder(Number(v))}
					value={String(order)}
				>
					<SelectTrigger aria-label="Sort items" className="w-48">
						<SelectValue>
							{(v: string) =>
								INVENTORY_ORDERS.find(([o]) => String(o) === v)?.[1] ?? "Sort"
							}
						</SelectValue>
					</SelectTrigger>
					<SelectContent>
						{INVENTORY_ORDERS.map(([value, label]) => (
							<SelectItem key={value} value={String(value)}>
								{label}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</div>

			<CategoryChips
				category={category}
				cosmetics={isMine}
				onChange={setCategory}
			/>

			{cosmetics ? (
				<BackpackCosmetics
					owner={me?.profile?.steamId ?? ""}
					search={debouncedSearch}
				/>
			) : (
				<>
					<div className="text-muted-foreground mb-2 text-xs">
						{resultLabel}
					</div>
					<QueryState
						empty={
							<Empty className="border border-dashed">
								<EmptyHeader>
									<EmptyTitle>No items found of this item type.</EmptyTitle>
								</EmptyHeader>
							</Empty>
						}
						error={query.error}
						errorTitle="Couldn't load this inventory"
						isEmpty={items.length === 0}
						loading={query.isPending}
						onRetry={() => query.refetch()}
						skeleton={<ItemGridSkeleton />}
					>
						<ItemGrid>
							{items.map((row, index) => (
								<ItemTile
									count={mode === "group" ? row.count : undefined}
									disabled={quick.isPending && quick.variables?.id === row.id}
									favourite={row.favourite}
									item={row}
									key={row.id}
									onClick={() =>
										mode === "inspect" || !owner?.isOwner
											? setInspecting(row.id)
											: quick.mutate(row)
									}
									priority={index < PRIORITY_TILES}
								/>
							))}
						</ItemGrid>
					</QueryState>
					{query.hasNextPage ? (
						<div className="mt-6 flex justify-center">
							<Button
								disabled={query.isFetchingNextPage}
								onClick={() => query.fetchNextPage()}
								variant="outline"
							>
								Load more
							</Button>
						</div>
					) : null}
				</>
			)}

			{inspectMounted ? (
				<InspectDialog
					id={inspecting}
					onOpenChange={(open) => (open ? null : setInspecting(null))}
				/>
			) : null}
		</PageContainer>
	);
}

/** Cosmetics opens only on your own backpack; anyone else's shows Any. */
const openingCategory = (isMine: boolean, wanted: string): string =>
	isMine || wanted !== COSMETICS ? wanted : "Any";

/** Category filter chips; `cosmetics` adds the Cosmetics chip (own backpack). */
function CategoryChips({
	category,
	cosmetics,
	onChange,
}: {
	category: string;
	cosmetics: boolean;
	onChange: (category: string) => void;
}) {
	return (
		<div className="mb-5 flex flex-wrap gap-1.5">
			{["Any", ...(cosmetics ? [COSMETICS] : []), ...ITEM_CATEGORIES].map(
				(c) => (
					<Button
						className={cn(category !== c && "text-muted-foreground")}
						key={c}
						onClick={() => onChange(c)}
						size="xs"
						variant={category === c ? "default" : "outline"}
					>
						{c}
					</Button>
				)
			)}
		</div>
	);
}

function inventoryTitle(owner: InventoryPage["owner"] | undefined): string {
	if (!owner) {
		return "Inventory";
	}
	return owner.isOwner ? "My Inventory" : `${owner.name}'s Inventory`;
}

function ModeToggles({ mode }: { mode: InventoryMode }) {
	return (
		<div className="flex items-center gap-1">
			{MODES.map((m) => (
				<Tooltip key={m.mode}>
					<TooltipTrigger
						render={
							<Button
								aria-label={m.label}
								nativeButton={false}
								render={
									<Link
										href={
											(mode === m.mode
												? "/inventory"
												: `/inventory?mode=${m.mode}`) as Route
										}
									/>
								}
								size="icon-sm"
								variant={mode === m.mode ? "default" : "outline"}
							/>
						}
					>
						<m.icon />
					</TooltipTrigger>
					<TooltipContent>{m.hint}</TooltipContent>
				</Tooltip>
			))}
		</div>
	);
}

function InventoryUnavailable({ error }: { error: ApiError }) {
	const isPrivate = error.status === 403;
	return (
		<PageContainer>
			<Empty className="border border-dashed">
				<EmptyHeader>
					<EmptyMedia variant="icon">
						{isPrivate ? <LockIcon /> : <PackageIcon />}
					</EmptyMedia>
					<EmptyTitle>
						{isPrivate
							? "This inventory is private"
							: "This inventory does not exist"}
					</EmptyTitle>
					<EmptyDescription>{error.message}</EmptyDescription>
				</EmptyHeader>
				<Button
					nativeButton={false}
					render={<Link href="/inventory/search" />}
					variant="outline"
				>
					Search inventories
				</Button>
			</Empty>
		</PageContainer>
	);
}
