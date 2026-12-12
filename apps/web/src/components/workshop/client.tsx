"use client";

import { Button } from "@hype/ui/components/button";
import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@hype/ui/components/tabs";
import { Textarea } from "@hype/ui/components/textarea";
import {
	useInfiniteQuery,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { useState } from "react";
import type { TriggerElement } from "@/components/core/lazy-dialog";
import {
	preloadChunk,
	useLazyDialogState,
	useLazyDialogTrigger,
} from "@/components/core/lazy-dialog";
import { Prose } from "@/components/site/prose";
import { QueryView } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { CommentBox, CommentBoxActions } from "@/components/social/comment-box";
import { MarkdownEditor as CommentEditor } from "@/components/social/markdown-editor";
import { PreviewProse } from "@/components/support/markdown-editor";
import { useMe } from "@/hooks/use-me";
import { ApiError, api } from "@/lib/api-client";
import { isTagEnd } from "@/lib/keys";
import { toast } from "@/lib/toast";
import type { ReasonDialogText } from "./reason-dialog-view";
import { AuthorChip } from "./shared";
import type { CommentItem, CommentPage } from "./types";

/** Layout only: a short thread, never shown. Empty avatars load no picture. */
const SAMPLE_COMMENTS: CommentItem[] = [0, 1, 2].map((n) => ({
	author: {
		avatar: "",
		id: `sample-${n}`,
		level: 24 + n,
		name: "Scoutmaster",
		nameColor: "",
		steamId: null,
	},
	createdAt: "2026-12-01T12:00:00.000Z",
	id: `sample-${n}`,
	messageHtml:
		"<p>Looks great. The second half could be a little shorter, but I would vote for it as it is.</p>",
}));

/** Human message for a failed API call. */
export function errorMessage(error: unknown): string {
	if (error instanceof ApiError) {
		if (error.code === "VALIDATION_ERROR") {
			const fields = (
				error.details as { fieldErrors?: Record<string, string[]> } | undefined
			)?.fieldErrors;
			const first = fields ? Object.entries(fields)[0] : undefined;
			if (first) {
				return `${first[0]}: ${first[1]?.[0] ?? "invalid"}`;
			}
		}
		return error.message;
	}
	return "Something went wrong";
}

/** Markdown textarea with a server-rendered (sanitized) live preview tab. */
export function MarkdownEditor({
	value,
	onChange,
	placeholder,
	rows = 6,
	id,
}: {
	value: string;
	onChange: (value: string) => void;
	placeholder?: string;
	rows?: number;
	id?: string;
}) {
	const [preview, setPreview] = useState<string | null>(null);
	const render = useMutation({
		mutationFn: (markdown: string) =>
			api.post<{ html: string }>("/api/workshop/preview", { markdown }),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: (data) => setPreview(data.html),
	});
	return (
		<Tabs
			defaultValue="write"
			onValueChange={(tab) => {
				if (tab === "preview") {
					render.mutate(value);
				}
			}}
		>
			<TabsList>
				<TabsTrigger value="write">Write</TabsTrigger>
				<TabsTrigger value="preview">Preview</TabsTrigger>
			</TabsList>
			<TabsContent value="write">
				<Textarea
					// Named by an external Label (htmlFor = id), else by its prompt.
					aria-label={id ? undefined : (placeholder ?? "Description")}
					id={id}
					onChange={(e) => onChange(e.target.value)}
					placeholder={placeholder ?? "Markdown supported"}
					rows={rows}
					value={value}
				/>
			</TabsContent>
			<TabsContent value="preview">
				<div className="min-h-24 rounded-lg border p-3">
					<PreviewProse html={render.isPending ? null : (preview ?? "")} />
				</div>
			</TabsContent>
		</Tabs>
	);
}

function CommentComposer({
	postPath,
	onPosted,
}: {
	postPath: string;
	onPosted: () => void;
}) {
	const [message, setMessage] = useState("");
	const post = useMutation({
		mutationFn: () => api.post(postPath, { message }),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: () => {
			setMessage("");
			toast.success("Your comment has been posted.");
			onPosted();
		},
	});
	// The Home composer's card, like comments everywhere else.
	return (
		<CommentBox>
			<CommentEditor
				actions={
					<CommentBoxActions
						canSend={Boolean(message.trim())}
						hasDraft={message.length > 0}
						onCancel={() => setMessage("")}
						onSend={() => post.mutate()}
						pending={post.isPending}
					/>
				}
				minimal
				onChange={setMessage}
				placeholder="Leave a comment…"
				rows={1}
				value={message}
			/>
		</CommentBox>
	);
}

/**
 * Discussion thread (oldest first, cursor paginated) with composer, for votes
 * and workshop submissions. `initial` is the server-rendered first page.
 */
export function CommentsSection({
	path,
	count,
	initial,
	onPosted,
}: {
	/** `/api/workshop/{votes|submissions}/:id/comments` (GET + POST). */
	path: string;
	/** Total comments (from the detail response). */
	count: number;
	initial?: CommentPage | null;
	onPosted: () => void;
}) {
	const { data: me } = useMe();
	const queryClient = useQueryClient();
	const queryKey = ["workshop", "comments", path];
	const query = useInfiniteQuery({
		getNextPageParam: (last: CommentPage) => last.nextCursor ?? undefined,
		initialData: initial
			? { pageParams: [undefined], pages: [initial] }
			: undefined,
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) =>
			api.get<CommentPage>(path, { cursor: pageParam }),
		queryKey,
	});
	// biome-ignore lint/suspicious/noUnnecessaryConditions: data stays undefined until the first page loads when there is no server-rendered `initial`.
	const comments = query.data?.pages.flatMap((page) => page.items);
	return (
		<section className="space-y-4">
			<h2 className="text-sm font-medium">
				Discussion <span className="text-muted-foreground">({count})</span>
			</h2>
			<QueryView
				data={comments}
				empty={
					<p className="text-muted-foreground text-sm">
						No comments yet. Start the discussion.
					</p>
				}
				error={query.error}
				errorTitle="Couldn't load comments"
				isEmpty={(items) => items.length === 0}
				label="Loading comments"
				loading={query.isPending}
				onRetry={() => query.refetch()}
				sample={SAMPLE_COMMENTS}
			>
				{(items) => (
					<ul className="divide-y rounded-lg border">
						{items.map((c) => (
							<li className="space-y-2 p-3" key={c.id}>
								<div className="flex items-center justify-between gap-2">
									<AuthorChip
										author={c.author}
										subtitle={`Level ${c.author.level}`}
									/>
									<time
										className="text-muted-foreground shrink-0 text-xs"
										dateTime={c.createdAt}
										suppressHydrationWarning
									>
										<RelativeTime date={c.createdAt} />
									</time>
								</div>
								<Prose html={c.messageHtml} />
							</li>
						))}
					</ul>
				)}
			</QueryView>
			{query.hasNextPage ? (
				<Button
					disabled={query.isFetchingNextPage}
					onClick={() => query.fetchNextPage()}
					size="sm"
					variant="outline"
				>
					Load more
				</Button>
			) : null}
			{me ? (
				<CommentComposer
					onPosted={() => {
						queryClient.invalidateQueries({ queryKey });
						onPosted();
					}}
					postPath={path}
				/>
			) : (
				<SteamSignInButton label="Login via Steam to Comment" />
			)}
		</section>
	);
}

const loadReasonView = () => import("./reason-dialog-view");

/* The dialog's code loads on first open (components/core/lazy-dialog.tsx). */
const ReasonDialogView = dynamic(
	() => loadReasonView().then((m) => m.ReasonDialogView),
	{ ssr: false }
);

/** Confirmation dialog that asks for a reason (close / delete). */
export function ReasonDialog({
	trigger,
	onConfirm,
	...text
}: ReasonDialogText & {
	trigger: TriggerElement;
	onConfirm: (reason: string) => void;
}) {
	const { isOpen, mounted, setOpen } = useLazyDialogState();
	const opener = useLazyDialogTrigger({
		isOpen,
		onOpen: () => setOpen(true),
		preload: preloadChunk(loadReasonView),
		trigger,
	});
	return (
		<>
			{opener.node}
			{mounted ? (
				<ReasonDialogView
					{...text}
					finalFocus={opener.ref}
					onConfirm={onConfirm}
					open={isOpen}
					setOpen={setOpen}
				/>
			) : null}
		</>
	);
}

/** Editable list of strings (options, tags, …). */
export function StringListInput({
	values,
	onChange,
	placeholder,
	addLabel = "Add more",
	disabled,
	min = 0,
}: {
	values: string[];
	onChange: (values: string[]) => void;
	placeholder?: (index: number) => string;
	addLabel?: string;
	disabled?: boolean;
	min?: number;
}) {
	return (
		<div className="space-y-2">
			{values.map((value, index) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: rows are positional and have no identity
				<div className="flex gap-2" key={index}>
					<input
						aria-label={placeholder?.(index) || `Option ${index + 1}`}
						className="bg-input focus-visible:border-ring focus-visible:ring-ring dark:bg-input/30 h-8 w-full rounded-lg border border-transparent px-2.5 text-sm outline-none focus-visible:ring-3 disabled:opacity-50"
						disabled={disabled}
						onChange={(e) =>
							onChange(values.map((v, i) => (i === index ? e.target.value : v)))
						}
						placeholder={placeholder?.(index)}
						value={value}
					/>
					<Button
						aria-label="Remove"
						disabled={disabled || values.length <= min}
						onClick={() => onChange(values.filter((_, i) => i !== index))}
						size="icon"
						type="button"
						variant="ghost"
					>
						×
					</Button>
				</div>
			))}
			<Button
				disabled={disabled}
				onClick={() => onChange([...values, ""])}
				size="sm"
				type="button"
				variant="outline"
			>
				{addLabel}
			</Button>
		</div>
	);
}

/** Comma/enter separated tag editor. */
export function TagsInput({
	value,
	onChange,
}: {
	value: string[];
	onChange: (tags: string[]) => void;
}) {
	const [draft, setDraft] = useState("");
	const commit = () => {
		const tags = draft
			.split(",")
			.map((t) => t.trim())
			.filter((t) => t && !value.includes(t));
		if (tags.length) {
			onChange([...value, ...tags].slice(0, 20));
		}
		setDraft("");
	};
	return (
		<div className="bg-input flex min-h-8 flex-wrap items-center gap-1 rounded-lg border border-transparent px-1.5 py-1">
			{value.map((tag) => (
				<button
					className="bg-secondary rounded-md px-1.5 py-0.5 text-xs hover:line-through"
					key={tag}
					onClick={() => onChange(value.filter((t) => t !== tag))}
					type="button"
				>
					{tag} ×
				</button>
			))}
			<input
				aria-label="Add tag"
				className="h-6 min-w-24 flex-1 bg-transparent px-1 text-sm outline-none"
				onBlur={commit}
				onChange={(e) => setDraft(e.target.value)}
				onKeyDown={(e) => {
					if (isTagEnd(e)) {
						e.preventDefault();
						commit();
					} else if (e.key === "Backspace" && !draft && value.length) {
						onChange(value.slice(0, -1));
					}
				}}
				placeholder={value.length ? "" : "Add tags…"}
				value={draft}
			/>
		</div>
	);
}
