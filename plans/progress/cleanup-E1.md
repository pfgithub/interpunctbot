# E1: element presses redraw on stale

Branch `claude/cleanup-E1`. Owner decision (plans/cleanup.md, "Elements: redraw on stale"): an element press that can't act redraws the element's current state into the pressed message (type 7) and does nothing else; pressing again then acts.

## Commits

| commit    | what                                                                                                                       |
| --------- | -------------------------------------------------------------------------------------------------------------------------- |
| `7341b3e` | Pins: today's answer for every case below (`tests/scenarios/element-stale.test.ts`, unit pins, battleship pins)            |
| `a8946b7` | The change: redraw on stale in `elements.ts`, `canSee`, `onStale` removed, `element_stale` usage event, error report       |
| `56b53e1` | Battleship: a board press retries its move when the other player's press changed the game (both press Ready at once)       |
| `218a375` | Test: stale presses with two bot processes                                                                                 |
| `4b50a6d` | Merge of origin/main (G3): conflicts in `findTarget`, `routes.ts`, `element-routes.test.ts`, `plans/framework.md` resolved |

## Cases: old and new behaviour

| case                                                                    | before                             | now                                                                       |
| ----------------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------- |
| button from an older render                                             | "This button is no longer active." | redraw; the redrawn buttons act                                           |
| a game after a restart, older render                                    | no longer active                   | redraw, then acts                                                         |
| custom_id whose message the element can't decode (unknown action/parts) | no longer active                   | redraw (at the current stage too)                                         |
| select from an older render                                             | no longer active                   | redraw; the chosen values are dropped                                     |
| modal opened from a component, older render                             | no longer active                   | redraw; the typed fields are dropped                                      |
| modal submit without a message                                          | no longer active                   | unchanged (nothing to update)                                             |
| two presses at once, one process                                        | loser: no longer active            | loser waits for the lock, then redraws what the winner stored             |
| loser of the stage compare-and-set (another process)                    | no longer active                   | reloads the row and redraws it                                            |
| B2.3 pin: Discord refused the answer, state already advanced            | old buttons: no longer active      | next press redraws, the one after acts (`games-restart.test.ts`)          |
| old `GAME\|…` id, older stage                                           | no longer active                   | redraw with `E\|…` ids                                                    |
| old `GAME\|…` id with an unreadable stage or no name                    | no longer active                   | redraw (`ElementPress.stage` may be undefined)                            |
| row gone (purged or deleted)                                            | "This game no longer exists."      | unchanged                                                                 |
| kind not registered                                                     | no longer active                   | unchanged                                                                 |
| row of another kind under the id (forged)                               | no longer active                   | unchanged, never shown                                                    |
| stored state whose render throws                                        | no longer active                   | no longer active, and the error is reported (source `el:<kind>`)          |
| redraw by someone `requires` refuses                                    | no longer active                   | the `requires` denial, as a press would answer                            |
| older render of another player's private battleship board               | no longer active                   | unchanged: `canSee` refuses, nothing of the board is sent                 |
| layout message whose current render is a legacy message                 | (n/a)                              | no longer active (Discord refuses the downgrade)                          |
| battleship Ready pressed by both at once                                | loser: "...try again."             | the move is made again on what the other stored (3 tries), both are ready |

Discord docs (docs.discord.com/developers/interactions/receiving-and-responding, Interaction Callback Type): UPDATE_MESSAGE is "Only valid for `MODAL_SUBMIT` and component-based interactions", and `message` is present "For components or modals triggered by components". So selects redraw, and modal submits redraw when they carry the message; a modal with no message is refused.

`onStale` is gone: battleship's public message used `"rerender"`, now the default, and no element needs `"inactive"`. New element option `canSee(state, ctx)`: battleship's board (BSB) shows itself only to its player. Every other element is a public message or already gated by `requires` (ticket disable).

Stale presses are counted with the usage event `element_stale` (`redrawn` / `refused`), through a new `UsageCounter.event`. No dashboard panel added.

## Tests changed for this decision

- `tests/scenarios/element-stale.test.ts` (new; pinned first, then flipped)
- `tests/scenarios/games-restart.test.ts`: B2.3's pin became the recovery test
- `tests/scenarios/framework.test.ts`: the counter's old-render press
- `tests/scenarios/button-games.test.ts`: connect4 after the game is over; paper soccer double click
- `tests/scenarios/buttons-panels.test.ts`: TTT stale join
- `tests/scenarios/games-migration.test.ts`: the same old `GAME|…` button twice
- `tests/scenarios/__snapshots__/games-wire.test.ts.snap`: 9 stale presses are now type 7 redraws, nothing else changed
- `tests/scenarios/__snapshots__/games-usage.test.ts.snap`: `element_stale redrawn`
- `tests/unit/framework/elements.test.ts`, `element-routes.test.ts`, `__snapshots__/wire.json` ("stale press")
- `tests/scenarios/element-stale.test.ts` also presses G3's panel editor (PANL) from an older render after the merge: a redraw of the current screen, stage unchanged. PANL needed no change: it is an element, so the default applies.
- `tests/unit/games/battleship-race.test.ts` (new): the Ready race, pinned then fixed
- `tests/scenarios/battleship.test.ts`: both Ready at once (end to end), and the forged older render of another player's board (still refused)

Unchanged, checked:

- `security.test.ts`: the forged ids still deny (`GAME|<bad id>` no longer exists; `GAME|…|__proto__|…` is an unregistered kind).
- `games-retention.test.ts`: its stale button is a `TTT` row holding `{}`, which doesn't render, so it still answers "no longer active". It now also writes an error report.
- `interactions.test.ts`: its stale cases are unregistered kinds.

Docs: the games page's "no longer active" common problem now describes a redraw; `plans/framework.md` (press path, element routes, "Redraw on stale").

## Checks

Run on the head after the merge (`4b50a6d`):

- `npm test` (SQLite): 116 files, 1135 passed, 1 skipped
- `TEST_PG_URL=… npm test` (Postgres 16): 116 files, 1137 passed
- `npm run lint`, `npm run knip`, `npm run format:check`: ok
- `npm run website:build`: ok (250 pages, links OK)

Every commit passed `npm test`, lint, knip and format:check.

**Node 22.23.5, not 24.** The container has only Node 22, and installing Node 24 was refused by the session's permission classifier. Everything above ran on 22. CI's Node 24 run is still to be checked.

## Left out

- `E|…` ids whose stage isn't a number don't parse as element ids at all (`parseCustomId`), so they don't reach the element. Unchanged; only a hand-made id has one.
- Element ids still aren't bound to a guild (B2.3 follow-up). A redraw checks `requires` and `canSee`, so a forged id shows nothing a press couldn't. A cross-guild forged press on a public element can still redraw that element's public state into the forger's message.
- The follow-up "Battleship Ready pressed by both players at once makes one get 'try again'" in `plans/cleanup.md` is fixed by `56b53e1`. I left the queue file to the orchestrator.
