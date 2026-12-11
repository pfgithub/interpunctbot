# Review of X1: demo site foundation

_Reviewer: an independent session. Reviewed `claude/cleanup-X1` at `3d401258`, diffed against `origin/main...HEAD`. Fixes are on `claude/cleanup-X1-review` (based on `claude/cleanup-X1`), as three separate commits that pass the checks._

## Verdict: BETTER than main

X1 adds a working local dev tool and touches no bot code. It gives the UX run what it needs: `npm run demo` runs the real bot against the fake, the page covers every kind of interaction, flows are data that also run in vitest, and two git refs run side by side. The fake's changes are opt-in, apart from one small change that makes the fake more faithful (the attachments item under 3). The suite passes twice with no timing change. I found one bug that can fail the suite at random (a flaky test) and one fidelity bug (the demo sends reactions Discord can't send). Both are fixed on this branch, with a third small fix for ref handling. Nothing is left that must be fixed before merging.

## Fixed on `claude/cleanup-X1-review`

1. **A flaky test (must-fix): `ea86deb7`.** In `tests/unit/demo/flow.test.ts`, "gives up after maxMs" fires a `fetch` every 30 ms with `void`. A request still in flight when `afterEach` stopped the fake rejected with ECONNRESET as an unhandled rejection, and vitest then fails the whole run ("Errors 1 error", exit 1). It reproduced once in 8 runs of the file under load. Now the tests keep their requests and `afterEach` awaits them before stopping the fake: 0 failures in 13 runs. No expectation changed.
2. **The demo sent events Discord never sends (must-fix for fidelity): `d7b04f8a`.** The page showed **😀+** and **Apps** on ephemeral messages. Reacting there sent a `MESSAGE_REACTION_ADD` for an ephemeral message (screenshot 1 shows the 👍 on the "Only you can see this" reply), and Apps sent a message command on one. Discord allows neither. Now the page leaves those tools off ephemeral messages, and a flow's `react`/`menu` steps pick the newest message that isn't ephemeral, so an `on` that points at an ephemeral message fails the step. Covered by a render test and a new test in `flows.test.ts`. `demo/README.md` is updated.
3. **A ref from before the edge (should-fix): `86395c43`.** `--before 618a5271` (the commit before `src/edge`) made a worktree, ran `npm ci` (217 MB), ran a full `tsc` build, and only then failed, with a stack trace and git's `fatal:` lines, leaving the worktree behind. Now `prepareRef` checks for `src/edge/main.ts` in the commit first and fails in 0.4 s with one line: `demo: 618a5271 has no edge (src/edge): the demo runs commits from after the edge was added`. A bad ref gives `demo: not a commit: nonsense-ref (try git fetch?)`.

## 1. Does it work? Yes

I drove `npm run demo -- --test-features`, `--flow connect4` and `--before origin/main` with Playwright (viewport 1500×950, deviceScaleFactor 1). There were no page errors or console errors.

| tried                      | result                                                                                                                                                                    |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| text command (`ip!help`)   | ✓ rendered with markdown, mentions, code                                                                                                                                  |
| slash command with options | ✓ `/autodelete add role role:@Staff time:1h`, with role options as a list                                                                                                 |
| autocomplete               | ✓ `/autodelete remove`: typing `1` asked the bot, which suggested "1 - role after 1 hour"; picking it sent the command                                                    |
| button                     | ✓ "Open a ticket" as member: ticket channel created, ephemeral reply                                                                                                      |
| ephemeral visibility       | ✓ member sees "Only you can see this"; admin and owner don't; channel list follows overwrites (member doesn't see #config)                                                |
| select                     | ✓ `fwnew flip` role select, multi-select popover (0–3), `resolved.roles` sent                                                                                             |
| modal                      | ✓ `fwnew` Form: labelled text input and checkbox (type 23); the submit updated the card. An open modal survives a page reload                                             |
| components v2              | ✓ the card after Upgrade: container, text, section with a button; the fake's v2 rules (no content/embeds/poll, can't be removed, 40 components) are enforced and rendered |
| reaction                   | ✓ on a user message (`MESSAGE_REACTION_ADD`); on an ephemeral message ✗, now fixed (above)                                                                                |
| message context menu       | ✓ Apps → interpunct: ephemeral Edit / View source                                                                                                                         |
| switching users            | ✓ the header shows "viewing as", and channels and ephemeral messages follow the user                                                                                      |
| `--flow connect4`, Play    | ✓ all 13 steps ✓                                                                                                                                                          |
| `--before origin/main`     | ✓ both sides built and ran; mirrored text commands and clicks; the ticket flow played ✓✓ on every step                                                                    |
| Ctrl+C (SIGINT)            | ✓ "demo: stopping", no orphan bot or edge processes                                                                                                                       |

Screenshots (deviceScaleFactor 1) are in [`review-X1/`](review-X1/): [1](review-X1/1-tools-on-ephemeral.jpg) a reaction on an ephemeral reply (before the fix), [2](review-X1/2-mirror-failure-only-in-log.jpg) a mirror failure, [3](review-X1/3-select-modal-react-apps.jpg) a select, a modal's result, a reaction and the Apps reply.

## 2. Fidelity

I dumped the `INTERACTION_CREATE` and `MESSAGE_REACTION_ADD` payloads of a flow with a select, a button, a modal submit, a message command, a slash command with a user option and a reaction, and compared them with Discord's docs:

- Slash options: the subcommand group/subcommand tree, `resolved.users` + `resolved.members` (member without `user`, as on Discord). ✓
- Selects: `component_type` from the message, `values`, and `resolved` for entity selects. ✓
- Modal submit: label (18) → `component` with `custom_id`/`value`; checkbox `value: true`; `message` only when opened from a component; uploads in `resolved.attachments`. ✓
- Message command: `target_id` + `resolved.messages`. ✓
- Reaction: `message_author_id`, `burst`, `type`, `member`. ✓
- `member.permissions` are computed with the channel's overwrites. ✓
- Reply `interaction_metadata`: `id`, `type`, `user`, `authorizing_integration_owners {"0": guild}`, `interacted_message_id` for components, `original_response_message_id` for followups. ✓ The bot reads only `interaction_metadata.user` (`src/transport/cache.ts`).

Gaps. None of them matters to today's bot, so none is a must-fix:

- **Pre-existing on main:** `interactionBase` sends `authorizing_integration_owners: {}`. Discord sends `{"0": "<guild_id>"}` for a guild install, so the interaction now disagrees with its reply's metadata. It's a one-line fix, but it changes what the whole suite sends, so it belongs in its own commit.
- `interaction_metadata` has no `target_message_id` (message commands), `target_user` (user commands) or `triggering_interaction_metadata` (modal submits). The deprecated `interaction` field that Discord still sends is also missing.
- Pre-existing: `resolved.channels[].permissions` is always all permissions. On Discord it's the invoking user's permissions in that channel.
- The page's role option list leaves out `@everyone`, which Discord's picker offers.

## 3. The fake's changes and the suite

- **Latency is off by default:** `Latency` starts at 0/0. With no delay and nothing queued, `gateway()` sends synchronously, the same as before. `stop()` clears the queue. ✓
- **`storeInteractionReplies` is opt-in:** every new branch is guarded by the flag, or by `replyMessages`/`ephemeralFor`, which only it fills. This covers `messageOr404`, the GET messages filter, `@original` PATCH/DELETE (the source message is still tried first), the followup POST, the callback and `applyEdit`'s MESSAGE_UPDATE. ✓
- `onHttp` → `inflight` wrapper + `handleHttp` with try/finally. ✓ `resolvedFor` was only made public. ✓
- **Not opt-in:** `applyEdit` now honours `attachments` and uploaded files on every edit. That is more faithful, and the suite passes.
- **Nit:** the new `PATCH`/`DELETE /webhooks/:app/:token/messages/:message_id` routes answer 404 when `storeInteractionReplies` is off. If a future bot change edited followups by id, a test would get a quiet 404 instead of failing on "route the fake doesn't have". No bot code calls them today.
- **Nit:** `useBot`'s `afterEach` clears `slowRoutes` but not `latency` or `storeInteractionReplies`, so either one would carry over to later tests in the same file. No file mixes them today.
- **Suite:** `npm test` passed on X1's head (205 s), and twice on this branch's head (204 s, 206 s; 1037 passed, 1 skipped). Main's suite took 211 s on the same machine, so there is no timing change. The database layer wasn't touched.

## 4. Flows as data

- The format is clear and covers what the UX run needs: a world (roles, channels with overwrites/categories, users, emojis, pre-existing messages, `setup` steps), one action per step, sticky `as`/`in`, `on` for picking a message, `expect`, templates, and recording on the page (**Copy as a flow**). For a UX run that compares two builds, `expect` is enough. The snapshot of each channel's transcript gives the textual diff.
- All 6 flows run in `tests/scenarios/flows.test.ts` and pass. The converted scenario tests (button-games, ticket-commands, message-tools, fun) are unchanged: no diff outside the new files.
- **The unhandled-rejection check is sound enough:** `index.ts` logs "unhandled rejection" on `process.on("unhandledRejection")`, and the test scans only the bot output written during its own flow. A rejection that comes after the flow's last wait would be blamed on the next flow or missed. That's acceptable.
- Missing for some commands (listed in the report): DMs, threads, poll votes, reaction removal, user attachments. The UX run will hit these for the commands that need them.

## 5. Before/after

- **Worktrees:** one per commit in `~/.cache/interpunctbot-demo/<commit12>`, with a `.demo-built` marker. With the same lockfile, `node_modules` is a symlink and the worktree is 17 MB. With a different lockfile it gets its own `npm ci`: about 217 MB. A second start reuses the build. Cleanup is manual (delete the directory, `git worktree prune`), as documented.
- **Nit:** a linked `node_modules` is this checkout's live one. If this checkout's dependencies change later, an older cached ref runs against the new ones. Comparing the lockfile at each start, not only at creation, would catch it.
- **A ref from before `src/edge`:** now fails at once (fix 3).
- **Mirroring:** the heuristic (newest message with the button, or the position from the end) worked for every flow. When the sides diverge (screenshot 2: Join Game clicked only on the left, then column 1 mirrored), the right side's step fails with `no message with a button "1" in #general`. That message is understandable, but it appears only in that side's log tab, which isn't the one selected by default. The pane itself shows nothing. **Should-fix for the UX run:** mark a failed mirrored step on the pane header or in the status bar.

## 6. Security

- The demo listens on `127.0.0.1:4321`, and the fakes listen on 127.0.0.1 too. I checked the listening sockets: nothing on 0.0.0.0 apart from the container's own port 2024.
- The bot and edge processes, including those built from a ref's worktree, get `-r tests/harness/no-network.cjs` from this checkout (`HARNESS`), so they can't connect anywhere but localhost. The token is the fake's, written only to the edge's credentials directory. The bot gets none.
- The static server serves a fixed allowlist of 8 files: no path traversal. Flow names come from `listFlows()`. Rendered text goes through `escapeHtml` everywhere I looked.
- **Should-fix (low risk):** the WebSocket server doesn't check `Origin`. Any web page open in the same browser could connect to `ws://127.0.0.1:4321/ws` and drive the demo: run steps, switch flows. The blast radius is the fake world, which can't reach the network. Still, a `verifyClient` that accepts only the `http://127.0.0.1:<port>` and `http://localhost:<port>` origins (localhost for WSL) would close it.

## 7. Code quality

- **TypeScript without a build step:** the UI is served with `stripTypeScriptTypes`, and the server runs under `--experimental-transform-types`. It reads well, with plain functions returning HTML. `render.ts` and `markdown.ts` are unit-tested. `app.ts` (972 lines) is the one large file. Its event handling is a single delegated `data-act` switch, which is easy to follow. There's no new dependency: `ws` was already a dev dependency.
- **Checks:** lint covers `demo` (eslint with its own `demo/tsconfig.json` + `tsc -p demo`), and knip covers `demo/**`, with `app.ts` as an entry. Prettier covers everything.
- **npm scripts:** only `demo` is new. ✓
- **Commits:** the move of `startBot` into `start-bot.ts` changes only `__dirname` → `import.meta.url` and the imports, and its commit message says so.
- **`demo/README.md`:** accurate in every part I tried: options, the flow format, the latency defaults, the cache and the pre-edge limit. I updated it for fix 2.

## 8. Checks at this branch's head

`npm test` passed twice, and `npm run lint`, `npm run knip` and `npm run format:check` pass. `npm run website:build` passed at X1's head ("links OK: 250 pages"). The fixes don't touch `website/` or `src/`.
