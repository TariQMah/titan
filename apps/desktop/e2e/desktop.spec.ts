// Desktop UI against the browser mock (`?mock=` scenarios in src/lib/mock.ts)
// at the minimum window size (900×600). Guards the round-3 fixes: console
// errors, axe, busy installs, settings inputs, error states, layout.
import { expect, test } from "@playwright/test";

import { open, seriousViolations, watch } from "./helpers";

const PAGES = [
	"content",
	"custom",
	"servers",
	"chat",
	"account",
	"settings",
] as const;

test.describe("every page", () => {
	for (const id of PAGES) {
		test(`${id}: no console errors, 404s or serious axe violations`, async ({
			page,
		}) => {
			const problems = watch(page);
			await open(page, id, ["no-auto-update", "signed-in"]);
			// Let queries settle.
			await page.waitForLoadState("networkidle");
			expect(await seriousViolations(page)).toEqual([]);
			expect(problems).toEqual([]);
		});
	}

	test("the theme toggle switches and persists without errors", async ({
		page,
	}) => {
		const problems = watch(page);
		await open(page, "content", ["no-auto-update"]);
		const html = page.locator("html");
		await expect(html).toHaveClass(/dark/u);
		await page.getByRole("button", { name: "Toggle theme" }).click();
		await expect(html).toHaveClass(/light/u);
		// A reload while Vite still serves the lazy mock modules aborts them.
		await page.waitForLoadState("networkidle");
		await page.reload();
		await expect(html).toHaveClass(/light/u);
		expect(problems).toEqual([]);
	});
});

test.describe("content", () => {
	test("Install all is disabled while auto-update runs and never toasts BUSY", async ({
		page,
	}) => {
		// Default mock: auto-update starts installing `core` on launch.
		await open(page, "content");
		const installAll = page.getByRole("button", { name: /^Install all/u });
		const core = page.getByRole("progressbar", { name: /Titan Core/u });
		await expect(core).toBeVisible();
		await expect(installAll).toBeDisabled();
		// The running pack is not counted (only `maps` is left to install).
		await expect(installAll).toHaveText(/Install all \(1\)/u);
		// Progress bars are named (axe aria-progressbar-name).
		expect(await seriousViolations(page)).toEqual([]);

		// Once core is done, Install all starts maps; no "already in progress".
		await expect(core).toBeHidden({ timeout: 20_000 });
		await expect(installAll).toBeEnabled();
		await installAll.click();
		await expect(
			page.getByRole("progressbar", { name: /Titan Maps/u })
		).toBeVisible();
		await expect(installAll).toBeDisabled();
		await expect(page.getByText(/already in progress/u)).toHaveCount(0);
	});

	test("starting a row install disables Install all", async ({ page }) => {
		await open(page, "content", ["no-auto-update"]);
		const installAll = page.getByRole("button", { name: /^Install all/u });
		await expect(installAll).toHaveText(/Install all \(2\)/u);
		await page.getByRole("button", { exact: true, name: "Update" }).click();
		await expect(installAll).toBeDisabled();
		await expect(page.getByText(/already in progress/u)).toHaveCount(0);
	});

	test("TF2 not found: install actions are disabled", async ({ page }) => {
		await open(page, "content", ["no-tf2", "no-auto-update"]);
		await expect(page.getByRole("alert")).toContainText("TF2 not found");
		await expect(
			page.getByRole("button", { name: /^Install all/u })
		).toBeDisabled();
		await expect(
			page.getByRole("button", { exact: true, name: "Update" })
		).toBeDisabled();
		await expect(
			page.getByRole("button", { exact: true, name: "Install" })
		).toBeDisabled();
		for (const verify of await page
			.getByRole("button", { name: "Verify files" })
			.all()) {
			await expect(verify).toBeDisabled();
		}
	});

	test("no packs: an empty state, not a blank list", async ({ page }) => {
		await open(page, "content", ["no-packs", "no-auto-update"]);
		await expect(page.getByText(/^No content packs yet\./u)).toBeVisible({
			timeout: 15_000,
		});
		await expect(page.getByText("No packs yet")).toBeVisible();
		await expect(page.getByRole("alert")).toHaveCount(0);
	});
});

test.describe("custom folder", () => {
	test("unavailable folder: alert only, actions disabled", async ({ page }) => {
		await open(page, "custom", ["no-tf2", "no-auto-update"]);
		await expect(page.getByRole("alert")).toContainText(
			"Custom folder unavailable"
		);
		await expect(page.getByText("Nothing here.")).toHaveCount(0);
		await expect(page.getByRole("table")).toHaveCount(0);
		for (const name of ["Open folder", "Back up", "Restore"]) {
			await expect(page.getByRole("button", { name })).toBeDisabled();
		}
	});

	test("the backup progress bar is named", async ({ page }) => {
		await open(page, "custom", ["no-auto-update"]);
		await page.getByRole("button", { name: "Back up" }).click();
		await expect(
			page.getByRole("progressbar", { name: "Backup progress" })
		).toBeVisible();
	});

	test("conflicts: a branched tree that folds and fits the window", async ({
		page,
	}) => {
		const problems = watch(page);
		await open(page, "custom", ["no-auto-update"]);
		const tree = page.getByRole("navigation", { name: "Conflicting files" });
		const head = tree.getByRole("button", {
			name: /scripts\/mod_textures\.txt/u,
		});
		await expect(head).toHaveAttribute("aria-expanded", "true");
		// The first entry is the copy TF2 loads, the rest are overridden.
		const rows = tree.locator('[data-open] [class~="branched-menu__item"]');
		await expect(rows.first()).toContainText("australium-rocket");
		await expect(rows.first()).toContainText("Loaded");
		await expect(tree.getByText("Overridden")).toHaveCount(5);
		// Nothing spills out of the card, whatever the path or entry names.
		const card = await tree.evaluate((nav) => {
			const box = nav.getBoundingClientRect();
			return [...nav.querySelectorAll("button")].every((el) => {
				const r = el.getBoundingClientRect();
				return r.left >= box.left - 1 && r.right <= box.right + 1;
			});
		});
		expect(card).toBe(true);
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= window.innerWidth
			)
		).toBe(true);
		await head.click();
		await expect(head).toHaveAttribute("aria-expanded", "false");
		await rows.first().click();
		expect(problems).toEqual([]);
	});
});

test.describe("servers", () => {
	test("rows fit the minimum window: names readable, no overlap", async ({
		page,
	}) => {
		await open(page, "servers", ["no-auto-update"]);
		const rows = page.locator("tbody tr");
		await expect(rows).toHaveCount(6);
		const boxes = await rows.evaluateAll((trs) =>
			trs.map((tr) => {
				const cells = tr.querySelectorAll("td");
				const server = cells[1]?.getBoundingClientRect();
				const map = cells[2]?.getBoundingClientRect();
				// data-part markers, not style classes: a restyle must not break this check.
				const name = cells[1]?.querySelector<HTMLElement>(
					'[data-part="server-name"]'
				);
				const address = cells[1]?.querySelector('[data-part="server-address"]');
				return {
					address: address?.getBoundingClientRect().right ?? 0,
					mapLeft: map?.left ?? 0,
					name: name?.getBoundingClientRect().width ?? 0,
					// The demo names fit at 900 px: none is cut off.
					nameCut: name ? name.scrollWidth > name.clientWidth + 1 : true,
					serverRight: server?.right ?? 0,
				};
			})
		);
		for (const box of boxes) {
			expect(box.name).toBeGreaterThan(40);
			expect(box.nameCut).toBe(false);
			expect(box.address).toBeLessThanOrEqual(box.serverRight);
			expect(box.address).toBeLessThanOrEqual(box.mapLeft);
		}
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= window.innerWidth
			)
		).toBe(true);
	});

	test("regions show their names from the API, no old hosts", async ({
		page,
	}) => {
		await open(page, "servers", ["no-auto-update"]);
		await expect(
			page.getByRole("button", { name: /Southeast Asia \(Singapore\)/u })
		).toBeVisible();
		await expect(page.getByText(/Hetzner|North America|Europe/u)).toHaveCount(
			0
		);
	});

	test("starring a server updates the UI", async ({ page }) => {
		await open(page, "servers", ["no-auto-update"]);
		const remove = page.getByRole("button", { name: "Remove favorite" });
		await expect(remove).toHaveCount(1);
		await remove.click();
		await expect(
			page.getByRole("button", { name: "Remove favorite" })
		).toHaveCount(0);
		await page.getByRole("button", { name: "Add favorite" }).first().click();
		await expect(
			page.getByRole("button", { name: "Remove favorite" })
		).toHaveCount(1);
	});

	test("a failed load shows an alert, not an empty list", async ({ page }) => {
		await open(page, "servers", ["servers-error", "no-auto-update"]);
		await expect(page.getByRole("alert")).toContainText(
			"Couldn't load servers",
			{ timeout: 15_000 }
		);
		await expect(page.getByText(/^No servers/u)).toHaveCount(0);
	});

	test("an empty list says no servers are online", async ({ page }) => {
		await open(page, "servers", ["no-servers", "no-auto-update"]);
		await expect(
			page.getByText("No servers are online right now.")
		).toBeVisible({ timeout: 15_000 });
		await expect(page.getByRole("alert")).toHaveCount(0);
	});
});

test.describe("account", () => {
	test("offline with a session: no sign-in prompt", async ({ page }) => {
		await open(page, "account", ["account-offline", "no-auto-update"]);
		await expect(page.getByRole("alert")).toContainText("Can't reach Titan", {
			timeout: 15_000,
		});
		await expect(page.getByRole("button", { name: /Sign in/u })).toHaveCount(0);
		await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
		await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
	});

	test("signed in: unread notifications are listed", async ({ page }) => {
		await open(page, "account", ["signed-in", "no-auto-update"]);
		await expect(page.getByText("Giveaway won")).toBeVisible({
			timeout: 15_000,
		});
	});

	test("notifications that fail to load show an error, not an empty list", async ({
		page,
	}) => {
		await open(page, "account", [
			"signed-in",
			"notifications-error",
			"no-auto-update",
		]);
		await expect(page.getByRole("alert")).toContainText(
			"Couldn't load notifications",
			{ timeout: 15_000 }
		);
		await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
	});

	test("signed out: sign-in prompt", async ({ page }) => {
		await open(page, "account", ["no-auto-update"]);
		await expect(
			page.getByRole("button", { name: "Sign in with titan" })
		).toBeVisible();
	});

	test("sign-in waits for the browser and can be cancelled", async ({
		page,
	}) => {
		await open(page, "account", ["no-auto-update", "sign-in-waits"]);
		await page.getByRole("button", { name: "Sign in with titan" }).click();
		await expect(
			page.getByRole("heading", { name: "Finish in your browser" })
		).toBeVisible();
		await expect(
			page.getByRole("button", { name: "Open browser again" })
		).toBeEnabled();
		await page.getByRole("button", { name: "Cancel" }).click();
		await expect(
			page.getByRole("button", { name: "Sign in with titan" })
		).toBeVisible();
	});

	test("signing in toasts the account name", async ({ page }) => {
		await open(page, "account", ["no-auto-update"]);
		await page.getByRole("button", { name: "Sign in with titan" }).click();
		await expect(page.getByText(/^Signed in as /u)).toBeVisible({
			timeout: 10_000,
		});
	});
});

test.describe("settings", () => {
	test("switches are named by their labels", async ({ page }) => {
		await open(page, "settings", ["no-auto-update"]);
		const autoUpdate = page.getByRole("switch", {
			name: "Auto-update content",
		});
		await expect(autoUpdate).not.toBeChecked();
		await expect(
			page.getByRole("switch", { name: "Close to tray" })
		).toBeVisible();
		// Clicking the label toggles its switch.
		await page.getByText("Auto-update content", { exact: true }).click();
		await expect(autoUpdate).toBeChecked();
	});

	test("download concurrency can be typed and is saved once", async ({
		page,
	}) => {
		await open(page, "settings", ["no-auto-update"]);
		const input = page.getByRole("spinbutton", {
			name: "Download concurrency",
		});
		await expect(input).toHaveValue("4");
		await input.fill("");
		await input.pressSequentially("12");
		await expect(input).toHaveValue("12");
		await expect(page.getByText("Settings saved")).toHaveCount(0);
		await input.press("Enter");
		await expect(page.getByText("Settings saved")).toHaveCount(1);
		// Saved in the backend: still 12 after leaving the page.
		await page.getByRole("button", { name: "Content", exact: true }).click();
		await page.getByRole("button", { name: "Settings" }).click();
		await expect(input).toHaveValue("12");

		// Out of range is clamped on blur.
		await input.fill("99");
		await input.blur();
		await expect(input).toHaveValue("16");
	});

	test("open-source licenses show the bundled notices (UI + Rust crates)", async ({
		page,
	}) => {
		// The dev server has no notices (vite build emits them): serve stand-ins.
		await page.route("**/THIRD_PARTY_NOTICES.txt", (route) =>
			route.fulfill({
				body: "react 19.3.1\nLicense: MIT",
				contentType: "text/plain",
			})
		);
		await page.route("**/THIRD_PARTY_NOTICES-rust.txt", (route) =>
			route.fulfill({
				body: "tauri 2.0.0\nLicense: Apache-2.0 OR MIT",
				contentType: "text/plain",
			})
		);
		await open(page, "settings", ["no-auto-update"]);
		await page.getByRole("button", { name: "View licenses" }).click();
		const dialog = page.getByRole("dialog", { name: "Open-source licenses" });
		await expect(dialog).toContainText("react 19.3.1");
		await expect(dialog).toContainText("tauri 2.0.0");
		expect(await seriousViolations(page)).toEqual([]);
	});

	test("the app can be quit from the window", async ({ page }) => {
		await open(page, "settings", ["no-auto-update"]);
		await expect(page.getByRole("button", { name: "Quit" })).toBeVisible();
	});
});

test.describe("launcher updates", () => {
	test("a downloaded update shows a small restart prompt", async ({ page }) => {
		const problems = watch(page);
		await open(page, "content", ["no-auto-update", "update-ready"]);
		const prompt = page.getByRole("region", { name: "Update ready" });
		await expect(prompt).toContainText("Titan Desktop 0.1.1 is downloaded");
		expect(await seriousViolations(page)).toEqual([]);
		await prompt.getByRole("button", { name: "Restart to update" }).click();
		await expect(prompt).toBeHidden();
		expect(problems).toEqual([]);
	});

	test("Later hides the prompt and Settings keeps the restart", async ({
		page,
	}) => {
		await open(page, "settings", ["no-auto-update", "update-ready"]);
		const prompt = page.getByRole("region", { name: "Update ready" });
		await prompt.getByRole("button", { name: "Later" }).click();
		await expect(prompt).toBeHidden();
		await expect(
			page.getByRole("button", { name: "Restart to update" })
		).toBeVisible();
	});
});
