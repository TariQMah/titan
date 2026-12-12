/// <reference types="bun" />
// The site footer shows under the public reading pages only: never on the
// app pages, the editors or the signed-in home.
import { describe, expect, test } from "bun:test";

import { hasPublicFooter } from "./public-footer";

describe("hasPublicFooter", () => {
	test.each([
		"/help",
		"/help/topics/trading",
		"/help/article/12",
		"/support",
		"/support/report",
		"/apply",
		"/sponsorship",
		"/startups",
		"/downloads",
		"/formatting",
		"/return-of-the-legends",
		"/blog",
		"/blog/abc123",
		"/patches",
		"/patches/42",
		"/help/",
	])("%s ends with the footer", (path) => {
		expect(hasPublicFooter(path)).toBe(true);
	});

	test.each([
		null,
		"/",
		"/home",
		"/chat",
		"/forum",
		"/market",
		"/events",
		"/blog/new",
		"/blog/abc123/edit",
		"/patches/new",
		"/patches/42/edit",
		"/help/new",
		"/help/article/12/edit",
		"/apply/candidates",
		"/apply/candidates/7",
		"/startups/billing",
		"/startups/servers/3",
		"/settings",
	])("%s has no footer", (path) => {
		expect(hasPublicFooter(path)).toBe(false);
	});
});
