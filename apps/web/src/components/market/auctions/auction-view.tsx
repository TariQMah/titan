"use client";

import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { useState } from "react";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { AuctionHero } from "./auction-hero";
import { RulesPanel } from "./auction-howto";
import { auctionPhase, viewerState } from "./auction-rules";
import { PayoutPanel, YourBidPanel } from "./auction-side";
import { AuctionStats } from "./auction-stats";
import { BidHistory } from "./bid-history";
import type { AuctionDetail, MarketViewer } from "./types";

/* The bid dialog loads the first time it opens. */
const BidDialog = dynamic(
	() => import("./bid-dialog").then((m) => m.BidDialog),
	{ ssr: false }
);

/**
 * One auction: the hero with the clock and the leading bid, the numbers
 * around it, every bid so far and the rules. It only draws what it is given;
 * `now` is the page clock (`useNow`), so the state follows the countdown
 * without a reload. `onBid` gets cents that already passed the rule checks,
 * the server checks again.
 */
export function AuctionView({
	auction,
	now,
	viewer,
	pending = false,
	backHref,
	onBid,
	onCancel,
}: {
	auction: AuctionDetail;
	/** Epoch ms; the same value on the server and in the browser at first. */
	now: number;
	viewer: MarketViewer | null;
	pending?: boolean;
	backHref: Route;
	/** A bid in cents; the buyout price buys the item at once. */
	onBid: (amount: number) => void;
	onCancel: () => void;
}) {
	// Counts openings: each one mounts a fresh dialog at the minimum bid.
	const [opened, setOpened] = useState(0);
	const [bidOpen, setBidOpen] = useState(false);
	const bidMounted = useOpenedOnce(bidOpen);
	const state = viewerState(auction, now);
	const ended = auctionPhase(auction, now) === "ended";
	const canBid = ["leading", "outbid", "watching"].includes(state);
	// The viewer's money in this auction; nothing for visitors or after the end.
	let side: ReactNode = null;
	if (viewer && canBid) {
		side = <YourBidPanel auction={auction} state={state} viewer={viewer} />;
	} else if (state === "seller") {
		side = <PayoutPanel auction={auction} />;
	}

	return (
		<PageContainer className="space-y-4">
			<BackLink href={backHref}>Auctions</BackLink>
			<AuctionHero
				auction={auction}
				backHref={backHref}
				now={now}
				onBid={() => {
					setOpened((n) => n + 1);
					setBidOpen(true);
				}}
				onBuyout={() => {
					if (auction.buyout !== null) {
						onBid(auction.buyout);
					}
				}}
				onCancel={onCancel}
				pending={pending}
				viewer={viewer}
			/>
			<AuctionStats auction={auction} />
			<div
				className={cn(
					"grid gap-4 lg:grid-rows-[auto_1fr] lg:items-start",
					side && "lg:grid-cols-[minmax(0,1fr)_22rem]"
				)}
			>
				<BidHistory auction={auction} ended={ended} />
				{/* Beside the history on wide screens, right under it on a phone. */}
				{side ? (
					<div className="lg:col-start-2 lg:row-span-2 lg:row-start-1">
						{side}
					</div>
				) : null}
				<div className="lg:col-start-1">
					<RulesPanel quality={auction.item.quality} />
				</div>
			</div>
			{viewer && canBid && bidMounted ? (
				<BidDialog
					auction={auction}
					credits={viewer.credits}
					key={opened}
					now={now}
					onOpenChange={setBidOpen}
					onSubmit={(amount) => {
						onBid(amount);
						setBidOpen(false);
					}}
					open={bidOpen}
					pending={pending}
				/>
			) : null}
		</PageContainer>
	);
}
