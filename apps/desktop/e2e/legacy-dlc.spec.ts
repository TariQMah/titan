// The retired Titan 2 DLC notice, against the browser mock (`?mock=legacy-dlc`).
import { expect, test } from "@playwright/test";

import { open, seriousViolations, watch } from "./helpers";

test.describe("old Titan 2 DLC", () => {
	test("is moved out of tf/custom once, with Undo; then only offered", async ({
		page,
	}) => {
		const problems = watch(page);
		await open(page, "content", ["legacy-dlc", "no-auto-update"]);
		const moved = page.getByText(
			/^Old Titan 2 DLC moved to tf\/custom\/_titan_backup_\S+ \(2 items, /u
		);
		await expect(moved).toBeVisible();
		expect(await seriousViolations(page)).toEqual([]);

		// No leftover entries on the Custom page.
		await page
			.getByRole("button", { exact: true, name: "Custom folder" })
			.click();
		await expect(page.getByRole("heading", { level: 1 })).toHaveText(
			"Custom folder"
		);
		await expect(page.getByText("Titan DLC", { exact: true })).toHaveCount(0);
		await expect(page.getByText("Titan-DLC-main", { exact: true })).toHaveCount(
			0
		);

		await page.getByRole("button", { exact: true, name: "Content" }).click();
		await page.getByRole("button", { name: "Undo" }).click();
		await expect(
			page.getByText("Moved the old Titan 2 DLC back to tf/custom")
		).toBeVisible();
		const offer = page.getByText(
			"Old Titan 2 DLC in tf/custom: Titan DLC, Titan-DLC-main",
			{ exact: false }
		);
		await expect(offer).toBeVisible();
		await page.getByRole("button", { name: "Move to backup" }).click();
		await expect(moved).toBeVisible();
		await page.getByRole("button", { name: "Dismiss" }).click();
		await expect(moved).toHaveCount(0);
		await expect(offer).toHaveCount(0);
		expect(problems).toEqual([]);
	});

	test("is checked at launch on any page, then Titan content is downloaded fresh", async ({
		page,
	}) => {
		test.setTimeout(90_000);
		const problems = watch(page);
		await open(page, "servers", ["legacy-dlc", "no-auto-update"]);
		await expect(
			page.getByText(/^Old Titan 2 DLC moved to tf\/custom\/_titan_backup_/u)
		).toBeVisible();
		await expect(
			page.getByText(/Downloading a fresh copy of Titan content…$/u)
		).toBeVisible();
		await expect(
			page.getByText(/Downloaded a fresh copy of Titan content\.$/u)
		).toBeVisible({ timeout: 60_000 });
		expect(await seriousViolations(page)).toEqual([]);

		// Every pack, the one that was current included, came down again.
		await page.getByRole("button", { exact: true, name: "Content" }).click();
		await expect(page.getByText("Up to date", { exact: true })).toHaveCount(3);
		expect(problems).toEqual([]);
	});

	test("nothing shows without old DLC", async ({ page }) => {
		await open(page, "content", ["no-auto-update"]);
		await page.waitForLoadState("networkidle");
		await expect(page.getByText(/Old Titan 2 DLC/u)).toHaveCount(0);
	});
});
