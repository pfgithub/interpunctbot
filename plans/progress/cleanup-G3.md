# G3: panels and role buttons

_Branch `claude/cleanup-G3`. `plans/framework.md` §3.3, group G3: `/panel`, `/button`, `/give`, the `GRANTROLE`, `CONFIRM`, `ERROR_PERMS` and `UNSUPPORTED` custom_ids, the panel editor (`PANL`), text `newpanel`/`editpanel`/`sendpanel`/`grantrolebtn`/`give*`, and G4's `sendPanel` adapter, all on the framework in `src/bot/features/panels/`. Known bugs 1, 7, 9 and 14 and DOC1's ignored panel name fixed._

## Commits

| commit                                  | what                                                                                                                                                                                                                                                                                                                  |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `69f77688`, `b8739354` (in main via G6) | Framework: `canManageRole` (G6's shape, merged), the member's `roles` on `ctx.discord.member`                                                                                                                                                                                                                         |
| `f22be626`                              | Pins: `tests/scenarios/panels-wire.test.ts` records every editor screen and answer, the slash forms, grantrolebtn's checks, GRANTROLE with forged ids, old CONFIRM buttons; KNOWN BUG tests for bugs 1, 7, 14, DOC1 and the built-in-name check. The wire normaliser moved from games-wire to `tests/harness/wire.ts` |
| `0dddd3be`, `b6581e9f`                  | Framework: `ctx.discord.addRole` / `removeRole` (the second commit is a lint fix of the first: a shadowed name; the first fails `npm run lint`)                                                                                                                                                                       |
| `5a488318`                              | Fix (old code): "Add server command" refused only old-router names                                                                                                                                                                                                                                                    |
| `9ebd867d`                              | Framework: `hasManageBot(ctx)` (replaced by G6's `denial` in the merge `e66b30f4`)                                                                                                                                                                                                                                    |
| `e918812a`                              | Tests: role button answers compared on the wire; normaliser drops `tts`/`enforce_nonce` defaults                                                                                                                                                                                                                      |
| `8a8d44ec`                              | **The port** (behaviour changes below)                                                                                                                                                                                                                                                                                |
| `b405ef69`                              | Fix: known bug 1, role buttons carry and re-check their sender                                                                                                                                                                                                                                                        |
| `15d74fa0`                              | Fix: known bug 14, `ERROR_PERMS` and `UNSUPPORTED` answer                                                                                                                                                                                                                                                             |
| `bf3af71d`                              | Fix: DOC1, `editpanel`/`sendpanel` use the panel name                                                                                                                                                                                                                                                                 |
| `ac907d75`                              | Docs from `plans/docs-content.md`                                                                                                                                                                                                                                                                                     |
| `e66b30f4`                              | Merge main (G6)                                                                                                                                                                                                                                                                                                       |
| `a2875bae`, `b7ca44d2`                  | KNOWN BUG, then fix: saving over a panel checks again who may save there                                                                                                                                                                                                                                              |
| `ae3f0b2c`, `3fa786b9`                  | KNOWN BUG, then fix: a list of server panels checks again who may open them                                                                                                                                                                                                                                           |
| `9198daa5`                              | Unit tests for `panelMessage`                                                                                                                                                                                                                                                                                         |
| `4011d89f`, `3918ea2d`                  | Postgres: the test reads the json column on both databases; migration makes `panels.last_updated` a double                                                                                                                                                                                                            |

## What moved

`src/bot/features/panels/` (about 1,900 lines with docs) replaces `src/commands/{panels,buttonroles}.ts`, `src/commands/fun/buttongames/{core,registry,paneleditor,sendPanel,tictactoe}.ts`, `src/commands/fun.ts`, `src/commands/fun/gamelibgames.ts`, `src/RequestManager.ts`, `src/lib/{buttons,gameTypes}.ts`, `src/slash/{panel,button,give,opt}.ts` (about 3,400 lines):

- `editor.ts`: the editor as a persistent element, kind `PANL`, the stored state unchanged (old rows load). Each screen lists its buttons with what they do; a press draws the screen of the stored state and runs the pressed button. Buttons keep their old names (`SET_CONTENT`, `EDITBTN,0,1`), so editors posted before the port work through the games' `GAME` element route, and the wire snapshot of every screen is unchanged. Text boxes are the element's modals (their submit comes back to the button that opened them), so `textinput_handlers` is gone.
- `panel.ts`: a saved panel as the message it sends, with the role checks (`canManageRole` for the sender and the bot).
- `buttons.ts`: the `GRANTROLE`, `ERROR_PERMS`, `UNSUPPORTED` and `CONFIRM` routes.
- `commands.ts`: `newpanel`, `editpanel`, `sendpanel` (`/panel`), `grantrolebtn` (`/button role`), removed-command notices for `givetext`/`giverole`/`giveemoji`.
- `send.ts`: `sendPanel(ctx, name)` for G4's panel commands, same interface. Decision on the runner check: kept as it was. Whoever runs the panel command must be able to give every role on it (Manage Roles, role order), as must the bot. The posted buttons then carry the runner as their sender, so the press check and the send check are the same rule.
- `storage.ts` (the `panels` table), `docs.ts` (`/help/buttons`).

## Behaviour changes

Each is named in its commit.

- **Role and emoji input**: the editor asks for a button's role in a modal (a role select) and for its emoji in a modal. The old way was a prompt answered with `giverole`/`giveemoji`, held in memory and lost on restart. `givetext`, `giverole`, `giveemoji` and `/give` are removed, with removed-command notices. The chosen role must be this server's and one that you and the bot can give.
- **Role buttons carry their sender** (known bug 1, owner decision): `GRANTROLE|<role>|<sender>` from grantrolebtn, sent panels and panel commands. Each press checks that the sender is still in the server and may give the role, and that the bot can. Otherwise it answers why: "This button can't give @role any more: the member who posted it has left the server." / "… can no longer give that role." / "I can't give @role: I need Manage Roles, and my highest role must be above it." It changes nothing, adding or removing.
- **GRANTROLE ids are checked against the server**: the role must be this server's and not @everyone. Otherwise the answer is "There was an error giving you the role …", without calling Discord. Before, the forged role was sent to Discord, and @everyone was "removed". An id with no role id is "no longer active".
- **ERROR_PERMS / UNSUPPORTED answer** (known bug 14). A preview's button whose role can't be given is now `ERROR_PERMS|<missing|runner|bot>|<role>` and says why. Bare `ERROR_PERMS` from older previews gives a general reason. `UNSUPPORTED` answers "This button doesn't do anything yet."
- **Text boxes survive restarts** (known bug 7's in-memory handlers are gone). Before, the answer was "× Modal expired."
- **Panel name** (DOC1): `editpanel <name>` opens the panel and `sendpanel <name>` sends it. They look in the server's panels first if you manage the bot, then in your own. Without a name, both show the list as before.
- **Saving re-checks**: Overwrite, and the save screen's Save, save to the server only if you manage the bot now. A list of server panels opens or sends one only if you manage the bot now. Before, a stale editor still wrote to the server's panels, and so did a forged press from another server.
- **Built-in names**: "Add server command" refuses every built-in command's name (it knew only old-router names, so `help` was accepted).
- **Role checks follow G6's `canManageRole`**: the role must be strictly below your highest role, and Administrator keeps the role order (only the owner skips it). The old helper allowed your own highest role and let Administrator skip the order. The bot's Manage Roles is checked server-wide. A channel overwrite on Manage Permissions refused grantrolebtn before.
- `newpanel`/`editpanel`/`sendpanel` in DMs: "This command cannot be used in a PM". Before, newpanel posted a useless editor, and the other two failed with an internal error.
- A saved panel's role button for @everyone counts as a role that doesn't exist.
- Saving stores one timestamp, so the overwrite question is green for your own last save. It used to read the clock twice and was red if the two reads were a millisecond apart. On Postgres, `panels.last_updated` was a 4-byte real, which made the question say "-80000 ms ago … This was edited"; a migration makes it a double there.
- An element route's id of a kind that isn't registered is "no longer active". This is the framework change: no old code has element kinds any more, and the old GAME handler answered the same.
- Docs: the summaries, descriptions, arguments and examples now come from `plans/docs-content.md`, and so do the `/panel` and `/button` group descriptions. grantrolebtn's usage line reads `<button text>`.
- Wire only, nothing users see: empty `roles`/`users` allow-lists on answers; no `tts`/`enforce_nonce` defaults on text replies; the subcommands lose `default_member_permissions: null`; slash registration order changes.

## Old buttons

- `GRANTROLE|<role>` buttons posted before the port keep working without a sender check, as the owner decided. They aren't less safe than today: Discord still refuses roles above the bot, and the role must now be the server's. What remains is the original design's gap: such a button can't be revoked except by deleting its message, even after its poster loses their permissions. The modernization plan's "list of panels with privileged buttons" would close it.
- `CONFIRM` buttons: their answers lived in an in-memory map (known bug 9) that nothing fills any more. G5 moved `ticket disable` to its own element. The route answers every one "This confirmation is no longer valid", as every old one already answered after a restart, so the map is gone.
- Editors posted before the port: their buttons (`GAME|…|PANL|…`) work. A text box open across the deploy answers "× Modal expired." once, as after any restart. An editor showing the old role or emoji prompt has a Cancel button (`*RELOAD*`) that redraws the editor.

## Framework changes

All small, unit-tested, and in `plans/framework.md`:

- `ctx.discord.member(...).roles`, and `addRole`/`removeRole` (one role, optional audit-log reason).
- `canManageRole`: G6's shape, merged from G6's branch; G3 used it as the shared helper.
- `hasManageBot`: added, then replaced in the merge by G6's general `denial(ctx, requires)`. The panels feature wraps `denial` as `managesBot`.
- `findTarget`: an element route whose kind isn't registered is stale (§2.8).

## Files outside G3's scope

- `src/bot/features/customCommands/run.ts`: `sendPanel` import path (G4).
- `src/bot/features/customCommands/commands.ts`: `tagged` exported for the editor's "Add server command" (G4).
- `src/bot/features/games/legacy.ts`: comment about PANL (B2.3).
- `src/bot/features/channels/removed.ts`: `removed()` imported, unchanged (G8).
- `src/bot/features/settings/commands.ts`: `fun`'s docs no longer name `giverole`/`giveemoji` (G7).
- `src/bot/framework/{context,runtime,testing,interactions,routes,index}.ts`, `plans/framework.md`.
- `src/SlashCommandManager.ts` (imports, table entries, the modal fallback), `index.ts` (import), `src/bot/features/index.ts` (one line).
- Deleted files no group owned: `src/lib/{buttons,gameTypes}.ts`, and `src/slash/opt.ts` (unused after G3 and G6).
- Tests: `tests/harness/wire.ts` (new, shared), `tests/scenarios/games-wire.test.ts` (uses it, snapshot unchanged), `misc.test.ts` (give* notices), `registration-order.test.ts` (its sanity check counts docs pages: no old-router commands are left), `tests/unit/framework/element-routes.test.ts`, `tests/unit/features/fun.test.ts` (member roles).
- `migrations/20261211170000_panels_last_updated_double.js`.

## Follow-ups found

- The editor keeps the old editor's unfinished parts, unchanged and listed in docs-content's "Hard to document": `▸ More`, `👁 Preview This`, `👁 Preview Saved` and the `…` buttons answer "TODO" or "TODO more". The user `…` never appears with the 10-panel limit. Saved panels can't be deleted. Some replies leak internal wording ("not found? name:[…]", "no command name", "you don't have permission", "tell a server mod to do command /delete or something"). These are product decisions; owner's UX run.
- The panel commands are gated by `fun`, which turns off an admin feature (docs-content). Owner.
- Info.ts's `memberCanManageRole`, `permTheyCanManageRole` and `permWeCanManageRole` have no callers now (G6 and G3): D1.
- Element rows aren't bound to a guild (framework follow-up, B2.3 review). The editor now re-checks what matters on each press (the save target, server panels, roles against `ctx.guild`), but other elements don't.
- `tests/unit/autodelete-storage.test.ts` "two rules added at once can't pass the server's limit" failed once in the full Postgres run (result order) and passed alone (G1's).
- The facade has two ways to change roles: G6's `setMemberRoles` (one PATCH of the whole list) and G3's `addRole`/`removeRole` (one PUT/DELETE per role, no read-modify-write). Quickrank should move to `addRole`, and `setMemberRoles` should go; its tests then expect a PUT per role (orchestrator's note).
- E1 (stale element presses redraw): G3's element tests only expect "no longer active" in the panels-wire snapshot (an editor's own stale buttons don't occur in it) and in `element-routes.test.ts` (an unregistered kind), which E1 owns.
- `SlashCommandManager.ts`'s `slash_command_router` holds no entries now (only comments): D1 removes the bridge.

## Checks

After merging `main` at `513ee7d6` (X1): `npm test` on SQLite 1113 passed, 1 skipped; on Postgres 16 (`TEST_PG_URL`, with `INTERPUNCT_CACHE_SWEEP_S=1 INTERPUNCT_CACHE_ACTIVE_S=1`) 1115 passed; `npm run lint`, `npm run knip`, `npm run format:check` clean; `npm run website:build` builds, and its link check passes (250 pages). Every commit passed lint, knip, format and the full SQLite suite, except `0dddd3be` (a lint warning, fixed in `b6581e9f`). The known-bug pin commits and `9ebd867d` ran the tests they touch, plus lint and type checks. `panels-wire.test.ts` ran 5 times in a row with the same snapshot.
