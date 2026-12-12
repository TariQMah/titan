// The CSRF guard's origin list: web origins exact, only our own native apps
// reduced to their scheme.
import { describe, expect, test } from "bun:test";

import { csrfOriginsFor, requestOrigin } from "./csrf-origins";

const env = {
	BETTER_AUTH_URL: "https://api.titan.tf",
	CORS_ORIGIN: "https://titan.tf",
	NODE_ENV: "production",
	TRUSTED_ORIGINS: "https://staging.titan.tf,other-app://auth",
};

/** What the guard decides for a request's Origin header. */
const accepts = (origins: Set<string>, header: string) => {
	const origin = requestOrigin(header);
	return origin !== null && origins.has(origin);
};

describe("csrfOriginsFor", () => {
	test("production: web origins and the two apps, nothing else", () => {
		const origins = csrfOriginsFor(env);
		expect([...origins].sort()).toEqual(
			[
				"hype://",
				"https://api.titan.tf",
				"https://staging.titan.tf",
				"https://titan.tf",
				"other-app://auth",
				"titan-desktop://",
			].sort()
		);
		for (const header of [
			"https://titan.tf",
			"https://staging.titan.tf",
			"titan-desktop://auth",
			"hype://",
		]) {
			expect(accepts(origins, header), header).toBe(true);
		}
	});

	test("a custom-scheme TRUSTED_ORIGINS entry is not widened to its scheme", () => {
		const origins = csrfOriginsFor(env);
		expect(origins.has("other-app://")).toBe(false);
		for (const header of [
			"other-app://auth",
			"other-app://anything",
			"exp://192.168.1.2:8081",
			"http://localhost:8081",
			"https://evil.example",
			"null",
		]) {
			expect(accepts(origins, header), header).toBe(false);
		}
	});

	test("Expo Go and Metro only outside production", () => {
		const dev = csrfOriginsFor({ ...env, NODE_ENV: "development" });
		expect(accepts(dev, "exp://192.168.1.2:8081")).toBe(true);
		expect(accepts(dev, "http://localhost:8081")).toBe(true);
	});
});
