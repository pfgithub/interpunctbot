# Cleanup D4.4: final review of tests, demo, tools, website, project files and plans

Branch `claude/cleanup-D4.4`, cut from `main` at `c08b524`. Checks ran on Node 24.22.3 (from the flake's nixpkgs; the container's node is 22).

How the review ran: I read the harness, the project files, CI, scripts, `eslint-rules/`, the website sources, the Nix comments and the plans myself. Four read-only reviewer agents read the rest top to bottom: scenario tests a–l, scenario tests m–z, `tests/unit` + `tests/edge`, and `demo/` + `tools/`. Each reported findings with file:line. I checked every finding before applying it and left the ones listed below.

## Changes, by file group

**Test harness** (`tests/harness/`)

- `no-network.cjs`: removed the `https.request`/`https.get` rewrite and the undici `fetch` patch. The bot only uses the global `fetch` (D3 follow-up). A request made any other way still hits the `connect()` check and is refused.
- `start-bot.ts`: if a bot never gets ready, `startBot` now stops it and its edge before rethrowing. Before, the edge process kept running after the failed start.
- `fake-discord.ts`:
    - `stop()` terminates every WebSocket client, identified or not, so `server.close()` can't hang on a half-open one.
    - The header and comments describe the protocol, not discord.js calls (D3 follow-up).
    - The "append below this line" merge markers are now section headers.
- `games.ts`: `savedGame` reads bot responses, which only carry `E|…` element ids, so the `GAME|` branch was dead and is gone.

**Unit tests** (`tests/unit/`)

- Names and comments that described the old router, libfancy, `Info.ts`, `messages.ts` or discord.js now say what the test checks.
- `wire-snapshot*.test.ts` import `autodelete`, `settings`, `autoban` and `tickets` statically. The dynamic import was a workaround for `src/fancy`'s types, which are gone.
- `humanList`'s join test moved from `features/channels.test.ts` into `lib-text.test.ts`.
- Leaks and flaky waits:
    - `restart.test.ts` removes its temp dirs.
    - The gateway ping and `inflight` checks use `vi.waitFor` instead of fixed sleeps.
    - A demo flow test clears its interval even when the wait throws.
- Moves (move-only commit, then a path-fix commit):
    - `edge-gateway.test.ts` → `edge-client.test.ts`: it tests `src/transport/edge-client.ts`.
    - `autodelete-{pause,storage}.test.ts` → `tests/unit/features/`.

**Scenario tests** (`tests/scenarios/`): about 30 files, comments and names only, except for these:

- `reaction-games` "not logged" queried the legacy `errors` table, which nothing writes any more, so it could never fail. It reads `error_reports` now. It still passes: the error isn't reported.
- `pinbottom` "/pinbottom … without a message stops it" now checks that nothing is posted after the stop, as its name says and as the text-command test does. Its 5 s wait was before the stop, where it served nothing; it is now after the stop.
- `quickrank-uncached`: dropped a 2.5 s sleep that waited for discord.js's member sweeper. The bot has no member sweep any more.
- `misc` docs-path scan: dropped the `info.docs(` form, since no such call is left.
- Unused variables removed, and two no-op `.replace()` calls in `fun-pins`. `pinbottom` reads its JSON column with `dbJson`; `quickrank` uses its own `PUT_MY_REACTION` constant.

- `interactions` "a reply still in flight when the 200 ms ✓ fires": the 200 ms ✓ went with the old router, so the 400 ms slow callback raced nothing. The callback is now held 2.5 s, past the responder's ~2 s auto-defer, with the same assertion (its own commit).

No expected output changed in any test.

**Demo** (`demo/`) and **tools** (`tools/coverage-report/`)

- Bugs fixed:
    - A side that fails to start, or a port that is already in use, left the other side's fake Discord, edge and bot running. EADDRINUSE was also an unhandled `'error'` event that crashed the demo. Now `start()` waits for every side to settle and `main.ts` stops the demo before exiting. Checked by hand: a second `npm run demo` on a busy port prints `demo: listen EADDRINUSE …`, exits 1 and leaves no processes behind.
    - A flow file saved half-edited crashed the running demo: the flow list is re-read on every state push. The list now skips that file and logs why.
    - `expect.last.buttons` matched every `[bracketed]` text in the transcript (attachments, polls, link text). It now compares the message's button components.
    - A failed `npm ci` for a before/after ref left a half-installed `node_modules` that the next run took as done. The failed install now removes it.
    - "Copy as a flow" showed "Copied" even when the clipboard refused. The download now revokes its object URL.
- Cleanup:
    - Option types use the `OPTION` names instead of bare numbers.
    - Removed a dead branch in `names()`, an unused `ctx` parameter in `render.ts`, and six exports nothing imports.
    - Fixed docs that disagreed with the code: `SideState.ref` and `demo/tsconfig.json`.
- `coverage-report/report.ts`:
    - It keeps `src/` only, since no TypeScript is left at the root.
    - Its comment, and `vitest.config.mts`'s, now point at `start-bot.ts`, not `bot.ts`.

**Website sources**

- `check-links.mjs`: removed the empty `NOT_LINKS` set, and the docs-path comment names `docsError()`.
- `redirects.json`: the `"//"` note no longer mentions Netlify or `messages.ts`. The build skips that key.
- `website/package.json`: removed `preview`, which nothing runs (CLAUDE.md's npm-script rule).

**Project files**

- `config/config.example.json` now works as copied. Its placeholder sentences became a bogus error-reporting channel and listing tokens (A5 follow-up). The README documents each key instead.
- `test.yml`: the advisory knip step gave `src/fancy` as its reason. It now says the step lists unused framework API. Step names now mention the demo.
- `README.md`, `tests/README.md`:
    - The test hooks in the bot's code as they are now. It said "two env vars"; there are six hooks.
    - The third-party HTTP stub covers `fetch()` only.
    - The Postgres option for `useBot`.
    - Coverage comes from `start-bot.ts`.
    - The cleanup is finished.

**Plans and CLAUDE.md**

- `modernization.md`:
    - A status line: phases 1–6 and 8 done, plus what is still open.
    - Phases 4, 6 and 8 marked done; Phase 5 is done except for the DG markup, which is still in `src/docs/`.
    - "Repo cleanup" and "Code quality" say what was done and what wasn't.
- `framework.md`:
    - A preamble saying what each section is now: section 1 is the pre-port audit (dead paths, kept as the record), section 2 is the framework as built, sections 3–4 are finished.
    - 2.10 no longer mentions `Info`, `globalCommandNS` or `legacy.ts` (D3 follow-up :494).
    - Autoban's location is corrected.
- `libfancy-review.md` and `docs-content.md` are marked finished.
- `docs-style.md`: DG markup is described as the format, not as a stage before Markdown.
- `CLAUDE.md`: the cleanup is finished; points to `framework.md` §2 and the demo; `lint` covers the demo.

npm scripts: each root script is run by CI, a deploy or an agent, or is documented for the owner: `dev` runs the bot, and `demo` is the owner's UX tool. `website`'s `dev` is the documented live preview. I kept it, conservatively, though it is a watch-mode server.

## Bugs found

These are all in test or demo tooling. None is in the bot, so no KNOWN BUG tests were needed.

- The demo leaked bot and edge processes on a failed start or a busy port, and crashed on a malformed flow file.
- The demo's `expect.last.buttons` gave false failures.
- The harness left an edge running after a bot that never got ready.
- `reaction-games`' "not logged" assertion could never fail (it read a table nothing writes).
- `pinbottom`'s stop test didn't check the stop.

## Left, with reasons

- **Fixed sleeps that could flake.** These need reworking and a stability check, not a comment edit, so I didn't change them in a final review:
    - `ticket-legacy-logs` 200 ms
    - `security` 300 ms
    - `autodelete-permissions` 300/500 ms
    - `edge` 300 ms before counter deltas
    - `games-usage` 1.5/2.5 s flush waits
    - `channels` purge progress timing
    - `latency.test` and `flow.test` upper bounds on wall-clock time

    None has failed here. A follow-up task can switch them to `vi.waitFor`/`expect.poll` one by one.

- **Duplication the reviewers found, not merged:**
    - `interactions.test.ts`'s `setup()` vs `fwharness.ts`. Merging would change `fwHarness`'s `usage` output and two exact `menu.test.ts` expectations.
    - `answers.test.ts` vs `interactions.test.ts` "answering none".
    - The registration normaliser copied in `message-tools`/`ticket-commands`.
    - `member-events` overlaps `welcome-goodbye` and `settings`.
    - `edge-shards`' two `gatewayClient` copies.
    - `autodelete-slash`'s `suggest()` reaching into a private fake method.

    Each is a small follow-up. None is wrong today.

- **Demo:**
    - Ctrl+C during a side's slow startup still leaves that side's bot running (`side.bot` is set only once it is ready).
    - The `play()` pause/play race (two loops).
    - The UI's select lookup differs from the runner's `findSelect`.
    - Autocomplete errors are not shown.
    - The `"error"` side status is never displayed, because the demo exits.
    - Unbounded logs in a long demo session.

    All are for the owner's UX run, with the existing X1 review notes.

- **Snapshot wording.** `wire-features.json` (unit) shows raw `{Command|ticket invitation PASTE}` in a reply, because the unit harness doesn't render DG. The scenario snapshots don't, so the real bot renders it. That is D4.3's area (tickets); noted, not changed.
- **CI:** `nix fmt -- --ci` and building `website`/monitoring in `flake-update.yml` are still not done (existing A6 follow-up). They are outside a final review's scope.
- **`plans/framework.md` section 2** still has per-task notes ("B2.1", "until G1", "Added by G9"). They are accurate history of how each part was built, and the new preamble says so. Rewriting the whole section was more churn than a final review should do.
- **R1 leftovers for the owner:** the `LICENSE` year and `assets/emojis/emoji.png`.
- **`npx knip --include exports,types`** (advisory in CI) lists mostly `src/` framework types, which are D4.2/D4.3's area. The `demo/flow/flow.ts` types it lists are the flow format's documented API, so I kept them.

## Checks

| check                                                  | result                                                                                                     |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `npm test` (SQLite)                                    | pass (122 files: 1182 passed, 1 skipped); `vitest list` gives the same 1,089 tests as `main`, only renamed |
| `npm test` on Postgres 16 (local; CI uses 17)          | pass (121 files + 1 skipped: 1183 passed, 1 skipped)                                                       |
| `npm run lint`, `npm run knip`, `npm run format:check` | pass                                                                                                       |
| `npm run website:build`                                | 252 pages, links OK; `website/dist` byte-identical to `main`'s (`diff -r` against a `main` worktree build) |
| `npm run demo`                                         | starts and serves the UI; a busy port exits 1 with no processes left                                       |

## Assessment

The area is in good shape. The harness is small for what it does: the fake Discord is one large file, but it is organised by section, every member is used, and every helper has a comment that says what Discord does. The tests read as specifications. After this pass, no test name or comment refers to removed code, and the few that asserted nothing they claimed now do. The demo is the youngest code and the least hardened. Its process lifecycle was the weak spot, and the obvious leaks are fixed now. The rest of its rough edges are UX-run material. The weakest remaining point across the area is timing: a handful of scenario tests still use fixed sleeps where a wait-for would be exact. None has flaked here, but those are where CI flakes would come from. The plans now say what is done and what isn't, and they keep the history in its place.
