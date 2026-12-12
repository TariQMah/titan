import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { messageParts } from "./chat";
import { IMAGE_HOSTS, shownImage } from "./images";

describe("launcher images", () => {
	test("titan media and Steam avatars are shown", () => {
		for (const url of [
			"https://media.titan.tf/emotes/gg.webp",
			"https://avatars.steamstatic.com/abc_full.jpg",
			"https://avatars.akamai.steamstatic.com/abc_medium.jpg",
			"data:image/svg+xml,%3Csvg%2F%3E",
		]) {
			expect(shownImage(url), url).toBe(url);
		}
	});

	test("anything else is not loaded", () => {
		for (const url of [
			"https://evil.example/e.png",
			"http://media.titan.tf/e.png",
			"https://media.titan.tf.evil.example/e.png",
			"https://user@media.titan.tf/e.png",
			"https://media.titan.tf:8443/e.png",
			"https://evil.example/?u=avatars.steamstatic.com",
			"//evil.example/e.png",
			"assets/images/avatar.jpg",
			"javascript:alert(1)",
			"",
			null,
			undefined,
		]) {
			expect(shownImage(url), String(url)).toBeNull();
		}
	});

	test("an emote hosted elsewhere stays text", () => {
		const emotes = {
			":gg:": "https://media.titan.tf/emotes/gg.webp",
			":spy:": "https://evil.example/spy.gif",
		};
		expect(messageParts("gg :gg: :spy:", emotes)).toEqual([
			{ text: "gg " },
			{ emote: "https://media.titan.tf/emotes/gg.webp", text: ":gg:" },
			{ text: " :spy:" },
		]);
	});

	test("the window CSP allows exactly these hosts", () => {
		const conf = JSON.parse(
			readFileSync(
				join(import.meta.dir, "../../src-tauri/tauri.conf.json"),
				"utf8"
			)
		) as { app: { security: { csp: { "img-src": string } } } };
		const imgSrc = conf.app.security.csp["img-src"].split(" ");
		expect(imgSrc).toEqual([
			"'self'",
			"data:",
			...IMAGE_HOSTS.map((host) => `https://${host}`),
		]);
	});
});
