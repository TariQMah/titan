# Live tests of the titan plugins

The live tests run the titan plugins on a real TF2 dedicated server on a developer PC, fully scripted. One command builds the plugins, installs them like on a game server, starts a local hype API with a throw-away test database, boots the server, drives it over RCON and reads the results back from the server console. No one has to join the game.

```sh
TF2DS_DIR=E:/tf2ds-hype bun run game:live
```

Exit code 0 means every check passed. Exit code 1 means a check failed, a suite did not finish, or SourceMod wrote an error.

## What a run does

1. Downloads the Windows builds of the pinned runtime (SourceMod 1.12, Metamod 2.0, REST in Pawn 1.3.2) once into a cache and checks each sha256 against `game/vendor/local-windows.json`.
2. Compiles every plugin of `game/plugins.txt` plus the test plugins in `game/tests` with the pinned compiler, as a test build (`--define TITAN_LIVETEST`).
3. Empties the test database, registers a test server in it and writes that server's token into `configs/titan/api.cfg`.
4. Installs a clean titan server into `TF2DS_DIR`: runtime, kept stock plugins, vendored plugins, gamedata, translations, configs and the fresh plugin builds. Old titan plugins, logs and local SQLite files are removed first.
5. Starts `apps/server` on `127.0.0.1` (port + 5) against the test database.
6. Starts `srcds.exe` (LAN only, console mirrored to `tf/console.log`) on `cp_badlands` and waits for RCON.
7. Runs the suites in order, then reads the SourceMod error log.
8. Saves `console.log`, `sourcemod-errors.log` and `report.json` to `build/game/live`, stops the server and the API.

## Suites

| Suite | What it checks |
| --- | --- |
| boot | Every extension loads; every plugin of `game/plugins.txt` is loaded and running |
| api | titan-api goes Online against the local API, the clock syncs, heartbeat events reach the database as applied, a heartbeat ping with the current map and the SourceMod and plugin versions is stored, the outbox drains, no dead letters, no rejected or expired events |
| arcade | The casino gate (`include/titan/arcade.inc`): its decision for each `arcade` section the API can send (no linked answer or under 18, 18+, API down, flag off, not in game, unknown), the refusal line and its length; then every gated casino, coinflip, bounty, chest, farm, lottery and giveaway command run by a bot with the gate forced (test build only, `titan_livetest_arcade`): flag off returns `Plugin_Continue` (no such command), refused answers with the line, 18+ passes |
| taunts | One bot of each of the 9 classes; every `!taunt` menu entry plays on every class that can use it |

Run some suites only with `--suites boot,api,arcade`.

## Setup on a new PC

1. Install a TF2 dedicated server that nothing else uses, for example with `steamcmd +force_install_dir E:\tf2ds-hype +login anonymous +app_update 232250 +quit`. The run overwrites its titan files and its `server.cfg`.
2. Install Git for Windows (the compile script needs its bash; WSL bash cannot run the Windows compiler). Set `LIVE_BASH` to use another bash.
3. Have a MongoDB replica set on this PC. The default is `mongodb://127.0.0.1:27017/hype_test_game_live?replicaSet=rs0`. Point elsewhere with `LIVE_DATABASE_URL` or `--db`. The database name must contain `test`, because the run drops it.
4. `bun install` in the repo.

## Options

| Option | Env | Default |
| --- | --- | --- |
| `--server DIR` | `TF2DS_DIR` | required |
| `--db URL` | `LIVE_DATABASE_URL` | local `rs0` on 27017, database `hype_test_game_live` |
| `--port N` | `LIVE_PORT` | 27400 (game UDP and RCON TCP) |
| `--api-port N` | `LIVE_API_PORT` | port + 5 |
| `--map NAME` | | `cp_badlands` |
| `--suites a,b` | | all |
| `--keep` | | off |
| | `LIVE_CACHE_DIR` | `build/game/live/cache` |

`--keep` leaves the server and the API running after the suites and prints the RCON password of the run, so you can poke at it by hand. Ctrl+C stops the API; stop `srcds.exe` yourself.

## Adding a test

Checks run inside the plugins and print lines the harness reads (`game/tests/include/titan/test.inc`):

```
[TITAN TEST] PASS <suite>: <check>
[TITAN TEST] FAIL <suite>: <check> (<detail>)
[TITAN TEST] DONE <suite> checks=<n> failed=<n>
```

1. Add a server command that runs the checks with `TitanTest_Begin`, `TitanTest_Check` and `TitanTest_End`. Put it in `game/tests/titan-livetest.sp` when it only needs public natives and commands. When it needs a plugin's internals, put it in that plugin under `#if defined TITAN_LIVETEST`, as `titan-cosmetics/livetest.sp` does.
2. Add the suite to `scripts/game/live/suites.ts`: the RCON commands that set the scene, the command that runs the checks, and any check the harness makes itself (for example in the database).
3. A suite must always print its `DONE` line, also when a check fails early, or the run waits for it until the timeout.

Release builds never define `TITAN_LIVETEST`, so test code never ships.

## Unit tests

`bun test scripts/game/live` runs the unit tests of the console and error log parser (`report.test.ts`) without a server.

## Found by the live tests

- SourceMod 1.11 on the servers refused plugins compiled by the 1.12 compiler ("code is too new"). The pinned runtime is now SourceMod 1.12 with its own gamedata (`game/vendor/lock.json`), so the stock gamedata files are no longer kept in the repo.
- REST in Pawn 1.3.1 sent request bodies in chunks that its Windows build encodes wrongly, so the API refused every event batch. 1.3.2 sends a Content-Length.
- titan-law marked `FriendlySimple_IsFriendly` optional too late, so titan-law and every plugin that needs it failed to load without the friendlysimple plugin.
- Every `!taunt` menu entry silently did nothing: `Taunt_Execute` built its temporary item with TF2Items, which is not in the pinned runtime. It now builds the item as a plain `tf_wearable_vm`, and all 350 menu entries (each class's own taunts plus the all-class ones) play on a bot of each class.

## Notes on bots

- Test bots are added with `noquota`, or TF2's bot quota manager kicks them again within a second.
- titan-livetest turns off `tf_bot_reevaluate_class_in_spawnroom` (a cheat cvar, so server.cfg cannot), and server.cfg sets `tf_bot_keep_class_after_death 1`, so each bot keeps its class.
- Partner taunts (High Five, Rock Paper Scissors and the like) need open space in front. The taunt suite turns a bot through four directions, then moves it to the spot where another class last played a taunt and tries again, up to three spots, before it counts a taunt as failed.
