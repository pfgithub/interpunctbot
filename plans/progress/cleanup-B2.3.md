# B2.3: the games port

Branch `claude/cleanup-B2.3`. All of `/play`, the game text commands and the custom_id prefixes `GAME`, `NONE`, `boo_btn`, `TESTSAFEMODE` and `fancylib` run on the framework (`src/bot/features/games/`). Every button game, battleship, rock paper scissors, goi and the calculator are persistent elements in the `elements` table; trivia and randomword use `ctx.collect`. Old `games` rows are copied to `elements` by a migration, and their buttons (`GAME|…`) keep working after the migration and after a restart. Checks at the head (`e98678e`): `npm test` on SQLite (98 files, 896 passed, 1 skipped) and on Postgres (98 files, 898 passed), `npm run lint`, `npm run knip`, `npm run format:check`.

## Commits

1. **Pins** (`5de66f0`, `96048bd`): `tests/scenarios/games-wire.test.ts` records every game flow on the wire (text and slash forms, RPS, the debug buttons, extra words after the name, fun off, DMs), normalising custom ids to `kind:stage:name`. `games-usage`, `games-slash`, `games-restart` and `battleship.test.ts` were written against today's code where it ran.
2. **Framework** (each its own commit, each in `plans/framework.md`, each unit-tested): `7fd0680` element `errorStyle`, `create(…, { first })`, `element.post` (a plain channel message), `elementRoute` (an old custom_id format that presses elements), `ctx.collect` (`on`/`end`), the facade's `removeReaction` and `typing`; `6d33868` a press on an older render touches `last_used`; `4ceaab4` `text: { ignoreRest }`; `c0efbf4` the collector's `end` callback; `575fa48` `docsUsage` (main's identical one replaced it in the merge); `5feb908` `answerFirst`; `2050c2b` a custom emoji's id is sent as written; `bedc513` `ctx.message`, `ctx.element`, `element.viewAt`.
3. **Storage** (`c421710`, `85bba30`): `migrations/20261211160100_games_to_elements.js` copies every readable `games` row into `elements` with the same id (element ids start at 2^31, so they can't collide), 500 at a time, skipping rows that don't parse; down deletes the copied ids. `buttongames/core.ts` reads `elements` and keeps only the panel (`PANL`) path for G3.
4. **Moves** (`12329ea`): the gamelib engines and `goi.json` into `src/bot/features/games/`, unedited.
5. **The port** (`91c6eb2`): `/play` and every game command; the old `buttongames/*` games, `fun/{goi,trivia,randomword}.ts`, `src/slash/play.ts`, libfancy's play command and its persistence, `Info.handleMessages` deleted.
6. **Owner decisions:** `67a2546` calculator player check (KNOWN BUG 5 pinned, then fixed), `fb1d828` `/play calculator`, `d2e15be` battleship playable.
7. **Restart tests** (`09bf430`): every element kind (`TTT CG PS2 CALC UTTT C4 CHK ITTT BTTL BSG BSB GOI RPS`) after a restart, the same with two bot processes, and the refused-answer pin below.
8. **Metrics** (`d190b55`), **docs** (`fd16816`), merges of main, `e98678e` and a later rename (the games migration, from `20261211150000`, which main's reminders migration also uses, to `20261211160100`, after G5's `20261211160000`).
9. **After the review**: the reviewer's battleship placement fix merged; `onStale: "rerender"` (framework), then battleship's failed-edit pin and fix; trivia's timing pin and fix; retention's ordered batch.

`fb1d828`, `09bf430` and `bedc513` fail `tests/scenarios/boot.test.ts` (its snapshot missed `/play calculator`); `7defac1` fixes the snapshot. Every other commit passes.

## Behaviour changes (each in its commit message)

- Calculator: only the member who posted it can press its buttons ("This isn't your calculator - make your own."), and it has a slash form, `/play calculator`.
- Battleship is playable: two players, each places ships on a private board (ephemeral), then they fire at each other from the public message; `/play battleship`. It looks like the other games (Join Game, Cancel, Rules, Give Up). `tests/scenarios/battleship.test.ts` plays a full game. Boards posted before the port (the old setup-only `BTTL` message) still show and can still place ships.
- Rock paper scissors is stored, so it survives a restart; its usage is logged as `component|RPS` instead of `fancylib`. Expired libfancy buttons still answer "× Error: Component has expired."
- `/play trivia` answers ✓ once the question has been fetched (it answered after 200 ms before, whether or not the question came).
- `/play` registers in a different place in the slash sync order.
- Docs text: every game command and `/help/games` follow `plans/docs-content.md`, with battleship on the page; RPS has `/help/fun/rock_paper_scissors`. The usage help shown for extra words after a game's name changes with it.
- Small differences on the wire, none visible to users (found in the review, not named in their commits):
    - The `/play` subcommands no longer carry `default_member_permissions: null` (Discord ignores the field on subcommands).
    - `boo_btn`'s ephemeral dropdown has the custom_id `#0#dropdown` instead of `dropdown` (no handler existed for either).
    - `TESTSAFEMODE`'s re-rendered buttons number their `#n#` position prefixes from 0 (`#0#`, `#1#` instead of `#2#`, `#3#`).
    - A malformed `GAME` id (a stage that isn't a number, or no name part) answers "This button is no longer active." instead of "This game no longer exists." Only a hand-made id reaches it.
    - Every framework answer sends `allowed_mentions: { parse: [], roles: [], users: [] }` where the old code sent `{ parse: [] }`. Both mean no pings.
- A press on battleship's public message after it couldn't be edited redraws it at the game's current state (and, as a side effect, so does the losing press of two at once), instead of "This button is no longer active.".
- Everything else (every embed, button, error and message) is byte-identical, checked by the wire snapshot that ran before and after.

## Bugs fixed

- Known bug 5 (anyone could press someone's calculator), fixed after a KNOWN BUG pin.
- From the review (`plans/progress/review-B2.3.md`), each pinned as a KNOWN BUG, then fixed:
    - A forged battleship custom_id could place a ship on one square or with gaps (the reviewer's `b25e237`, `d1f242a`).
    - Battleship's public message stayed a stage behind after a failed edit, so nobody could open a board or give up from it. The game element now uses the framework's `onStale: "rerender"`: a press on that message redraws it, and the next press acts.
    - Trivia's 20 s started before the bot added the four answer reactions, so players got less time than "Time Left" said (none, with slow enough reactions). As on main, the 20 s now start after the reactions and the first edit.
- Retention's purge batch is ordered by id, so the abandoned-games count and the delete see the same rows.

## Found, not fixed

- **A refused answer leaves the game advanced.** If Discord refuses the update after a press (the stage compare-and-set already stored the new state), the message keeps the old buttons, and they say "This button is no longer active." Pinned in `games-restart.test.ts`. Main's code answered first, then stored, but its `InteractionHelper.sendInitial` swallows a refused answer (10062) and the store runs anyway, so main ends in the same state: the review ran this test against main's code and got the same answer.
- Trivia works in DMs where it can't remove reactions (as before).

## Metrics

`src/metrics.ts` (wired by `src/bot/features/games/metrics.ts`): `interpunct_games_started_total{game}`, `interpunct_games_ended_total{game,how}` (`won`, `tie`, `gave_up`, `canceled`, `nobody`), `interpunct_games_abandoned_total{game}` (counted when retention deletes a game that never ended, after 90 days without a press) and the histogram `interpunct_game_moves{game}` (moves per finished game, so the dashboard shows the median length in moves, not time). `game` is a command name from a fixed list (anything else is `_other`), so labels are bounded. `games_active` in `src/stats.ts` reads `elements`. Dashboard panels 57 and 58 in `nix/monitoring/dashboards/interpunct-usage.json`; `tests/scenarios/monitoring.test.ts` plays a tic tac toe game; the fixtures in `nix/tests/monitoring-fixtures/` were re-recorded on Postgres.

## Files outside `src/bot/features/games/`

`src/SlashCommandManager.ts` (play entry), `src/fancy/*` (play command and persistence; `fancyuser.ts` now registers nothing), `src/Info.ts` (`handleMessages`), `src/retention.ts` (a hook when elements are purged, select-then-delete), `src/stats.ts`, `src/metrics.ts`, `src/commands/fun.ts`, `src/commands/fun/buttongames/{core,registry}.ts` (panels only), `nix/package.nix` (`goi.json` path), the monitoring dashboard and fixtures, `src/bot/framework/*`, `tests/harness/*` (`dump-registration.cjs` lists element kinds and routes), `src/bot/features/index.ts`.

## Left for others

- G3 (panels) takes what is left of `buttongames/core.ts`, `registry.ts`, `paneleditor.ts`, `tictactoe.ts` (`PANL`).
- libfancy (`src/fancy/`) registers nothing now; deleting it is free once nothing imports `fancylib.ts`'s types.
- The calculator's docs page stays at `/help/test/calculator` (docs-content moves it to `/help/fun`); spooky and help2 have no hidden-docs flag.
- Game length in time (the histogram counts moves).
