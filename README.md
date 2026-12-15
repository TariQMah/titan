<p align="center">
  <a href="https://titan.tf">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset=".github/banner-dark.png" />
      <img src=".github/banner.png" alt="titan.tf. Hang out, and have fun." width="100%" />
    </picture>
  </a>
</p>

<p align="center"><img src="apps/web/public/brand/kit/icon/titan-icon-blue.png" width="96" alt="" /></p>
<h1 align="center">titan.tf</h1>

<p align="center">
  Hang out, and have fun. A constantly evolving network of custom
  <a href="https://teamfortress.com">Team Fortress 2</a> servers, home to over 470,000 players
  since the first Titan.
</p>

<p align="center">
  <a href="https://titan.tf"><img src="https://shieldcn.dev/badge/Website-titan.tf-B8383B.svg?logo=steam&logoColor=white" alt="Website" /></a>&nbsp;
  <a href="https://titan.tf/docs"><img src="https://shieldcn.dev/badge/Docs-titan.tf%2Fdocs-3F7397.svg?logo=readthedocs&logoColor=white" alt="Docs" /></a>&nbsp;
  <a href="https://titan.tf/discord"><img src="https://shieldcn.dev/badge/Discord-Join-E7B53B.svg?logo=discord" alt="Discord" /></a>&nbsp;
  <a href="https://titan.tf/patches"><img src="https://shieldcn.dev/badge/Patch-notes-729E42.svg?logo=git&logoColor=white" alt="Patch notes" /></a>&nbsp;
  <a href="LICENSE"><img src="https://shieldcn.dev/badge/License-AGPL--3.0-4BDEFF.svg" alt="License: AGPL-3.0" /></a>
</p>

## What is titan.tf?

Titan is a network of original, custom and constantly evolving
[Team Fortress 2](https://teamfortress.com) servers, and the website its players call home.
Play on the servers, then carry on at titan.tf: your items and progress are the same on the
website and on every server.

This repository is **Titan v3** (code name **hype**): the whole of titan.tf rebuilt in
TypeScript. One codebase for the website, the game servers and every app. It replaces the PHP
site of Titan 2.

## What's inside

| Folder | What it is |
| --- | --- |
| `apps/web` | **Website.** The site players use, with servers, shop, market, arcade, forum and profiles. Staff get their console at `/admin`. Built with Next.js. |
| `apps/server` | **API.** One REST API for every client, plus jobs and the Game API. Hono on Bun, with MongoDB. |
| `game/` | **Game servers.** The TF2 server tree and 31 `titan-*` SourceMod plugins ([README](game/README.md)). |
| `apps/fumadocs` | **Docs.** Help, rules, commands and FAQ. |
| `apps/desktop` | **Desktop launcher.** Installs Titan's custom content, lists servers and launches TF2. Built with Tauri ([README](apps/desktop/README.md)). |
| `apps/native` | **Mobile app.** The site in your pocket, with push. Built with Expo. |
| `apps/extension` | **Browser extension.** Player counts, balances and unread count in the toolbar ([README](apps/extension/README.md)). |
| `apps/trade-bot` | **Trade bot.** Steam bot that takes TF2 keys as payment for Titan+ ([README](apps/trade-bot/README.md)). |
| `apps/discord-bot` | **Discord bot.** Slash commands on the community Discord for leaderboards, ranks and account linking ([README](apps/discord-bot/README.md)). |

Shared code lives in `packages/`: database models and the wallet (`db`), Steam sign-in and
roles (`auth`), shared types (`contracts`), UI components (`ui`), the Game API contract
(`game-contract`), the Titan 2 import (`migrate`) and the TF2 pieces for equipped items, HUDs
and 3D class models (`tf-equipped`, `tf-hud`, `tf-stage`).

## Quick start

You need **Bun 1.4.5**, **Node 24.22.3** and **MongoDB 8 running as a replica set**, plus an
`apps/server/.env` file. [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md#prerequisites) has the
MongoDB command and the five values that file needs.

```bash
bun install
bun run db:seed:demo   # demo players, items, servers and forum threads
bun run dev:server     # API on :3000
bun run dev:web        # site on http://localhost:3001
```

Open <http://localhost:3001>. To browse signed in without Steam, mint a session for a demo
player as described in [docs/TESTING.md](docs/TESTING.md).

## Everyday commands

| Command | Does |
| --- | --- |
| `bun run dev` | Every app that has a dev script |
| `bun run check` / `bun run fix` | Lint and format check, or apply the fixes |
| `bun run check-types` | Type check every package |
| `bun run check:hygiene` | Repository gate for secrets, binaries, pins and supply chain |
| `bun run test` | Every unit and integration suite (needs the replica set) |
| `bun run test:e2e` | Playwright against production builds and a seeded database |
| `bun run game:compile` | Compile the SourceMod plugins |

Every script, env file and test suite is in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Deploy

A push to `main` ships itself. The production server watches `main`, runs the checks, builds
the images, dumps the database, switches over, checks health and rolls back by itself if that
fails. The deploy pieces and the production checklist are in
docs/ops/production.md.

## Contributing

Read [docs/CONVENTIONS.md](docs/CONVENTIONS.md) before you change code, then
[CONTRIBUTING.md](CONTRIBUTING.md). Report security issues through [SECURITY.md](SECURITY.md).

## Useful links

- [Website](https://titan.tf) · [Docs](https://titan.tf/docs)
- [Patch notes](https://titan.tf/patches) · [Developer blog](https://titan.tf/blogs)
- [Discord](https://titan.tf/discord)
- [Issues and suggestions](https://github.com/TitanTF/Issue-Tracking)

#### Three generations of Titan

- **Titan 1**: the first website ([Titan1](https://github.com/TitanTF/Titan1))
- **Titan 2**: the PHP website ([Website](https://github.com/TitanTF/Website)) and the game servers ([Server](https://github.com/TitanTF/Server))
- **Titan 3**: this repository

## License

The site, server and app code is licensed under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0-only). The game server plugins in `game/` are licensed under the [GNU General Public License v3.0](game/LICENSE) (GPL-3.0-only), the licence SourceMod plugins use.

Not covered by either licence:

- **The titan.tf name and logo.** The licences cover the code. They grant no right to the titan.tf name, the logo in [`apps/web/public/brand`](apps/web/public/brand) or other titan.tf marks. A fork offered to the public must use its own name and logo and must not suggest that it is the official titan.tf service.

- **Valve's Team Fortress 2 content.** Team Fortress 2 and its art are trademarks and copyright of Valve Corporation; titan.tf is not affiliated with or endorsed by Valve. Valve's game files (models, materials, fonts) are not in this repository: the ones the project uses are listed in [`scripts/valve-assets/manifest.json`](scripts/valve-assets/manifest.json) and fetched at build or deploy time (`bun scripts/valve-assets/fetch.ts`). The pictures made from the game (renders, item icons, map views) are Valve's art used as fan content; each one is credited in [`apps/web/ART-CREDITS.md`](apps/web/ART-CREDITS.md) and [`apps/web/public/arcade/fortune/ART-CREDITS.md`](apps/web/public/arcade/fortune/ART-CREDITS.md).
- **Third-party code and fonts** keep their own licences: vendored game plugins and includes, listed in [`docs/game/VENDOR.md`](docs/game/VENDOR.md), and the notices the apps ship.

---

<sub>
  <p align="center">A continuously evolving universe of Team Fortress 2 community servers, redefining what servers can achieve.</p>
</sub>
