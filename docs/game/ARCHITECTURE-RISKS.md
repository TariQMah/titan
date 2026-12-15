# Game layer architecture: risks and open points (§17)

Section 17 of [ARCHITECTURE.md](ARCHITECTURE.md); the section numbers (§) point there.

- **Change streams** need the replica set, which exists in dev and prod. If they are
  disabled, staleness is bounded by the `hot` values, the 20 s rev poll (handler-touched
  sections) and the 10 min ETag revalidation (website changes).
- **Latency for "imm" actions.** A purchase, consume or casino round costs one round-trip
  (target p95 < 300 ms) and is applied within 60 s or not at all. Plugins show a
  "processing…" hint and must never apply the effect before `applied`.
- **Cross-package foundation changes.** The design touches files owned by other packages:
  `GameServer` and `serverFromToken`/`rotateServerToken` (servers), `Profile` LWW maps and
  the settings route (core), `lib/http.ts` and the Better Auth session `scope` (core/auth),
  `createDb` and `lib/tx.ts` (db). They are additive and done once by the foundation, with
  the owning package's tests still green; domains never edit them.
- **Mongoose ALS internals.** `ambientSession()` reads Mongoose's transaction ALS store; a
  Mongoose upgrade must keep the pinned unit test green.
- **Legacy data backfill.** The generic migration (`packages/migrate`) imports every table
  named by a `*LegacyTableMap` of `@hype/db` and keeps unmapped columns under
  `legacyExtra.<column>`. Game tables with their own map: `bounty` (`gameCasinoLegacyTableMap`),
  `law_spawn` (`gameEconomyLegacyTableMap`), `welcome` and `file`
  (`gameServerAdminLegacyTableMap`), `job_reward` (`gameChallengesContractsLegacyTableMap`).
  The game columns of website-owned tables (`quest`, `job`, `job_task`,
  `challenge_community`, `challenge`) are turned into the game models by the idempotent
  backfill `bun run --cwd apps/server game:backfill` (`scripts/game-backfill.ts`, which runs
  `services/game/quests-law/import.ts` and `services/game/challenges-contracts/import.ts`):
  `GameQuestDef` + `Quest.filter`, `Contract` text + `GameContractMeta`, `ContractTask`
  template law data + `filter`, `GameCommunityLaw`, `Challenge.filter`, and the team
  mission pool (`GameMissionDef`, below). Run it after every migration run, before cutover
  (`--dry-run` only counts the rows it would read); it reports unknown legacy parameter
  tokens and rows whose `law_module` is missing. It is never run from the plugin.
  **Team missions and the `mission` name clash:** the game's team mission table is also
  called `mission` (`name`, `points`, `score`, `law_module`, `enabled`, `gamemode`, `map`,
  `law_parameters`), while the inferred website schema maps `mission` to MvM completions
  (`statsLegacyTableMap` → `mvm_mission_completions`). The two shapes share no column, so a
  dump holding the team table lands there with every column under `legacyExtra` and no
  `steamId`. `importMissionDefs` recognises exactly those rows (`legacyExtra.law_module` +
  `legacyExtra.name`, no `steamId`), upserts `GameMissionDef` with key `legacy-<id>` (law
  code from `LawModule.legacyId`, `filter` from `law_parameters`, pool selectors `gamemode`
  and `map` copied verbatim, `enabled` kept), and deletes the misplaced copy so it does not
  pollute MvM statistics. Real completions are never touched, and with an MvM-completion
  dump the step finds nothing. Rows with an unknown `law_module` stay in place for a re-run.
  The migration reports these rows as invalid completions (no `steamId`/`time`); that is
  expected. In-flight `job_run_task` rows are not carried over (open contract runs restart).
- **Third-party plugins** that write MySQL themselves (weddings, calladmin, and SBPP until
  it is retired) are out of scope for the inventory; the weddings plugin's marriages,
  divorces and couple scores still reach the site through titan-chat's relay events
  (`social.wedding` / `social.divorce` / `social.coupleScore` → `Marriage`). They still share SourceMod's single DB
  thread, which is why `titan-api` uses synchronous SQLite (§4.1).
- **Budgets need tuning.** The default budgets (§9.2) are deliberately conservative; the
  first weeks after cutover need a review of `GameServerBudget` against real traffic so that
  legitimate busy evenings do not suspend official servers.
- **Bans while degraded** (§7.5): a banned player with no cached `bans` section can join
  during an API outage until the background retry gets the answer (then kicked); each
  skipped check is logged (`banCheckSkipped`) for review. Fail closed (10 to 13 Dec 2026)
  kicked every player whenever the answer was missing, including on a dev-trust server.
- **Cutover.** Run `titan-api` and the new plugins on one staging server against the API
  while the legacy `core.smx` runs elsewhere. Then switch servers one by one (each server
  needs its own token, a fresh `titan_local.sq3` and the right trust tier). Legacy
  `core.sp`/`titan-core.sp` are removed after the last server switches; SBPP is retired at
  the same time.
