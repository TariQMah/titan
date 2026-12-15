// `bun run tauri …` (package.json): the Tauri CLI, with the build machine's
// folders kept out of release binaries.
//
// rustc writes the source path of every panic location (unwrap, expect,
// bounds checks) into the executable as a plain string; `strip = true` in
// Cargo.toml removes symbols and debug info but not these. A release build
// therefore carried `<CARGO_HOME>/registry/src/…/<crate>/src/….rs` for every
// dependency, and on a builder whose CARGO_HOME is under a home folder (the
// Mac mini runner: /Users/<account>/ci/cargo) that is the account's name.
// Cargo's `trim-paths` profile option does this but is not stable in the
// pinned toolchain (1.97.0: "feature `trim-paths` is required"), so
// `tauri build` gets the same remaps by hand: CARGO_HOME becomes /cargo,
// RUSTUP_HOME /rustup and the repository /hype. Other commands (dev, icon,
// signer, …) run unchanged.
//
// The flags go in CARGO_ENCODED_RUSTFLAGS (one flag per 0x1f-separated
// field), so folders with spaces survive; RUSTFLAGS or
// CARGO_ENCODED_RUSTFLAGS already in the environment are kept in front.
// Either variable makes cargo ignore `build.rustflags` from config files; the
// repository has none.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SEPARATOR = "\x1f";
const WHITESPACE = /\s+/u;

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

/** `--remap-path-prefix` pairs; rustc applies the last one that matches. */
function remapFlags({ cargoHome, rustupHome, root }) {
	return [
		[root, "/hype"],
		[rustupHome, "/rustup"],
		[cargoHome, "/cargo"],
	].map(([from, to]) => `--remap-path-prefix=${from}=${to}`);
}

/** The environment's rustflags as a list, CARGO_ENCODED_RUSTFLAGS first, as cargo reads them. */
function currentRustflags({ CARGO_ENCODED_RUSTFLAGS, RUSTFLAGS }) {
	if (CARGO_ENCODED_RUSTFLAGS) {
		return CARGO_ENCODED_RUSTFLAGS.split(SEPARATOR);
	}
	return (RUSTFLAGS ?? "").split(WHITESPACE).filter(Boolean);
}

/** `source` with RUSTFLAGS folded into CARGO_ENCODED_RUSTFLAGS plus the remaps. */
function remappedEnv(source) {
	const { RUSTFLAGS: _folded, ...rest } = source;
	const flags = remapFlags({
		cargoHome: resolve(rest.CARGO_HOME || join(homedir(), ".cargo")),
		rustupHome: resolve(rest.RUSTUP_HOME || join(homedir(), ".rustup")),
		root: repo,
	});
	const encoded = [...currentRustflags(source), ...flags];
	return { ...rest, CARGO_ENCODED_RUSTFLAGS: encoded.join(SEPARATOR) };
}

const args = process.argv.slice(2);
const isBuild = args[0] === "build";
if (isBuild) {
	console.log(
		"tauri build: build-machine folders remapped (CARGO_HOME → /cargo, RUSTUP_HOME → /rustup, repository → /hype)"
	);
}

const env = isBuild ? remappedEnv(process.env) : process.env;
const cli = createRequire(import.meta.url).resolve("@tauri-apps/cli/tauri.js");
const result = spawnSync(process.execPath, [cli, ...args], {
	env,
	stdio: "inherit",
});
if (result.error) {
	throw result.error;
}
process.exit(result.status ?? 1);
