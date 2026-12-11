# Review of D4.3 (final review of src/bot/features and src/docs)

_2026-12-11. Branch `claude/cleanup-D4.3` at `89f640e` (14 commits on main `c08b524`). Reviewer fixes are on `claude/cleanup-D4.3-review`._

## Verdict: BETTER than main

There are no must-fix items. I found one comment that was only half right and fixed it myself (`37c515c`, see "Comments"). Every behaviour change is one of the seven pinned bug fixes, the `ip!restart` shutdown path, or the test-only `fwtest fancyfail` description.

## 1. The seven user-visible fixes

Each one was first pinned as a `KNOWN BUG:` test in `da9a118`. The fix comes in its own later commit, and that commit flips its test. For the two autodelete cases, the existing snapshots were relabelled `KNOWN BUG` with their output unchanged.

| bug                                                   | real?                                                   | fix minimal and correct?                                                                                                                                                      |
| ----------------------------------------------------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| autodelete list: an autopublish rule shows as `#<id>` | Yes. Discord only turns `<#id>` into a mention.         | Yes, one string in `printrule`. It is used only by `autodelete list` (slash and text), and both are pinned.                                                                   |
| autodelete list: a role rule says "from user"         | Yes.                                                    | Yes, the word only.                                                                                                                                                           |
| `{Emoji\|warning}` has the failure emoji's id         | Yes. It was `508841130503438356`, the failure/error id. | Yes. `508842207089000468` is `framework/errors.ts MARKERS.warning`. In Discord this affects `/help/test/warn` and `/help/autoban`. The website renders ⚠️ and doesn't change. |
| /help/start has "Get help" twice                      | Yes. The second heading only repeated the link.         | Yes, the trailing section is removed.                                                                                                                                         |
| paper soccer: "wins win by"                           | Yes.                                                    | Yes.                                                                                                                                                                          |
| infinite tic tac toe: "Y:"                            | Yes. The second player plays O.                         | Yes.                                                                                                                                                                          |
| checkers: "won! ()"                                   | Yes. The capture win set `reason: ""`.                  | Yes. It now reads "Captured every piece". The only reader is `render`, and it matches the give-up win's "(Other player gave up)".                                             |

Nothing else visible changed except the test-only `fwtest fancyfail` description (`wire.json`). It is gated to the framework tests.

## 2. `ip!restart` through SIGTERM

- **Old path:** `process.exit(0)` in the bot process.
- **New path:** `process.kill(process.pid, "SIGTERM")`. This runs `src/bot/main.ts`'s handler, the only SIGTERM/SIGINT listener in the bot process. The handler:
    - calls `stopTimedEvents()`;
    - runs `flushUsage()`;
    - calls `process.exit(0)`, with a 10 s cap.
- **Who restarts it:** the launcher (`src/launcher.ts`). Its `exit` handler restarts any child after 5 s whatever the exit code, unless the launcher itself is stopping. The exit code is 0 on both paths anyway. systemd (`nix/module.nix`, `Restart=always`, `KillMode=control-group`) only watches the launcher, and the launcher doesn't exit here. So production restarts exactly as before.
- **Two processes:** only the process that ran the command exits. That is the same as before, and the other process and the edge's shards are untouched.
- **Changes beyond the flush:**
    - Timed events stop being claimed before the exit. This is an improvement: no claim gets cut off mid-run.
    - The process lives up to 10 s longer, usually milliseconds, while it writes the counters. In that window it still handles gateway events.
    - The handler now returns `none` instead of never returning. "Restarting…" is still the only reply, and the restart marker is written before the kill, as before.
- **Coupling:** the comment names `src/bot/main.ts`'s shutdown. That code is in D4.2's area (see "Parallel work").

## 3. Removals are dead

- knip passes.
- I grepped `c08b524` for each removed name across `src`, `tests`, `tools`, `demo`, `website` and `plans`:
    - `newBattleship` (not `newBattleshipGame`): no callers.
    - `SITE`: no importers.
    - `gameCommand`'s `slash` option: no caller passed it.
    - `commandPage`'s `docsPath`: unused in the body.
    - The two removed `rulesButton` definitions were identical to the one now in `games/lib.ts`.
- **DG emoji names:** every `{Emoji|…}` in the repository uses `success`, `failure`, `warning` or `sub10` (and `name` in the DG syntax docs). The removed names are not used anywhere. User text reaches DG only through customCommands' template, which escapes `\{|}`, so stored user text can't name an emoji either.
- **checkers:** it now uses `src/lib`'s `assertNever`. Only the message of an unreachable throw differs.
- **Paper soccer's `11 * 14` array:** the loop sets all 154 points before anything reads them, so the board is the same.

## 4. Permission results

- **`CREATETICKET` with `requires: { guild: true }`:** `framework/interactions.ts` answers any component in a DM with "× DMs not supported." before it reaches the route. So the new requirement and the removed throw are both unreachable, and results and text are unchanged. In a guild, `checkRequires({guild})` passes.
- **quickrank `list`:** `isQuickrankManager` is exactly the removed inline expression (`!!config.managerRole && roles.includes(config.managerRole)`). It is the same check rank/ticket/reactions already use, and the `denial(ctx, manageBot)` fallback is unchanged.

## 5. Comments

- **msgtools:** the rewrites ("permissions may have changed"; `permsIn`'s guild check described without "a custom_id can name any channel") match the owner's threat model. The checks themselves are unchanged.
- **Checked against the code and correct:**
    - autoban's pointer to `src/events/autoban.ts` (main.ts calls `autobanOnJoin`);
    - `features/index.ts` ("order matters where the comments below say so"; those comments exist);
    - the panel editor's header (GAME ids reach PANL through `games/legacy.ts`);
    - `switchAction` (the spread keeps the other fields, so switching back restores them);
    - `setAutodeleteLimit` (returns `{ old }`);
    - checkers' no-move note (the board shows Give Up whenever the game isn't over);
    - sitegen's `/help` order pointer;
    - `examples.ts`;
    - `purge.ts sentAt`;
    - quickrank `displayName`.
- **Fixed (`37c515c`, comment only):** the `src/docs/slashforms.ts` header now says "the framework's runtime fills this in". That is half right. The runtime fills `slashFormOfTextCommand`, but `setRegisteredSlashCommands` (which `findSlash` reads) is still called by `src/SlashCommandManager.ts`. The header now names both.

## 6. website/dist

I built both `c08b524` and this branch with `npm run website:build`. The link check passes on both (252 pages). `diff -r` shows:

- `help/start/index.html`: only the second `<h2 id="get-help-1">Get help</h2>` and its paragraph are gone;
- Pagefind: 8 `pf_index`/`pf_fragment` files, 2 `pf_meta` files and `pagefind-entry.json`.

Nothing else differs.

## 7. Checks run (Node 24)

| check                                                                                           | result                                                                                         |
| ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `npm test` (SQLite) on `89f640e`                                                                | 123 files; 1,187 passed, 1 skipped                                                             |
| `npm test` on Postgres 16 (`TEST_PG_URL`; CI uses 17) on `89f640e`                              | 122 files passed, 1 skipped; 1,188 passed, 1 skipped                                           |
| `npm run lint`, `npm run knip`, `npm run format:check`                                          | pass (with `37c515c`'s edit in the tree)                                                       |
| `37c515c`                                                                                       | comment only; lint, knip and format pass; `help.test.ts` and `registration-order.test.ts` pass |
| `npm run website:build`                                                                         | passes on both trees; diff as in section 6                                                     |
| registration dump (`tests/harness/dump-registration.cjs` on `built/src/bot/main.js --gen-docs`) | byte-identical to main's (29,193 bytes)                                                        |

## Parallel work

- **D4.4** (`afe86b8`): both branches touch `tests/scenarios/autopublish.test.ts` and `button-games.test.ts`, in different hunks. `git merge-tree` merges cleanly.
- **D4.2** (not pushed when I checked), likely conflicts and couplings:
    - `src/bot/main.ts`: `ip!restart` now depends on its SIGTERM handler flushing and exiting, so a change to the shutdown there must keep that.
    - `src/events/autoban.ts`: `autoban/index.ts`'s comment names it and main.ts. The follow-up moves it into the feature.
    - `src/SlashCommandManager.ts` / `src/docs/registry.ts`: the slashforms comment and the report's registry note.
    - `framework/errors.ts MARKERS`: `dg.ts` now hand-copies the same warning id, one of the duplicated emoji strings the report lists.

## Not must-fix (noted)

- The checkers unit test builds a two-piece board by hand. That is fine for pinning the reason string, but it isn't a full game.
- The report's list of open items (locks on JSON settings, the `editInterval` leak, speedrun guest runners, panel editor TODO buttons) is accurate as far as I checked. Those are out of this review's scope.
