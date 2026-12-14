# Titan Desktop

Desktop companion for [titan.tf](https://titan.tf): pre-install and update Titan's
custom content (materials, models, sounds, maps) so joining a server needs no
downloads, manage your TF2 `custom` folder, browse live Titan servers and launch TF2.

Tauri v2 (Rust) + React 19 + Vite + TypeScript, styled with the shared `@hype/ui`
(shadcn, monochrome, Geist, dark/light).

![Content](docs/screenshots/content-installing.png)

## Features

| Area | What it does |
| --- | --- |
| Game detection | Finds Steam via the registry + `libraryfolders.vdf` (Windows), `~/.steam`, `~/.local/share/Steam`, Flatpak and Snap (Linux), `~/Library/Application Support/Steam` (macOS); reads `appmanifest_440.acf`; validates `tf/gameinfo.txt`; manual override in Settings. |
| Titan content | Packs from `GET /api/content/packs`; install / update / verify / repair / uninstall into `tf/custom/titan-<pack>/`. Per-file sha256, delta updates (only changed files), parallel downloads with HTTP Range resume and retry + exponential backoff, progress events, cancel, disk-space check (incl. copies on volumes without hard links), reused files re-hashed, atomic swap (stage in `tf/titan_staging/packs/<pack>`, then rename; an interrupted swap is recovered on the next run). |
| Custom folder | Lists folders and `.vpk`s (multi-chunk VPKs grouped) in `tf/custom` + `tf/custom_disabled` with type detection (HUD, hitsound, skin/model, map, sounds, config, Titan pack — VPK directory trees are parsed), sizes, enable/disable, reveal in file manager, delete with confirmation, file-conflict detection, zip backup/restore (only Titan backups; zip-slip and zip-bomb safe; installed Titan packs are kept; the replaced folders go to `tf/titan_staging/pre-restore/<ts>`, newest 3 kept; rollback on failure). Titan pack folders are removed from the content page, and folder changes never race a pack install. |
| Servers | Live list from `GET /api/servers` (name = live hostname), refreshed by `servers` hints of the live stream (`GET /api/live`, at most every 5 s) and polled every 30 s only while the stream is not open, region tabs, search, favorites (also in the tray "Quick connect" menu), `steam://connect/<alias or ip:port>` (same target as the website), launch with configurable options (`steam://rungameid/440//<options>`). |
| Account | Optional Sign in with Steam through the website; session stored in the OS keyring (Keychain / Credential Manager / Secret Service); balances and unread notifications from `/api/core/me`. |
| App | Settings (TF2 path, launch options, concurrency, auto-update content on start, close to tray — off by default on Linux, where many desktops show no tray icon —, Quit), system tray, auto-updater, rotating logs. |

## Development

```sh
bun install                      # from the repo root
cd apps/desktop
bun run dev                      # UI only, in a browser at http://localhost:1420 (mocked backend)
bun run tauri dev                # full app (needs the Rust toolchain + OS deps below)
```

`bun run dev` runs the React UI with an in-memory mock of every Rust command
(`src/lib/mock.ts`, selected when `isTauri()` is false), including simulated
download progress and sign-in, so the UI can be built and screenshotted without
the native shell. Add `?mock=no-tf2,account-offline,servers-error,signed-in,no-auto-update`
(any subset) to the URL for error and edge states. `bun run e2e` (or
`bun run test:e2e:desktop` from the root) runs the Playwright checks on top of
it at the minimum window size (see docs/TESTING.md).

The app talks to `https://titan.tf` by default. For a local backend set
`TITAN_SITE_URL=http://localhost:3001` at build time (empty means unset), or
change the site URL in `settings.json` (`<config dir>/tf.titan.desktop/settings.json`,
key `siteUrl`; only `https`, or `http` on localhost, is accepted). The site URL
can't be changed from the UI / IPC: the session is bound to the origin that
issued it and is never sent anywhere else (sign in again after changing it).

### Rust checks

The toolchain is pinned in `src-tauri/rust-toolchain.toml` (rustup installs it
on first use; CI reads the same file), so a new stable release can't break
`clippy -D warnings` on unrelated PRs. Bump it in its own PR.

```sh
cd apps/desktop/src-tauri
cargo test                       # VDF/ACF parsing, manifest diffing, VPK parsing, downloads (local HTTP server), backups…
cargo clippy --all-targets -- -D warnings
```

### OS prerequisites

- **Linux:** `libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev libdbus-1-dev` (Secret Service for the keyring needs a running keyring daemon such as GNOME Keyring or KWallet).
- **Windows:** Microsoft C++ Build Tools + WebView2 (bundled bootstrapper installs it).
- **macOS:** Xcode Command Line Tools.

## Building

```sh
cd apps/desktop
bun run tauri build              # release bundles for the current OS
bun run tauri build --debug      # faster debug build
bun run tauri build --no-bundle  # binary only
```

| OS | Output (`src-tauri/target/release/bundle/`) |
| --- | --- |
| Windows | `msi/`, `nsis/` |
| macOS | `macos/Titan Desktop.app`, `dmg/` |
| Linux | `deb/`, `rpm/`, `appimage/` |

CI: `.github/workflows/desktop-check.yml` (called by `ci.yml` on every PR
touching the app) runs clippy and `cargo test` on Linux, Windows and macOS plus
the UI e2e; `.github/workflows/desktop.yml` reruns it and builds all
three on tags `desktop-v*` with `tauri-apps/tauri-action` and drafts a GitHub
release.

### Code signing

- **macOS:** set `APPLE_CERTIFICATE` (base64 .p12), `APPLE_CERTIFICATE_PASSWORD`,
  `APPLE_SIGNING_IDENTITY`, and for notarization `APPLE_ID`, `APPLE_PASSWORD`
  (app-specific), `APPLE_TEAM_ID`. Deep links (`titan-desktop://`) only register
  from a bundled `.app`.
- **Windows:** configure `bundle.windows.certificateThumbprint` / `signCommand`
  (e.g. Azure Trusted Signing) — unsigned installers trigger SmartScreen.
- **Linux:** none required.

### Auto-updates

The updater (tauri-plugin-updater) verifies every update with a minisign key.

1. `bun run tauri signer generate -w ~/.tauri/titan-desktop.key`
2. The public key (contents of the `.pub` file) is `plugins.updater.pubkey`
   in `tauri.conf.json`, the key tauri-cli signs against. CI secrets:
   `TAURI_SIGNING_PRIVATE_KEY` (+ `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`); an
   optional `TITAN_UPDATER_PUBKEY` secret must hold the same key or the build
   fails.
3. `desktop.yml` compiles the committed key in as `TITAN_UPDATER_PUBKEY`
   (`option_env!`); a build without it reports "updates are not configured"
   instead of failing. Updates come from the static `latest.json` on the
   downloads origin (`https://downloads.titan.tf/launcher/latest.json`, the
   endpoint in `tauri.conf.json`, written by `scripts/release/desktop-assets.ts`;
   optional `TITAN_UPDATER_ENDPOINT` overrides it, empty = unset).
4. `tauri.conf.json` turns `bundle.createUpdaterArtifacts` on; the workflow
   turns it off when no signing key is configured, so unsigned builds still
   succeed. A local `tauri build` without `TAURI_SIGNING_PRIVATE_KEY` needs
   `--no-sign` or `--config '{"bundle":{"createUpdaterArtifacts":false}}'`.
5. Minisign covers the artifact, not the `version` in `latest.json`: whoever
   controls the update JSON could offer an *older* signed build as "newer".
   Keep the JSON on the release host (not the web app), and rotate the updater
   key after shipping a security fix so vulnerable builds stop verifying.

## Architecture

```
src-tauri/src/
  lib.rs        plugin wiring, setup (state, tray, deep links), command registry
  error.rs      AppError (thiserror) → { code, message } for the UI
  settings.rs   settings.json (atomic writes), validation
  state.rs      AppState: settings, HTTP client, session, cancellable jobs
  api.rs        backend client (session cookie added in Rust, never exposed to JS)
  auth.rs       Steam sign-in via browser + titan-desktop://auth deep link, OS keyring
  steam/        Steam root + library discovery, KeyValues (VDF/ACF) parser
  tf2.rs        install validation, tf/custom paths
  content/      manifest types + delta plan, resumable verified downloads, install pipeline
  custom/       custom folder listing/conflicts, VPK reader, zip backup/restore
  launcher.rs   servers, favorites, steam:// connect + launch
  live.rs       live stream (GET /api/live, with the session cookie) passed to the UI over a channel
  tray.rs       tray menu (open, quick connect, launch, quit)
  updater.rs    update check/install
src/
  lib/tauri.ts  typed invoke/listen with isTauri() guard → lib/mock.ts in browsers
  lib/types.ts  command + event contracts
  lib/live.ts   live stream client (shared @hype/contracts/live-connection), hint table in lib/live-topics.ts
  pages/        content, custom, servers, account, settings
```

Security notes:

- Capabilities (`src-tauri/capabilities/main.json`) grant only the app's own
  commands (generated `allow-*` permissions from `build.rs`), event
  listen/unlisten and the open/save file dialogs. No shell, fs or http plugin is
  exposed to the webview.
- CSP: `default-src 'self'`, scripts from the bundle only, `connect-src` limited to IPC;
  all network traffic happens in Rust. The live stream too: `live_stream` opens
  `GET /api/live` in Rust and hands the webview only the event text (hints such
  as "servers changed", never data or the cookie); the UI refetches through the
  normal commands. It runs while the window is shown, pauses while it is hidden
  in the tray, and reconnects on sign-in and sign-out.
- Manifests are re-validated client-side: paths (no `..`, absolute paths, drive
  letters, hidden files, Windows device names, `.part`/`.tmp`, file/folder
  clashes, odd characters), https CDN URLs (no IP literals, ports or
  credentials), per-file / per-pack size and file-count caps, response size.
  Every write goes through `join_safe`; downloads never follow https → http
  redirects.
- Custom-folder commands accept only names listed in the folder (no names
  Windows would normalise, like `...`).
- The session cookie lives in the OS keyring, bound to the origin that issued
  it; it never reaches the webview or the deep link (see below).

## Sign in with Steam

PKCE code exchange (RFC 7636 / RFC 8252), so the session never travels in a URL:

1. `start_sign_in` creates a random `state` and a PKCE verifier (memory only)
   and opens `${SITE}/api/auth/steam/sign-in?callbackURL=titan-desktop://auth?state=<state>&codeChallenge=<S256(verifier)>&codeChallengeMethod=S256`
   in the system browser.
2. After Steam OpenID the server redirects to
   `titan-desktop://auth?state=<state>&code=<one-time code>` (60 s, single use).
   `packages/auth` trusts only `titan-desktop://auth`, refuses `titan-desktop:`
   callbacks without a code challenge and never appends the cookie for them.
3. Single-instance forwards the URL to the running app, which ignores links
   whose `state` doesn't match the sign-in it started (10 min), then POSTs
   `{code, codeVerifier}` to `/api/auth/steam/desktop/exchange`. Only the
   `*.session_token` / `*.session_data` pairs of the response are kept, in the
   keyring, with the site origin. Any previous session is revoked first.

Another app that claims the `titan-desktop:` scheme, a process list or browser
history only ever sees a code that is useless without the verifier.

## Content packs (backend)

Packs are served by `apps/server` at `/api/content` and generated with:

```sh
CONTENT_CDN_URL=https://fastdl.example/tf bun apps/server/scripts/build-content-manifest.ts \
  [--root game/tf] [--pack core:Titan Core=materials,models,sound] [--pack maps:Titan Maps=maps] \
  [--dry-run] [--out manifests.json] [--concurrency 1-32] [--allow-empty]
```

File URLs are `${CONTENT_CDN_URL}/<path relative to tf/>?v=<sha256 prefix>`, the
FastDL layout plus a per-version query so caches can't serve stale bytes. They
must be https on a DNS host (no IP, port or credentials); set
`CONTENT_CDN_HOSTS=fastdl.example,…` on the server to allow only those hosts.
A pack whose folders are empty fails the run (`--allow-empty` unpublishes it
instead); symlinks are reported, not followed.

The manifest endpoint answers `If-None-Match` from a small projection (the
ETag is the hash of the exact JSON body), caches serialized manifests in
memory, sends `Cache-Control: no-cache` and is rate limited per IP.
