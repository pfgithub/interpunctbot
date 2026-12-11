# Cleanup A1: tooling

_Branch `claude/cleanup-A1`._

## What changed

**Coverage (`npm run coverage`).** The scenario tests run the bot as child processes, so vitest's own coverage only sees the few `src/` files that `tests/unit` and `tests/edge` import. With `BOT_COVERAGE_DIR` set (the npm script sets it), `tests/harness/bot.ts` starts the bot and edge with `NODE_V8_COVERAGE` pointing into the bot's temp config dir. When the bot stops, `stop()` copies just the `built/` scripts into `coverage/bot/`; the rest is node_modules and node internals, most of the size. `tools/coverage-report/report.ts` then:

- merges all the processes with `@bcoe/v8-coverage`
- maps `built/` back to the TypeScript through tsc's inline source maps, using the same converter and parser vitest's v8 provider uses (`ast-v8-to-istanbul`, `parseAstAsync` from `vitest/node`)
- adds vitest's in-process coverage, plus a zero-coverage entry for every built file nothing loaded
- writes `coverage/index.html`, `coverage/coverage-final.json` and `coverage/summary.md`

Plain `npm test` collects nothing and takes as long as before (1m42s before, 1m41s after, 4 cores). `npm run coverage` takes about 1m50s. Documented in `tests/README.md`.

**Lint.** `tests/` and `tools/` are no longer in eslint's ignore list. Each folder is type-checked against its own tsconfig. `npm run lint:eslint` (part of `npm run lint`) and the CI Lint step now run `eslint --max-warnings 0 index.ts bot.ts src tests tools`. Config details:

- The harness's `.cjs` preloads get only the untyped rules.
- `tests/fixtures/` stays ignored: it breaks `local/no-proto-key-lookup` on purpose, and its unit test lints it with its own config.
- In `tests/`, `no-irregular-whitespace` skips template literals and regexes, because the zero-width spaces in inline snapshots are real Discord output.
- `no-unused-vars` now has `ignoreRestSiblings`, for `const { a: _a, ...rest } = x`. This only loosens the rule, and it applies to the bot too.

Fixes in tests, with no expected output changed:

- the fake Discord's `DiscordError` now extends `Error`
- dead `start = mark()` / `r = …` assignments are removed
- a `\'` inside an inline snapshot template is unescaped (same string)
- `ownGet` is used for lookups by key in `usage.test.ts` and `docs-examples.test.ts`
- redundant `!` assertions are removed
- one shadowed variable is renamed

**Dependabot** (`.github/dependabot.yml`): npm at the root and in `website/`, plus GitHub Actions, all weekly on Mondays. Each ecosystem is grouped into one minor+patch PR and one major PR, with security updates grouped too, so a week brings at most about 5 PRs. `@types/node` majors are ignored because Node is pinned to 24 (`.nvmrc`, `nix/package.nix`).

**New dev dependencies:** `@vitest/coverage-v8`. These are listed only because `report.ts` imports them; they were already installed through it: `@bcoe/v8-coverage`, `ast-v8-to-istanbul`, `istanbul-lib-coverage`, `istanbul-lib-report`, `istanbul-reports`, plus `@types` for the three istanbul packages. There is no new runtime dependency.

## Found / for other tasks

- `.gitignore`'s bare `coverage` pattern ignores every folder named `coverage`, which is why the script lives in `tools/coverage-report/`. A6 or A5 could change it to `/coverage`.
- `knip` prints a configuration hint, "Remove prettier from ignoreDependencies". That was already there on `main` and is not an error.
- Coverage is from the SQLite run only. Code paths that only run on Postgres show as uncovered.
- A bot stopped with SIGKILL (`bot.kill("SIGKILL")`, or the harness's fallback after the stop timeout, which is 30 s under coverage) writes no coverage. That affects few tests.
- `src/docs/sitegen.ts` (run by `node built --gen-docs`, i.e. the website build) and `src/migrate.ts` (the CLI) are never run by the tests: 0%.
- Worth noting for Stage B: `src/fancy/user/persistent/rock_paper_scissors.ts` is at 7% and `autodelete add role/user/textonly` are around 21–24%. Those are proving-port targets (or next to one) and need tests before they are ported. `paneleditor.ts` is at 53% of 294 statement lines.
- No bugs found, so there are no `KNOWN BUG:` tests.

## Coverage per file

Lines covered by the full suite (SQLite), from `npm run coverage` on this branch. "Lines" means lines that hold a statement, not every line of the file. Sorted worst first; among equal percentages, the most uncovered lines come first. The root files: `messages.ts` 55.0% (66/120), `index.ts` 82.4% (416/505), `bot.ts` 82.9% (63/76). Overall: 79.1% of lines, 75.0% of statements, 63.0% of branches.

| file                                                  | lines % | covered / total |
| ----------------------------------------------------- | ------: | --------------: |
| `src/docs/sitegen.ts`                                 |     0.0 |         0 / 230 |
| `src/migrate.ts`                                      |     0.0 |          0 / 11 |
| `src/fancy/user/persistent/rock_paper_scissors.ts`    |     6.9 |          2 / 29 |
| `src/fancy/user/commands/autodelete/add/role.ts`      |    21.4 |          6 / 28 |
| `src/fancy/user/commands/autodelete/add/user.ts`      |    21.4 |          6 / 28 |
| `src/fancy/user/commands/autodelete/add/textonly.ts`  |    24.2 |          8 / 33 |
| `src/commands/fun/buttongames/paneleditor.ts`         |    53.1 |       156 / 294 |
| `src/commands/test.ts`                                |    53.6 |         15 / 28 |
| `src/fancy/user/commands/play/rock_paper_scissors.ts` |    57.1 |           4 / 7 |
| `src/parseDiscordDG.ts`                               |    60.6 |       106 / 175 |
| `src/commands/logging.ts`                             |    61.8 |         21 / 34 |
| `src/fancy/fancylib.ts`                               |    62.8 |       169 / 269 |
| `src/fancy/user/commands/autodelete/add/prefix.ts`    |    67.9 |         19 / 28 |
| `src/commands/emoji.ts`                               |    71.0 |         49 / 69 |
| `src/fancy/user/commands/autopublish/add.ts`          |    71.9 |         23 / 32 |
| `src/fancy/user/commands/autodelete/list.ts`          |    73.9 |         17 / 23 |
| `src/commands/fun/buttongames/battleship.ts`          |    74.1 |        80 / 108 |
| `src/commands/argumentparser.ts`                      |    74.6 |       203 / 272 |
| `src/Info.ts`                                         |    75.5 |       197 / 261 |
| `src/fancy/user/commands/autodelete/remove.ts`        |    76.1 |         35 / 46 |
| `src/SlashCommandManager.ts`                          |    77.3 |       338 / 437 |
| `src/NewRouter.ts`                                    |    77.6 |       114 / 147 |
| `src/commands/fun/goi.ts`                             |    79.1 |         53 / 67 |
| `src/edge/main.ts`                                    |    79.7 |         47 / 59 |
| `src/MessageBuilder.ts`                               |    79.7 |         55 / 69 |
| `src/fancy/fancyuser.ts`                              |    80.0 |           4 / 5 |
| `src/commands/fun/gamelib/checkers.ts`                |    80.6 |       133 / 165 |
| `src/editInterval.ts`                                 |    81.0 |         17 / 21 |
| `src/transport/edge-client.ts`                        |    81.5 |         75 / 92 |
| `src/commands/fun/buttongames/tictactoe.ts`           |    81.7 |       523 / 640 |
| `src/ShardHelper.ts`                                  |    81.8 |         27 / 33 |
| `src/transport/core.ts`                               |    81.8 |          9 / 11 |
| `src/messageActions.ts`                               |    82.1 |         32 / 39 |
| `src/commands/fun/buttongames/infinite_tictactoe.ts`  |    82.1 |         55 / 67 |
| `src/log.ts`                                          |    82.2 |         37 / 45 |
| `src/commands/channelmanagement.ts`                   |    83.9 |       224 / 267 |
| `src/commands/role.ts`                                |    84.0 |       200 / 238 |
| `src/commands/settings.ts`                            |    84.2 |         48 / 57 |
| `src/fancy/user/commands/autodelete/add/channel.ts`   |    84.8 |         28 / 33 |
| `src/commands/fun.ts`                                 |    85.7 |       383 / 447 |
| `src/edge/gateway.ts`                                 |    85.9 |       134 / 156 |
| `src/commands/quote.ts`                               |    86.3 |       101 / 117 |
| `src/edge/rest-proxy.ts`                              |    87.6 |       120 / 137 |
| `src/commands/fun/gamelib/ultimatetictactoe.ts`       |    87.6 |        99 / 113 |
| `src/commands/fun/gamelib/papersoccer.ts`             |    87.6 |        92 / 105 |
| `src/fancy/lib/TimedEventsAt2.ts`                     |    88.5 |       161 / 182 |
| `src/parseDGv2.ts`                                    |    90.0 |         54 / 60 |
| `src/fancy/user/commands/diagnose.ts`                 |    90.0 |         18 / 20 |
| `src/fancy/lib/event_eval.ts`                         |    90.0 |          9 / 10 |
| `src/Database.ts`                                     |    90.9 |       169 / 186 |
| `src/commands/fun/spyfall.ts`                         |    90.9 |         70 / 77 |
| `src/guildDeletion.ts`                                |    90.9 |         50 / 55 |
| `src/RequestManager.ts`                               |    90.9 |         40 / 44 |
| `src/retention.ts`                                    |    90.9 |         20 / 22 |
| `src/transport/guilds.ts`                             |    91.6 |       120 / 131 |
| `src/fancy/user/commands/remindme.ts`                 |    91.7 |         11 / 12 |
| `src/launcher.ts`                                     |    92.9 |         52 / 56 |
| `src/db.ts`                                           |    92.9 |         13 / 14 |
| `src/fancy/lib/report_error.ts`                       |    93.7 |         59 / 63 |
| `src/paths.ts`                                        |    93.8 |         15 / 16 |
| `src/commands/speedrun.ts`                            |    94.6 |       140 / 148 |
| `src/edge/policy.ts`                                  |    95.2 |         79 / 83 |
| `src/commands/ticket.ts`                              |    95.2 |       300 / 315 |
| `src/config.ts`                                       |    95.2 |         20 / 21 |
| `src/metrics.ts`                                      |    95.3 |       181 / 190 |
| `src/commands/fun/gamelib/connect4.ts`                |    95.9 |         47 / 49 |
| `src/commands/fun/helpers.ts`                         |    96.8 |         30 / 31 |
| `src/slashforms.ts`                                   |    97.1 |         33 / 34 |
| `src/transport/cache.ts`                              |    97.3 |         36 / 37 |
| `src/commands/fun/trivia.ts`                          |    97.4 |         74 / 76 |
| `src/autodeletePause.ts`                              |    97.8 |         45 / 46 |
| `src/usage.ts`                                        |    97.9 |         92 / 94 |
| `src/commands/fun/gamelib/gamelib.ts`                 |    98.2 |         54 / 55 |
| `src/safekeys.ts`                                     |   100.0 |         12 / 12 |
| `src/docs/examples.ts`                                |   100.0 |           4 / 4 |
| `src/edge/metrics.ts`                                 |   100.0 |         51 / 51 |
| `src/commands/about.ts`                               |   100.0 |           6 / 6 |
| `src/commands/apdocs.ts`                              |   100.0 |         30 / 30 |
| `src/commands/customcommands.ts`                      |   100.0 |         16 / 16 |
| `src/commands/fun/gamelibgames.ts`                    |   100.0 |           1 / 1 |
| `src/commands/help.ts`                                |   100.0 |         34 / 34 |
| `src/durationFormat.ts`                               |   100.0 |           7 / 7 |
| `src/fancy/fancyhmr.ts`                               |   100.0 |           4 / 4 |
| `src/fancy/user/commands/spoiler.ts`                  |   100.0 |           9 / 9 |
| `src/mentions.ts`                                     |   100.0 |         17 / 17 |
