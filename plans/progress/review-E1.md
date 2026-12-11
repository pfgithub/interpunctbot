# Review E1: element presses redraw on stale

Reviewed `claude/cleanup-E1` up to `256d330` (main merged at `13c46bb`). This branch, `claude/cleanup-E1-review`, is based on `256d330` and adds only this file.

**Verdict: BETTER than main. No must-fix items.**

## 1. Security

- **Cross-guild forged press: not applicable.** I confirmed it with a test before the owner's correction: an older render's custom_id, pressed in another server, redrew the counter and the panel editor there. On main the same forged press got "no longer active". On main a current-stage forged press already acted. The owner's threat model, now in `CLAUDE.md` (`13c46bb`), says Discord only delivers component interactions whose custom_id is on the message, and only modal submits for modals the bot opened, so a forged id isn't a threat. I dropped the guild-binding fix and its pin. Nothing of it is on this branch.
- **canSee removed (`9058a74`): no real path to another player's board.** A battleship board (BSB) is created in exactly one place, `battleship/game.ts` (the `board` press). It is created only for a seated player (`seat === -1` is refused first), always with `visibility: "private"`. BSB custom_ids exist only on that ephemeral message, which only its player sees and can press. A redraw answers with type 7 into that same ephemeral message. The public game message is `BSG` and never renders a board's ships. `update` still checks `game.players[s.seat] === ctx.user.id`.
- **requires on redraw:** `redraw` runs `checkRequires` before rendering and answers with the denial (for example, `TICKET_DISABLE`'s `manage_bot` for a member who lost it). There is a unit test for it.
- **A stale press never acts.** Every stale branch (stage mismatch, undecodable message, other kind, lost compare-and-set) calls `redraw`, which only renders the row. `update` isn't called on those paths, and nothing is written except `touch` (`last_used`). In the lost-CAS path `update` has already run, but its result is discarded, as on main. The contract still says `update` has no irreversible effects. BSB breaks that contract (it advances the game row and edits the public message), but that is pre-existing, not new.
- `security.test.ts` is unchanged and passes: `GAME|<bad id>` still says the game no longer exists, and prototype-key kinds are still no longer active.

## 2. The cases

Each case in the report has a test, and I checked each against the code:

- **Older render:** redraws. The redrawn buttons act (`element-stale`, `framework.test.ts`), including after a restart.
- **Undecodable message:** redraws at the current stage. PANL never fails to decode (it maps an unknown name to `{ state }`), so it is unaffected.
- **Select:** redraws, and the picked values are dropped. Acceptable: nothing is applied, and the user picks again on the current state. Main dropped them too.
- **Modal submit:** with a message it redraws, and the typed fields are dropped, as on main, where they were lost with "no longer active". Without a message it is refused.
    - Follow-up, owner's UX run: a long text typed into a PANL modal is lost if anything advanced the editor while the modal was open. That was already true on main.
- **Callback type 7 for MODAL_SUBMIT** is confirmed against docs.discord.com/developers/interactions/receiving-and-responding:
    - UPDATE_MESSAGE (7) and DEFERRED_UPDATE_MESSAGE (6): "Only valid for `MODAL_SUBMIT` and component-based interactions."
    - The interaction's `message` is present "For components or modals triggered by components". The code keys the redraw on `message` being present, which is right.
    - Production already relies on this: the panel editor answers its modals with type 7.
- **Concurrent presses, one process:** the per-id lock serialises them, and the loser sees the new stage and redraws.
- **Concurrent presses, two processes:** the loser of the compare-and-set reloads and redraws (`218a375`, a real two-process scenario).
- **B2.3 recovery pin** (`games-restart.test.ts`): the next press redraws, and the one after acts.
- **Legacy `GAME|…` ids:** an older stage redraws with `E|…` ids. An unreadable stage or missing name becomes stage `-1`, which matches no row, so the press redraws. An id `parse` rejects (no kind) is still no longer active.
- **Layout → legacy downgrade:** refused, because Discord would reject it. Correct.

## 3. Battleship Ready retry (`56b53e1`)

It is idempotent: each attempt reloads the game row and recomputes `move` on what is stored. `move` re-validates everything: the seat, the phase, the turn, and "already ready". The write is a stage compare-and-set, so a failed attempt wrote nothing and a successful one ends the loop. The move can't be applied twice:

- A double click on one board is serialised by that board's lock, and the second press is then stale and only redraws.
- The other player's board is a different row, which is exactly the race this retries.

`gameEnded` and `editGameMessage` run once, after the successful write. After 3 failed tries it still answers "try again" (unit test).

## 4. Error reports for states that won't render

Keep them as reports. Rate-limiting isn't needed:

- `reportError` deduplicates per guild by fingerprint (source, route, message, top frame) and bumps a count, so one bad kind is one row per guild, not one row per press.
- Reports come only from user presses, never from a scan.
- An old migrated row that won't render is exactly the signal wanted after the move to elements.

`games-retention`'s `{}` TTT row now writes one such report. That is test data, and production can't produce it.

## 5. Pin first

- `7341b3e` changes tests only (`battleship`, `element-stale`, `elements` unit, `battleship-race`). I ran those 4 files at `7341b3e` (main's code): 31 passed.
- Each later expected-output change is named in its commit message:
    - `a8946b7` lists every flipped test and the games-wire snapshot (9 stale presses become type 7).
    - `56b53e1` names the race pin.
    - `9058a74` names the two canSee tests it removes, along with the feature they tested.
- The tests kept unchanged, with reasons (security, games-retention, interactions), check out.
- `9058a74` deletes tests rather than editing expected output, and only because the feature they tested is gone. That is acceptable.

## 6. Usage event `element_stale`

Bounded: the keys are `redrawn` and `refused` only, both code-defined. Unknown kinds count as `refused` and don't add labels.

## 7. Node 24

I ran the full suite on Node 24.24.0, fetched with `npx node@24` into a separate worktree built with `npm ci` under Node 24: **1134 passed, 1 skipped**. I also ran it at `ee87bf6` (1135 passed, 1 skipped).

## 8. Checks at `256d330`

- `npm test` (SQLite, Node 22): 116 files, 1134 passed, 1 skipped.
- `npm test` (Node 24): 116 files, 1134 passed, 1 skipped.
- `TEST_PG_URL=… npm test` (Postgres 16): 116 files, 1136 passed.
- `npm run lint`, `npm run knip`, `npm run format:check`, `npm run website:build` (250 pages, links OK): all ok.

The `timed-events.test.ts` failure the worker saw under load did not recur in my three full runs.

## Conflicts with parallel work (not reconciled)

- **D1** (`claude/cleanup-D1` at `6b4fe8a`) conflicts with E1 in `src/bot/framework/runtime.ts`, in the import block only. E1 adds `countEvent` to the `../../usage` import, and D1 changes the neighbouring imports and the header comment. The resolution is trivial: keep D1's imports and add `countEvent`. `tests/unit/framework/wire-snapshot.test.ts` auto-merges.
- **F2** (`claude/cleanup-F2` at `b5ee6b8`) merges cleanly with E1 and touches none of E1's files.

## Follow-ups (none blocking)

- The PANL modal text lost on a stale submit (see 2). Owner: owner's UX run.
- `ElementDef.update`'s "no irreversible effects" contract is broken by BSB, which advances the game row and edits the public message inside `update`. When the board's own compare-and-set then loses (another process only), the move stands and the board is redrawn. This is pre-existing. Owner: framework follow-up.
