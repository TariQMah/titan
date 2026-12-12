```
    ___               ___                                ___
  ,--.'|_    ,--,   ,--.'|_                            ,--.'|_    .--.,
  |  | :,' ,--.'|   |  | :,'                   ,---,   |  | :,' ,--.'  \
  :  : ' : |  |,    :  : ' :               ,-+-. /  |  :  : ' : |  | /\/
.;__,'  /  `--'_  .;__,'  /    ,--.--.    ,--.'|'   |.;__,'  /  :  : :
|  |   |   ,' ,'| |  |   |    /       \  |   |  ,"' ||  |   |   :  | |-,
:__,'| :   '  | | :__,'| :   .--.  .-. | |   | /  | |:__,'| :   |  : :/|
  '  : |__ |  | :   '  : |__  \__\/: . . |   | |  | |  '  : |__ |  |  .'
  |  | '.'|'  : |__ |  | '.'| ," .--.; | |   | |  |/   |  | '.'|'  : '
  ;  :    ;|  | '.'|;  :    ;/  /  ,.  | |   | |--'___ ;  :    ;|  | |
  |  ,   / ;  :    ;|  ,   /;  :   .'   \|   |/   /  .\|  ,   / |  : \
   ---`-'  |  ,   /  ---`-' |  ,     .-./'---'    \  ; |---`-'  |  |,'
            ---`-'           `--`---'              `--"         `--'

```

<img src="https://avatars.githubusercontent.com/u/33184906?s=400&u=42a7009a493c680742afdd73142198ba987db6a2&v=4" align="right" width="180px"/>

# [titan.tf](https://titan.tf)

The code, configs and content of the Titan TF2 servers. Our own features are the `titan-*`
SourceMod plugins listed in `plugins.txt` (sources in
`tf/addons/sourcemod/scripting/titan-*.sp` and `titan-*/`); the other plugins are by
external developers (`vendor/plugins.json`). The pre-API legacy plugin set is kept read-only
in `tf/addons/sourcemod/scripting/legacy/` for reference.

Created with [SourceMod](https://www.sourcemod.net)

## In the hype monorepo

This tree lives in `game/` of the hype monorepo. The plugins listed in
`game/plugins.txt` talk to the website through the Game API v1
(`/api/game/v1`, `apps/server/src/routes/game`); the contract is
`packages/game-contract`. Design and protocol:
[`docs/game/ARCHITECTURE.md`](../docs/game/ARCHITECTURE.md),
[`docs/game/API.md`](../docs/game/API.md).

```bash
bun run game:compile               # = game/scripts/compile.sh (SourceMod 1.12, warnings are errors)
SPCOMP=/path/to/spcomp64 game/scripts/compile.sh --each-standalone
game/scripts/lint.sh               # plugin lint
bun run game:gen-sp                # regenerate the titan/events includes from the contract
bun run game:taunts "<Team Fortress 2>/tf"  # rebuild the !taunt menu from the game's item schema
bun run game:unusuals "<Team Fortress 2>/tf"  # rebuild the unusual effect lists (!lt, !re) from it
bun run --cwd packages/game-contract check && bun run --cwd packages/game-contract sp:check
bun run --cwd apps/server game:sim # two simulated servers against a throw-away test DB
```

Compiled plugins land in `build/game/plugins/` (gitignored). CI:
`.github/workflows/game.yml` (compile, lint, the titan-api SQLite gate and the
generated-docs drift check). While GitHub Actions cannot run, its `titan-plugins`
artifact is not available: build on Linux with the pinned compiler
(`scripts/vendor.sh fetch compiler`, then `scripts/compile.sh`), which is what
[`server/setup.sh`](server/setup.sh) does on each server. Installing and updating a server is
that one script: [`server/README.md`](server/README.md).
Generated references: [convars](../docs/game/CONVARS.md),
[staff commands](../docs/ops/staff-commands.md) and the player commands page
(`bun run docs:gen`).

The `!taunt` menu (`titan-cosmetics/taunt_data.sp`) is generated from the game's
own files, so it lists every taunt the installed TF2 has. After a TF2 update that
adds taunts, update the game, run `bun run game:taunts` with the path of its `tf`
folder (or set `TF2_DIR`), compile and commit. `--check` only reports whether the
committed list is out of date.

The unusual effect lists are generated the same way: `bun run game:unusuals`
writes the lost trails (`titan-plus/lost_data.sp`: every unusual hat and taunt
effect for the five particle points, the taunt effects for the "special" point),
the Titan+ respawn effects (`titan-cosmetics/respawn_data.sp`: every unusual
taunt effect) and the server's allow-lists
(`packages/game-contract/src/domains/presentation-gamemodes/unusual-lists.ts`).
Run it after a TF2 update that adds unusual effects, compile and commit.

## Useful Links

- [Issues and Suggestions Tracking](https://github.com/TitanTF/TitanTF/issues)

#### Repositories

- [API](https://github.com/TitanTF/API)
- [Website](https://github.com/TitanTF/Website)
- [Bot](https://github.com/TitanTF/Bot)
- [Launcher](https://github.com/TitanTF/Launcher)

## Repository Structure

- ∟ `plugins.txt` - The titan-* plugins compiled by `scripts/compile.sh` (one source per line)
- ∟ **vendor** - `lock.json` (pinned SourceMod / Metamod / REST in Pawn / compiler) and `plugins.json` (vendored third-party `.smx` manifest), see `docs/game/VENDOR.md`
- ∟ **custom**
  - ∟ **hub** - Gamemode and map handling scripts for the Hub server
    - ∟ **map-cfg** - Gamemode loading and unloading based on map names
    - ∟ umc_mapcycle.txt - Map cycle for UMC plugin with multi-gamemode separation
- ∟ **tf**
  - ∟ **addons/sourcemod**
    - ∟ **scripting** - Plugin sources. `titan-<name>.sp` + `titan-<name>/` per plugin; compiled by `scripts/compile.sh` (CI), never on the servers
      - ∟ **include/titan** - The cross-plugin interface (`api.inc` natives/forwards, generated `events/*.inc`)
      - ∟ **legacy** - The superseded legacy monolith (reference only, `legacy/SUPERSEDED.md`)
    - ∟ **plugins** - Vendored third-party plugins (`vendor/plugins.json`); the titan-* `.smx` are build output, not committed
    - ∟ **configs** - Plugin configs; `configs/titan/*.example.cfg` are templates for the gitignored `api.cfg` / `secrets.cfg`
    - ∟ **gamedata** - Gamedata signatures
      - ∟ tf2.titan.txt - Taunts, wearables and MvM signatures
    - ∟ **translations** - Localization files for multi-lingual text
  - ∟ **cfg** - Server config files; `titan-env.example.cfg` lists the per-environment convars
- ∟ **scripts** - Compile, lint and vendor scripts

## Cross-plugin API

Plugins talk to the website only through titan-api (`include/titan/api.inc`,
natives and forwards, docs/game/ARCHITECTURE.md §4.6) and the generated event
includes (`bun run game:gen-sp`). Each titan-* plugin publishes its own
include under `include/titan/`. For example the LAW engine (titan-law,
`include/titan/law.inc`) keeps the legacy-compatible native for other plugins:

```
native bool Law_Progress(int client, int client2, const char[] code, int points = 1, int additional = -1);
```

## Scripts

- ∟ `scripts/compile.sh` - Compiles the plugins listed in `plugins.txt` with SourceMod 1.12 (warnings are errors); `bun run game:compile` from the repo root
- ∟ `scripts/lint.sh` - Static checks over the new plugin sources (CI)
- ∟ `scripts/vendor.sh` - Downloads, verifies (sha256) and installs the pinned SourceMod / Metamod / REST in Pawn binaries from `vendor/lock.json` (see `docs/game/VENDOR.md`)

The legacy `install.sh` / `build.sh` / `package.sh` / `content.sh` / `version.sh` and the
`.github-legacy/` workflows were removed (git history keeps them). There is no deploy packager:
servers are installed and updated by [`server/setup.sh`](server/setup.sh), which compiles the
plugins on the server with the pinned compiler and copies an explicit file list, never the whole
`configs/` directory.

## Licensing

The Titan plugins and the rest of `game/` are licensed under the GPL-3.0 (`game/LICENSE`), the licence
SourceMod and its plugins use. The rest of the repository (site, server, apps) is AGPL-3.0 (root
`LICENSE`). Neither licence grants any right to the titan.tf name or logo. Valve's game files (the seal pet model and its materials) are not in
git: see `docs/game/VENDOR.md` "Custom models and materials".
Third-party plugins and their licenses: `vendor/plugins.json`; third-party includes the plugins
compile against: `vendor/includes.json`. GeoLite2 attribution and
refresh: `docs/game/VENDOR.md`.

Titan is not affiliated with Valve Corporation.
Valve, the Valve logo, Steam, the Steam logo, Team Fortress, the Team Fortress logo are trademarks and/or registered trademarks of Valve Corporation. All rights belong to Valve Corporation.
