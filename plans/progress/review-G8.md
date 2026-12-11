# Review: G8 (channel tools)

_Reviewer's branch `claude/cleanup-G8-review`, based on `claude/cleanup-G8` at `f143dfd` (includes `d2a64ce`, the reworded removed-command notices). One fix commit on top: `67c64ae`._

## Verdict: BETTER than main

This is better than main once `67c64ae` is in. The security fix (send could post to another server) and known bug 15 are real fixes, each pinned before it was made. Every other user-facing difference is named, and I checked each one against main by running the same inputs. One must-fix was a regression: help no longer found a command by its alias. It is fixed on this branch.

## Must-fix

1. **`ip!help channels sendmany` (help by an alias) must keep working.** Fixed in `67c64ae`. On main the alias shows send's page. On G8 it answered "That help page could not be found." The owner's rule allows bug fixes only, and this was a regression rather than a fix, so I didn't accept it as a named change. Now `NewRouter.frameworkCommandDocsPaths` holds every text name of each framework command with a docs page (aliases too), filled in `runtime.ts`, and `commandDocsPath` looks names up there. It is a `Map`, so lookups by user text are safe. This replaces the scan of `Object.entries(globalCommandHelp)`. The new test "help finds a command by its old name too" passes on `origin/main` (I checked in a worktree) and fails on G8 without the fix.

No other must-fix items.

## Should-fix (not blocking)

- **purge: a failed delete of the progress message hides the success reply.** purge now deletes its progress message before replying, so if that delete throws, the user sees an error instead of "Succesfully deleted N messages", even though the messages are gone. That happens when someone deletes the progress message by hand during a slow purge. On main the success reply went out first and the failed delete came after it. Suggested fix: `.catch(log.warn)` on that one delete. It's small, but it's a product choice, so I left it for the worker.
- **Help text gets zero-width spaces from the new docs text.** The old `dgToDiscord` escaping puts a zero-width space into "here" and "everyone" in docs text. The new descriptions trip it ("anywhe​re", "the​re", "@every​one"), which shows up on copy-paste. The rendering code didn't change; the docs words did. This is for DOC2 or whoever owns `parseDiscordDG`.
- `arg.attachment` reads `resolved.attachments[id]` without `ownGet`. The id comes from Discord, so it's harmless, but B4's version uses `ownGet` (see below).

## 1. Parity

I ran one probe of 37 inputs on `origin/main` and on the branch and diffed every Discord call the bot made, with its content:

- **Byte-identical to main:** purge, slowmode, spoiler and send in DMs; `purge 1.5` / `-3` / no count / `0` with a custom prefix; slowmode on voice, news and thread channels, 7h, by id; send to a thread + voice + text channel, duplicate mentions with @everyone and a role mention, no args, an unknown id, `channels sendmany` in lower case, `SEND`; the `spaceChannels` notice with extra words; `ip!help settings prefix`, `help spacechannels`, `help vote`.
- **Differences, all named:** the docs text (help pages, usage lines in argument errors, the description in usage errors); `d2a64ce`'s notice text; a custom prefix in the removed notice is no longer escaped (`` `a_*channels spacing` `` instead of `` `a\_\*…` ``, named as change 7: the old escaping showed backslashes inside a code span); purge deletes its progress message before replying (named as change 1).
- **Permissions:** the user checks are the same as main (purge: Manage Messages in the channel; slowmode and send: Manage Channels; text spoiler: the bot needs Manage Messages). Neither version checks the bot's Manage Messages for purge or Manage Channels for slowmode: Discord's refusal shows, and the tests pin it. Bulk delete keeps main's rules: a 13-day margin, the message age from its snowflake (the same as discord.js's `createdTimestamp`), older messages deleted one at a time, a single message deleted on its own, pinned messages skipped but counted. "Discord's refusal, and the progress message stays" is pinned.
- **Slash payloads:** I captured the bodies on main and on the branch (`registration-order` and `channels` snapshots). Only descriptions differ (named: one re-post on deploy). Two other wire differences disappear in the sync's own `normalizeSCO` (it drops `false` and `null`), so they never trigger a re-post: `/slowmode set duration` now sends `"autocomplete": false`, and the `set` subcommand no longer carries the old manager's `"default_member_permissions": null`. Option names, types and `required` are unchanged. Interaction replies add `users: []`, `roles: []` and `components: []` (named; the same to Discord).

## 2. Pin first

- `5651ff2` (the pins) passes on its own code, which is main's: `channels.test.ts` and `slash-commands.test.ts`, 66/66, run in a worktree at that commit.
- Each later change to expected output is named in its commit: bug 15 (`7372079`), send across servers (`69c645a`), the port (`6c58ff3`: purge's delete order, `/purge count:0`'s prefix, allowed_mentions/components, `/spoiler`'s defer flags and missing-attachment error), docs (`83d8661`), and `d2a64ce`. The merge `8141317` swapped the pin `ip!help settings prefix` for `ip!help listroles`, because G7 changed that page on main; that's explained in the merge message. The rewritten `channels sendMany` test still pins the same text.
- `/purge count:0` now shows the guild prefix. On main it was racy (it usually showed `@inter·punct purge 25`). This wasn't a KNOWN BUG pin first, but the old output wasn't deterministic, so I accept it as named.

## 3. Bugs

- **Known bug 15:** fixed on the old code before the port. The progress ratio is now messages deleted over all messages. The test expects `(4 / 5)`.
- **send to another server (security):** the fix is complete for G8. `send` resolves `<#id>` only against `GuildState` for this guild. In a DM it still says "This command cannot be used in a PM" (byte-identical to main). Threads are in `GuildState`, so a thread mention is still listed as a failure, as on main. G8's other channel argument, `slowmode set channel`, uses the framework's `arg.channel`, which checks `c.guildId === scope.guildId` on text and takes Discord's `resolved` on slash. purge and spoiler take no channel argument.
- **Other commands with the same problem:** I found none on the old router. `send` was the only user of discord.js's global `mentions.channels`. The old router's channel argument (`argumentparser.ts:178`) and message links (`:514`) use `guild.channels.resolve`. Other global lookups take ids that users can't choose: the interaction's own channel (`SlashCommandManager.ts:735`, `:857`), ids the bot stored or that come from `custom_id`s on its own components (`messageActions.ts:46`, `fun/msgtools.ts:150`, `pinbottom.ts:36`), or a slash channel option, which Discord resolves within the guild (libfancy `autopublish/add.ts:41`, group G-autodelete). Nothing to list for other groups.
- **commandDocsPath fix (`9530aa6`):** correct. Without it, `{CmdSummary|purge}` showed "— Error :(" and `--gen-docs` failed. `67c64ae` extends it to aliases (above).
- **Docs-example recorder (`bc147ab`):** I recorded `DOCS_EXAMPLES_OUT` on main and on the branch (12 examples each). The only differences are purge's recording (now the reply, which was the point) and the purge docs text inside `help purge`. Every other example records the same as before.

## 4. Named behaviour changes

| change                                                                            | verdict                                                                         |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| purge deletes its progress message before replying                                | acceptable (the order of two events); see the should-fix about the failure case |
| `/purge count:0` shows the guild prefix                                           | acceptable: the old output was nondeterministic                                 |
| `/spoiler`: no `flags: 0` on the defer; a missing attachment is an argument error | acceptable: the same to Discord, and Discord always sends the attachment        |
| allowed_mentions/components on interaction replies                                | acceptable: the same to Discord                                                 |
| `ip!help channels sendmany` no longer found the page                              | **regression, undone** in `67c64ae`                                             |
| descriptions re-posted (docs)                                                     | acceptable: docs work is in scope (`plans/docs-content.md`); one re-post        |
| custom prefix in the removed notice not escaped                                   | acceptable: the old escaping showed backslashes inside the code span            |
| `d2a64ce` notice rewording                                                        | accepted by the owner                                                           |

## 5. Framework changes, and reconciling with B4

G8's framework additions are additive and unit-tested: `arg.number({integer})`, `arg.attachment`, `arg.duration({autocomplete:false})`, `Msg.files`, `none` on text, `ctx.textMessage`, and DiscordFacade's `messages`, `deleteMessages`, `edit` and `setSlowmode`. When G8 merges a main that includes B4 (`claude/cleanup-B4`), G8 must:

1. **`Msg.files`:** drop G8's `MessageFile`, `wireFiles` and the `attachments` it adds in `wireMessage`, and use B4's `Upload` (readonly `files`, a `spoiler` flag, numeric attachment ids). spoiler.ts can pass `{ name: file.filename, spoiler: true, … }` instead of adding `"SPOILER_"` itself; the wire name is the same. G8's `contentType ?? "application/octet-stream"` fallback goes away: B4 leaves `contentType` unset and `@discordjs/rest` 2.6.3 sniffs the bytes with magic-bytes, falling back to octet-stream. That fallback doesn't throw, so G8's comment ("it throws on files it can't read") doesn't hold for this version. Keep passing the attachment's `contentType` when it's known.
2. **`DiscordFacade.edit`:** take B4's (`edit(channelId, messageId, view: View)`, with `wireView(view, {edit:true})`). Remove G8's copies in `runtime.ts`, `context.ts` and `testing.ts`. B4's `testCtx` records edits in `edited`, not in `calls`, so `tests/unit/features/channels.test.ts`'s purge progress assertions move from `calls` "edit" entries to `ctx.edited`. Keep `messages`, `deleteMessages` and `setSlowmode` (B4 doesn't have them), typed with `View` where they take a message.
3. **`Responder.sendRaw(value, files?)`:** take B4's signature (`WireFile[]`, not `RawFile[]`) and B4's `filesOf` in `interactions.ts`. Drop G8's `wireFiles(shown)` calls.
4. **`arg.attachment`:** B4 also adds it, returning the raw `d.APIAttachment` (with `ownGet` and an optional `fileTypes`). Keep one, B4's: spoiler's slash form then reads `image.content_type` instead of `image.contentType`. G8's `Attachment` type can stay for `ctx.textMessage.attachments`, or become a `Pick<d.APIAttachment, …>` so both look the same. `command()`'s "attachment is slash only" check exists in both: keep one.
5. **Text replies with files:** G8's `TextReplies.reply` sends only text and rows, so `files` on a text reply are dropped. G8 doesn't hit this, because the text spoiler calls `ctx.discord.send`. B4's `reply` sends files and embeds with the first part, so take B4's.
6. Keep what B4 lacks: `none` on text, `ctx.textMessage` (`makeCtx` gets both `textMessage` and B4's `input`), `arg.number`, `arg.duration({autocomplete:false})`, and the `Command` type export (B4's `index.ts` exports more; take the union).

## 6. Checks

| check                                                                                                   | result                                                 |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `npm test`, SQLite, at `8ffdee1`                                                                        | 665 passed, 1 skipped (the PG-only test)               |
| `npm test`, Postgres 16 (local, `INTERPUNCT_CACHE_SWEEP_S=1 INTERPUNCT_CACHE_ACTIVE_S=1`), at `8ffdee1` | 666 passed                                             |
| `npm test` at the branch head `67c64ae` (f143dfd + fix)                                                 | SQLite: 666 passed, 1 skipped; Postgres 16: 667 passed |
| `npm run lint`, `npm run knip`, `npm run format:check` at `67c64ae`                                     | clean                                                  |
| pins at `5651ff2` on its own code                                                                       | 66/66                                                  |
| probe of 37 inputs, main vs branch                                                                      | differences only as listed in §1                       |
| docs examples recorded, main vs branch                                                                  | differences only as listed in §3                       |
