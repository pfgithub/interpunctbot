# Cleanup D4.1: root sources under `src/`, loose files sorted

Branch `claude/cleanup-D4.1`, cut from `main` at `b4104c1`. Layout only: no behaviour change. Checks ran on Node 24.22.3 (from the flake's nixpkgs; the container's node is 22).

## Moves

| from                                                                                 | to                                  | why there                                                                                                |
| ------------------------------------------------------------------------------------ | ----------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `index.ts`                                                                           | `src/bot/main.ts`                   | the bot process's entry; `plans/cleanup.md`'s target layout names `src/bot/main.ts`                      |
| `bot.ts`                                                                             | `src/bot/connection.ts`             | the edge gateway, REST, `core` and `guildState`. `src/bot.ts` would sit beside the `src/bot/` folder     |
| `words.json`                                                                         | `src/bot/features/games/words.json` | randomword's data, next to `goi.json` (read with `appPath`, packaged by nix the same way)                |
| `src/durationFormat.ts`, `src/editInterval.ts`, `src/mentions.ts`, `src/safekeys.ts` | `src/lib/`                          | small helpers the bot's code shares, like the rest of `src/lib` (nothing in `src/edge` uses them)        |
| `src/collectors.ts`                                                                  | `src/bot/framework/collectors.ts`   | the process's transient-collector instance, beside `runtime.ts` (the framework's other process instance) |

`messages.ts` no longer exists. Commits: one move-only commit per group (100% renames), each followed by an import/path fix commit. The move-only commits don't build on their own, as the task asked.

## Paths that changed

- `tsconfig.json`: `include` is `src/**/*` alone, and `rootDir: "."` is set explicitly, so the rest of `built/` keeps its paths (`built/src/launcher.js`, `built/src/migrate.js`, `built/src/edge/main.js`). Without it tsc would make `src/` the root and move everything.
- The built entry is `built/src/bot/main.js`: `package.json` `main` (so `node built --gen-docs` and `docs:gen` still work), `src/launcher.ts` (forks it), `scripts/dev.sh`, `tests/harness/start-bot.ts`, `tests/scenarios/registration-order.test.ts`, `nix/package.nix` (`interpunct-shard` wrapper). Production runs `built/src/launcher.js` (systemd `ExecStart` in `nix/module.nix`, unchanged), which forks the new path through `appPath`.
- `nix/package.nix` and `nix/website.nix` filesets drop `index.ts`, `bot.ts`, `words.json` (all under `../src` now); the package copies `src/bot/features/games/{goi,words}.json`.
- `docs:gen` and `nix/website.nix` run `node built/src/bot/main.js --gen-docs website`: `node built` resolved to `built/index.js` (a directory's `index.js`; the root `package.json`'s `main` doesn't apply to `built/`). The first website build after the move failed on this; fixed in its own commit.
- `package.json` `lint:eslint`, `knip.json` `project`, `.prettierignore`, `website/scripts/check-links.mjs` (source list is `src/` alone).
- Code comments, `README.md`, `CLAUDE.md`, `tests/README.md`, `plans/framework.md` (current-layout lines).
- `tests/harness/start-bot.ts` falls back to `built/index.js` when `built/src/bot/main.js` is missing, so the demo can still run a git ref from before this layout (before/after demos). The only code addition.

Not changed: `.github/workflows` and `demo/`, `tools/` (no references), and the plans' audit tables that cite old line numbers (`index.ts:781` etc. in `plans/framework.md`, `plans/docs-content.md`, `plans/modernization.md`): they record what the code was when audited. `plans/cleanup.md` not edited (orchestrator's).

## Loose files left at the top of `src/`

No obvious existing home; listed for the final review:

| file                                                       | why left                                                                                                                       |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `log.ts`, `metrics.ts`, `config.ts`, `paths.ts`            | shared by the edge, the launcher, `migrate.ts` and the bot; `src/lib` is bot-side only, and there's no shared folder           |
| `Database.ts`, `db.ts`, `migrate.ts`                       | storage: the target layout's `src/bot/storage/` doesn't exist yet (no new folders in this task)                                |
| `dispatcher.ts`, `SlashCommandManager.ts`                  | the bot process's message and interaction wiring; `src/bot/` beside `main.ts` or `src/bot/framework/` both fit, so not obvious |
| `launcher.ts`                                              | its own process entry (production `ExecStart`)                                                                                 |
| `processStats.ts`                                          | launcher ↔ bot process IPC for `ip!stats`; transport-ish but not the Discord transport                                         |
| `stats.ts`, `usage.ts`, `retention.ts`, `guildDeletion.ts` | bot background jobs and product data; no existing folder for them                                                              |

## Checks

| check                    | result                                                                                                                                                                        |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test` (SQLite)      | pass after each fix commit (122 files: 1182 passed, 1 skipped)                                                                                                                |
| `npm test` on Postgres   | pass (121 files + 1 skipped: 1183 passed, 1 skipped), with `TEST_PG_URL` against a local Postgres 16 (CI uses 17)                                                             |
| lint, knip, format:check | pass                                                                                                                                                                          |
| registration dump        | `dump-registration.cjs` output byte-identical to `main`'s (main's `built/index.js` vs this branch's `built/src/bot/main.js`)                                                  |
| `website/dist`           | `npm run website:build` (252 pages, link check OK): byte-identical to `main`'s; `nix build .#website` output also identical                                                   |
| `nix build .#default`    | builds; `interpunct-shard` wraps `built/src/bot/main.js`, the package has `src/bot/features/games/{goi,words}.json`. `nix flake check --no-build` passes                      |
| VM test                  | not run: no KVM here. `nix/tests/local-smoke.sh` instead (the package from the store, the module's flags, Postgres 17, edge + launcher, fake Discord): OK, answered `ip!help` |
| `npm run dev`            | dummy token: edge up, bot process starts and loads docs, edge gets 401, bot exits "Could not connect through the edge" (expected)                                             |
| `npm run demo`           | builds, starts the bot against the fake, UI answers HTTP 200                                                                                                                  |
