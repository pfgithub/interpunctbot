# Review: G3 (panels, the panel editor, role buttons)

_Reviewer session, independent of the worker. Branch reviewed: `claude/cleanup-G3` at `06f5e88e` (the brief named `ebb6c17e`; `06f5e88e` adds only report text on top), with main merged at `513ee7d6`. Review branch: `claude/cleanup-G3-review`, which adds one commit of tests and this file._

## Verdict: BETTER than main

There are no must-fix items. The port replaces about 3,400 lines (the old router commands, `core.ts`'s game engine for PANL, `RequestManager.ts`, `src/lib/{buttons,gameTypes}.ts`, `src/slash/*`) with about 1,900 lines in `src/bot/features/panels/`, which are typed, structured and documented. It fixes known bugs 1, 7, 9 and 14 and DOC1. Each fix has a pin first. Every behaviour change I found is named in a commit message and in the report. Role grants are stricter than on main and never weaker.

## What I ran

| check                                                                           | result                            |
| ------------------------------------------------------------------------------- | --------------------------------- |
| `npm test` (SQLite), branch head                                                | 1113 passed, 1 skipped            |
| `npm test` on Postgres 16 (`TEST_PG_URL`), branch head + review tests           | 1116 passed                       |
| `npm test` (SQLite), review head                                                | 1115 passed, 1 skipped            |
| `npm run lint`, `npm run knip`, `npm run format:check`                          | clean                             |
| `npm run website:build`                                                         | builds; link check OK (250 pages) |
| pins at `f22be626` (main's code): panels-wire, buttons-panels, misc, games-wire | 74 passed, snapshots unchanged    |
| migration `20261211170000` up/down/up with real rows, Postgres and SQLite       | correct (details in §4)           |

## 1. Parity

**Registration bodies.** I captured every `POST /applications/:app/commands` body on main and on the branch, using a throwaway test in both worktrees, and diffed them. Only three commands differ:

- `/give`: removed (named).
- `/panel`, `/button`: descriptions of the group, the subcommands and the options now come from `plans/docs-content.md` (named: `ac907d75`). The subcommands lose `"default_member_permissions": null`, which Discord ignores on subcommands (named). Option names, types, `required` and order are unchanged. Top-level `default_member_permissions` is unchanged.

**Outputs.** I compared the `panels-wire` snapshot key by key: before the port (`8a8d44e^`), after the port, and at the branch head, with the empty `roles`/`users` allow-lists normalised away. Every changed key is named:

- The port: forged role ids (the role must be this server's), grantrolebtn's channel-overwrite case (Manage Roles checked server-wide), DMs, `/give` and give* (removed), the role and emoji modals, and the text box after a restart (bug 7).
- Later commits: ERROR_PERMS/UNSUPPORTED (bug 14), the GRANTROLE sender (bug 1), panel names (DOC1), and `data` read as parsed JSON (only the test's reading of the column changed).

"Every editing screen" changes in one id only: `ERROR_PERMS` became `ERROR_PERMS|missing|0` (bug 14).

**Permissions.** newpanel, editpanel and sendpanel keep `fun`, as on main. grantrolebtn keeps manage-bot, plus runner and bot `canManageRole`. G6's stricter rule (strictly below the runner's highest role; Administrator doesn't skip the order) is named.

**`sendPanel(ctx, name)`.** Same interface and the same not-found text. Role checks are against the runner, and the buttons now carry the runner as sender.

**CONFIRM.** Same answer as main's expired path (a type 7 update to "This confirmation is no longer valid", rows cleared). Main has no caller of `confirm()` left (G5 moved it), so nothing can make a live one.

## 2. Removed give* commands: acceptable as the fix

Strictly, bug 7 doesn't require removing the give* flow: an element-scoped prompt could have kept `giverole`/`giveemoji`/`givetext`. I still accept the change, for three reasons:

- The give* flow is itself an editor text-input handler that is never cleared. `RequestManager.requests` holds one closure per member who opened a prompt and never answered, and only an answer removes it. That is bug 7's class of leak in a second map.
- Keeping it durable needs new machinery: a member→open-editor index, and a text command that drives another message's element. That is machinery for a flow `plans/modernization.md` removes ("Fewer steps: buttons and modals instead of multi-message text prompts").
- It is named in the port's commit message and in the report. The pins were rewritten in the same commit that changed the flow, which the message says. The removed commands have notices.

I'd still mention it to the owner as the one UX change in G3 that isn't on the bug list.

**Aliases.** Main had no aliases for give* (no `globalAlias` names them), so the three notices cover every name. The `/give` slash command is deregistered. A stale client's `/give` gets "Unsupported interaction / This command should not exist." (pinned).

**Mid-edit at deploy.** I checked each case. Nobody is stuck.

- An editor showing main's "Please type /give role…" prompt has Cancel (`*RELOAD*`), which redraws the editor.
- Typing `ip!giverole` gets the notice.
- A text box open across the deploy answers "× Modal expired." once, then works.
- The editor's old `GAME|…|PANL|…` ids work. The suite didn't show this: the wire normaliser maps both id formats to the same text, so no test pressed an old-format id end to end. Commit `5d993a6` adds that test: a text box, a screen change, the role modal, someone else's SHOW_ROLE, and the old Cancel.

Nit: the notice says "press the button in the editor again". An editor still showing the old prompt needs Cancel first. That is self-evident there, so no change needed.

## 3. Role grants

`5d993a6` also pins new buttons' senders against G6's rules. Results:

- **Senders.**
    - Administrator without its own Manage Roles: may give a lower role, and may win a position tie by age.
    - Own highest role or a role above: refused.
    - Owner: passes; the bot check then refuses a role above the bot.
    - No Manage Roles: refused.
    - A sender who left: refused (worker's test).
- **Forged ids.** Another server's role, @everyone, or an extra part: refused without a role call.
- **Calls.** One GET for the sender, one PUT per role given, and no PATCH.

Further findings, none must-fix:

- **The sender check is not a guard against forged custom_ids.** `GRANTROLE|<role>` without a sender is still accepted, as the owner decided, so a forged id skips it. A forged sender (the owner, or the bot itself) passes too. Neither can do more than a forged old-format id could do on main: any role below the bot, in the server where the message is. The check guards genuine buttons against their poster's later loss of permission, which is bug 1. The report says so.
- **Taking a role away is refused once the sender can't give it.** The worker pinned this. It follows the owner's "a press checks the sender", but members can no longer remove such a role themselves. Owner's UX run.
- **One REST `GET /guilds/:g/members/:sender` per press.** A busy role panel makes one per press, and the edge allows it. Under a 429 the REST queue waits, which could push an answer past Discord's 3 s. This is a follow-up: cache the sender's roles briefly, or use member events. Not a blocker; main made one call per press, now there are two.
- **Managed roles** aren't refused by `canManageRole`. Discord refuses them, and the handler answers "There was an error giving you the role" (as main). This is the same open item as G6's managed rank roles.
- **Audit-log reason.** GRANTROLE passes none, as main (discord.js `roles.add` without a reason). `addRole`/`removeRole` take one; "Role button posted by @sender" would be a small improvement for later.
- **Stale or forged editor presses.** I looked for more cases like the worker's save fix. Each of these re-checks the presser now:
    - Save to the server, Overwrite, and the save screen's 🖫 Save (`save()` checks `ownerId === ctx.guild.id` and manage-bot);
    - opening or sending from the server list (`open`);
    - Add server command;
    - Send (role checks against the presser).

    A submit goes through the same `initiator` check as a press, and only `SHOW_ROLE` is `anyone`. The remaining gap is the known one: element rows aren't bound to a guild (framework follow-up).

## 4. Stored data

- **Saved panels.** `data` is `JSON.stringify(SavedPanel)` as on main (`encodePanel` gave `{rows, content}`). It is read as text on SQLite and parsed on Postgres. The editor state type is main's, minus the never-set `unsupported` mode.
- **Old panel messages.** `GRANTROLE|<role>` works (worker's test). `NONE` and link buttons are unchanged. Bare `ERROR_PERMS` and `UNSUPPORTED` now answer.
- **Migration `20261211170000`.** I ran it on both databases with a real row (`last_updated` 1765450000123):
    - **Postgres:**
        - Before: `real`; the value reads 1765450000000.
        - Up: `double precision`; the old value converts to 1765450055680 (the float4's exact value) and a new row keeps 1765450000123.
        - Down: back to `real`.
        - Up again: correct.
    - **SQLite:** both directions do nothing, and values are exact throughout.

    Nit: an editor opened before the deploy remembers 1765450000000. After the migration the row reads 1765450055680, so that editor's overwrite question shows red and "This was edited" once. It is cosmetic, and only for editors open across the deploy.

## 5. Pins first

- `f22be626` passes on main's code (I re-ran it: 74 tests, no snapshot changes). The KNOWN BUG pins come before their fixes: bug 1 and bug 14 at `f22be626`; overwrite and list re-checks in `a2875bae` and `ae3f0b2c`.
- Every later expected-output change is either named in its commit or a KNOWN BUG flip (§1).
- **Registration-order check.** It now asserts `reg.docs.length > 10` instead of the old-router command count. That is sound: the line only checks that the dump ran, the full snapshot follows it, and docs pages exist whichever framework registers them.
- **`0dddd3be`** fails `npm run lint` (a shadowed name, fixed in the next commit `b6581e9f`). This breaks the "every commit passes" rule. The worker reported it. Rewriting history on the branch isn't worth it; noted for the merge.

## 6. Bugs and DOC1

| bug  | status                                                                                                                                                                                                                                     |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1    | Fixed: new buttons are `GRANTROLE\|role\|sender` from grantrolebtn, sent panels and panel commands, and each press checks the sender (member, Manage Roles, role order) and the bot. Pinned and flipped.                                   |
| 7    | Fixed: `textinput_handlers` is gone; text boxes are the element's modals and survive restarts. The give* prompt map is gone too (§2).                                                                                                      |
| 9    | Fixed: the `confirmations` map is gone with `RequestManager.ts`; the CONFIRM route answers as an expired one did.                                                                                                                          |
| 14   | Fixed: `ERROR_PERMS\|<problem>\|<role>` says why; bare `ERROR_PERMS` gives a general reason; `UNSUPPORTED` answers. Nit: a role button with no role set previews as `ERROR_PERMS\|missing\|0`, "Role <@&0> does not exist on this server." |
| DOC1 | Fixed: `editpanel <name>` / `sendpanel <name>` (and `/panel edit\|send name:`) open or send the panel: the server's first if the member manages the bot, then their own.                                                                   |

## 7. Framework

- **Facade.** `ctx.discord.member(...).roles` comes straight from the REST member. `addRole`/`removeRole` are one `PUT`/`DELETE …/roles/:role` with an optional reason. The edge policy already allows both, plus `GET …/members/:user`. The test context records them.
- **Unregistered element kind → "no longer active"** (`findTarget`). Correct: no `ginteractionhandler` is left to fall through to, and main's GAME handler answered the same. Unit-tested.
- **`tests/harness/wire.ts`.** It is a good extraction (games-wire and panels-wire share it), but it hides which id format was pressed (§2). Keep that in mind for later wire tests.
- **E1 conflicts I can see** (E1 isn't pushed, so I can't diff it):
    - `src/bot/framework/interactions.ts` `findTarget`: the unregistered-kind branch.
    - `tests/unit/framework/element-routes.test.ts`: "a kind that isn't an element … no longer active".
    - `plans/framework.md` §2.8.

    The "no longer active" entries in the panels-wire snapshot are route parse failures (GRANTROLE/ERROR_PERMS ids), not element stage mismatches, so E1's redraw shouldn't touch them. The editor's own redraw of a name not on the current screen (`update` returns `{ state }`) is inside the element. My old-id test deliberately doesn't assert a stale stage.

## 8. Quickrank → addRole: not in this merge

The change is small: `giveRoles` in `src/bot/features/quickrank/grant.ts` becomes a loop over `addRole`, and quickrank's expected calls change from one PATCH to N PUTs. It isn't free, though:

- Today's PATCH is atomic and matches main: discord.js `roles.add([...])` PATCHes the full list.
- Per-role PUTs can leave a rank half given if one call fails.
- It writes N audit-log entries and makes N requests.

The PATCH's read-modify-write race is real but narrow: a role change between the member read and the write is lost. Do it as its own task with the wire change named, then remove `setMemberRoles`, rather than inside the G3 merge.

## Follow-ups (none blocking)

- A sender lookup per role-button press: consider a short cache (§3).
- Removing a role is refused once the sender can't give it: owner's UX run (§3).
- Managed roles in `canManageRole` (with G6's item).
- An audit-log reason on GRANTROLE.
- An editor open across the deploy: red Overwrite once (§4).
- `ERROR_PERMS|missing|0` text (§6).
- `0dddd3be` lint (history).
- The worker's own list stands: unfinished editor buttons, internal wording, `fun` gating, unused Info helpers, the empty `slash_command_router`.

## Checks on the review head

On `5d993a6` (tests only), the same results as the branch head:

- `npm test` on SQLite: 1115 passed, 1 skipped.
- `panels-wire.test.ts` on Postgres: 22 passed.
- `npm run lint`, `npm run knip` and `npm run format:check`: clean.
- `npm run website:build`: builds; its link check passes on 250 pages.
