# Review D5.2: settings writes under a lock, D4's leftover renames and moves

Reviewer, independent of the worker. Branch reviewed: `claude/cleanup-D5.2` at `633fb99` (27 commits on `main` `5f98c22`). Fixes on `claude/cleanup-D5.2-review`: two commits on top of `633fb99`, then this report.

## Verdict: BETTER than main

No must-fix. Six lost-update bugs are fixed under one lock helper, pinned first and flipped one commit each. The renames, moves and helpers give the same output for every caller I checked. Two follow-up commits on the review branch: a wire snapshot that now shows the real ticket replies, and a correction to the deleted-row note (with a test).

## 1. Lost-update fixes

**Pins.** I checked out the pin commit `dfe80ab` and ran the six `KNOWN BUG` tests on SQLite and Postgres 16. All six pass there, so each reproduces a real lost write: both reads share one row load before either write. Each fix commit (`30c92cf`, `189bc53`, `25dd24e`, `cb80c4f`, `48534a7`, `4e451cc`) flips only its own feature's test to "both land". The welcome commit also adds an old-data test.

**Callbacks.** Every change callback is synchronous; `NotPromise` makes an async one a type error. Inside them:

- customCommands: `ownGet`, `isPrototypeKey`, `ctx.docs.commandPath`.
- quickrank: `quickrankRoles`, `ctx.guilds.role`, `canManageRole`. All are synchronous lookups in guild state, with no Discord call.
- tickets, pinbottom, autoban, welcome: plain assignments.

The awaited work (`tagged`/`renderDocs`, `docsError`, `manageRoleError`, the prefix read) runs after the transaction.

**Reply paths, compared line by line against main:**

- **custom commands `add` and the panel editor's "add server command":** same order (exists → reserved → built in → write), same texts. `tagged` is still awaited outside the transaction.
- **custom commands `remove`:** the exact-case match first, then lower case, as before. The success text uses the removed name, as before.
- **`addOrEditList`:**
    - The name, safety, reserved and built-in checks still run before the read.
    - The exists/missing check still comes before the URL check, as on main.
    - `|| !id` only narrows the type; it is unreachable.
- **quickrank `add named`, `add reaction`, `add provides`:** the role checks run first (`cantGiveRole`, the same loop as `cantGive`), then the duplicate check inside the update. The texts are the same.
    - `add provides`: the `??= []` on a refusal creates nothing, because a refusal means the list already existed.
- **quickrank `set role`:** the refusal comes back as `{ refused }` and goes through `manageRoleError(ctx, "runner", …)`, as before. A refusal writes nothing, as before.
- **quickrank `remove role`:** a count of 0 leaves the JSON unchanged, so nothing is written. On main, a count of 0 skipped `setQuickrankConfig`; the result is the same.
- **tickets:** `updateTicket` returns the whole config, and the suggestions are built from it outside the transaction.

**Normalisation (`updateJsonFrom`).** The getters and the updates share one reader each: `customCommandsFrom`, `quickrankFrom`, `eventsFrom`, and `tryParse(nameScreening2, tryParse(nameScreening, []))`.

- Migrations:
    - `quotes`, `welcome` and `goodbye` are varchar.
    - Every JSON setting (`searchablePastebins`, `nameScreening`, `nameScreening2`, `quickrank`, `events`, `ticket`, `channeloptions`) is `t.json`. That is text on SQLite, and Postgres `json`, which knex decodes.
- `tryParse` passes an already-decoded value through. So the transaction's `.first()` row yields the same value the getter reads from `_data` or the cache.
- `getEvents` still reads `welcome`/`goodbye` only when the event is missing, as before.
- Old rows read and write as before. The new welcome test covers old data; the customCommands and quickrank readers are the same function the getter uses.

**"A change that changes nothing writes nothing."** The comparison is between the normalised value and the value after the change. So a no-op never stores the normalised form of old data.

- Did any path rely on such a write to persist something? I found none. The old columns are never cleared, so a read normalises the same way every time; persisting the normalised form changed nothing observable.
- On main, the refused paths (exists, reserved, missing, already provides, nothing removed) returned before writing, so they stored nothing then either.
- The only paths that now skip a write that used to happen are identical-value writes. Examples: setting a welcome message to what it already is, or removing an autodelete rule that doesn't exist (tested).
- Side effect: a no-op doesn't refresh this process's cache from the row it just read. That is harmless; the cache was already right in this process.

**Deleted row: the report overstates the difference.** `updateJsonFrom` starts with `getOrLoadData()`, and on an instance that hasn't loaded the row, that inserts it. Every one of the six storage helpers makes a fresh `new Database(guildId)`. So for a handler that starts after the deletion, the update re-creates the row (prefix `ip!` plus that field), exactly as `_set` did. It throws "no settings row" only when the deletion lands between the instance's load and the transaction: milliseconds, at least 10 minutes after the bot was removed.

- What the user sees in that window: the generic internal-error reply instead of a success that stored nothing (main's `_set` on a loaded instance updated 0 rows and carried on).
- The error report is an ids-only `error_reports` row.
- Fixed on the review branch (`df3d907`): a test pins the re-create (SQLite and Postgres), and the `Database` class note now says which case does which.

## 2. Wire snapshot

The worker was right: the mock never had a ticket write, so the snapshot pinned internal errors for every ticket setting command. **Fixed** (`39ac507`): the mock's `updateTicket` applies the change to its shared config and returns the result, as `Database.updateTicket` does.

What changes in `wire-features.json`, and nothing else:

- The slash and text replies of `ticket welcome` (set and removed), `ticket transcripts`, `ticket ping` (set and removed), `ticket autoclose` and `ticket deletetime` change from "Uh oh! Something went wrong…" or "An internal error occured…" to their success replies with the setup suggestion.
- The text reactions go from ❌ to ✅.
- The config each command leaves was already the same, because the change ran before the old mock threw.

The commit message says why the snapshot changed.

## 3. Autoban

- **Order.** The member-add hooks run in feature order. autoban comes before welcome (commented in `features/index.ts`), and no other feature has a member-add hook. So: the ban, then the welcome message. Pinned by `02ff058`.
- **Errors.** `runMemberAddHooks` stops at the first error, so a failed ban still stops the welcome, as `guildMemberAdd` did. The error is still reported through `perr(…, "member joined")`.
- **The ban request.**
    - The display name, the word match and the bannable check (`botOutranks === true`, Ban Members from the bot's roles) are copied line for line.
    - `ctx.guilds` is `guildState`, so `botOutranks` is the same method.
    - `discord.ban` is `core.api.guilds.banUser(g, u, {}, { reason })`. In @discordjs/core that is `rest.put(Routes.guildBan(g, u), { reason, body: {} })`: the same request with the same audit-log reason.
    - `testCtx` records the call.
- **Two processes.** A GUILD_MEMBER_ADD reaches only its shard's process, as before.
- **Database.** The hook's `Database` instance is a fresh one (it used to be passed in), so it makes one extra cache lookup and no extra DB load when the guild is cached.

## 4. Renames and helpers

- `escapeNoPings` and the `ErrorStyle` names are pure renames. No stored data holds an error style name; the only remaining "fancy" is the B2 history row.
- `cantGiveRole` is the old loop, same order, at every caller:
    - quickrank: commands, rank, ticket button. The ticket button keeps its `role.has` skip before the check.
    - the panels role button.
- `renderDocs` is the same body as help's `render` and tickets' `dg`. customCommands' `tagged` used `guild!` where `renderDocs` checks `ctx.guild`; every caller is guild-only.
- `docsURL` is the same replace as help's copy and `pageFor`'s inline link.
- `messageUrl` is the same template, now exported once.
- **registry.ts:**
    - Only `framework/runtime.ts` registers docs pages, and it now closes registration after its loop. That is earlier than the old next-tick timer, and nothing else registers.
    - `--gen-docs` is started from `main.ts` after its imports. It goes through a dynamic import, so it still runs after `main.ts` has finished evaluating, as before.
    - The registration dump and wire snapshots are unchanged (the suite passes with no other snapshot edits).
    - `website/dist`: see Checks.

## 5. parsePrefix İ

This is a real but obscure bug. A prefix with `İ` (or its lower-case form typed against an `İ` prefix) cut the command text at the wrong place (`est`, `!test`). It was pinned first (`95e13a3`, which passes on its own) and flipped by `f000e3b`.

`prefixLength` returns `prefix.length` whenever that slice matches, so every other prefix behaves exactly as before. Otherwise it returns the shortest start of the message that lower-cases to the prefix, and it stops once it is past the prefix's length.

## Nits (not fixed)

- `addOrEditList`'s `|| !id` is unreachable; it is there only for the type.
- The worker's report describes the deleted-row change as "_set re-created, updateJson throws". The accurate version is in section 1.

## Likely conflicts with D5.1 (not reconciled)

- `src/Database.ts` class note on deleted rows: D5.1's deletion work may edit it too. This branch rewrote it in `6c7efd7` and `df3d907`.
- `src/bot/main.ts`:
    - the top of the file (the `--gen-docs` block, the `docsGenMode` import);
    - the member-add handler, if D5.1 touches READY or member handling there.
- `src/transport/guilds.ts` `botOutranks`: D5.2 only adds it to `GuildLookup`, and the D4.2 comment-wrap nit there was left for D5.1.
- `tests/unit/features/settings-storage.test.ts`, renamed from `autodelete-storage.test.ts`. Rename detection handles it unless D5.1 edits the old name heavily.
- `plans/cleanup.md` and `plans/framework.md`.

## Checks

Container Node 22.23. Postgres 16 locally (CI uses 17).

| check                                          | D5.2 head `633fb99`                | review head                                                                     |
| ---------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------- |
| `npm test` (SQLite)                            | 126 files; 1209 passed, 1 skipped  | 126 files; 1210 passed, 1 skipped                                               |
| `TEST_PG_URL=… npm test` (Postgres)            | 125 files (1 skipped); 1210 passed | 125 files (1 skipped); 1211 passed                                              |
| lint, knip, format:check                       | (worker: clean)                    | clean                                                                           |
| `website:build`, `website/dist` diff vs `main` | (worker: identical)                | identical to `main` `5f98c22` (`diff -r` empty, 496 files); links OK, 252 pages |
| six pins at `dfe80ab`                          | reproduce on SQLite and Postgres   | n/a                                                                             |
