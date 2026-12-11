# Review of B3: the dispatcher on @discordjs/core

_Independent review of `claude/cleanup-B3` at `4c91882`, against `origin/main`. The review branch is `claude/cleanup-B3-review`._

## Verdict: BETTER than main, after one must-fix that this branch fixes

Without the fix, B3 was WORSE for one user-facing reason: a vote that people kept voting on was cut off about 16 minutes in. Commit `717ba65` on this branch restores main's lifetime. With it, the dispatcher matches main's behaviour, with the differences listed below. It also drops one REST GET per reaction and one `Info` and prefix load per message, and the message, reaction and collector paths now sit in one small file.

## Must-fix

1. **Vote's collector was capped at 15 minutes (behaviour change 2). Fixed in `717ba65`.**
    - On main, `handleReactions` used a discord.js `ReactionCollector` with no time limit. Vote ends itself 60 s after the last vote, through a countdown that each reaction resets, so a vote ran for as long as people kept voting.
    - On B3 the collector stopped at 15 minutes. After that, reactions stopped resetting the countdown, and the vote ended about a minute later while people were still voting.
    - The fix: `Collectors` takes `idle` (end once nothing has arrived for that long, with no total cap), and `handleReactions` passes it through. Vote uses 2 minutes, longer than its own 60 s countdown, so the collector never ends before the vote does.
    - It is pinned by a new test in `long-timers.test.ts`: a new voter every 18 bot-seconds for 17 bot-minutes, and the vote is still running at the end. It passes on main and failed on B3. A unit test in `dispatch.test.ts` covers `idle`. `plans/framework.md` §2.11 now says this.

No other must-fix.

## 1. Message dispatch: order and parity

Old order, from main's `index.ts` `onMessage`: build an `Info` for every message → ticket transcript hook (guild messages, bots included) → `shouldIgnore` → pinbottom (errors swallowed) → prefix → longest match → old or framework command, or `unknownCommandHandler`. discord.js collectors ran on their own `messageCreate` listeners.

New order, in `src/dispatcher.ts`: collectors → feature message hooks in feature-list order (tickets with `ignored: true`, then pinbottom) → `shouldIgnore` → `parsePrefix` → `TextRegistry.match` → entry, or `unknownCommandHandler`. That is the required order.

These are the same as main:

- **Ignored messages.** `shouldIgnore` has the same rule (`author.bot` unless `testing.users` lists them). Webhook authors carry `bot: true` in the payload, as discord.js read it. System messages take the same path on both: content is empty, so there is no command; in DMs the empty command text returns early, as main's `if (commandText)` did.
- **Hook order.** Tickets run before the bot check and pinbottom after it, as on main. A hook error stops the rest and is reported as `MessageCreate`, as main's outer `try` did.
- **DMs.** The prefixes are the mention, `ip!` and `""`, the same list. The `kind` mapping is identical.
- **Matching.** Names are sorted and reversed, the first `startsWith` wins, and the same word-boundary check applies. Arguments are the rest of the text, trimmed. The registry is built once, on the first message. That is safe: NewRouter freezes its registrations on the first tick, and `runtime.ts` refuses a name in both registries on that same tick, so `TextRegistry`'s throw on a duplicate can't fire in production.
- **Usage counting.** The same calls with the same arguments: `countTextCommand` (with `message_content` for prefix kinds in guilds), `countResult`, and the unknown path's name from `res.result`.
- **`shouldAlert`.** On main it compared with discord.js's `channel.lastMessageId`. discord.js v14 doesn't set that on a REST send (`TextBasedChannel.send` only `_add`s the message), so it changed only on the gateway echo. B3's `newest` map is updated on the same echo, so the two agree. I checked this on main with an `ip!send #same-channel` probe.
- **Partial messages.** `MESSAGE_CREATE` payloads are never partial, so main's `msg.partial` fetch branch had nothing to do.

Differences. None of them changes a reply:

- **The command and unknown-command paths are now awaited.** On main they ran in the background. A throw in the unknown path after `unknownCommandHandler` (from `nr.reportError` or the counters) used to be logged as "command handler failed". It now goes to `reportError(..., "MessageCreate")`. This is internal only.
- **A message in a channel discord.js doesn't have cached.** On main, discord.js dropped such a message, so nothing ran. Now the hooks and framework commands run, and an old command or the unknown path throws "a message in a channel discord.js doesn't know", which is reported. I found no channel type where this happens today, since the Guilds intent caches channels and threads, and DMs are created.
- **The `Info` start time** is taken when the message arrives, not when the `Info` is built. Microseconds apart.
- **Pinbottom errors** are logged as warnings instead of swallowed (behaviour change 3, internal).
- **Fewer database and REST calls.** No `Info` per message means no background `getPrefix` per message.
- **Startup edge case.** `src/legacy.ts` waits for `clientReady` and then one microtask. discord.js drains packets queued before ready one `setImmediate` at a time, so a packet queued before ready may be built before discord.js has applied an earlier queued packet, such as a `CHANNEL_CREATE`. This can only happen in the first moments after a reconnect, and the worst case is the "channel discord.js doesn't know" error above. Minor; no fix needed before D2.

## 2. Reactions

- **No GET per reaction.** `message_author_id` comes from the payload. Main did `reaction.fetch()` for every reaction by a non-bot, including in DMs, where the handler then returned at `!msg.guild`.
- **DMs.** The hooks are skipped, as before. Collectors still see DM reactions, as discord.js's did.
- **Uncached messages.** The handlers get a partial message, with `guild` and `channel` from the ids and `author` from `message_author_id`.
- **Removes.** Neither main nor B3 handles reaction removes in the dispatcher. `handleReactions`'s remove callback had no caller (behaviour change 4). Vote's tally still reads discord.js's own reaction cache on the bot's message, which discord.js keeps updating.
- **Order.** Tickets, then quickrank, stopping at the first that returns true, as main's `onReactionAdd` did. The bot check uses `data.member.user.bot`. Main read `user.bot` from the same member payload, so they are equivalent in guilds.
- **What the handlers read from the message:**
    - The ticket handler reads `message.guild`, `message.channel` (type, name, parent), `message.id` and the reaction's users. All of these come from caches or ids. Only the invitation path needs the count, and it does `rxn.fetch()` because the reaction is partial.
    - Quickrank reads `msg.guild.members.resolve(user)`, which works because `legacyReaction` adds `raw.member`, and `emoji.id` and `msg.id`. It fetches before it reads `msg.author`. None of the handlers reads content, embeds or the author's member from the unfetched message.
- **One small shift.** Quickrank's confirmation collector now registers after a real `msg.fetch()`, where main's fetch was a no-op because the message was already fetched. On main the same window existed earlier, in `reaction.fetch()` before the handler ran. Not a change anyone would notice.

## 3. Collector lifetimes on main

| collector         | main                                                                                                                                                   | B3 (before the fix)           | now                                     |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------- | --------------------------------------- |
| vote              | no time limit; the vote ends 60 s after the last vote (`countdown.reset()` in the callback), however long that takes                                   | 15 min cap: **cut off**       | `idle: 2 min`: lasts as long as on main |
| trivia            | no time limit; ended by `setTimeout(…, 20000)`. Leaked on main if `gameMessage.react` threw before the timeout was set, unless the message was deleted | 20 s; the cap bounds the leak | same                                    |
| quickrank confirm | no time limit; ended after a 60 s timer or ✅. Leaked on main if `msg.react("✅")` threw, for example on missing permissions                           | 60 s; the cap bounds the leak | same                                    |
| randomword        | `time: 10_000`                                                                                                                                         | 10 s                          | same                                    |

discord.js collectors also ended on message, channel or guild delete. `Collectors` doesn't. The only visible effect: if a trivia message is deleted mid-question, trivia now waits out its 20 s before failing to edit, instead of failing at once. That is an error path, with no reply either way.

## 4. Behaviour changes 1, 3, 4 and the KNOWN BUGs

- 1 (no GET per reaction), 3 (pinbottom logged) and 4 (unused remove callback): confirmed. None changes what users see.
- I ran B3's `dispatcher.test.ts` (with B3's harness) against main: 15 of 17 pass. The two that fail are exactly the "0 GETs" expectations of behaviour change 1. Both KNOWN BUG tests pass on main, so both bugs exist there:
    - **Custom prefix with capitals.** Main lowercases the message and compares it with the prefix as stored.
    - **Longer name hides a shorter one.** `ip!warn eventuallyx` gives "not found".

## 5. `src/legacy.ts` and the old handlers

- **Messages for commands.** These are built with `channel.messages._add(raw, false)`, the constructor discord.js's own `MESSAGE_CREATE` uses. So `member` (added from `raw.member`), `mentions` (`send` reads `mentions.channels`), `guild`, `channel`, `author`, `reply()`, `react()`, `delete()` and `fetch()` all behave as on main.
- **The message isn't cached.** Main's `MessageManager` cache already had `maxSize: 0`, keeping only the bot's own messages (`src/transport/cache.ts`), so `messages.cache` lookups of user messages missed on main too.
- **The member cache sweep** works as on main: the `Message` keeps its own reference.
- **I found no method that now throws or returns different data for the old handlers.** I grepped `messages.cache`, `.member`, `.fetch(` and `reply(` across `src/commands`, `src/events` and the hooks.

## 6. Collectors and the test-only assertion

- **Test-only.** `ownsGuild` is passed only when `NODE_ENV === "test"`. The harness and `registration-order.test.ts` set that. Production's nix module sets `NODE_ENV=production`. Even if it were set in production, it would only throw for a misrouted collector.
- **Clean-up.** `stop()` clears the timer, removes the entry from both maps and deletes empty sets. Ending twice is harmless.
- **No leaks found.**
    - The `legacyHandle` race promise is collectable once the entry is gone.
    - The `WeakMap`s are keyed by payload.
    - `newest` holds one entry per channel with a message being dispatched. A long command, such as a vote, keeps its channel's entry while it runs, which is bounded by the commands running at the time.
    - An `idle` collector is bounded by activity, exactly as main's vote collector was.
- **Unhandled `done` rejections.** A callback error rejects `done`. Vote and quickrank don't await it, so this is an unhandled rejection, the same as main's `errCb`.

## 7. Checks

All runs were on Node 22 (the container has no Node 24).

- **B3 head `4c91882`:**
    - SQLite: 574/574 pass.
    - Postgres 16, with `INTERPUNCT_CACHE_SWEEP_S=1 INTERPUNCT_CACHE_ACTIVE_S=1`: all 574 pass.
- **Review head:**
    - SQLite: 576/576 pass.
    - Postgres (same settings): 576/576 pass.
    - `npm run lint`, `npm run knip` and `npm run format:check` pass.
