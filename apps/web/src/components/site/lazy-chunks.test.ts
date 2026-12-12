/// <reference types="bun" />
// Heavy client code that only some pages or clicks need loads as its own
// chunk: the picture viewer on first open, the skeleton engine where a page
// shows skeletons, the announcement deck once the rail is there. Keep those
// modules out of the static import graph of the modules every page ships.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const STATIC_IMPORT_RE = /^import\s(?!type\s)[^;]*?from\s+"(?<spec>[^"]+)";/gmu;
const USE_CLIENT_RE = /^\s*["']use client["']/u;

const read = (file: string) =>
	readFileSync(new URL(file, import.meta.url), "utf8");

function staticImports(file: string): string[] {
	return [...read(file).matchAll(STATIC_IMPORT_RE)].map((m) => m[1] ?? "");
}

describe("lazy chunks", () => {
	test("the providers do not mount the skeleton engine", () => {
		const imports = staticImports("../providers.tsx");
		expect(imports).not.toContain("./site/skullet");
		expect(imports).not.toContain("./site/skullet-engine");
	});

	test("skullet.tsx loads skullet/react through skullet-engine only", () => {
		const imports = staticImports("./skullet.tsx");
		expect(imports).not.toContain("skullet/react");
		expect(imports).not.toContain("./skullet-engine");
		expect(read("./skullet.tsx")).toContain('import("./skullet-engine")');
	});

	test("the picture viewer loads on first open", () => {
		for (const file of [
			"../media-viewer/media-viewer.tsx",
			"../media-viewer/html-images.tsx",
		]) {
			expect(staticImports(file)).not.toContain("./viewer-lightbox");
			expect(read(file)).toContain('import("./viewer-lightbox")');
		}
	});

	test("the announcement rail loads its deck with next/dynamic", () => {
		const file = "../admin/site-alert-rail.tsx";
		expect(staticImports(file)).not.toContain("./site-alert-deck");
		expect(read(file)).toContain('import("./site-alert-deck")');
	});

	test("the legal pages render a server frame, not the site shell", () => {
		const file = "../../app/(legal)/layout.tsx";
		expect(read(file)).not.toMatch(USE_CLIENT_RE);
		const imports = staticImports(file);
		expect(imports).not.toContain("@/components/site/top-bar");
		expect(imports).not.toContain("@/components/site/app-sidebar");
	});
});
