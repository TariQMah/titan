"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { EllipsisIcon, ReplyIcon } from "lucide-react";
import { lazy, Suspense, useState, useTransition } from "react";
import { preloadChunk, useOpenedOnce } from "@/components/core/lazy-dialog";
import { Prose } from "@/components/site/prose";
import { AuthorAvatar, AuthorLine } from "./author";
import { AuthorLiked, PostAuthorBadge } from "./author-marks";
import { useCommentGestures } from "./comment-gestures";
import { isPendingComment } from "./comment-threads";
import { LikeButton } from "./like-button";
import { TimeAgo } from "./time-ago";
import type { AuthorSummary, FeedComment } from "./types";

const loadMenu = () => import("./comment-menu");
const CommentMenu = lazy(() =>
	loadMenu().then((m) => ({ default: m.CommentMenu }))
);
const preloadMenu = preloadChunk(loadMenu);

/**
 * `page`: the post's own page. `inline`: under a post in the feed. `sheet`:
 * the phone's comments sheet.
 */
export type CommentsLayout = "page" | "inline" | "sheet";

/**
 * The round reply mark that shows behind a comment as it slides right; it
 * fills in once letting go would answer.
 */
function SwipeHint({ offset, armed }: { offset: number; armed: boolean }) {
	if (offset <= 0) {
		return null;
	}
	return (
		<span
			aria-hidden="true"
			className={cn(
				"absolute top-1/2 left-1 flex size-8 -translate-y-1/2 items-center justify-center rounded-full transition-colors duration-150",
				armed ? "bg-foreground text-background" : "bg-muted text-foreground/60"
			)}
			style={{ opacity: Math.min(1, offset / 40) }}
		>
			<ReplyIcon className="size-4" />
		</span>
	);
}

/** The button drawn until the menu's code is in; the menu draws the same one. */
function MenuButton(props: { "aria-expanded": boolean; onClick?: () => void }) {
	return (
		<Button
			{...props}
			aria-haspopup="menu"
			aria-label="Comment actions"
			className="text-muted-foreground shrink-0"
			data-tap=""
			onFocus={preloadMenu}
			onPointerEnter={preloadMenu}
			size="icon-xs"
			variant="ghost"
		>
			<EllipsisIcon />
		</Button>
	);
}

/**
 * The comment's menu (comment-menu.tsx), loaded the first time it opens: by a
 * press on its button or a long-press on the comment. The press is a
 * transition, so the button stays put (and focused) while the chunk arrives.
 */
function CommentMenuSlot({
	comment,
	open,
	onOpenChange,
	onDeleted,
}: {
	comment: FeedComment;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onDeleted: () => void;
}) {
	const mounted = useOpenedOnce(open);
	const [loading, startLoading] = useTransition();
	return (
		<Suspense fallback={<MenuButton aria-expanded />}>
			{mounted ? (
				<CommentMenu
					comment={comment}
					onDeleted={onDeleted}
					onOpenChange={onOpenChange}
					open={open}
				/>
			) : (
				<MenuButton
					aria-expanded={loading}
					onClick={() => startLoading(() => onOpenChange(true))}
				/>
			)}
		</Suspense>
	);
}

/** Like and Reply under a comment, and the post author's like mark. */
function CommentActions({
	comment,
	postAuthor,
	viewerIsPostAuthor,
	canReply,
	onReply,
}: {
	comment: FeedComment;
	postAuthor: AuthorSummary | null;
	viewerIsPostAuthor: boolean;
	canReply: boolean;
	onReply: (comment: FeedComment) => void;
}) {
	// The author's own like shows on their photo at once, not after a reload.
	const [authorLiked, setAuthorLiked] = useState(comment.likedByPostAuthor);
	return (
		<div
			className="text-muted-foreground mt-1 -ml-2 flex items-center gap-1"
			data-comment-actions=""
		>
			<LikeButton
				endpoint={`/api/social/comments/${comment.id}/like`}
				initialCount={comment.likeCount}
				initialLiked={comment.liked}
				onLikedChange={
					viewerIsPostAuthor && !comment.byPostAuthor
						? setAuthorLiked
						: undefined
				}
			/>
			{canReply ? (
				<Button
					aria-label={`Reply to ${comment.author.name}`}
					data-tap=""
					onClick={() => onReply(comment)}
					size="xs"
					variant="ghost"
				>
					<ReplyIcon />
					Reply
				</Button>
			) : null}
			{postAuthor && authorLiked ? (
				<AuthorLiked
					author={postAuthor}
					className="ml-1"
					fresh={!comment.likedByPostAuthor}
				/>
			) : null}
		</div>
	);
}

export function CommentItem({
	comment,
	layout,
	nested = false,
	postAuthor,
	viewerIsPostAuthor,
	canReply,
	onReply,
	onDeleted,
}: {
	comment: FeedComment;
	layout: CommentsLayout;
	/** A reply, drawn under its comment. */
	nested?: boolean;
	/** Who wrote the post (null: a news or system post). */
	postAuthor: AuthorSummary | null;
	viewerIsPostAuthor: boolean;
	canReply: boolean;
	onReply: (comment: FeedComment) => void;
	onDeleted: () => void;
}) {
	const [menu, setMenu] = useState(false);
	const pending = isPendingComment(comment);
	const gestures = useCommentGestures({
		canSwipe: canReply && !pending,
		onLongPress: () => setMenu(true),
		onSwipe: () => onReply(comment),
	});
	const page = layout === "page";
	const sheet = layout === "sheet";
	// The sheet follows the phone apps: 28px photos at every depth.
	const avatarSize =
		sheet || !(nested || layout === "inline") ? "default" : "sm";
	const avatarClass = sheet ? "size-7" : undefined;
	const metaText = sheet ? "text-[13px]" : "text-xs";
	if (pending) {
		return (
			<li
				aria-busy="true"
				className={cn(
					"flex gap-3 py-2 opacity-60",
					page && "px-4 py-3",
					layout === "sheet" && "px-4",
					nested && "pl-0"
				)}
				data-comment=""
				data-comment-id={comment.id}
			>
				<AuthorAvatar
					author={comment.author}
					className={avatarClass}
					size={avatarSize}
				/>
				<div className="min-w-0 flex-1">
					<div
						className={cn(
							"text-muted-foreground flex min-w-0 items-center gap-1.5",
							metaText
						)}
					>
						<AuthorLine author={comment.author} />
						<span aria-hidden="true">·</span>
						<span>Posting…</span>
					</div>
					<p className="mt-0.5 text-sm break-words whitespace-pre-wrap">
						{comment.message}
					</p>
				</div>
			</li>
		);
	}
	return (
		<li
			className={cn(
				"target:bg-brand/10 relative flex touch-pan-y scroll-mt-24 gap-3 rounded-2xl transition-colors",
				page ? "hover:bg-muted/50 px-4 py-3" : "py-2",
				sheet && "px-4",
				nested && "pl-0"
			)}
			data-comment=""
			data-comment-id={comment.id}
			id={`comment-${comment.id}`}
			{...gestures.handlers}
		>
			<SwipeHint armed={gestures.armed} offset={gestures.offset} />
			<div
				className={cn(
					"flex min-w-0 flex-1 gap-3",
					gestures.offset === 0 &&
						"transition-transform duration-200 ease-out motion-reduce:transition-none"
				)}
				style={
					gestures.offset > 0
						? { transform: `translateX(${gestures.offset}px)` }
						: undefined
				}
			>
				<AuthorAvatar
					author={comment.author}
					className={avatarClass}
					size={avatarSize}
				/>
				<div className="min-w-0 flex-1">
					<div className="flex items-center justify-between gap-2">
						<div
							className={cn(
								"text-muted-foreground flex min-w-0 items-center gap-1.5",
								metaText
							)}
						>
							<AuthorLine author={comment.author} />
							{comment.byPostAuthor ? <PostAuthorBadge /> : null}
							<span aria-hidden="true">·</span>
							<TimeAgo
								className="shrink-0 whitespace-nowrap"
								date={comment.createdAt}
							/>
						</div>
						<CommentMenuSlot
							comment={comment}
							onDeleted={onDeleted}
							onOpenChange={setMenu}
							open={menu}
						/>
					</div>
					<Prose
						className={cn("mt-0.5", page && "text-[15px]")}
						html={comment.html}
					/>
					<CommentActions
						canReply={canReply}
						comment={comment}
						onReply={onReply}
						postAuthor={postAuthor}
						viewerIsPostAuthor={viewerIsPostAuthor}
					/>
				</div>
			</div>
		</li>
	);
}
