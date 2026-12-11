# D4.3: final review of the features and src/docs

_2026-12-11. Area: `src/bot/features/` (every feature) and `src/docs/`._

Every file in the area was read top to bottom (split across four read-only review passes: games; tickets/quickrank/panels; autodelete/channels/customCommands/debug/emoji/fun/fwtest; help/logging/msgtools/pinbottom/settings/speedrun/welcome/autoban and src/docs). Each finding was checked against the code before anything changed. Commits are small; each one was checked with lint, typecheck, knip, format and the tests that cover what it touched. The full suite ran on SQLite and Postgres at the end, and `website:build` was compared with main's (see "Checks").

## What changed

**Comments (`bd6b86f`, `838b555`).**

- Comments that told history now say what the code does and why. That covers the old editor, the old slash bridge, discord.js's `createdTimestamp`/`displayName`, libfancy, `src/commands/help.ts` and "Buttons over reactions".
- `panels/editor.ts`: the comment "only a role or link button gets here" was wrong (the Nothing button reaches `editAction` too). Removed.
- gamelib (checkers, connect4, papersoccer, ultimatetictactoe, gamelib.ts): removed commented-out code, TODOs for ideas that were dropped or are done, Zig and joke remarks, and connect4's empty "set lose" branch. Checkers' missing no-move rule is now described in place of "TODO: tie".
- msgtools: the permission rechecks are now justified by "permissions may change". The old reason, forged custom_ids, contradicts the threat model in CLAUDE.md.
- src/docs: removed Zig notes, a commented-out log line and the "would be nice" musings. The `slashforms.ts` and `examples.ts` comments now name what fills them today. The comment block that sat between imports in `dg.ts` was moved below them.
- `fwtest fancyfail`'s docs no longer mention libfancy. `wire.json` carries that description, so it changed with it (test-only command).

**Dead code and duplicates (`b801f69`, `ad74a50`).**

- games: `rulesButton` is now in `lib.ts` once; it had been copied in gamelibgames and battleship/game.
- games: removed `gameCommand`'s `slash` option (no caller passed it) and the legacy battleship's unused `newBattleship`.
- games: checkers now uses `src/lib`'s `assertNever`.
- games: paper soccer's point array is sized 11×14. It was allocated at 10×13 and grew to 11×14.
- quickrank `list` calls `isQuickrankManager` instead of repeating it inline.
- tickets: `CREATETICKET` declares `requires: { guild: true }`, like the other ticket buttons. It used to throw on a DM, which the framework already answers.
- sitegen: removed the unused `SITE` export and `commandPage`'s unused `docsPath` parameter.
- dg/sitegen: removed the `{Emoji|…}` names no docs text uses (admins, emoji with its "surround" rendering, sub15, sub20, 📬).

**`ip!restart` (`67e0909`).** It called `process.exit(0)`, which skipped `src/bot/main.ts`'s shutdown, so the usage counters gathered since the last flush were lost on every restart. It now sends SIGTERM to its own process. That runs the normal shutdown (stop claiming timed events, flush usage) and exits; the launcher starts the process again as before. A scenario test can't pin this because the command ends the bot process.

## Bugs found and fixed

Each was first pinned by a `KNOWN BUG:` test (`da9a118`). Each fix is its own commit, and that commit flips its test.

| bug                                                                                                           | fix                                          |
| ------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `autodelete list` showed an autopublish rule as `#<channel id>`, which is not a mention                       | `<#id>` (`fad7d4a`)                          |
| `autodelete list` showed a role rule as "Remove messages from **user** <@&role>"                              | "from role" (`fad7d4a`)                      |
| `{Emoji\|warning}` in docs used the failure emoji's id, so `/help/autoban` showed the failure icon in Discord | the framework's warning emoji id (`0c110b3`) |
| `/help/start` had a second "Get help" heading that only repeated the support link                             | removed (`4a15a14`)                          |
| Paper soccer rules: "wins win by getting the ball to the bottom"                                              | "wins by" (`916c198`)                        |
| Infinite tic tac toe's game-over line: "Players: X: …, **Y**: …"                                              | "O:" (`bd2c7eb`)                             |
| Checkers: a win by taking the last piece rendered "won! ()"                                                   | "won! (Captured every piece)" (`3139983`)    |

## Tracked follow-ups that name a feature file

- **The speedrun time under 1 s printing "500s"**: fixed earlier ("0.500s", unit-tested).
- **The zero-width space in "here"/"everyone" in docs**: fixed earlier (`escapeDocsText` adds none).
- **The purge progress ratio over 100%**: fixed earlier.
- **The autodelete pausing denial window**: fixed earlier (`pausing` is set before the store). A smaller edge case is still open: the `MAX_TRACKED` sweep forgets the `pausing` entries too. Left: making the sweep skip them would let paused entries pile up past the bound. Rare; metrics only.
- **`/help/configuration` in the settings feature**: done.
- **Autoban listener on the dispatcher's member hooks**: not done. It needs `src/events/autoban.ts` and `src/bot/main.ts`, which are D4.2's area. The plan: `events.memberAdd` on the autoban feature (it is before welcome in the feature list, so the order is kept), then delete `src/events/autoban.ts` and `autobanWords`' `db` parameter. The comment in `autoban/index.ts` now says where the ban on join runs.
- **`settings …` removed notices and the `settings events welcome/goodbye` aliases**: both are still in place (`channels/removed.ts`, `welcome/commands.ts`). Some notices give outdated advice (`settings speedrun` → "speedrun <add/remove/default>", `settings logging` → "log <enable/disable>"). That is user-facing text, so it is the owner's call.
- **Speedrun embeds' tab indentation**: still there, and pinned by tests. User-facing, so left.
- **`fun enable` hard-coding `ip!`**: no longer hard-coded; it uses the server prefix. On slash it still suggests text commands (an owner decision about slash-first wording).
- **`/ticket` welcome `{Mention}`/`{Name}`, `/panel edit`/`send` ignoring the name, the ticket category docs text**: ported or fixed in their groups. Nothing found open.

## Found and left, with the reason

**Outside this area, or needing a change outside it (for D4.2 or a follow-up):**

- **Read-modify-write on settings JSON without a lock.** A concurrent write can be lost in:
    - `customCommands` add/remove and the panel editor's "add server command";
    - `tickets/storage.ts updateTicketConfig`;
    - every quickrank add/set/remove;
    - `pinbottom` (its storage comment admits it; a repost runs after almost every message, so a `pinbottom` command for another channel can be undone);
    - `autoban` and `welcome` storage.

    The fix is a `Database` helper like `updateAutodelete` (a transaction with `SELECT … FOR UPDATE`), generalised to any JSON field. That is `src/Database.ts`, D4.2's area.

- **`src/lib/editInterval.ts`**: `end()` called while the callback runs doesn't stop the interval, because the post-run reschedule ignores it. So trivia's in-callback `interval.end()` does nothing. If the collector ends during an in-flight edit, the 3 s edit loop keeps running for the life of the process (each run returns early). Needs an `ended` flag in `src/lib` (D4.2).
- **Duplicates that belong in the framework or `src/lib`**:
    - the snowflake timestamp (`fun/snowflake.ts`, `channels/purge.ts`, `src/dispatcher.ts`, `src/SlashCommandManager.ts`);
    - the "can the runner and the bot give this role" loop (quickrank ×3, panels);
    - "render DG with the guild prefix" (tickets/dg.ts, quickrank, help, customCommands);
    - the docs URL builder (`help/commands.ts`, `src/docs/registry.ts`, `framework/docs.ts`);
    - `messageUrl` (msgtools and `framework/menu.ts`);
    - the hand-copied success/failure emoji strings next to `framework/errors.ts MARKERS`;
    - `escapeLikeOldRouter`, whose name refers to the deleted router.
- **`src/docs/registry.ts`**: importing it starts a `setTimeout(0)` that closes registration and, in `--gen-docs` mode, imports sitegen and exits. That orchestration belongs in `src/bot/main.ts`.

**In the area, left on purpose:**

- **Panel editor buttons that answer "TODO"** (More, Preview This, Preview Saved, ▸ More). They are user-facing, so whether to finish or remove them is the owner's call.
- **Panel editor, edit_action screen**: switching a button to Link there doesn't ask for a URL, so Send posts a link to `interpunct.info/invalid-url`. The edit_button screen does ask. Not pinned: it needs a long editor scenario, and the right behaviour is a UX decision. Owner's UX run.
- **Checkers**: a player with pieces but no legal move gets no buttons, and only Give Up ends the game. This is a rules decision (standard checkers counts it as a loss), described in the file header. Owner.
- **Speedrun `wr`**: if first place is a guest runner, `player(run.players[0].id)` matches the guest (whose `id` is undefined) and reading `names.international` throws, so the user gets an internal error. This is inferred from speedrun.com's guest shape (`{ rel: "guest", name }`); the test fixture has no guest. Showing a guest's name is a small user-facing fix: add a guest fixture first.
- **Speedrun plain-text cards**: `render.ts escape` puts a visible backslash before "everyone" and escapes `_` inside `<url>` links. User-visible output. It should use the framework's escaping, but the speedrun tests pin today's output, so left for the owner's UX run.
- **Tickets**:
    - Two messages the creator sends in the same moment can both flip the topic `~`→`+` and both send the staff ping. Guild state only updates on CHANNEL_UPDATE. An in-process guard like `close.ts`'s `closing` would fix it, but the race isn't pinnable reliably in the fake Discord.
    - On the first open, a failed `react` (a custom emoji the bot can't use) makes `createTicket` throw after the channel exists. The double-join path catches the same failure. That's a failure-path behaviour change with no test, so it is reported, not changed.
    - Attachments copied into transcripts have no size limit or timeout.
- **`customCommands/lists.ts`** and the inspirobot API call don't check `res.ok` (only failure output would change).
- **`channels/removed.ts`** holds the shared `removed()`/`renamed()` helpers (autodelete and panels import them) next to channels' own notice list. Moving the helpers is a split, not a move. With the old router gone it is a naming issue only.
- **Unused exports in games** (`GOIState`, `Connect4`, `UltimateTicTacToe`, `Tileset`, `CalcState`, …): knip doesn't check exports, and un-exporting them is churn.
- **"DG markup until Phase 5"** in the docs page files: still true (Phase 5's Markdown rewrite is pending).
- **`src/docs` structure**: five DG renderers and duplicated slash-form logic. Phase 5 deletes DG, so I didn't restructure it.

## Checks

All run on the final commit, with Node 24:

- `npm test` on SQLite: 1,187 passed and 1 skipped.
- `npm test` on Postgres (`TEST_PG_URL`; Postgres 16 locally, CI uses 17): 1,188 passed and 1 skipped.
- `npm run lint`, `npm run knip`, `npm run format:check`: pass.
- `npm run website:build`: built on main (`c08b524`) and on this branch; the link check passes on both. The only differences in `website/dist`:
    - `help/start/index.html` loses its second "Get help" section (the docs fix above);
    - Pagefind's search index files and `pagefind-entry.json` change because that page's text changed.

    Every other page is byte-identical, including `/help/autoban`: the warning-emoji fix only affects Discord, since the site renders ⚠️.

## Assessment

The feature code is in good shape. Every feature is on the framework, follows its conventions (requires, elements, routes, docs metadata), and no longer refers to discord.js, the old router or libfancy except in custom_id compatibility notes that still matter. The newer code (tickets, quickrank, panels, autodelete, battleship's game) has accurate what/why comments, and stored formats and custom_ids are documented where they must not change. The weak spots are older: the gamelib board-game engines were the noisiest files (now cleaned of dead code and joke comments, but still written in an older style, with duplicated grid helpers), and `src/docs` still carries DG's duplicated renderers until Phase 5. The real risks left are lost writes on JSON settings without a lock (a `Database` change), the trivia edit-interval leak (`src/lib`), and a few failure paths in tickets and speedrun. All of them are listed above with owners.
