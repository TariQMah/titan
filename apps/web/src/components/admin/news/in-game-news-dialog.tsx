"use client";

import type { StaffNewsRow } from "@hype/contracts/staff-events-news";
import {
	IN_GAME_NEWS_BODY_MAX,
	IN_GAME_NEWS_TITLE_MAX,
} from "@hype/contracts/staff-events-news";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
} from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Textarea } from "@hype/ui/components/textarea";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useFormErrors } from "@/hooks/use-form-errors";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { toUtcInputValue } from "@/lib/utc";

import { MenuPreview } from "./menu-preview";
import type { NewsFormMode, NewsFormValues } from "./news-form";
import {
	blankNews,
	DAY_MS,
	NEWS_FIELD,
	newsFormErrors,
	newsFromRow,
	newsInput,
	newsRunAgain,
	shiftUtcInput, withStartsAt,
	WEEK_MS,
} from "./news-form";
import { UtcDateTimeField } from "./utc-field";

export const GAME_NEWS_KEY = ["admin", "news", "game"] as const;

/** What the dialog is open for; `row` is the entry edited or run again. */
export type NewsEditor =
	| { mode: "new" }
	| { mode: "edit" | "again"; row: StaffNewsRow };

const COPY: Record<
	NewsFormMode,
	{ done: string; hint: string; submit: string; title: string }
> = {
	again: {
		done: "News is running again",
		hint: "Creates a new entry with the same text. The old one stays in the list as ended.",
		submit: "Run again",
		title: "Run this news again",
	},
	edit: {
		done: "News saved",
		hint: "Changes show in game as soon as the servers read the feed again.",
		submit: "Save changes",
		title: "Edit in-game news",
	},
	new: {
		done: "News created",
		hint: "Players see it in the in-game news menu between From and To.",
		submit: "Create news",
		title: "New in-game news",
	},
};

const startOf = (editor: NewsEditor): NewsFormValues => {
	if (editor.mode === "new") {
		return blankNews();
	}
	return editor.mode === "edit"
		? newsFromRow(editor.row)
		: newsRunAgain(editor.row);
};

function NewsForm({
	editor,
	onDone,
}: {
	editor: NewsEditor;
	onDone: () => void;
}) {
	const queryClient = useQueryClient();
	const form = useFormErrors();
	const [values, setValues] = useState<NewsFormValues>(() => startOf(editor));
	const [endsEdited, setEndsEdited] = useState(editor.mode === "edit"); const copy = COPY[editor.mode];
	const stored = editor.mode === "edit" ? editor.row : undefined;

	const set = (key: keyof NewsFormValues, id: string) => (value: string) => {
		if (key === "endsAt") setEndsEdited(true); setValues((v) => (key === "startsAt" ? withStartsAt(v, value, endsEdited) : { ...v, [key]: value }));
		form.clear(id);
		if (key === "startsAt") {
			// "To must be after From" may no longer be true.
			form.clear(NEWS_FIELD.endsAt);
		}
	};

	const save = useMutation({
		mutationFn: () => {
			const input = newsInput(values, stored);
			if (!input) {
				throw new Error("Enter both dates.");
			}
			return stored
				? api.patch(`/api/servers/admin/news/${stored.id}`, input)
				: api.post("/api/servers/admin/news", input);
		},
		onError: (error) =>
			toast.error(
				error instanceof ApiError || error instanceof Error
					? error.message
					: "Could not save the news"
			),
		onSuccess: () => {
			toast.success(copy.done);
			queryClient.invalidateQueries({ queryKey: GAME_NEWS_KEY });
			onDone();
		},
	});

	const left = IN_GAME_NEWS_BODY_MAX - values.body.length;
	return (
		<form
			className="space-y-4"
			noValidate
			onSubmit={form.onSubmit(
				() => save.mutate(),
				() => newsFormErrors(values)
			)}
		>
			<DialogHeader>
				<DialogTitle>{copy.title}</DialogTitle>
				<DialogDescription>{copy.hint}</DialogDescription>
			</DialogHeader>
			<FieldGroup>
				<Field>
					<FieldLabel htmlFor={NEWS_FIELD.title}>Title</FieldLabel>
					<Input
						id={NEWS_FIELD.title}
						maxLength={IN_GAME_NEWS_TITLE_MAX}
						onChange={(e) => set("title", NEWS_FIELD.title)(e.target.value)}
						placeholder="Double XP weekend"
						required
						value={values.title}
						{...form.invalid(NEWS_FIELD.title)}
					/>
					{form.error(NEWS_FIELD.title)}
				</Field>
				<Field>
					<FieldLabel htmlFor={NEWS_FIELD.body}>Message</FieldLabel>
					<Textarea
						id={NEWS_FIELD.body}
						maxLength={IN_GAME_NEWS_BODY_MAX}
						onChange={(e) => set("body", NEWS_FIELD.body)(e.target.value)}
						placeholder={
							"Earn double XP on every server.\nFriday to Sunday, all maps."
						}
						rows={5}
						value={values.body}
						{...form.invalid(NEWS_FIELD.body)}
					/>
					<FieldDescription className="flex justify-between gap-3">
						<span>
							Break the lines yourself: the in-game menu does not wrap text.
						</span>
						<span
							className={cn(
								"shrink-0 tabular-nums",
								left <= 16 && "text-warning font-medium"
							)}
						>
							{values.body.length}/{IN_GAME_NEWS_BODY_MAX}
						</span>
					</FieldDescription>
					{form.error(NEWS_FIELD.body)}
				</Field>
				<MenuPreview body={values.body} title={values.title} />
				<Field>
					<FieldLabel htmlFor={NEWS_FIELD.link}>Link (optional)</FieldLabel>
					<Input
						id={NEWS_FIELD.link}
						inputMode="url"
						maxLength={500}
						onChange={(e) => set("link", NEWS_FIELD.link)(e.target.value)}
						placeholder="https://titan.tf/blog/…"
						value={values.link}
						{...form.invalid(NEWS_FIELD.link)}
					/>
					{form.error(NEWS_FIELD.link)}
				</Field>
				<div className="grid gap-5 sm:grid-cols-2">
					<UtcDateTimeField
						error={form.error(NEWS_FIELD.startsAt)}
						id={NEWS_FIELD.startsAt}
						invalid={form.invalid(NEWS_FIELD.startsAt)}
						label="From"
						onChange={set("startsAt", NEWS_FIELD.startsAt)}
						quick={[
							{
								hint: "Set From to now",
								label: "Now",
								value: () => toUtcInputValue(new Date()),
							},
							{
								hint: "Set From to one day from now",
								label: "+1 day",
								value: () => toUtcInputValue(new Date(Date.now() + DAY_MS)),
							},
							{
								hint: "Set From to one week from now",
								label: "+1 week",
								value: () => toUtcInputValue(new Date(Date.now() + WEEK_MS)),
							},
						]}
						value={values.startsAt}
					/>
					<UtcDateTimeField
						error={form.error(NEWS_FIELD.endsAt)}
						id={NEWS_FIELD.endsAt}
						invalid={form.invalid(NEWS_FIELD.endsAt)}
						label="To"
						onChange={set("endsAt", NEWS_FIELD.endsAt)}
						quick={[
							{
								hint: "Set To to one day after From",
								label: "From +1 day",
								value: () => shiftUtcInput(values.startsAt, DAY_MS),
							},
							{
								hint: "Set To to one week after From",
								label: "From +1 week",
								value: () => shiftUtcInput(values.startsAt, WEEK_MS),
							},
						]}
						value={values.endsAt}
					/>
				</div>
			</FieldGroup>
			<DialogFooter className="border-t-0">
				<Button onClick={onDone} type="button" variant="secondary">
					Cancel
				</Button>
				<Button disabled={save.isPending} type="submit">
					{save.isPending ? "Saving" : copy.submit}
				</Button>
			</DialogFooter>
		</form>
	);
}

/** Create, edit or re-run one in-game news entry. `editor` null = closed. */
export function InGameNewsDialog({
	editor,
	onClose,
}: {
	editor: NewsEditor | null;
	onClose: () => void;
}) {
	return (
		<Dialog
			onOpenChange={(open) => {
				if (!open) {
					onClose();
				}
			}}
			open={editor !== null}
		>
			<DialogContent className="sm:max-w-xl">
				{editor ? <NewsForm editor={editor} onDone={onClose} /> : null}
			</DialogContent>
		</Dialog>
	);
}
