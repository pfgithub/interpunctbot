# inter·punct bot

A Discord bot: welcome and goodbye messages, autodelete, tickets, quickrank, emoji restrictions, custom commands, speedrun.com lookups and a collection of games. Commands work as slash commands and as `ip!` text commands.

**Using the bot:** see [interpunct.info](https://interpunct.info/) for the commands, setup guides and the invite link. The rest of this file is for working on the code.

## Layout

| path                                    | what                                                                                                                                                 |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/edge/`                             | the edge: the only process that has the bot token. Runs the gateway shards and a REST proxy with a policy; bot processes connect to it.              |
| `src/bot/main.ts`, `src/`               | the bot (TypeScript, Node 24): `@discordjs/core` over the edge's gateway and REST (`src/bot/connection.ts`), our own guild state in `src/transport/` |
| `src/launcher.ts`                       | production entry: starts the bot processes and restarts any that exits                                                                               |
| `src/db/knex.ts`, `src/db/guild-row.ts` | knex over Postgres (production) or SQLite (development and tests); migrations in `migrations/`                                                       |
| `src/bot/framework/`                    | the command framework ([`plans/framework.md`](plans/framework.md))                                                                                   |
| `src/bot/features/`                     | every feature: its commands, buttons, timers and docs                                                                                                |
| `src/docs/`                             | the docs pages registry and DG markup; generates the website's command pages from the command definitions                                            |
| `tests/`                                | scenario tests: the real bot against a fake Discord ([`tests/README.md`](tests/README.md))                                                           |
| `demo/`                                 | `npm run demo`: the bot in a Discord-like page, scripted flows, before/after ([`demo/README.md`](demo/README.md))                                    |
| `website/`                              | the Astro site at interpunct.info ([`website/README.md`](website/README.md))                                                                         |
| `nix/`, `flake.nix`                     | the Nix package, NixOS module, monitoring and the production host ([`plans/deploy-runbook.md`](plans/deploy-runbook.md))                             |
| `plans/`                                | open work ([`plans/roadmap.md`](plans/roadmap.md)), design references and runbooks                                                                   |
| `assets/`                               | source art for the game emojis ([`assets/README.md`](assets/README.md))                                                                              |

Contributor rules (tests first, small commits, formatting) are in [`CLAUDE.md`](CLAUDE.md).

## Setup

Requires Node 24 (`.nvmrc`; `nix develop` gives you one) with npm 11.11 or newer (Node 24.14.1 and later ship it).

```bash
git clone https://github.com/pfgithub/interpunctbot
cd interpunctbot
npm ci
```

Install with `npm ci`, which installs exactly what `package-lock.json` lists and never changes it. Use `npm install` only to add, remove or update a dependency, and then with npm 11.11 or newer: older npm (npm 10, and npm 11 before 11.11) drops the `"libc"` fields of the platform packages from the lockfile.

**On Windows**, pick one side per clone and stay on it:

- **WSL:** work from a WSL shell (Windows Terminal → Ubuntu, or VS Code "Connect to WSL") with Linux Node 24 (`node -p process.platform` prints `linux`; nvm or fnm read `.nvmrc`), with the clone in the Linux filesystem. Everything works there, the bot included.
- **Native Windows:** the clone on a Windows drive, from cmd or PowerShell. Only for the tests and the docs/website workflow; the bot itself runs on Linux/WSL only.

Don't mix them on one folder: `npm ci` from a Windows shell in a `\\wsl.localhost\…` folder runs Windows npm, which can't build there and leaves Windows binaries in `node_modules`. If that happened, delete `node_modules` and run `npm ci` again from the side you use.

## Tests

No Discord account or token needed: the tests run the real bot against a fake Discord.

```bash
npm test                                          # builds, then runs every test (~2 min on 4 cores)
npx vitest run tests/scenarios/autodelete.test.ts # one file (also builds first)
TEST_PG_URL=postgres://… npm test                 # the same on Postgres (CI runs both)
npm run lint                                      # eslint + type-check of the bot, tests, tools and demo
npm run knip                                      # unused files, dependencies and exports
npm run format:check                              # prettier (npm run format fixes)
```

## Running the bot locally

1. **Create a test bot.** In the [Discord developer portal](https://discord.com/developers/applications), create an application. Under _Bot_, copy the token and turn on the _Server Members_ and _Message Content_ privileged intents (the bot asks for both). Under _OAuth2_, generate an invite URL with the `bot` and `applications.commands` scopes and invite the bot to a test server.

2. **Configure.** Both files are git-ignored.

    ```bash
    cp config/knexfile.example.json config/knexfile.json # SQLite in ./data.db
    cp config/config.example.json config/config.json
    ```

    `config/config.json` (read by `src/config.ts`) works as copied. The keys:

    | key                      | what                                                                                                                                                                                                                                                                |
    | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
    | `owners`                 | Discord user ids allowed to run owner-only commands such as `ip!restart`; put yours here                                                                                                                                                                            |
    | `testing.users`          | bot user ids whose messages the bot answers anyway (it ignores bots otherwise)                                                                                                                                                                                      |
    | `syncSlashCommands`      | optional; `true` makes a development bot register its slash commands (globally, so use a separate test application). Production bots always do                                                                                                                      |
    | `listings`               | optional; `{"top.gg": "token", "discord.bots.gg": "token"}` to publish server counts to bot lists (production reads them from systemd credentials instead)                                                                                                          |
    | `reconcileRemovedGuilds` | optional; `"on"` (default), `"dry-run"` or `"off"`: whether the bot looks at startup for servers it was removed from while it was down, and schedules their data's deletion ([`plans/deploy-runbook.md`](plans/deploy-runbook.md), "Removed-server reconciliation") |

3. **Build and create the database.**

    ```bash
    npm run build
    node built/src/migrate.js # runs the migrations against config/knexfile.json
    ```

4. **Start the edge and the bot.**

    ```bash
    npm run build && DISCORD_TOKEN=your-bot-token scripts/dev.sh
    ```

    `scripts/dev.sh` starts the edge (`built/src/edge/main.js`, which gets the token) and one bot process (`built/src/bot/main.js`, which doesn't) connected over unix sockets in a temporary directory. Stop it with Ctrl+C. Restart it to load a new build (the bot doesn't reload code); under `dev.sh`, `ip!restart` just stops the bot.

## npm scripts

| script                    | what                                                                                                                                                                                                                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `build`                   | compile with tsc into `built/`                                                                                                                                                                                                                                                  |
| `demo`                    | the bot against a fake Discord in a Discord-like page, flows, two builds side by side ([`demo/README.md`](demo/README.md))                                                                                                                                                      |
| `demo:fonts`              | copy Discord's fonts into `demo/fonts/` (git-ignored) for the demo and the editor ([`demo/README.md`](demo/README.md))                                                                                                                                                          |
| `editor`                  | the components editor alone, without the demo's bots (`demo/editor.ts`)                                                                                                                                                                                                         |
| `test`                    | the whole test suite (it builds first)                                                                                                                                                                                                                                          |
| `coverage`                | the suite with coverage of the test code and the bot processes, merged into `coverage/` ([`tests/README.md`](tests/README.md#coverage))                                                                                                                                         |
| `lint`                    | `lint:eslint` (eslint over everything, no warnings allowed) `typecheck` (tsc over the bot, the tests, the tools, the demo, and the scripts and migrations with `tsconfig.js.json`) and `lint:imports` (no import cycles in `src/`, and its layers: `scripts/check-imports.mjs`) |
| `knip`                    | unused files, dependencies and exports (the framework API in `src/bot/framework/index.ts` counts as used)                                                                                                                                                                       |
| `format`, `format:check`  | prettier: rewrite, or only check                                                                                                                                                                                                                                                |
| `docs:record`, `docs:gen` | the website's generated parts: record help's panels and the example flows on the bot, generate the pages from `built/` ([`website/README.md`](website/README.md))                                                                                                               |
| `website:build`           | both, then the whole site into `website/dist` and a link check                                                                                                                                                                                                                  |

Every script works on Windows (cmd or PowerShell) as well as Linux, macOS and WSL. Running the bot itself (`scripts/dev.sh`) needs Linux or WSL. `docs:record` and `coverage` set their environment variable through `scripts/vitest-with-env.mjs`, since cmd has no `VAR=value command`.

## Other scripts

| path                     | what                                                                                                                                                                       |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/dev.sh`         | run the edge and one bot process from `built/` (needs `DISCORD_TOKEN`)                                                                                                     |
| `scripts/agent/`         | lets a Claude Code cloud session reach a server over SSH through its HTTPS proxy and deploy a test VM; the server side is `nix/agent-access.nix` (runbook: "Agent access") |
| `tools/coverage-report/` | the second half of `npm run coverage`                                                                                                                                      |

## Preview the docs

These commands work the same on Windows (cmd or PowerShell) and on Linux or WSL, from the repository root after `npm ci`:

```bash
npm run website:build        # the full build → website/dist (also installs the website's packages)
npm run build && npm run docs:gen  # after changing a command or docs page: regenerate the pages
npm run docs:record                # after changing what help or an example flow's command shows
```

`docs:record` runs /help for every topic page and the example flows (`demo/flows/examples/`) against the real bot and a fake Discord, like the tests, and draws them as the demo does; it needs no Discord account.

## Deploying

Production is a NixOS server built from this repository's flake. Pushes to `main` don't deploy; the `production` branch and the manual Deploy workflow do. See [`plans/deploy-runbook.md`](plans/deploy-runbook.md).

The bot isn't released or published, so `package.json`'s version stays at 1.0.0 (the Nix packages take it from there); a deploy is identified by its commit (`interpunct_build_info` in the metrics, the deploy history on the server).
