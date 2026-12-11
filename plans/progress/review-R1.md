# Review of R1: repository basics

_2026-12-11. Independent review of `claude/cleanup-R1` at `b0e1d18` against `origin/main`._

## Verdict: BETTER

No must-fix items. The branch is a clear improvement: correct package metadata, scripts that say what they do and are all documented, a TypeScript target that matches Node 24 with class-field semantics provably unchanged, a dangerous tool removed, and ignore files that match what the code writes. Nits below; none blocks a merge.

## Checks

| check                           | result                                                                                             |
| ------------------------------- | -------------------------------------------------------------------------------------------------- |
| `npm test`                      | pass: 85 files, 834 passed, 1 skipped (Node 22 in this container; the tickets flake did not recur) |
| `npm run lint`                  | pass                                                                                               |
| `npm run knip`                  | pass (the advisory `knip --include exports,types` reports the same 124 lines as on main)           |
| `npm run format:check`          | pass                                                                                               |
| `npm run website:build`         | pass (248 pages, links OK)                                                                         |
| `nix build .#default .#website` | pass                                                                                               |

## 1. The audit

Complete for what R1 asked. I listed every tracked file outside `src/`, `tests/`, `migrations/`, `website/src/` and the art, and each one appears in the audit with a decision. Node is 24 everywhere: `.nvmrc`, `engines`, `flake.nix` dev shell, `nix/package.nix`, and CI (`node-version-file: .nvmrc` in `test.yml` and `pages.yml`).

Small inaccuracies, none of which changes a decision:

- "17 of the emitted files differ": I count 18 (`bot.js`, `index.js`, `Info.js`, `pause.js`, `simple.js`, `layout.js`, `randomword.js`, `dispatcher.js`, `gateway.js`, `interactions.js`, `edge/main.js`, `policy.js`, `rest-proxy.js`, `fancylib.js`, `legacy.js`, `log.js`, `stats.js`, `usage.js`). The kinds of change are as described.
- `/heartbeat/` "written by `bot.ts` into the cwd in development": only when `INTERPUNCT_HEARTBEAT` is set, which `scripts/dev.sh` doesn't do. The entry is still right to have.
- Not mentioned: `plans/modernization.md:88` still lists `tools/assetmanager` under Phase 2's "Build:" summary. It's a dated summary of what Phase 2 did (moved it to `tools/`), so it isn't wrong, but D4 may want to annotate it.

## 2. package.json

- Metadata: `name`, `private`, `description`, `homepage`, `repository`, `bugs` are right. `package-lock.json` changes the name in both places (root and `packages[""]`) and nothing else.
- Script renames: `git grep` for `run-built`, `build-watch`, `test-watch` finds them only in `plans/cleanup.md` (the task text, which quotes the old names) and the R1 report. Not in `nix/`, `.github/`, `plans/deploy-runbook.md`, `tests/harness/`, `CLAUDE.md` or `scripts/`. Every `npm run <x>` in the repository names a script that exists (except `npm run demo`, which is X1's planned script).
- `dev` = `tsc && bash scripts/dev.sh`: right; `scripts/dev.sh`'s header updated to match.
- The task suggested `start` as well as `dev`; only `dev` exists. Fine: production starts through Nix (`interpunct-launcher`), so a `start` script would be unused.
- `lint:eslint` adding `messages.ts`: passes with 0 warnings.
- Nix: `nix/package.nix` reads the version with `lib.importJSON ../package.json` (a path read, independent of the source fileset); `nix/website.nix` takes `interpunct.version`, and `flake.nix` passes `interpunct` to it. `nix build .#default .#website` builds; the website derivation is `interpunct-website-1.0.0`.

## 3. tsconfig

Compiled `origin/main` and the branch with `tsc --inlineSourceMap false` into separate folders and diffed. 18 files differ, all in three ways:

- numeric separators emitted as written (`60_000`);
- `??=` / `||=` emitted as written instead of `a ?? (a = b)`; in `fancylib.js`, `router[_a = command.label] ?? (router[_a] = {…})` becomes `router[command.label] ??= {…}`, which evaluates the key once in both forms;
- `Info.msgopts` set in a `static { this.msgopts = … }` block instead of `Info.msgopts = …` after the class. With `useDefineForClassFields: false` it's an assignment either way, and nothing in the class body reads `msgopts` during class evaluation.

None is a runtime change on Node 24 (all ES2021/ES2022 syntax). Note this container runs Node 22, which also supports all of it; the suite passed here on 22.

Class fields, bot and tests together: vitest 4 on vite 8 compiles TypeScript with oxc, which reads the nearest `tsconfig.json`. I ran vite's `transformWithOxc` on `class B { x!: number; y = 1; }` as if it were in `tests/unit/`, `src/` and `tools/coverage-report/`, on both trees:

| file in                    | main                                     | branch               |
| -------------------------- | ---------------------------------------- | -------------------- |
| `tests/unit/`              | `x; y = 1;` (define)                     | `x; y = 1;` (define) |
| `src/` (imported by tests) | `this.y = 1` in constructor, `x` dropped | same                 |
| `tools/coverage-report/`   | define                                   | define               |

and tsc for `built/` keeps assignment semantics (`false` before by the ES2020 default, `false` now explicitly). So semantics are exactly as before everywhere. The comment in `tests/tsconfig.json` is accurate.

## 4. Deleting tools/assetmanager

Both claims verified from `origin/main:tools/assetmanager/assetmanager.ts`:

- `if (false as true) allEmojis.push(...)` leaves `allEmojis` empty, so `progress` is empty and every emoji of every guild (after `guild.fetch()`, which returns the emoji list) goes into `emojisToDelete` and is deleted with reason "No longer needed".
- It writes `config/emojis.json`; the bot reads only `config/emojis/papersoccer.json` (`src/commands/fun/gamelib/papersoccer.ts:7`), and `nix/package.nix` ships `config/emojis/`.

Deletion is right. Fixing it would mean reviving discord.js `Client` use (which D2 removes), `make` and `assets/token` for art that's final; git history keeps it. No references remain: `git grep assetmanager` and `emojis.json` find only the modernization note (updated) and the R1 report; knip, eslint's project list and `typecheck` were updated.

## 5. The rest

- `assets/paper soccer` → `assets/paper-soccer`: a pure rename commit (`git log --follow` works). Nothing referenced the old path, in `nix/`, `website/` or anywhere else; the website build doesn't read `assets/`.
- `.gitignore`: `/built` ignores the only `built/` (root `tsconfig.json` `outDir`; the harness, `scripts/guildstate-memory.mjs` and Nix all use the root one). `/coverage` matches `tools/coverage-report` and vitest's `coverage/vitest`. `/heartbeat/` matches `statePath("heartbeat")`, which is the cwd in development. `/config/config.json` and `/config/knexfile.json` match `src/config.ts`/`src/db.ts`'s default `./config/`; the test harness writes its config into a temp dir, so nothing lost the ignore. After `npm ci` and `npm test`, `git status --ignored` shows only `built/` and `node_modules/`.
- prettier now checks `assets/`: only `assets/README.md` is text, and it's formatted.
- README script table: accurate. Each script and its description checked against `package.json`; `test` does build first (vitest `globalSetup` runs tsc); `docs:gen` also runs tsc. The POSIX-shell note is true.

## 6. The flaky ticket test

`tests/scenarios/tickets.test.ts` "transcripts: messages sent in a ticket are copied to the transcripts channel": a race in the test, not in the code.

- The tickets message hook (`src/bot/features/unported.ts`, `ticketHooks`) runs with `ignored: true`, deliberately ("transcripts copy the bots' messages too"), so the bot's own header message in the new ticket is also copied to the transcripts channel.
- That copy runs from the header's `MESSAGE_CREATE` gateway event (through `legacyMessage`, which waits for `caughtUp()`, then `db.getTicket()`), concurrently with the REST calls `openTicket` waits for (channel create, header send, the 🗑️ and 📬 reactions).
- `openTicket` returns after the 📬 reaction, then the test takes `start = mark()`. If the header's copy is sent after that, `waitForBotMessage(s.transcripts, { after: start })` returns it (`"<@member>'s ticket: [<@bot>]: <@member>, Please describe…"`) instead of the copy of "my request", and `toMatchObject` fails.
- Fix for the test (not done here): wait for the header's copy before the mark, or pass `match: /: my request$/`.
- Related, in the code but not what this test checks: each message's hook runs concurrently, so the transcripts channel isn't guaranteed to be in message order when messages arrive close together. Worth a note for G5 (tickets port).

## Nits (not must-fix)

- Report says 17 emitted files differ; it's 18.
- `/heartbeat/` comment: dev writes it only with `INTERPUNCT_HEARTBEAT` set.
- `plans/modernization.md:88` still lists `tools/assetmanager` in the Phase 2 summary.
