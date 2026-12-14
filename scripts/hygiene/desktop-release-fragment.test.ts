// `desktop-assets.ts fragment`: the updater fragment of a platform directory
// whose bundles were signed after the build (desktop.yml's sign job), and the
// manifest that reads it.
import { afterAll, expect, test } from "bun:test";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { manifest, writeFragment } from "../release/desktop-assets";

const tmp = mkdtempSync(join(tmpdir(), "desktop-fragment-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const SIGNATURE = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZQ==";

function platformDir(name: string, files: Record<string, string>): string {
	const dir = join(tmp, name);
	mkdirSync(dir, { recursive: true });
	for (const [file, text] of Object.entries(files)) {
		writeFileSync(join(dir, file), text);
	}
	return dir;
}

test("fragment names the updater bundle and carries its .sig", () => {
	const dir = platformDir("windows", {
		"Titan.Desktop_0.2.0_x64-setup.exe": "nsis",
		"Titan.Desktop_0.2.0_x64-setup.exe.sig": `${SIGNATURE}\n`,
		"Titan.Desktop_0.2.0_x64_en-US.msi": "msi",
		"Titan.Desktop_0.2.0_x64_en-US.msi.sig": "other",
	});
	expect(writeFragment(dir, "windows-x86_64")).toBe(
		"Titan.Desktop_0.2.0_x64-setup.exe"
	);
	expect(
		JSON.parse(readFileSync(join(dir, "updater-windows-x86_64.json"), "utf8"))
	).toEqual({
		key: "windows-x86_64",
		file: "Titan.Desktop_0.2.0_x64-setup.exe",
		signature: SIGNATURE,
	});
});

test("fragment refuses a directory whose updater bundle is unsigned", () => {
	const dir = platformDir("unsigned", {
		"Titan.Desktop_aarch64.app.tar.gz": "tar",
	});
	expect(() => writeFragment(dir, "darwin-aarch64")).toThrow(
		"no signed updater bundle"
	);
});

test("manifest builds latest.json from fragments written after signing", () => {
	const root = join(tmp, "assets");
	const windows = join(root, "desktop-windows-x86_64");
	const mac = join(root, "desktop-darwin-aarch64");
	mkdirSync(windows, { recursive: true });
	mkdirSync(mac, { recursive: true });
	const files: [string, string, string][] = [
		[windows, "Titan.Desktop_0.2.0_x64-setup.exe", "nsis"],
		[windows, "Titan.Desktop_0.2.0_x64_en-US.msi", "msi"],
		[mac, "Titan.Desktop_aarch64.app.tar.gz", "tar"],
		[mac, "Titan.Desktop_0.2.0_aarch64.dmg", "dmg"],
	];
	for (const [dir, name, text] of files) {
		writeFileSync(join(dir, name), text);
		writeFileSync(join(dir, `${name}.sig`), `${SIGNATURE}\n`);
	}
	writeFragment(windows, "windows-x86_64");
	writeFragment(mac, "darwin-aarch64");
	manifest({
		dir: root,
		repo: "titantf/titan",
		tag: "desktop-v0.2.0",
		version: "0.2.0",
		baseUrl: "https://downloads.titan.tf",
		notes: "Release notes.",
		now: new Date("2026-12-15T00:00:00Z"),
	});
	const latest = JSON.parse(
		readFileSync(join(root, "release", "latest.json"), "utf8")
	) as { version: string; platforms: Record<string, { url: string }> };
	expect(latest.version).toBe("0.2.0");
	expect(Object.keys(latest.platforms)).toContain("windows-x86_64");
	expect(Object.keys(latest.platforms)).toContain("darwin-aarch64");
	expect(latest.platforms["windows-x86_64"].url).toBe(
		"https://downloads.titan.tf/launcher/releases/0.2.0/Titan.Desktop_0.2.0_x64-setup.exe"
	);
});
