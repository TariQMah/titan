"use client";

import type { SiteAlert } from "@hype/contracts/admin";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { MegaphoneIcon, XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { StepPlayer } from "@/components/core/step-player/step-player";
import type { Carousel } from "@/components/core/step-player/use-carousel";
import { RenownPromoCard } from "./renown-promo-card";
import {
	SITE_ALERT_COLOR_CLASSES,
	SITE_ALERT_INK_CLASSES,
} from "./site-alert-colors";
import type { Announcement } from "./site-announcements";
import { announcementKey, announcementTitle } from "./site-announcements";

/*
 * The announcement cards and their carousel: the right column's rail
 * (site-alert-rail.tsx) and the corner card of site-alert-float.tsx load it
 * when they have something to show; the admin editor's live preview
 * (SiteAlertCard) imports it.
 */

const hasVideo = (alert: SiteAlert) =>
	alert.videoType !== "none" && Boolean(alert.videoLink);

function VideoEmbed({
	alert,
	resting,
}: {
	alert: SiteAlert;
	resting: boolean;
}) {
	const [host, setHost] = useState<string | null>(null);
	useEffect(() => {
		setHost(window.location.hostname);
	}, []);
	if (!hasVideo(alert)) {
		return null;
	}
	if (resting) {
		// Keeps the card's height in the stack without loading the player.
		return <div className="mt-3 aspect-video w-full" />;
	}
	let src: string | null = null;
	if (alert.videoType === "youtube") {
		src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(alert.videoLink)}`;
	} else if (host) {
		src = `https://player.twitch.tv/?channel=${encodeURIComponent(alert.videoLink)}&parent=${encodeURIComponent(host)}&muted=true`;
	}
	if (!src) {
		return null;
	}
	return (
		<div className="mt-3 aspect-video w-full overflow-hidden rounded-xl">
			<iframe
				allow="autoplay; encrypted-media; picture-in-picture"
				allowFullScreen
				className="size-full"
				referrerPolicy="strict-origin-when-cross-origin"
				sandbox="allow-scripts allow-same-origin allow-popups allow-presentation"
				src={src}
				title={alert.title || "Video"}
			/>
		</div>
	);
}

const LINK_ONLY_PARAGRAPH = /<p>(?<link>\s*<a\s[^>]*>[^<]+<\/a>\s*)<\/p>/gu;

/**
 * A link on a line of its own in the message becomes the card's button: the
 * paragraph gets `data-cta`, which `.site-alert-message` (site-alert.css) styles.
 * A link inside a sentence stays a link.
 */
export function markButtons(html: string): string {
	return html.replace(LINK_ONLY_PARAGRAPH, "<p data-cta>$1</p>");
}

/**
 * One announcement as a card: the picture on top when there is one, then the
 * title in the display face and the message. The fill is the alert's colour.
 * It is the unit of the right column, of the floating corner card and of the
 * live preview in the admin editor. `footer` keeps room for the pager when
 * there are more; `resting` is a card of the stack that is not the one up.
 */
export function SiteAlertCard({
	alert,
	onDismiss,
	className,
	footer,
	resting = false,
}: {
	alert: SiteAlert;
	onDismiss?: () => void;
	className?: string;
	footer?: ReactNode;
	resting?: boolean;
}) {
	return (
		<section
			aria-label="Site announcement"
			className={cn(
				"relative overflow-hidden rounded-2xl",
				SITE_ALERT_COLOR_CLASSES[alert.color],
				className
			)}
		>
			{alert.background ? (
				// biome-ignore lint/performance/noImgElement: alert pictures are uploads on arbitrary hosts
				<img
					alt=""
					className="aspect-[16/7] w-full object-cover"
					height={140}
					loading="lazy"
					src={alert.background}
					width={320}
				/>
			) : null}
			{onDismiss ? (
				<Button
					aria-label="Dismiss"
					className={cn(
						"absolute top-2 right-2 rounded-full",
						alert.background
							? "bg-black/55 text-white hover:bg-black/75 hover:text-white"
							: "text-current hover:bg-current/15 hover:text-current"
					)}
					onClick={onDismiss}
					size="icon-sm"
					variant="ghost"
				>
					<XIcon />
				</Button>
			) : null}
			{/* The marker is on the card that is up only: tests look for it. */}
			<div
				className="p-4"
				data-slot={resting ? undefined : "site-alert-content"}
			>
				<p className="flex items-center gap-1.5 pr-8 text-[11px] font-bold tracking-[0.14em] uppercase">
					<MegaphoneIcon aria-hidden="true" className="size-3.5 shrink-0" />
					Announcement
				</p>
				<h2 className="font-display mt-2.5 text-[22px] leading-none font-extrabold [overflow-wrap:anywhere] uppercase">
					{alert.title}
				</h2>
				<div
					className="site-alert-message mt-2 text-sm leading-snug"
					// biome-ignore lint/security/noDangerouslySetInnerHtml: messageHtml is rendered + sanitized server-side (renderMarkdown allow-list); markButtons only adds an attribute
					dangerouslySetInnerHTML={{ __html: markButtons(alert.messageHtml) }}
				/>
				<VideoEmbed alert={alert} resting={resting} />
				{footer}
			</div>
		</section>
	);
}

function AnnouncementCard({
	item,
	onDismiss,
	footer,
	resting,
}: {
	item: Announcement;
	onDismiss: () => void;
	footer: ReactNode;
	resting: boolean;
}) {
	return item.kind === "alert" ? (
		<SiteAlertCard
			alert={item.alert}
			footer={footer}
			onDismiss={onDismiss}
			resting={resting}
		/>
	) : (
		<RenownPromoCard footer={footer} onDismiss={onDismiss} resting={resting} />
	);
}

/** Seconds one announcement stays up before the next takes its place. */
const ANNOUNCEMENT_PACE = 8;

/* The card that is up fades in over the one before it, which then hides. */
const CARD_UP =
	"z-10 transition-opacity duration-300 motion-reduce:transition-none";
const CARD_RESTING =
	"invisible opacity-0 [transition:visibility_0s_linear_300ms,opacity_0s_linear_300ms] motion-reduce:transition-none";

/** The ink of the card that is up, for the player laid over it. */
const inkOf = (item: Announcement) =>
	item.kind === "alert"
		? SITE_ALERT_INK_CLASSES[item.alert.color]
		: SITE_ALERT_INK_CLASSES.light;

/**
 * The announcements of one slot as a carousel. Every card is in one stack,
 * so the slot is as tall as its tallest card and the page under it does not
 * jump when the card changes. The step player (the dots that fill, with play
 * and pause) sits over the bottom of the stack and outlives the cards: it
 * moves on by itself, waits while the pointer or the keyboard is on the
 * card, and stays on a card with a video until the visitor moves on.
 */
export function AnnouncementDeck({
	alerts,
	deck,
	onDismiss,
}: {
	alerts: Announcement[];
	deck: Carousel;
	onDismiss: (item: Announcement) => void;
}) {
	const current = alerts[deck.at];
	if (!current) {
		return null;
	}
	const many = alerts.length > 1;
	// Room for the player, which is laid over the stack.
	const room = many ? <div aria-hidden="true" className="mt-3 h-6" /> : null;
	return (
		<div className="relative grid" {...deck.bind}>
			{alerts.map((item, i) => (
				<div
					className={cn(
						"col-start-1 row-start-1 grid min-w-0",
						i === deck.at ? CARD_UP : CARD_RESTING
					)}
					key={announcementKey(item)}
				>
					<AnnouncementCard
						footer={room}
						item={item}
						onDismiss={() => onDismiss(item)}
						resting={i !== deck.at}
					/>
				</div>
			))}
			{many ? (
				<StepPlayer
					className={cn("absolute bottom-4 left-4 z-20", inkOf(current))}
					hold={
						deck.hold || (current.kind === "alert" && hasVideo(current.alert))
					}
					label="Announcements"
					labelOf={(i) => {
						const item = alerts[i];
						const place = `Announcement ${i + 1} of ${alerts.length}`;
						return item ? `${place}: ${announcementTitle(item)}` : place;
					}}
					onPlayingChange={deck.setPlaying}
					onStepChange={deck.setStep}
					pace={ANNOUNCEMENT_PACE}
					playing={deck.playing}
					size="sm"
					step={deck.at}
					steps={alerts.length}
				/>
			) : null}
		</div>
	);
}
