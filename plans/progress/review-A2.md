# Review of plans/framework.md (A2), and the decisions taken on it

_2026-12-11. Independent review: SOUND WITH CHANGES. Decisions by the orchestrator and the owner. B1 applies these and updates `plans/framework.md`._

## Owner decision: no partial ports

Port whole groups at a time. A slash command group (`/autodelete`, `/play`, `/set`, `/msgs`, `/ticket`, …) and a custom_id prefix (`GAME`, `GRANTROLE`, …) move to the framework in one task, never half. The framework and the old frameworks coexist only across different top-level commands/prefixes until D1, with one lookup order (framework first, then old) per top-level command/prefix. So there's no per-KIND `GAME` dispatch to old code and no mixing of old and new leaves inside one slash group.

The port plan in `plans/framework.md` is regrouped to match: B2's proving ports and the Stage C groups are whole slash groups / prefixes (e.g. all of `/autodelete`, all button games under `GAME`); features that share a top-level slash command (`/set`, `/msgs`, …) merge into one group, or that command gets one owner. C0's split and file-disjointness are adjusted to the new groups.

## Must change

1. **No bulk copy of `games` into `elements` in B1** (stale copies; on Postgres, explicit ids in an increments column don't advance the sequence). B1 did this: `elements` ids start at 2^31, and the port of the games copies a `games` row under its own id on first click. Since all `GAME` kinds move together, that port may instead move every row in one migration in the same deploy; if it keeps the ids it must reset the Postgres sequence. Store `state` as text.
2. **custom_id uniqueness can't come from the msg**: boards have many inert `NONE` cells, panels can have duplicate `NONE`/`GRANTROLE` buttons. Keep a deterministic per-message disambiguator (`#<index>#` prefix, as `fixID` does), stripped by the router before lookup. Every live `GRANTROLE`/`NONE`/`GAME` custom_id carries `^#.+?#` (`SlashCommandManager.ts:756`): prefix matching strips it first.
3. **Coexistence**: superseded by "no partial ports" above. Framework commands register as leaf handlers in the same `slash_command_router` tree, as `registerFancylib` does (`fancylib.ts:995`), so sync, autocomplete, usage names and dispatch merge.
4. **Text syntax**: today's text command is `autodelete add <duration> <mode> <target>`, with different permissions from the slash one. Support `text: false`; a port that can't express today's text syntax keeps the old text command until the task that ports that whole text group. `requires` may differ per surface (`requires` / `text.requires`) so ports don't change permissions silently; unifying them is a pinned, reported behaviour change in its own commit. Fix the §2.3 example.
5. **Sequencing**: B1's hooks in `SlashCommandManager.ts` and `index.ts` land before C0 splits those files (one call site each). C0 starts after A3, A4 and B1 merge.
6. **Feature events** return `handled: boolean` and run in documented feature-list order (today: tickets before quickrank for reactions, `index.ts:1295-1306`; message hooks: ticket transcripts, then pinbottom, then dispatch).
7. **File ownership** (§3.3): C0 moves cross-group helpers to `src/lib` (`fixID`, `createTimer`, `stripMentions`, the `Game`/`RenderResult`/`getModal` types that paneleditor/battleship/goi import from `core.ts`). "G2 (core.ts gone)" is wrong; what's left of `core.ts` passes to the panels group.

## Nice to have (B1's judgment; note what's skipped)

8. Fold the `last_used` bump into the compare-and-set write. `update` must not do irreversible effects before the CAS (or add a post-commit hook). The per-guild process lock is the real guarantee, the CAS a backstop. Decide stale-stage behaviour for modal submits.
9. Cut from B1: `select`, `installableByUser`, `requires.dm` (no users yet). Add selects when panels/fun need them, with role/channel select types.
10. Name permission scopes: `manage_messages_here` vs guild-wide.
11. The ctx/Discord facade grows per port; don't claim a fixed list.
12. Reactions on core: use the gateway payload's `message_author_id`, not a REST fetch per reaction; pin quickrank's emoji resolution from any guild in the process (`role.ts:467`) before changing it. Cache emoji ids only.
13. Fun only needs B1/B3 once `createTimer` is in `src/lib`, so it can move to wave 2.
14. Decide rock-paper-scissors' usage key (today counted as component `fancylib`) and pin it. Components in DMs answer "× DMs not supported" today (`SlashCommandManager.ts:701`); don't silently enable them.
15. `plans/modernization.md` said `createticketbtn` has no handler; `CREATETICKET` exists (fixed on main).

## Owner answers (also in `plans/framework.md`)

- No usage queries; port order by risk and dependencies.
- The button games port adds the calculator player check and slash forms for battleship and calculator (pinned first, fixed in their own commit).
- `GRANTROLE` buttons posted from now on carry the sender, `GRANTROLE|<role>|<sender>`; on press the sender must still be in the server and allowed to grant the role, and the bot must be able to. Old `GRANTROLE|<role>` buttons behave as today. So `requires` must be able to check a stored user, not only the presser.
