# Review: B2.3 (the games port), branch `claude/cleanup-B2.3` at `f15fd73`

Reviewer branch: `claude/cleanup-B2.3-review` (B2.3 plus two commits, below).

## Verdict: BETTER than main

There was one must-fix: a forged battleship custom_id could place a ship on a single square. I fixed it here in two commits, a pin and then the fix:

- `b25e237` pins it as a KNOWN BUG.
- `d1f242a` fixes it: `fits()` accepts only one-step directions and ships 1 to 5.

Nothing else blocks a merge. Everything the owner decided is in:

- **Battleship** is playable with `/play battleship`, and old BTTL boards still work.
- **Calculator** has the player check and `/play calculator`.

I found no regression in outputs, permissions or errors, apart from the small unnamed differences listed below. Old games and stored rows survive the migration on SQLite and on Postgres.

## Checks run

**At `f15fd73`**, Node 24.22.3:

| Check                   | Result                                                                                            |
| ----------------------- | ------------------------------------------------------------------------------------------------- |
| `npm test`, SQLite      | 98 files, 896 passed, 1 skipped                                                                   |
| `npm test`, Postgres 16 | 98 files, 898 passed                                                                              |
| `npm run lint`          | ok                                                                                                |
| `npm run knip`          | ok                                                                                                |
| `npm run format:check`  | ok                                                                                                |
| `npm run website:build` | ok (249 pages, links OK)                                                                          |
| `nix build .#default`   | ok; the output has `lib/interpunct/src/bot/features/games/goi.json`, and `goi.js` reads that path |

**At the review head:** the same checks on SQLite, plus lint, knip and format:check (results at the end of this file). I touched no database code, so I didn't rerun Postgres there.

## 1. Parity

### Slash registration body

I captured every `POST /applications/:app/commands` body on main and on the branch, using a boot test on each worktree, and diffed them. Every other command is identical. The differences, all in `/play`:

1. **Sync order:** `/play` is registered last instead of first. Named.
2. **Descriptions:** the `/play` description and every subcommand's description follow docs-content. Named.
3. **New subcommands:** `calculator` and `battleship`. Owner decisions.
4. **Not named:** the subcommands no longer carry `default_member_permissions: null`. Discord ignores that field on subcommands, so this has no effect for users. It should still be listed among the behaviour changes.

`/play` gets re-posted once on the first deploy, which is expected.

### Wire snapshot

The pins in `5de66f0` and `96048bd` pass on main's code. I copied `games-wire`, `games-usage`, `games-slash` and the `5de66f0` `button-games` test into a main worktree and ran them: 49 passed.

The snapshot file changes in three places after the pins:

- `91c6eb2`: the libfancy test is renamed. Same output.
- `d2e15be`: the battleship flow. Owner decision.
- `fd16816`: docs text. Named.

So "every embed, button, error and message is byte-identical" holds, with one caveat. The snapshot compares custom_ids as `kind:stage:name`, so it can't see custom_id formats. My own probes below cover that.

### Old custom_ids on messages main posted

I pressed each id on main and on the branch and compared the responses.

| custom_id                                          | Result                                                                                                                            |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `GAME\|…` (valid, every kind, mid-game)            | Same (see §2)                                                                                                                     |
| `GAME\|zzzzzzz\|…` (no such row), `GAME\|1\|…`     | Same: "This game no longer exists."                                                                                               |
| `GAME\|…\|PANL\|…`                                 | Same (left to the old code)                                                                                                       |
| `BTTL:0:…` (old setup board)                       | Same                                                                                                                              |
| `NONE`, `#3#NONE`                                  | Same                                                                                                                              |
| `fancylib\|…`                                      | Same: "× Error: Component has expired."                                                                                           |
| `TESTSAFEMODE\|error` / `success`                  | Same, except the re-rendered buttons' `#n#` index prefixes count from 0 (`#0#`/`#1#` instead of `#2#`/`#3#`). Not named; harmless |
| `boo_btn`                                          | The ephemeral dropdown's custom_id is `#0#dropdown` instead of `dropdown`. No handler existed for either. Not named; harmless     |
| A malformed `GAME` id (stage `x`, or no name part) | "This button is no longer active." instead of "This game no longer exists." Only reachable with a hand-made id. Not named; NIT    |

Every framework response carries `allowed_mentions: {parse: [], roles: [], users: []}` where main sent `{parse: []}`. These mean the same thing.

## 2. Old games and stored data

### Migration `20261211160000_games_to_elements.js`, with real main-era rows

On main I played every button game into a mid-game state (TTT, CG, PS2, CALC, UTTT, C4, CHK, ITTT, BTTL in setup at stage 4, GOI) and dumped the `games` rows and the message's buttons. I then pressed the next move on main and recorded the answer.

On the branch I inserted those exact rows, with user ids mapped, ran the migration and pressed the same buttons as the same users.

- **SQLite and Postgres:** every answer (the error texts for the wrong player, then the type 7 update with its content and components, custom_ids normalised) matches main. The only exceptions are `allowed_mentions` as above and GOI's random outcome.

### knex up/down

I took a database migrated by main's files, added the main-era rows plus an unreadable row (bad JSON on SQLite, a JSON string on Postgres) and a row with no kind, then:

1. Added G5's migration and ran latest.
2. Added B2.3's migration and ran latest. It copied exactly the 10 game rows with their ids, kinds and stages, and skipped the two bad ones.
3. Inserted a new element: it got id 2147483648.
4. Rolled back: only ids below 2^31 were removed.
5. Ran latest again: the rows were copied again.
6. Ran latest once more: nothing to do.

This passes on SQLite and on Postgres.

### Migration names: B2.3 and G5 both use `20261211160000_…`

knex runs every file that isn't recorded in `knex_migrations`, whatever its name sorts like. I checked this:

- On a database that already ran G5's `20261211160000_timed_events_for_guild_text.js`, adding B2.3's `20261211160000_games_to_elements.js` runs only that file, once. The reverse order works the same way.
- They touch different tables (`timed_events_at2` and `games`→`elements`), so their relative order doesn't matter.
- Main's `20261211150000_reminders…` comes before both.

Neither file has reached `main` or `production`, so renaming is free. A rename isn't needed for correctness. For tidiness, I'd have whichever branch merges second rename its file to `20261211160100_…`.

Don't rename a migration after it has run anywhere: knex then fails with "migration directory is corrupt".

The edit to the existing `20261211120000_elements.js` changes only a comment, so it is safe.

## 3. Security and concurrency

### Another player's turn

Every game checks the presser against the stored state, never against the custom_id:

- TTT, ITTT, CG, gamelib games: the turn.
- RPS: you can only set your own choice.
- Calculator and GOI: owner only.
- BSG: the seat comes from the presser.
- BSB: "This isn't your board", then the turn.

Forging a turn doesn't work.

### Another player's battleship board

Not possible:

- Ships exist only in the BSG state and in the owner's own BSB `seen.mine`.
- `theirs` exposes only attacked, hit or sunk.
- A forged press on someone else's board errors before anything is rendered. `battleship.test.ts` covers this.

### Another server

Element rows aren't bound to a guild, channel or message, so a forged id can press a game posted elsewhere. **Main was the same:** `GAME|id|…` was never bound either. Discord only sends custom_ids that are on the pressed message, so this is defense in depth.

It's worth a follow-up: store the guild id on new element rows and check it on press. For battleship, a cross-guild `join` would also move the game's "public message" to the forged one.

### Forged parts (MUST-FIX, fixed here)

- `put,0,0` put a whole ship on one square, `put,2,0` gave a ship with gaps, and `ship,9` threw.
- Ready only counted ships, so a player could fight with a 5-square fleet instead of 17.
- Pinned in `b25e237` and fixed in `d1f242a`.
- `num,x,1.5` or `num,y,100` still only break the presser's own board render. NIT.

### Stage compare-and-set

`pressElement` takes an in-process per-element lock, renders and validates before writing, then advances with `where {id, stage}`. Under concurrent presses only one advance wins and the other gets "This button is no longer active."

With 2 bot processes, a guild's interactions go to one process. `games-restart.test.ts` runs every kind on both shards. The compare-and-set covers anything else. Nothing is lost or applied twice.

Battleship has one BSG row and one BSB row per opened board. A board press advances the BSG row with compare-and-set from inside `update`, before pressElement's own advance of the BSB row:

- Two players pressing Ready at the same instant: one gets "The game changed while you pressed: try again." Nothing is lost. NIT: retry `move` once or twice instead.
- The same board pressed in two processes at once: the game changes but the presser is told "no longer active". Not reachable within one process. NIT.

### ctx.collect

- **Idle and time:** time and idle timers call `stop`, which removes the collector's entries and resolves `done`. `end` callbacks are wrapped and their errors reported.
- **Restart:** collectors live in memory, so an in-flight trivia keeps showing "Time Left" and a randomword never announces. Main was the same, because `Info.handleReactions`/`handleMessages` were in memory too.
- **Improvement over main:** if a reaction fails, trivia now still ends, where main leaked the watcher.
- **NIT:** `idle` has no 15-minute cap while events keep arriving. No game uses `idle`.

### "State advanced before Discord accepted the update": same outcome as main

The report says "The old code had the same order (store, then answer)". That is not accurate: main's `updateGameState` answered first, then stored.

But main's `InteractionHelper.sendInitial` swallows a 10062 refusal, logging it through `ilt`, so the store ran anyway. I ran the branch's pin test (`games-restart.test.ts`, "an answer Discord refused…") against main's code. It answers "This button is no longer active." there too. Same outcome, not worse.

## 4. Battleship

I read `battleship.test.ts`, the unit test and the code paths with a second reviewer. Battleship is finished enough to ship:

- Join (not your own game), Cancel (initiator only), Rules (every phase).
- "Your board" opens or reopens an ephemeral board in every phase.
- Placing, Ready, firing turns, and a win on the last ship.
- Give Up while placing and while playing.
- Old BTTL setup boards keep working as on main.

**SHOULD-FIX: one stuck state.** Every board press advances the BSG row. The public message only catches up if `editGameMessage` succeeds, and a failure is only logged (`game.ts`, `editGameMessage`). The public "Your board" and "Give Up" buttons carry the BSG stage. So:

1. The edit fails: the message is deleted, View/Read History is removed, or a 5xx gives up.
2. From then on every public press says "no longer active".
3. Once both players dismiss their ephemeral boards, which can't be fetched again, nobody can reopen a board or give up.

Fix options:

- Don't stage-check the public message's board, give-up and rules buttons, for example with a lobby element that never advances.
- Or re-render the public message from the BSG row on a stale press.

Add a test for a failed edit. This only happens when Discord refuses something, so it doesn't block.

**NIT:** a refused board press, such as "put" after the other player gave up, answers with the error but leaves the stale controls until ↻ is pressed. Returning `{state: {...s, seen}, response: error}` would refresh them.

## 5. Pin first

- The pins pass on main's code (§1).
- After the port, the expected outputs change only in:
    - the named commits (`d2e15be` battleship, `fd16816` docs);
    - the `67a2546` KNOWN BUG 5 flip;
    - `09bf430`/`7defac1` (new tests).
- `96048bd` comes after `c421710`/`85bba30` in history, so "before the port" means before `91c6eb2`. Its wire pins still pass on main.
- `fb1d828`, `09bf430` and `bedc513` fail `boot.test.ts` (the snapshot is missing `/play calculator`), as the report says. `7defac1` fixes it, and the head is green.
- The two review commits pass on their own.

## 6. Named behaviour changes

**RPS stored, usage `component|RPS` instead of `fancylib`.** No Grafana panel, recording rule or alert names `fancylib` or RPS. Usage panels group by `key`, so RPS just appears under a new key in the top-components tables. Acceptable.

**/play trivia answers ✓ once the question is fetched.** Previously it answered after 200 ms whether or not the fetch worked. A slow fetch is covered by the framework's auto-defer at about 2 s. Acceptable, and an improvement.

**Not named, SHOULD-FIX: trivia's 20 s now starts before the bot adds its four reactions.** The collector is created with `time: ANSWER_MS` (`trivia.ts`, the `ctx.collect.reactions` call). Main started its 20 s timer after the reactions and the first edit. Effects:

- Players get 20 s minus the reaction time, a second or more under rate limits.
- The question shows "Time Left: 20s".
- If reacting takes over 20 s, answering closes before the question appears.

Fix: create the collector without `time` and call `end()` from a `setTimeout(ANSWER_MS)` started where `start` is set. `fast-timers` scales it in tests. Pin it first with a test whose reactions are slow. I didn't fix this because the pin needs a fake-Discord delay.

Also not named, all harmless: the subcommand `default_member_permissions`, and the `boo_btn` dropdown id and `TESTSAFEMODE` index prefixes (§1). The worker should add these to the report's list.

## 7. Metrics

**Cardinality**

| Metric                 | Label values                                                                                        |
| ---------------------- | --------------------------------------------------------------------------------------------------- |
| `games_started`        | `game` from a fixed map of 11 kind names plus trivia and randomword; anything else becomes `_other` |
| `games_ended`          | `how` has 5 values                                                                                  |
| `games_abandoned`      | `game` (same map)                                                                                   |
| `game_moves` histogram | 10 buckets × game                                                                                   |

All bounded, about 220 series.

**Panels 57 and 58** ("Games started, ended and abandoned per day", "Game length: median moves") query exactly these metrics. `monitoring.test.ts` checks every dashboard selector against the fixture, and the fixture has samples from the tic tac toe game the test plays.

**Fixtures:** I diffed the series sets against main. Nothing was dropped, apart from `interpunct_errors_total{source="ilt"}` and `edge_shard_ping{shard="0"}`, which just weren't sampled in this recording. New series:

- the game metrics;
- `db_rows`/`db_table_bytes{table="elements"}`;
- `commands_total` for `GAME`/`tictactoe`;
- the edge's component/update histogram;
- `errors_total{source="cmd:crash"}`, from the test's deliberate `ip!crash`.

The rest is re-recorded values. Fine.

**`games_active`** now reads `elements`. Besides games, the only element kinds are the test-only `fwtest` ones and the panel editor's PANL rows, so the meaning barely changes, and the copied rows keep the series continuous. **NIT:** in `retention.ts`, the select used for the abandoned count and the delete each run their own `LIMIT` subquery with no `ORDER BY`, so on Postgres they could pick different rows. This only affects the abandoned counter. Add `orderBy("id")` to `batch`.

## 8. Framework additions

All of these are in `plans/framework.md` and have unit tests:

- element `errorStyle`, `create({first})`, `element.post`, `elementRoute`;
- `ctx.collect` (`on`/`end`);
- touch on a stale press (main's `findGameData` also touched before the stage check);
- `text.ignoreRest`, `answerFirst`;
- bare custom emoji ids (the regex accepts `\w+`; only the debug button uses a non-digit id);
- `ctx.message`, `ctx.element`, `element.viewAt`;
- the facade's `removeReaction` and `typing`.

I have no objection to any of them.

`answerFirst` awaits `rest`. Trivia's `rest` returns once the reactions and the first edit are done, because the collector isn't awaited, so it doesn't hold the interaction for 20 s.

### Overlaps with other branches, for whoever reconciles

| Method                                                         | Branches  | Conflict                                                                                                                                                                                             |
| -------------------------------------------------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `removeReaction(channelId, messageId, emoji, userId)`          | B2.3, G5  | Duplicated with the same signature and the same `deleteUserMessageReaction` body. Textual only; keep one copy. The doc comments differ: G5 notes the bot needs Manage Messages for others' reactions |
| `fetchMessage`                                                 | G5, G9    | Both add it, with their own `FetchedMessage` docs. Not B2.3, but they will conflict with each other                                                                                                  |
| `typing`                                                       | B2.3 only | None                                                                                                                                                                                                 |
| `editText`                                                     | G9 only   | None                                                                                                                                                                                                 |
| `editChannel`, `deleteChannel`, `reactionUsers`, `isScheduled` | G5 only   | None                                                                                                                                                                                                 |

The fake runtime in `testing.ts`/`fwharness.ts` gets the same duplicates.

## 9. Files outside scope

- **`retention.ts`:** a small hook (the select-then-delete above). Minimal.
- **`stats.ts`:** `elements` added to the table list, and `games_active` reads `elements`. Minimal.
- **`Info.ts`:** removes `handleMessages`, which is now unused. Minimal.
- **`nix/package.nix`:** copies `goi.json` from its new path, and `nix build` was verified. `src/paths.ts` gets a comment only.
- **Harness:** `dump-registration.cjs` lists element kinds and routes. `fwharness.ts`/`testing.ts` add the new facade fakes. Minimal.

## 10. Results at the review head

The review head is `d1f242a` plus this file.

| Check                  | Result                                                                                          |
| ---------------------- | ----------------------------------------------------------------------------------------------- |
| `npm test`, SQLite     | 98 files, 897 passed, 1 skipped (one test more than at `f15fd73`: the new battleship unit test) |
| `npm run lint`         | ok                                                                                              |
| `npm run knip`         | ok                                                                                              |
| `npm run format:check` | ok                                                                                              |
