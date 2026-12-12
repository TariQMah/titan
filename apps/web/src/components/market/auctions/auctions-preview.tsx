"use client";

import { Button } from "@hype/ui/components/button";
import { Tabs, TabsList, TabsTrigger } from "@hype/ui/components/tabs";
import { BoxIcon, GavelIcon, MegaphoneIcon, TagIcon } from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import type { HouseScope } from "./auction-house";
import { AuctionHouse } from "./auction-house";
import { msLeft } from "./auction-rules";
import { AuctionView } from "./auction-view";
import { MyStall } from "./my-stall";
import { PreviewBar } from "./preview-bar";
import type { SellMode } from "./sell-dialog";
import type { Auction } from "./types";
import type { SampleShelves, SampleViewer } from "./use-sample-market";
import { useSampleMarket } from "./use-sample-market";

/* "Sell an item" (and its two forms) loads the first time it opens. */
const SellDialog = dynamic(
	() => import("./sell-dialog").then((m) => m.SellDialog),
	{ ssr: false }
);

const BASE = "/auctions-preview";

export interface PreviewOptions {
	/** Auction id for the auction page; none: the Marketplace page. */
	id?: string;
	scope: HouseScope;
	/** Open the sell dialog at once. */
	sell?: SellMode;
	shelves: SampleShelves;
	viewer: SampleViewer;
}

/**
 * The auction house and the stall shelves on sample data (dev preview, no
 * API call): the Marketplace page with its "Auctions" tab, or one auction.
 * Bids, buyouts, new auctions, listings and Shelf Expanders all change the
 * sample, so every flow can be tried by hand.
 */
export function AuctionsPreview({
	now: serverNow,
	options,
}: {
	/** The server's clock at render, epoch ms. */
	now: number;
	options: PreviewOptions;
}) {
	const router = useRouter();
	const market = useSampleMarket(serverNow, options.viewer, options.shelves);
	const [sellOpen, setSellOpen] = useState(Boolean(options.sell));
	const [mode, setMode] = useState<SellMode>(options.sell ?? "fixed");
	const sellMounted = useOpenedOnce(sellOpen);
	const who = options.viewer === "member" ? "" : `&viewer=${options.viewer}`;
	const hrefOf = (a: Auction) =>
		`${BASE}?view=auction&id=${a.id}${who}` as Route;
	const home = `${BASE}${who.replace("&", "?")}` as Route;
	const openSell = (next: SellMode) => {
		setMode(next);
		setSellOpen(true);
	};

	const auction = market.auctions.find((a) => a.id === options.id);
	if (auction) {
		const live = msLeft(auction, market.now) > 0;
		return (
			<>
				<AuctionView
					auction={auction}
					backHref={home}
					now={market.now}
					onBid={(amount) => market.bid(auction, amount)}
					onCancel={() => market.cancel(auction)}
					viewer={market.viewer}
				/>
				<PreviewBar
					onJump={live ? (left) => market.jump(auction, left) : undefined}
					onRival={live ? () => market.rival(auction) : undefined}
				/>
			</>
		);
	}

	return (
		<>
			<PageContainer>
				<PageHeader
					actions={
						market.viewer ? (
							<Button onClick={() => openSell("fixed")} size="sm">
								<TagIcon data-icon="inline-start" />
								Sell an item
							</Button>
						) : (
							<SteamSignInButton />
						)
					}
					description="Buy and sell items with other players: fixed prices, auctions and mystery boxes."
					title="Marketplace"
				/>
				{market.viewer ? (
					<div className="mb-6">
						<MyStall
							expanderHref="/shop"
							hrefOf={hrefOf}
							listingHref={(listing) =>
								`/market/${listing.item?.id ?? ""}` as Route
							}
							now={market.now}
							onRemoveListing={market.removeListing}
							onUseExpander={market.expand}
							stall={market.stall}
						/>
					</div>
				) : null}
				<Tabs
					onValueChange={(value) => {
						if (value !== "auctions") {
							router.push(
								value === "mysteryboxes"
									? "/market?tab=mysteryboxes"
									: "/market"
							);
						}
					}}
					value="auctions"
				>
					<TabsList>
						<TabsTrigger value="listings">
							<MegaphoneIcon />
							Item listings
						</TabsTrigger>
						<TabsTrigger value="auctions">
							<GavelIcon />
							Auctions
						</TabsTrigger>
						<TabsTrigger value="mysteryboxes">
							<BoxIcon />
							Mystery boxes
						</TabsTrigger>
					</TabsList>
				</Tabs>
				<div className="pt-4">
					<AuctionHouse
						auctions={market.auctions}
						hrefOf={hrefOf}
						initialScope={options.scope}
						now={market.now}
						onStart={() => openSell("auction")}
						signedIn={Boolean(market.viewer)}
					/>
				</div>
				{market.viewer && sellMounted ? (
					<SellDialog
						entries={market.stall.entries}
						expanderHref="/shop"
						expanders={market.stall.expanders}
						inventory={market.inventory}
						mode={mode}
						now={market.now}
						onList={(body) => {
							market.list(body);
							setSellOpen(false);
						}}
						onManageStall={() => {
							setSellOpen(false);
							document
								.querySelector<HTMLElement>("#my-stall")
								?.scrollIntoView();
						}}
						onModeChange={setMode}
						onOpenChange={setSellOpen}
						onStartAuction={(body) => {
							market.start(body);
							setSellOpen(false);
						}}
						onUseExpander={market.expand}
						open={sellOpen}
						usage={market.stall}
					/>
				) : null}
			</PageContainer>
			<PreviewBar />
		</>
	);
}
