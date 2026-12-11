# Review of G9 (welcome/goodbye, pinbottom and the message tools)

Reviewed `claude/cleanup-G9` at aeeb61b (main merged in) against `origin/main` (b375b1d). The fixes are on `claude/cleanup-G9-review`, based on aeeb61b.

**Verdict.** aeeb61b as it stands is **WORSE than main**. It has one security regression: a forged `EDITMSG` or `MSGACT` custom_id can edit the bot's message in another server, or read any message's source there. With the fix on this branch it is **BETTER than main**:

- it fixes two pinned bugs (an empty welcome message, and pinbottom's orphaned copy);
- it deletes about 1,080 lines of old code;
- the permission rechecks are now pinned by tests;
- every behaviour change is named.

## Must-fix

1. **Done on this branch (0b2bf56). EDITMSG and MSGACT accepted a message in another server.** The problem is in `src/bot/features/msgtools/common.ts`. `permsIn` called `GuildState.permissionsFor(channel, user, roles)`. That call takes the guild from the channel, but the roles from the interaction. For a channel in a server the user isn't in, that server's @everyone base and overwrites therefore counted, and the user's roles from their own server matched nothing.

    A button press or modal submit can carry any custom_id. The code's own comments assume this ("anyone can send one by hand"). So a member of server A could send `EDITMSG|<channel in B>|<bot message in B>`. If B's @everyone had Manage Messages in that channel, they could open the Edit modal and submit an edit. `MSGACT|source|<channel in B>|<any message>` returned the text of any message in a channel @everyone can read, which is the default.

    main refused all of these. discord.js's `channel.permissionsFor(user)` returns null for a user who isn't a member of that guild.

    **Fix:** `permsIn` counts no permissions for a channel outside the interaction's guild, or outside any guild. The refusals are then main's texts.

    The new test, "EDITMSG and MSGACT ids naming another server's message are refused", passes on main (b375b1d, run in a worktree). It failed on aeeb61b with all four forged ids: the modal opened, "Edited!" was answered and the message was changed, a second modal opened, and "Message source:" was sent.

    `arg.message` was already safe. It checks the link's guild and that the channel belongs to it (`scope.guilds.channel(channelId)?.guildId !== guildId`), then fetches, as argumentparser.ts did. Neither `fetchMessage` nor the menu's own fetch checks the guild. The menu's target is always in the interaction's channel, and the actions now do the check themselves. A future user of `ctx.discord.fetchMessage` with ids from a custom_id must check the guild itself; see follow-ups.

There are no other must-fixes.

## 1. Parity

**Registration.** I extracted `/msgs` and `interpunct` from the registration-order snapshot at main and on the branch, and diffed them. The differences:

- The subcommand and option descriptions: named change 6.
- **Not named.** On main, the subcommands under `/msgs` carried `"default_member_permissions": null`; the framework doesn't write it on subcommands. Discord defines that field only on top-level commands, so this changes nothing. The top level keeps `null`.
- **Not named.** `/msgs` and `interpunct` move from 3rd and 13th place to the end of the bulk-overwrite list (the framework commands come last). Discord matches commands by name, so this changes nothing.
- `interpunct` is the same: `{type: 3, description: "", default_member_permissions: null}`.

The worker's report says "the registered payload is unchanged apart from the docs commit's descriptions". The two unnamed items should be added to the report, but neither is user-facing.

**Outputs, errors and permissions** (main's code next to the branch's, plus the pinned tests):

- **sendmsg / SENDMSG.**
    - Same texts.
    - Main checked Manage Messages on the button and again on the modal; the branch checks it through `requires` on both.
    - With unknown guild state, sendmsg now denies (named).
    - Never pings: `raw()` has no pings, so `allowed_mentions: {parse: [], users: [], roles: []}`.
- **editmsg / updatemsg / EDITMSG.**
    - Same texts.
    - The author and Manage Messages are checked on the button and again on the submit (main did both).
    - Main's "I can't edit that message. I'm not sure why." (`!message.editable`) can't happen any more. Named.
    - The edit sends only content and `allowed_mentions` with nothing allowed (named change 3; still no pings).
- **viewmsgsource.** Same texts. It is private on slash and menu, and public on text (as main).
- **The menu.** Same texts and ViewChannel check. The "nothing" reply has `components: []` (named).
- **welcome/goodbye.**
    - `replaceAll` gives the same result as `streplace`: a value is never scanned again.
    - `escapeLikeOldRouter` is `safe()`.
    - The goodbye "bot removed" check (`guildName === undefined`) is equivalent to main's `!guildState.has`.
    - The {Name} sources are the same.
    - `setterMentions` and `hasMentionEveryone` are guild-level, with owner and Administrator meaning all permissions, as discord.js's `member.permissions`. Mentionable roles come from GuildState.
- **pinbottom.** Same texts, and the same mention strip and warning. The order is: warnings, then the channel check.
- **The `settings …` notices.** The text of every notice is identical to main's `src/commands/removed.ts`, including the explicit "3.0" on `settings permreplacements`, where the framework's default would leave the version out. `settings events welcome|goodbye` are aliases of the framework commands. Their usage line changed with the docs (named change 6, `dispatcher.test.ts`).

## 2. Old buttons

16fbd3b adds "main's custom_ids (no #n# position) still work". It sends main's exact custom_ids:

- `SENDMSG`: the button, then the modal;
- `EDITMSG|c|m`: the button, then the modal;
- `MSGACT|edit|c|m` and `MSGACT|source|c|m`.

It checks the modal custom_ids that come back (`SENDMSG` and `EDITMSG|c|m`, so a modal opened from an old button submits an id that main and the branch both read), the sent and edited contents, and the private source. It passes on main (b375b1d) and on the branch.

## 3. Permissions and pings

- **No new pings.** Every send and edit by the message tools carries an empty `allowed_mentions`. Welcome, goodbye and pinbottom send what was stored when the text was set. Without stored mentions, older configs fall back to `mentionsIn(template)`, as main did. {Name} is escaped and can't add a ping.
- **The rechecks on submit and on press.** They existed on main too: `canSendHere` on the SENDMSG modal, and `confirmEditable` on the EDITMSG modal and on every menu button. The branch keeps them and pins them, which is parity, not new behaviour. They are correct, apart from the cross-guild hole fixed above.
- **editmsg edits only the bot's own messages in this guild.** It checks `authorId === botUserId`. The guild is checked by `arg.message` (links) and now by `permsIn` (custom_ids).

## 4. Pin first

- The pin commits' tests (message-tools, pinbottom, welcome-goodbye and usage, 85 tests) pass at 600f0ff. That commit still has main's old welcome, pinbottom and msgtools code; its parents add only unused framework pieces.
- I compared every removed expected line from 600f0ff to aeeb61b in those files and their snapshots. Each one is:
    - a named change (1, 2, 3, 6, the menu's `components: []`);
    - a KNOWN BUG flip (an empty welcome message; pinbottom re-set);
    - or G11's new `/arg/message` wording, from the merge of main (`src/bot/features/help/argPages.ts` on main).
- d73b8b8 adds two pins for settings stored before the port (point 6).

## 5. The named changes

- **1: a slash answer after a warning is a followup.** It is visible. On main, the answer after a warning left the interaction: it was a separate channel message starting `<@user>,`. It didn't ping (the client default is `parse: []`), it needed Send Messages in the channel, and it couldn't be private.

    I count it as a bug fix: the old router posted outside the interaction. The framework has no channel-message answer, so keeping main's form would mean adding one only to reproduce the artifact. It is named in the commit and in the report, and pinned first (the welcome-goodbye and pinbottom slash tests). Acceptable, but **the owner should list it with the bug fixes**, since the report puts it under "behaviour changes".

- **2, 3, 4 and 6.** Acceptable.
    - 2 has no visible effect.
    - 3 is equivalent on the wire (nothing pings either way).
    - 4 is a pinned KNOWN BUG fix.
    - 6 is the docs pass that every group gets.
- **5: pinbottom on re-set.** Acceptable as a bug fix. Main posted the old text at once and then forgot that copy, so every re-set left one orphan. Now the next message posts the new text and deletes the last copy.
    - **The delete fails** (the copy is already gone, or a 403): it is logged and the new id is stored. That copy is orphaned, as on main. The new pin covers a gone copy.
    - **The send fails:** the error is logged and nothing is stored. The throttle timestamp is already set, so the next try is 5 s later, as on main.
    - **Stop** (no message) keeps `lastestPinBottom`, and the copy stays in the channel. On main a fresh copy of the old text stayed. If pinbottom is set again later, the first repost deletes that old copy, which is what you'd want.
    - **Two bot processes.** The edge shards by guild, so a guild's messages, interactions and member events all go to one process. `forgetLastPost`, the throttle map and the cached `channeloptions` are all in the process that also runs the hook. No timed event touches pinbottom.
    - **Within one process.** `updatePinbottom` is a read-modify-write of the whole `channeloptions` JSON across one await. A command and a repost at the same moment can lose one write (documented in `storage.ts`). Main had the same race with a longer window (across the send).
    - Main's "I don't have permission to send messages in #channel :(" is gone, because the post that caused it is gone. The channel check before it remains.

## 6. Data

- **The `events` cache.** The only write is `setEvents` → `_setJson` → `_set`, which writes through to the process cache. `deleteAllData` drops the guild's cache. Nothing else writes `guilds.events`: no tool or migration, and `stats.ts` only reads it. With guild sharding, one process serves each guild's commands and joins, so the cache can't go stale across processes. The cached value is the JSON string and each read parses it, so callers don't share objects.
- **`addError`.** It was a no-op; nothing stored or read those errors, and no `/errors/ipscript/*` docs page is linked from code (only `website/scripts/check-links.mjs` and old plan text mention it). Removing it is safe. Welcome failures stay silent, as before.
- **No migration.**
    - Existing `events` JSON with and without `mentions` was already pinned.
    - d73b8b8 adds the legacy `welcome`/`goodbye` columns (`%s`/`@s`, posted in the system channel through the new `GuildLookup.systemChannel`). This test passes on main and on the branch.
    - It also adds a pinbottom config with no `pinBottomMentions` and a `lastestPinBottom` that no longer exists. This test passes on 600f0ff and on the branch. Main has no `pinbottom.test.ts`; main GETs the old copy first and sends no DELETE when it's gone, so the test asserts only the post, its pings and the stored id.
    - The stored keys are unchanged: `events.userJoin` and `userLeave`; `channeloptions[ch].pinBottom`, `pinBottomMentions` and `lastestPinBottom`.

## 7. Framework additions

Reviewed: `withWarnings` (`warned`), the member hooks with `BackgroundCtx`, the message hooks' ctx, `fetchMessage` and `editText`, `Arg<T, P>.resolve` with `resolveArgs`, `arg.message`, `arg.textOnly`, a modal field's `key`, `messageAction` and the menu, `mentions.ts`, and `GuildLookup.systemChannel`. They are additive and each has unit tests.

- `refine` refuses a kind that resolves.
- `optional` passes `resolve` through.
- Resolving runs before the late `requires` checks (the bot's permissions in a channel argument). That is right, because the arguments those checks read are the resolved values.
- `fetchMessage` re-throws errors other than 10003, 10008 and 50001. Main swallowed all of them; now a 5xx is reported as an error rather than "I can't find that message". This is minor, and better.

**Conflicts.** I trial-merged each in-review branch into aeeb61b and committed none of them.

- **G1** (c157c9d):
    - `args.ts` `refine`: G1 adds `opts.page`, and G9 adds the resolve guard. Keep both.
    - `framework/index.ts` type exports: G9 adds `FetchedMessage`, and G1 adds `GuildLookup`. Keep both.
    - `index.ts`: G1 still has `import "./src/commands/removed"`, which G9 deleted. Drop the import; G1 doesn't change `removed.ts`.
    - `channelmanagement.ts` imports, `plans/framework.md`, and the registration snapshot.
- **G4** (e0be95d):
    - `arg` object: `message` and `backtick`.
    - `framework/index.ts`: `withWarnings`, and G4's `TextFallback` export.
    - `feature.ts`: `messageActions` and `textFallback`, both in the type and in the Registry.
    - `features/index.ts`: G4's `customCommands`, and G9's `welcome` and `pinbottom` in place of `pinbottomHooks`.
    - `fwharness.ts`: G9 returns `usage`, and G4 adds `text` and `fallback`.
    - `plans/framework.md` and the snapshot.
- **G10** (90997be):
    - `context.ts`: `FetchedMessage`, and G10's `DiscordUser`/`GuildMember` along with its facade methods.
    - `features/index.ts`: G10's `fun`, next to `welcome`.
    - `src/commands/fun.ts`: G9 removes the msgtools import.
    - `plans/framework.md` and the snapshot.
    - `/help/fun`'s Messages section is G10's (see G9's follow-ups).

**`plans/framework.md` §2.4 and §2.7.** Main's repair (319b5bd) and G9's are clean after the merge: there are no NUL or U+FFFD bytes, and no SPLIT marker. The branch's merged §2.4 is main's paragraph (with G7, G8 and G11's additions, including `emoji`) plus G9's list. Its §2.7 is main's paragraph plus G9's `fetchMessage`, `editText` and `systemChannel`. **Keep the branch's wording.** It contains everything main's does, and the only addition is G9's.

## 8. Checks

| check                                                                                | aeeb61b (G9 head)               | d73b8b8 (this branch)                               |
| ------------------------------------------------------------------------------------ | ------------------------------- | --------------------------------------------------- |
| `npm test` on SQLite                                                                 | 78 files, 778 passed, 1 skipped | 782 passed, 1 skipped                               |
| `npm test` on Postgres 16 (`INTERPUNCT_CACHE_SWEEP_S=1 INTERPUNCT_CACHE_ACTIVE_S=1`) | 78 files, 779 passed            | 78 files, 783 passed                                |
| `npm run lint`                                                                       | clean                           | clean                                               |
| `npm run knip`                                                                       | clean                           | clean                                               |
| `npm run format:check`                                                               | clean                           | clean                                               |
| `npm run website:build`                                                              | clean (226 pages, links OK)     | not affected (tests only and one msgtools function) |

## Follow-ups (not blocking)

- **`ctx.discord.fetchMessage` ids from a custom_id.** Anyone using `fetchMessage` with ids taken from a custom_id must check that the channel is in `ctx.guild`. A helper for this (`guildChannel(ctx, id)`), or a guild check in the menu's `runMessageAction`, would make it hard to forget. Owner: framework.
- **`permissionsFor` with another guild's channel.** Callers giving `permissionsFor(channel, user, roles)` a channel of another guild get that guild's @everyone. A guard in GuildState, taking an expected guild, would fix the class. Owner: framework.
- **The two registration differences** (subcommand `default_member_permissions`, and order) should be named in `plans/progress/cleanup-G9.md`. Owner: G9.
- **List change 1 with the bug fixes** (the owner's call). Owner: queue.
- The worker's own follow-ups stand: the `/help/fun` line (G10), updatemsg kept separate, the error typos, silent welcome failures, the {Name} difference between join and leave, and `ctx.discord.edit` clearing components.

The SQLite run on this branch was at the commit before the last amend, which changed only the new pinbottom test's reading of `channeloptions` (on Postgres a json column comes back parsed). That file passes on both databases at d73b8b8. Lint, knip and format were run at d73b8b8.
