# Game server third-party binaries and data

Nothing compiled by a third party is committed under `game/` except the
vendored plugin binaries listed in `game/vendor/plugins.json`. Everything
else is fetched at deploy, pinned and checksummed.

## Runtime: SourceMod, Metamod:Source, REST in Pawn

`game/vendor/lock.json` pins each artifact: version, file name, sha256, the
upstream URL and a mirror URL. `game/scripts/vendor.sh` downloads the first
URL that answers into a cache (`~/.cache/hype-game-vendor`), checks the
sha256 **before** extracting, and refuses otherwise.

```sh
game/scripts/vendor.sh install /path/to/server/tf     # metamod + sourcemod + ripext into tf/addons
game/scripts/vendor.sh fetch compiler .sm              # SourceMod 1.12 compiler (CI)
game/scripts/vendor.sh verify                          # download + verify everything
```

`install` keeps only the TF2 engine builds (`*.2.tf2.so` and the generic
libraries); `KEEP_OTHER_GAMES=1` keeps the rest. From the SourceMod tarball
it also installs the stock `adminmenu.smx` (the vendored `spec.smx` hard-requires
its library) with `adminmenu.phrases.txt` / `common.phrases.txt`, and copies
`configs/adminmenu_sorting.txt` only when the server has none (lock.json
`defaults`). Other configs, gamedata, translations and plugins come from
`game/tf`.

| Artifact | Version | Notes |
| --- | --- | --- |
| `sourcemod` | 1.12.0-git7265 | What the servers run: the same build as the compiler, because SourceMod 1.11 refuses plugins compiled by 1.12 (found by the live tests, `docs/game/LIVE-TESTS.md`). Its stock gamedata comes with it and is no longer kept in `game/tf`. 7265 (was 7255): its TF2 extension calls `CObjectTeleporter::PlayerCanBeTeleported` with stack arguments, matching current TF2 and its own `sm-tf2.games.txt` (upstream #2621); 7255's detour expects the old `regparm` clone and crashed 32-bit servers once the gamedata updater gave it the new signature (13 Dec 2026). It also carries the new Windows `FireOutput` signature. Plus the stock `adminmenu` plugin. |
| `metamod` | 2.0.0-git1286 | Byte-identical to the committed `addons/metamod/bin`. |
| `ripext` | 1.3.2 | REST in Pawn (titan-api's HTTP client), x86 + x64. 1.3.2 sends request bodies with a Content-Length; 1.3.1's chunked bodies broke on Windows. |
| `compiler` | 1.12.0-git7265 | For `game/scripts/compile.sh` in CI and the live tests. |

**Gamedata auto-update stays off.** SourceMod's own updater (`DisableAutoUpdate`
in `configs/core.cfg`, `"no"` in the stock file) replaces gamedata at every
start with upstream's newest, which is written for the newest SourceMod build,
not the pinned one. On 13 Dec 2026 it gave the HK x1000 server (git7255) the
git7265 `sm-tf2.games.txt`; the 7255 teleporter detour then crashed the game
whenever a player touched a teleporter. The repo `core.cfg` ships `"yes"`,
`game/server/setup.sh` forces `"yes"` on the server on every run (its stock
copy is installed only when missing), and `check:hygiene` fails if either
changes. To take a gamedata fix, bump the pin: `vendor.sh install` then
installs the gamedata that ships with that build.

**Installing over a running server.** `vendor.sh install` writes only files
that differ from the pinned build, each through a temp file renamed over the
target: a running server keeps the old file mapped, the next start loads the
new one (rewriting a loaded `.so` in place crashed the 64-bit server, 12 and
13 Dec 2026). `vendor.sh check <tf-dir>` exits 3 and lists the files when the
runtime differs; `setup.sh` uses it to stop the game before a runtime change
(nobody on, or `--restart`) or to leave the change pending (`--no-restart`,
or players on).

**Required dependencies stay inside this runtime.** A plugin that includes
an extension or library include with `REQUIRE_EXTENSIONS` / `REQUIRE_PLUGIN`
defined does not load when that dependency is missing. `bun run game:deps`
(`scripts/game/plugin-deps.ts`, part of `check:hygiene`) fails when a plugin
in `game/plugins.txt` requires an extension outside the SourceMod build above
plus `ripext`, or a library plugin that is not listed. It reads the enabled
vendored `.smx` too: their `__ext_*` / `__pl_*` public variables (with the
`required` flag SourceMod checks) come straight from the bytecode
(`scripts/game/smx.ts`), and libraries resolve by name against the titan
plugins, the `libraries` of enabled `plugins.json` entries and the stock
`adminmenu`. That is why `auto_steam_update`, `discord`,
`workshopbrowserstrip` (SteamWorks) live in `plugins/disabled/`, because
the SteamWorks extension is not pinned. To bring one back, pin the
extension in `lock.json` + `vendor.sh install` first. Optional extras are
included with the symbol undefined and checked at runtime — e.g.
titan-cosmetics uses **TF2Items** (not vendored) only when
`GetExtensionFileStatus("tf2items.ext") == 1`: without it, the skin wearable
is skipped and everything else (body colour, item taunts, respawn effects,
radio, voice lines, zombie, third person) works. To ship TF2Items,
pin it here and in `vendor.sh install` like `ripext`.

**Mirror.** AlliedModders deletes old smdrop builds (git7210, the previous CI
pin, now returns 404). Keep a copy of every pinned file as an asset of the
`game-vendor` release on titantf/hype (the second URL in the lock):

```sh
gh release create game-vendor --repo titantf/hype --title "Game vendor mirror" \
  --notes "Pinned third-party game binaries (game/vendor/lock.json)" || true
VENDOR_CACHE=/tmp/v game/scripts/vendor.sh verify
gh release upload game-vendor /tmp/v/* --repo titantf/hype --clobber
```

`vendor.sh` sends `GITHUB_TOKEN` to that mirror only (CI passes the job
token).

**Bumping.** Change `version`, `file`, both `urls` and `sha256` together
(`curl -fsSLo f <url> && sha256sum f`), upload the new file to the mirror,
run `vendor.sh verify` and, for the compiler, `bun run game:compile` with the
new `spcomp64`. Dependabot cannot see this file.

## Vendored plugins (`game/vendor/plugins.json`)

The 24 `.smx` under `addons/sourcemod/plugins/` (13 active) and
`plugins/disabled/` (11) are third-party or legacy builds without source in the
repo. The manifest records each one's upstream, version, the binary's
`myinfo` (name, author, version), license and sha256; `bun run check:hygiene`
fails when a committed `.smx` is missing from it, its hash differs or its
`myinfo` drifts from the binary, and `.gitignore` ignores every other `.smx`
under `game/`. "unknown" upstream/license entries still need an owner to
identify them, or to drop the plugin.

This repository carries none of these binaries (no compiled plugins in the
public copy: several have no source or an unclear licence).
`game/vendor/plugins-bytecode.json` records what the CI checks read from each
one, its required extensions and libraries and its registrations (commands,
convars, natives, libraries, autoexec configs), pinned to the manifest's
sha256. `scripts/game/plugin-deps.ts` and `scripts/game/collisions.ts` read a
binary when it is present and its record otherwise, and
`scripts/game/vendored-record.test.ts` fails when a manifest entry has no
record at its sha256. After a binary change, regenerate it from a folder that
holds the binaries: `bun scripts/game/vendored-record-gen.ts --write <dir>`, then
`bunx biome format --write game/vendor/plugins-bytecode.json`.

`modified: true` marks Titan-edited or Titan-branded builds whose source is
not in the repo (`sourceStatus: missing`): `clientprefs` (stock 1.10 with
`sm_settings` removed so titan-players owns `!settings`), `pets_tf2`,
`preventnsfwsprays`, and the disabled `discord` (Zipcore's Discord API, not
`scripting/legacy/titan/discord.sp`) and `autoreload`. They cannot be rebuilt or patched: recover the
source from upstream plus documented patches (`scripting/vendor/<name>/`),
or replace the plugin (for `clientprefs`, the stock 1.11 build once
`sm_settings` no longer collides).

`updater.smx` was moved to `plugins/disabled/`: it downloads and replaces
plugins at runtime from URLs embedded in other plugins, several over plain
http (e.g. `calladmin`'s `http://plugins.gugyclan.eu/...`), so unaudited
code would run on the servers. Re-enable it only after auditing every
updater URL. Building these plugins from pinned sources in CI is the next
step for the active ones (start with `tf2attributes`, `tf_econ_data`,
`nativevotes`, which have public repositories).

## Vendored SourcePawn includes (`game/vendor/includes.json`)

`scripting/include/` holds ~470 files, most of them used only by
`scripting/legacy/` or by nothing. `compile.sh` searches SourceMod's own
include dir first, so the SM 1.10 copies of stock includes in the repo are
never compiled. What the titan plugins actually reach outside
`include/titan/` is 8 third-party files: `SteamWorks.inc`, `idlesystem.inc`,
`ripext.inc` + `ripext/{http,json}.inc` (byte-identical to the pinned ripext
1.3.2 artifact), `sourcebanspp.inc`, `tf2attributes.inc` and `tf2items.inc`.
`includes.json` pins each (upstream, version, license, sha256) and lists the
stock names of the pinned SM 1.12 compiler; `check:hygiene`
(`scripts/hygiene/game-includes.test.ts`, walker in `scripts/game/includes.ts`)
fails when a plugin starts using an unlisted include, a listed one changes or
an entry goes unused. Still open: moving the legacy-only includes under
`scripting/legacy/include` (or deleting them; history keeps them).

## GeoLite2 (player country)

`titan-api/sessions.sp` and `titan-chat/format.sp` use SourceMod's GeoIP
natives, which read `addons/sourcemod/configs/geoip/GeoLite2-City.mmdb`. The
file is **not committed** (`.gitignore`): the copy that was committed dated
from 2019-12-17 and gave wrong countries for reallocated ranges. Install a
current copy with MaxMind's `geoipupdate` on each game server, weekly (the
GeoLite2 EULA requires keeping it current and deleting outdated copies):

```ini
# /etc/GeoIP.conf (AccountID and LicenseKey from the MaxMind account; keep
# them out of git)
AccountID <id>
LicenseKey <key>
EditionIDs GeoLite2-City
DatabaseDirectory /path/to/server/tf/addons/sourcemod/configs/geoip
```

```cron
17 4 * * 3  geoipupdate -f /etc/GeoIP.conf
```

Attribution (shown wherever GeoIP-derived data is displayed, e.g. the site
footer or the profile country flag tooltip): *This product includes GeoLite2
data created by MaxMind, available from https://www.maxmind.com.*

Without the file the GeoIP natives fail: `session.start` carries an empty
`country` (titan-api/sessions.sp) and chat shows `??`. Install it before the
first start on a new server.

## Custom models and materials

`tf/models/props_selbyen/*` (the seal pet model) and `tf/materials/models/**`
(its materials and the Pyro lightwarp they use; 17 files, about 4 MB) are
Valve's Team Fortress 2 files, so they are not in git (the repository is
AGPL-3.0, and Valve's files are not ours to relicense). They are listed with
their sha256 in `scripts/valve-assets/manifest.json`; get them from our FastDL
with `bun scripts/valve-assets/fetch.ts --only game/` (needs `bzip2`), which
checks every hash. `check:hygiene` fails on any committed Source engine model,
texture, material, map, pack, particle or sound file, and on any tracked file
over 5 MB.
