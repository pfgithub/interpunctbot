# Cleanup D5.2: settings writes under a lock, D4's leftover renames and moves

Branch `claude/cleanup-D5.2`, cut from `main` at `5f98c22` (`main` has since gained only a queue edit, `2e854e3`; the branch merges into it cleanly). Scope: the D5.2 item and the D5 follow-ups after it in `plans/cleanup.md` (renames, moves, docs, review-D4.2 nits). D5.1's files (`src/guildDeletion.ts`, `src/transport/guilds.ts`, the edge throttler) are untouched.

## 1. Lost settings writes

custom commands, quickrank, tickets, pinbottom, autoban and welcome each read their JSON setting, changed it and wrote the whole value back, with no lock: two changes at the same moment kept only one. Each now changes its setting in one locked transaction, `Database.updateJson` (D4.2's helper behind `updateAutodelete`).

**Pinned first** (`dfe80ab`): one `KNOWN BUG:` test per feature in `tests/unit/features/settings-storage.test.ts` (renamed from `autodelete-storage.test.ts`, which now covers every JSON setting). Each runs two changes at once through the feature's storage helper (the path its commands take) and asserted that one was lost. The loss is deterministic: both reads share one row load before either write. Each fix is its own commit and flips its test:

| feature         | commit    | what the change goes through                                                                                     |
| --------------- | --------- | ---------------------------------------------------------------------------------------------------------------- |
| custom commands | `30c92cf` | `Database.updateCustomCommands`: reads the old `quotes` column and bare pastebin ids as `getCustomCommands` does |
| quickrank       | `189bc53` | `Database.updateQuickrank`: fills a missing `providesAlias`, null-prototype maps, as `getQuickrank` does         |
| tickets         | `25dd24e` | `Database.updateTicket` (updateJson over `ticket`)                                                               |
| pinbottom       | `cb80c4f` | `updateJson("channeloptions", …)`                                                                                |
| autoban         | `48534a7` | `Database.updateAutoban`: falls back to the older `nameScreening` as `getAutoban` does                           |
| welcome         | `4e451cc` | `Database.updateEvents`: reads the old `welcome`/`goodbye` columns as `getEvents` does                           |

How it fits together:

- **One reader per setting.** Each getter's normalisation moved into a plain function (`customCommandsFrom`, `quickrankFrom`, `eventsFrom`, the defaults as functions). The getter and the update both use it, so what a change sees is exactly what a read returns. `updateJson` is now a wrapper over a private `updateJsonFrom(name, read, change)`, which reads the whole row in the transaction, so a value built from older columns sees them too.
- **The change callback is synchronous.** customCommands and quickrank did their checks inline in the commands, with the read and the write around them. A refactor commit (`374500b`, no output change) first moved each command's checks and change into one callback that returns an outcome (`"exists"`, `{ refused }`, a count…). The reply is built after the update, outside it, including async work such as `docsError`, `manageRoleError` or reading the prefix. The panel editor's "add server command" got the same treatment. tickets, pinbottom, autoban and welcome already had helpers with synchronous callbacks.
- **A change that changes nothing writes nothing** (`e0b6449`). `updateJsonFrom` compares the JSON before and after `change` and skips the UPDATE (and the cache write) when they're equal. Without this, a refused command (name taken, already provides, nothing to remove) would write the value back. Usually that's harmless, but for a server set up by the old bot it would store the normalised form (the `quotes` column copied into `searchablePastebins`, the old welcome text in `events`). Today a refusal stores nothing, and that stays true. For autodelete it only drops writes of an identical value, such as removing a rule that doesn't exist (a guild with no autodelete setting no longer gets `{"rules":[],"nextID":1}` written by that). Tested.
- **`updateJson` clones its `defaultValue`** (review-D4.2 nit; pinned `48468a9`, fixed `4f9a9b6`) with `structuredClone`, so a caller's shared constant is never changed.
- Database setters with no callers left are removed: `setCustomCommands`, `setQuickrank`, `setChannelOptions`, `setEvents`. `setTicket(undefined)` (ticket disable) and `setAutoban([])` (autoban clear) stay: they overwrite without reading.
- **Replies are unchanged.** Every scenario test of these commands passes unchanged on SQLite and Postgres, and the registration dump and wire snapshots are byte-identical. A new test pins that setting one message on a server set up by the old bot keeps the other's old message. It passes before and after the change.

**One behaviour difference, in the deleted-row window only:** `_set` re-created a deleted guild row with one field, whereas `updateJson` throws ("no settings row") and the caller's error report is an ids-only `error_reports` row. That is the rule `updateAutodelete` already followed (documented on the `Database` class, whose note now names `updateJson`). It only happens to a handler still running 10+ minutes after the bot was removed. It is better for privacy (no row re-created). Not pinned per feature: `settings-storage.test.ts` already pins it for `updateJson`.

**A test mock, noted:** `tests/unit/framework/wire-snapshot-features.test.ts` mocks `Database`, and its mock never had a ticket write. So in its file snapshot, every ticket setting command answers an **internal error** (the change still lands on the shared mock config first). The new `updateTicket` mock keeps that (change, then throw), so the snapshot stays byte-identical, and the comment says why. That snapshot doesn't pin the ticket settings' success replies; `ticket-commands.test.ts` does. Worth fixing in the mock with a snapshot update as its own change. Also added: an `updateAutoban` mock (its snapshot is unchanged).

## 2. Renames and moves (no output change)

- **`escapeLikeOldRouter` → `escapeNoPings`** (`2e2fdf5`): docs-text escaping (so `<@id>` stays text) plus "everyone"/"here" broken with a zero-width space. 45 call sites. Its doc comment now says what it does.
- **`ErrorStyle`** (`b7241d9`): `"router"` → `"emoji"` (prints `<:error:…> text`), `"fancy"` → `"cross"` (prints `× Error: text`). `plans/framework.md` uses the new names except in the B2 history row.
- **Autoban onto the member-add hook:** the ordering was pinned first (`02ff058`, member-events: the ban comes first, then the welcome message is still sent to the banned member). Then a pure move (`150aeed`, `src/events/autoban.ts` → `src/bot/features/autoban/join.ts`, import paths only) and the edit (`6a767f6`):
    - `autoban: { events: { memberAdd: autobanOnJoin } }`. autoban is listed before welcome in `features/index.ts` (now commented there), so the order holds.
    - `main.ts`'s member-add handler just calls `framework.memberAdded`. An error in the ban still stops the welcome message, as before.
    - The hook uses the ctx. `GuildLookup` gains `botOutranks`, and `DiscordFacade` gains `ban(guildId, userId, reason)`: `core.api.guilds.banUser` with an empty body, the same PUT with the same audit-log reason. `testCtx` records it.
    - `autobanWords` lost its `db` parameter.
- **Snowflake time** (`4d88249`): `features/fun/snowflake.ts` (deleted) and purge's `sentAt` → `src/lib/snowflake.ts` `snowflakeTime`. The arithmetic is the same and exact for any real id.
- **`src/docs/registry.ts` import-time side effects removed** (`1942a2e`). Importing it no longer starts a timer:
    - `closeDocsRegistration()` is called by `framework/runtime.ts` right after it registers every page. Nothing else registers pages (checked); adding one later throws as before.
    - `--gen-docs` is started by `src/bot/main.ts`, after every import.
    - The registry's debug line "Loading commands..." is gone.
    - `website/dist` is byte-identical (Checks).
- **Duplicated helpers into the framework** (`54c125a`), where they were clearly one thing:
    - `cantGiveRole(ctx, roleId, who = ["runner", "bot"])` in `roles.ts`, replacing quickrank's `cantGive` (commands and rank), the ticket Rank button's loop and the panels role button's loop. Same order, same answers.
    - `renderDocs(ctx, dg)` in `docs.ts`, replacing help's `render`, tickets' `dg` and customCommands' `tagged` body. `tagged` used `guild!`; every caller is guild-only, so the result is the same.
    - `docsURL`, re-exported from the framework: help's copy is gone, and the docs error links use it.
    - `messageUrl` exported from `menu.ts`; msgtools' copy is gone.

    Left alone:
    - The panel editor's role check (its own wording).
    - `remindme`'s inline message link (built from ctx fields, not a fetched message).
    - `framework/docs.ts`'s "Command Help"/"Error Details" links, which don't replace spaces as `docsURL` does. Switching them would change a link if a path had a space.

## 3. Docs and nits

- `plans/framework.md` §2.10 (`eebd6e5`): the dispatcher paragraph now says the prefix matches in any case and the longest name ending at a space wins (fixed by D4.2), instead of listing them as known bugs.
- review-D4.2 comment nit (`23c4d85`): four comments left as a long line plus a short one are rewrapped (the elements migration, `log.ts`, `command.ts`, `TimedEventsAt2.ts`). The fifth, `src/transport/guilds.ts` `botOutranks`, is in GuildState, which D5.1 is editing: **left for D5.1 or later**.
- review-D4.2 dispatcher nit: `parsePrefix` compared lower-cased text but cut the message at the stored prefix's length, so a prefix with `İ` (lower case "i" plus a combining dot) cut the command wrong (`İ!test` with prefix `i̇!` ran `est`). Pinned (`95e13a3`) and fixed (`f000e3b`): it now cuts where the shortest start of the message that lower-cases to the prefix ends. Every other prefix takes its length exactly as before.
- Not done, because it isn't a comment or dispatcher nit: review-D4.2's `_set` stale-cache nit (a stale `_set` could delete the field from the current cache entry).

## Conservative choices

- Refused commands still store nothing (the skip-unchanged write), rather than writing the normalised old-bot format.
- The wire snapshot's internal-error ticket replies are kept byte-identical rather than "fixed" in a refactor.
- Left alone: `guilds.ts` (D5.1), the docs links with spaces, and the panel editor's own role-check wording.

## Checks

On the final head, with Node 22.23 (the container's):

- `npm run lint` (eslint, 0 warnings, and the four type-checks), `npm run knip`, `npm run format:check`: clean.
- `npm test` on SQLite: 126 files, 1209 passed, 1 skipped.
- `TEST_PG_URL=… npm test` on Postgres 16 (CI uses 17): 125 files passed, 1 skipped; 1210 tests passed, 1 skipped.
- `npm run website:build` on this branch and on `main` (`2e854e3`, a worktree): `website/dist` byte-identical (`diff -r` empty); links OK, 252 pages, on both.
- Not run: Node 24 (CI's version; the container has 22), the NixOS VM test.

Each commit was type-checked, linted and formatted, and ran the tests that cover what it touched (the six-feature pin and fix tests on both SQLite and Postgres 16); the full suite ran on the final state.
