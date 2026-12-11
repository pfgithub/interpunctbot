# Review of D1 (delete the old router, libfancy v1, Info, the messages helpers, the slash bridge)

_2026-12-11. Independent review of `claude/cleanup-D1` at `d71c929` (main merged at `f787ee9`). Fixes on `claude/cleanup-D1-review`._

**Verdict: BETTER than main, after one must-fix (done on this branch).** About 4,000 lines of dead or duplicate dispatch go, and no answer changes. The one named wire change (quickrank) is a sound trade-off. The must-fix was a test that D1 made flaky.

## Must-fix (fixed here)

1. **`two rank emojis at once start one ranking` is flaky on the D1 branch** (`tests/scenarios/quickrank.test.ts`). D1 replaced "one member PATCH" with "one role PUT" as the test's sign of "one ranking". The two aren't the same. When the second emoji arrives after the ranking's collector has started (as under load), it joins the ranking. Then the one ranking gives SUB-10 and SUB-15 with two PUTs. On main, the same case was still one PATCH. My first full SQLite run of `d71c929` on 4 cores failed here with "expected length 1 but got 2". Alone, it passed 5 of 5 runs. Fixed in `21bdea7`: the test now checks one ✅ and one announcement. It also checks that the roles given start with SUB-10, that each is given once, and that they match the announcement and the member's roles. I checked both orders, including one with the second emoji held back so that it joins.

## Added pins (tests only)

- `07e52e3`: the unknown-command reply against the settings it reads. No test sent an unknown command after changing them, and D1 rewrote this path (`Info.errorAlways` became a text fallback with an `"error"` tone, and `theyHavePermsToManageBot` became `denial(ctx, { runner: ["manage_bot"] })`). What's pinned:
    - with `showerrors never`, the reply still shows;
    - with `showunknowncommand admins`, it shows to Manage Server and to the manage-bot role, and not to others;
    - with `never`, it shows to no one, and a help page by its words still answers.

    The same test file passes on main.

- `14e2cd5`: **KNOWN BUG**, a rank whose second role fails is left half given (below).

## 1. "No answer changed": checked independently

- **Registration.** I dumped what gets registered with each tree's own `built/` and harness: slash payloads in sync order, slash forms, element kinds, routes, docs pages and command help. Every key is identical. The only change is that main's four old-router keys are gone (`commands`, `interactionHandlers`, `modalHandlers`, plus the stdout sub-command warnings), and all four were empty.
- **Website.** I ran `npm run website:build` on main (`f787ee9`) and on the review head. `diff -r` of the two `website/dist` trees is empty: 533 files, byte-identical.
- **Unknown interactions.** I read old `do_handle_interaction` side by side with `answerUnknown`:
    - Same texts, same order (DMs first, then button, modal, other types, the visibility refusal, then the command type).
    - Same usage names (`component/unknown`, `component/modal`, `slash//unknown`, `context_menu/unknown`).
    - Autocomplete still gets no answer, and `logCommand` still runs.
    - `"Unsupported button kind"` and `"…should not exist."` are covered by `security.test.ts` and `buttons-panels.test.ts`. The three new D1 pins cover the rest.
    - Two old paths are gone, and neither can be reached with a live bot. Old "× This channel is not supported." needed a component or command in a channel discord.js thinks isn't sendable. Old "Unsupported interaction" for a ChatInput in a channel the bot hasn't cached threw (`info.myChannelPerms!`) and answered "Uh oh! Something went wrong". Now it passes the visibility check as unknown, as the framework does. Neither is worth a pin.
- **Unknown text commands and help pages.** The texts match old `messages.failure.command_not_found`: the first prefix is escaped and the second raw, as before. Help-page lookup order is unchanged (`/help/<words>`, then `/<words>`). DMs use prefix `""` and `"always"`. A failing help page is now an error report and is counted as `docs_page`; the worker named this.
- **errorAlways.** The `"error"` tone does what `errorAlways` did on text: ❌ when alerting, the emoji fallback without Use External Emojis, and no `commandErrors` check. Now pinned.
- **Error reporting.** A fallback that throws goes to `runtime.reportError` with a code, plus the internal or missing-permissions text. Before, `nr.reportError` sent only the text, through `info.error`, so it honoured `commandErrors`. Now it goes through `out.error`, which also honours `commandErrors`. Same for the user, and it is now reported as well.
- **DG renderer.** `DiscordOpts` carries the three things it read from `Info` (`slash`, `prefix`, `atme`). `safe` became `escapeLikeOldRouter`, which has the same regex. `{Perm|…}` names are now checked through `permissionText`. The website being byte-identical covers the `md` side.

## 2. Quickrank's wire change

- **Partial failure.** It is reported, not silent: the PUT throws, the ranker gets the generic text error with a code, and the error is reported. But the message is misleading. A 403 reads "does not have some of the permissions it needs", which doesn't say that the roles before the failed one were given. There is no rollback. On main, the one PATCH failed whole.
- **Recovery is easy.** Ranking again skips the roles the member already has (`role.has`), so a retry gives the rest.
- **How likely it is.** Every role is checked first (deleted, runner and bot can manage it), so a mid-rank failure needs Discord to disagree with the cache: a role moved or deleted, or the member left between the check and the PUT. It is rare.
- **Rollback.** I don't recommend one. A DELETE can fail too, and it could remove a role someone else gave in the meantime, which is the problem the PUTs avoid.
- **Follow-up, not must-fix.** Make `giveRoles` say which roles it gave before the failure (for example "Gave SUB-10; couldn't give SUB-15: …"). It is pinned as `KNOWN BUG` in `14e2cd5`.
- **Edge policy.** It is still tight. Nothing in `src/`, `index.ts` or `bot.ts` edits a member any more (no `editMember`, no nickname or timeout calls). The member PATCH was quickrank's alone, so dropping the rule narrows the policy. The remaining PATCH rules are commands, webhooks and messages, channels, emojis, and the original interaction response.
- **Small gap, follow-up.** No test asserts that the edge now refuses `PATCH /guilds/:guild/members/:user`.

## 3. Moves

The moves are clean. `8631252` only moves files: renames plus import paths and the comments naming the moved files, 64 lines in and 64 out. `NewRouter.ts` was cut down to the registry in `f3ade4f` _before_ the move, so git sees the rename. `git log --follow` reaches pre-D1 history for `src/docs/registry.ts`, `dg.ts`, `parseDG.ts`, `slashforms.ts`, `src/lib/{TimedEventsAt2,event_eval,report_error}.ts` and `src/bot/features/channels/docs.ts`. `channelsDocs.ts` was moved in `8631252` and edited in `5988474`.

## 4. Leftovers

- I grepped the repo for the deleted modules and names. That covers `NewRouter`, `Info.ts`, `fancylib`/`fancyhmr`/`fancyuser`, `src/fancy`, `argumentparser`, `legacy`, `parseDiscordDG`/`parseDGv2`, `messages.ts`/`src/messages`, `channelmanagement`, `globalCommandNS`, the handler maps, `setMemberRoles`, `errorAlways` and `nr.`. It covers README, CLAUDE.md, `tests/README.md`, `website/`, `nix/`, `knip.json`, the eslint config, `.github` and `eslint-rules`. There are no hits outside `plans/`.
- In `plans/`, the hits are historical audits (`framework.md` §1 inventory, `libfancy-review.md`, `roc-evaluation.md`, `roc-samples/`). They describe the code as it was then and are fine as history. `plans/cleanup.md`'s D1-owned follow-ups (lines 164, 169, 170, 174, 182, 191, 196, 200, 205, 212, 214 and 251) still read as open. The orchestrator should tick them when D1 merges.
- **`website/scripts/check-links.mjs` (nit).** Step 4 skips any file under a `docs/` folder. Since `8631252`, that includes `src/docs/registry.ts`, `dg.ts` and `slashforms.ts`, which step 4 used to scan when they were in `src/`. They hold no literal docs paths or interpunct.info URLs today (only concatenations), so nothing is lost now. But a future literal there won't be checked. The filter could exclude `src/docs/` only for the generated pages, or name `sitegen.ts`/`examples.ts`.
- No other check reads a deleted file (`check-links.mjs` was the only one). `nix/package.nix` and `nix/website.nix` dropped `messages.ts`.

## 5. The "not done" items

- **Dropping `games`.** I agree it should wait. Retention, stats and the data-size metric still read it, and the drop destroys data that a rollback to the previous build would need. It is its own task, with the owner's OK.
- **`for_guild` as text.** The report is **stale**: main already did this in `64ec527` (migration `20261211150000_timed_events_for_guild_text.js`), and D1 merged it. Follow-up line 196 can be closed.
- **The runtime builds at import time.** I agree to leave it. Only `index.ts`, `src/dispatcher.ts` and `src/SlashCommandManager.ts` import `framework/runtime`, so the startup cycle that hit B2.2/B3 can't come back through old files. Do it with D2, when `index.ts` is rewritten anyway.
- **The `counting`/`autoreact` types.** I agree. Stored rules can still have them (`rules.ts` and `handler.ts` handle them), so the types describe real rows.

## 6. Checks (review head, Node 24.22.3, 4 cores)

- `npm test` on SQLite. At `d71c929`: 1 failed (the flaky test above), 1,139 passed, 1 skipped. At the review head: 117 files, 1,142 passed, 1 skipped.
- `npm test` on Postgres 16 (`TEST_PG_URL`, `INTERPUNCT_CACHE_SWEEP_S=1 INTERPUNCT_CACHE_ACTIVE_S=1`, as CI): 117 files, 1,144 passed.
- `npm run lint`, `npm run knip` and `npm run format:check` pass.
- Advisory `npx knip`: 42 unused exports and 57 unused exported types. The worker reported 56 types; the difference comes from main's merge.
- `npm run website:build` passes: the link check covers 250 pages, and `dist/` is identical to main's.
- `nix build .#default` builds.

## Conflicts with F2 (`claude/cleanup-F2`, not reconciled)

- `git merge-tree` of the D1 review head and F2 is clean: no textual conflicts.
- Files both touch: `index.ts`, `src/Database.ts` and `tests/scenarios/timed-events.test.ts`. D1's edits there are an import path, the four removed accessors and an import path, in that order. F2's edits are in other hunks.
- F2 imports none of the moved or deleted modules (no `src/fancy/…`, `NewRouter`, `Info`, `messages`).
- `src/guildDeletion.ts` is F2's alone.
- Whichever merges second should rerun the suite. `data-deletion-processes.test.ts` (F2) starts two bot processes, and D1 changed what loads at startup (no `channelmanagement` import, no legacy wait).
