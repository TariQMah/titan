"use client";

// The comment's "…" menu (copy, report, delete) and the dialogs it opens: a
// chunk of its own, loaded on the first press or long-press (comment-item.tsx).
import { Button } from "@hype/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import { useMutation } from "@tanstack/react-query";
import { CopyIcon, EllipsisIcon, FlagIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { ReportContentDialog } from "@/components/support/report-content-dialog";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { errorToast } from "./feedback";
import type { FeedComment } from "./types";

/** The comment's menu (copy, report, delete) and the dialogs it opens. */
export function CommentMenu({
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
	const [confirm, setConfirm] = useState(false);
	const [reporting, setReporting] = useState(false);
	const remove = useMutation({
		mutationFn: () => api.delete(`/api/social/comments/${comment.id}`),
		onError: (error) => errorToast(error),
		onSuccess: () => {
			toast.success("Comment deleted");
			onDeleted();
		},
	});
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(comment.message);
			toast.success("Copied");
		} catch {
			toast.error("Couldn't copy the comment");
		}
	};
	return (
		<>
			<DropdownMenu onOpenChange={onOpenChange} open={open}>
				<DropdownMenuTrigger
					render={
						<Button
							aria-label="Comment actions"
							className="text-muted-foreground shrink-0"
							data-tap=""
							size="icon-xs"
							variant="ghost"
						/>
					}
				>
					<EllipsisIcon />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end">
					<DropdownMenuItem onClick={copy}>
						<CopyIcon /> Copy text
					</DropdownMenuItem>
					{comment.canReport ? (
						<DropdownMenuItem onClick={() => setReporting(true)}>
							<FlagIcon /> Report
						</DropdownMenuItem>
					) : null}
					{comment.canDelete ? (
						<DropdownMenuItem
							onClick={() => setConfirm(true)}
							variant="destructive"
						>
							<Trash2Icon /> Delete
						</DropdownMenuItem>
					) : null}
				</DropdownMenuContent>
			</DropdownMenu>
			<ConfirmDialog
				confirmLabel="Delete"
				description="This comment will be removed from the post."
				destructive
				onConfirm={() => remove.mutate()}
				onOpenChange={setConfirm}
				open={confirm}
				title="Delete comment?"
			/>
			<ReportContentDialog
				onOpenChange={setReporting}
				open={reporting}
				targetId={comment.id}
				type="comment"
			/>
		</>
	);
}
