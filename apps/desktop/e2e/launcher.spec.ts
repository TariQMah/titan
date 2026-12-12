// Signed-in launcher features against the browser mock (src/lib/mock-account.ts):
// chat, account notifications and devices, and the drawn window caption.
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

async function open(page: Page, hash: string, mocks: string[]) {
	await page.goto(`/?mock=${[...mocks, "no-auto-update"].join(",")}#${hash}`);
	await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

test.describe("chat", () => {
	test("signed out: sign-in prompt, no channels", async ({ page }) => {
		await open(page, "chat", []);
		await expect(
			page.getByRole("button", { name: "Sign in with titan" })
		).toBeVisible();
		await expect(
			page.getByRole("navigation", { name: "Chat channels" })
		).toHaveCount(0);
	});

	test("reads a channel with emotes and pages older messages", async ({
		page,
	}) => {
		await open(page, "chat", ["signed-in"]);
		const log = page.getByRole("log", { name: "Global messages" });
		await expect(log.getByText("on my way, launching now")).toBeVisible();
		await expect(log.getByRole("img", { name: ":happy:" })).toBeVisible();
		await expect(log.getByText("wave 1 done", { exact: true })).toHaveCount(0);
		await log.getByRole("button", { name: "Older messages" }).click();
		await expect(log.getByText("wave 1 done", { exact: true })).toBeAttached();
		await expect(
			log.getByRole("button", { name: "Older messages" })
		).toHaveCount(0);
	});

	test("shows only what the API returns: no sample or seed messages", async ({
		page,
	}) => {
		// `chat-empty` answers like the real API on a quiet day: Global, no lines.
		await open(page, "chat", ["signed-in", "chat-empty"]);
		const nav = page.getByRole("navigation", { name: "Chat channels" });
		await expect(nav.getByRole("button")).toHaveCount(1);
		await expect(nav.getByRole("button", { name: "Global" })).toBeVisible();
		const log = page.getByRole("log", { name: "Global messages" });
		await expect(log.getByText("No messages yet. Say hi!")).toBeVisible();
		await expect(log.getByRole("listitem")).toHaveCount(0);
		await expect(
			page.getByRole("button", { name: "Players in this channel: 0" })
		).toBeVisible();
		// Nothing the old fixtures or a placeholder would have drawn.
		for (const text of [
			/coming soon/iu,
			/lorem/iu,
			/sample/iu,
			/kiwi\.mock|rivet\.mock|bolt\.mock/u,
		]) {
			await expect(page.getByText(text)).toHaveCount(0);
		}
	});

	test("sends with Enter and shows the reply from the next poll", async ({
		page,
	}) => {
		await open(page, "chat", ["signed-in"]);
		const box = page.getByRole("textbox", { name: "Message" });
		const send = page.getByRole("button", { name: "Send" });
		await expect(send).toBeDisabled();
		await box.fill("hello from the launcher");
		await box.press("Shift+Enter");
		await box.pressSequentially("second line");
		await box.press("Enter");
		const log = page.getByRole("log", { name: "Global messages" });
		await expect(
			log.getByText(/hello from the launcher\s+second line/u)
		).toBeVisible();
		await expect(box).toHaveValue("");
		await expect(log.getByText("nice, see you there")).toBeVisible({
			timeout: 10_000,
		});
		// Shown once: the poll does not repeat our own line.
		await expect(log.getByText(/hello from the launcher/u)).toHaveCount(1);
	});

	test("a message over 500 characters can't be sent", async ({ page }) => {
		await open(page, "chat", ["signed-in"]);
		const box = page.getByRole("textbox", { name: "Message" });
		await box.fill("a".repeat(501));
		await expect(page.getByText("501/500")).toBeVisible();
		await expect(page.getByRole("button", { name: "Send" })).toBeDisabled();
	});

	test("switching channels shows that channel; offline servers are dimmed, not buttons", async ({
		page,
	}) => {
		await open(page, "chat", ["signed-in"]);
		const nav = page.getByRole("navigation", { name: "Chat channels" });
		await expect(nav.getByRole("button", { name: /SG - MvM/u })).toHaveCount(0);
		await expect(
			nav.getByTitle(/SG - MvM x10: server is offline/u)
		).toBeVisible();
		await nav.getByRole("button", { name: /US - MvM x100/u }).click();
		const log = page.getByRole("log", { name: /US - MvM x100/u });
		await expect(log.getByText("wave 4 tank incoming")).toBeVisible();
		await expect(log.getByText("on my way, launching now")).toHaveCount(0);
	});

	test("a message that fails to send stays, faded, with Retry", async ({
		page,
	}) => {
		await open(page, "chat", ["signed-in", "chat-send-fails"]);
		const box = page.getByRole("textbox", { name: "Message" });
		await box.fill("does this go through");
		await box.press("Enter");
		const log = page.getByRole("log", { name: "Global messages" });
		const retry = log.getByRole("button", { name: "Not sent. Retry" });
		await expect(retry).toBeVisible();
		await expect(box).toHaveValue("");
		await retry.click();
		await expect(retry).toHaveCount(0);
		await expect(log.getByText("does this go through")).toHaveCount(1);
	});

	test("a failed message survives a channel switch and can still be retried", async ({
		page,
	}) => {
		await open(page, "chat", ["signed-in", "chat-send-fails"]);
		const nav = page.getByRole("navigation", { name: "Chat channels" });
		const box = page.getByRole("textbox", { name: "Message" });
		await box.fill("kept across channels");
		await box.press("Enter");
		const global = page.getByRole("log", { name: "Global messages" });
		await expect(
			global.getByRole("button", { name: "Not sent. Retry" })
		).toBeVisible();
		// Another channel does not show it...
		await nav.getByRole("button", { name: /US - MvM x100/u }).click();
		const us = page.getByRole("log", { name: /US - MvM x100/u });
		await expect(us.getByText("wave 4 tank incoming")).toBeVisible();
		await expect(us.getByText("kept across channels")).toHaveCount(0);
		// ...and coming back, it is still there, faded, with Retry.
		await nav.getByRole("button", { name: /Global/u }).click();
		await expect(global.getByText("kept across channels")).toBeVisible();
		const retry = global.getByRole("button", { name: "Not sent. Retry" });
		await retry.click();
		await expect(retry).toHaveCount(0);
		await expect(global.getByText("kept across channels")).toHaveCount(1);
	});

	test("the message box rings for keyboard focus only", async ({ page }) => {
		await open(page, "chat", ["signed-in"]);
		const box = page.getByRole("textbox", { name: "Message" });
		const field = box.locator("..");
		await box.click();
		await expect(box).toBeFocused();
		await expect(field).not.toHaveClass(/\bring-2\b/u);
		await box.blur();
		await expect(field).not.toHaveClass(/\bring-2\b/u);
		// Focus that follows a Tab press is keyboard focus.
		await page.keyboard.press("Tab");
		await box.focus();
		await expect(box).toBeFocused();
		await expect(field).toHaveClass(/\bring-2\b/u);
	});

	test("a lost connection shows Reconnecting on the thread", async ({
		page,
	}) => {
		await open(page, "chat", ["signed-in", "chat-offline"]);
		await expect(
			page.getByRole("status").filter({ hasText: "Reconnecting…" })
		).toBeVisible({ timeout: 10_000 });
	});

	test("the header counts who is in the channel", async ({ page }) => {
		await open(page, "chat", ["signed-in"]);
		await page
			.getByRole("navigation", { name: "Chat channels" })
			.getByRole("button", { name: /US - MvM x100/u })
			.click();
		await page
			.getByRole("button", { name: "Players in this channel: 2" })
			.click();
		await expect(page.getByText("In this channel")).toBeVisible();
	});

	test("below 1000 px the channel list is a 72 px rail", async ({ page }) => {
		await page.setViewportSize({ height: 600, width: 900 });
		await open(page, "chat", ["signed-in"]);
		const nav = page.getByRole("navigation", { name: "Chat channels" });
		await expect(nav).toBeVisible();
		expect((await nav.boundingBox())?.width).toBe(72);
		// Each server has its own initials, the full name as label and tooltip.
		for (const { initials, name } of [
			{ initials: "US", name: "US - MvM x100" },
			{ initials: "DE", name: "DE - MvM x1000" },
		]) {
			const row = nav.getByRole("button", { name });
			await expect(row).toHaveAttribute("title", name);
			await expect(row.getByText(initials, { exact: true })).toBeVisible();
		}
		await expect(nav.getByText("SG", { exact: true })).toBeVisible();
		await expect(
			page.getByRole("textbox", { name: "Message" })
		).toBeInViewport();
		await page.setViewportSize({ height: 760, width: 1180 });
		await expect.poll(async () => (await nav.boundingBox())?.width).toBe(280);
		await expect(
			nav.getByRole("searchbox", { name: "Search servers" })
		).toBeVisible();
	});

	test("search narrows the channel list", async ({ page }) => {
		await page.setViewportSize({ height: 760, width: 1180 });
		await open(page, "chat", ["signed-in"]);
		const nav = page.getByRole("navigation", { name: "Chat channels" });
		await nav.getByRole("searchbox", { name: "Search servers" }).fill("canyon");
		await expect(nav.getByRole("button")).toHaveCount(1);
		await expect(
			nav.getByRole("button", { name: /DE - MvM x1000/u })
		).toBeVisible();
		await nav.getByRole("searchbox", { name: "Search servers" }).fill("zzz");
		await expect(nav.getByText('No servers match "zzz".')).toBeVisible();
	});

	test("channels that fail to load show an error with a retry", async ({
		page,
	}) => {
		await open(page, "chat", ["signed-in", "chat-error"]);
		await expect(page.getByRole("alert")).toContainText("Couldn't load this", {
			timeout: 15_000,
		});
		await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
	});
});

test.describe("account", () => {
	test("Mark all read clears the unread count", async ({ page }) => {
		await open(page, "account", ["signed-in"]);
		await expect(page.getByText("3 unread")).toBeVisible({ timeout: 15_000 });
		await page.getByRole("button", { name: "Mark all read" }).click();
		await expect(page.getByText(/\d+ unread$/u)).toHaveCount(0);
		await expect(
			page.getByRole("button", { name: "Mark all read" })
		).toHaveCount(0);
	});

	test("devices: sign out one, then everywhere else after confirming", async ({
		page,
	}) => {
		await open(page, "account", ["signed-in"]);
		await expect(page.getByText("This device")).toBeVisible({
			timeout: 15_000,
		});
		await page
			.getByRole("button", { name: "Sign out Chrome on Windows" })
			.click();
		await expect(page.getByText("Chrome on Windows")).toHaveCount(0);

		await page
			.getByRole("button", { name: "Sign out everywhere else" })
			.click();
		const dialog = page.getByRole("alertdialog");
		await expect(dialog).toContainText("Sign out 1 other device?");
		await dialog.getByRole("button", { name: "Keep them" }).click();
		await expect(page.getByText("Safari on iOS")).toBeVisible();

		await page
			.getByRole("button", { name: "Sign out everywhere else" })
			.click();
		await page.getByRole("button", { name: "Sign out others" }).click();
		await expect(page.getByText("Safari on iOS")).toHaveCount(0);
		await expect(page.getByText("This device")).toBeVisible();
		await expect(
			page.getByRole("button", { name: "Sign out everywhere else" })
		).toHaveCount(0);
	});
});

test.describe("sidebar account", () => {
	test("signed in: menu opens settings and signs out", async ({ page }) => {
		await open(page, "content", ["signed-in"]);
		const menu = page.getByRole("button", { name: /^Account menu for /u });
		await menu.click();
		await expect(
			page.getByRole("menuitem", { name: "Profile on titan.tf" })
		).toBeVisible();
		await page.getByRole("menuitem", { name: "Settings" }).click();
		await expect(
			page.getByRole("heading", { level: 1, name: "Settings" })
		).toBeVisible();
		await menu.click();
		await page.getByRole("menuitem", { name: "Sign out" }).click();
		await expect(
			page.getByRole("button", { exact: true, name: "Sign in" })
		).toBeVisible();
	});

	test("signed out: Sign in opens the sign-in card", async ({ page }) => {
		await open(page, "content", []);
		await page.getByRole("button", { exact: true, name: "Sign in" }).click();
		await expect(
			page.getByRole("button", { name: "Sign in with titan" })
		).toBeVisible();
	});
});

test.describe("window caption", () => {
	test("Windows 11 keeps the system caption: no drawn buttons", async ({
		page,
	}) => {
		await open(page, "content", []);
		await expect(page.getByRole("button", { name: "Minimise" })).toHaveCount(0);
	});

	test("Windows 10 draws the caption in the app header", async ({ page }) => {
		await open(page, "content", ["caption-custom"]);
		await expect(page.getByRole("button", { name: "Minimise" })).toBeVisible();
		await expect(page.getByRole("button", { name: "Close" })).toBeVisible();
		await page.getByRole("button", { name: "Maximise" }).click();
		await expect(page.getByRole("button", { name: "Restore" })).toBeVisible();
		const close = page.getByRole("button", { name: "Close" });
		await close.hover();
		// Windows 10's close red, #E81123 (design spec).
		await expect(close).toHaveCSS("background-color", "rgb(232, 17, 35)");
	});
});
