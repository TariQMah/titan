/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { StaffNewsRow } from "@hype/contracts/staff-events-news";

import {
	blankNews,
	DAY_MS,
	NEWS_FIELD,
	newsFormErrors,
	newsFromRow,
	newsInput,
	newsRunAgain,
	shiftUtcInput,
	WEEK_MS, withStartsAt,
} from "./news-form";

// 1 Dec 2026 07:59 in Singapore is still 30 Nov, 23:59 in UTC.
const NOW = new Date("2026-12-01T07:59:30+08:00");

const row = (over: Partial<StaffNewsRow> = {}): StaffNewsRow => ({
	body: "Double XP all weekend.",
	createdAt: null,
	createdBy: null,
	endsAt: "2026-11-20T18:30:15.000Z",
	id: "a".repeat(24),
	link: "https://titan.tf/blog/1",
	startsAt: "2026-11-13T18:30:00.000Z",
	state: "ended",
	title: "Double XP",
	...over,
});

const errorsOf = (values: ReturnType<typeof blankNews>) =>
	Object.fromEntries(
		Object.entries(newsFormErrors(values)).filter(([, message]) => message)
	);

describe("in-game news form", () => {
	test("a new entry starts now (UTC) and runs a week", () => {
		expect(blankNews(NOW)).toEqual({
			body: "",
			endsAt: "2026-12-07T23:59",
			link: "",
			startsAt: "2026-11-30T23:59",
			title: "",
		});
	});

	test("moving From moves To a week after it, unless To was set by hand", () => { const blank = blankNews(NOW); expect(withStartsAt(blank, "2026-12-10T12:00", false).endsAt).toBe("2026-12-17T12:00"); expect(withStartsAt(blank, "2026-12-10T12:00", true).endsAt).toBe(blank.endsAt); }); test("editing shows the stored times in UTC, whatever the browser's zone", () => {
		expect(newsFromRow(row())).toMatchObject({
			endsAt: "2026-11-20T18:30",
			startsAt: "2026-11-13T18:30",
			title: "Double XP",
		});
	});

	test("run again: same text, from now, for as long as before", () => {
		const again = newsRunAgain(row(), NOW);
		expect(again).toMatchObject({
			body: "Double XP all weekend.",
			endsAt: "2026-12-07T23:59",
			link: "https://titan.tf/blog/1",
			startsAt: "2026-11-30T23:59",
			title: "Double XP",
		});
		// Ended straight after it started: a day instead of no time at all.
		const brief = row({ endsAt: "2026-11-13T18:31:00.000Z" });
		expect(newsRunAgain(brief, NOW).endsAt).toBe("2026-12-01T23:59");
	});

	test("quick buttons move a UTC value by a day or a week", () => {
		expect(shiftUtcInput("2026-12-31T23:30", DAY_MS)).toBe("2027-01-01T23:30");
		expect(shiftUtcInput("2026-12-01T00:00", WEEK_MS)).toBe("2026-12-08T00:00");
		expect(shiftUtcInput("", DAY_MS)).toBe("");
	});

	test("errors sit on their fields: To after From, https link, title", () => {
		const good = { ...blankNews(NOW), title: "Hello" };
		expect(errorsOf(good)).toEqual({});
		expect(errorsOf({ ...good, endsAt: good.startsAt })).toEqual({
			[NEWS_FIELD.endsAt]: "To must be after From.",
		});
		expect(errorsOf({ ...good, endsAt: "2026-11-01T00:00" })).toEqual({
			[NEWS_FIELD.endsAt]: "To must be after From.",
		});
		expect(errorsOf({ ...good, endsAt: "", startsAt: "" })).toEqual({
			[NEWS_FIELD.endsAt]: "Enter the date and time it ends.",
			[NEWS_FIELD.startsAt]: "Enter the date and time it starts.",
		});
		for (const link of ["http://titan.tf", "titan.tf/blog", "javascript:1"]) {
			expect(errorsOf({ ...good, link })).toEqual({
				[NEWS_FIELD.link]: "Use a full https:// link, or leave it empty.",
			});
		}
		expect(errorsOf({ ...good, link: " https://titan.tf/blog/1 " })).toEqual(
			{}
		);
		expect(errorsOf({ ...good, title: "   " })).toEqual({
			[NEWS_FIELD.title]: "Give the news a title.",
		});
		expect(errorsOf({ ...good, body: "x".repeat(257) })).toEqual({
			[NEWS_FIELD.body]: "The menu shows at most 256 characters.",
		});
	});

	test("the request carries UTC instants; untouched dates keep their seconds", () => {
		const values = {
			...blankNews(NOW),
			link: " https://titan.tf ",
			title: " Hello ",
		};
		expect(newsInput(values)).toEqual({
			body: "",
			endsAt: "2026-12-07T23:59:00.000Z",
			link: "https://titan.tf",
			startsAt: "2026-11-30T23:59:00.000Z",
			title: "Hello",
		});
		expect(newsInput({ ...values, endsAt: "" })).toBeNull();

		const stored = row();
		const edited = { ...newsFromRow(stored), title: "Triple XP" };
		expect(newsInput(edited, stored)).toMatchObject({
			endsAt: "2026-11-20T18:30:15.000Z",
			startsAt: "2026-11-13T18:30:00.000Z",
			title: "Triple XP",
		});
		// A date staff changed is taken as typed.
		expect(
			newsInput({ ...edited, endsAt: "2026-11-21T10:00" }, stored)?.endsAt
		).toBe("2026-11-21T10:00:00.000Z");
	});
});
