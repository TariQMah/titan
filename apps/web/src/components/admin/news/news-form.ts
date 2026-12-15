// The in-game news form without its markup: starting values, the checks the
// fields show, and the request body. Staff type From and To in UTC; the
// values are `datetime-local` strings read as UTC (`@/lib/utc`). Unit-tested.
import type {
	StaffNewsInput,
	StaffNewsRow,
} from "@hype/contracts/staff-events-news";
import { IN_GAME_NEWS_BODY_MAX } from "@hype/contracts/staff-events-news";

import { fromUtcInputValue, toUtcInputValue } from "@/lib/utc";

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
export const WEEK_MS = 7 * DAY_MS;

export interface NewsFormValues {
	body: string;
	/** `YYYY-MM-DDTHH:mm`, UTC. */
	endsAt: string;
	link: string;
	/** `YYYY-MM-DDTHH:mm`, UTC. */
	startsAt: string;
	title: string;
}

export type NewsFormMode = "new" | "edit" | "again";

/** Field ids of the form (the error of a field is keyed by its id). */
export const NEWS_FIELD = {
	body: "news-body",
	endsAt: "news-ends-at",
	link: "news-link",
	startsAt: "news-starts-at",
	title: "news-title",
} as const;

/** A new entry starts now and runs for a week. */
export function blankNews(now: Date = new Date()): NewsFormValues {
	return {
		body: "",
		endsAt: toUtcInputValue(new Date(now.getTime() + WEEK_MS)),
		link: "",
		startsAt: toUtcInputValue(now),
		title: "",
	};
}

/** Moving From moves To to a week after it, unless To was set by hand. */ export function withStartsAt(values: NewsFormValues, startsAt: string, endsEdited: boolean): NewsFormValues { if (endsEdited) return { ...values, startsAt }; const from = fromUtcInputValue(startsAt); return { ...values, startsAt, endsAt: Number.isNaN(from.getTime()) ? values.endsAt : toUtcInputValue(new Date(from.getTime() + WEEK_MS)) }; } /** Editing keeps everything as it is stored. */
export function newsFromRow(row: StaffNewsRow): NewsFormValues {
	return {
		body: row.body,
		endsAt: toUtcInputValue(row.endsAt),
		link: row.link,
		startsAt: toUtcInputValue(row.startsAt),
		title: row.title,
	};
}

/** Run again: the same text, starting now, for as long as it ran before. */
export function newsRunAgain(
	row: StaffNewsRow,
	now: Date = new Date()
): NewsFormValues {
	const ran = new Date(row.endsAt).getTime() - new Date(row.startsAt).getTime();
	// A run that was ended at once would give no time at all: use a day then.
	const length = ran >= HOUR_MS ? ran : DAY_MS;
	return {
		...newsFromRow(row),
		endsAt: toUtcInputValue(new Date(now.getTime() + length)),
		startsAt: toUtcInputValue(now),
	};
}

/** `value` moved by `ms` (quick buttons); empty or invalid stays as it is. */
export function shiftUtcInput(value: string, ms: number): string {
	const iso = fromUtcInputValue(value);
	return iso ? toUtcInputValue(new Date(new Date(iso).getTime() + ms)) : value;
}

const isHttps = (link: string): boolean => {
	try {
		return new URL(link).protocol === "https:";
	} catch {
		return false;
	}
};

/**
 * What is wrong with the values, keyed by field id (null = fine). Empty
 * required fields are caught by the fields themselves (`required`).
 */
export function newsFormErrors(
	values: NewsFormValues
): Record<string, string | null> {
	const start = fromUtcInputValue(values.startsAt);
	const end = fromUtcInputValue(values.endsAt);
	const link = values.link.trim();
	let endsAt: string | null = null;
	if (!end) {
		endsAt = "Enter the date and time it ends.";
	} else if (start && new Date(end).getTime() <= new Date(start).getTime()) {
		endsAt = "To must be after From.";
	}
	return {
		[NEWS_FIELD.body]:
			values.body.length > IN_GAME_NEWS_BODY_MAX
				? `The menu shows at most ${IN_GAME_NEWS_BODY_MAX} characters.`
				: null,
		[NEWS_FIELD.endsAt]: endsAt,
		[NEWS_FIELD.link]:
			link && !isHttps(link)
				? "Use a full https:// link, or leave it empty."
				: null,
		[NEWS_FIELD.startsAt]: start ? null : "Enter the date and time it starts.",
		[NEWS_FIELD.title]: values.title.trim() ? null : "Give the news a title.",
	};
}

/** The instant of a field; an untouched field keeps the stored seconds. */
const instantOf = (value: string, stored?: string): string | null =>
	stored && toUtcInputValue(stored) === value
		? new Date(stored).toISOString()
		: fromUtcInputValue(value);

/**
 * The request body, or null while a date is missing or invalid. `stored` is
 * the entry being edited: a date staff did not touch is sent back unchanged.
 */
export function newsInput(
	values: NewsFormValues,
	stored?: Pick<StaffNewsRow, "endsAt" | "startsAt">
): StaffNewsInput | null {
	const startsAt = instantOf(values.startsAt, stored?.startsAt);
	const endsAt = instantOf(values.endsAt, stored?.endsAt);
	if (!(startsAt && endsAt)) {
		return null;
	}
	return {
		body: values.body,
		endsAt,
		link: values.link.trim(),
		startsAt,
		title: values.title.trim(),
	};
}
