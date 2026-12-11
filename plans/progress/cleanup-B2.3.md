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
8. **Metrics** (`d190b55`), **docs** (`fd16816`), merges of main, and `e98678e` (the games migration renamed from `20261211150000`, which main's reminders migration also uses).

`fb1d828`, `09bf430` and `bedc513` fail `tests/scenarios/boot.test.ts` (its snapshot missed `/play calculator`); `7defac1` fixes the snapshot. Every other commit passes.

## Behaviour changes (each in its commit message)

- Calculator: only the member who posted it can press its buttons ("This isn't your calculator - make your own."), and it has a slash form, `/play calculator`.
- Battleship is playable: two players, each places ships on a private board (ephemeral), then they fire at each other from the public message; `/play battleship`. It looks like the other games (Join Game, Cancel, Rules, Give Up). `tests/scenarios/battleship.test.ts` plays a full game. Boards posted before the port (the old setup-only `BTTL` message) still show and can still place ships.
- Rock paper scissors is stored, so it survives a restart; its usage is logged as `component|RPS` instead of `fancylib`. Expired libfancy buttons still answer "× Error: Component has expired."
- `/play trivia` answers ✓ once the question has been fetched (it answered after 200 ms before, whether or not the question came).
- `/play` registers in a different place in the slash sync order.
- Docs text: every game command and `/help/games` follow `plans/docs-content.md`, with battleship on the page; RPS has `/help/fun/rock_paper_scissors`. The usage help shown for extra words after a game's name changes with it.
- Everything else (every embed, button, error and message) is byte-identical, checked by the wire snapshot that ran before and after.

## Bugs fixed

- Known bug 5 (anyone could press someone's calculator), fixed after a KNOWN BUG pin.

## Found, not fixed

- **A refused answer leaves the game advanced.** If Discord refuses the update after a press (the stage compare-and-set already stored the new state), the message keeps the old buttons, and they say "This button is no longer active." Pinned in `games-restart.test.ts`. The old code had the same order (store, then answer).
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
