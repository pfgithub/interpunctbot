# B3: the dispatcher on @discordjs/core

_Branch `claude/cleanup-B3`. `plans/framework.md` §2.10, §2.11, the B3 row of §3.1: `messageCreate`, reactions and transient collectors move from discord.js's `Client` to `core`, with the raw payloads._

## Commits

| commit                                                                        | what                                                                                                                                                                                                                                             |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Pin the dispatcher                                                            | `tests/scenarios/dispatcher.test.ts` (16 tests) against the old dispatcher, plus a `dm` case in `usage.test.ts` and the harness option `testingUsers`                                                                                            |
| Framework: prefix parsing, one text registry, feature event hooks, collectors | `src/bot/framework/text.ts` (`parsePrefix`, `TextRegistry`), `src/bot/framework/events.ts` (hooks, `Collectors`), `Feature.events`; unit tests `tests/unit/framework/dispatch.test.ts` (11). Not wired                                           |
| Dispatcher on @discordjs/core                                                 | `src/dispatcher.ts`, `src/legacy.ts`, `src/collectors.ts`, `src/bot/features/unported.ts`, `Info.ts`, `index.ts` (the old listeners go: −230 lines), randomword's collector, `tests/scenarios/collectors.test.ts`, the harness's assertion check |
| dispatcher.test.ts: don't pin the race                                        | the hook-order test pinned a race (a reply vs. the transcript of the re-sent pinned message) that Postgres loses. The new test checks only the orders the dispatcher sets                                                                        |
| merge main                                                                    | after B2.1 and U1. Conflict in `src/bot/features/index.ts` only (`autodelete` first, then the unported hooks)                                                                                                                                    |
| plans                                                                         | §2.10, §2.11 and the file list in `plans/framework.md` describe what was built; this report                                                                                                                                                      |

## How it fits together

- `src/dispatcher.ts` (core `MESSAGE_CREATE`): collectors → `runMessageHooks(features)` → ignore bots → `parsePrefix` → `TextRegistry.match` → run the entry, or `unknownCommandHandler` → count usage. Core `MESSAGE_REACTION_ADD`: collectors → for people's reactions in guilds, `runReactionHooks(features)`.
- **One registry.** Built on the first message (the old router takes registrations until the first tick). It holds framework commands, which run through `runTextCommand`, and the old router's entries, which call the handler with an `Info` built on first use. The sorted name list is computed once. The old code sorted every command name on every message.
- **Feature-list order.** `src/bot/features/index.ts` lists `autodelete`, then `ticketHooks`, `pinbottomHooks`, `quickrankHooks` (in `unported.ts`). Messages run tickets then pinbottom; reactions run tickets then quickrank. When a group ports its feature, its hook moves into its feature and keeps its place in the list.
- **`src/legacy.ts`** builds the discord.js structures that old handlers take, from the payload and without calling Discord. It uses discord.js's own `_add` in one typed helper. A reaction's message is a partial with `author` from `message_author_id`. Each structure is built once per payload, memoised in a `WeakMap` that the GC bounds. Core's events fire just before discord.js applies the packet, so the helpers wait a microtask, or for `clientReady` for packets queued before it.
- **Info.** It is built only for old commands and the unknown-command path. Before, one was built for every message. The prefix is passed in, so the constructor's async load (and its `@inter·punct ` placeholder race) only happens for interactions. `shouldAlert` comes from the dispatcher: the channel's newest message, kept in a map only while a message of that channel is being dispatched. Framework commands get the same function. discord.js's `channel.lastMessageId` is no longer read.
- **Collectors.** `Info.handleReactions` (vote, trivia, quickrank) and the new `Info.handleMessages` (randomword) are adapters over `Collectors`. A callback is skipped if the collector ended while its structure was being built, so randomword can't congratulate two guessers. `done` rejects on a callback error, as discord.js's collectors did.
- **Test-only assertion.** With `NODE_ENV=test`, `src/collectors.ts` refuses a collector for a guild that `guildState` doesn't have, meaning the guild's events go to another bot process. `tests/harness/bot.ts` now fails any test whose bot printed "assertion failed". `tests/scenarios/collectors.test.ts` plays randomword in guilds on both processes of a two-process bot. I checked that inverting the assertion makes it fail.

## Behaviour changes (named in the switch commit)

1. **No REST fetch per reaction.** Today every reaction did a `GET` of its message, in guilds and in DMs. Now none does. Quickrank still fetches once a manager uses a rank emoji (its own `msg.partial` check), and the ticket invitation still fetches to count reactions. Both are in feature files I didn't own. `dispatcher.test.ts`'s two expectations went from 1 GET to 0.
2. **A collector ends after 15 minutes at most** (§2.11's bound). A vote that kept getting reactions used to run until it had gone a minute without one.
3. **pinbottom failures** are logged as warnings instead of swallowed silently.
4. `handleReactions` lost its reaction-removed callback, which had no caller.

No other expected output changed. Error paths keep today's semantics: a hook error stops the rest and is reported as `MessageCreate`.

## Found, pinned, not fixed (new KNOWN BUGs)

- **A custom prefix with capitals never matches.** The message is lowercased before the comparison and the prefix isn't. Pinned in `dispatcher.test.ts` and in the unit test. One-line fix in `parsePrefix`; owner: G7 (settings), or the framework.
- **A longer command name that fails the word check hides the shorter one.** `ip!warn eventuallyx` gives "not found" instead of running `warn`, and `ip!settings events welcomex` does the same. Pinned in both test files. Fix in `TextRegistry.match` (try the next name); owner: the framework.

## Files outside my scope

- `src/commands/fun/randomword.ts` (B2.3's): `MessageCollector` → `handleMessages`, four lines.
- `src/bot/features/index.ts`: three hook lines.
- `tests/harness/bot.ts`: `testingUsers` option, assertion check.
- `src/bot/framework/feature.ts`: the `events` field.
- `src/bot/framework/runtime.ts`: `textMessageOf` removed.
- `src/transport/` is not touched.
- Feature files are untouched apart from randomword. `ticket.ts`, `pinbottom.ts` and `quickrankReactions.ts` are called through adapters.

## For others

- **B4:** text-command reply rendering is unchanged and still in one place (`TextReplies` in `text.ts`). B3 adds only parsing and matching above it.
- **B2.3:** add `ctx.collect` over the runtime's `Collectors`. Trivia and randomword can then drop `Info.handleReactions`/`handleMessages`.
- **G5, G6, G9:** move your hook from `unported.ts` into your feature, at the same place in the list. When you no longer need `legacyMessage`/`legacyReaction`, the WeakMaps go with them.
- **D2:** `src/legacy.ts` and the `Info` building in `src/dispatcher.ts` are what's left of discord.js on the message path.

## Memory

- No new per-message REST calls; one per reaction is gone.
- Bounded state:
    - `newest`: channels with a message in flight.
    - `Collectors`: 15 minutes each.
    - `WeakMap`s keyed by payload: GC-bounded.
- `Info` and a discord.js `Message` are built only for commands; the ticket hook still builds a `Message` per guild message, as discord.js itself did.
- `GuildState` is unchanged, so `scripts/guildstate-memory.mjs` wasn't rerun.

## Checks

- Every commit: `npm test` (SQLite), `npm run lint`, `npm run knip`, `npm run format:check`. The framework commit was checked on its own (548 tests).
- After merging main: 574 tests pass on SQLite.
- Postgres 16, locally, with `INTERPUNCT_CACHE_SWEEP_S=1 INTERPUNCT_CACHE_ACTIVE_S=1` as CI's Postgres job runs:
    - First run: 548 of 549 passed. The one failure was the race described above.
    - After the test fix, `dispatcher.test.ts` passes on both databases.
    - After merging main: 573 of 574 passed. The one failure was `data-deletion.test.ts` "rejoining before the delay cancels the deletion", which timed out at 20 s; it passed when rerun alone (5/5). This is the known flaky test on F1's list, in code B3 doesn't touch.
