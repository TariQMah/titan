# Game API v1 and plugin architecture

Status: **design, revision 2 (after adversarial review), approved for implementation**. This
document covers the TF2 game-server plugins in `game/tf/addons/sourcemod/scripting` and the
Hono backend in `apps/server`. Read `docs/CONVENTIONS.md` first for the backend conventions
(wallet, `withTransaction`, legacy table maps, http helpers, jobs). This document only adds
rules for the game layer. Appendix A lists every review finding and where it is addressed,
or why it was rejected.

Sources used: the game inventory (8 groups, **281 legacy DB call sites**, 341 source files),
`docs/legacy/schema.json`, every `<pkg>LegacyTableMap` in `packages/db/src/models/*.ts`, the
existing game-plugin API in `apps/server/src/routes/servers/game.ts` +
`apps/server/src/services/servers/game.ts`, and the review of revision 1 (indirect writers,
`services/*/errors.ts`, `packages/db/src/lib/tx.ts`, vendored `include/ripext/*.inc`).

---

## 0. Why: the current state

- **Two monoliths.** `core.sp` ("Titan 2 – Chaos Engine") and its fork `titan-core.sp` include
  the whole `titan/**` tree (about 300 files) through `titan/include.sp`. There are also two
  side plugins: `role.sp` (admin flags from MySQL) and `content.sp` (content distributor).
  The split plugins `titan-chat.sp`, `titan-contracts.sp`, `titan-hud.sp`, `titan-items.sp`,
  `titan-law.sp`, `titan-plus.sp`, `titan-progression.sp`, `titan-settings.sp`,
  `titan-supply.sp` and `titan-update.sp` are **0-byte placeholders**.
- **The plugins talk to the legacy MySQL `titan` DB directly.** There are 281 call sites, all
  built with `SQL_QueryFormat` (a plain `VFormat` that does no escaping). That gives SQL
  injection through report text, inventory search and shop search, plus format-string
  injection in chat.
- **Economy writes are not safe.** Each one is a fire-and-forget `UPDATE user SET currency =
  currency ± x`. There is no ledger, no transaction and no idempotency. Purchases, sells,
  bounties and casino settlements are check-then-act races (dupes, overdraws). Many more
  writes are **indirect** (`Client_AddCredits`, `Client_AddGems`, `Client_AddXP`,
  `Item_Create` called from ~40 files); §16.2 maps those behaviours.
- **Progress gets lost.** Quest, challenge and contract progress sits in memory and is written
  back as an absolute overwrite every 120–300 s. `Client_ClearVariables` runs before the
  disconnect sync, so progress is lost on every disconnect.
- **Settings are hard-coded** in the plugins. New code reads every secret from gitignored config.
- **Polling is wasteful.** Global chat polls MySQL every 1 s per server, RCON every 5 s,
  updates every 60 s, and notifications every 120 s per player.

## 1. Principles (non-negotiable)

1. **Plugins never touch a remote database.** The only database a plugin may open is a
   **local SQLite** file (SourceMod DBI `sqlite` driver, `SQLite_UseDatabase("titan_local")`),
   opened by `titan-api` only. It serves as a read cache and as a durable **outbox**. All
   writes to it are **synchronous on the main thread** (§4.1), so they never queue behind
   other plugins' MySQL work. `databases.cfg` `"titan"` and the MySQL extension are not used
   by any new plugin.
2. **All authoritative state lives behind the backend API** (MongoDB via `@hype/db`). The
   plugin holds caches, never truth: balances, inventory, progress, roles and bans always come
   from the API.
3. **HTTP only via ripext** (`HTTPRequest`, `JSONObject`/`JSONArray`). One shared client lives
   in `titan-api`; other plugins never construct HTTP requests to the backend themselves.
   Third-party HTTP that has nothing to do with the backend (OpenTDB trivia) may use ripext
   directly. The ripext ownership and error rules in §4.7 are mandatory.
4. **Auth is the existing per-server Bearer token.** This is the token model from
   `GameServer.apiKeyHash`: the server stores sha256 of a `gs_…` token, `serverFromToken()`
   resolves it, and the admin registry rotates it (with a grace window, §9.1). There is no
   second auth scheme. In production the transport is HTTPS only.
5. **A server token is a bounded capability, not a master key.** Each `GameServer` has a
   trust tier, an allow-list of event classes, and value-flow budgets (§9.2). The server
   never lets one token act for players who are not provably on that server, and it never
   lets one token mint web sessions for staff or move unbounded value.
6. **Every mutation is an idempotent event** whose id is deterministic: `<installId>:<seq>`
   (§5.6). It is written to SQLite **before** anything is sent. The server applies each event
   exactly once and returns a result for each one.
7. **The server decides values.** The plugin reports *what happened* (a kill, active
   playtime, a purchase request, a chest use, a base XP award with its reason). The server
   computes prices, rewards, **multipliers**, RNG outcomes, drop amounts, Elo, level-ups and
   **time-based rewards**. It never trusts a price, an amount of currency, a multiplier or a
   random result supplied by the plugin, and it never trusts `occurredAt` beyond the
   monotonic bounds of §5.1.
8. **"Immediate" means immediate.** An action a player is waiting for (purchase, casino,
   consume, contract accept) is applied within its deadline (default 60 s after
   `occurredAt`) or not at all (`expired`). It is never charged hours later.
9. **Small plugins with one job each.** Each plugin compiles on its own with spcomp 1.12
   (`#pragma semicolon 1`, `#pragma newdecls required`, new-style syntax, no warnings). The
   only dependencies are on `titan-api`, the frozen interface includes and the foundation's
   `include/titan/common/*.inc` stocks. There are no cycles.
10. **Degrade, don't die.** If the API is down, gameplay continues. Progress accumulates in
    SQLite, players are served from the cached snapshot, and actions that need a server
    answer (shop, casino, consumables) are refused politely.

## 2. Topology

```
 TF2 server (SourceMod 1.12)                                   Backend (Bun + Hono)
┌───────────────────────────────────────────────┐            ┌──────────────────────────────────────────┐
│ titan-items  titan-quests  titan-casino  ...  │            │ /api/game/v1  (routes/game/**)           │
│      │ natives/forwards (include/titan/*.inc)  │            │   requireGameServer (Bearer, trust tier) │
│      ▼                                         │  HTTPS     │   bodyLimit ─► POST /events:batch        │
│ titan-api ── outbox ─► sync worker ────────────┼──────────► │     install binding, capability check    │
│   │  ▲     (per-player chains, backoff,        │  JSON      │     per-player chain ─► apply loop       │
│   │  │      breaker, imm deadlines)            │            │     GameEvent (unique installId+seq)     │
│   │  └─ snapshot cache ◄── GET snapshot/ETag ──┼──────────► │     reward kernel, budgets, presence     │
│   │       ◄── hot values in batch response ────┤            │   GET /players/:id/snapshot              │
│   ▼  (synchronous, main thread)                │            │   POST /players:revs, GET /bootstrap     │
│ SQLite titan_local.sq3                         │            │ services/game/** → @hype/db models       │
│  outbox | counters | sessions | player_chain   │            │ change streams → GamePlayerRev ($max of  │
│  snapshot_cache | kv | dead_letter             │            │   cluster time; no double bumps)         │
└───────────────────────────────────────────────┘            └──────────────────────────────────────────┘
```

## 3. Configuration and secrets

Install / update procedure: docs/ops/game-servers.md. Every convar of
the titan-* plugins (generated): [CONVARS.md](CONVARS.md).

- File `addons/sourcemod/configs/titan/api.cfg` (KeyValues), **gitignored**. The repo commits
  `api.example.cfg` next to it:

  ```
  "TitanAPI"
  {
      "base_url"        "https://hype.example.com/api/game/v1"   // must be https unless allow_insecure
      "token"           "gs_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
      "allow_insecure"  "0"     // 1 only for local dev (http://127.0.0.1:3000)
      "timeout"         "10"    // seconds per request (long-poll requests use wait + 10)
      "hibernation"     "0"     // 0 = titan-api forces tf_allow_server_hibernation 0 (default)
  }
  ```

- **The token is read from the file only.** There is no `titan_api_token` cvar: a cvar can be
  printed by the server console and by RCON output (which the website's RCON feature posts
  back to the site), and `FCVAR_PROTECTED` only hides it from clients. The only cvar override
  is `titan_api_url` (not secret), and it may only name the `base_url` host or a host listed
  in `api.cfg` `"allowed_hosts"`: the Bearer token is never sent to a host that came from a
  cvar alone (an admin with the cvar flag could otherwise redirect it). It is re-read in
  `OnConfigsExecuted` (so `server.cfg` works) and every effective `base_url` change is
  logged with `LogAction`. `sm_titanapi_reload` (root) re-reads the file and probes
  immediately.
- **The token is never logged.** Debug logging redacts the `Authorization` header and every
  key named `token`. `sm_titanapi_status` prints only the first 6 characters of the token's
  sha256.
- `.gitignore` gets `game/tf/addons/sourcemod/configs/titan/api.cfg`,
  `game/tf/addons/sourcemod/configs/titan/*.local.cfg` and
  `game/tf/addons/sourcemod/data/sqlite/titan_local*`.
- **Cloning a server box:** never copy `data/sqlite/titan_local*`. The file holds the
  install identity (§5.6) and pending events. A copied file is detected server-side
  (`BOOT_SUPERSEDED`, §5.6) and the clone stops syncing until an admin resolves it.
- The repo also commits `configs/titan/bootstrap.default.json` (no secrets): the baked
  content/precache list, welcome text and command list used on first boot when the API is
  down and `kv` is empty (§7.5).
- Other leaked legacy secrets (Sentry DSN, teamwork.tf key, Discord tokens) move to:
  - gitignored `configs/titan/secrets.cfg`, read by the plugin that needs it (only Sentry,
    in `titan-server`); or
  - **server env** (`STEAM_API_KEY`), because that lookup moves server-side. The
    teamwork.tf key has no successor: the creator tag comes from titan.tf's own data.

## 4. `titan-api`: the core plugin (foundation)

`scripting/titan-api.sp` + `scripting/titan-api/*.sp`. It registers the library `"titan-api"`.
Its interface is `scripting/include/titan/api.inc`.

### 4.1 Local SQLite (`data/sqlite/titan_local.sq3`)

SourceMod runs **every** threaded SQL query of **every** plugin on one DB worker thread. The
third-party plugins that stay (SBPP during transition, weddings, calladmin) do remote MySQL on
that thread, and a slow or hung MySQL connect would stall threaded SQLite work behind it.
Threaded callbacks also arrive on game frames, which stop while the server hibernates.

Therefore **all `titan-api` SQLite access is synchronous on the main thread**: prepared
`DBStatement`s (`SQL_PrepareQuery` + `SQL_Bind*` + `SQL_Execute`) and `SQL_FastQuery` for
`BEGIN`/`COMMIT`. Nothing is ever formatted into SQL text (payloads contain player text).
`titan-api` never issues a threaded query on this connection, so no `SQL_LockDatabase`
is needed. The file is opened once in `OnPluginStart` with
`SQLite_UseDatabase("titan_local", err)`, then
`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=50;`. A small
transaction costs tens of microseconds. `synchronous=NORMAL` in WAL mode survives a process
crash (the realistic failure); a power loss can lose the last few commits, which is
acceptable. "Written before sent" is now literally true, and the async read-then-delete races
of revision 1 disappear.

```sql
CREATE TABLE IF NOT EXISTS outbox (
  seq          INTEGER PRIMARY KEY AUTOINCREMENT,   -- per-install monotonic; event id = '<installId>:<seq>'
  type         TEXT NOT NULL,                       -- e.g. "items.equip"
  class        TEXT NOT NULL,                       -- value | progress | settings | social | session | server (from events/*.inc)
  steamid      TEXT,                                -- SteamID64 or NULL for server-scoped events
  session_id   TEXT,                                -- connection-scoped session id (§4.5); NULL for server-scoped
  prev_seq     INTEGER,                             -- previous seq of the same steamid on this install (per-player chain)
  payload      TEXT NOT NULL,                       -- JSON (<= 8 KB)
  occurred_at  INTEGER NOT NULL,                    -- unix seconds, TitanAPI_Now() (monotonic)
  deadline_at  INTEGER,                             -- imm events: occurred_at + 60; unsent rows past it are dropped
  max_age      INTEGER NOT NULL DEFAULT 604800,     -- drop locally after this many seconds (never for sent value rows)
  immediate    INTEGER NOT NULL DEFAULT 0,          -- 1 = a player is waiting for the result
  attempts     INTEGER NOT NULL DEFAULT 0,          -- 0 = never sent (only these may be compacted/re-stamped/dropped)
  last_error   TEXT
);
CREATE INDEX IF NOT EXISTS outbox_player ON outbox(steamid, seq);
CREATE TABLE IF NOT EXISTS player_chain (           -- per-player chain head and backoff ('' = server-scoped group)
  steamid TEXT PRIMARY KEY, last_seq INTEGER, attempts INTEGER NOT NULL DEFAULT 0,
  next_try_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS counters (               -- hot counters not yet turned into events
  steamid TEXT NOT NULL, key TEXT NOT NULL, delta INTEGER NOT NULL,
  first_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  PRIMARY KEY (steamid, key)
);
CREATE TABLE IF NOT EXISTS sessions (               -- open connection-scoped sessions (survive map change and plugin reload)
  userid INTEGER NOT NULL, steamid TEXT NOT NULL, session_id TEXT NOT NULL,
  started_at INTEGER NOT NULL, map_end_at INTEGER,  -- map_end_at set while the player is in a map transition
  PRIMARY KEY (steamid)
);
CREATE TABLE IF NOT EXISTS snapshot_cache (
  steamid TEXT NOT NULL, section TEXT NOT NULL, rev TEXT NOT NULL,
  body TEXT NOT NULL, fetched_at INTEGER NOT NULL,
  PRIMARY KEY (steamid, section)
);
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL, etag TEXT, fetched_at INTEGER NOT NULL);
  -- reserved keys: 'install_id', 'clock_offset', 'clock_last', 'bootstrap'; read cache rows 'get:<path>'
CREATE TABLE IF NOT EXISTS dead_letter (            -- rejected/expired/dropped events, kept 7 days for debugging
  seq INTEGER PRIMARY KEY, type TEXT, steamid TEXT, payload TEXT, status TEXT, code TEXT, at INTEGER
);
-- schema v2: ordering chains by `chain` (the steamid, or '#<type>' for server-scoped rows,
-- so a retrying heartbeat never blocks a jackpot draw); player_chain.steamid holds that key.
ALTER TABLE outbox ADD COLUMN chain TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS outbox_chain ON outbox(chain, seq);
CREATE INDEX IF NOT EXISTS outbox_chain_ready ON outbox(chain, immediate, attempts);  -- index-only ready queries
CREATE INDEX IF NOT EXISTS outbox_counters ON outbox(type, attempts, steamid, session_id);
```

- At open, `PRAGMA quick_check` must answer `ok`; a malformed file is renamed to
  `titan_local.corrupt-<time>.sq3` (WAL/SHM too), recreated and logged. A failed `BEGIN` or
  `COMMIT` is reported (`Store_Commit` returns false): `TitanAPI_Emit*` then returns false,
  hands out no id and registers no callback, and a counter flush keeps its deltas pending.
- After an unclean shutdown (no `clean_shutdown` mark in `kv`) the outbox sequence skips
  100 000 ids before anything is emitted, and a server `seqFloor` (§5.6) strictly **above**
  the local sequence raises it (to `seqFloor + 1000`): lost commits or a VM snapshot restore
  never reuse stored ids. `seqFloor` is the last seq the server stored, so `seqFloor ==`
  the local sequence is the steady state after the outbox drained and changes nothing (raising
  on equality used to add 1 000 per drained batch and overflow the 32-bit seq within months).
  Above 1.9 × 10⁹ the plugin logs hourly that a new install id is needed before 2³¹.

Caps and overflow:
- `outbox` holds at most **50 000 rows**. At ~2 rows/s per busy server that is only ~7 h, so
  the cap is defended by **compaction first, then dropping**:
  1. While not `Online` (Degraded, Misconfigured, Starting) and above 10 000 rows,
     **never-sent** rows (`attempts = 0`) are compacted every minute: all never-sent
     `counters.delta` rows of one **session** merge into its **newest** one (deltas summed per
     key, `from` = min, `to` = max; the newest row's `occurredAt` covers every merged window,
     so the server credits the whole span). Rows that may have reached the server
     (`attempts > 0`) are never merged, because their id may already be applied. The merged
     rows' in-flight counter amounts move under the kept row's seq, so its result settles
     them (`TitanAPI_GetPendingCounter` stays exact). A backlog above 10 000 rows is logged
     every 5 min.
  2. Only if compaction is not enough, never-sent rows of class `social` (`chat.message`)
     and then `settings` (superseded by a newer `player.settings.set` of the same player)
     are dropped. Classes `value`, `progress` and `session` are **never** dropped; when only
     those remain, new emits of classes `social`, `settings` and `debug` fail fast and the
     server logs `LogError` once per minute.
  3. Every drop relinks the per-player chain in the same SQLite transaction
     (`UPDATE outbox SET prev_seq = :dropped.prev_seq WHERE prev_seq = :dropped.seq`), copies
     the row to `dead_letter` and fires `TitanAPI_OnEventResult(..., TitanEvent_Dropped)`.
- With time rewards derived from `playtime:*` counters (§6) there is no `economy.tick` and
  no `playtime.tick` event any more, so the row rate is dominated by one `counters.delta` per
  player per 15 s.
- Counters mirrored before a crash become `counters.delta` rows of the player's last session
  at the next start, split into rows of ≤ 200 keys and ≤ 7.5 KiB; without a known session
  they go to `dead_letter` (`dropped NO_SESSION`). Nothing is deleted silently. Local drops
  of the last 24 h, the depth, the oldest row's age and the breaker state are reported in
  every `server.heartbeat` (`outbox`, via `TitanAPI_GetOutboxStats`): the admin game-API
  page shows them per install and an open `outboxDrops` alert lists an install that dropped
  events.
- `snapshot_cache` rows older than 30 days and `kv` rows `get:*` older than 24 h (or beyond
  2 000 rows, oldest first) are purged at map start.

### 4.2 Event creation (`TitanAPI_Emit*`)

1. Validate the event: `type` matches `^[a-z]+(\.[a-zA-Z]+){1,3}$`, it is a known type in
   the generated `events/*.inc` tables (which also give its `class` and whether it is
   immediate), and the payload serialises to at most 8 KB.
2. **Lazy session start.** If `client` has no open session row yet (another plugin emits in
   its own `OnClientPostAdminCheck` before `titan-api` ran), `titan-api` first inserts the
   player's `session.start` (§4.5) in the same SQLite transaction. An event can therefore
   never precede its session.
3. In one synchronous SQLite transaction: `INSERT` the row (with `occurred_at =
   TitanAPI_Now()`, `prev_seq = player_chain.last_seq`, `session_id`, and `deadline_at` for
   immediate types), then update `player_chain.last_seq`. `seq` comes from AUTOINCREMENT
   (`SQL_GetInsertId`), and the event id is `<installId>:<seq>`; it is not stored.
4. If a per-call callback was given, store it in a `PrivateForward` keyed by event id (§4.7),
   so a callback whose plugin was unloaded is dropped instead of called.
5. If the event is immediate, wake the sync worker.

`TitanEmit_FailIfOffline` changes this: when the state is `Degraded` **or `Misconfigured`**,
the event is **not** queued. The call returns `false` and the callback fires synchronously
with `TitanEvent_Offline`. Every action whose result the player is waiting for uses this flag
(purchases, casino, consumables, contract accept). A late, unexpected effect is worse than a
refusal, and §5.3 enforces the deadline on the server as well.

**Effects are driven by the persistent forward, not by callbacks.** Per-call callbacks are a
convenience and are lost on a plugin reload or a `titan-api` reload. Every domain plugin that
applies an in-game effect (consumable, purchase, casino animation) does so from
`TitanAPI_OnEventResult`, using only data in the event's `result` (which carries everything
needed: `itemRef`, slot, outcome). If the player is no longer in the same session when an
`applied` consume arrives, the plugin emits `store.consume.undelivered {consumeEventId}` and
the server refunds once (§13).

### 4.3 Sync worker

There is **one lane with one request in flight**. Ordering is guaranteed **per player** by the
chain (`prev_seq`), not by a global priority order.

| Parameter | Value |
|---|---|
| Tick | 1 s timer; immediate events wake it within 100 ms |
| Flush when | any immediate row ready; or ≥ 25 rows ready; or oldest ready row ≥ 5 s old; or the previous batch was cut by the size limits (more rows are known to wait); or on map end / plugin end / admin `sm_titanapi_flush` |
| Selection | chains whose `player_chain.next_try_at ≤ now`; chains with a **never-sent** immediate row first (such a row lets its chain skip the backoff **once**: after the send it counts as a normal row, so `retryAfterMs`/`Retry-After` and the backoff hold for every chain that keeps retrying); **within a chain always the oldest rows in `seq` order**. A chain is backed off once per batch however many of its rows retried. Both ready queries are index-only (`outbox_chain_ready`). |
| Batch size | ≤ 100 events **and** ≤ 60 KB, computed in SQLite (`SUM(length(payload)) + 256 × n`) before building; the batch is built as a `JSONArray` and posted as JSON, never stringified into a SourcePawn buffer |
| Request timeout | 10 s (long-poll requests: `wait + 10 s`, set per request) |
| Retry backoff | full jitter, **per player chain** (`player_chain.attempts/next_try_at`): `delay = random(0, min(60 s, 1 s × 2^attempts))`; server `retryAfterMs` / `Retry-After` wins. `retry` answers that say nothing about the chain — `BATCH_TIME_BUDGET`, `BLOCKED_BY_PREVIOUS`, `BATCH_IN_PROGRESS` — only wait their `retryAfterMs` and never escalate `attempts` (an immediate row behind a counters backlog would otherwise miss its 60 s deadline) |
| Imm deadline | unsent immediate rows (`attempts = 0`) past `deadline_at` are moved to `dead_letter` as `expired` (chain relinked) and fire `TitanEvent_Expired`. Sent rows are kept until the server gives a terminal answer. |
| Max age | unsent non-value rows older than `max_age` (7 days) are dropped the same way. Rows of class `value` that were sent are never dropped locally. |

Each batch goes through these steps:
1. `SELECT` the ready rows (synchronous).
2. Build `{ server, events }` and `POST /events:batch`.
3. Handle the response (§4.7 rules: clear the in-flight flag first, read `Status` before
   touching `Data`):
   - **200:** for each per-event result, delete the row for `applied`, `duplicate`,
     `rejected` and `expired`. `rejected` and `expired` rows are copied to `dead_letter`
     first. A `duplicate` whose `original` is `rejected`/`expired` is that outcome (callbacks
     get `TitanEvent_Rejected`/`Expired`, the row goes to `dead_letter`). For `retry`, bump
     the chain's backoff. All of this happens in one
     synchronous SQLite transaction. Then fire callbacks and `TitanAPI_OnEventResult`, apply
     `hot` patches and `revs` (§7.2), and dispatch `notices` to `TitanAPI_OnNotice`.
   - **400** (malformed body only; a bad single event is answered per event as
     `rejected INVALID_ENVELOPE`, so there is no bisecting): log once, back off every chain
     in the batch, count a breaker failure.
   - **401, or 403 `SUSPENDED` / `HTTPS_REQUIRED`:** open the breaker in the *misconfigured*
     state (see 4.4). Log once per minute; never log the token. Any other 403 (a read's
     `FORBIDDEN_CAPABILITY`, `NOT_PRESENT`, `ROLE` …) is the caller's answer and never trips
     the breaker. **409 `BOOT_SUPERSEDED` / `INSTALL_BOUND`:** misconfigured
     with that reason (§5.6).
   - **413:** halve the max batch size; after 10 successful batches in a row it doubles again,
     up to the cap (`maxBatch` of the server's tuning, default 100). Tuning lowers the cap at
     once and raises it again too.
   - **429/5xx, timeout, status 0 (network error) or a non-JSON body:** back off every chain
     in the batch and count a breaker failure (a request that hung to its timeout counts 3,
     so two hangs in a row open the breaker within ~20 s).

Map changes do not interrupt the worker: `titan-api` stays loaded and ripext callbacks still
fire. A server restart loses nothing either, because rows are only deleted after their ack.
`titan-api` forces `tf_allow_server_hibernation 0` unless `api.cfg` says `"hibernation" "1"`,
so timers and HTTP callbacks keep running after the last player leaves; if hibernation is
allowed, late events are still accepted thanks to provisional sessions (§5.4).

### 4.4 Circuit breaker

| State | Entered when | Behaviour |
|---|---|---|
| `Online` (closed) | a request succeeds | normal |
| `Degraded` (open) | 5 consecutive failed requests (network/5xx/429/non-JSON; a timeout counts 3) | No sends for a cool-down of 15 s, doubling per re-open, capped at **60 s**, with jitter (the probe comes at a random moment in the upper half of the cool-down, so a fleet does not probe and recover in lockstep; a `Retry-After` on the probe answer wins when later). Events still go to SQLite. `FailIfOffline` emits fail fast — also while a lane request has hung for ≥ 5 s. Snapshots are served from the cache. |
| half-open | cool-down elapsed | One probe `GET /ping`. Success → `Online` and a flush plus a refresh of every connected player **spread over 30 s** (and the bootstrap within 10 s). Failure → `Degraded` with a doubled cool-down. |
| `Misconfigured` | 401/403, 409 install/boot conflict, `base_url` not https without `allow_insecure`, or missing token | `FailIfOffline` emits fail fast. Probe every **60 s**; `sm_titanapi_reload` re-reads `api.cfg` and probes immediately. Admins see `[TitanAPI] misconfigured: <reason>` on join. |

The plugin's monotonic clock (`clock_last`) never runs more than `maxFutureSkewSeconds`
ahead of a server `serverTime`: a host clock step that pushed it further is pulled back on
the next response (never-sent immediate rows stamped in that future expire locally, the
others are re-stamped, backoffs and counter flushes scheduled on the frozen clock come due),
and a persisted value far ahead of the wall clock is ignored at load. The server answers an
**immediate** event stamped beyond the skew limit with terminal `expired CLOCK_SKEW`.

A token rotation does not trip the breaker: the old token stays valid for a grace window
(§9.1), long enough for the operator to deploy the new `api.cfg` and run `sm_titanapi_reload`.

State changes fire `TitanAPI_OnStateChanged`. `sm_titanapi_status` prints the state, outbox
depth, oldest row age, chains in backoff, last error and breaker timers.

### 4.5 Player lifecycle and sessions (owned by `titan-api`)

A **session** is connection-scoped: it starts when a human connects and ends when that
connection ends. It survives map changes and plugin reloads. Its id is
`<installId>:<seq of its session.start>`, and every player event carries it.

- **Connect** (`OnClientAuthorized`, human, SteamID64 known — earlier than PostAdminCheck so
  roles can be fetched before admin checks run):
  1. If `sessions` has a row for this SteamID64 with the same `userid` and `map_end_at` set,
     this is a **map-change reconnect**: clear `map_end_at`, keep the session id, emit
     nothing, and refresh the snapshot with `If-None-Match`.
  2. Otherwise emit `session.start` (immediate) with
     `{ sessionId, name, country (GeoIP), ip, map, team }`, and upsert the `sessions` row.
  3. Load `snapshot_cache` rows into memory, if any, and fire
     `TitanAPI_OnPlayerLoaded(client, fromCache=true)` so cosmetics and HUD appear instantly.
  4. `GET /players/:id/snapshot` with `If-None-Match`. On a 200, store the snapshot and fire
     `TitanAPI_OnPlayerLoaded(client, false)`, or `TitanAPI_OnPlayerSectionUpdated` per
     section when it was already loaded from cache.
  `TitanAPI_OnPlayerLoaded` only ever fires for a client that is **in game**. Authorization
  (and so steps 3–4) usually completes during signon, before `OnClientPutInServer`, where
  dependents reset their per-player state; a load that completed earlier is parked and fired
  **one frame after `OnClientPutInServer`** (after every plugin's reset). A live load that
  arrives before then supersedes a parked cache load (one forward, `fromCache=false`).
- **Admin checks.** `titan-admin` implements `OnClientPreAdminCheck`: when the `roles`
  section is not loaded yet, it returns `Plugin_Handled`, waits for `TitanAPI_OnPlayerLoaded`
  or 3 s, applies flags/immunity/group, then calls `NotifyPostAdminCheck`. Reserved slots,
  immunity, basecomm and admin-only commands therefore see the right roles at join.
- **Bots and SourceTV** never get sessions or snapshots.
- **Map change.** SourceMod fires `OnClientDisconnect` for every client at level shutdown —
  **before** `OnMapEnd` (`SourceModBase::LevelShutdown` runs the player manager's level end
  first) — and runs the connect forwards again on the new map; `userid` stays the same. A
  disconnect is a **transition** when the `changelevel`/`changelevel2`/`map` command listener
  (server console / rcon) or `OnMapEnd` set the map-ending flag, **or** when no
  `player_disconnect` game event preceded it (the engine fires that event for every real
  drop — kick, timeout, quit — but not for a level change):
  1. fire `TitanAPI_OnPlayerUnloading(client, true)`;
  2. flush the player's counters (normal priority);
  3. set `sessions.map_end_at = TitanAPI_Now()`; **no `session.end`**.
  If the player has not reconnected 120 s after the new map started, `titan-api` emits
  `session.end {reason:"mapchange-timeout"}` (`occurredAt` = now, `sessionSeconds` up to
  `map_end_at`); housekeeping also ends any transition older than 5 min (a misclassified
  drop, a stuck changelevel).
- **Disconnect** (a `player_disconnect` event preceded it and no level change is under way):
  1. Fire `TitanAPI_OnPlayerUnloading(client, false)`, the last chance to add counters.
  2. Flush the player's counters into the outbox.
  3. Emit `session.end` with `{ sessionId, reason, sessionSeconds, map }` and delete the
     `sessions` row.
  4. Drop the in-memory snapshot. The SQLite cache stays.
- **Plugin (re)load.** On a late load, every in-game human is re-attached to its `sessions`
  row (same SteamID64 and userid) or gets a new session. Rows for players no longer
  connected get a `session.end {reason:"reload"}`.
- **Async safety:** every async callback carries `GetClientUserId` or the SteamID64, never a
  client index.
- **Clock.** `TitanAPI_Now()` is `max(clock_last, GetTime() + clock_offset)`: it never goes
  backwards. The offset is re-synced from every response's `serverTime` (forward corrections
  apply at once; backward corrections are absorbed by the `max`), and both values are
  persisted in `kv`, so a boot with the API down starts from the last known offset.

### 4.6 `include/titan/api.inc` (frozen interface)

```sourcepawn
#if defined _titan_api_included
 #endinput
#endif
#define _titan_api_included

enum TitanApiState { TitanApi_Starting = 0, TitanApi_Online, TitanApi_Degraded, TitanApi_Misconfigured };

enum TitanEventStatus {
    TitanEvent_Applied = 0,   // server applied it now
    TitanEvent_Duplicate,     // server had already applied it (result is the original one)
    TitanEvent_Rejected,      // permanent business/validation failure (code says why)
    TitanEvent_Retry,         // transient; still queued (only seen by OnEventResult when attempts>3)
    TitanEvent_Expired,       // too old / past its deadline; not applied, nothing charged
    TitanEvent_Offline,       // local: not queued because API is degraded/misconfigured and FailIfOffline was set
    TitanEvent_Dropped        // local: outbox overflow
};

enum TitanEmitFlags (<<= 1) {
    TitanEmit_Default = 0,
    TitanEmit_Immediate = 1,      // flush now, a player is waiting for the result (gets a 60 s deadline)
    TitanEmit_FailIfOffline,      // do not queue while degraded/misconfigured; fail fast
    TitanEmit_ServerScoped        // no steamId (client must be 0)
};

typeset TitanResultCallback {
    // result is owned by titan-api and only valid during the call (may be null)
    function void (TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any data);
};
typeset TitanHttpCallback {
    // body is owned by titan-api and only valid during the call (may be null)
    function void (int httpStatus, JSON body, const char[] error, any data);
};

// ---- state / time ----------------------------------------------------------
native TitanApiState TitanAPI_GetState();
native int  TitanAPI_Now();                                   // unix seconds, server-synced, monotonic
// ---- players ---------------------------------------------------------------
native bool TitanAPI_IsPlayerLoaded(int client);
native bool TitanAPI_IsPlayerFromCache(int client);
native bool TitanAPI_GetSteamId64(int client, char[] buffer, int maxlen);
native bool TitanAPI_GetSessionId(int client, char[] buffer, int maxlen);
native int  TitanAPI_FindClientBySteamId64(const char[] steamId64);   // 0 if not in game
native void TitanAPI_RefreshPlayer(int client, const char[] sections = "");  // "" = all, "a,b" = some
// ---- snapshot reads -----------------------------------------------------------
// Snapshots are flattened into a per-client StringMap of dot paths on load and on every patch
// (e.g. "wallet.credits", "loadout.slots.trail.function", "quests.items.3.progress"), so each
// getter is one hash lookup with no handle allocation. They are still FORBIDDEN in
// OnGameFrame, OnPlayerRunCmd, SDKHook damage callbacks and HUD ticks: plugins cache typed
// values in OnPlayerLoaded / OnPlayerSectionUpdated.
native bool TitanAPI_GetInt(int client, const char[] path, int &value);
native bool TitanAPI_GetBool(int client, const char[] path, bool &value);
native bool TitanAPI_GetFloat(int client, const char[] path, float &value);
native bool TitanAPI_GetString(int client, const char[] path, char[] buffer, int maxlen);
native int  TitanAPI_GetArrayLength(int client, const char[] path);      // -1 if not an array
native JSON TitanAPI_GetJSON(int client, const char[] path);             // new handle OWNED BY THE CALLER (CloneHandle to caller); caller deletes; null if missing
native void TitanAPI_PatchLocal(int client, const char[] path, JSON value); // optimistic local write (copied); next refresh wins
// ---- server-scoped data from GET /bootstrap ----------------------------------
native bool TitanAPI_GetServerInt(const char[] path, int &value);
native bool TitanAPI_GetServerString(const char[] path, char[] buffer, int maxlen);
native JSON TitanAPI_GetServerJSON(const char[] path);                   // new handle owned by the caller; caller deletes
// ---- settings (Profile.gameSettings; coalesced into player.settings.set) ------
native bool TitanAPI_GetSetting(int client, const char[] key, int &value);   // bool/int settings
native bool TitanAPI_GetSettingString(int client, const char[] key, char[] buffer, int maxlen);
native void TitanAPI_SetSetting(int client, const char[] key, int value);
native void TitanAPI_SetSettingString(int client, const char[] key, const char[] value);
// ---- events ----------------------------------------------------------------
// payload is serialized immediately; the caller still owns and must delete it.
native bool TitanAPI_Emit(int client, const char[] type, JSONObject payload, TitanEmitFlags flags = TitanEmit_Default);
native bool TitanAPI_EmitEx(int client, const char[] type, JSONObject payload, TitanEmitFlags flags,
                            char[] eventIdOut, int eventIdLen);                 // returns '<installId>:<seq>'
native bool TitanAPI_EmitWithCallback(int client, const char[] type, JSONObject payload,
                          TitanEmitFlags flags, TitanResultCallback callback, any data = 0);
native void TitanAPI_FlushNow();
// ---- hot counters ----------------------------------------------------------
native void TitanAPI_AddCounter(int client, const char[] key, int delta);    // key grammar: see §6; delta > 0 unless the prefix allows negatives
native int  TitanAPI_GetPendingCounter(int client, const char[] key);        // unflushed + in-flight (not yet reflected in the snapshot)
native void TitanAPI_FlushCounters(int client = 0, bool urgent = false);     // 0 = everyone
// ---- generic reads (GET relative to base_url, auth added; optional SQLite cache) ----
// query values are percent-encoded by titan-api (HTTPRequest.AppendQueryParam); never build "?a=b" yourself.
native void TitanAPI_Get(const char[] path, StringMap query, TitanHttpCallback callback, any data = 0,
                         int cacheSeconds = 0, int waitSeconds = 0, int freshSeconds = 0); // wait > 0: long-poll (timeout wait + 10 s); fresh > 0: a cached 200 that young answers locally
// ---- remote text ----------------------------------------------------------------
// Strips {color} tags and control bytes from text that came from the website (chat, news,
// welcome, sponsor). Print it only as an argument ("%s"), never as a format string.
native void TitanAPI_SanitizeRemoteText(char[] text, int maxlen);
// ---- forwards --------------------------------------------------------------
forward void TitanAPI_OnReady();                                   // config + SQLite ready
forward void TitanAPI_OnStateChanged(TitanApiState oldState, TitanApiState newState);
forward void TitanAPI_OnBootstrap();                               // server sections (re)loaded
forward void TitanAPI_OnPlayerLoaded(int client, bool fromCache);
forward void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section);   // also after hot patches
forward void TitanAPI_OnPlayerUnloading(int client, bool mapChange);
forward void TitanAPI_OnEventResult(const char[] eventId, const char[] type, const char[] steamId64,
                                    TitanEventStatus status, const char[] code, JSONObject result);
forward void TitanAPI_OnNotice(int client, const char[] kind, JSONObject data);   // client 0 = server-wide

public SharedPlugin __pl_titan_api = { name = "titan-api", file = "titan-api.smx",
#if defined REQUIRE_PLUGIN
    required = 1,
#else
    required = 0,
#endif
};
```

`titan-api` also provides `sm_titanapi_status`, `sm_titanapi_flush`, `sm_titanapi_reload` and
`sm_titanapi_selftest`. All four are root-only. The selftest emits 1 000 synthetic
`debug.echo` events and checks per-player ordering, ack-deletion, that a killed request is
retried, and that **handle counts are unchanged** afterwards (`sm_dump_handles` before and
after). The server accepts `debug.echo` only from `GameServer`s with `trust: "dev"` (§9.2).

**Dependent plugins** include `<titan/api>` with `REQUIRE_PLUGIN` defined, so `titan-api` is a
**required** dependency: its natives are bound at load and SourceMod refuses to run a dependent
without it. When `titan-api` unloads (or fails in `OnPluginStart`), SourceMod evicts every
dependent with `Depends on plugin: titan-api` (`CPlugin::DependencyDropped`); they stay errored
— no forwards, no client connect/disconnect callbacks — until `titan-api` runs again and they
are reloaded (`sm plugins unload_all; sm plugins refresh`, or a server restart). A reload
rebuilds per-client state through their late-load loop in `OnPluginStart`
(`IsClientInGame` + `TitanAPI_IsPlayerLoaded`); never assume state carried over. The cached
`g_bApi` flag (`LibraryExists` in `OnPluginStart`, `OnLibraryAdded`/`OnLibraryRemoved`) only
guards the window while `titan-api` itself is starting; it is not a degraded mode.
`scripts/game/plugin-deps.ts` (`bun run check:hygiene`) checks that every required dependency
of a listed plugin is a listed plugin or part of the pinned runtime (`game/vendor/lock.json`).

### 4.7 ripext and handle rules (mandatory for `titan-api`)

1. **Never read `HTTPResponse.Data` blindly.** It raises a native error on a non-JSON body
   (`include/ripext/http.inc`, `property JSON Data` `@error Invalid JSON response`): a 304,
   an empty 200, an nginx 413 page, a proxy 502/504 HTML page. In every callback:
   clear the in-flight flag **first**, handle the `error` string (status 0 = network error),
   check `Status`, and only then read `Data`, and only for statuses that carry JSON
   (200, 400, 409, 413 with JSON, 429). A native error raised after the flag is cleared
   cannot wedge the lane.
2. **Handles returned to other plugins** are created by `titan-api`, so they are owned by
   `titan-api`; a caller's `delete` would fail or leak. Natives that return a handle
   (`TitanAPI_GetJSON`, `TitanAPI_GetServerJSON`) return `CloneHandle(h, callerPlugin)` and
   delete the original.
3. **Callbacks into other plugins** are stored in a one-function `PrivateForward` per request
   (`AddFunction(callerPlugin, fn)`), so an unloaded plugin's callback is dropped.
4. **ripext does not take ownership.** `HTTPRequest.Post(JSON)`, `JSONArray.Push` and
   `JSONObject.Set` add a reference; the caller still deletes its handle. Building a batch
   from 100 `JSONObject.FromString(row)` objects therefore deletes each one after `Push`.
   The selftest's handle-count check (§4.6) guards this.
5. **Per-request timeouts.** Long-poll reads (`GET /chat/messages`, `GET /rcon`, `POST /players:revs`, all `?wait=20`) set `request.Timeout = wait + 10`.
6. **No big string buffers.** Batches are built and posted as JSON handles; sizes are computed
   in SQLite. No `char[65536]` locals (no `#pragma dynamic` needed).

## 5. Event model and sync protocol

### 5.1 Envelope

```jsonc
// POST /api/game/v1/events:batch      (alias POST /api/game/v1/events/batch)
{
  "server": { "installId": "b7f3…(uuid)", "bootId": "uuid", "pluginVersion": "3.1.0.42", "map": "pl_upward" },
  "events": [
    {
      "id": "b7f3…:18342",                            // '<installId>:<seq>' (deterministic idempotency key)
      "seq": 18342,                                   // per-install monotonic (SQLite AUTOINCREMENT)
      "prevSeq": 18310,                               // previous seq of the same steamId on this install; null = first
      "sessionId": "b7f3…:18001",                     // connection-scoped session (§4.5); null for server-scoped types
      "type": "items.equip",
      "steamId": "76561198000004321",                 // SteamID64 string; null for server-scoped types
      "occurredAt": 1761140000,                       // unix seconds (API-synced, monotonic clock)
      "v": 1,                                         // payload schema version of this type
      "payload": { "inventoryId": "6717…", "preset": 0 }
    }
  ]
}
```

```jsonc
// 200 OK
{
  "serverTime": 1761140003,
  "results": [
    { "id": "b7f3…:18342", "status": "applied", "result": { "slot": 12 } },
    { "id": "b7f3…:18343", "status": "rejected", "code": "INSUFFICIENT_FUNDS", "message": "…" },
    { "id": "b7f3…:18344", "status": "retry", "code": "GAP", "retryAfterMs": 2000 }
  ],
  // small hot values, applied as dot-path patches to the cached snapshot (no refetch needed)
  "hot":     { "76561198000004321": { "profile.score": 81234, "profile.level": 41, "profile.levelProgress": 0.37,
                                      "wallet.credits": 125050, "quests.items.2.progress": 140 } },
  "revs":    { "76561198000004321": { "loadout": "1761140003000001" } },   // sections that changed beyond `hot`
  "notices": [ { "steamId": "76561198000004321", "kind": "quests.completed", "data": { "title": "…", "xp": 250 } } ],
  "config":  { "maxBatch": 100, "flushIntervalMs": 5000, "counterFlushMs": 15000 }   // optional live tuning
}
```

Server-side limits:
- the body limit is enforced **before** JSON parsing (`hono/body-limit`, §9.1): ≤ 256 KB per
  batch, otherwise **413**; ≤ 200 events per batch, otherwise **413**;
- ≤ 8 KB per payload (UTF-8 bytes of its JSON), otherwise the event is `rejected
  PAYLOAD_TOO_LARGE`; a payload MongoDB cannot store (a key with NUL or a leading `$`, nesting
  deeper than 32 levels) is `rejected INVALID_ENVELOPE` before anything is written. A rejected
  or expired row keeps the payload only when it is storable and within the 8 KB limit
  (otherwise the hash alone answers replays); an applied row stores the payload as parsed by
  the type's schema (unknown keys stripped). Lone UTF-16 surrogates in payload strings are
  replaced by U+FFFD on arrival, so a duplicate answer echoes the same result as the first;
- an envelope rejected for an invalid field keeps the chain moving when its id is usable; it
  is stored at its own `occurredAt` only when that is a valid Unix-seconds value
  (0..4102444800), otherwise at `receivedAt`;
- `occurredAt` bounds, all per install (§5.6):
  - older than now − 14 days → `expired`;
  - newer than now + 120 s → `retry CLOCK_SKEW` with `retryAfterMs` until it fits. The plugin
    re-syncs its offset from `serverTime` and re-stamps only **never-sent** rows. Nothing is
    lost to a skewed clock;
  - **monotonic in `seq`:** an event must not be older than the `occurredAt` of the nearest
    lower accepted `seq` of the same install, minus 120 s, and must not be newer than the
    nearest higher accepted `seq`, plus 120 s (`rejected CLOCK_REGRESSION`). The first events
    of a new install must not predate `GameInstall.firstSeenAt − 10 min`. Backdating is
    therefore bounded by the real gap since the last accepted event of that install, not by
    the 14-day window;
  - immediate types: `receivedAt − occurredAt ≤ maxLatencyMs` of the type (default 60 s),
    otherwise `expired` (stored, nothing applied).

### 5.2 Statuses (per event)

| status | meaning | client action |
|---|---|---|
| `applied` | Effect committed in this request. | Delete the row; callback; notices. |
| `duplicate` | `(installId, seq)` was already processed. Returns the **stored** status, code and result of the first processing. Within 10 min of the first processing the response also replays the event's stored `notices` (each carries `eventId`; the first response may have been lost). | Delete the row; callback with the stored result; a notice is shown once per `eventId` + kind + player. |
| `rejected` | Permanent. Covers per-event envelope errors (`INVALID_ENVELOPE`), zod validation, an unknown type, a type outside the server's capabilities (`FORBIDDEN_TYPE`), every business rule from the composed services (`INSUFFICIENT_FUNDS`, `NOT_OWNED`, `FAVOURITE`, `CART_FULL`, …, see §5.3 step 6), plausibility, `NOT_PRESENT`, `CLOCK_REGRESSION`, and `CONFLICT` (same id with a different payload hash). Stored, so a retry returns the same answer. | Delete the row; move it to `dead_letter`; callback. |
| `retry` | Transient. Covers `NOT_PRESENT` while the session may still be in flight, `GAP` (the per-player predecessor is not terminal yet), `CLOCK_SKEW`, a write conflict after retries, a dependency down, or `BLOCKED_BY_PREVIOUS`. **Not stored.** | Keep the row; back off the player's chain. |
| `expired` | Older than the server window, or an immediate event past its deadline. **Stored** (terminal, so successors in the chain can proceed); nothing applied. | Delete the row; move it to `dead_letter`; callback (`TitanEvent_Expired`: "timed out, you were not charged"). |

### 5.3 Server algorithm (`services/game/core/batch.ts`)

1. **Authenticate** with `requireGameServer` (existing `serverFromToken`, plus the
   previous-key grace window and `suspendedAt` check of §9.1). The body limit runs before
   parsing. Rate limit `game.batch` at 120 requests/min per server (Mongo store, so the
   limit holds across instances).
2. **Validate the envelope shell** with zod (`BatchRequestShellSchema`: `server` object and an
   `events` array of ≤ 200 plain objects). Only a malformed shell is a 400. Each event is
   then validated **individually** against `EventEnvelopeSchema`; a bad one becomes
   `rejected INVALID_ENVELOPE` without affecting the others.
3. **Install binding** (§5.6): resolve `GameInstall` for `server.installId`; reject the
   batch with 409 `INSTALL_BOUND`, `BOOT_SUPERSEDED` or `INSTALL_LIMIT` (a 4th install of
   one token active within the hour) when it applies. Update
   `GameInstall { lastBootId, lastBatchAt, pluginVersion, map }`. Every received event
   (retries included) counts against `LIMITS.eventsPerServerPerMinute` (6 000) → 429.
4. **Group events by `steamId`** (`null` is one group), sort each group by `seq`, and process
   the player groups with concurrency 4, then the server-scoped group (its waves, missions
   and boss rewards name players whose `session.start` may be in this batch). Inside a
   group, events run **sequentially**. Once one event returns `retry`, every later event
   of the group **that chains on it** (`prevSeq`, transitively) also returns `retry`
   (code `BLOCKED_BY_PREVIOUS`); independent chains (server-scoped rows chain per type,
   §4.1) are not blocked. The response carries `seqFloor`, the install's highest stored
   seq (§5.6).
   **Round trips and time budget.** The stored rows of every seq in the batch (and their
   `prevSeq`s) are read once up front (`loadStoredRows`), so duplicates and chain checks
   need no per-event lookup. A batch stops *starting* events after
   `BATCH_TIME_BUDGET_MS` (5 s, `batch.ts`): the rest answer
   `retry BATCH_TIME_BUDGET` (`retryAfterMs: 0`, not stored; their chains wait as for
   any retry), so a large backlog drains over several requests well inside the plugin's
   10 s request timeout instead of timing out and being re-sent while still applying.
   Section revs of the applied events are raised once per batch (one `bulkWrite`,
   `flushBatchRevs`) instead of one upsert per event.
   **Bounded requests.** The budget also bounds each event *transaction*: no new attempt
   (WriteConflict retry) starts past the deadline and the whole transaction carries a CSOT
   `timeoutMS` of the remaining budget + 2 s (`tx.ts`); either way the event answers
   `retry BATCH_TIME_BUDGET` (the driver alone would retry for 120 s, long after the plugin
   gave up and re-sent). No event starts once the request's abort signal fired. **One batch
   per install is in flight** (`GameInstall.batchLeaseUntil`, 30 s lease, released at the
   end): an overlapping request — a re-send after a client timeout, a duplicated delivery —
   applies nothing and answers every event `retry BATCH_IN_PROGRESS` (`retryAfterMs` 1000).
   The request's wide event carries `game.{serverId, trust, tokenGeneration, installId}` and
   the per-batch tally `game.batch.{events, applied, duplicate, rejected, expired, retry}`.
5. **Process each event** in `applyEvent(server, install, envelope)`:
   1. Look up the type in the registry. Unknown → `rejected UNKNOWN_TYPE`. The type's
      `class` must be in the server's capabilities (§9.2) → else `rejected FORBIDDEN_TYPE`.
      Check the `v` range and parse the payload with the type's zod schema
      (→ `rejected INVALID_PAYLOAD`).
   2. Run fast reads outside any transaction:
      - existing `GameEvent` for `(installId, seq)`: same `payloadHash` → `duplicate`,
        different → `rejected CONFLICT`. The hash covers `type`, `v`, `steamId`,
        `sessionId`, `occurredAt`, `prevSeq` **and** `payload`;
      - expiry, clock-skew, clock-regression and immediate-deadline checks (§5.1);
      - **chain:** when `prevSeq` is not null, `GameEvent (installId, prevSeq)` must exist
        with a terminal status (applied/rejected/expired) or be applied earlier in this
        batch → else `retry GAP`. Escape hatch: if `now − occurredAt > 15 min`, the event
        proceeds and the gap is audited (`GameEvent.gapSkipped = true`), so a predecessor
        lost for any reason can never block a player for ever;
      - presence check by `sessionId` (5.4), for the actor and every referenced player;
      - plausibility caps, per-player rate limits and per-server budgets (§9.2, §9.3).
   3. Run the effect in `runEventTransaction(async (session) => { … })` (§5.3.1):
      1. **Insert `GameEvent` first** with status `applied`, so the unique index claims the
         id early. A concurrent duplicate then hits WriteConflict or E11000; the transaction
         retries, and the retry sees the committed row → `duplicate`.
      2. Call `handler(ctx, payload)` with `ctx = { session, server, install, steamId, userId,
         profile, sessionId, eventId, occurredAt, touch(steamId, ...sections),
         hot(steamId, path, value), notice(steamId, kind, data), afterCommit(fn),
         audit(fields), rewards }` (`rewards` is the kernel of §10.5).
      3. Count the per-player rate-limit window **inside** the transaction (one
         `GameRateWindow` doc per player and type per minute; groups are sequential per
         player, so this never conflicts). Only `applied` events consume budget, and a retry
         of the same event never counts twice.
      4. Store the handler's return value (zod-validated against the type's result schema)
         on the `GameEvent`.
   4. Map errors with the **single error adapter** `services/game/core/errors.ts#toOutcome`:
      - `GameRejection(code)` → `rejected code`;
      - `InsufficientFunds` → `rejected INSUFFICIENT_FUNDS`; `WalletError` → `rejected
        <its code>`; `ZodError` → `rejected INVALID_PAYLOAD`;
      - **any error with a numeric `status` in 400..499 and a string `code`** → `rejected
        <code>`. This covers `HttpError` and every service error class (`InventoryError`,
        `CommerceError`, `ChallengeError`, `CasinoError`, `ChatError`, `MarketError`,
        `AdminError`, `SupportError`, `ForumError`, `CoinflipError`), none of which extend
        `HttpError`;
      - `GameRetry(code)`, `TransientTransactionError`, WriteConflict, network errors →
        `retry`;
      - anything else → `retry` plus `log.error`; after the type's `maxAttempts` (default
        20, counted in `GameEventAttempt {installId, seq}` with a 2-day TTL) it becomes
        `rejected INTERNAL`.
      Rejections abort the effect transaction; a separate single-document insert then
      writes the `GameEvent` with status `rejected`. Each composed service has a test that
      its business errors come out as `rejected` (§14.1).
   5. After commit: run `afterCommit` callbacks (Discord, notifications), add the event's
      value flow to the server's budget counters (§9.2, a best-effort `$inc` outside the
      transaction), and bump `GamePlayerRev` for touched sections with the commit's cluster
      time (§7.2).
6. Return `{ serverTime, results (in request order), hot, revs, notices }`.

#### 5.3.1 Ambient transactions (foundation change to `@hype/db`)

Existing services must compose into the event's exactly-once transaction **including writes
that do not pass a `session`** (e.g. `addToCart` → `CartItemModel.create`), because a write
outside the transaction survives an abort and runs again on retry.

- `createDb` sets `mongoose.set("transactionAsyncLocalStorage", true)` (Mongoose ≥ 8.4; the
  repo pins 9.11.3). `runEventTransaction` uses `mongoose.connection.transaction(fn)`, so
  **every Mongoose model call** inside the event, with or without `{ session }`, joins the
  event's transaction. Website code that does not use `connection.transaction()` is
  unaffected.
- `@hype/db/lib/tx` gains `ambientSession()`, which reads Mongoose's transaction ALS store
  (pinned by a unit test against the Mongoose version). `withTransaction(fn)` and therefore
  every `wallet.*` call run **inline** in the ambient session when one exists and no other
  session was passed. `sellItem`, `openChest`, `buyItem`, `extendPlus`, `addToCart` and
  friends therefore compose without signature changes.
- **Not covered by ALS** (audit list, kept in `services/game/core/AUDIT.md` and enforced by
  the fault-injection test of §14.1):
  - raw driver calls (`Model.collection.*`, `mongoose.connection.db.*`) and the **Better
    Auth internal adapter**. `ensureGamePlayer` therefore runs its user insert as a
    **pre-step before** the event transaction; it is idempotent through the unique email
    index (on E11000 it re-finds the user), so a retry is harmless;
  - code that catches E11000 and then reads (commerce `purchaseOnce`). Inside a transaction
    an E11000 has already aborted it, so game handlers never call such paths;
    `store.purchase` calls commerce `executePurchase` directly (`session: ctx.session`, the
    `GameEvent` id is the idempotency key, requestId `game:<eventId>`), so game purchases
    record `paidPrice`, `sold` and the `ShopPurchase` exactly like website purchases;
  - a Mongoose call given an explicit `{ session: undefined }` (Mongoose only fills the
    ambient session when the option is absent): call such services with `ctx.session`
    (`grantItems`, `consumeAndRelease`, `pruneLoadout`, `randomizeSlot`);
  - services with game-incompatible side fields: `postMessage` hard-codes `web: true`, so
    `chat.message` uses `services/game/players-chat/chat.ts` (`web: false`, `serverId`);
  - `getOrCreateSecret` (compare-and-set, idempotent on retry: benign, listed for
    completeness).
- External side effects (Discord, HTTP) only go through `ctx.afterCommit`.

### 5.4 Presence (`GamePresence`, foundation)

Presence is keyed by the **connection-scoped session**, not by time windows alone.

- `session.start` creates `{ serverId, installId, sessionId, steamId, userId, startedAt =
  occurredAt, endedAt: null, endedBy: null, lastSeenAt }` (unique `installId + sessionId`).
  It also runs `ensureGamePlayer` (§11.4) and writes the `ServerConnect` row.
- `lastSeenAt` is refreshed by the heartbeat `playerList` **and** by every accepted batch
  that contains events of the session.
- `session.end` sets `endedAt = occurredAt`, `endedBy: "event"`.
- The job `game-presence-sweep` (every minute) closes sessions with `lastSeenAt` older than
  **10 minutes** **provisionally** (`endedAt = lastSeenAt`, `endedBy: "sweep"`).
- A player may have at most one *open* session. A `session.start` on server B closes an
  open session on A provisionally at B's `startedAt` — only a session that **started
  before** it: a replayed (older) `session.start` never closes a newer session; it is stored
  already `superseded` at the newer session's start (and does not overwrite the profile's
  server status). A `superseded` end gets the same 30 s grace as `event` (clock skew of the
  old server's final flush).
- **Trust order.** A `session.start` from a non-official server may not supersede a
  **live** session (`lastSeenAt` < 3 min) of the same player on a higher-trust server: it is
  `retry PRESENCE_CONFLICT` while young (the player may really be hopping), then `rejected`
  and alerted (`presenceConflict`). A community token therefore cannot knock players off
  official servers or act as them while they play there.
- An event with a `steamId` is valid only if its `sessionId` names a presence of the
  **calling install** for that `steamId`, and `startedAt − 5 s ≤ occurredAt`:
  - if `endedBy` is `"event"`: `occurredAt ≤ endedAt + 30 s`;
  - if `endedBy` is `"sweep"` (provisional): a later event of the same session **extends**
    it (`endedAt = max(endedAt, occurredAt)`, `lastSeenAt` refreshed), unless another
    session of the same player started on another server before `occurredAt`
    (→ `rejected NOT_PRESENT`). Replays after a partition, an outage or hibernation
    therefore still apply;
  - unknown `sessionId` and the event is fresh (< 5 min) → `retry NOT_PRESENT` (the chain
    normally prevents this); otherwise `rejected NOT_PRESENT`.
- Events that name **another** player (bounty target, duel opponent, mission winners, ban
  target) must find that player with a session on the **same server** covering
  `occurredAt`, judged as of `occurredAt` with the provisional rules above (a sweep end
  during an outage still covers, unless the player started a session elsewhere first).
  While unknown, a **replayed** event (or one whose referenced player's `session.start` is
  in the same batch) is `retry NOT_PRESENT` for 5 min after the server first saw it; a live
  event naming an absent player is rejected at once. Server-scoped events (waves, missions,
  boss rewards) are processed **after** the batch's player groups, and the team-mission
  head-count is the sessions covering the mission's **start**.
- **Corroboration.** The number of open sessions on a server may not exceed the player count
  it reported **around the event's time** (heartbeat history ±10 min, replayed outage
  heartbeats are kept as history; else the latest heartbeat, never 0; at least the
  heartbeats in the same batch) + 2. A `session.start` beyond that is `retry
  PRESENCE_UNCORROBORATED` for up to 5 min **after the server first received it**
  (`GameEventAttempt.firstSeenAt`, so an outage backlog is not rejected on arrival), then
  `rejected`, and the server is flagged for review. The check runs again **inside** the
  event transaction after a per-server lock write, so concurrent `session.start`s can not
  all pass on the same count.

### 5.5 Idempotency storage (`GameEvent`, `packages/db/src/models/game.ts`)

```ts
{
  serverId: ObjectId(GameServer), installId: string, seq: number, eventId: string /* '<installId>:<seq>' */,
  prevSeq: number | null, sessionId: string | null,
  type: string, class: string, v: number, steamId: string | null, userId?: ObjectId,
  occurredAt: Date, receivedAt: Date, appliedAt?: Date,
  status: "applied" | "rejected" | "expired", code?: string, message?: string,
  payload?: Mixed /* ≤ 8 KB; unset after 24 h for non-value classes */, payloadHash: string,
  result?: Mixed, touched?: [{ steamId, sections: string[] }], notices?: Mixed[],
  clamped?: boolean, gapSkipped?: boolean, durationMs: number,
  expiresAt: Date   // TTL index; retention by class (see §9.7)
}
// indexes: { installId: 1, seq: 1 } unique; { serverId: 1, receivedAt: -1 }; { steamId: 1, receivedAt: -1 };
//          { type: 1, receivedAt: -1 } partial (class in value|admin); { expiresAt: 1 } TTL (expireAfterSeconds: 0)
```

The client never retries beyond 7 days and the server keeps idempotency rows for **at least
14 days**, so a duplicate can never land after its key expired. The job `game-event-compact`
(hourly) unsets `payload`, `touched` and `notices` on non-value events older than 24 h; the
`{installId, seq, payloadHash, status, code, result}` part stays for idempotency.

### 5.6 Install identity (`GameInstall`, foundation)

TF2 boxes are cloned (copying `tf/` and `titan_local.sq3`) and `GameServer` records are
re-created when an address changes (`address` is a unique index). Idempotency must survive the
second and detect the first.

- On first start `titan-api` generates `installId` (UUIDv4 from `GetURandomInt`) and stores
  it in `kv`. It is sent in every batch envelope.
- `GameInstall { installId (unique), serverId, firstSeenAt, lastBootId, lastBatchAt,
  pluginVersion, bootHistory[last 10] }`. Uniqueness and the chain are per `installId`, so a
  `GameServer` re-registered under a new `_id` keeps deduplicating as long as an admin
  **re-binds** the install (admin action "transfer install"). An install bound to another
  server is refused with 409 `INSTALL_BOUND` until then.
- **Clones:** a batch whose `bootId` is older than a `bootId` already seen for this install
  after it (A, then B, then A again) is refused with 409 `BOOT_SUPERSEDED`, and admins are
  alerted. A clone running in parallel therefore stops syncing instead of re-applying the
  same `seq` numbers; same-seq events with different payloads would be `CONFLICT` anyway.
- **Seq rewind** (VM snapshot restore, WAL commits lost at power loss): `GameInstall.maxSeq`
  is the highest stored seq; batch responses and `GET /ping?installId=` return it as
  `seqFloor`, and the plugin raises its SQLite sequence above it (and skips a 100 000 gap
  after any unclean shutdown before emitting anything). A stored id reused by a **newer
  boot** with another body is `rejected SEQ_REWIND` (instead of `CONFLICT`).
- `GameServerSync` of revision 1 is replaced by `GameInstall`.

## 6. Hot counters (progress, stats, XP, playtime)

Damage, healing, kills, XP awards and playtime fire many times per second. They **never**
become one event each.

- **Key grammar:** `^[a-z]+(:[A-Za-z0-9_-]{1,64}){0,3}$`. The first segment is the **prefix**
  and decides the server handler. Deltas are positive integers unless the prefix allows
  negatives (none does today). Registered prefixes:

  | prefix | example | owner | server effect |
  |---|---|---|---|
  | `xp` | `xp:kill`, `xp:pageCollected` | economy (via kernel) | **base** XP in milli-XP (×1000, so fractional legacy awards like 0.1 survive), per registered reason. The kernel applies boosts (daily raid, event, twilight, Friday, sponsor, Plus, …) server-side, caps per reason, adds to `Profile.score`, runs level-ups (credits + chest) |
  | `stat` | `stat:kills`, `stat:robotDeaths` | economy | `Profile.stats.<k> += d` |
  | `playtime` | `playtime:red\|blu\|spectator\|afk` (seconds) | players-chat (+ economy for rewards) | `ServerPlaytime` (legacy `mostactive`), weekly hours and weekly reward claims; **time-based rewards** (gems, lucky coins, time XP) derived by the economy handler from non-AFK team seconds (§6.1) |
  | `quest` | `quest:<playerQuestId>` | quests-law | progress `+= d` capped at goal; completion and rewards; the quest drop check piggybacks here |
  | `challenge` | `challenge:<userChallengeId>` | challenges-contracts | same, plus set bonus |
  | `community` | `community:<weekId>` | challenges-contracts | week progress and contribution |
  | `contract` | `contract:<runId>` or `contract:<runId>:<taskId>` | challenges-contracts | score/task progress, completion |
  | `mission` | `mission:<missionKey>:<team>` | quests-law | team mission tally (server-scoped audit only) |

  Keys that embed an id (`quest:`, `challenge:`, `contract:`) must reference a document that
  belongs to the event's user; others are ignored and listed in `result.ignored` (this
  matters after client-slot reuse).

- **Plugin side** (`TitanAPI_AddCounter`):
  - add to an in-memory `StringMap` per client. **The in-memory map is authoritative**;
  - every 5 s, write the dirty entries to SQLite `counters` with an upsert
    (`delta = delta + ?`), synchronously, so a crash loses ≤ 5 s;
  - **flush** takes the in-memory deltas `F` and, in one synchronous SQLite transaction,
    inserts **one** `counters.delta` event `{ counters: [{ key, delta }], from, to }` and runs
    `UPDATE counters SET delta = delta − :F[key]` per key, then deletes rows whose delta is 0.
    It never deletes a row wholesale, so a delta added in between is never lost;
  - `F` moves to an **in-flight** map **keyed by its `counters.delta` seq** and leaves it only
    with that event's own terminal result (applied/duplicate: the same response's `hot`
    values reflect it; rejected/expired/dropped: it never lands). Unrelated hot values and
    snapshots never clear in-flight progress, and a snapshot GET answered after hot values
    of the same sections arrived is followed by a refetch of those sections. A failed
    local commit keeps `F` pending in memory. `TitanAPI_GetPendingCounter` returns
    unflushed + in-flight, so HUD progress never dips between ack and refresh, and
    completion logic keyed on "snapshot + pending ≥ goal" fires once.
- **Flush triggers (debounce):**
  - every **15 s** per player with pending deltas (live tuning `config.counterFlushMs`,
    10–30 s);
  - immediately when `urgent` is set or a **threshold** is crossed. A plugin passes
    `urgent=true` when local progress reaches an objective's goal, so completion is not
    delayed by the debounce;
  - on round end (`teamplay_round_win`, `mvm_wave_complete`, `mvm_mission_complete`), map
    end, disconnect (`OnPlayerUnloading`) and plugin end.
- **Server side:**
  - the `counters.delta` handler groups entries by prefix and calls each prefix handler
    inside the event transaction;
  - deltas are `$inc`, so they are **commutative**: out-of-order batches are fine, and
    exactly-once comes from the event id;
  - unknown prefixes or keys that no longer exist (quest already replaced) are skipped and
    listed in `result.ignored`;
  - the handler writes the small hot values it changed through `ctx.hot` (score, level,
    level progress, balances, objective progress), so the plugin does not refetch sections;
  - the event is still `applied`. It never sits in a retry loop.
- **Display:** objective plugins show `snapshot progress + TitanAPI_GetPendingCounter()`.

### 6.1 Time-based rewards (server-derived)

Revision 1 had the plugin emit `economy.tick {gems|lucky|timeXp}` every 60–180 s. That let a
backdated session mint days of rewards and produced ~40 events/min/server. Now:

- `titan-players` adds `playtime:<team>` seconds every 10 s per player (and `playtime:afk`
  while the idle detector says AFK). They flush with the normal counters.
- The economy prefix handler converts **non-AFK team seconds** into gems, lucky coins and
  time XP with the rates and boosts in force at `occurredAt` (bootstrap `boosts`), carrying
  fractional remainders in `GamePlayerState.accrual`.
- Accrual is capped per player per **wall-clock day** (`receivedAt`, UTC): at most 24 h of
  playtime seconds count per day across all servers, independent of session length. The
  seconds must also fit inside the session's verified window (`startedAt` to the event's
  `to`, both bounded by the monotonic rules of §5.1).
- Gem grants honour `gameSettings.autoConvert` (0.30 credits per gem, legacy
  `titan/currency/gem.sp:129`) inside the kernel.

## 7. Read paths

### 7.1 Player snapshot

`GET /api/game/v1/players/:steamId64/snapshot?sections=profile,wallet,…` (default: all
sections). Headers: `If-None-Match`.

```jsonc
{ "steamId": "7656…", "userId": "…", "serverTime": 1761140003,
  "revs": { "profile": "1761140003000001", "wallet": "1761139990000004", … },
  "sections": { "profile": {…}, "wallet": {…}, … } }
```

- `ETag: W/"<sha256(sections + revs)>"`. A matching `If-None-Match` returns **304**. A
  response in which any section is `UNAVAILABLE` carries **no ETag**.
- Sections are produced by **section providers** that domains register
  (`registerSnapshotSection(name, { load(ctx) => Promise<T>, schema, visibility })`).
  **Loaders must be deterministic**: the same stored state produces the same bytes. Random
  choices are persisted (e.g. `GameLoadoutRoll` for random-from-favourites slots) and only
  change through an event.
- The route loads every requested section in parallel with a 2 s timeout each; a failing one
  is `{ "error": "UNAVAILABLE" }`. The plugin **never** overwrites a good cached section with
  an error stub; it keeps the cached copy and retries that section on the next rev poll.
- **Visibility.** Sections marked `private` (`wallet`, `inventory`, `settings`, `roles`,
  `bans`, `quests`, `challenges`, `contracts`, `bounty`) are returned only to servers that
  may read private data (official, or with the `value` capability — never community, whose
  presence is only self-reported) and only when the player has an open session on the
  calling server (or ended < 10 min ago). Before that they are `{ "error": "NOT_PRESENT" }`
  stubs and the response has **no ETag**; the plugin refetches the full snapshot once the
  player's `session.start` is applied. Public sections (`profile`, `social`, `loadout`,
  `cosmetics`, `plus`, `stats`, `battlepass`, `dodgeball`) are always available.
  `GET /players/:id/inventory*` and `/networth` follow the private rule (403
  `FORBIDDEN_CAPABILITY` / `NOT_PRESENT`). The Steam trade-offer URL is never in a section
  (`inventory.hasSteamTradeUrl` only); `items.tradeLink` (`sso`) hands it out.
- Revs are read **before** the section bodies, so a section changed while it loads carries
  the older rev and is refetched. `players:revs` lists every readable section (`ZERO_REV`
  when it never changed), so a section the plugin never received is always fetched.
- Rate limit: 600 requests/min per server.
- The plugin caches each section in SQLite `snapshot_cache` together with its rev.

### 7.2 Invalidation (hot values and revs)

- **Hot values first.** Handlers report small changed values through `ctx.hot(steamId, path,
  value)`; the batch response carries them in `hot`, and the plugin patches its flattened
  snapshot and fires `TitanAPI_OnPlayerSectionUpdated`. Most counter flushes therefore cause
  **no** snapshot GET.
- **Revs** are opaque fixed-width strings derived from the MongoDB **cluster time** of the
  commit that changed the section (`<10-digit seconds><6-digit increment>`); the plugin
  compares them with `strcmp`. `GamePlayerRev { steamId, revs: { [section]: string } }` is
  updated with `$max` by:
  1. event handlers, through `ctx.touch(steamId, …sections)` for changes `hot` cannot
     express (inventory, loadout); bumped after commit with the transaction's
     `operationTime`, and returned in the batch response `revs`;
  2. the **change-stream watcher** (foundation, `services/game/core/revs.ts`). It watches
     the collections that domains register with
     `registerRevWatch({ collection, sections, fields?, keyOf(doc) => { steamId? userId? } })`
     and bumps with the change event's `clusterTime`. `fields` filters on
     `updateDescription.updatedFields`, so a write to an unrelated field (e.g.
     `Profile.lastIp`) bumps nothing. Watches with `beforeImage: true`
     (`store_inventory`, `store_loadout`) also bump the player the document belonged to
     **before** the change, from change-stream pre-images the watcher enables on those
     collections at start (`collMod changeStreamPreAndPostImages`, MongoDB ≥ 6.0): website
     deletes (sell-back, a stake in a game, market listing, unequip, refunds) and trades (the
     previous owner) reach the game like inserts do. Without the collMod privilege it logs
     and those changes wait for the 10 min revalidation. A game event's own writes produce the **same** cluster
     time as the handler bump, so `$max` makes the second bump a no-op and there is no
     double refetch. A website change (purchase, equip on the website, ban, Plus purchase,
     notification) reaches the game within about 1 s. Changes are applied in **batches**
     (up to 500, collected for ≤ 100 ms): one key-field lookup per collection (no
     `fullDocument: "updateLookup"`), one SteamID resolution, one coalesced `$max`
     `bulkWrite` per batch, and the resume token in `GameRevCursor` is saved once per
     batch. `/healthz` reports the backlog (`revWatcher: { pending, lagMs, lastRev,
     restarts }`) and degrades when the oldest unapplied change waits > 30 s or the stream
     is down. The driver resumes short blips itself; after a non-resumable error or an
     unexpected close (e.g. a partition that clears the pool) the watcher reopens the
     stream with backoff (1 s doubling to 60 s) from the saved token, and when that token
     has left the oplog (history lost, a restore) it drops it, bumps every watched
     document inserted/updated since the last checkpoint and starts from now. The poll
     below does **not** bound staleness on its own: `players:revs` reads `GamePlayerRev`,
     which only the watcher and game events raise, so while the watcher is down website
     changes reach game servers only through the 10 min snapshot revalidation or a
     reconnect — alert on `gameRevWatcher: "unavailable"` (docs/ops/monitoring.md).
     **No echo of what a game event already announced.** The event transaction's last write
     sets `touched` and `hotSections` (sections changed only through `hot`, per player) on
     its `GameEvent` row; the watcher also receives those `game_events` updates and skips the
     bumps of the same transaction (`lsid` + `txnNumber`) for those (player, section) pairs —
     touched sections are already announced with the response's revs, hot-only ones arrived
     as hot values. Without this every counter flush re-announced `stats`, `wallet`,
     `quests`, `contracts`, `community` and the plugin refetched them. A batch never splits
     one transaction's changes. Writes of other players or sections, and every write outside
     game events, are bumped as before.
- The plugin keeps ONE `POST /api/game/v1/players:revs?wait=20&since=<cursor>` (alias `/players/revs`) open with up to 101 connected SteamIDs (an empty list too, for the build) and gets back `{ revs, cursor, version, wait }` (revs only for SteamIDs with an open
  session on the calling server; schemas in `packages/game-contract/src/long-poll.ts`). The API holds the call until a listed player's rev or the published build changes, or for `wait` s; the next call starts at the next 1 s tick. An API that answers without `wait`, or at once (< 1 s) with an unchanged cursor, is polled every 20 s (`revPollMs`) as before.
  Any section whose rev is higher than the cached one is refetched with `?sections=`; a `version` that differs from the cached bootstrap section refetches the bootstrap once (`TitanAPI_HasLiveVersion`). Batch answers still carry the revs of their own events. Every held answer lists all revs, so a missed wake-up costs at most `wait` s; the plugin also re-validates every connected player's full snapshot with `If-None-Match` every 10 min, as a safety net.
- The API side of that call (wake-ups, limits, what a shutdown does) is in docs/game/LONG-POLL.md.

### 7.3 Server bootstrap

`GET /api/game/v1/bootstrap` (ETag) runs on plugin start, on every map start, every 5 min, and when a `players:revs` answer reports a new build (§7.2). It returns:

```jsonc
{ "serverTime": …,
  "server": { "id": "…", "name": "…", "region": "SEA", "tags": [], "trust": "official", "capabilities": ["…"] },
  "api": { tuning },
  "sections": { … } }
```

Domains register server sections with `registerServerSection(name, { load(ctx) })`:
`boosts` (includes the level curve and XP reasons for display estimates), `community`,
`sponsor`, `version`, `welcome`, `dodgeball`, `catalog` (rev only), `law` (module catalog
rev), `seasonal`. The response is cached in SQLite `kv`, so a map can start with the API
down. On a first boot with an empty `kv` and the API down, `titan-api` loads
`configs/titan/bootstrap.default.json`.

### 7.4 Other reads

Domain `GET` endpoints cover leaderboards, inventory pages, catalogs, offers and so on (see §13). They are called with `TitanAPI_Get(path, query, cb, data, cacheSeconds, waitSeconds, freshSeconds)`.
Query values are percent-encoded by `titan-api` (player-typed `?q=` search text included). When `cacheSeconds > 0` the body is stored in `kv` under `get:<path>?<sorted query>` and
served while degraded; `get:*` rows are purged after 24 h or beyond 2 000 rows. A key that would not fit 512 bytes is never cached. When `freshSeconds > 0` a stored 200 younger
than that answers without a request (local first: the API is a ~0.4-1 s round trip from Asia); only server-wide reads use it. The callback never runs inside the call: local and
offline answers arrive on the next frame, so a caller that pages from its callback cannot recurse.

### 7.5 Degraded mode

| Situation | Behaviour |
|---|---|
| Player joins, API down, cache exists | Load from cache (`fromCache=true`). HUD, cosmetics, settings and roles work. Pending counters keep accumulating. |
| Player joins, API down, no cache | Defaults (level from 0, no cosmetics, no roles). Progress counters still recorded. Shop, casino, consumables and contracts show "Service temporarily unavailable". |
| Admin flags while degraded | `titan-admin`'s `OnClientPreAdminCheck` waits ≤ 3 s, then uses the cached `roles` section if `fetched_at` is < 24 h old, else no flags. |
| Bans while degraded | A known ban is enforced: from the live `bans` section or the copy cached from an earlier snapshot. A player **without** a ban answer (section missing, or an error stub such as `NOT_PRESENT`/`UNAVAILABLE`) joins: `titan-admin` logs `banCheckSkipped` with the reason (API unreachable, refused, section missing, stub error) in the server log and as `admin.log {kind:"banCheckSkipped", message: reason}`, which opens or bumps the server's `banCheckSkipped` alert (staff game API page; a new one also goes to the staff Discord webhook), and refetches `bans` for that player with backoff (15 s, doubling, 5 tries); a ban that arrives later kicks. (Changed 13 Dec 2026 from fail closed, which kicked every player of a dev-trust server whose API answers were all `NOT_PRESENT`.) The one refusal is `DEV_SERVER_RESTRICTED`: "This is a staff test server". The admin check waits up to 3 s for the `roles` and `bans` sections (10 s while the API is online), less when the API refused the player. Without titan-api loaded players join and the skip is in the error log. |
| First boot, API down, empty `kv` | `configs/titan/bootstrap.default.json` provides content/precache list, welcome and commands. |
| Section `UNAVAILABLE` | Cached section kept; never overwritten by the error stub. |
| `titan-api` reloaded | Dependent plugins are evicted by SourceMod (required dependency) while it is absent and must be reloaded after it (`sm plugins unload_all; sm plugins refresh` or a restart); per-client state is rebuilt on their late load (§4.6). A `titan-api` that fails to start leaves every dependent errored. |
| Recovery | Breaker closes → immediate flush → refresh of every connected player's snapshot (ETag). |

## 8. Existing endpoints: versioning and aliases

The current `/api/servers/game/*` routes stay for compatibility. They are now **aliases** of
the canonical v1 paths, use the same token (including the rotation grace window) and the same
service functions, and should be treated as deprecated:

| v1 (canonical) | legacy alias (kept) | service |
|---|---|---|
| `POST /api/game/v1/heartbeat` | `POST /api/servers/game/heartbeat` | `recordHeartbeat` (+ v1 refreshes `GamePresence.lastSeenAt` and the corroboration count) |
| `POST /api/game/v1/seed` | `POST /api/servers/game/seed` | `createSeed` |
| `GET /api/game/v1/rcon` | `GET /api/servers/game/rcon` | `claimRconCommands`; v1 also takes `?wait=<0..20>` (`RconClaimResponseSchema`): the call is held until a command for the server is inserted, a command is claimed by the read that answers the call and never for a connection that is gone, at most 10 per answer, 2 open calls per server, 120 calls/min; without `wait` it answers at once (`wait: 0`). The plugin keeps one `?wait=20` call open and re-opens it in the next frame; an answer without `wait` (older API) means a call every 5 s. See docs/game/LONG-POLL.md |
| `POST /api/game/v1/rcon/:id` | `POST /api/servers/game/rcon/:id` | `ackRconCommand` (v1 redacts lines matching `gs_[A-Za-z0-9_-]{20,}` from the stored output) |
| `GET /api/game/v1/news` | `GET /api/servers/game/news` | `activeNews` |
| `GET /api/game/v1/version` | `GET /api/servers/game/version` | `getGameVersion`; titan-server reads the bootstrap `version` section and calls this every 60 s only while `TitanAPI_HasLiveVersion()` is false (older API) |
| (removed from v1) `/connect`, `/disconnect`, `/playtime` | only under the deprecated `/api/servers/game`, official servers only, 240/min per server | superseded by `session.start` / `session.end` / `playtime:*` counters (they wrote any player's history with no presence or daily cap); removed with the legacy alias |

New foundation endpoints:
- `GET /ping` → `{ serverTime, server: { id, name, trust } }`
- `GET /bootstrap`
- `POST /events:batch`
- `GET /players/:steamId64/snapshot`
- `POST /players:revs`
- admin (cookie session + `requireRole("admin")`, mounted outside the Bearer middleware):
  - `GET /api/game/v1/admin/events?serverId&steamId&type&status&cursor`
  - `GET /api/game/v1/admin/servers/:id/sync` (installs, lag, last seq, error counts, budgets)
  - `POST /api/game/v1/admin/servers/:id/trust` (`trust`, `capabilities`, `budgets`)
  - `POST /api/game/v1/admin/servers/:id/unsuspend`
  - `POST /api/game/v1/admin/installs/:installId/bind` (transfer an install to a server)
  - The three mutations are written to the staff audit log (`logStaffAction`, `/admin/logs`).
  - Web UI: `/admin/servers/game-api` (admin nav → Servers → Game API): per-server sync
    view, trust tier, unsuspend, and the event audit with filters.

**Routing note.** In Hono 4.13 the literal paths `"/events:batch"` and `"/players:revs"`
match literally; this was verified. The slash aliases exist for clients that percent-encode
`:`.

## 9. Security

### 9.1 Authentication and transport

- Per-server Bearer token, sha256-stored, rotated from the admin registry. The middleware
  in `routes/game/auth.ts` reuses `serverFromToken`, so a disabled server is rejected.
  A server with `suspendedAt` set (§9.2) gets 403 `SUSPENDED`.
- **Rotation grace.** `rotateServerToken` (servers package, additive foundation change) moves
  the current hash to `previousApiKeyHash` with `previousKeyExpiresAt = now + 15 min`
  (configurable); `serverFromToken` accepts either until then. In-flight batches and the
  operator's deploy window therefore never see 401. Replay after a rotation is safe because
  idempotency is keyed by install, not by token. A compromised token is revoked at once with
  `POST /api/servers/admin/registry/:id/token { revoke: true }` (grace 0; "Revoke plugin
  token now" in the admin registry).
- **Server routes vs. web middleware.** `isGameServerRoute(path)` (`apps/server/src/lib/http.ts`)
  names the token routes: everything under `/api/game/v1/` except `/admin/*` (staff pages:
  cookie session + `requireRole("admin")`, user CSRF) and `/public/*` (the MOTD landing).
  Only those routes skip the web session, the user CSRF check (path **and** a `Bearer gs_…`
  header; cookie-less Bearer requests are exempt anyway), `idempotent()` (never applied: the
  event id is the idempotency key) and the generic weak-ETag middleware (the snapshot and
  bootstrap set their own ETag, and never one for incomplete snapshots).
- Errors use the platform shape `{ error: { code, message, details? } }`, rendered by the
  global `onError`: batch-level refusals (`InvalidBatch` 400, `BatchRateLimited` 429 +
  `Retry-After`, `InstallConflict` 409), `UnknownSection` 400 and `GameRejection` (MOTD
  minting: 404/403/429) are `DomainError`s; routes have no `.onError` or try/catch adapters.
  Auth-failure throttling keys on `getClientIp(c)` (trusted-proxy rule): after 30 failed
  lookups in a minute an IP gets 429 without a lookup, except for tokens in a snapshot of the
  valid token hashes (refreshed at most every 10 s), so bad tokens from a shared IP never
  lock out the valid servers behind it.
- In production `requireHttps` rejects requests unless `x-forwarded-proto: https` or the URL
  is https, unless `GAME_API_ALLOW_HTTP=true` (env; dev/test only). Every `GAME_*`
  variable is declared in `apps/server/.env.schema` and read through `ENV`.
- **OpenAPI.** The routes are listed in `/api/openapi.json` (tag `game`, security scheme
  `gameServer` = Bearer server token; staff pages `session`), with `describe()` summaries.
- **Body limit.** `hono/body-limit` is mounted on `/api/game/v1/*` **before** any JSON
  parsing: 256 KB for `/events:batch`, 64 KB for everything else (the app-wide
  `BODY_LIMITS` entry for `/api/game` is 1 MiB).
- No HMAC: TLS plus the token is enough, and replay protection comes from idempotency.

### 9.2 Per-server privilege model (trust, capabilities, budgets)

A token holder can emit `session.start` for anyone, so presence alone does not prove a player
is on that server. The server therefore bounds what each token can do.

- **Trust tier** — new `GameServer.trust: "official" | "community" | "dev"` (default
  `community` for new registrations; existing official servers are set by a migration).
- **Capabilities** — `GameServer.capabilities: EventClass[]`, defaulted from the tier and
  editable by admins. Every event type declares one class in the contract:

  | class | types (examples) | official | community | dev |
  |---|---|---|---|---|
  | `session` | `session.start/end` | ✓ | ✓ | ✓ |
  | `progress` | `counters.delta`, `dodgeball.*`, `mvm.*`, `quests.pin/replace/report`, `challenges.pin` | ✓ | ✓ | ✓ |
  | `settings` | `player.settings.set`, `cosmetics.set`, `plus.set`, `items.equip/unequip/preset.set/loadout.reroll/favourite` | ✓ | ✓ | ✓ |
  | `social` | `chat.message`, `players.*`, `support.report`, `social.wedding/divorce/coupleScore` (only official servers write `Marriage`) | ✓ | ✓ | ✓ |
  | `value` | `store.*`, `items.sell/delete`, `contracts.*`, `challenges.quick.win`, `missions.complete`, `economy.loot` | ✓ | – | ✓ |
  | `casino` | `casino.*`, `minigames.target.win` | ✓ | – | ✓ |
  | `admin` | `admin.*` | ✓ | – | – |
  | `sso` | `POST /players/:id/motd-token`, `items.tradeLink` | ✓ | – | – |
  | `debug` | `debug.echo` | – | – | ✓ |

  A type outside the server's capabilities is `rejected FORBIDDEN_TYPE`; an endpoint outside
  them returns 403.
- **`dev` servers** additionally accept only SteamIDs listed in `GameServer.devSteamIds`, so a
  dev box cannot touch real players' economies; other players get `DEV_SERVER_RESTRICTED`
  private-section stubs (even without a profile) and each refused `session.start` counts into
  a `devServerPublic` alert (staff game API page), resolved by setting the trust off `dev`. Because a dev server refuses everyone else, `dev` is only allowed on a private address (10/8, 172.16/12, 192.168/16, 100.64/10, 127/8, 169.254/16, `localhost`) or on a server marked `locked` (join password): the GameServer model (create/save), the trust route and the registry edit refuse anything else with `DEV_TRUST_PUBLIC` (`devTrustProblem` in @hype/db), and a public, unlocked dev row written straight into the database runs as `community` (`effectiveTrust`), so it never refuses players.
- **Value-flow budgets** — `GameServer.budgets` (defaults per tier), counted per server and
  hour in `GameServerBudget { serverId, hour, creditsOutCents, gemsOut, itemsOut,
  p2pTransfersCents, newUsers, levelUps, luckycoinsOut, tokensOut, xpOut, battlepassXpOut,
  creditsSpentCents, itemsDestroyed }` after each commit. Every field also binds per
  rolling 24 h at `BUDGET_DAILY_HOURS` (8) × the hourly limit, and crossing 80 %
  (`BUDGET_WARN_FRACTION`) of an hourly or daily limit raises a `budgetWarning` alert.
  Destructive flows are metered too (purchases, fees and casino stakes as
  `creditsSpentCents`; consumed, used, sold and deleted items as `itemsDestroyed`).
  Game-originated player-to-player flows (duels, bounties) are additionally capped per
  player (1 000 000 cents lost per UTC day) and per pair (20 settled duels per day):
  official: 2 000 000 cents out/h, 250 000 000 cents spent/h, 500 000 cents player-to-player/h, 60 new users/h;
  community: 200 000 / 0 / 10. Before applying a value-moving event, the current hour is
  read; breaching a value budget **suspends the token** (`GameServer.suspendedAt`,
  `suspendReason`), every later request gets 403 `SUSPENDED`, and admins are alerted
  (Discord + notification). Unsuspending is a manual admin action. One event that is larger than a whole hourly limit by itself (a priced item above the cap) is rejected `BUDGET_EXCEEDED` and alerted, without suspending. `newUsers` is not a value
  flow: a breach rejects that `session.start` with `BUDGET_EXCEEDED` and raises one
  `budgetExceeded` alert per hour, without suspending (a busy community server keeps running
  for players who already have an account). A limit of **0 forbids** the flow (or new users)
  entirely; there is no "unlimited" value.
- **Corroboration** of presence by the server's A2S/heartbeat player count (§5.4).
  Steam `GetPlayerSummaries.gameserverip` is **not** a gate (private profiles, API quota);
  it is sampled asynchronously for suspended or flagged servers as an audit signal only.

### 9.3 Server-side validation of every event

Each event goes through these checks:
1. zod schema per type, with bounded strings (`cleanText`), SteamID64 regex and ObjectId
   checks;
2. capability (§9.2);
3. presence (§5.4) for the acting player and every referenced player;
4. **per-type rate limits**, declared in the contract with
   `limits: { perPlayerPerMinute, perServerPerMinute }`. Both windows are counted inside the
   event transaction on `applied` only (§5.3), so neither is consumed by retries and
   concurrent groups can not overshoot them. On non-official servers the per-player window
   is keyed per (server, player), so a community token cannot burn a player's network-wide
   limits;
5. **plausibility caps** per counter key and per type. The window is never taken from the
   payload alone: `to' = min(to, occurredAt)`, `from' = max(from, session start − 5 s, the
   session's credit cursor GamePresence.creditedTo)`, so windows can not reach back before
   the session, overlap or be replayed. The allowance is **cumulative per session**:
   `rate × session seconds + burst − already credited` (`GamePresence.credited`), so many
   tiny events never multiply the burst; prefix handlers get the bounded window and the
   same session allowance (`CounterWindow.allow`) — lucky-coin rounds, quest, challenge,
   contract and playtime caps included. Plus a per-player cap per wall-clock day
   (`receivedAt`).
   Examples:

   | key | cap |
   |---|---|
   | `xp:<reason>` | per reason, declared with the reason in the contract (e.g. `xp:kill` ≤ 600 base XP/min; `xp:pageCollected` ≤ 8 per 10 min). Big one-shot awards (mission, episode, contract) are **not** counters: they are computed server-side by typed events, so they are never clamped |
   | `stat:kills` | ≤ 60 / min |
   | `playtime:*` | ≤ elapsed seconds; ≤ 24 h per wall-clock day across all servers |
   | `quest:*` / `challenge:*` | 50 000 / min for damage modules, 120 / min for count modules (module class from `LawModule`) |
   | `dodgeball.speed` | ≤ 3 000 mph |

   Over-limit **counter** deltas are **clamped** (`GameEvent.clamped = true`, audit log).
   Over-limit discrete events are `rejected RATE_LIMITED`.
6. **No client-trusted values.** Purchase payloads carry `itemRef` and quantity only. An
   `expectedUnitPriceCents` is allowed only so the server can answer `PRICE_CHANGED`
   instead of charging a surprise price. Rewards, drops, RNG, multipliers and Elo are
   computed by the server.
7. **In-game staff actions** (`admin.ban`, `admin.unban`): capability `admin` (official
   only); the **actor's** role is checked server-side (`User.role` / `RoleGrant` flags),
   the actor's session on the calling server must be open for ≥ 2 min (not started in the
   same breath as the ban), the target must be present or have left that server < 1 h ago,
   at most 10 in-game bans per actor and hour, and in-game bans are **capped to 7 days**
   (permanent or longer bans are a website action). An in-game unban only lifts the actor's
   **own** bans (`WEB_UNBAN_REQUIRED` otherwise). The actor is **notified** (website
   notification + Discord admin channel) of every ban issued in their name. Presence alone
   is forgeable by a token holder, so these limits bound what a compromised official token
   can do in a staff member's name.
8. **`ensureGamePlayer`** only accepts individual public-universe SteamID64s
   (`76561197960265729` ≤ id ≤ `76561202255233023`) and counts against the server's
   `newUsers` budget.
9. **Last-write-wins** settings (`player.settings.set`, `cosmetics.set`, `plus.set`) compare
   per-key `updatedAt` (`Profile.gameSettingsUpdatedAt`, `GameCosmetics.updatedAt`,
   `Profile.plusUpdatedAt`) against the event's `occurredAt`. The **website** settings, Plus
   and cosmetics routes write the same per-key timestamps (foundation change, §11.3), so an
   outage replay never overwrites a newer website edit.

### 9.4 Idempotency

See §5.5 and §5.6. Wallet operations carry `ref: { type: "GameEvent", id }` and
`reason: "game:<type>"`, so every ledger line traces back to a game event.

### 9.5 Web sessions from the game (MOTD SSO) and secrets

`POST /players/:id/motd-token` → `GET /public/motd/:token` turns a server token into a web
session, so it is the most sensitive endpoint. Rules (foundation-enforced; players-chat
implements the UI):

- capability `sso` (official servers only);
- the steamId must have an open session on the **calling** server whose `lastSeenAt` is
  < 2 min old;
- **never** minted for a user with `role ≥ mod` (the plugin then opens the MOTD signed out);
- at most one token per steamId per 30 s; TTL 60 s; single use; bound to the steamId;
- the minted Better Auth session is **scoped**: `session.scope = "game-motd"`, lifetime 2 h,
  not refreshable: the exchange also sets Better Auth's signed `dont_remember` cookie, a
  `databaseHooks.session.update` guard keeps a scoped session's expiry, `sessionMiddleware`
  reads sessions without the sliding refresh first, `/api/auth/get-session` answers scoped
  sessions itself, and a scoped session older than 2 h (from `createdAt`) is revoked
  whatever its `expiresAt` says. Bearer-only `/api/game/v1/*` routes never load the web
  session (a scoped cookie cannot block the next MOTD exchange), and the exchange replaces
  the browser's previous scoped session. `sessionMiddleware` (foundation change in `apps/server/src/lib/http.ts`)
  treats a scoped session as role `user` (so `requireRole` always fails) and a global guard
  allows it only on an **allow-list** of read-only route prefixes (`GET /api/core/me`,
  `GET /api/core/notifications`, `POST /api/core/notifications/read`, `GET` profile, stats,
  leaderboards, inventory view, quests/challenges view, help). Everything else — every other
  mutation, wallet transfers, market, trading, casino, settings, billing portal, account
  linking under `/api/auth/*` (except `sign-out` and `get-session`), trade secrets and all
  `/api/admin/**` — returns 403 `SCOPE`, with a "sign in with Steam" prompt for a full
  session.
- `items.tradeLink` (capability `sso`, presence required) returns the player's trade URL only
  to that player's own client; it is never broadcast.

### 9.6 Input sanitisation

- Text that reaches the website (chat, reports, names, Plus tags) goes through
  `cleanText`/`sanitize`.
- **Text that reaches the game from the website** (global chat, news, welcome, sponsor,
  notification titles) goes through `TitanAPI_SanitizeRemoteText` (strips `{color}` tags
  and control bytes) and is printed only as a `%s` argument, never as a format string, so a
  website user cannot fake system messages in game. The server additionally strips
  `{…}` color markup from website chat before it is served to `/chat/messages`.
- The news `command` field is an allow-list (`sm_` commands from a server-side list). There
  is no arbitrary `FakeClientCommand`.
- Item `function` strings that the plugin turns into `ServerCommand` (weapons) are validated
  against `^[a-z_]+:[A-Za-z0-9_]+$`.

### 9.7 Audit and retention

- **`GameEvent` is the audit log.** Retention by class:
  - `value`, `casino`, `admin`, `sso`: **400 days**, full payload;
  - `progress`, `session`, `settings`: **30 days**, payload removed after 24 h (§5.5);
  - `social`: **14 days**.
  With ticks gone and payloads compacted, a busy server stores roughly 6 k progress events
  per day per 24 players with payloads for one day only.
- Clamps, rejections, `gapSkipped`, `INTERNAL` errors, suspensions and `banCheckSkipped`
  logs are queryable through `/api/game/v1/admin/events`.
- Admin actions done in-game also write admin `ServerLog` (legacy `serverlogs`).

## 10. Plugin decomposition

### 10.1 Plugin set

| Plugin (`scripting/<name>.sp` + `scripting/<name>/*.sp`) | Domain | Replaces (legacy) |
|---|---|---|
| `titan-api` | foundation | `titan/database.sp`, `titan/query.sp` (login), `titan/function/time.sp`, `titan/function/block.sp` (disconnect log), `titan-lib.sp`/`titan/_lib.sp` API stubs, hibernation cvar from `core.sp` |
| `titan-players` | players-chat | settings menu (`titan/settings/*`), profile/rank/leaderboards (`titan/profile.sp`, `titan/progression/command.sp`, `titan/progression/menu/*`), `titan/today/*`, `titan/help.sp`, MOTD SSO (`titan/session.sp`, `titan/motd.sp`), `titan/notification.sp`, `titan/discord.sp`, weekly playtime display and weekly reward notices (`titan/item/function/weekly.sp`, sole owner), `playtime:*` counters, AFK detection (`titan/external/idle.sp`), name-change sync (from `titan/event.sp`), `base.titan` (MOTD ads) |
| `titan-chat` | players-chat | `titan/chat/*`, `titan/report.sp`, `titan/tip.sp`, `titan/bot/*`, `titan/external/couple.sp`, `titan/external/creator.sp` (prefix use only). **Sole owner of the `say`/`say_team` hooks** (`core.sp:181-182`, `titan/chat/function.sp`); exposes chat-input capture through `include/titan/chat.inc` |
| `titan-content` | players-chat | `content.sp` (content-distributor server), content-pack nag (from `titan/event.sp`) |
| `titan-economy` | economy | `titan/progression/{function,event,stock,supercharge}.sp`, `titan/currency/*`, `titan/round.sp` (round-end flush and round logic from `titan/event.sp`), `titan/dailyraid.sp`, `titan/item/function/credit.sp`, balance/networth/economy commands from `titan/item/function/command.sp` (its bank command was retired with the bank, Dec 2026) |
| `titan-supply` | economy | `titan/loot/**`, `titan/loot/supply/**`, `titan/law/oddity.sp` (oddity collectibles), supply-drop and vault-destruction rewards (`OnEntityDestroyed` in `titan/event.sp`) |
| `titan-items` | items | `titan/item/inventory/*`, `titan/item/loadout/*`, `titan/item/function/{preview,item,message,rarity}.sp`, `titan/item/trade.sp`, `titan/item/store.sp` (hub menu) |
| `titan-effects` | items | `titan/item/type/{emote,spray,battlecall,mediccry,taunt,ubercharge,deathcry,rem,trail,dispenser,weapon,function}.sp`, cosmetic event hooks from `titan/item/function/event.sp` |
| `titan-store` | store | `titan/item/shop/*`, `titan/item/type/misc.sp` + `misc/**`, shop commands from `titan/item/function/command.sp` |
| `titan-consumables` | store | `titan/item/type/consumable.sp` + `consumable/**` (incl. `stackofchests.sp`, `egg/basketofeggs.sp`), consumable round/spawn/death hooks from `titan/item/function/event.sp` |
| `titan-cheats` | store | cheat code effects (legacy table `cheatcode`, `titan/item/type/misc/cheatcode.sp`, never built): the voice pitch of `titan/misc/pitch.sp`, the golden ragdoll of `titan/misc/gold.sp` and Pyrovision for a while (`titan/misc/pyrovision.sp`) as personal codes, plus the shared codes; **sole place that applies or removes a cheat code effect** (reads the `store.use` result and the `cheats` player and server sections), command `sm_cheats` |
| `titan-law` | quests-law | `titan/law/{event,function,variable,reward}.sp` (event→law dispatch engine), `include/titan.inc` `Law_Progress`, `titan/external/goomba.sp` (`OnStomp` → law `stomp`) |
| `titan-quests` | quests-law | `titan/quest/*` |
| `titan-battlepass` | quests-law | `titan/item/battlepass/*` |
| `titan-missions` | quests-law | `titan/mission/*` |
| `titan-challenges` | challenges-contracts | `titan/challenge/**` (incl. community, quick) |
| `titan-contracts` | challenges-contracts | `titan/contract/*` |
| `titan-casino` | casino | `titan/casino/*` (map-end refunds from `core.sp:1196,1205` / `titan-core.sp:1163,1172` become `casino.mapEnd`) |
| `titan-bounty` | casino | `titan/bounty/*` |
| `titan-minigames` | casino | `titan/target/*`, `titan/champion/minigame/*` (trivia, bread) |
| `titan-server` | server-admin | `titan/heartbeat.sp`, `titan/rcon.sp`, `titan/update.sp`, `titan/seed.sp`, `titan/news.sp`, `titan/welcome.sp`, `titan/command/*` **except `plus.sp`**, `titan/precache.sp`, `titan/download.sp`, `titan/sponsored/*`, `titan/restart.sp`, `titan/fix/*`, `titan/global.sp`, cvar enforcement from `core.sp`/`titan-core.sp`, the `core.sp` team auto-assign + class panel, the join welcome window and empty-server map change (`join.sp`, `pure.sp`; cvars `titan_join_autoteam`, `titan_join_welcome`, `titan_empty_reload`), stock broadcast suppression and the buyback/canteen/autobalance/disconnect lines of `titan/function/block.sp` + `broadcast.sp` (`gameevents.sp`; cvar `titan_custom_broadcasts`) |
| `titan-admin` | server-admin | `role.sp`, `titan/admin/*`, `titan/event.sp` (`OnLogAction`, ban message, `SBPP_OnBanPlayer` mirror during transition), `OnClientPreAdminCheck` role gating, Plus expiry reminders |
| `titan-hud` | presentation-gamemodes | `titan/hud.sp`, `titan/panel.sp` (the supply faucet / April Fools bomb lines come from titan-supply, the reanimator lines from titan-consumables, through `TitanHud_SetPanelLine`) |
| `titan-plus` | presentation-gamemodes | `titan/plus/**` (**recursive**, incl. `titan/plus/trail/*`), `titan/command/plus.sp` (sole owner) |
| `titan-cosmetics` | presentation-gamemodes | `titan/misc/**` **except `soldierstatue.sp`**, `titan/radio/*`, `titan/spray.sp`, `titan/effect.sp`, `titan/content.sp` (visibility), spawn cosmetics (`Event_PlayerSpawn` in `titan/event.sp`) |
| `titan-mvm` | presentation-gamemodes | `mvm_helper.sp`, `titan/gamemode/mvm.sp`, MvM currency and runes (from `titan/event.sp`) + **new** Novus stats ingestion |
| `titan-dodgeball` | presentation-gamemodes | `titan/gamemode/dodgeball/*` |
| `titan-seasonal` | presentation-gamemodes | `titan/event/**`, `titan/boss/*`, `titan/misc/soldierstatue.sp` (sole owner), `titan/gamemode/{sf2,ff2,ma}.sp`, SF2 page/escape and tribute XP glue (`titan/event.sp:20,32,1129`) |

These legacy modules are **dropped** as dead code: `titan/discord/*`, `titan/farm/*`,
`titan/bread/*`, `titan/loadout/equip/*`, `titan/vote/function.sp`,
`titan/item/shop/{gift,bundle}.sp`, `titan/item/market.sp`, `titan/item/type/charge.sp`,
`consumable/{royaleemote,ice7}.sp`, `titan/plus.sp`, the `!gold`, `!pitch` and `!pyrovision`
commands of `titan/misc/{gold,pitch,pyrovision}.sp` (their effects live on as cheat codes in
`titan-cheats`),
the bot chatter in `titan/bot/function.sp`, `titan/chat/{hidden,uwu}.sp`,
`titan/casino/poker.sp` (already commented out in `titan/include.sp:190`),
`titan/item/type/tradingcard.sp`
(empty), `titan/license.sp` (only the monolith's `myinfo`), `titan/debug.sp` (per-player debug
toggle; replaced by `sm_titanapi_status`), `titan/external/{steamworks,steamtools}.sp`
(avatars and presence move server-side, rows 277–278), and `titan/function/variable.sp`
(`Client_ClearVariables`: every plugin resets its own per-client state in
`OnClientDisconnect`/`TitanAPI_OnPlayerUnloading`). The monoliths `core.sp`, `titan-core.sp`,
`titan-lib.sp`, `titan/**`, `role.sp` and `content.sp` stay in the tree **read-only as
reference** until cutover. They are excluded from CI compile. Since the integration of
the nine domains every legacy file is owned by a new plugin or dropped, so the whole tree
was moved to `scripting/legacy/` (per-file map: `scripting/legacy/SUPERSEDED.md`); legacy
paths in this document (`titan/report.sp:84`, `core.sp:1196`, ...) are relative to it. The 0-byte placeholders
`titan-{chat,contracts,hud,items,law,plus,progression,settings,supply,update}.sp` are deleted
by the foundation; domains then create their real entry files.

#### 10.1.1 Shared legacy code (owned by the foundation)

| Legacy | New home | Notes |
|---|---|---|
| `titan/stock/**` (≈30 helper files) | `include/titan/common/{stocks,string,entity,tf2,color,time,number,particle}.inc` | stateless stocks only; ported once by the foundation before domains start |
| `titan/function/{broadcast,gamemessage,string,handle,entity,flag,particle,ragdoll,overlay,command,url,loading}.sp` | `include/titan/common/{chat,format,motd,handle,...}.inc` | chat tag, morecolors wrapper with remote-text sanitising, formatting, MOTD helper (`Titan_ShowMOTD`), loading message helper |
| `titan/function/{time,block}.sp` | `titan-api` | clock and disconnect logging |
| `titan/function/variable.sp` | dropped | see above |
| `titan/item/function/command.sp` | split: shop → `titan-store`; balance/networth/economy → `titan-economy`; bank → retired (Dec 2026) | |
| `titan/item/function/event.sp` | split: consumable hooks → `titan-consumables`; cosmetic hooks → `titan-effects` | |
| `titan/item/function/function.sp` | dropped primitives (rows 16–18); display helpers → common include | |
| `titan/external/goomba.sp` / `idle.sp` / `steamworks.sp` | `titan-law` / `titan-players` / dropped | |

Domains may **use** `include/titan/common/*.inc` but not edit it; additions go through the
foundation (one small PR), which avoids every domain copying the stocks.

#### 10.1.2 `titan/event.sp` split (1 254 lines)

| Part of `titan/event.sp` | Owner plugin |
|---|---|
| `OnLogAction`, ban message, `SBPP_OnBanPlayer` (line 1250) | `titan-admin` |
| name-change sync (line 1204, row 174) | `titan-players` |
| spawn cosmetics (`Event_PlayerSpawn`) | `titan-cosmetics` (skins/body/respawn) and `titan-effects` (item effects), each with its own hook |
| `OnTakeDamage`, `OnPlayerRunCmd`, `OnGameFrame` bodies | split by behaviour: law/progress feeds → `titan-law`, gamemode logic → `titan-mvm`/`titan-dodgeball`/`titan-seasonal`; each plugin registers its own SDKHooks |
| supply drop and vault destruction rewards (`OnEntityDestroyed`) | `titan-supply` (`economy.loot`) |
| MvM currency and runes | `titan-mvm` |
| SF2 pages, escape, tribute XP (lines 20, 32, 1129) | `titan-seasonal` (`xp:pageCollected`, `xp:escaped`, `xp:tribute`) |
| content-pack nag | `titan-content` |
| round-end logic | `titan-economy` |

### 10.2 Dependency rules (a DAG, enforced in review)

```
titan-api      ◄─ every plugin (required)
titan-law      ◄─ titan-quests, titan-challenges, titan-contracts, titan-missions   (required: they consume Titan_OnLaw)
               ◄─ titan-economy, titan-supply, titan-seasonal, titan-bounty, titan-minigames (optional: call Law_Progress)
titan-economy  ◄─ titan-supply, titan-seasonal, titan-minigames                    (optional: TitanEconomy_AwardXP)
titan-hud      ◄─ titan-economy, titan-supply, titan-challenges, titan-contracts, titan-missions (optional: panel lines)
titan-chat     ◄─ titan-plus, titan-players                                         (optional: TitanChat_CaptureInput)
```

- `titan-law`, `titan-hud` and `titan-chat` depend on **nothing** but `titan-api`.
- `titan-economy` depends on `titan-api`, plus `titan-law` and `titan-hud` (both optional).
- No arrow points back: the graph is acyclic. In particular, oddities moved from the law
  engine to `titan-supply`, so `titan-law` never calls the economy.
- Optional dependencies use `#undef REQUIRE_PLUGIN` + `MarkNativeAsOptional` +
  `LibraryExists`/`OnLibraryAdded`/`OnLibraryRemoved`, so every plugin loads (with reduced
  features) without them.
- Data that belongs to another domain is read **from the snapshot via `titan-api` getters**
  (for example, `titan-chat` reads `loadout.slots.chatdye.function` and `plus.customTitle`),
  cached in the reading plugin on `OnPlayerLoaded`/`OnPlayerSectionUpdated`, never through
  another plugin's natives.
- Cross-domain event emission is limited to the types listed in §13 under
  "Cross-domain emitters".

### 10.3 Frozen interface includes (written by the foundation; domains only implement them)

| Include | Implemented by | Contents |
|---|---|---|
| `include/titan/api.inc` | `titan-api` | §4.6 |
| `include/titan/common/*.inc` | foundation (stocks) | §10.1.1 |
| `include/titan/law.inc` | `titan-law` | `forward void Titan_OnLaw(int client, const char[] code, int amount, int client2, int extra);` plus `native bool Law_Progress(int client, int client2, const char[] code, int points = 1, int additional = -1);` (legacy-compatible name, used by external plugins such as goomba), `LAW_*` code constants, and **stocks** `Law_FilterMatches(int client, JSONObject filter, int client2 = 0)` and `Law_ParseContext(...)` that evaluate the server-normalised `LawFilter` (class/team/map/gamemode/weapon/target/counters) |
| `include/titan/hud.inc` | `titan-hud` | `native void TitanHud_SetPanelLine(int client, const char[] owner, int order, const char[] text);`, `native void TitanHud_ClearPanel(int client, const char[] owner);`, `forward void TitanHud_OnPanelRefresh(int client);` |
| `include/titan/economy.inc` | `titan-economy` | `native int TitanEconomy_AwardXP(int client, int baseMilliXp, const char[] reason);` (adds the **base** amount to the `xp:<reason>` counter; returns a **display-only estimate** of the boosted amount from bootstrap `boosts`; the server computes the real value), `native int TitanEconomy_GetLevel(int client);`, `native float TitanEconomy_GetMultiplier(int client);` (display only), `forward void TitanEconomy_OnLevelUp(int client, int newLevel);` (fired from the `economy.levelUp` notice) |
| `include/titan/chat.inc` | `titan-chat` | `typeset TitanChatInputCallback { function void (int client, const char[] text, any data); }`, `native bool TitanChat_CaptureInput(int client, TitanChatInputCallback cb, any data = 0, float timeout = 30.0);` (next chat line of that client is captured instead of broadcast; used by Plus tag entry), `native void TitanChat_CancelCapture(int client);` |
| `include/titan/events/<domain>.inc` | generated | `#define` constants for event types, their class and immediacy, counter prefixes and XP reasons, generated from `@hype/game-contract` (`bun run game:gen-sp`), one file per domain to avoid merge conflicts |

### 10.4 SourcePawn conventions (new code)

- `#pragma semicolon 1`, `#pragma newdecls required`, methodmaps, `enum struct`, and no
  `Handle` arithmetic. `delete` replaces `CloseHandle`.
- Each plugin has a `myinfo` with `version = TITAN_VERSION` (from `include/titan/version.inc`,
  generated in CI).
- Timers take `GetClientUserId(client)` and never a raw index. There is no per-tick string
  parsing or snapshot getter on hot paths (`OnGameFrame`, `OnPlayerRunCmd`, damage hooks,
  HUD ticks): law filters are pre-parsed into `enum struct` and snapshot values cached on
  load/update.
- Remote text is sanitised (`TitanAPI_SanitizeRemoteText`) and printed as `%s`.
- **No SQL** except inside `titan-api`. No `SteamWorks` HTTP. No secrets in source.
- Compile command (CI and local; warnings are errors):

  ```
  spcomp64 <plugin>.sp -i $SM/scripting/include -i include -E -O2 -v0 -o plugins/<plugin>.smx
  ```

  The SourceMod include dir comes **first**. `scripting/include` holds only what a listed
  plugin reaches (third-party: ripext, …; `titan/*`); the stale SourceMod 1.10 core copies
  and the other unused vendored includes live in `scripting/legacy/include`, and
  `bun run game:includes` (part of `check:hygiene`) fails on an unreachable include. `game/scripts/compile.sh` does this for every plugin in
  `game/plugins.txt`:

  ```
  game/scripts/compile.sh --each-standalone
  ```

### 10.5 Reward kernel (foundation, `services/game/core/rewards.ts`)

Rewards are needed by quests-law, challenges-contracts (turn-in), store (EXP packs, unboxing,
multi-item consumables), missions, seasonal bosses and economy. To avoid domains writing
`Profile.score += x` (skipping level-ups) or blocking on each other, the foundation owns one
kernel that every domain imports:

```ts
type Reward =
  | { kind: "credits"; cents: number }
  | { kind: "gems"; amount: number }                    // honours gameSettings.autoConvert (0.30 credits/gem)
  | { kind: "luckycoins" | "tokens"; amount: number }
  | { kind: "item"; itemRef: string; qty: number }      // grantItems(owner, itemId, qty, session)
  | { kind: "xp"; baseMilliXp: number; reason: string } // boosts applied via the economy boost provider
  | { kind: "battlepassXp"; amount: number }            // level-up loop + battle-pass reward grants
  | { kind: "chest"; tier?: string };                   // fair RNG
grantRewards(ctx, userId, rewards: Reward[], opts: { reason: string }): Promise<GrantSummary>;
levelForScore(score): { level: number; progress: number };   // the level curve lives here
registerXpBoostProvider(fn);                                 // implemented by economy (rates, raid/event/twilight/Friday/sponsor/Plus)
```

All grants run in the event transaction, write ledger lines with `ref: GameEvent`, emit
`ctx.hot` values and notices (`economy.levelUp`, `battlepass.levelUp`), and count against the
server's budgets. `profile.level`/`levelProgress` in the foundation `profile` section come
from `levelForScore`.

## 11. Backend layout

```
packages/game-contract/                 @hype/game-contract (single source of truth)
  src/index.ts                          barrel (pre-wired)
  src/common.ts                         SteamId64 (individual, public universe), Uuid, EventId, UnixSeconds, ObjectIdString, Cents, cleanText-compatible string helpers
  src/envelope.ts                       EventEnvelope, BatchRequestShell/Response, EventResult, STATUS, EVENT_CLASSES, LIMITS, error codes
  src/registry.ts                       defineEvent / defineCounterPrefix / defineXpReason / defineSection / defineServerSection
  src/law.ts                            LawFilter schema + parseLegacyLawParameters()
  src/foundation.ts                     session.start/end, player.settings.set, counters.delta, debug.echo; sections profile, settings
  src/domains/<domain>.ts               one stub per domain (pre-wired in index.ts)
  scripts/gen-docs.ts                   → docs/game/API.md (foundation + index) and docs/game/api/<domain>.md
  scripts/gen-sp.ts                     → game/.../include/titan/events/<domain>.inc
apps/server/src/routes/game/
  index.ts                              gameV1Routes (pre-wired: body limit, auth, framework routes, domain routers, admin)
  auth.ts                               requireGameServer (reuses serverFromToken + grace key + suspension), requireHttps, requireCapability
  events.ts snapshot.ts bootstrap.ts aliases.ts admin.ts motd.ts (token mint + exchange rules of §9.5)
  domains/<domain>.ts                   one Hono router per domain (stub)
apps/server/src/services/game/
  core/{registry,batch,apply,errors,tx,install,presence,revs,hot,plausibility,budgets,trust,players,settings,session,rewards,motd,audit}.ts
  core/AUDIT.md                         composed services and their non-ambient writes (§5.3.1)
  testing/sim.ts                        simulated game server (used by every test)
  <domain>/index.ts                     register(): event handlers, counter prefixes, xp reasons, sections, rev watches
  <domain>/jobs.ts                      exported job list (stub, aggregated by jobs/pkg-game.ts)
packages/db/src/models/game.ts          GameEvent, GameEventAttempt, GameInstall, GamePresence, GamePlayerRev, GameRevCursor,
                                        GameRateWindow, GameServerBudget, GamePlayerState, GameLoadoutRoll
packages/db/src/models/game-<domain>.ts per-domain new models (stubs, pre-wired in models/index.ts)
apps/server/src/jobs/pkg-game.ts        aggregates services/game/*/jobs.ts (+ game-presence-sweep, game-event-compact)
```

`routes/index.ts` gets one line, `.route("/game/v1", gameV1Routes)`, and the foundation adds
it. That serves `/api/game/v1/*`. Admin and public sub-routers are mounted **before** the
Bearer middleware: `/api/game/v1/admin/*` (cookie + role) and `/api/game/v1/public/*`
(used only for the MOTD token exchange, implemented by the foundation's `motd.ts`).

### 11.1 Registry API (foundation, `services/game/core/registry.ts`)

```ts
import type { z } from "zod";
export interface EventCtx {
  session: ClientSession; server: { _id: ObjectId; address: string; name: string; trust: Trust };
  install: { installId: string };
  eventId: string; gameEventId: ObjectId; occurredAt: Date; sessionId: string | null;
  steamId: string | null; userId: ObjectId | null; profile: ProfileDoc | null; // ensured for steamId events
  rewards: RewardKernel;                            // §10.5
  touch(steamId: string, ...sections: SectionName[]): void;
  hot(steamId: string, path: string, value: number | string | boolean): void;
  notice(steamId: string | null, kind: string, data: unknown): void;
  afterCommit(fn: () => Promise<void> | void): void;
  audit(fields: Record<string, unknown>): void;     // merged into GameEvent
  reject(code: string, message?: string): never;    // throws GameRejection
  retry(code: string): never;                       // throws GameRetry
}
export function registerEvent<P extends z.ZodTypeAny, R extends z.ZodTypeAny>(
  def: GameEventDef<P, R>,                                          // from @hype/game-contract (has class, immediate, maxLatencyMs)
  handler: (ctx: EventCtx, payload: z.infer<P>) => Promise<z.infer<R>>
): void;
export function registerCounterPrefix(
  prefix: string,
  handler: (ctx: EventCtx, entries: { key: string; parts: string[]; delta: number }[],
            window: { from: Date; to: Date }) => Promise<{ ignored?: string[] }>
): void;
export function registerSnapshotSection(name: SectionName, p: { schema: z.ZodTypeAny; visibility: "public" | "private";
  load(ctx: { steamId: string; userId: ObjectId | null; profile: ProfileDoc | null }): Promise<unknown> }): void;  // must be deterministic
export function registerServerSection(name: string, p: { schema: z.ZodTypeAny;
  load(ctx: { server: GameServerCtx }): Promise<unknown> }): void;
export function registerRevWatch(w: { collection: string; sections: SectionName[]; fields?: string[];
  keyOf(doc: Record<string, unknown>): { steamId?: string; userId?: string } | null }): void;
```

Every handler is registered from `services/game/<domain>/index.ts#register()`. The
foundation's `services/game/index.ts` calls `register()` for every domain (pre-wired) at
import time, before any route is served.

### 11.2 `@hype/game-contract`

`defineEvent({ type, domain, class, immediate, maxLatencyMs, v, payload, result, limits,
retention, description, emitters })` returns a typed def. `defineXpReason({ reason,
capPerMinute, capPerDay })` registers XP reasons. The defs are used by the server
(validation, capabilities and handler typing), the tests (simulator typing) and the doc
generators. Zod v4 (`z.toJSONSchema`) renders the payload and result schemas into
`docs/game/API.md` / `docs/game/api/<domain>.md`. CI runs
`bun run --cwd packages/game-contract docs:check`, which fails when the committed docs drift.
Domains commit only **their** `api/<domain>.md` and `events/<domain>.inc`.

### 11.3 Foundation model and cross-package extensions

These are additive, done once by the foundation, so domains never edit another package's
file:

| Model / file | Change |
|---|---|
| `PlayerQuest` (progression.ts) | `pinned`, `receivedAt`, `completedAt` |
| `ContractRun` (progression.ts) | `status` (`active\|complete\|rewarded\|abandoned\|overdue`), `score`, `acceptedAt`, `completedAt`, `rewardedAt`, `offerId` |
| `ContractTask` (progression.ts) | `lawModuleId`, `filter` (Mixed: normalised LawFilter) |
| `BattlepassProgress` (progression.ts) | `xp` |
| `Challenge` / `Quest` / `Contract` definitions | `filter` (Mixed, normalised `LawFilter`), backfilled by a one-off script from legacy `*_module_parameters` |
| `GameServer` (servers.ts) | `trust`, `capabilities[]`, `budgets`, `devSteamIds[]`, `suspendedAt`, `suspendReason`, `previousApiKeyHash` (`select: false`, partial unique index), `previousKeyExpiresAt` |
| `services/servers/game.ts` | `rotateServerToken` keeps the previous hash for the grace window; `serverFromToken` accepts it and checks `suspendedAt` |
| `Profile` (core.ts) | `gameSettingsUpdatedAt` (Map key → Date), `plusUpdatedAt` (Map), `description`, `steamTradeUrl` (if not already mapped) |
| `routes/core/settings.ts` and the Plus/cosmetics website routes | also write the per-key `updatedAt` maps (LWW, §9.3) |
| `apps/server/src/lib/http.ts` | session `scope` support: scoped sessions get role `user` and pass only the allow-list guard (§9.5) |
| `packages/auth` | Better Auth session additional field `scope` (default null) |
| `packages/db/src/index.ts` (`createDb`) | `mongoose.set("transactionAsyncLocalStorage", true)` |
| `packages/db/src/lib/tx.ts` | `ambientSession()`; `withTransaction` runs inline in it |

`Profile` already has everything else the game needs: `gameSettings.*`, `stats.*`, `score`,
balances, `plusUntil`, `customTitle*`, `trail*`, `maxSlots`, `weekly.*`. Cosmetics that are
not on `Profile` (skins, body colour, respawn effect, lost trails) go to the new
`GameCosmetics` model (presentation-gamemodes), with per-key `updatedAt`.

### 11.4 `ensureGamePlayer` (foundation)

`Profile.userId` is required and the wallet is keyed by `userId`. `session.start` therefore
calls `ensureGamePlayer(steamId64, name)` as a **pre-step before** the event transaction
(§5.3.1):
1. validate the SteamID64 (individual account, public universe, §9.3) and the server's
   `newUsers` budget;
2. find `User` by `steamId`, or by email `<steamId64>@steam.invalid`;
3. otherwise create one with the Better Auth internal adapter (`auth.$context`) and the same
   shape the Steam plugin uses, so a later website sign-in attaches to it via
   `findUserByEmail`. On E11000 (a concurrent create) re-find by email;
4. upsert `Profile` by `steamId` (the `ensureProfile` semantics).

Every steamId-bearing handler receives a non-null `userId`/`profile`.

## 12. Snapshot and server section catalogue

These field names are the **cross-domain contract**. Other plugins read them by path, so a
rename is a breaking change. Revision 2 fixes the path contradictions of revision 1: weekly hours, unread notifications and creator links live in `social` only.

| Section | Owner | Visibility | Key fields |
|---|---|---|---|
| `profile` | foundation | public | `steamId, userId, name, country, score, level, levelProgress, joinedAt, siteRole, description, plus{active, expiresAt}` |
| `settings` | foundation | private | every `Profile.gameSettings` key (camelCase, as in `core.ts`), incl. `autoConvert` |
| `social` | players-chat | public | `unreadNotifications, creator{youtube, twitch}, weeklyHours, discordInvited, contentInstalled, rank{global, national}` (rank cached 10 min server-side) |
| `wallet` | economy | private | `credits` (cents), `gems, luckycoins, tokens` |
| `stats` | economy | public | `kills, assists, deaths, robotKills, robotAssists, robotDeaths, roundsWon, questsCompleted` |
| `inventory` | items | private | `used, maxSlots, byType{…}, consumables{itemRef: count}, perks{spoiler…}, hasSteamTradeUrl` (the URL itself only via `items.tradeLink`) |
| `loadout` | items | public | `preset, slots{<slotKey>: {itemRef, name, quality, function, random}}` (slot keys = `LOADOUT_SLOTS` in contract; random slots read from `GameLoadoutRoll`) |
| `quests` | quests-law | private | `items[{id, questId, description, goal, progress, reward, pinned, filter, hard}], nextDropAt, replaceAvailableAt, lastCompletedAt, milestone` |
| `battlepass` | quests-law | public | `campaign{slug, name, endsAt}, level, xp, xpPerLevel, maxLevel` |
| `challenges` | challenges-contracts | private | `items[{id, challengeId, name, setId, setName, categoryId, goal, progress, pinned, expiresAt, filter}]` |
| `contracts` | challenges-contracts | private | `active{runId, name, author, level, kind:"score"\|"tasks", goal, score, tasks[{id, name, goal, progress, filter}], acceptedAt, deadline, status, rewards[]}` |
| `community` | challenges-contracts | public | `weekId, contribution` |
| `bounty` | casino | private | `openCents` |
| `arcade` | casino | private | `adult, enabled`: the in-game casino gate (`arcade` flag, linked account 18+); include/titan/arcade.inc refuses without it |
| `roles` | server-admin | private | `flags, immunity, group, expiresAt, siteRole` |
| `bans` | server-admin | private | `active{reason, expiresAt, permanent}` or `null` |
| `cheats` | store | private | `items[{key, expiresAt}]` (active personal cheat codes, unix seconds, sorted by key) |
| `cosmetics` | presentation-gamemodes | public | `skins{scout…spy}, bodyColor{r,g,b}, respawnEffect` |
| `plus` | presentation-gamemodes | public | `customTitle, customTitleColor, trailType, trailColor, lostTrails{lFoot,rFoot,lHand,rHand,back,special}, targetHudColor` |
| `dodgeball` | presentation-gamemodes | public | `sr, seasonHigh, topSpeed` (season 2) |

Hot paths (§7.2) that handlers may patch without a rev bump: `profile.score`, `profile.level`,
`profile.levelProgress`, `wallet.*`, `stats.*`, `quests.items.<i>.progress`,
`challenges.items.<i>.progress`, `contracts.active.score`, `contracts.active.tasks.<i>.progress`,
`community.contribution`, `social.weeklyHours`, `bounty.openCents`.

Server sections (bootstrap):

| Section | Owner |
|---|---|
| `api` (tuning), `time` | foundation |
| `boosts` (daily raid, event multipliers, twilight window, playtime reward rates, XP reasons, level curve for display) | economy (level curve from the kernel) |
| `catalog{rev}` | store |
| `cheats{shared{key, expiresAt, name, steamId}, cooldownUntil}` (the server's shared cheat code) | store |
| `law{rev}`, `seasonal` | quests-law / presentation-gamemodes |
| `community` | challenges-contracts |
| `server, version, sponsor, welcome, commands{rev}, content{rev}` | server-admin |
| `dodgeball{worldRecord}` | presentation-gamemodes |

## 13. Event and endpoint catalogue (by domain)

All paths are relative to `/api/game/v1`. "imm" means `TitanEmit_Immediate |
TitanEmit_FailIfOffline` with the default 60 s `maxLatencyMs`. The class of each type (§9.2)
is in brackets where it is not obvious.

- **foundation**
  - events: `session.start {sessionId, …}`, `session.end {sessionId, reason}`,
    `player.settings.set {patch}` (per-key LWW against `gameSettingsUpdatedAt`),
    `counters.delta`, `debug.echo` [debug; dev servers only]
  - endpoints: `GET /ping`, `GET /bootstrap`, `POST /events:batch`,
    `GET /players/:id/snapshot`, `POST /players:revs`, aliases (§8), `/admin/*`,
    `POST /players/:id/motd-token` [sso] and `GET /public/motd/:token` (rules in §9.5;
    exchange → scoped Better Auth session cookie → redirect to an allow-listed relative path)
  - kernel: `rewards.ts` (§10.5)
- **players-chat**
  - events: `players.name`, `players.discordInvited`, `players.contentInstalled`,
    `chat.message` (imm when global), `support.report` (imm), `social.wedding`,
    `social.divorce`, `social.coupleScore` (the weddings plugin's forwards → `Marriage`)
  - counters: `playtime:red|blu|spectator|afk` (weekly hours, `ServerPlaytime`, weekly reward
    claims in the counter handler and in `session.end`)
  - endpoints: `GET /players/:id/rank`, `GET /players/:id/today`,
    `GET /leaderboards/players`, `GET /leaderboards/nations`, `GET /events/upcoming`,
    `GET /chat/messages?after&wait` (long-poll ≤ 20 s; text pre-stripped of color markup),
    `GET /players/random-names`, `GET /stats/online`,
    `GET /players/:id/trade-post` (read only: the player's top open website trade post as short
    phrases for titan-chat's `sm_wts` line; `post: null` when they have none),
    `GET /players/:id/motd-link?redirect=` [sso] (GET wrapper of `POST /players/:id/motd-token`
    for titan-api's read-only HTTP native: same rules, `Cache-Control: no-store`, token auth
    only — the one documented GET that mints a one-time token, see CONVENTIONS → Idempotency)
  - MOTD UI (menus, MOTD pages) on top of the foundation's token endpoints
- **economy**
  - events: `economy.loot {kind: item|gems|xpBadge|xpVial|crumpkin|fragment|faucet, source}`
    [value] (server rolls and grants through the kernel)
  - counters: `xp:<reason>` (base milli-XP; reasons registered with caps), `stat:*`; the
    time-reward handler on `playtime:*` (§6.1)
  - kernel plug-in: `registerXpBoostProvider` (multiplier rules from
    `titan/progression/function.sp:806-900`)
  - endpoints: `GET /economy/boosts`, `GET /economy/summary`, `GET /players/:id/networth`,
    `GET /supply/oddities?map=`
- **items**
  - events: `items.delete` [value], `items.favourite`, `items.sell` (imm) [value],
    `items.equip`, `items.unequip`, `items.unequipAll`, `items.preset.set`,
    `items.loadout.reroll` (re-rolls and persists `GameLoadoutRoll`; titan-items emits it
    once per session on the first load, cached or live, retrying until the session id
    exists), `items.tradeLink` (imm) [sso]. The website rolls a slot it sets to random at
    once and fills random slots without a usable roll after a favourite change (both raise
    the `loadout` rev); `items.favourite` does the same in game.
  - endpoints: `GET /players/:id/inventory?q&type&rarity&kind&itemId&preset&page`,
    `GET /players/:id/inventory/:inventoryId` (private visibility),
    `GET /items/:itemRef` (public item definition, `/preview <id>`)
- **store**
  - events: `store.purchase {itemRef, quantity: 1|5|10, expectedUnitPriceCents?}` (imm),
    `store.cart.add`, `store.use {inventoryId}` (imm; chests, fragments, gifts, EXP packs,
    refund, mystery, expander, Titan+ gift, quest alter → `GameQuestState` through a
    quests-law exported service, cheat codes → `CheatCode` with `sharedCheats?` from
    titan-store: personal codes extend up to 3600 s, one shared code per server then a 600 s
    pause, `SHARED_ACTIVE`, `SHARED_COOLDOWN`, `SHARED_DISABLED`, `CHEAT_CAPPED`; sections
    `cheats`), `store.consume {itemRef, slot}` (imm; removes one unit
    **and grants the consumable's rewards through the kernel**, e.g. stack of chests = 5
    chests, basket of eggs = 3 eggs; `result` lists the grants),
    `store.consume.undelivered {consumeEventId}` (refunds the unit once if the effect could
    not be delivered: same player, within 120 s of the consume's `appliedAt`, idempotent per
    consume) — all [value]
  - endpoints: `GET /catalog?since=` (ETag), `GET /catalog/items/:itemRef` (one item with its
    description, inspect panel)
- **quests-law**
  - events: `quests.pin`, `quests.replace` (imm), `quests.report`,
    `missions.complete {missionKey, objectives[], winners[steamId]}` [value] (server-scoped;
    XP + random item per present winner through the kernel; ≤ 1 per 30 min per server)
  - the quest **drop check** is server-side: it runs in the `quest:` counter handler and on
    `session.start` (idempotent by `GameQuestState.lastDropAt`); there is no
    `quests.dropCheck` event any more
  - counters: `quest:*`, `mission:*`
  - endpoints: `GET /law/modules`, `GET /missions/pool?gamemode=`, `GET /battlepass/:campaign`
  - exported services for other domains: `alterQuest(ctx, userId)` (used by `store.use`)
- **challenges-contracts**
  - events: `challenges.pin`, `challenges.quick.win {challengeKey}` [value] (server pays
    $10–30 through the kernel; capped), `contracts.accept` (imm), `contracts.abandon` (imm),
    `contracts.turnIn` (imm) [value]
  - counters: `challenge:*`, `community:*`, `contract:*`
  - endpoints: `GET /challenges/catalog`, `GET /contracts/offers`, `GET /contracts/offers/:id`
  - jobs: `game-contracts-overdue`, `game-community-fold` (every minute; folds community
    week deltas an interrupted after-commit step left pending)
  - `community:<weekId>`: the event transaction `$inc`s only the player's contribution and
    inserts a `GameCommunityDelta` row; the shared week document is never written by event
    transactions (a fleet of servers would livelock on WriteConflicts). After commit the
    deltas are folded into `CommunityChallengeWeek.progress` in one short transaction
    (coalesced per week and process), which also runs `completeCommunityChallenge`; the
    server section `community` shows progress + pending deltas
- **casino** (all imm, class casino)
  - events: `casino.jackpot.deposit`, `casino.jackpot.draw`,
    `casino.duel.create|accept|cancel {game: coinflip|rps, …}`,
    `casino.towers.start|step|cashout`, `casino.bounty.place`, `casino.bounty.claim`,
    `minigames.target.win {winners[]}`, and the non-imm server-scoped `casino.mapEnd {map}`
    (emitted at `OnMapEnd`): refunds every open jackpot deposit of the round on this server,
    **refunds the stake** of unfinished tower runs (legacy parity with `core.sp:1196,1205`),
    and cancels open duels with refunds
  - towers on disconnect: `session.end` of the runner refunds the stake of an unfinished run
    (same rule as map end)
  - bounty and duel rules: the target/opponent must be present (§5.4); placing and claiming
    count as player-to-player transfers against the server budget (§9.2)
  - endpoints: `GET /bounties/top`, `GET /casino/jackpot/current` (this server's open jackpot
    round, plugin resume)
  - job: `game-casino-expire` (every 5 min): escrow with no settlement 2 h after its last
    event is refunded (crash safety; the normal path is `casino.mapEnd`/`session.end`)
- **server-admin**
  - events: `admin.log`, `admin.ban {targetSteamId, minutes, reason}` and `admin.unban`
    [admin] (rules in §9.3 item 7)
  - endpoints: `GET /server/welcome`, `GET /server/commands`, `GET /server/content`, plus
    heartbeat/rcon/seed/news/version through §8
  - server hop (`titan-hop`): `GET /servers/hop` (every enabled server from the live server
    views with a per-request "you are here" flag, regions and modes online and the advert
    pick, ETag/304) and `GET /players/:steamId64/favorite-servers` (website favourites of a
    present player, private read). The hop list also carries `partners` (one server constant,
    `services/game/server-admin/hop-partners.ts`; today Renown for MvM, whose open server is read
    from Renown's public activity feed, 2 s timeout, cached 30 s), shown at the bottom of the
    menu and under By mode > Mann vs. Machine
  - **Bans:** the website `Ban` (core) is authoritative and enforced in game from the `bans`
    section. SBPP is retired at cutover; until then `titan-admin` mirrors `SBPP_OnBanPlayer`
    into `admin.ban` so both stay in sync.
- **presentation-gamemodes**
  - events: `cosmetics.set`, `plus.set`, `plus.lostTrails.copy`, `dodgeball.kill`,
    `dodgeball.speed`, `mvm.wave {sessionKey, popfile, map, wave, players[stats]}`,
    `mvm.mission.complete` (→ `NovusSession`/`NovusWave`/`NovusMissionCompletion`),
    `seasonal.boss.defeated {boss, participants[]}` [value] (boss XP computed server-side
    through the kernel instead of `Client_AddXP(…, 300.0, sBoss)`)
  - counters used: `xp:pageCollected`, `xp:escaped`, `xp:tribute` (SF2/event glue)
  - endpoints: `GET /dodgeball/records`, `GET /dodgeball/leaderboard`
- **farm** (Titan Farm, `titan-farm`)
  - events: `farm.plant`, `farm.water`, `farm.harvest` (all imm) [value]: the same rules as
    `/api/farm`; the crop leaves the plot in one conditional update, so it pays once
  - endpoints: `GET /players/:steamId64/farm` (the `!farm` menu; private read: the player must
    be present on the calling server)
- **maps** (map database, `titan-maps`)
  - events: `maps.loaded`, `maps.playtime`, `maps.round.end`, `maps.kills`, `maps.objective`
    [progress; only official servers' reports are counted], `maps.rate` (imm) [social],
    `maps.rate.prompt` [settings]
  - endpoints: `GET /maps/rating?map=&steamId=` (may the rating menu open for this player:
    `canRate` once they have `MAP_RATING_MIN_MINUTES` on the map, their stars and prompt
    choice, the map's average and count)

**Cross-domain emitters (allowed):**
- `titan-store` emits `items.equip` (offer to equip after a purchase).
- `titan-chat` and `titan-players` call `TitanAPI_SetSetting`.
- `titan-seasonal` (SF2/event glue) and `titan-minigames` call `TitanEconomy_AwardXP`.
  Quest, mission, contract and boss rewards are server-side.
- `titan-consumables` emits `store.consume` and `store.consume.undelivered` (same domain).
- `titan-admin` emits `admin.ban` for the SBPP mirror (same domain).

Any other cross-domain emission must be added to this list first.

## 14. Testing and CI

### 14.1 Backend (bun test, real MongoDB replica set)

**Simulator** (`apps/server/src/services/game/testing/sim.ts`, foundation):
`createSimServer({ name, trust })` registers a `GameServer` + token and returns an object
with:
- `connect(steamId)`, `disconnect(steamId)`, `mapChange()` (transition semantics of §4.5);
- `emit(type, steamId, payload, { immediate })` and `counter(steamId, key, delta)`;
- `flush(opts)` posts through `createApp().request()`. It reproduces the plugin's outbox
  semantics: install id, seq, per-player chain, ack-delete, per-player backoff, deadlines.
  Options for chaos:
  - `{ duplicate: true }` resends the same batch;
  - `{ dropResponse: true }` applies on the server but "loses" the response, so the next
    flush resends;
  - `{ shuffle: true }` sends events out of seq order across batches;
  - `{ split: n }`, `{ delayMs }`, `{ clockOffset }`;
  - `{ concurrentWith: otherFlush }`;
  - `cloneInstall()` returns a second sim sharing install id and seq state.
- `snapshot(steamId, sections?)` and `revs(steamIds)`.

**Required foundation tests** (`services/game/core/*.test.ts`):
1. Same batch sent twice, sequentially and with `Promise.all` → effects applied **once**,
   second answers `duplicate` with the identical result.
2. Response lost, then retried → exactly-once (wallet balance and ledger count asserted).
3. Same id with a different payload, **or a different steamId/occurredAt** → `rejected
   CONFLICT`.
4. Out-of-order counter batches → final totals equal the sum.
5. **Fault injection:** a handler throws after composing each audited service
   (`addToCart`, `sellItem`, `openChest`, `wallet.*`, …) → no `GameEvent`, **no stray
   documents in any collection**; the retry applies once.
6. **Error adapter:** for each composed service, a business error (`InsufficientFunds`,
   `InventoryError FAVOURITE`, `CommerceError CART_FULL`, …) yields `rejected <code>` on the
   first attempt and does not block the player's next event.
7. Two servers (two tokens) emitting for the same player concurrently → presence moves
   server, wallet stays consistent, and events from the old server after its `session.end`
   + 30 s are rejected `NOT_PRESENT`.
8. Per-player chain: successor before predecessor → `retry GAP`, then applied in order;
   an immediate event pulls its older rows into the same batch; a lost predecessor older
   than 15 min is skipped and audited; a session-less emit gets a lazy `session.start`.
9. Presence: map change keeps one session (no extra `ServerConnect`); sweep-closed session
   is extended by late events after an outage; overlap with another server's session is
   rejected; corroboration cap.
10. Clock: backdated `session.start` (13 days) → `CLOCK_REGRESSION`/bounded accrual; future
    skew → `retry CLOCK_SKEW`, then applied; wall-clock daily accrual cap.
11. Immediate deadline: an imm event received 61 s after `occurredAt` → `expired`, nothing
    charged; `store.consume.undelivered` refunds once.
12. Trust and budgets: community server emitting `casino.*` → `FORBIDDEN_TYPE`; the bounty
    drain scenario (place as V on alt A1, claim as A2) is stopped by the budget and suspends
    the token; `debug.echo` only on dev; dev server rejects non-allow-listed SteamIDs.
13. MOTD: token refused without fresh presence, for `role ≥ mod`, more than once per 30 s,
    and from community servers; a scoped session gets 403 `SCOPE` on admin, wallet,
    market, settings and `/api/auth/*` linking routes.
14. Install identity: re-registered server re-bound → duplicates detected; clone with an
    interleaving older bootId → 409 `BOOT_SUPERSEDED`.
15. Token rotation: old token accepted during the grace window, refused after it.
16. Body limit 413 before parsing; per-event `INVALID_ENVELOPE` without failing the batch;
    rate-limit windows not consumed by retries.
17. Snapshot ETag/304 stable across repeated loads (deterministic loaders), section isolation
    on loader failure (no ETag), private-section visibility, `hot` patches, `players:revs`
    after `touch` and after a change-stream write, and no second rev bump for a game event's
    own writes.
18. Aliases behave like the old routes. The existing `servers.test.ts` must still pass.

**Every domain** ships `services/game/<domain>/*.test.ts` covering:
- each event type (applied, rejected paths, duplicate);
- each counter prefix and XP reason (exactly-once, caps, cap at goal, completion rewards
  granted once under a duplicated or lost-response batch);
- each snapshot section (parses with its contract schema, deterministic);
- every read endpoint.

The contract package tests that every registered type has payload and result schemas,
`class`, `limits` and `retention`, and that doc generation is deterministic.

### 14.2 Plugins

- CI compiles every new plugin (`titan-*.sp` minus the legacy `titan-core.sp` and
  `titan-lib.sp`) with **SourceMod 1.12**. Warnings are errors (`-E`). `scripts/game/compile.sh`
  is shared by CI and local dev; it defaults `SPCOMP` to
  `/opt/sourcemod/addons/sourcemod/scripting/spcomp64`.
- Each plugin must also compile **alone**: CI compiles each file in a clean output dir with
  only `include/` on the path.
- A lint step greps new plugins for forbidden patterns: `SQL_` outside `titan-api`,
  `TitanAPI_Get*` inside `OnGameFrame`/`OnPlayerRunCmd`, `.Data` reads not preceded by a
  `Status` check in `titan-api`, and remote text passed as a format string.
- `bun run game:test` (`scripts/game/titan-api.test.ts`): titan-api's local schema is built
  from its own migrations in real SQLite and every literal SQL statement is prepared against
  it; the statements of the r4 fixes are executed (seq floor, deferred chains, local
  dead-letter rows, outbox health), and the plugin rules of those fixes are pinned on the
  extracted function bodies.
- `bun run game:soak` (`apps/server/scripts/soak/`): fleet soak of the whole pipeline — the
  real API process behind a fault-injecting Mongo proxy, N plugin models
  (`plugin.ts`, mirroring titan-api's lane, breaker, backoff and seq-floor rules) and an
  exact ground truth (stats, quests, challenges, contracts, community, playtime, XP, wallet,
  ledger, GameEvent rows). Faults: `--scenario full` (LB 503, lost/duplicated responses,
  API kill/SIGTERM, slow Mongo, partition, hangs, plugin reboot). `game:soak:ci` is the
  short CI mode (12 servers × 6 players sharing one community week, 2 min, no faults: no
  request may time out and seqFloor must never move a sequence).
- Runtime smoke test (manual, on a dev server): `sm_titanapi_selftest` (includes the handle
  leak check).

### 14.3 Workflow `.github/workflows/game.yml`

The workflow file is the source of truth (this section used to embed a draft
of it). It runs on pushes to `main` and on pull requests touching `game/**`,
`packages/game-contract/**`, the game models, `tx.ts`, the game/servers routes
and services, `lib/http.ts`, the server entry/shutdown/OpenAPI files and
`scripts/game/**` or the soak harness:

- **plugins**: fetches the pinned SourceMod 1.12 build, compiles every plugin
  of `game/plugins.txt` with `scripts/game/compile.sh --each-standalone`
  (warnings are errors), runs `scripts/game/lint.sh` and uploads the `.smx`
  files as the `titan-plugins` artifact.
- **backend**: MongoDB 8 replica set; `bun run game:test`; `packages/game-contract` `check`,
  `docs:check`, `sp:check` and its tests; `bun test --isolate
  src/services/game src/services/servers src/routes/game` from `apps/server` (the authz harness
  included); `apps/server` `check-types`.
- **soak**: MongoDB 8 replica set; `bun run game:soak:ci` (report uploaded as
  `game-soak-report`).

Secrets: none are needed. The workflow sets non-secret values that satisfy
`apps/server/.env.schema`; tests create their own tokens. The main CI
(`ci.yml`) also runs every game suite through `turbo run test`, and its e2e
job crawls `/admin/servers/game-api` and runs `flows/game-api.spec.ts`.

## 15. Implementation plan and domains

### 15.1 Foundation (built first, by one agent; NOT a domain)

1. **Contract.** `packages/game-contract`: envelope (install id, chain, session id, classes),
   registry (events with class/immediacy/deadline, counter prefixes, XP reasons), `law.ts`
   (LawFilter + legacy parser), the `foundation.ts` types, per-domain stubs, doc and
   SourcePawn generators, `docs/game/API.md`.
2. **Models.** `packages/db/src/models/game.ts` (`GameEvent`, `GameEventAttempt`,
   `GameInstall`, `GamePresence`, `GamePlayerRev`, `GameRevCursor`, `GameRateWindow`,
   `GameServerBudget`, `GamePlayerState`, `GameLoadoutRoll`), plus the `game-<domain>.ts`
   stubs and the barrel lines; the §11.3 extensions (including `GameServer` trust fields,
   rotation grace, Profile LWW maps, `transactionAsyncLocalStorage` and `ambientSession()`).
3. **Routes.** `routes/game/**`:
   - `index.ts` (body limit first), `auth.ts`, `events.ts`, `snapshot.ts`, `bootstrap.ts`,
     `aliases.ts`, `admin.ts`, `motd.ts`, plus the domain router stubs;
   - the `routes/index.ts` mount;
   - `requireHttps`, `requireCapability`;
   - the scoped-session support in `lib/http.ts`.
4. **Services.** `services/game/core/**`:
   - batch, apply, error adapter, event transaction, install binding, presence (sessions,
     provisional sweep, corroboration), revs (cluster-time `$max`, field filters), hot
     values, plausibility, budgets and suspension, trust/capabilities, `ensureGamePlayer`,
     settings (LWW), session handlers, **reward kernel**, MOTD token rules, audit;
   - the `testing/sim.ts` simulator;
   - the foundation tests (§14.1) and `AUDIT.md`;
   - `jobs/pkg-game.ts` (`game-presence-sweep`, `game-event-compact`);
   - `services/game/<domain>/{index,jobs}.ts` stubs.
5. **Plugin.** `titan-api.sp` + `titan-api/*.sp` and `include/titan/api.inc`; the frozen
   `include/titan/{law,hud,economy,chat}.inc` (interfaces and the law filter stocks);
   `include/titan/common/*.inc` (ported stocks, §10.1.1); `configs/titan/api.example.cfg`,
   `configs/titan/bootstrap.default.json` and gitignore lines; deletion of the 0-byte
   placeholders; `scripts/game/{compile,lint}.sh`; `.github/workflows/game.yml`.
6. **Tooling.** The one-off backfill script for normalised `filter` on
   Quest/Challenge/ContractTask, and the migration that sets `trust: "official"` on the
   existing official servers.

### 15.2 Rules for parallel domain work

- **Owned files.** A domain owns exactly these (every other file is read-only):
  - `apps/server/src/routes/game/domains/<key>.ts`
  - `apps/server/src/services/game/<key>/**`
  - `packages/game-contract/src/domains/<key>.ts`
  - `packages/db/src/models/game-<key>.ts`
  - `docs/game/api/<key>.md`
  - `game/.../include/titan/events/<key>.inc`
  - its plugins' `scripting/titan-<plugin>.sp` + `scripting/titan-<plugin>/**`
  - its `include/titan/<plugin>.inc` if it exposes extra natives
- **Existing package services** (inventory, commerce, challenges, chat, …) may be
  **imported** but not edited. When a session-aware or slightly different behaviour is
  needed, implement it in `services/game/<key>/`. Existing services compose into the event
  transaction through the ambient session (§5.3.1); any service with a write outside
  Mongoose models must be listed in `core/AUDIT.md` (foundation PR) before use.
- **Other game domains' services** may be imported only through what they export from
  `services/game/<key>/index.ts` (e.g. `alterQuest` from quests-law). All rewards go
  through the foundation's kernel (§10.5); no domain writes `Profile.score`, balances or
  inventory directly.
- **Frozen interfaces.** Snapshot field names (§12), frozen includes (§10.3), common
  includes, event names and classes in §13 are contracts. Changing them requires a
  foundation change, not a domain edit.
- **Testing.** Every domain must pass `bun test apps/server/src/services/game/<key>` and
  compile its plugins standalone before it is merged.

### 15.3 Domains (9)

They are listed in the structured output that accompanies this doc and summarised here:

| key | plugins | backend |
|---|---|---|
| players-chat | titan-players, titan-chat, titan-content | player features, MOTD UI (token rules are foundation), ranks/leaderboards/today, chat + global chat, reports, social, `playtime:*` counters, weekly hours and weekly rewards |
| economy | titan-economy, titan-supply | `xp:<reason>`/`stat` counters, XP boost provider, playtime-derived time rewards, loot, supply and oddity rolls, boosts, wallet/stats sections |
| items | titan-items, titan-effects | inventory/loadout events and reads, persisted random loadout rolls, trade link |
| store | titan-store, titan-consumables | catalog, purchase, cart, item use (unboxing etc.), consume with grants and undelivered refunds |
| quests-law | titan-law, titan-quests, titan-battlepass, titan-missions | quest counters/server-side drops/replace, battle pass section, missions, law module catalog |
| challenges-contracts | titan-challenges, titan-contracts | challenge/community/contract counters, completion rewards, contract lifecycle, overdue job |
| casino | titan-casino, titan-bounty, titan-minigames | escrowed duels, jackpot, towers, bounties, target elimination, map-end/disconnect refunds |
| server-admin | titan-server, titan-admin | roles/bans sections, admin log/ban events, PreAdminCheck gating, SBPP mirror, welcome/commands/content/sponsor/version sections, heartbeat/rcon v1 |
| presentation-gamemodes | titan-hud, titan-plus, titan-cosmetics, titan-mvm, titan-dodgeball, titan-seasonal | cosmetics/plus sections and events, dodgeball Elo, Novus MvM ingestion, seasonal boss rewards |

## 16. Legacy DB access → replacement (all 281 call sites)

Generated from the inventory (`group-0..7.json`). The numbers follow inventory order.
"Owner" is the domain that implements the replacement. Indirect writers (helpers such as
`Client_AddCredits`/`Item_Create`) and behaviours without SQL are mapped in §16.2.

| # | Legacy access (file:line) | Kind | SQL (abridged) | Replacement | Owner |
|---|---|---|---|---|---|
| 1 | `titan/misc/body.sp:45` | write | `UPDATE user SET body_r = %i, body_g = %i, body_b = %i WHERE steamid = '%s' LIMIT 1` | event `cosmetics.set` `{kind:"bodyColor", r,g,b}` → `GameCosmetics.bodyColor`; read back via snapshot section `cosmetics`. | presentation-gamemodes |
| 2 | `titan/misc/respawn.sp:397` | write | `UPDATE user SET respawn = '%s' WHERE steamid = '%s' LIMIT 1` | event `cosmetics.set` `{kind:"respawnEffect", value}` (server validates value against the free/Plus allow-list and Plus status). | presentation-gamemodes |
| 3 | `titan/misc/skin.sp:301` | write | `UPDATE user SET skin_scout = '%s' WHERE steamid = '%s' LIMIT 1` | event `cosmetics.set` `{kind:"skin", class, value}` (class enum validated server-side; unknown class rejected instead of writing scout). | presentation-gamemodes |
| 4 | `titan/misc/skin.sp:308` | write | `UPDATE user SET skin_soldier = '%s' WHERE steamid = '%s' LIMIT 1` | event `cosmetics.set` `{kind:"skin", class, value}` (class enum validated server-side; unknown class rejected instead of writing scout). | presentation-gamemodes |
| 5 | `titan/misc/skin.sp:315` | write | `UPDATE user SET skin_pyro = '%s' WHERE steamid = '%s' LIMIT 1` | event `cosmetics.set` `{kind:"skin", class, value}` (class enum validated server-side; unknown class rejected instead of writing scout). | presentation-gamemodes |
| 6 | `titan/misc/skin.sp:322` | write | `UPDATE user SET skin_demoman = '%s' WHERE steamid = '%s' LIMIT 1` | event `cosmetics.set` `{kind:"skin", class, value}` (class enum validated server-side; unknown class rejected instead of writing scout). | presentation-gamemodes |
| 7 | `titan/misc/skin.sp:329` | write | `UPDATE user SET skin_heavy = '%s' WHERE steamid = '%s' LIMIT 1` | event `cosmetics.set` `{kind:"skin", class, value}` (class enum validated server-side; unknown class rejected instead of writing scout). | presentation-gamemodes |
| 8 | `titan/misc/skin.sp:336` | write | `UPDATE user SET skin_engineer = '%s' WHERE steamid = '%s' LIMIT 1` | event `cosmetics.set` `{kind:"skin", class, value}` (class enum validated server-side; unknown class rejected instead of writing scout). | presentation-gamemodes |
| 9 | `titan/misc/skin.sp:343` | write | `UPDATE user SET skin_medic = '%s' WHERE steamid = '%s' LIMIT 1` | event `cosmetics.set` `{kind:"skin", class, value}` (class enum validated server-side; unknown class rejected instead of writing scout). | presentation-gamemodes |
| 10 | `titan/misc/skin.sp:350` | write | `UPDATE user SET skin_sniper = '%s' WHERE steamid = '%s' LIMIT 1` | event `cosmetics.set` `{kind:"skin", class, value}` (class enum validated server-side; unknown class rejected instead of writing scout). | presentation-gamemodes |
| 11 | `titan/misc/skin.sp:357` | write | `UPDATE user SET skin_spy = '%s' WHERE steamid = '%s' LIMIT 1` | event `cosmetics.set` `{kind:"skin", class, value}` (class enum validated server-side; unknown class rejected instead of writing scout). | presentation-gamemodes |
| 12 | `titan/misc/skin.sp:364` | write | `UPDATE user SET skin_scout = '%s' WHERE steamid = '%s' LIMIT 1` | event `cosmetics.set` `{kind:"skin", class, value}` (class enum validated server-side; unknown class rejected instead of writing scout). | presentation-gamemodes |
| 13 | `titan/misc/pyrovision.sp:29` | write | `(indirect) Settings_Save(iClient,true) -> titan/settings/function.sp:1218 UPDATE user SET thirdperson='%i', p…` | event `player.settings.set` `{patch:{thirdPerson\|pyroVision}}` (foundation settings handler → `Profile.gameSettings`); only changed keys are sent. | foundation |
| 14 | `titan/misc/thirdperson.sp:46` | write | `(indirect) Settings_Save(iClient,true) -> UPDATE user SET thirdperson='%i', pyrovision='%i', ... WHERE steami…` | event `player.settings.set` `{patch:{thirdPerson\|pyroVision}}` (foundation settings handler → `Profile.gameSettings`); only changed keys are sent. | foundation |
| 15 | `titan/misc/thirdperson.sp:67` | write | `(indirect) Settings_Save(iClient,true) -> UPDATE user SET thirdperson='%i', ... WHERE steamid='%s' LIMIT 1` | event `player.settings.set` `{patch:{thirdPerson\|pyroVision}}` (foundation settings handler → `Profile.gameSettings`); only changed keys are sent. | foundation |
| 16 | `titan/item/function/function.sp:17` | write | `UPDATE user SET currency = currency + %.2f WHERE steamid = '%s' LIMIT 1` | **dropped as a primitive**: no client-callable "add credits". Every credit grant is a server-computed effect of a typed event (`items.sell`, `casino.*`, `contracts.turnIn`, level-up via `xp:<reason>` counters in the reward kernel, …) using `wallet.credit(..., {session, ref: GameEvent})`. | foundation |
| 17 | `titan/item/function/function.sp:29` | write | `UPDATE user SET currency = currency - %.2f WHERE steamid = '%s' LIMIT 1` | **dropped as a primitive**: debits happen only inside typed events (`store.purchase`, `casino.*`, `casino.bounty.place`, `contracts.abandon`) via `wallet.debit` with `$gte` guard; INSUFFICIENT_FUNDS → per-event `rejected`. | foundation |
| 18 | `titan/item/function/item.sp:19` | write | `INSERT INTO store_inventory (steamid, item_id, item_quantity) VALUES ('%s', %i, 1) -- executed iItemQuantity …` | **server-side only**: `grantItems(owner, itemId, qty, session)` inside the handler of the causing event (loot pickup, unbox, reward, purchase). Plugins never grant items. | foundation |
| 19 | `titan/item/function/credit.sp:33` | read | `SELECT SUM(S.item_price) FROM store_items S, store_inventory I WHERE S.item_id = I.item_id AND steamid = '%s'` | `GET /api/game/v1/players/:steamId64/networth` (cached 60 s server-side). | economy |
| 20 | `titan/item/function/credit.sp:69` | read | `SELECT (SELECT SUM(S.item_price) FROM store_items S, store_inventory I WHERE S.item_id = I.item_id) AS items,…` | `GET /api/game/v1/economy/summary` (cached 5 min; replaces two full-table scans). | economy |
| 21 | `titan/item/function/weekly.sp:28` | read | `SELECT SUM(sessiontime) FROM disconnect WHERE steamid = '%s' AND UNIX_TIMESTAMP(NOW()) - date <= 604800 LIMIT…` | **server-side**: weekly playtime computed from `session.end` sessions and `playtime:*` counters; the weekly reward check runs in the `playtime` counter handler and in `session.end` (no `playtime.tick` event). Snapshot `social.weeklyHours`. | players-chat |
| 22 | `titan/item/function/weekly.sp:62` | write | `UPDATE user SET weekly_5h = 1 WHERE steamid = '%s' LIMIT 1` | **server-side**: idempotent claim `Profile.weekly.h5\|h15\|h30` + `grantItems` in one transaction (reset by existing `reset-weekly-rewards` job). | players-chat |
| 23 | `titan/item/function/weekly.sp:77` | write | `UPDATE user SET weekly_15h = 1 WHERE steamid = '%s' LIMIT 1` | **server-side**: idempotent claim `Profile.weekly.h5\|h15\|h30` + `grantItems` in one transaction (reset by existing `reset-weekly-rewards` job). | players-chat |
| 24 | `titan/item/function/weekly.sp:93` | write | `UPDATE user SET weekly_30h = 1 WHERE steamid = '%s' LIMIT 1` | **server-side**: idempotent claim `Profile.weekly.h5\|h15\|h30` + `grantItems` in one transaction (reset by existing `reset-weekly-rewards` job). | players-chat |
| 25 | `titan/item/function/preview.sp:34` | read | `SELECT item_quality, item_name, item_type, item_function FROM store_items WHERE item_id = '%i'` | local SQLite catalog cache (`catalog` table, synced by `titan-store` from `GET /api/game/v1/catalog` with ETag/`since`). | store |
| 26 | `titan/item/function/schema.sp:19` | read | `SELECT * FROM loadout_id` | **dropped (dead code)**: slot schema is static in `@hype/game-contract` (`LOADOUT_SLOTS`) and shipped in snapshot `loadout`. | items |
| 27 | `titan/item/battlepass/battlepass.sp:14` | read | `SELECT id, start, end FROM campaign WHERE enabled > 0` | **dropped (dead menu)**; replaced by `GET /api/game/v1/battlepass/:campaign` (reward track) + snapshot `battlepass`. | quests-law |
| 28 | `titan/item/battlepass/battlepass.sp:102` | read | `SELECT level, item_quality, item_name FROM battlepass B, store_items I WHERE B.item_id = I.item_id AND campai…` | **dropped (dead menu)**; replaced by `GET /api/game/v1/battlepass/:campaign` (reward track) + snapshot `battlepass`. | quests-law |
| 29 | `titan/item/battlepass/function.sp:19` | write | `INSERT INTO battlepass_level (steamid, campaign_id) VALUES ('%s', %i)` | **dropped (dead)**: battle pass purchase is web-only (commerce); progress doc is created lazily server-side. | quests-law |
| 30 | `titan/item/battlepass/function.sp:22` | write | `INSERT INTO battlepass_xp (steamid, campaign_id) VALUES ('%s', %i)` | **dropped (dead)**: battle pass purchase is web-only (commerce); progress doc is created lazily server-side. | quests-law |
| 31 | `titan/item/battlepass/function.sp:39` | read | `SELECT xp, level FROM battlepass_level, battlepass_XP WHERE battlepass_level.steamid = battlepass_xp.steamid …` | snapshot section `battlepass` (`BattlepassProgress`). | quests-law |
| 32 | `titan/item/battlepass/function.sp:74` | write | `UPDATE battlepass_xp SET xp = xp + %i WHERE steamid = '%s' AND campaign_id = %i LIMIT 1` | **server-side**: battle-pass XP is a reward effect computed by the quest/challenge/contract completion handlers (`awardBattlepassXp(session)`), never sent by the plugin. | quests-law |
| 33 | `titan/item/battlepass/function.sp:97` | write | `UPDATE battlepass_xp SET xp = xp - %i WHERE steamid = '%s' AND campaign_id = %i LIMIT 1` | **server-side**: level-up loop + reward grants inside `awardBattlepassXp` transaction; notice `battlepass.levelUp` returned to the plugin for display. | quests-law |
| 34 | `titan/item/battlepass/function.sp:100` | write | `UPDATE battlepass_level SET level = level + 1 WHERE steamid = '%s' AND campaign_id = %i LIMIT 1` | **server-side**: level-up loop + reward grants inside `awardBattlepassXp` transaction; notice `battlepass.levelUp` returned to the plugin for display. | quests-law |
| 35 | `titan/item/battlepass/function.sp:103` | read | `SELECT store_items.item_id, item_quality, item_name FROM battlepass, store_items WHERE battlepass.item_id = s…` | **server-side**: level-up loop + reward grants inside `awardBattlepassXp` transaction; notice `battlepass.levelUp` returned to the plugin for display. | quests-law |
| 36 | `titan/item/inventory/inventory.sp:24` | read | `SELECT I.id, SUM(item_quantity), S.item_quality, S.item_name, I.favourite, (SELECT COUNT(*) FROM store_loadou…` | snapshot `inventory` (summary) + `GET /api/game/v1/players/:steamId64/inventory?preset=&page=` (paged, includes `equipped`); page cached in SQLite per player. | items |
| 37 | `titan/item/inventory/chest.sp:19` | read | `SELECT I.id, sum(item_quantity), S.item_quality, S.item_name, I.favourite FROM store_inventory I, store_items…` | `GET /api/game/v1/players/:steamId64/inventory?kind=chest`. | items |
| 38 | `titan/item/inventory/delete.sp:20` | write | `DELETE FROM store_inventory WHERE id = %i AND steamid = '%s'` | event `items.delete` `{inventoryId}` (server: ownership + favourite guard). | items |
| 39 | `titan/item/inventory/favourite.sp:17` | write | `UPDATE store_inventory SET favourite = %i WHERE id = %i AND steamid = '%s' LIMIT 1` | event `items.favourite` `{inventoryId, favourite}`. | items |
| 40 | `titan/item/inventory/search.sp:41` | read | `SELECT I.id, SUM(item_quantity), S.item_quality, S.item_name, I.favourite, (SELECT COUNT(*) FROM store_loadou…` | `GET /api/game/v1/players/:steamId64/inventory?q=` (server escapes regex; fixes SQLi). | items |
| 41 | `titan/item/inventory/filter.sp:209` | read | `SELECT I.id, SUM(item_quantity), S.item_quality, S.item_name, I.favourite, (SELECT COUNT(*) FROM store_loadou…` | `GET /api/game/v1/players/:steamId64/inventory?type=\|rarity=`. | items |
| 42 | `titan/item/inventory/filter.sp:395` | read | `SELECT I.id, SUM(item_quantity), S.item_quality, S.item_name, I.favourite, (SELECT COUNT(*) FROM store_loadou…` | `GET /api/game/v1/players/:steamId64/inventory?type=\|rarity=`. | items |
| 43 | `titan/item/inventory/inspect.sp:21` | read | `SELECT id FROM store_inventory WHERE item_id = %i AND steamid = '%s' LIMIT 1` | resolved from the cached inventory page (local); fallback `GET …/inventory?itemId=`. | items |
| 44 | `titan/item/inventory/inspect.sp:27` | read | `SELECT S.item_id, S.item_quality, S.item_name, S.item_desc, S.item_price, S.item_type, S.item_function, I.fav…` | `GET /api/game/v1/players/:steamId64/inventory/:inventoryId` (item def joined) — cached per player in SQLite. | items |
| 45 | `titan/item/inventory/sell.sp:20` | read | `SELECT COUNT(*) FROM store_inventory WHERE id = %i AND steamid = '%s'` | **dropped**: ownership is checked server-side inside `items.sell` (removes the check-then-act dupe race). | items |
| 46 | `titan/item/inventory/sell.sp:56` | write | `DELETE FROM store_inventory WHERE id = %i AND steamid = '%s' LIMIT 1` | event `items.sell` `{inventoryId}` (server computes 60% of catalog price, deletes + credits in one transaction; never trusts a client price). | items |
| 47 | `titan/item/inventory/sell.sp:85` | read | `SELECT S.item_id, S.item_quality, S.item_name, S.item_desc, S.item_price, S.item_type, S.item_function, I.fav…` | local catalog cache + cached inventory page. | items |
| 48 | `titan/item/inventory/equip.sp:18` | read | `SELECT item_quantity FROM store_inventory WHERE id = %i AND steamid = '%s'` | **dropped**: ownership checked server-side in `items.equip`. | items |
| 49 | `titan/item/inventory/equip.sp:21` | read | `SELECT item_quantity FROM store_inventory WHERE item_quantity = 1 LIMIT 1` | **dropped**: ownership checked server-side in `items.equip`. | items |
| 50 | `titan/item/inventory/equip.sp:47` | write | `DELETE FROM store_loadout WHERE loadoutid = %i AND preset = %i AND steamid = '%s'` | event `items.equip` `{inventoryId\|random:true, preset, slot?}` (server resolves default slot from item def; one upsert on `LoadoutSlot`). | items |
| 51 | `titan/item/inventory/equip.sp:50` | write | `INSERT INTO store_loadout (steamid, preset, loadoutid, item_id) VALUES ('%s', %i, %i, %i)` | event `items.equip` `{inventoryId\|random:true, preset, slot?}` (server resolves default slot from item def; one upsert on `LoadoutSlot`). | items |
| 52 | `titan/item/inventory/equip.sp:56` | write | `DELETE FROM store_loadout WHERE loadoutid = (SELECT loadoutid FROM store_items WHERE item_id = %i) AND preset…` | event `items.equip` `{inventoryId\|random:true, preset, slot?}` (server resolves default slot from item def; one upsert on `LoadoutSlot`). | items |
| 53 | `titan/item/inventory/equip.sp:59` | write | `INSERT INTO store_loadout (steamid, preset, loadoutid, item_id) VALUES ('%s', %i, (SELECT loadoutid FROM stor…` | event `items.equip` `{inventoryId\|random:true, preset, slot?}` (server resolves default slot from item def; one upsert on `LoadoutSlot`). | items |
| 54 | `titan/item/inventory/unequip.sp:20` | write | `DELETE FROM store_loadout WHERE loadoutid = %i AND preset = %i AND steamid = '%s' LIMIT 1` | event `items.unequip` `{preset, slot}`. | items |
| 55 | `titan/item/inventory/unequip.sp:26` | write | `DELETE FROM store_loadout WHERE loadoutid = (SELECT loadoutid FROM store_items WHERE item_id = %i) AND preset…` | event `items.unequip` `{preset, slot}`. | items |
| 56 | `titan/item/inventory/unequip.sp:281` | write | `DELETE FROM store_loadout WHERE steamid = '%s' AND preset = '%i'` | event `items.unequipAll` `{preset}`. | items |
| 57 | `titan/item/loadout/function.sp:49` | read | `SELECT I.loadoutid, S.item_function, S.item_id, S.item_quality, S.item_name FROM store_items S, store_loadout…` | snapshot section `loadout` (active preset resolved to item defs incl. `function`). | items |
| 58 | `titan/item/loadout/function.sp:52` | read | `SELECT (SELECT COUNT(*) FROM store_inventory WHERE item_id = 142 AND steamid = '%s')` | snapshot `inventory.perks.spoiler` (server computes owned perk flags; no hardcoded id in plugin). | items |
| 59 | `titan/item/loadout/function.sp:203` | read | `SELECT loadoutid FROM store_loadout WHERE steamid = '%s' AND preset = '%i' AND item_id = 0` | **server-side**: random-from-favourites slots are rolled with `@hype/db/lib/fair` and **persisted** in `GameLoadoutRoll`, so snapshot `loadout` is deterministic (stable ETag); re-rolled only by event `items.loadout.reroll` `{}` or on `session.start`. | items |
| 60 | `titan/item/loadout/function.sp:223` | read | `SELECT L.id, S.item_id, item_name, item_quality, item_function FROM store_items S, store_inventory I, loadout…` | **server-side**: random-from-favourites slots are rolled with `@hype/db/lib/fair` and **persisted** in `GameLoadoutRoll`, so snapshot `loadout` is deterministic (stable ETag); re-rolled only by event `items.loadout.reroll` `{}` or on `session.start`. | items |
| 61 | `titan/item/loadout/function.sp:462` | write | `UPDATE user SET loadout_preset = '%i' WHERE steamid = '%s' LIMIT 1` | event `items.preset.set` `{preset}` (→ `Profile.gameSettings.loadoutPreset`). | items |
| 62 | `titan/item/shop/cart.sp:23` | write | `INSERT INTO cart (steamid, item_id, date) VALUES ('%s', %i, UNIX_TIMESTAMP(NOW()))` | event `store.cart.add` `{itemRef}` (reuses commerce `addToCart`). | store |
| 63 | `titan/item/shop/inspect.sp:21` | read | `SELECT item_quality, item_name, item_desc, item_price, sale, item_type, item_function FROM store_items WHERE …` | local SQLite catalog cache. | store |
| 64 | `titan/item/shop/purchase.sp:19` | read | `SELECT currency FROM user WHERE steamid = '%s'` | **dropped**: balance is checked atomically by `wallet.debit` inside `store.purchase`. | store |
| 65 | `titan/item/shop/purchase.sp:44` | write | `UPDATE store_items SET sold = sold + %i WHERE item_id = %i LIMIT 1` | **server-side** in the `store.purchase` handler (same transaction). | store |
| 66 | `titan/item/shop/search.sp:40` | read | `SELECT item_id, item_quality, item_name, item_price, sale FROM store_items WHERE item_price != 0 AND item_fun…` | local SQLite catalog cache (bound parameters, no string-built SQL) synced from `GET /api/game/v1/catalog` (includes sale, sold rank, category, newest). | store |
| 67 | `titan/item/shop/shop.sp:83` | read | `SELECT item_id, item_quality, item_name, item_price, sale FROM store_items WHERE item_price != 0 AND item_fun…` | local SQLite catalog cache (bound parameters, no string-built SQL) synced from `GET /api/game/v1/catalog` (includes sale, sold rank, category, newest). | store |
| 68 | `titan/item/shop/shop.sp:155` | read | `SELECT item_id, item_quality, item_name, item_price, sale FROM store_items WHERE item_price != 0 AND item_fun…` | local SQLite catalog cache (bound parameters, no string-built SQL) synced from `GET /api/game/v1/catalog` (includes sale, sold rank, category, newest). | store |
| 69 | `titan/item/shop/shop.sp:221` | read | `SELECT item_id, item_quality, item_name, item_price, sale FROM store_items WHERE item_price != 0 AND item_fun…` | local SQLite catalog cache (bound parameters, no string-built SQL) synced from `GET /api/game/v1/catalog` (includes sale, sold rank, category, newest). | store |
| 70 | `titan/item/shop/shop.sp:360` | read | `SELECT item_id, item_quality, item_name, item_price, sale FROM store_items WHERE item_price != 0 [AND item_fu…` | local SQLite catalog cache (bound parameters, no string-built SQL) synced from `GET /api/game/v1/catalog` (includes sale, sold rank, category, newest). | store |
| 71 | `titan/item/trade.sp:235` | write | `UPDATE user SET secretkey = '%s' WHERE steamid = '%s' LIMIT 1` | event `items.tradeLink` `{partnerSteamId}` (imm; class `sso`: official servers only, presence required) → result `{url}` shown only to the requesting player; secret generated/rotated server-side with market `getOrCreateSecret` (fixes wrong-row write). | items |
| 72 | `titan/item/type/consumable.sp:293` | read | `SELECT I.item_id, SUM(I.item_quantity), S.item_quality, S.item_name, S.item_function FROM store_inventory I, …` | local check against snapshot `inventory.consumables` counts; authoritative check in `store.consume`. | store |
| 73 | `titan/item/type/consumable.sp:458` | write | `DELETE FROM store_inventory WHERE item_id = %i AND steamid = '%s' LIMIT 1` | event `store.consume` `{itemRef, slot}` (immediate; server removes one unit atomically; `rejected NOT_OWNED` cancels the effect). | store |
| 74 | `titan/item/type/consumable.sp:484` | write | `DELETE FROM store_loadout WHERE loadoutid = <1\|17\|25\|26\|27\|28\|29\|30> AND preset = %i AND steamid = '%s' (8 va…` | **server-side**: auto-unequip when the last unit is consumed (inside `store.consume`), honours `gameSettings.reloadConsumable`. | store |
| 75 | `titan/item/type/misc.sp:17` | read | `SELECT SUM(item_quantity) FROM store_inventory WHERE item_id = %i AND steamid = '%s'` | **dropped**: ownership check inside `store.use`. | store |
| 76 | `titan/item/type/misc.sp:80` | write | `DELETE FROM store_inventory WHERE item_id = %i AND steamid = '%s' LIMIT 1` | event `store.use` `{inventoryId}` (immediate; server consumes the unit and applies the item effect; 5 s per-player cooldown server-side). | store |
| 77 | `titan/item/type/misc/backpackexpander.sp:19` | write | `UPDATE user SET maxslots = maxslots + 100 WHERE steamid = '%s' LIMIT 1` | **server-side** effect of `store.use` (`Profile.maxSlots += 100\|200` by rarity). | store |
| 78 | `titan/item/type/misc/backpackexpander.sp:25` | write | `UPDATE user SET maxslots = maxslots + 200 WHERE steamid = '%s' LIMIT 1` | **server-side** effect of `store.use` (`Profile.maxSlots += 100\|200` by rarity). | store |
| 79 | `titan/item/type/misc/gift.sp:19` | read | `SELECT expire, UNIX_TIMESTAMP(NOW()) FROM role WHERE steamid = '%s'` | **server-side** effect of `store.use` (credit gift → `wallet.credit`; Titan+ gift → commerce `extendPlus(31 d)`); roles refresh via snapshot rev bump instead of `sm_reloadadmins`. | store |
| 80 | `titan/item/type/misc/gift.sp:60` | write | `INSERT INTO role (steamid, nickname, flags, expire) VALUES ('%s', '<escaped name>', 'rt:2', UNIX_TIMESTAMP(NO…` | **server-side** effect of `store.use` (credit gift → `wallet.credit`; Titan+ gift → commerce `extendPlus(31 d)`); roles refresh via snapshot rev bump instead of `sm_reloadadmins`. | store |
| 81 | `titan/item/type/misc/gift.sp:78` | write | `UPDATE role SET expire = 0 \| expire = UNIX_TIMESTAMP(NOW()) + 2678400 \| expire = expire + 2678400 WHERE steam…` | **server-side** effect of `store.use` (credit gift → `wallet.credit`; Titan+ gift → commerce `extendPlus(31 d)`); roles refresh via snapshot rev bump instead of `sm_reloadadmins`. | store |
| 82 | `titan/item/type/misc/chest/chest.sp:51` | read | `SELECT item_id, item_quality, item_name, item_type FROM store_items WHERE item_price NOT LIKE 0 AND item_qual…` | **server-side** effect of `store.use` → inventory `openChest` (fair RNG, 3% upgrade); result `{items}` drives the 3-step reveal animation. | store |
| 83 | `titan/item/type/misc/chest/summer2017.sp:54` | read | `SELECT item_id, item_quality, item_name, item_type FROM store_items WHERE item_id BETWEEN 1598 AND 1757 AND <…` | **server-side** effect of `store.use`: seasonal pools become data (`GameChestPool` keyed by chest item) instead of hardcoded id ranges; fair RNG. | store |
| 84 | `titan/item/type/misc/chest/breakthesafe2017.sp:50` | read | `SELECT ... FROM store_items WHERE item_id BETWEEN 1853 AND 2034 AND <exclusions> ORDER BY RAND() LIMIT 1` | **server-side** effect of `store.use`: seasonal pools become data (`GameChestPool` keyed by chest item) instead of hardcoded id ranges; fair RNG. | store |
| 85 | `titan/item/type/misc/chest/halloween2017.sp:50` | read | `SELECT ... FROM store_items WHERE item_id NOT LIKE 2080 AND item_id BETWEEN 2069 AND 2294 AND <exclusions> OR…` | **server-side** effect of `store.use`: seasonal pools become data (`GameChestPool` keyed by chest item) instead of hardcoded id ranges; fair RNG. | store |
| 86 | `titan/item/type/misc/chest/winter2017.sp:50` | read | `SELECT ... FROM store_items WHERE (item_id LIKE 2500 OR item_id BETWEEN 2332 AND 2375 OR item_id BETWEEN 2306…` | **server-side** effect of `store.use`: seasonal pools become data (`GameChestPool` keyed by chest item) instead of hardcoded id ranges; fair RNG. | store |
| 87 | `titan/item/type/misc/chest/winter2017.sp:92` | read | `SELECT ... FROM store_items WHERE (item_id BETWEEN 2461 AND 2499 OR item_id BETWEEN 2376 AND 2499 OR item_id …` | **server-side** effect of `store.use`: seasonal pools become data (`GameChestPool` keyed by chest item) instead of hardcoded id ranges; fair RNG. | store |
| 88 | `titan/item/type/misc/chest/mystery2018.sp:52` | read | `SELECT ... FROM store_items WHERE (item_id BETWEEN 2841 AND 3192) AND <exclusions> ORDER BY RAND() LIMIT 1` | **server-side** effect of `store.use`: seasonal pools become data (`GameChestPool` keyed by chest item) instead of hardcoded id ranges; fair RNG. | store |
| 89 | `titan/item/type/misc/chest/winter2018.sp:50` | read | `SELECT ... FROM store_items WHERE (item_id BETWEEN 3227 AND 3378) AND <exclusions> ORDER BY RAND() LIMIT 1` | **server-side** effect of `store.use`: seasonal pools become data (`GameChestPool` keyed by chest item) instead of hardcoded id ranges; fair RNG. | store |
| 90 | `titan/item/type/misc/chest/winter2018.sp:92` | read | `SELECT ... FROM store_items WHERE (item_id BETWEEN 3478 AND 3598) AND <exclusions> ORDER BY RAND() LIMIT 1` | **server-side** effect of `store.use`: seasonal pools become data (`GameChestPool` keyed by chest item) instead of hardcoded id ranges; fair RNG. | store |
| 91 | `titan/item/type/misc/fragment/supplydrop.sp:80` | read | `SELECT item_id, item_quality, item_name, item_type FROM store_items WHERE item_type = 'Consumable' AND <exclu…` | **server-side** effect of `store.use` (weighted rarity table in `@hype/game-contract` constants; `pickWeighted` with fair RNG). | store |
| 92 | `titan/item/type/misc/fragment/supplydrop.sp:86` | read | `SELECT ... FROM store_items WHERE (item_id BETWEEN 3379 AND 3472) AND <exclusions> ORDER BY RAND() LIMIT 1 (l…` | **server-side** effect of `store.use` (weighted rarity table in `@hype/game-contract` constants; `pickWeighted` with fair RNG). | store |
| 93 | `titan/item/type/misc/fragment/supplydrop.sp:104` | read | `SELECT item_id, item_quality, item_name, item_type FROM store_items WHERE item_type = 'Trading Card' AND item…` | **server-side** effect of `store.use` (weighted rarity table in `@hype/game-contract` constants; `pickWeighted` with fair RNG). | store |
| 94 | `titan/item/type/misc/fragment/supplychest.sp:80` | read | `SELECT ... FROM store_items WHERE item_type = 'Consumable' AND <exclusions> AND item_quality = '<weighted rar…` | **server-side** effect of `store.use` (weighted rarity table in `@hype/game-contract` constants; `pickWeighted` with fair RNG). | store |
| 95 | `titan/item/type/misc/fragment/supplychest.sp:98` | read | `SELECT ... FROM store_items WHERE item_type = 'Trading Card' AND item_quality = '<rarity>' ORDER BY RAND() LI…` | **server-side** effect of `store.use` (weighted rarity table in `@hype/game-contract` constants; `pickWeighted` with fair RNG). | store |
| 96 | `titan/item/type/consumable/questalter.sp:17` | write | `UPDATE user SET quest_lastreplace = 0 WHERE steamid = '%s' LIMIT 1` | **server-side** effect of `store.use` (quest replace cooldown reset on `GameQuestState`). | store |
| 97 | `titan/database.sp:25` | connect | `SQL_Connect("titan", persistent=true) [databases.cfg section 'titan']` | **dropped**: no MySQL. `titan-api` opens the local SQLite `titan_local` (DBI sqlite) once per plugin load; every remote access goes through the Game API. | foundation |
| 98 | `titan/database.sp:51` | write | `SET NAMES "UTF8" (+ SQL_SetCharset(g_hDB,'utf8') at :52)` | **dropped**: SQLite is UTF-8; JSON over HTTPS is UTF-8 (fixes utf8 vs utf8mb4 mangling). | foundation |
| 99 | `titan/database.sp:85` | write | `UPDATE rcon SET issued = '1', response = '<ServerCommandEx output>' WHERE id = '<id>' LIMIT 1` | **dropped (dead code)**: live path is `GET /api/game/v1/rcon` + `POST /api/game/v1/rcon/:id` (see titan/rcon.sp rows). | server-admin |
| 100 | `core.sp:1025` | read | `SELECT MAX(id) FROM chat` | `GET /api/game/v1/chat/messages?after=<cursor>` returns `nextCursor`; cursor persisted in SQLite `kv`. | players-chat |
| 101 | `core.sp:1035` | read | `SELECT speed_db_s2 FROM user ORDER BY speed_db_s2 DESC LIMIT 0,1` | server section `dodgeball` in `GET /api/game/v1/bootstrap` (world-record speed), refreshed via `GET /api/game/v1/dodgeball/records`. | presentation-gamemodes |
| 102 | `core.sp:1038` | read | `SELECT gamemode FROM dailyraid` | server section `boosts` in bootstrap (`currentRaid()` + event boosts + XP/gem multipliers config) — `GET /api/game/v1/economy/boosts`. | economy |
| 103 | `core.sp:1422` | read | `SELECT score FROM user WHERE steamid = '<steam3>'` | event `session.start` (foundation; ensures User+Profile) then `GET /api/game/v1/players/:steamId64/snapshot`. | foundation |
| 104 | `titan/query.sp:46` | write | `INSERT INTO user (steamid, name, country, ip, joined) VALUES ('<steam3>', '<escaped name>', '<geoip country>'…` | **server-side** `ensureGamePlayer(steamId64, name)` as a pre-step of the `session.start` handler (SteamID64 validated, counted against the server's `newUsers` budget; creates Better Auth user `<id>@steam.invalid` + Profile idempotently; the Steam sign-in later attaches to it). | foundation |
| 105 | `titan/query.sp:55` | write | `UPDATE user SET name = '<escaped>', country = '<country>', ip = '<ip>' WHERE steamid = '<steam3>' LIMIT 1` | event `session.start` payload `{name, country (GeoIP), ip}` → Profile.name/country/lastIp. | foundation |
| 106 | `titan/query.sp:58` | read | `SELECT U.id, avatar, UNIX_TIMESTAMP(NOW())-avatar_lastfetched, youtube_id, twitch_id, teamworktf_fetched, cur…` | snapshot (`profile`, `wallet`, `stats`, `settings`, `loadout`, `quests`, `challenges`, `contracts`, … sections); cached in SQLite for degraded mode. | foundation |
| 107 | `titan/query.sp:175` | write | `UPDATE user SET discord_invited = UNIX_TIMESTAMP(NOW()) WHERE steamid = '<steam3>'` | event `players.discordInvited` `{}` (idempotent flag on `GamePlayerState`). | players-chat |
| 108 | `titan/query.sp:210` | write | `UPDATE user SET status = '<hostname>', serverip = '<ip:port>', lastplayed = '<hostname>' WHERE steamid = '<st…` | event `session.start` (presence `Profile.status/serverIp/lastPlayedAt` + `GamePresence`). | foundation |
| 109 | `titan/query.sp:216` | write | `INSERT INTO connect (steamid, server, ip, map, date) VALUES ('<steam3>', '<hostname>', '<server ip>', '<map>'…` | event `session.start` → `ServerConnect` row (reuses servers `recordConnect`). | foundation |
| 110 | `core.sp:1571` | write | `UPDATE user SET status = UNIX_TIMESTAMP(NOW()) WHERE steamid = '<steam3>' LIMIT 1` | event `session.end` `{reason, sessionSeconds}` → presence cleared, `ServerDisconnect` row (reuses `recordDisconnect`). | foundation |
| 111 | `titan/help.sp:624` | write | `UPDATE user SET autoconvert = 1\|0 WHERE steamid = '<steam3>' LIMIT 1 (two branches :624/:630, executed at :63…` | event `player.settings.set` `{patch:{autoConvert}}`. | foundation |
| 112 | `titan/report.sp:84` | write | `INSERT INTO support_ticket (steamid, date, category, subject, message) VALUES ('<steam3>', <GetTimeSGT()>, '<…` | event `support.report` `{category, message, map, wave}` (immediate) → server creates `SupportTicket` + `SupportReport` in one transaction, returns `{ticketId, url}`; text sanitised with `cleanText` (fixes SQLi). | players-chat |
| 113 | `titan/report.sp:102` | read | `SELECT MAX(id) FROM support_ticket WHERE steamid = '<steam3>'` | event `support.report` `{category, message, map, wave}` (immediate) → server creates `SupportTicket` + `SupportReport` in one transaction, returns `{ticketId, url}`; text sanitised with `cleanText` (fixes SQLi). | players-chat |
| 114 | `titan/report.sp:122` | write | `INSERT INTO report (steamid, type, ticket, date) VALUES ('<steam3>', '<category> (<map> [Wave n] @ <ip:port>)…` | event `support.report` `{category, message, map, wave}` (immediate) → server creates `SupportTicket` + `SupportReport` in one transaction, returns `{ticketId, url}`; text sanitised with `cleanText` (fixes SQLi). | players-chat |
| 115 | `titan/welcome.sp:16` | read | `SELECT message FROM welcome WHERE gamemode = '<sm_servertype cvar>'` | server section `welcome` (by `sm_servertype`) via `GET /api/game/v1/server/welcome?gamemode=` (new `GameWelcome` model; legacy table missing from schema.json). | server-admin |
| 116 | `titan/loot/item.sp:256` | read | `SELECT item_id, item_quality, item_name, item_type FROM store_items WHERE item_price NOT LIKE 0 AND item_qual…` | event `economy.loot` `{kind:"item", source:"drop"\|"timer"}` → server rolls the reward with fair RNG + per-player hourly cap and grants it; result `{item}` for the announcement. | economy |
| 117 | `titan/loot/item.sp:262` | read | `SELECT item_id, item_quality, item_name, item_type FROM store_items WHERE (item_type = 'Consumable' OR item_t…` | event `economy.loot` `{kind:"item", source:"drop"\|"timer"}` → server rolls the reward with fair RNG + per-player hourly cap and grants it; result `{item}` for the announcement. | economy |
| 118 | `titan/item/function/item.sp (called from titan/loot/item.sp:280, titan/loot/fragment.sp:137, titan/loot/supply/chest.sp:340):19` | write | `INSERT INTO store_inventory (steamid, item_id, item_quantity) VALUES ('<steam3>', <item_id>, 1) -- executed i…` | **server-side only**: `grantItems(owner, itemId, qty, session)` inside the handler of the causing event (loot pickup, unbox, reward, purchase). Plugins never grant items. | foundation |
| 119 | `titan/currency/gem.sp (called from titan/loot/gem.sp:210):30` | read | `SELECT expire FROM role WHERE steamid = '<steam2>'` | **dropped**: Plus status comes from snapshot `profile.plus`; the Plus bonus and `autoConvert` are applied server-side by the reward kernel when crediting `economy.loot {kind:"gems"}`. | economy |
| 120 | `titan/contract/contracker_overview.sp:24` | read | `SELECT COUNT(*) FROM job, job_available WHERE job.id = job_available.job_id AND (date + expire > UNIX_TIMESTA…` | `GET /api/game/v1/contracts/offers` (+ `/offers/:id` with tasks & rewards); cached 30 s in SQLite `kv`. | challenges-contracts |
| 121 | `titan/contract/contracker_limited.sp:19` | read | `SELECT COUNT(*), author FROM job, job_available WHERE job.id = job_available.job_id AND (date + expire > UNIX…` | `GET /api/game/v1/contracts/offers` (+ `/offers/:id` with tasks & rewards); cached 30 s in SQLite `kv`. | challenges-contracts |
| 122 | `titan/contract/contracker_limited.sp:111` | read | `SELECT job.id, name, description, author, level, score, timelimit, MAX(date), expire, COUNT(*) FROM job, job_…` | `GET /api/game/v1/contracts/offers` (+ `/offers/:id` with tasks & rewards); cached 30 s in SQLite `kv`. | challenges-contracts |
| 123 | `titan/contract/contracker_limited.sp:256` | read | `SELECT job.id, job.name, description, author, level, score, timelimit, MAX(date), expire FROM job, job_availa…` | `GET /api/game/v1/contracts/offers` (+ `/offers/:id` with tasks & rewards); cached 30 s in SQLite `kv`. | challenges-contracts |
| 124 | `titan/contract/contracker_limited.sp:297` | read | `SELECT name, points FROM job_task WHERE job_id = '%i'` | `GET /api/game/v1/contracts/offers` (+ `/offers/:id` with tasks & rewards); cached 30 s in SQLite `kv`. | challenges-contracts |
| 125 | `titan/contract/contracker_limited.sp:360` | read | `SELECT item_quality, item_name, item_type, quantity FROM job_reward, store_items WHERE job_reward.item_id = s…` | `GET /api/game/v1/contracts/offers` (+ `/offers/:id` with tasks & rewards); cached 30 s in SQLite `kv`. | challenges-contracts |
| 126 | `titan/contract/contracker_limited.sp:179` | read | `-- commented out: SELECT COUNT(*) FROM job_task WHERE job_id = '%i' (synchronous SQL_Query)` | `GET /api/game/v1/contracts/offers` (+ `/offers/:id` with tasks & rewards); cached 30 s in SQLite `kv`. | challenges-contracts |
| 127 | `titan/contract/function.sp:17` | read | `SELECT job_run.id, job_run.job_id, name, description, author, level, job.score, job_run.score, timelimit, acc…` | snapshot section `contracts` (active run + tasks + law filters + rewards). | challenges-contracts |
| 128 | `titan/contract/function.sp:48` | read | `SELECT job_run_task.id, job_run_task.task_id, name, job_task.points, job_run_task.points, module_code, law_pa…` | snapshot section `contracts` (active run + tasks + law filters + rewards). | challenges-contracts |
| 129 | `titan/contract/function.sp:51` | read | `SELECT quantity, item_name, item_quality, item_type FROM store_items I, job_reward R WHERE R.item_id = I.item…` | snapshot section `contracts` (active run + tasks + law filters + rewards). | challenges-contracts |
| 130 | `titan/contract/function.sp:133` | write | `UPDATE job_run SET score = '%i' WHERE id = %i LIMIT 1` | hot counters `contract:<runId>` / `contract:<runId>:<taskId>` → `counters.delta` (debounced, commutative `$inc`, capped at goal). | challenges-contracts |
| 131 | `titan/contract/function.sp:144` | write | `UPDATE job_run_task SET points = %i WHERE id = %i LIMIT 1` | hot counters `contract:<runId>` / `contract:<runId>:<taskId>` → `counters.delta` (debounced, commutative `$inc`, capped at goal). | challenges-contracts |
| 132 | `titan/contract/function.sp:153` | write | `UPDATE job_run SET status = '4' WHERE id = '%i' LIMIT 1 -- CONTRACTS_STATUS_OVERDUE` | **server-side** job `game-contracts-overdue` (every 10 min) marks overdue runs. | challenges-contracts |
| 133 | `titan/contract/function.sp:156` | write | `(indirect) UPDATE user SET currency = currency - %.2f WHERE steamid = '%s' LIMIT 1 -- via Client_RemoveCredit…` | **server-side**: overdue fee debited by the overdue job (`wallet.debit`, ledger ref ContractRun). | challenges-contracts |
| 134 | `titan/contract/complete.sp:116` | write | `UPDATE job_run SET status = '1', completed = '<GetTimeSGT()>' WHERE id = '%i' LIMIT 1` | **server-side**: completion detected while applying `contract:*` counter deltas (status → complete, notice `contracts.completed`). | challenges-contracts |
| 135 | `titan/contract/turnin.sp:23` | write | `UPDATE job_run SET status = '2' WHERE id = '%i' LIMIT 1 -- CONTRACTS_STATUS_REWARDED` | event `contracts.turnIn` `{runId}` (immediate) → rewards (items, credits, XP, gems, battle-pass XP) granted through the reward kernel in one transaction; magic item ids 2301/2302/2303/3226 become typed reward kinds. | challenges-contracts |
| 136 | `titan/contract/turnin.sp:44` | read | `SELECT I.item_id, item_quality, item_name, item_type, quantity FROM store_items I, job_reward R WHERE R.item_…` | event `contracts.turnIn` `{runId}` (immediate) → rewards (items, credits, XP, gems, battle-pass XP) granted through the reward kernel in one transaction; magic item ids 2301/2302/2303/3226 become typed reward kinds. | challenges-contracts |
| 137 | `titan/contract/turnin.sp:80` | write | `(indirect) INSERT INTO store_inventory (steamid, item_id, item_quantity) VALUES ('%s', %i, 1) -- via Item_Cre…` | event `contracts.turnIn` `{runId}` (immediate) → rewards (items, credits, XP, gems, battle-pass XP) granted through the reward kernel in one transaction; magic item ids 2301/2302/2303/3226 become typed reward kinds. | challenges-contracts |
| 138 | `titan/contract/turnin.sp:92` | write | `(indirect) UPDATE user SET currency = currency + qty -- Client_AddCredits for item 2301; also Client_AddXP (2…` | event `contracts.turnIn` `{runId}` (immediate) → rewards (items, credits, XP, gems, battle-pass XP) granted through the reward kernel in one transaction; magic item ids 2301/2302/2303/3226 become typed reward kinds. | challenges-contracts |
| 139 | `titan/contract/abandon.sp:86` | read | `SELECT name, author, level FROM job, job_run WHERE job_run.job_id = job.id AND job_run.id = '%i' AND steamid …` | event `contracts.abandon` `{runId}` (immediate; server computes fee from time left/level). | challenges-contracts |
| 140 | `titan/contract/abandon.sp:115` | write | `UPDATE job_run SET status = '3' WHERE id = '%i' LIMIT 1 -- CONTRACTS_STATUS_ABANDONED` | event `contracts.abandon` `{runId}` (immediate; server computes fee from time left/level). | challenges-contracts |
| 141 | `titan/contract/abandon.sp:118` | write | `(indirect) UPDATE user SET currency = currency - charge -- Client_RemoveCredits` | event `contracts.abandon` `{runId}` (immediate; server computes fee from time left/level). | challenges-contracts |
| 142 | `titan/contract/accept.sp:66` | read | `SELECT COUNT(*) FROM job, job_run WHERE job_run.job_id = job.id AND steamid = '<steam3>' AND enabled = 1 AND …` | event `contracts.accept` `{offerId}` (immediate; one transaction: consume offer, create run + task rows; one-active-contract rule server-side). | challenges-contracts |
| 143 | `titan/contract/accept.sp:85` | read | `SELECT job_available.id, name, author, level FROM job, job_available WHERE job.id = job_available.job_id AND …` | event `contracts.accept` `{offerId}` (immediate; one transaction: consume offer, create run + task rows; one-active-contract rule server-side). | challenges-contracts |
| 144 | `titan/contract/accept.sp:117` | read | `SELECT id FROM job_task WHERE job_id = '%i'` | event `contracts.accept` `{offerId}` (immediate; one transaction: consume offer, create run + task rows; one-active-contract rule server-side). | challenges-contracts |
| 145 | `titan/contract/accept.sp:144` | write | `DELETE FROM job_available WHERE job_available.id = '%i'` | event `contracts.accept` `{offerId}` (immediate; one transaction: consume offer, create run + task rows; one-active-contract rule server-side). | challenges-contracts |
| 146 | `titan/contract/accept.sp:150` | write | `INSERT INTO job_run (id, job_id, steamid, accepted) VALUES ('<job_available.id>', '%i', '<steam3>', UNIX_TIME…` | event `contracts.accept` `{offerId}` (immediate; one transaction: consume offer, create run + task rows; one-active-contract rule server-side). | challenges-contracts |
| 147 | `titan/contract/accept.sp:155` | write | `INSERT IGNORE INTO job_run_task (job_uid, task_id) VALUES ('%i', '%i') -- looped 10 times (sizeof iTasks)` | event `contracts.accept` `{offerId}` (immediate; one transaction: consume offer, create run + task rows; one-active-contract rule server-side). | challenges-contracts |
| 148 | `titan/command/function.sp:16` | read | `SELECT DISTINCT type FROM commands WHERE type NOT LIKE '%,%' ORDER BY type ASC` | server section `commands` via `GET /api/game/v1/server/commands` (servers `ServerCommand`), cached in SQLite `kv`. | server-admin |
| 149 | `titan/command/function.sp:86` | read | `SELECT type, command, alias, description FROM commands WHERE type LIKE '%<category>%' ORDER BY command ASC` | server section `commands` via `GET /api/game/v1/server/commands` (servers `ServerCommand`), cached in SQLite `kv`. | server-admin |
| 150 | `titan/bounty/function.sp:29` | read | `SELECT name, SUM(reward), MAX(date) FROM bounty, user WHERE target_steamid = user.steamid AND reward > 0 AND …` | `GET /api/game/v1/bounties/top?page=`. | casino |
| 151 | `titan/bounty/function.sp:232` | write | `INSERT INTO bounty (steamid, target_steamid, reward, date) VALUES ('<steam3>', '<target steam3>', '%.2f', UNI…` | event `casino.bounty.place` `{targetSteamId, amountCents}` (immediate; escrow debit + `GameBounty` row in one transaction; target must be present on the same server). | casino |
| 152 | `titan/bounty/function.sp:243` | write | `(indirect) UPDATE user SET currency = currency - %.2f -- Client_RemoveCredits` | event `casino.bounty.place` `{targetSteamId, amountCents}` (immediate; escrow debit + `GameBounty` row in one transaction; target must be present on the same server). | casino |
| 153 | `titan/bounty/function.sp:263` | read | `SELECT SUM(reward) FROM bounty WHERE target_steamid = '<steam3>' AND claimed = '0' GROUP BY target_steamid LI…` | snapshot section `bounty` `{openCents}`. | casino |
| 154 | `titan/bounty/function.sp:289` | write | `(indirect) UPDATE user SET currency = currency + <g_flBounty[target]> -- Client_AddCredits` | event `casino.bounty.claim` `{victimSteamId}` from the killer's session (server pays all open bounties once; both players must be present; idempotent by event id). | casino |
| 155 | `titan/bounty/function.sp:300` | write | `UPDATE bounty SET claimed = '<killer steam3>', claimed_date = UNIX_TIMESTAMP(NOW()) WHERE target_steamid = '<…` | event `casino.bounty.claim` `{victimSteamId}` from the killer's session (server pays all open bounties once; both players must be present; idempotent by event id). | casino |
| 156 | `titan/casino/jackpot.sp:34` | write | `(indirect) UPDATE user SET currency = currency +/- %.2f WHERE steamid = '<steam3>' LIMIT 1 -- via Client_AddC…` | events `casino.jackpot.deposit` `{roundId, amountCents}` (escrow) / server-side draw on `casino.jackpot.draw` `{roundId}` with provably-fair seed; payout by server. | casino |
| 157 | `titan/casino/jackpot.sp:158` | write | `(indirect) UPDATE user SET currency = currency +/- %.2f WHERE steamid = '<steam3>' LIMIT 1 -- via Client_AddC…` | events `casino.jackpot.deposit` `{roundId, amountCents}` (escrow) / server-side draw on `casino.jackpot.draw` `{roundId}` with provably-fair seed; payout by server. | casino |
| 158 | `titan/casino/coinflip.sp:290` | write | `(indirect) UPDATE user SET currency = currency +/- %.2f WHERE steamid = '<steam3>' LIMIT 1 -- via Client_AddC…` | events `casino.duel.create\|accept` (escrow both stakes) → server flips with `lib/fair` and settles atomically; plugin only animates the returned result. | casino |
| 159 | `titan/casino/coinflip.sp:304` | write | `(indirect) UPDATE user SET currency = currency +/- %.2f WHERE steamid = '<steam3>' LIMIT 1 -- via Client_AddC…` | events `casino.duel.create\|accept` (escrow both stakes) → server flips with `lib/fair` and settles atomically; plugin only animates the returned result. | casino |
| 160 | `titan/casino/rps.sp:324` | write | `(indirect) UPDATE user SET currency = currency +/- %.2f WHERE steamid = '<steam3>' LIMIT 1 -- via Client_AddC…` | events `casino.duel.create\|accept` with `game:"rps"` and sealed choices → server settles from both choices (no plugin-side payout). | casino |
| 161 | `titan/casino/tower.sp:42` | write | `(indirect) UPDATE user SET currency = currency +/- %.2f WHERE steamid = '<steam3>' LIMIT 1 -- via Client_AddC…` | events `casino.towers.start\|step\|cashout` → server-side ladder state + fair RNG (`GameTowerRun`); 15 lucky coins + stake debited at start. | casino |
| 162 | `titan/casino/tower.sp:1002` | write | `(indirect) UPDATE user SET currency = currency +/- %.2f WHERE steamid = '<steam3>' LIMIT 1 -- via Client_AddC…` | events `casino.towers.start\|step\|cashout` → server-side ladder state + fair RNG (`GameTowerRun`); 15 lucky coins + stake debited at start. | casino |
| 163 | `titan/function/time.sp:13` | read | `SELECT UNIX_TIMESTAMP(NOW())` | **dropped**: every API response carries `serverTime`; `titan-api` keeps the offset (`TitanAPI_Now()`), replacing the SGT DB-clock hack. | foundation |
| 164 | `titan/function/block.sp:57` | write | `INSERT INTO disconnect (steamid, server, ip, map, reason, sessiontime, date) VALUES ('<steam3>', '<g_sHostnam…` | event `session.end` `{reason, sessionSeconds, map}` → `ServerDisconnect` (foundation). | foundation |
| 165 | `titan/plus/tag.sp:19` | read | `SELECT admintag, admincolor FROM user WHERE steamid = '<steam3>'` | snapshot section `plus` (`customTitle`, `customTitleColor`). | presentation-gamemodes |
| 166 | `titan/plus/tag.sp:58` | write | `UPDATE user SET admintag = '<escaped tag>' WHERE steamid = '<steam3>' LIMIT 1` | event `plus.set` `{field:"tag"\|"tagColor", value}` (server: Plus required, `cleanText`, hex validation). | presentation-gamemodes |
| 167 | `titan/plus/tag.sp:93` | write | `UPDATE user SET admincolor = '<escaped hex>' WHERE steamid = '<steam3>' LIMIT 1` | event `plus.set` `{field:"tag"\|"tagColor", value}` (server: Plus required, `cleanText`, hex validation). | presentation-gamemodes |
| 168 | `titan/plus/trail/custom.sp:19` | read | `SELECT trailtype, trailcolor FROM user WHERE steamid = '<steam3>'` | snapshot section `plus` (`trailType`, `trailColor`). | presentation-gamemodes |
| 169 | `titan/plus/trail/custom.sp:80` | write | `UPDATE user SET trailtype = '<int>' WHERE steamid = '<steam3>' LIMIT 1` | event `plus.set` `{field:"trailType"\|"trailColor", value}`. | presentation-gamemodes |
| 170 | `titan/plus/trail/custom.sp:120` | write | `UPDATE user SET trailcolor = '<escaped hex>' WHERE steamid = '<steam3>' LIMIT 1` | event `plus.set` `{field:"trailType"\|"trailColor", value}`. | presentation-gamemodes |
| 171 | `titan/plus/trail/lost.sp:856` | write | `UPDATE user SET lost_LFoot = '<t1>', lost_RFoot = '<t2>', lost_LHand = '<t3>', lost_RHand = '<t4>', lost_Back…` | event `plus.lostTrails.copy` `{fromSteamId}` (server copies the target's stored trails). | presentation-gamemodes |
| 172 | `titan/plus/trail/lost.sp:985` | write | `UPDATE user SET lost_<LFoot\|RFoot\|LHand\|RHand\|Back\|Special> = '<particle>' WHERE steamid = '<steam3>' LIMIT 1…` | event `plus.set` `{field:"lostTrail", point, value}` (6 attachment points, allow-listed particle names). | presentation-gamemodes |
| 173 | `titan/event.sp:1034` | write | `INSERT INTO serverlogs (hostname, date, name, steamid, log, status, explanation) VALUES ('<g_sHostname>', UNI…` | event `admin.log` `{actorSteamId, name, message}` → admin `ServerLog` (status Optional); retained as audit. | server-admin |
| 174 | `titan/event.sp:1204` | write | `UPDATE user SET name = '<escaped+StripClanTags new name>' WHERE steamid = '<steam3>' LIMIT 1` | event `players.name` `{name}` (coalesced: only the last name per flush window is sent; server rate-limits per player). | players-chat |
| 175 | `titan/gamemode/dodgeball/event.sp:31` | write | `UPDATE user SET sr_dodgeball_s2 = sr_dodgeball_s2 + <diff*3> WHERE steamid = '<attacker steam3>' LIMIT 1` | event `dodgeball.kill` `{attackerSteamId, victimSteamId, startingPlayers}` → server computes Elo (K=16, ×3), clamps 0..5000, updates season high; no plugin-side SR writes. | presentation-gamemodes |
| 176 | `titan/gamemode/dodgeball/event.sp:34` | write | `UPDATE user SET sr_dodgeball_s2 = sr_dodgeball_s2 - <diff> WHERE steamid = '<victim steam3>' LIMIT 1` | event `dodgeball.kill` `{attackerSteamId, victimSteamId, startingPlayers}` → server computes Elo (K=16, ×3), clamps 0..5000, updates season high; no plugin-side SR writes. | presentation-gamemodes |
| 177 | `titan/gamemode/dodgeball/event.sp:50` | write | `UPDATE user SET sr_dodgeball_s2 = 0 WHERE steamid = '<victim\|attacker>' LIMIT 1 (also line 57 for attacker)` | event `dodgeball.kill` `{attackerSteamId, victimSteamId, startingPlayers}` → server computes Elo (K=16, ×3), clamps 0..5000, updates season high; no plugin-side SR writes. | presentation-gamemodes |
| 178 | `titan/gamemode/dodgeball/event.sp:64` | write | `UPDATE user SET sr_dodgeball_s2 = 5000 WHERE steamid = '<attacker>' LIMIT 1` | event `dodgeball.kill` `{attackerSteamId, victimSteamId, startingPlayers}` → server computes Elo (K=16, ×3), clamps 0..5000, updates season high; no plugin-side SR writes. | presentation-gamemodes |
| 179 | `titan/gamemode/dodgeball/event.sp:71` | write | `UPDATE user SET sh_dodgeball_s2 = <in-memory SR> WHERE steamid = '<attacker>' LIMIT 1` | event `dodgeball.kill` `{attackerSteamId, victimSteamId, startingPlayers}` → server computes Elo (K=16, ×3), clamps 0..5000, updates season high; no plugin-side SR writes. | presentation-gamemodes |
| 180 | `titan/gamemode/dodgeball/function.sp:16` | read | `(callback T_TopSpeed for) SELECT speed_db_s2 FROM user ORDER BY speed_db_s2 DESC LIMIT 0,1 (query issued in c…` | server section `dodgeball` (world record) in bootstrap. | presentation-gamemodes |
| 181 | `titan/gamemode/dodgeball/function.sp:45` | write | `UPDATE user SET speed_db_s2 = <mph> WHERE steamid = '<attacker steam3>' LIMIT 1` | event `dodgeball.speed` `{mph}` (server keeps `$max`, plausibility cap). | presentation-gamemodes |
| 182 | `titan/gamemode/dodgeball/top.sp:81` | read | `SELECT name, sr_dodgeball\|sr_dodgeball_s2\|sh_dodgeball_s2, speed_db\|speed_db_s2 FROM user ORDER BY <sr_dodgeb…` | `GET /api/game/v1/dodgeball/leaderboard?metric=sr\|speed\|high&season=1\|2&page=` (stats `dodgeballLeaderboard`). | presentation-gamemodes |
| 183 | `titan/mission/function.sp:73` | read | `SELECT name, points, score, module_code, law_parameters FROM mission M, law_module L WHERE M.law_module = L.m…` | `GET /api/game/v1/missions/pool?gamemode=` (law-module objectives, parsed filters), cached in SQLite `kv`; server picks nothing — plugin draws locally, rewards via `missions.complete`. | quests-law |
| 184 | `role.sp:25` | connect | `SQL_TConnect(Query_DatabaseConnection, "titan")` | **dropped**: no MySQL. `titan-api` opens the local SQLite `titan_local` (DBI sqlite) once per plugin load; every remote access goes through the Game API. | foundation |
| 185 | `role.sp:47` | read | `SELECT expire FROM role WHERE steamid = '<steam3>' LIMIT 1` | snapshot `profile.plus.expiresAt` (reminder computed locally at round end). | server-admin |
| 186 | `role.sp:129` | read | `SELECT flags, expire FROM role WHERE steamid = '<steam3>'` | snapshot section `roles` `{flags, immunity, expiresAt}` (from `RoleGrant` + `User.role`) applied with `CreateAdmin`; cached in SQLite so admins keep flags in degraded mode; `sm_reloadadmins` → `TitanAPI_RefreshPlayer(…, "roles")`. | server-admin |
| 187 | `titan/update.sp:76` | read | `SELECT major, minor, revision, build, commit, required FROM updates LIMIT 1` bootstrap server section `version`, refetched when a `players:revs` answer reports a new build; `GET /api/game/v1/version` (alias of `/api/servers/game/version`) every 60 s only against an older API. | server-admin |
| 188 | `titan/sponsored/function.sp:14` | read | `SELECT name, O.steamid FROM startup_order O, user U WHERE O.steamid = U.steamid AND O.ip = '<GetServerIp(fals…` | server section `sponsor` in bootstrap (support `StartupOrder` matched by the token's `GameServer`, not by IP). | server-admin |
| 189 | `titan/notification.sp:36` | read | `SELECT COUNT(*) FROM notification WHERE viewed = 0 AND recipient_id = '<steam3>'` | snapshot `social.unreadNotifications` (rev-bumped by the notifications change stream) — no per-player polling. | players-chat |
| 190 | `titan/rcon.sp:14` | read | `SELECT id, command FROM rcon WHERE server_id = '<g_iHeartbeat_ServerId>' AND issued = '0'` | `GET /api/game/v1/rcon?wait=20` (alias of `/api/servers/game/rcon`; one open long-poll, atomic claim as it answers). | server-admin |
| 191 | `titan/rcon.sp:37` | write | `UPDATE rcon SET issued = '1', response = '<raw ServerCommandEx output>' WHERE id = '<id>' LIMIT 1` | `POST /api/game/v1/rcon/:id` `{response}` (alias; owner-checked ack). | server-admin |
| 192 | `titan/precache.sp:1063` | read | `SELECT path, type, download, precache FROM file` | server section `content` via `GET /api/game/v1/server/content` (new `GameContentFile` model, ETag) cached in SQLite so map start never blocks on the API. | server-admin |
| 193 | `titan/settings/function.sp:1119` | read | `SELECT thirdperson, pyrovision, hideeffects, helpmenu, snow, targethud, targethudspawn, levelhud, levelhudani…` | snapshot section `settings` (`Profile.gameSettings`). | foundation |
| 194 | `titan/settings/function.sp:1218` | write | `UPDATE user SET thirdperson='%i', pyrovision='%i', hideeffects='%i', helpmenu='%i', snow='%i', targethud='%i'…` | event `player.settings.set` `{patch}` (only changed keys; LWW per key by `occurredAt`). | foundation |
| 195 | `titan/currency/cgx.sp:21` | write | `UPDATE user SET score = score + %f, gems = gems + %i, luckycoins = luckycoins + %i, kills = kills + %i, assis…` | hot counters `xp:<reason>` (base milli-XP; boosts server-side), `stat:kills\|assists\|deaths\|robotKills\|robotAssists\|robotDeaths\|roundsWon` → `counters.delta` (debounced 15 s / round end / disconnect); gems & lucky coins are derived server-side from `playtime:*` seconds (§6.1), never client amounts. | economy |
| 196 | `titan/currency/gem.sp:30` | read | `SELECT expire FROM role WHERE steamid = '<SteamID2 STEAM_0:x:y>'` | **dropped**: periodic gem drops are derived server-side from `playtime:*` counters (§6.1); the server computes the amount (base + raid/event/twilight/Plus boosts, `autoConvert`) and caps accrual per wall-clock day. | economy |
| 197 | `titan/news.sp:16` | read | `SELECT message, description, link, date, expire FROM news WHERE UNIX_TIMESTAMP(NOW()) > date AND (expire > UN…` | `GET /api/game/v1/news` (alias of `/api/servers/game/news`); `sm_` links become an allow-listed `command` field (no arbitrary FakeClientCommand). | server-admin |
| 198 | `titan/law/oddity.sp:15` | read | `SELECT map, pos1, pos2, pos3, model FROM law_spawn` | `GET /api/game/v1/supply/oddities?map=` (new `GameOdditySpawn` model in `game-economy.ts`; filtered by map server-side), cached per map in SQLite; pickups award XP via `TitanEconomy_AwardXP` (base `xp:oddity`) + `Law_Progress(collect_*)`. | economy |
| 199 | `titan/progression/command.sp:68` | read | `SELECT COUNT(*) FROM user` | `GET /api/game/v1/players/:steamId64/rank` `{global, total, national, nationalTotal}` (indexed count on `Profile.score`). | players-chat |
| 200 | `titan/progression/command.sp:173` | read | `SELECT COUNT(*) FROM user WHERE (score >= (SELECT (score) FROM user WHERE steamid = '<steam3>'))` | `GET /api/game/v1/players/:steamId64/rank` `{global, total, national, nationalTotal}` (indexed count on `Profile.score`). | players-chat |
| 201 | `titan/progression/command.sp:91` | read | `SELECT COUNT(*) FROM user WHERE country = '<geoip country>'` | `GET /api/game/v1/players/:steamId64/rank` (national fields). | players-chat |
| 202 | `titan/progression/command.sp:94` | read | `SELECT COUNT(*) FROM user WHERE (score >= (SELECT (score) FROM user WHERE steamid = '<steam3>')) AND country …` | `GET /api/game/v1/players/:steamId64/rank` (national fields). | players-chat |
| 203 | `titan/progression/command.sp:116` | read | `SELECT country, SUM(score) FROM user WHERE country NOT LIKE 'Unknown Country' AND country NOT LIKE '' GROUP B…` | `GET /api/game/v1/leaderboards/nations` (stats `countryLeaderboard`, cached). | players-chat |
| 204 | `titan/progression/command.sp:128` | read | `SELECT name, score FROM user WHERE country = '<g_sSelectedCountry>' ORDER BY score DESC LIMIT <page>, 6` | `GET /api/game/v1/leaderboards/players?country=&page=` (stats `overallLeaderboard`, cached). | players-chat |
| 205 | `titan/progression/command.sp:148` | read | `SELECT name, score FROM user ORDER BY score DESC LIMIT <page>, 6` | `GET /api/game/v1/leaderboards/players?country=&page=` (stats `overallLeaderboard`, cached). | players-chat |
| 206 | `titan/progression/command.sp:479` | read | `SELECT name, score FROM user WHERE country = '<selected menu country>' ORDER BY score DESC LIMIT <page>, 6` | `GET /api/game/v1/leaderboards/players?country=&page=` (stats `overallLeaderboard`, cached). | players-chat |
| 207 | `titan/today/event.sp:72` | read | `SELECT id, title, description, start, end FROM event WHERE end > UNIX_TIMESTAMP(NOW()) AND repeat_interval = …` | `GET /api/game/v1/events/upcoming` (events `liveAndSoon`, cached 60 s). | players-chat |
| 208 | `titan/today/menu.sp:59` | read | `SELECT item_quality, item_name, item_price, sale FROM store_items WHERE item_price != 0 AND item_function NOT…` | local SQLite catalog cache (`newest`). | store |
| 209 | `titan/today/menu.sp:97` | read | `SELECT id, title, description, start, end FROM event WHERE end > UNIX_TIMESTAMP(NOW()) AND repeat_interval = …` | `GET /api/game/v1/events/upcoming` (events `liveAndSoon`, cached 60 s). | players-chat |
| 210 | `titan/today/menu.sp:155` | read | `SELECT (SELECT SUM(sessiontime) FROM disconnect WHERE steamid = '<steam3>' AND UNIX_TIMESTAMP(NOW()) - date <…` | `GET /api/game/v1/players/:steamId64/today` `{hoursWeek, hoursMonth, latestNews}`. | players-chat |
| 211 | `titan/hud.sp:362` | read | `SELECT targethudcolor FROM user WHERE steamid = '<steam3>'` | snapshot section `plus` (`targetHudColor`). | presentation-gamemodes |
| 212 | `titan/hud.sp:410` | write | `UPDATE user SET targethudcolor = '<escaped hex>' WHERE steamid = '<steam3>' LIMIT 1` | event `plus.set` `{field:"hudColor", value}`. | presentation-gamemodes |
| 213 | `titan/bot/function.sp:68` | read | `SELECT name FROM user ORDER BY RAND() LIMIT <MAXPLAYERS+1>` | `GET /api/game/v1/players/random-names?count=` (cached per map in SQLite). | players-chat |
| 214 | `titan/bot/function.sp:90` | read | `SELECT message FROM chat WHERE message NOT LIKE '%rtv%' ORDER BY RAND() LIMIT <MAX_RANDOM_MESSAGE_CACHE>` | **dropped (dead chatbot code)**. | players-chat |
| 215 | `titan/bot/function.sp:340` | read | `SELECT id FROM chat WHERE LOWER(message) LIKE '%<escaped lowercased player message>%' ORDER BY RAND() LIMIT 1` | **dropped (dead chatbot code)**. | players-chat |
| 216 | `titan/bot/function.sp:366` | read | `SELECT message FROM chat WHERE id > <id> AND id < <id+5> AND message NOT LIKE '%rtv%' ORDER BY RAND() LIMIT 1` | **dropped (dead chatbot code)**. | players-chat |
| 217 | `titan/heartbeat.sp:15` | read | `SELECT id FROM heartbeat_nodes WHERE serverip = '<GetServerIp()>'` | **dropped**: server identity comes from the Bearer token (`GameServer`). | foundation |
| 218 | `titan/heartbeat.sp:107` | write | `INSERT INTO heartbeat_ping (server_id, locked, hostname, map, mission, current_wave, total_waves, players, co…` | `POST /api/game/v1/heartbeat` (alias of `/api/servers/game/heartbeat`; one request with `playerList`, no follow-up id lookup); also refreshes `GamePresence.lastSeenAt`. | server-admin |
| 219 | `titan/heartbeat.sp:111` | read | `SELECT MAX(id) FROM heartbeat_ping WHERE server_id = '<id>' LIMIT 1` | `POST /api/game/v1/heartbeat` (alias of `/api/servers/game/heartbeat`; one request with `playerList`, no follow-up id lookup); also refreshes `GamePresence.lastSeenAt`. | server-admin |
| 220 | `titan/heartbeat.sp:131` | write | `INSERT INTO heartbeat_players (ping_id, steamid, class, team, sessiontime, time) VALUES ('<ping_id>', '<steam…` | `POST /api/game/v1/heartbeat` (alias of `/api/servers/game/heartbeat`; one request with `playerList`, no follow-up id lookup); also refreshes `GamePresence.lastSeenAt`. | server-admin |
| 221 | `titan/seed.sp:52` | write | `INSERT INTO heartbeat_seed (steamid, server_id, time, broadcasted) VALUES ('<steam3 or empty>', '<server_id>'…` | `POST /api/game/v1/seed` (alias; server-side cooldown). | server-admin |
| 222 | `titan/session.sp:21` | write | `INSERT INTO session (steamid, token, name, country, ip, browser, os, mobile, date) VALUES ('<steam3>', '<rand…` | `POST /api/game/v1/players/:steamId64/motd-token` (rules in §9.5: official servers only, fresh presence on the calling server, never for `role ≥ mod`, 1 per 30 s) → one-time, 60 s TTL, single-use token exchanged by the web for a **scoped** Better Auth session (read-only allow-list, 2 h, no admin or value actions; never a long-lived session in a URL). players-chat builds the MOTD UI on top. | foundation |
| 223 | `titan/session.sp:35` | write | `DELETE FROM session WHERE steamid = '<steam3>' AND browser = 'Steam MOTD'` | **dropped**: MOTD tokens are single-use with TTL; `session.end` revokes outstanding ones. | players-chat |
| 224 | `titan/law/function.sp:58` | write | `(indirect) Client_CheckQuest -> titan/quest/function.sp: UPDATE quest_inventory SET quest_progress=..., quest…` | hot counter `quest:<playerQuestId>` → server completes + rewards when progress ≥ goal. | quests-law |
| 225 | `titan/law/function.sp:93` | write | `(indirect) Client_CheckChallenge -> titan/challenge/function.sp: UPDATE challenge_inventory SET challenge_pro…` | hot counter `challenge:<userChallengeId>` → server completes + rewards (+ set bonus). | challenges-contracts |
| 226 | `titan/law/function.sp:149` | write | `(indirect) Client_CheckJob -> titan/contract/complete.sp (contract/job completion SQL)` | hot counter `contract:<runId>[:<taskId>]` → server completes. | challenges-contracts |
| 227 | `titan/progression/function.sp:36` | write | `(indirect) Client_LevelUp -> Client_AddCredits (titan/item/function/function.sp:17): UPDATE user SET currency…` | **server-side**: level-up detected by the reward kernel (§10.5) while applying `xp:<reason>` counters; random 1–50 credits + chest via fair RNG in the same transaction; notice `economy.levelUp`. | foundation |
| 228 | `titan/round.sp:37` | write | `(indirect) Client_UpdateCGX (titan/currency/cgx.sp:21): UPDATE user SET score = score + %f, gems = gems + %i,…` | `TitanAPI_FlushCounters(client)` on round end (counters are already durable in SQLite). | economy |
| 229 | `titan-core.sp:116` | connect | `Server_ConnectDB() -> SQL_Connect("titan", persistent=true) (titan/database.sp:11-25)` | **dropped**: no MySQL. `titan-api` opens the local SQLite `titan_local` (DBI sqlite) once per plugin load; every remote access goes through the Game API. | foundation |
| 230 | `titan-core.sp:1010` | connect | `Server_ConnectDB() -> CloseHandle(g_hDB); SQL_Connect("titan")` | **dropped**: no MySQL. `titan-api` opens the local SQLite `titan_local` (DBI sqlite) once per plugin load; every remote access goes through the Game API. | foundation |
| 231 | `titan-core.sp:627` | connect | `CloseHandle(g_hDB)` | **dropped**: no MySQL. `titan-api` opens the local SQLite `titan_local` (DBI sqlite) once per plugin load; every remote access goes through the Game API. | foundation |
| 232 | `titan-core.sp:991` | read | `SELECT MAX(id) FROM chat` | `GET /api/game/v1/chat/messages?after=<cursor>` returns `nextCursor`; cursor persisted in SQLite `kv`. | players-chat |
| 233 | `titan-core.sp:1001` | read | `SELECT speed_db_s2 FROM user ORDER BY speed_db_s2 DESC LIMIT 0,1` | server section `dodgeball` in `GET /api/game/v1/bootstrap` (world-record speed), refreshed via `GET /api/game/v1/dodgeball/records`. | presentation-gamemodes |
| 234 | `titan-core.sp:1004` | read | `SELECT gamemode FROM dailyraid` | server section `boosts` in bootstrap (`currentRaid()` + event boosts + XP/gem multipliers config) — `GET /api/game/v1/economy/boosts`. | economy |
| 235 | `titan-core.sp:988` | read | `OnMapStart_DB also calls Heartbeat_GetServerId(), Server_GetTimeOffset(), Server_GetCommunityChallenges() (se…` | `GET /api/game/v1/bootstrap` (one call per map start: serverTime, server sections registered by domains — community challenge, sponsor, daily raid/boosts, version, welcome, records). Cached in SQLite `kv` for degraded starts. | foundation |
| 236 | `titan-core.sp:1388` | read | `SELECT score FROM user WHERE steamid = '<Steam3 id>'` | event `session.start` (foundation; ensures User+Profile) then `GET /api/game/v1/players/:steamId64/snapshot`. | foundation |
| 237 | `titan-core.sp:1526` | write | `UPDATE user SET status = UNIX_TIMESTAMP(NOW()) WHERE steamid = '<steam3>' LIMIT 1` | event `session.end` `{reason, sessionSeconds}` → presence cleared, `ServerDisconnect` row (reuses `recordDisconnect`). | foundation |
| 238 | `titan-core.sp:1014` | write | `(commented out) UPDATE user SET status = UNIX_TIMESTAMP(NOW()) WHERE status = '<hostname>' / WHERE serverip =…` | **dropped (dead code)**: stale presence is closed server-side by `game-presence-sweep` (no heartbeat or batch for the session for 10 min ⇒ closed **provisionally**, §5.4). | foundation |
| 239 | `titan/challenge/function.sp:44` | write | `UPDATE challenge_inventory SET challenge_progress = '<points>', challenge_status = 1, challenge_completed = U…` | hot counter `challenge:<userChallengeId>` → server-side completion (`completedAt`). | challenges-contracts |
| 240 | `titan/challenge/function.sp:47` | read | `SELECT I.item_id, item_quality, item_name, item_type, quantity FROM store_items I, challenge_reward C WHERE C…` | **server-side** reward + set-bonus grant in the completion transaction (notice `challenges.completed`). | challenges-contracts |
| 241 | `titan/challenge/function.sp:50` | read | `SELECT set_id, set_name, set_reward_requirements, (SELECT COUNT(*) FROM challenge_inventory I, challenge C WH…` | **server-side** reward + set-bonus grant in the completion transaction (notice `challenges.completed`). | challenges-contracts |
| 242 | `titan/challenge/function.sp:143` | read | `SELECT I.item_id, item_quality, item_name, item_type, quantity FROM store_items I, challenge_set_reward S WHE…` | **server-side** reward + set-bonus grant in the completion transaction (notice `challenges.completed`). | challenges-contracts |
| 243 | `titan/challenge/function.sp:210` | read | `SELECT id, C.challenge_id, challenge_set, S.set_category, challenge_name, set_name, module_code, challenge_mo…` | snapshot section `challenges` (≤60 active, law filters pre-parsed). | challenges-contracts |
| 244 | `titan/challenge/timer.sp:31` | write | `UPDATE challenge_inventory SET challenge_progress = <progress> WHERE id = <uid> LIMIT 1` | hot counter `challenge:<id>` deltas (replaces absolute overwrite every 120 s; no loss on disconnect). | challenges-contracts |
| 245 | `titan/challenge/pin.sp:23` | write | `UPDATE challenge_inventory SET challenge_pinned = <0\|1> WHERE id = <uid> AND steamid = '<steam3>' LIMIT 1` | event `challenges.pin` `{userChallengeId, pinned}`. | challenges-contracts |
| 246 | `titan/challenge/menu.sp:131` | read | `SELECT category_id, category_name, category_description FROM challenge_category WHERE (category_id = <a> OR c…` | `GET /api/game/v1/challenges/catalog` (categories + sets, ETag), cached in SQLite. | challenges-contracts |
| 247 | `titan/challenge/menu.sp:232` | read | `SELECT set_id, set_name, set_description FROM challenge_set WHERE (set_id = <a> OR ...) AND set_enabled = 1` | `GET /api/game/v1/challenges/catalog` (categories + sets, ETag), cached in SQLite. | challenges-contracts |
| 248 | `titan/challenge/community.sp:14` | read | `SELECT id, C.challenge_id, challenge_name, module_code, challenge_module_parameters, challenge_module_gamemod…` | server section `community` in bootstrap (current `CommunityChallengeWeek` + law filter). | challenges-contracts |
| 249 | `titan/challenge/community.sp:46` | read | `SELECT points FROM challenge_community_progress WHERE steamid = '<steam3>' AND challenge_uid = '<uid>'` | snapshot section `community` (player contribution). | challenges-contracts |
| 250 | `titan/challenge/community.sp:74` | write | `UPDATE challenge_community_inventory SET challenge_progress = challenge_progress + <pending> WHERE id = <uid>…` | hot counter `community:<weekId>` → server upserts the contribution + a pending week delta in the event transaction, folded into the week after commit; completion handled by challenges `completeCommunityChallenge`. | challenges-contracts |
| 251 | `titan/challenge/community.sp:98` | read | `SELECT id FROM challenge_community_progress WHERE steamid = '<steam3>' AND challenge_uid = <uid>` | hot counter `community:<weekId>` → server upserts the contribution + a pending week delta in the event transaction, folded into the week after commit; completion handled by challenges `completeCommunityChallenge`. | challenges-contracts |
| 252 | `titan/challenge/community.sp:116` | write | `INSERT INTO challenge_community_progress (challenge_uid, steamid) VALUES (<uid>, '<steam3>')` | hot counter `community:<weekId>` → server upserts the contribution + a pending week delta in the event transaction, folded into the week after commit; completion handled by challenges `completeCommunityChallenge`. | challenges-contracts |
| 253 | `titan/challenge/community.sp:121` | write | `UPDATE challenge_community_progress SET points = points + <pending> WHERE steamid = '<steam3>' AND challenge_…` | hot counter `community:<weekId>` → server upserts the contribution + a pending week delta in the event transaction, folded into the week after commit; completion handled by challenges `completeCommunityChallenge`. | challenges-contracts |
| 254 | `titan/chat/global.sp:18` | read | `SELECT MAX(C.id), U.name, C.steamid, C.server, C.ip, C.web, C.global, C.map, C.message FROM chat C, user U WH…` | `GET /api/game/v1/chat/messages?after=<cursor>&wait=20` (long-poll, one request in flight; replaces 1 s MySQL polling). | players-chat |
| 255 | `titan/chat/global.sp:121` | write | `UPDATE user SET globalchat = <0\|1> WHERE steamid = '<steam3>' LIMIT 1` | event `player.settings.set` `{patch:{globalChat\|hideChat}}`. | foundation |
| 256 | `titan/chat/log.sp:86` | write | `INSERT INTO chat (steamid, server, ip, map, message, message_formatted, date, global) VALUES ('<steam3>', '<h…` | event `chat.message` `{message, team, global}` (global ⇒ immediate flush) → chat `ChatMessage` via `postMessage` rules (sanitised, rate-limited). | players-chat |
| 257 | `titan/chat/hidechat.sp:22` | write | `UPDATE user SET hidechat = <0\|1> WHERE steamid = '<steam3>' LIMIT 1` | event `player.settings.set` `{patch:{globalChat\|hideChat}}`. | foundation |
| 258 | `titan/quest/function.sp:72` | write | `UPDATE quest_inventory SET quest_progress = '<points>', quest_status = 1 WHERE id = <uid> LIMIT 1` | hot counter `quest:<playerQuestId>` → server-side completion. | quests-law |
| 259 | `titan/quest/function.sp:75` | write | `UPDATE user SET quest_completed = quest_completed + 1 WHERE steamid = '<steam3>' LIMIT 1` | **server-side** `Profile.stats.questsCompleted += 1` in the completion transaction. | quests-law |
| 260 | `titan/quest/function.sp:79` | read | `SELECT quest_description, quest_reward FROM quest_inventory I, quest Q WHERE I.quest_id = Q.quest_id AND id =…` | **server-side** reward grant (XP / gems / battle-pass XP) through the reward kernel in the completion transaction; notice `quests.completed`. | quests-law |
| 261 | `titan/quest/function.sp:167` | read | `SELECT id, Q.quest_id, quest_description, law_module, quest_module_parameters, quest_module_gamemode, quest_m…` | snapshot section `quests` (≤5 active, law filters pre-parsed). | quests-law |
| 262 | `titan/quest/timer.sp:24` | read | `SELECT COUNT(*) FROM quest, quest_inventory WHERE quest.quest_id = quest_inventory.quest_id AND steamid = '<s…` | **server-side** drop: checked in the `quest:` counter handler and on `session.start` (no plugin event); server drops if 3 h elapsed and <5 active (idempotent by `GameQuestState.lastDropAt`), replaces retired quests. | quests-law |
| 263 | `titan/quest/timer.sp:46` | write | `UPDATE quest_inventory SET quest_progress = <progress> WHERE id = <uid> LIMIT 1` | **server-side** drop: checked in the `quest:` counter handler and on `session.start` (no plugin event); server drops if 3 h elapsed and <5 active (idempotent by `GameQuestState.lastDropAt`), replaces retired quests. | quests-law |
| 264 | `titan/quest/timer.sp:88` | read | `SELECT quest_id FROM quest WHERE quest_enabled = 1 AND quest_removed = 0 [AND quest_id != '<id>' ...] ORDER B…` | **server-side** drop: checked in the `quest:` counter handler and on `session.start` (no plugin event); server drops if 3 h elapsed and <5 active (idempotent by `GameQuestState.lastDropAt`), replaces retired quests. | quests-law |
| 265 | `titan/quest/timer.sp:95` | read | `SELECT quest_id FROM quest WHERE quest_enabled = 1 AND quest_removed = 0<previous full query text> ORDER BY R…` | **server-side** drop: checked in the `quest:` counter handler and on `session.start` (no plugin event); server drops if 3 h elapsed and <5 active (idempotent by `GameQuestState.lastDropAt`), replaces retired quests. | quests-law |
| 266 | `titan/quest/timer.sp:120` | write | `INSERT INTO quest_inventory (steamid, quest_id, quest_progress, quest_status, quest_received) VALUES ('<steam…` | **server-side** drop: checked in the `quest:` counter handler and on `session.start` (no plugin event); server drops if 3 h elapsed and <5 active (idempotent by `GameQuestState.lastDropAt`), replaces retired quests. | quests-law |
| 267 | `titan/quest/timer.sp:123` | write | `UPDATE user SET quest_lastdrop = UNIX_TIMESTAMP(NOW()) WHERE steamid = '<steam3>' LIMIT 1` | **server-side** drop: checked in the `quest:` counter handler and on `session.start` (no plugin event); server drops if 3 h elapsed and <5 active (idempotent by `GameQuestState.lastDropAt`), replaces retired quests. | quests-law |
| 268 | `titan/quest/timer.sp:154` | write | `INSERT INTO quest_inventory (steamid, quest_id, quest_progress, quest_status, quest_received) VALUES ('<steam…` | **server-side** drop: checked in the `quest:` counter handler and on `session.start` (no plugin event); server drops if 3 h elapsed and <5 active (idempotent by `GameQuestState.lastDropAt`), replaces retired quests. | quests-law |
| 269 | `titan/quest/pin.sp:18` | write | `UPDATE quest_inventory SET quest_pinned = <0\|1> WHERE id = <uid> AND steamid = '<steam3>' LIMIT 1` | event `quests.pin` `{playerQuestId, pinned}`. | quests-law |
| 270 | `titan/quest/report.sp:24` | write | `INSERT INTO quest_report (steamid, quest_id, description, time) VALUES ('<steam3>', '<quest_id>', '<raw user …` | event `support.report` `{category, message, map, wave}` (immediate) → server creates `SupportTicket` + `SupportReport` in one transaction, returns `{ticketId, url}`; text sanitised with `cleanText` (fixes SQLi). | players-chat |
| 271 | `titan/quest/replace.sp:148` | read | `SELECT quest_id FROM quest WHERE quest_type [=\|!=] (SELECT quest_type FROM quest, quest_inventory WHERE quest…` | event `quests.replace` `{playerQuestId, mode:"same"\|"different"}` (immediate; server picks + enforces 6 h cooldown in one transaction). | quests-law |
| 272 | `titan/quest/replace.sp:154` | write | `DELETE FROM quest_inventory WHERE id = '<uid>'` | event `quests.replace` `{playerQuestId, mode:"same"\|"different"}` (immediate; server picks + enforces 6 h cooldown in one transaction). | quests-law |
| 273 | `titan/quest/replace.sp:177` | write | `INSERT INTO quest_inventory (steamid, quest_id, quest_progress, quest_status, quest_received) VALUES ('<steam…` | event `quests.replace` `{playerQuestId, mode:"same"\|"different"}` (immediate; server picks + enforces 6 h cooldown in one transaction). | quests-law |
| 274 | `titan/quest/replace.sp:180` | write | `UPDATE user SET quest_lastreplace = UNIX_TIMESTAMP(NOW()) WHERE steamid = '<steam3>' LIMIT 1` | event `quests.replace` `{playerQuestId, mode:"same"\|"different"}` (immediate; server picks + enforces 6 h cooldown in one transaction). | quests-law |
| 275 | `titan/external/couple.sp:31` | write | `INSERT INTO post (steamid, date, message, type) VALUES (0, UNIX_TIMESTAMP(NOW()), '<accepterSteam3>,<proposer…` | event `social.wedding` `{partnerSteamId}` → `Marriage` (chat, read by `/couples` and the profile couple card) + core `ActivityModel` entry (type wedding); `OnDivorce` → `social.divorce`, `GetMarriageScore` at unload → `social.coupleScore` (`$max`). The weddings plugin keeps writing its own MySQL tables, but the site no longer reads them. | players-chat |
| 276 | `titan/external/creator.sp:57` | write | `UPDATE user SET youtube_id = '<teamwork.tf youtube_acc>', twitch_id = '<teamwork.tf twitch_acc>', teamworktf_…` | **server-side**: teamwork.tf lookup by the API (key in server env `TEAMWORK_TF_API_KEY`, never in the plugin) on `session.start`, cached on `GamePlayerState.creator`; exposed in snapshot `social.creator`. | players-chat |
| 277 | `titan/external/steamworks.sp:74` | write | `UPDATE user SET avatar = '<avatarfull url>', avatar_lastfetched = UNIX_TIMESTAMP(NOW()), status = '<hostname>…` | **server-side**: avatar via admin `fetchPlayerSummaries` (existing `update-avatars` job + on `session.start` when stale); presence via `session.start`. | foundation |
| 278 | `titan/external/steamworks.sp:83` | write | `INSERT INTO connect (steamid, server, ip, map, date) VALUES ('<steam3>', '<hostname>', '<ip:port>', '<map>', …` | event `session.start` → `ServerConnect`. | foundation |
| 279 | `content.sp:24` | connect | `SQL_Connect("titan", persistent=true)` | **dropped**: no MySQL. `titan-api` opens the local SQLite `titan_local` (DBI sqlite) once per plugin load; every remote access goes through the Game API. | foundation |
| 280 | `content.sp:37` | other | `SET NAMES "UTF8" (SQL_FastQuery) + SQL_SetCharset(utf8)` | **dropped**: SQLite is UTF-8; JSON over HTTPS is UTF-8 (fixes utf8 vs utf8mb4 mangling). | foundation |
| 281 | `content.sp:50` | write | `UPDATE user SET mute = 0, installed = 1 WHERE steamid = '<steam3>'` | event `players.contentInstalled` `{}` from the content-distributor server (`titan-content` plugin) → `gameSettings.installed=true, mute=false`. | players-chat |

### 16.1 Legacy tables touched by the game and where they now live

| Legacy table | Mongo model (package) | Game access after migration |
|---|---|---|
| `user` | `Profile` (core) + `User` | snapshot `profile/settings/social/wallet/stats/plus`, events per domain |
| `store_items` | `StoreItem` (inventory/items.ts) | `GET /catalog` (store) |
| `store_inventory` | `InventoryItem` | items/store events, inventory reads |
| `store_loadout` / `loadout_id` | `LoadoutSlot` / static `LOADOUT_SLOTS` | `items.*`, snapshot `loadout` |
| `cart` | `CartItem` (commerce) | `store.cart.add` |
| `role` | `RoleGrant` (core) + `User.role` + `Profile.plusUntil` | snapshot `roles`, `profile.plus` |
| `ban` (via SBPP in-game) | `Ban` (core), authoritative; SBPP mirrored then retired at cutover | snapshot `bans`, `admin.ban` |
| `connect` / `disconnect` / `mostactive` | `ServerConnect` / `ServerDisconnect` / `ServerPlaytime` (servers) | `session.start` / `session.end` / `playtime:*` |
| `heartbeat_nodes/ping/players/seed` | `GameServer` / `HeartbeatPing` / `HeartbeatPlayer` / `HeartbeatSeed` | token identity, `/heartbeat`, `/seed` |
| `rcon`, `news`, `updates`, `commands` | `RconCommand`, `ServerNews`, `GameVersion`, `ServerCommand` (servers) | v1 aliases, `/server/commands` |
| `chat` | `ChatMessage` (chat) | `chat.message`, `/chat/messages` |
| `quest`, `quest_inventory`, `quest_report` | `Quest`, `PlayerQuest`, `QuestReport` (progression) | `quest:*`, `quests.*` |
| `job`, `job_available`, `job_run`, `job_task`, `job_run_task`, `job_reward` | `Contract`, `ContractOffer`, `ContractRun`, `ContractTask` (per-run rows); rewards → new `GameContractReward` in `game-challenges-contracts.ts` (`gameChallengesContractsLegacyTableMap`); game columns of `job`/`job_task` backfilled by `game:backfill` (§17) | `contracts.*`, `contract:*` |
| `challenge*`, `challenge_community*` | `Challenge*`, `UserChallenge`, `CommunityChallenge*` (challenges) | `challenge:*`, `community:*`, `challenges.*` |
| `law_module` | `LawModule` (challenges) | `/law/modules`, normalised `filter` |
| `law_spawn` | new `GameOdditySpawn` (game-economy.ts) | `/supply/oddities` |
| `mission` (team contracts) | new `GameMissionDef` (game-quests-law.ts); the `stats` `mission` mapping is MvM completions, so team rows land in `mvm_mission_completions` and `game:backfill` moves them (§17) | `/missions/pool` |
| `campaign`, `battlepass`, `battlepass_xp`, `battlepass_level` | `Campaign`, `BattlepassReward`, `BattlepassProgress` (+`xp`) | snapshot `battlepass` |
| `bounty` | new `GameBounty` (game-casino.ts) | `casino.bounty.*` |
| `dailyraid`, `event` | `DailyRaid`, `Event` (events) | bootstrap `boosts`, `/events/upcoming` |
| `support_ticket`, `report` | `SupportTicket`, `SupportReport` (support) | `support.report` |
| `notification` | `Notification` (core) | snapshot `social.unreadNotifications` |
| `session` | `DeviceSession` (core) + Better Auth `Session` (`scope` field) | scoped `motd-token` exchange (§9.5) |
| `serverlogs` | `ServerLog` (admin) | `admin.log` |
| `startup_order` | `StartupOrder` (support) | bootstrap `sponsor` |
| `post` (weddings) | `Activity` (core) | `social.wedding` |
| `weddings_marriages` (third-party plugin) | `Marriage` (chat) | `social.wedding`, `social.divorce`, `social.coupleScore` |
| `welcome`, `file` | new `GameWelcome`, `GameContentFile` (game-server-admin.ts) | `/server/welcome`, `/server/content` |
| `cheatcode` (never used by the legacy game) | new `CheatCode` (game-store.ts) | `store.use` kind `cheatCode`, sections `cheats` |

### 16.2 Indirect writers and behaviours without their own SQL

§16 maps every *direct* SQL call site. The behaviours below write through helpers
(`Client_AddCredits`, `Client_AddGems`, `Client_AddXP`, `Item_Create`) or have no SQL at all,
so they had no row in revision 1. They are part of the mapping and owned as listed.

| # | Legacy (file:line) | Behaviour | Replacement | Owner |
|---|---|---|---|---|
| I1 | `titan/currency/gem.sp:129` | **gem auto-convert**: credits 0.30 per gem through `Client_AddCredits` when `gameSettings.autoConvert` is set | reward kernel `gems` grant converts to credits (30 cents/gem) when `settings.autoConvert` is on; applies to every gem source (playtime rewards, loot, quest/contract rewards) | foundation (kernel) |
| I2 | `titan/quest/function.sp:136,146` | quest gem rewards via `Client_AddGems` | quest completion handler grants `{kind:"gems"}` through the kernel (honours I1) | quests-law |
| I3 | `core.sp:1196,1205`, `titan-core.sp:1163,1172` (`OnMapEnd`) | **map-end refunds** of jackpot deposits and towers stakes via `Client_AddCredits` | server-scoped `casino.mapEnd {map}`: refunds open jackpot deposits, refunds unfinished tower stakes, cancels open duels; `session.end` does the same for a disconnecting tower runner; `game-casino-expire` is the crash fallback | casino |
| I4 | `titan/item/type/consumable/stackofchests.sp` (5× `Item_Create`) | consumable grants 5 chests | `store.consume` grants through the kernel; `result.grants` lists them | store |
| I5 | `titan/item/type/consumable/egg/basketofeggs.sp` (3× `Item_Create`) | consumable grants 3 eggs | same as I4 | store |
| I6 | `titan/event.sp:20,32` | SF2 page collected (20 XP), escaped (50 XP) via `Client_AddXP` | counters `xp:pageCollected`, `xp:escaped` (base milli-XP, per-reason caps; boosts server-side) | presentation-gamemodes |
| I7 | `titan/event.sp:1129` | "Paid Tribute" 0.1 XP | counter `xp:tribute` (100 milli-XP, so the fraction survives) | presentation-gamemodes |
| I8 | `titan/boss/function.sp:85` | boss kill 300 XP per participant | `seasonal.boss.defeated {boss, participants[]}` (server-scoped, class value): XP computed and capped server-side through the kernel | presentation-gamemodes |
| I9 | `titan/progression/function.sp:806-900` (`Client_AddXP`) | additive multipliers (sponsor +5×, event +2×, raid +2×, twilight +4×, Friday +2×, …) computed in the plugin | economy's `registerXpBoostProvider` (server-side); the plugin sends base XP only; big one-shot awards (mission, episode) are typed server-side rewards, never counters | economy |
| I10 | `titan/event.sp` `OnEntityDestroyed` | supply-drop and vault-destruction rewards | `economy.loot {kind, source: "supplyDrop" \| "vault"}` (server rolls) | economy |
| I11 | `titan/event.sp` | MvM currency and runes | in-game only; any credit/item grant goes through `economy.loot`; stats through `mvm.wave` | presentation-gamemodes |
| I12 | `titan/chat/stock.sp:73-74`, `titan/profile.sp:116-117` | global and national rank in the chat prefix and profile viewer | snapshot `social.rank{global, national}` (cached 10 min server-side); no per-join `GET /rank` needed | players-chat |
| I13 | legacy login fields `tradeurl`, `description` | Steam trade-offer path (`titan/item/trade.sp`), profile description | snapshot `inventory.hasSteamTradeUrl` + `items.tradeLink`, `profile.description` | items / foundation |
| I14 | legacy login fields `quest_lastcompleted`, `quest_milestone` | quest milestone display and pacing | snapshot `quests.lastCompletedAt`, `quests.milestone` | quests-law |
| I15 | `playtime.tick` (referenced by revision 1, §4.1 and row 21) | weekly-hours reward check every 10 min | removed; `playtime:*` counters and `session.end` (§6.1, row 21) | players-chat |
| I16 | `titan/currency/*` periodic gem/lucky/time-XP drops | `economy.tick` of revision 1 | removed; derived from `playtime:*` seconds (§6.1) | economy |
| I17 | `titan/event.sp:1204` | name-change sync | `players.name` (row 174) | players-chat |
| I18 | `titan/event.sp:1250` `SBPP_OnBanPlayer` | ban message on SBPP bans | `titan-admin` mirrors into `admin.ban` until SBPP is retired | server-admin |
| I19 | `core.sp:181-182`, `titan/chat/function.sp` | `say`/`say_team` command hooks (chat formatting, Plus tag input capture) | `titan-chat` is the only hook owner; Plus tag entry uses `TitanChat_CaptureInput` | players-chat |
| I20 | `core.sp:886` (commented out) | `tf_allow_server_hibernation` not forced off | `titan-api` forces it off by default (§4.3) | foundation |
| I21 | `titan/casino/poker.sp`, `titan/item/type/misc/cheatcode.sp` | — | `poker.sp`: dead (commented out in `titan/include.sp:190`), dropped. `cheatcode.sp`: never dispatched; finished as cheat codes (`store.use` kind `cheatCode`, model `CheatCode` replaces the legacy table `cheatcode`, sections `cheats`, effects in `titan-cheats`) | store |
| I22 | `titan/law/function.sp` `Client_CheckLaw` | `placement;N;scope` ignored (left out of the final condition); alive-count tokens (`teamalive;`, `redalive`, `enemyteamalive;` …) without a bare `alive`/`dead` never progressed | **Decision: the new engine evaluates both as written** (`lawextra.inc`). `game:backfill` lists every affected definition (`behaviourChanges`, `legacyBehaviourChanges()` in the contract) so content owners review or retire them before cutover | quests-law / challenges-contracts |

## 17. Risks and open points

Change streams, the latency of immediate actions, the cross-package foundation changes,
the legacy data backfill (`game:backfill`) and the other open points are in
[ARCHITECTURE-RISKS.md](ARCHITECTURE-RISKS.md).


## Foundation API (implemented)

This section is the reference for domain work. It describes what the foundation ships
(branch `pkg/game`) and the exact names domains call. Where the implementation differs
from the design above, the difference is listed at the end.

### Backend: handler registry (`apps/server/src/services/game/core/registry.ts`)

Each domain registers its behaviour in `services/game/<domain>/index.ts#register()`. The
pre-wired `services/game/index.ts` calls it once, before any route is served. Types are
declared first in `packages/game-contract/src/domains/<domain>.ts` (`defineEvent`,
`defineCounterPrefix`, `defineXpReason`, `defineSection`, `defineServerSection`). After
that, run `bun run game:gen-sp` and `bun run game:gen-docs`.

```ts
registerEvent(def, async (ctx: EventCtx, payload, session) => result)  // one handler per contract type
registerGameEventHandler(type, payloadSchema | null, handler)          // alias keyed by type name
registerCounterPrefix(prefix, async (ctx, entries: { key; parts; delta }[], window: { from; to }) => ({ ignored? }))
registerSnapshotSection(name, { load: async ({ steamId, userId, profile }) => body })  // deterministic loaders
registerSnapshotContributor(name, load)                                 // alias
registerServerSection(name, { load: async ({ server }) => body })       // bootstrap sections
registerRevWatch({ collection, sections, fields?, keyOf(doc) => { steamId? userId? } | null })
registerPlausibilityHook(type | "*", (ctx: PlausibilityCtx, payload) => void)  // throw GameRejection / GameRetry
// reward kernel plug-ins (core/rewards.ts)
registerXpBoostProvider(({ ctx, userId, reason, baseMilliXp }) => multiplier)
registerLevelUpHook(async (ctx, { userId, steamId, from, to }) => void)
registerRewardHandler("battlepassXp" | "chest", async (ctx, { reward, userId, steamId }) => result)
```

`EventCtx`:

| member | meaning |
|---|---|
| `session` | the event transaction. Every Mongoose call joins it, ambient or not. Still pass it explicitly (see `core/AUDIT.md`). |
| `server` | `{ _id, address, name, region, tags, trust, capabilities, budgets, devSteamIds }` |
| `install`, `eventId`, `gameEventId`, `type`, `occurredAt`, `receivedAt`, `sessionId` | envelope data. `gameEventId` is the `GameEvent._id`; wallet refs use it. |
| `steamId`, `userId`, `profile` | the acting player. Non-null for player events (`ensureGamePlayer`). |
| `rewards.grant(userId, Reward[], { reason })` | the only way to grant credits, gems, lucky coins, tokens, items, XP, battle-pass XP or chests. It writes ledger lines with `ref: GameEvent`, hot values, the `economy.levelUp` notice and budget usage. |
| `rewards.levelForScore(score)` | `{ level, progress }`. The level curve lives here. |
| `hot(steamId, path, value)` | patch a hot path of §12 (`wallet.*`, `profile.score`, …). Other paths throw. |
| `touch(steamId, ...sections)` | bump section revs after commit (cluster time). |
| `notice(steamId \| null, kind, data)` | delivered as `TitanAPI_OnNotice`. |
| `afterCommit(fn)` | Discord, HTTP, notifications. Never write to the database inside the event transaction for these. |
| `audit(fields)` | merged into `GameEvent.extra`. `{ clamped: true }` sets `GameEvent.clamped`. |
| `budget(field, amount)` | count value flow (`creditsOutCents`, `gemsOut`, `itemsOut`, `levelUps`, `newUsers`, `p2pTransfersCents`). A breach throws `BUDGET_EXCEEDED` and suspends the token (`newUsers`: rejects and alerts only). A limit of 0 forbids the flow. |
| `reject(code, msg?)`, `retry(code, retryAfterMs?)` | throw `GameRejection` (stored, permanent) or `GameRetry` (not stored). |

Errors (`core/errors.ts#toOutcome`):
- `GameRejection`, `InsufficientFunds`, `WalletError`, `ZodError`, and any error with a
  4xx `status` and a `CODE` string (the service error classes) become `rejected <code>`.
- `GameRetry` and transient Mongo errors become `retry`.
- Anything else becomes `retry INTERNAL`. After the type's `maxAttempts` it becomes
  `rejected INTERNAL`.

A handler's return value is validated against the type's `result` schema. A mismatch is
`rejected INVALID_RESULT`.

The foundation registers these handlers itself:
- `session.start` and `session.end` (presence, `ServerConnect`, `ServerDisconnect`);
- `player.settings.set` (per-key last-write-wins against `Profile.gameSettingsUpdatedAt`;
  flags accept `0`/`1`);
- `counters.delta` (merge, prefix dispatch, clamping);
- `debug.echo` (dev servers only);
- the `debug:` counter prefix (dev servers only);
- the `profile` and `settings` sections.

Testing:
- `services/game/testing/setup.ts#setupGameTests(extraModels?)` returns the app bound to
  `TEST_DATABASE_URL`, default `mongodb://127.0.0.1:27017/hype_test_game?replicaSet=rs0`.
- `clearGameDb()` resets the data between tests.
- `testing/sim.ts#createSimServer(app, { trust, devSteamIds })` returns a simulator with
  `connect`, `disconnect`, `mapChange`, `emit`, `counter`, `flushCounters`, `skipSeq`,
  `flush({ duplicate, dropResponse, concurrent, order, only, split })`, `drain`,
  `heartbeat`, `snapshot`, `revs`, `cloneInstall` and `reboot`.
- `testing/fixtures.ts` holds test-only event types.

Run the suites from `apps/server` with `bun test src/services/game`.

### HTTP (`/api/game/v1`, `Authorization: Bearer gs_…`)

| route | notes |
|---|---|
| `GET /ping` | `{ serverTime, server }`. The breaker probes this route. |
| `GET /bootstrap` | `{ serverTime, server, api: { events, tuning }, sections, flat, time }`. Supports `ETag`/304. `flat` holds the server sections as dot paths. |
| `POST /events:batch` (also `POST /events/batch`) | Body limit 256 KB and at most 200 events, otherwise 413. A bad shell is 400 `INVALID_BATCH`. 409 `INSTALL_BOUND` or `BOOT_SUPERSEDED`. Rate limit 120/min. |
| `GET /players/:steamId64/snapshot?sections=` | `{ steamId, userId, serverTime, revs, sections, flat }`. Supports `ETag`/304, with no `ETag` while a section is `UNAVAILABLE`. Private sections need presence on the calling server. 404 before the first `session.start`. |
| `POST /players:revs?wait&since` (also `POST /players/revs`) | `{ steamIds }` (≤ 101) → `{ revs }` for players present on the calling server; long-poll fields `cursor`, `version`, `wait` (docs/game/LONG-POLL.md) |
| `POST /players/:steamId64/motd-token` | Capability `sso`. Returns `{ url, expiresAt }`. `GET /public/motd/:token` creates a scoped session (`game-motd`, 2 h, read-only allow-list) |
| `POST /heartbeat`, `POST /seed`, `GET /rcon`, `POST /rcon/:id`, `GET /news`, `GET /version` | v1 paths of the legacy `/api/servers/game/*` (still served). v1 heartbeat also refreshes presence. The v1 RCON ack redacts tokens. `/connect`, `/disconnect`, `/playtime` are not in v1 (see §8). |
| `/admin/events`, `/admin/servers/:id/sync`, `POST /admin/servers/:id/trust`, `POST /admin/servers/:id/unsuspend`, `POST /admin/installs/:installId/bind` | cookie session + `requireRole("admin")` |
| domain routers | `routes/game/domains/<domain>.ts` (behind the Bearer middleware; `c.get("gameServer")`) |

Jobs (`jobs/pkg-game.ts`):
- `game-presence-sweep` runs every minute.
- `game-event-compact` runs hourly at :07.
- Domain jobs come from `services/game/<domain>/jobs.ts`.

`GAME_REV_WATCHER` (default on) starts the change-stream rev watcher; one replica is
enough (the production compose runs it on the scheduler only). The process starts it
before reporting ready, `GET /healthz` shows its state (`running` / `unavailable` →
`degraded`, never a 503: the poll bounds staleness) and SIGTERM closes it with the
jobs (`stopJobs()` aborts the game jobs) before Mongo disconnects (`lib/shutdown.ts`).
`/readyz` is 503 unless MongoDB is a writable replica-set primary (event transactions,
change streams).
`GAME_API_ALLOW_HTTP` allows plain HTTP in production (dev and test only).

### SourceMod: `include/titan/api.inc` (plugin `titan-api`, library `"titan-api"`)

```sourcepawn
// state / time
TitanApiState TitanAPI_GetState();   bool TitanAPI_IsOnline();   int TitanAPI_Now();
// players
bool TitanAPI_IsPlayerLoaded(int client);   bool TitanAPI_IsPlayerFromCache(int client);
bool TitanAPI_GetSteamId64(int client, char[] buffer, int maxlen);
bool TitanAPI_GetSessionId(int client, char[] buffer, int maxlen);
int  TitanAPI_FindClientBySteamId64(const char[] steamId64);
void TitanAPI_RefreshPlayer(int client, const char[] sections = "");
bool TitanAPI_GetSnapshot(int client);                       // refetch; TitanAPI_OnSnapshotReady follows
// snapshot reads (flattened dot paths; arrays also expose "<path>.length")
bool TitanAPI_GetInt(int client, const char[] path, int &value);
bool TitanAPI_GetBool(int client, const char[] path, bool &value);
bool TitanAPI_GetFloat(int client, const char[] path, float &value);
bool TitanAPI_GetString(int client, const char[] path, char[] buffer, int maxlen);
int  TitanAPI_GetArrayLength(int client, const char[] path);
JSON TitanAPI_GetJSON(int client, const char[] path);        // caller owns + deletes; null from cache
void TitanAPI_PatchLocal(int client, const char[] path, JSON value);
// server sections
bool TitanAPI_GetServerInt(const char[] path, int &value);
bool TitanAPI_GetServerString(const char[] path, char[] buffer, int maxlen);
JSON TitanAPI_GetServerJSON(const char[] path);
// settings (coalesced into player.settings.set)
bool TitanAPI_GetSetting(int client, const char[] key, int &value);
bool TitanAPI_GetSettingString(int client, const char[] key, char[] buffer, int maxlen);
void TitanAPI_SetSetting(int client, const char[] key, int value);
void TitanAPI_SetSettingString(int client, const char[] key, const char[] value);
// events (payload serialised immediately; caller still deletes it)
bool TitanAPI_Emit(int client, const char[] type, JSONObject payload, TitanEmitFlags flags = TitanEmit_Default);
bool TitanAPI_EmitEx(int client, const char[] type, JSONObject payload, TitanEmitFlags flags, char[] eventIdOut, int len);
bool TitanAPI_EmitWithCallback(int client, const char[] type, JSONObject payload, TitanEmitFlags flags, TitanResultCallback cb, any data = 0);
bool TitanAPI_QueueEvent(const char[] type, const char[] steamId64, JSONObject payload);  // "" = server-scoped
void TitanAPI_FlushNow();
// hot counters
void TitanAPI_AddCounter(int client, const char[] key, int delta);
int  TitanAPI_GetPendingCounter(int client, const char[] key);
void TitanAPI_FlushCounters(int client = 0, bool urgent = false);
// reads + text
void TitanAPI_Get(const char[] path, StringMap query, TitanHttpCallback cb, any data = 0, int cacheSeconds = 0, int waitSeconds = 0, int freshSeconds = 0);
void TitanAPI_SanitizeRemoteText(char[] text, int maxlen);
// forwards
TitanAPI_OnReady(); TitanAPI_OnStateChanged(old, new); TitanAPI_OnBootstrap();
TitanAPI_OnPlayerLoaded(client, fromCache); TitanAPI_OnPlayerSectionUpdated(client, section);
TitanAPI_OnPlayerUnloading(client, mapChange); TitanAPI_OnSnapshotReady(client, JSONObject sections);
TitanAPI_OnEventResult(eventId, type, steamId64, TitanEventStatus status, code, JSONObject result);
TitanAPI_OnNotice(client, kind, JSONObject data);
```

`TitanEmitFlags`:
- `TitanEmit_Immediate = 1`: flush now, with a 60 s deadline.
- `TitanEmit_FailIfOffline = 2`: refused while degraded or misconfigured.
- `TitanEmit_ServerScoped = 4`: the event has no player (client 0).

The generated `include/titan/events/<domain>.inc` defines, for each type:
- `TITAN_EV_<TYPE>` (the type name);
- `_CLASS`;
- `_FLAGS` (the flags to emit it with);
- `TITAN_COUNTER_<PREFIX>`;
- `TITAN_XP_<REASON>` (`"xp:<reason>"`).

Frozen domain interfaces:
- `include/titan/law.inc`: `Titan_OnLaw`, `Law_Progress`, `LAW_*` codes and the
  compiled-filter stocks `Law_CompileFilter`, `Law_CompiledMatches`, `Law_FilterMatches`
  and `Law_CurrentWave`;
- `hud.inc`: `TitanHud_SetPanelLine`, `TitanHud_ClearPanel`, `TitanHud_OnPanelRefresh`;
- `economy.inc`: `TitanEconomy_AwardXP`, `TitanEconomy_GetLevel`,
  `TitanEconomy_GetMultiplier`, `TitanEconomy_OnLevelUp`;
- `chat.inc`: `TitanChat_CaptureInput`, `TitanChat_CancelCapture`.

The shared stocks are in `include/titan/common/{string,number,format,time,handle,entity,tf2,color,particle,chat,motd,stocks}.inc`
(prefix `Titan_`).

Admin commands (root): `sm_titanapi_status`, `sm_titanapi_flush`, `sm_titanapi_reload`,
`sm_titanapi_selftest [n]`.

Build:
- `scripts/game/compile.sh` (also at `game/scripts/compile.sh`) compiles every plugin in
  `game/plugins.txt`. Flags: `--each-standalone`, `--version`, `--out`.
- `scripts/game/lint.sh` runs the lint checks.
- CI is `.github/workflows/game.yml`.

### Differences from the design above

- **Flag values.** `TitanEmitFlags` uses explicit values `1/2/4`. spcomp 1.12 rejects
  the enum multiplier `(<<= 1)` as deprecated when warnings are errors.
- **SQLite storage.** No value is stored as `''` or `0` instead of `NULL`, because DBI has
  no `BindNull`. The snapshot cache is `snapshot_cache` (section, rev) plus
  `snapshot_values` (one row per flat path), not one JSON body per section. This avoids
  big string buffers. The schema version is kept in `schema_version` and applied by
  numbered migrations.
- **Chain links.** `prev_seq` links only to a predecessor that is still queued. Once every
  earlier row of the player has a terminal answer, the next row starts a new chain
  (`prevSeq: null`). Otherwise, a head the server already forgot (GameEvent TTL) would
  block the player for 15 min.
- **Map-change timeout.** `session.end {reason:"mapchange-timeout"}` uses `occurredAt =
  now`, not `map_end_at`, so the per-install monotonic clock rule (§5.1) always holds.
  `sessionSeconds` still ends at `map_end_at`.
- **`session.start` timing.** `session.start` is flushed at once but has no 60 s deadline:
  an expired `session.start` would strand the session.
- **Flattening.** The server flattens snapshots and bootstrap sections (`flat`), because
  ripext cannot tell JSON value types apart. `TitanAPI_GetJSON` walks the live sections
  and returns null for players loaded from cache.
- **Corroboration.** Corroboration uses the latest heartbeat if it is less than 10 min
  old, otherwise 0 players. Up to 2 sessions are always allowed.
- **Include order.** `compile.sh` passes the SourceMod include dir before
  `scripting/include`, so a repo copy can never shadow a SourceMod 1.12 core include (the
  SourceMod 1.10 copies were moved to `scripting/legacy/include`).
- **Config template name.** The config template is `configs/titan/api.example.cfg`, the
  §3 name. The real `api.cfg` is gitignored. The brief's `api.cfg.example` is not created.
- **Plugin SQLite opening.** SQLite is opened with `SQLite_UseDatabase("titan_local")`,
  as §4.1 specifies, so no `databases.cfg` entry is needed. All access is synchronous on
  the main thread, as §4.1 specifies. The work-package brief asked for threaded
  `Database.Connect("titan-local")`, but §4.1 and review finding P1-10 reject that.
