"use client";

import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Textarea } from "@hype/ui/components/textarea";
import type { RefObject } from "react";
import { useState } from "react";

export interface ReasonDialogText {
	confirmLabel: string;
	description?: string;
	extraAction?: { label: string; onConfirm: (reason: string) => void };
	pending?: boolean;
	title: string;
}

/**
 * The workshop's reason dialog itself (close / delete), a chunk of its own:
 * ReasonDialog (client.tsx) loads it the first time the dialog opens.
 */
export function ReasonDialogView({
	confirmLabel,
	description,
	extraAction,
	finalFocus,
	onConfirm,
	open,
	pending,
	setOpen,
	title,
}: ReasonDialogText & {
	/** Where focus goes on close (the trigger). */
	finalFocus?: RefObject<HTMLElement | null>;
	onConfirm: (reason: string) => void;
	open: boolean;
	setOpen: (open: boolean) => void;
}) {
	const [reason, setReason] = useState("");
	return (
		<Dialog onOpenChange={setOpen} open={open}>
			<DialogContent finalFocus={finalFocus}>
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
					{description ? (
						<DialogDescription>{description}</DialogDescription>
					) : null}
				</DialogHeader>
				<Textarea
					aria-label="Reason"
					onChange={(e) => setReason(e.target.value)}
					placeholder="Reason"
					rows={3}
					value={reason}
				/>
				<DialogFooter>
					<DialogClose render={<Button variant="ghost">Cancel</Button>} />
					{extraAction ? (
						<Button
							disabled={pending}
							onClick={() => extraAction.onConfirm(reason)}
							variant="destructive"
						>
							{extraAction.label}
						</Button>
					) : null}
					<Button
						disabled={pending}
						onClick={() => onConfirm(reason)}
						variant="destructive"
					>
						{confirmLabel}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
