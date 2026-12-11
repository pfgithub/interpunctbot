# Phase 2a (security) + 2b.1 (reportError): branch `claude/p2-security`

Status: done. Full suite green 3× in a row (270 tests in 20 files, up from 263 in 19).

## What changed

### 1. Mentions off by default (2a.1)

- `bot.ts`: client-level `allowedMentions: { parse: [] }`.
- Raw REST sends don't get that default. `InteractionHelper.sendRaw` / `editOriginal` (`src/SlashCommandManager.ts`) now add `allowed_mentions: { parse: [] }` when a response has none. Game and panel messages were already typed to `parse: []` (`SampleMessage`).
- libfancy `mtmentions()` (`src/fancy/fancylib.ts`): `@everyone` is only allowed for an explicit pinging `AtMention({group})`. It used to be allowed on every message. The KNOWN BUG test is flipped, and 4 autopublish/autodelete snapshots now show `parse: []`.
- New `src/mentions.ts`: `pingUsers(...ids)` and `mentionsIn(template, extraUsers)`. `mentionsIn` allows exactly the mentions written in a stored template, which was vetted when it was set. It is computed from the template, not from the text after substitution, so a member's name can't add a ping.
- Intended pings now opt in explicitly:
    - **pinbottom** (`mentionsIn(stored text)`): Mention Everyone holders can still put `@everyone` in it, as decided 2026-12-10.
    - **welcome/goodbye** (`index.ts` `runEvent`): `{Mention}` pings the member, and arbitrary mentions set by someone with Mention Everyone still ping.
    - **tickets**: the header pings the creator plus whatever the welcome text mentions. The staff ping pings whatever it mentions (usually a role). Self-assign and double-join ping `{Mention}` plus template mentions. The log edit pings the owner, and the close DM pings the closer.
    - **Others**: spyfall invite (host and players), trivia winners, the 2-player join message (`fun/helpers.ts`), and quickrank reaction error replies (the reactor).
- **How I checked nothing intended was lost:** I instrumented the fake to dump every user, role and everyone ping per test, and ran the suite before and after the default changed. After the fixes the diff was empty: every ping the suite exercises still happens, except pinbottom and the libfancy `@everyone`, which changed on purpose. The instrumentation was not committed.
- **Fake-Discord check** (`tests/harness/fake-discord.ts`, `effectivePings`):
    - It covers REST message POST/PATCH, interaction callbacks (types 4 and 7), `@original` edits and follow-ups.
    - It applies Discord's rule: no `allowed_mentions` means parse everything.
    - It records any message that would ping `@everyone`/`@here` or a role. `useBot()` fails that test at teardown unless the test called `t.discord.allowPings()`.
    - Opted in: the pinbottom test, the ticket staff-ping test, and the new welcome-with-`@here` test.
    - There's a unit check of the rule in `security.test.ts`.

### 2. Prototype keys (2a.2)

- New `src/safekeys.ts`: `nullProto`, `hasOwn`, `ownGet`, `isPrototypeKey`.
- **Null-prototype:** `globalCommandNS`, `globalDocs`, `ginteractionhandler` (`NewRouter.ts`), `Database.getCustomCommands()` result, quickrank `nameAlias`/`emojiAlias`/`providesAlias` (on load), and the duration unit tables in `argumentparser.ts` and `fancylib.ts`. `ip!remindme 5 constructor` used to multiply by a function.
- **`ownGet`:** the slash-command router and subcommands, context-menu routes, the button dispatcher, and game kinds.
- **`GAME|` buttons:**
    - Missing game, or a non-numeric id: ephemeral "This game no longer exists."
    - Button kind ≠ stored game kind: "This button is no longer active." Before, it ran the wrong game's handler on the stored state.
- **Reserved names:** custom command, list, panel-command and quickrank names that are `Object.prototype` keys get "That name is reserved. Pick a different name." This replaces the misleading "already built into interpunct bot". Names are lowercased first, so `toString` → `tostring` is allowed: it's harmless.
- **Tests:**
    - The 3 KNOWN BUG security tests are flipped.
    - New sweep test feeding `__proto__`, `constructor`, `prototype`, `toString`, `hasOwnProperty` into text commands, help, custom commands, lists, quickrank names, `rank` names, durations, button prefixes, game ids, game kinds and slash command names. It asserts no crash and nothing stored under a prototype key.
- The ilt reason for button clicks is now `"button click on " + prefix`, not the whole custom_id.

### 3. Logging hygiene + reportError (2a.5, 2b.1)

- **New table** `error_reports` (`migrations/20261210120000_error_reports.js`, plain knex schema, works on SQLite and Postgres):
    - Columns: guild, fingerprint, source, message (≤300 chars), stack, context, count, first_seen, last_seen.
    - Unique on (guild, fingerprint), with an index on last_seen.
    - Fingerprint = sha256(source, message, top stack frame with the install path stripped), so it doesn't change per deploy.
    - Upsert is update-then-insert with one retry on a unique conflict. That works on knex 0.20 and old Postgres versions without `ON CONFLICT`.
- **`reportError(guild, source, error, context: ErrorContext)`:** `ErrorContext` only accepts `channel_id`/`message_id`/`user_id`/`route`/`kind`, and values are clipped. It prints one short line: `[error] source=… guild=… code=… message="…" ctx={…}`. The stack is printed only outside production.
- **Callers fixed:**
    - MessageCreate no longer stores `content`.
    - CancelPin no longer stores the whole message object.
    - TEat2 stores the event kind and ids, never reminder text.
- **Retention:** `startErrorReportRetention()` purges rows with last_seen > 30 days at ready and every 6 h, on shard 0 only.
- **Expected codes:**
    - TEat2 ignores 10008, 10003 and 40033. The NOISY "Unknown Message" test is flipped.
    - Autopublish ignores 40033 at the crosspost call. The NOISY test is flipped.
    - TEat2 "Missing Permissions" is still reported, but deduped: the test now checks a count of 2 and an ids-only context.
- **File logs removed:**
    - `guildLog`/`logs/__commands.log`, `reportILTFailure` writing `logs/__errors/*`, `mkdirSync("logs")`, and `mostRecentCommands` (never filled).
    - `reportILTFailure` now calls `reportError("0", "ilt", …, {route: reason})`, deduped.
- **Commands:** `logCommand(guild, channel, user, route)` prints `[cmd] guild=… channel=… user=… route="help"`, with the matched command name, `"unknown"` or `"/slash"`. Never content.
- **Removed console dumps** of message content, interaction data, panel lists, role-name args, argument-parser leftovers, pastebin ids, a fetch response, and the malformed-JSON config value (`Database.ts`). `onMessageUpdate`/`logMsg`/`devlog` are gone (they only printed content).
- **Error channel:** `logError` (the error-reporting channel post) no longer says "Hey @everyone" and no longer runs for ILT failures.
- **New `tests/scenarios/error-reports.test.ts`:**
    - Purge at startup, seeded via the new `useBot({ beforeStart })`.
    - A crashing command is one row with count 2.
    - A unique secret string sent as a command, as help args, and in a crashing message appears in neither the DB nor the bot's output.

### 4. Node flags

- `tests/harness/bot.ts` starts the bot with `--disable-proto=delete`; the whole suite passes under it.
- `src/shardmanager.ts` passes `execArgv: ["--disable-proto=delete"]`. `ShardingManager` forks shards with `execArgv: []` by default, so flags given to the manager process don't reach the shards.

## Decisions the owner may want to revisit

1. **Ticket ping/welcome:**
    - **New behaviour:** for new sets, `@everyone`/`@here` are stripped (with a warning) unless the setter has Mention Everyone. Users and roles are still allowed, because a staff role ping is the feature.
    - **Remaining hole:** a Manage-Bot admin without Mention Everyone can still make the bot ping a non-mentionable role, if the bot has Mention Everyone.
    - **Existing stored texts:** they keep pinging what they mention, as today.
2. **Dedupe scope** is per guild + fingerprint, not global. Rows are bounded by guilds × distinct errors, and per-guild rows help support.
3. **ILT failures:** command crashes etc. are recorded under guild `"0"`. `ilt()` has no guild.
4. **"Member X not found"** (quickrank reaction) now pings only the reactor. Before, it also pinged the missing member.
5. **Old `errors` table:** the migration does not drop it. Nothing writes to it any more, so truncate/drop it as an ops step. Dropping a table that size inside a deploy migration seemed wrong.

## Not done / follow-ups

- An eslint rule against `obj[userKey]` on plain objects: better after the TS5/eslint upgrade (build branch). After TS5 with `lib >= es2022`, `hasOwn` can become `Object.hasOwn`.
- With knex 3 (build branch), `saveReport` could use `.onConflict(["guild","fingerprint"]).merge(...)`. The current code works on both.
- `--disallow-code-generation-from-strings` wasn't tried. The Node permission model is the Nix session's.
- `client.on("debug", console.log)` was left for 2b.3. Debug lines don't contain message content.
- `src/commands/logging.ts` `deleteLogs` still unlinks `logs/<guild>.log` on guild leave (harmless leftover; repo cleanup).

## Merge notes for other branches

- **Bugs branch:**
    - `index.ts` changed around `runEvent` (new `member_id` parameter), `logCommand` (4 args, called after command matching), rank reaction sends, and the autopublish crosspost.
    - `SlashCommandManager.ts` changed around `sendRaw`, the dispatcher lookup and `logCommand`.
    - `tictactoe.ts` changed in the `GAME` handler (new `findGameData`).
    - `ticket.ts` changed in the welcome/ping commands and sends.
- **Every branch:** a new test whose bot message would ping `@everyone`/`@here`/a role must call `t.discord.allowPings()`, or it fails. `errorsFor()` helpers read `error_reports` (columns `source`, `message`).
- **Nix branch:**
    - Keep `--disable-proto=delete` on the shard processes. Shards are forked by `ShardingManager`, so set it via `execArgv` (as done here) or however shards end up being started.
    - The bot no longer creates or writes `logs/`, so it needs no write access there.
- **Build branch:** `src/safekeys.ts` exists for the `es2019` lib. `bot.ts` has a new `allowedMentions` client option next to `rest`.
