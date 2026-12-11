# inter·punct bot

A Discord bot: welcome and goodbye messages, autodelete, tickets, quickrank, emoji restrictions, custom commands, speedrun.com lookups and a collection of games. Commands work as slash commands and as `ip!` text commands.

**Using the bot:** see [interpunct.info](https://interpunct.info/) for the commands, setup guides and the invite link. The rest of this file is for working on the code.

## Layout

| path                           | what                                                                                                                                                 |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/edge/`                    | the edge: the only process that has the bot token. Runs the gateway shards and a REST proxy with a policy; bot processes connect to it.              |
| `index.ts`, `bot.ts`, `src/`   | the bot (TypeScript, Node 24): discord.js fed by the edge, plus an `@discordjs/core` adapter in `src/transport/`                                     |
| `src/launcher.ts`              | production entry: starts the bot processes and restarts any that exits                                                                               |
| `src/db.ts`, `src/Database.ts` | knex over Postgres (production) or SQLite (development and tests); migrations in `migrations/`                                                       |
| `src/commands/`, `messages.ts` | commands on the old text/slash router (`src/NewRouter.ts`)                                                                                           |
| `src/fancy/`                   | commands on libfancy, the newer framework                                                                                                            |
| `src/docs/`                    | generates the website's command pages from the command definitions                                                                                   |
| `tests/`                       | scenario tests: the real bot against a fake Discord ([`tests/README.md`](tests/README.md))                                                           |
| `website/`                     | the Astro site at interpunct.info ([`website/README.md`](website/README.md))                                                                         |
| `nix/`, `flake.nix`            | the Nix package, NixOS module, monitoring and the production host ([`plans/deploy-runbook.md`](plans/deploy-runbook.md))                             |
| `plans/`                       | where the project is going ([`plans/modernization.md`](plans/modernization.md)) and the cleanup in progress ([`plans/cleanup.md`](plans/cleanup.md)) |
| `tools/assetmanager/`          | renders the emoji and game images and uploads emojis ([`tools/assetmanager/README.md`](tools/assetmanager/README.md))                                |

Contributor rules (tests first, small commits, formatting) are in [`CLAUDE.md`](CLAUDE.md).

## Setup

Requires Node 24 (`.nvmrc`; `nix develop` gives you one).

```bash
git clone https://github.com/pfgithub/interpunctbot
cd interpunctbot
npm ci
```

## Tests

No Discord account or token needed: the tests run the real bot against a fake Discord.

```bash
npm test                                          # builds, then runs every test (~2 min on 4 cores)
npx vitest run tests/scenarios/autodelete.test.ts # one file (also builds first)
TEST_PG_URL=postgres://… npm test                 # the same on Postgres (CI runs both)
npm run lint                                      # eslint + type-check of the bot, tests and tools
npm run knip                                      # unused files and dependencies
npm run format:check                              # prettier (npm run format fixes)
```

## Running the bot locally

1. **Create a test bot.** In the [Discord developer portal](https://discord.com/developers/applications), create an application. Under _Bot_, copy the token and turn on the _Server Members_ and _Message Content_ privileged intents (the bot asks for both). Under _OAuth2_, generate an invite URL with the `bot` and `applications.commands` scopes and invite the bot to a test server.

2. **Configure.** Both files are git-ignored.

    ```bash
    cp config/knexfile.example.json config/knexfile.json # SQLite in ./data.db
    cp config/config.example.json config/config.json
    ```

    In `config/config.json`, put your Discord user id in `owners` (owner-only commands such as `ip!restart`) and remove the placeholder entries you don't need. Slash commands are only registered from a development bot when `slashCommandServer` is set. Note that they are then registered globally on that application, so use a separate test application.

3. **Build and create the database.**

    ```bash
    npm run build             # or npm run build-watch in another terminal
    node built/src/migrate.js # runs the migrations against config/knexfile.json
    ```

4. **Start the edge and the bot.**

    ```bash
    DISCORD_TOKEN=your-bot-token npm run run-built
    ```

    `npm run run-built` is `scripts/dev.sh`: it starts the edge (`built/src/edge/main.js`, which gets the token) and one bot process (`built/index.js`, which doesn't) connected over unix sockets in a temporary directory. Stop it with Ctrl+C. Restart it to load a new build (the bot doesn't reload code); under `dev.sh`, `ip!restart` just stops the bot.

## Website

```bash
npm run website:build                            # the full build → website/dist
npm run docs:gen && npm --prefix website run dev # live preview at localhost:4321
```

## Deploying

Production is a NixOS server built from this repository's flake. Pushes to `main` don't deploy; the `production` branch and the manual Deploy workflow do. See [`plans/deploy-runbook.md`](plans/deploy-runbook.md).

The bot isn't released or published, so `package.json`'s version stays at 1.0.0 (the Nix packages take it from there); a deploy is identified by its commit (`interpunct_build_info` in the metrics, the deploy history on the server).
