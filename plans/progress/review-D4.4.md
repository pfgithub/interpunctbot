# Review of D4.4: tests, demo, tools, website, project files and plans

Branch reviewed: `claude/cleanup-D4.4` at `afe86b8`, cut from `main` at `c08b524`. Fixes are on `claude/cleanup-D4.4-review`. Checks ran on Node 24.22.3 from nixpkgs.

## Verdict: BETTER than main

The harness, demo and docs changes are correct and make things better. One claimed improvement was not real: the reworked interactions race test passed even with the bug it targets. It is fixed here (must-fix 1). Everything else I checked holds.

## Must-fix (fixed on this branch)

1. **`interactions.test` "a reply still in flight when the auto-defer fires" could not fail** (`85528ee`).
    - The callback route is slowed 2.5 s, so the reply lands at ~2.5 s. A wrong auto-defer would be sent at ~2 s and land at ~4.5 s, but the test stopped watching at ~3.3 s (800 ms settle).
    - Checked by mutation. I made `SlashCommandManager.sendInitial` set `this.initial` only after Discord answered, so the responder no longer counts an in-flight reply. The test still passed.
    - With a 3 s settle, the same mutation fails with 40060 "Interaction has already been acknowledged", and the real code passes.
    - The expected responses are unchanged. The test now takes ~5.5 s, within the 20 s timeout.

## Smaller fixes (on this branch)

2. **Obsolete snapshot entries** (`5cdcfe0`). Renaming the `slash-commands` describe added two new snapshot keys and left the old two, which vitest reported as obsolete. Their content is byte-identical to the new keys', and they are now removed (`vitest -u` on that file only).
3. **Demo: `URL.revokeObjectURL` right after `a.click()`** (`13d86f4`). Some browsers can cancel the download that way. It now revokes after 10 s.
4. **`modernization.md` status line** (`a0315fb`). It said "Phases 1–6 and 8 are done" without listing Phase 5's open items (DG markup → Markdown, recorded examples in `/help`), which its own Phase 5 section keeps. Recorded examples are still used only by `sitegen.ts`.

5. **From D4.2's notes** (`bdcc0e2`):
    - `nix/module.nix` described `slashCommandServer` as a guild for development commands, and `nodeEnv` as syncing only to it. In fact (`SlashCommandManager.ts` `shouldUpdateCommandsHere`), a non-production bot syncs its commands globally, and only when the option is set. Both descriptions now say that. `config.example.json` no longer has the key, and the README's table already had it right.
    - `plans/framework.md` section 2 had a few present-tense equations with removed code ("`docsError` is `Info.docs(…)`", "in the order `NewRouter.ts` uses", "DG markup until Phase 5 replaces it"). They now say the old code's behaviour is what was kept. Section 1's audit and the port plan keep their old file names on purpose, per the preamble.

## What I checked

**1. Tests didn't get weaker**

- **Test ids.** `vitest list` on `main` and on the branch both give 1,088 ids (the report says 1,089; `list` doesn't count the skipped one). Every id that is only on one side is a rename or a move:
    - 3 file moves: `edge-gateway` → `edge-client`, and the two `autodelete-*` files into `features/`.
    - `humanList` moved into `lib-text`.
    - The others are name edits. Each new name matches its test's body. For example, quickrank's "a deleted role" was never in that test (it has its own test), and ticket-commands' "ticket info and logs have no slash form" asserted nothing about slash forms.
- **Expected output.** No expected output changed. The only `.snap` change is the rename above. The inline snapshots in the diff only lost `.replace()` calls that ran after `redact()` had already removed those ids, so they were no-ops.
- **reaction-games "not logged" is now real.** I mutated `trivia.ts` to report an error and still give the user-facing reply. The test fails with `expected [ { id: 1 } ] to deeply equal []`. (Throwing instead is caught earlier, by the reply snapshot.) A caveat that is not new: `reportError` writes in the background, so an error reported at the same moment as the reply could land after the query.
- **The pinbottom stop is now real.** I mutated the command so that a stop keeps the old message. The test fails with `[ 'post: rules', 'delete' ]`.
- **Sleeps that became `vi.waitFor`** (gateway ping 20 → 50, `received` length 3, fake `inflight` 1). Each waits for a specific value and times out if it never comes, so none can pass vacuously.
    - The `inflight` one polls every 50 ms against a 100 ms window. It could miss the window under load and fail, not pass. That is a flake risk, but it didn't happen in 3 runs.
- **quickrank-uncached's dropped 2.5 s sweep wait is right.** The member sweep it waited for no longer exists. The test still covers a member the bot hasn't cached, because the member is never delivered.

**2. Harness**

- **`no-network.cjs` still blocks real network access.** With it preloaded and `TEST_EXTERNAL_HTTP` set, I tried four ways to reach `https://discord.com`: global `fetch`, undici's `fetch`, undici's `request`, and `https.get`. All four were refused with ECONNREFUSED by the `connect()` check. Every external call in `src/` is the global `fetch`, so the stub rewrite only needs that.
- **Failed start.** `startBot` now calls `bot.stop()` before rethrowing.
    - `stopBot` has a SIGKILL fallback, and `stop()` also stops the edge and drops the PG database.
    - `stopEdge` has no SIGKILL fallback, but that is pre-existing.
    - A failure in `bot.restart()`'s `waitUntilReady` is still not cleaned up there. That is pre-existing too, and `useBot`'s teardown covers it.
- **`FakeDiscord.stop()`** now terminates `wss.clients`, which includes connections that never identified, so `server.close()` can't hang on them. Correct.
- **Flakes.** I ran the suite three times on SQLite (two of them after my fixes) and once on Postgres 16. No test failed.

**3. Demo** (`npm run demo` run by hand)

- **Start.** It started and served the UI. `Ctrl+C` left no bot or edge processes behind.
- **EADDRINUSE.** A second `npm run demo` on the same port printed `demo: listen EADDRINUSE …` and exited 1. The number of bot/edge processes was the same before and after, so the second instance left nothing running.
- **Malformed flow file.** I wrote a broken `demo/flows/*.json` while the demo ran. It logged `demo: skipping zz-broken.json: …` and kept serving.
- **The rest, by reading:**
    - `expect.last.buttons` now compares button components, with the same `[label]` form `controlsText` uses.
    - A failed `npm ci` removes the `node_modules` it left.
    - `start()` uses `allSettled`, so `stop()` reaches every side that did start.
    - The `listen` rejection relies on `ws` re-emitting the HTTP server's `error`, which it does.
    - The removed `names()` branch was dead: it mapped `user` to `user`.
- **Left as the report says:** Ctrl+C during a side's slow start still leaves that side's bot running.

**4. Project files**

- **`config.example.json`** is `{"owners": [], "testing": {"users": []}}`. `src/config.ts` makes every other key optional, so the file works as copied.
- **The README's config key table matches `src/config.ts`:**
    - `owners`, plus the legacy `owner` it also reads.
    - `testing.users` is used in `dispatcher.ts` to let those bots' messages through.
    - `slashCommandServer`: a non-production bot registers commands only when it is set, and the commands are global.
    - `errorReporting.channel` is used by `errorChannel.ts`.
    - `listings` falls back to systemd credentials.
- **Website.** Nothing calls the removed `preview` script. `NOT_LINKS` was an empty set. `website/dist` is byte-identical to `main`'s (see Checks).
- **CI and nix.** In CI, only step names and a comment changed. The branch touches no nix files. `nix flake check --no-build` passes. I didn't run `nix build .#default` in full: this branch doesn't change its inputs except tests and docs, and the full build is the same derivation logic as on `main`.

**5. Plans and docs.** I spot-checked these claims against the code, and all hold:

- `src/events/autoban.ts`, `unknownCommandFallbacks`, `src/docs/parseDG.ts`, `exampleCheck.ts`, `dg.ts`/`sitegen.ts` and `features/fwtest/` all exist.
- The six test hooks exist: `INTERPUNCT_STATS_SECONDS`/`INTERPUNCT_USAGE_FLUSH_SECONDS` in `stats.ts`/`usage.ts`, and `NODE_ENV=test` in `collectors.ts`.
- `deep-equal`, `moment`, `he`, `js-yaml` and `discord.js` are gone from `package.json`. `fuse.js`, `knex` and `pg` remain, as the plans say.
- Dependabot and `npm run coverage` exist. Coverage keeps only `src/`, and there is no root TypeScript left.
- `framework.md` §2.10 no longer mentions `Info`, `globalCommandNS` or `legacy.ts`.

Apart from must-fix 4, I found no place that calls removed code current or unfinished work done.

**6. Checks** (on the review branch head)

| check                                  | result                                                                                                        |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `npm test` (SQLite), 3 runs            | pass each time: 122 files, 1182 passed, 1 skipped; no obsolete snapshots after `5cdcfe0`                      |
| `npm test` on Postgres 16 (CI uses 17) | pass: 121 files + 1 skipped, 1183 passed, 1 skipped                                                           |
| `npm run lint`, `knip`, `format:check` | pass                                                                                                          |
| `npm run website:build`                | 252 pages, links OK; `website/dist` byte-identical to `main`'s (`diff -r` against a `c08b524` worktree build) |
| `nix flake check --no-build`           | all checks passed                                                                                             |

## Overlap with D4.2 and D4.3

`git merge-tree` of this branch with `origin/claude/cleanup-D4.2` and with `origin/claude/cleanup-D4.3` reports no conflicts. Both edit a few of the same test files, in different hunks:

- D4.2: `dispatcher.test.ts`, `lib-text.test.ts`
- D4.3: `autopublish.test.ts`, `button-games.test.ts`

There is one semantic overlap for the orchestrator. D4.2 fixes the "a custom prefix with capitals never matches" known bug in `dispatcher.test.ts`, but `plans/framework.md` §2.10, which this branch kept, still lists it among "today's known bugs". After both merge, that sentence needs updating. D4.2 doesn't change the auto-defer timings (2000/2500 ms), so must-fix 1 still holds after the merge.
