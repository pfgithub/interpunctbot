# libfancy review: is Phase 8 the right migration?

**Status: finished.** Its verdict led to a new framework instead (`plans/framework.md`, `src/bot/framework/`); libfancy is deleted. Kept as the record of the decision.

_2026-12-10. Read: `src/fancy/fancylib.ts`, `fancyhmr.ts`, `fancyuser.ts`, all 13 libfancy commands; compared with the old router (`NewRouter.ts`, `SlashCommandManager.ts`) and the button games (`tictactoe.ts`)._

## Verdict

**The direction is right; libfancy as it stands is not the thing to migrate to.** Getting to one framework, where commands return data instead of calling `info.success(...)`, is the right goal. But libfancy today is the smaller and less finished of the two frameworks:

- 13 commands against the old router's 132.
- Slash only.
- Its button state lives in a JS `Map`.

The old router already does several things libfancy doesn't: docs pages, the permission model, text _and_ slash forms of one command, and usage counting. So Phase 8 should start with a **libfancy v2**. Keep libfancy's good ideas, take the old router's good parts, and generalise the button games' storage. Then port onto that.

## What libfancy gets right (keep)

- **Responses are values.** `onSend` returns a `MessageElement` and the framework sends it. Commands are easier to read and, once handlers stop doing I/O, testable.
- **Persistent elements.** State, render, and buttons that update state: the Elm-ish model the Roc evaluation recommends. Rock-paper-scissors is a clean example.
- **Explicit pings.** `MarkdownText` with `AtMention({user, ping})` produces exact `allowed_mentions`. That's the same safety model as the Phase 2 stored-mention work.
- **Typed arguments.** `args` → `ev.args` is typed, with `postprocess` and autocomplete. `SlashCommandArgDuration` with autocomplete suggestions is a good UX.

## Problems (fix before porting)

| #   | problem                                                                                                                                                                                                                      | where                                       | why it matters                                                                                                                                                                                           |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Button state is in memory.** `fancylib_persistence = new Map()`, never stored or cleaned up.                                                                                                                               | `fancyhmr.ts:5`, `fancylib.ts:733`          | Every deploy or restart turns every live button into "Component has expired". The map grows forever. The button games already store state properly in the `games` table, with `last_used` cleanup.       |
| 2   | **Buttons are found by position.** `custom_id` is `#x,y#fancylib                                                                                                                                                             | version                                     | hash`. A click re-renders the element and takes the `onClick` at that grid position.                                                                                                                     | `getCustomIdForButton`, `ginteractionhandler["fancylib"]` | After a deploy that changes a layout, an old message's button runs a different action. There's no stale-click check like tictactoe's `stage`. |
| 3   | **Slash only.** `CallFrom.TextCommand` is declared but never used.                                                                                                                                                           | `fancylib.ts`                               | "Text commands keep working" (Phase 8) is impossible for ported features. Whether text stays is an open question, decided from the usage data, but the framework has to support both until it's decided. |
| 4   | **No permission model.** Each command copies the manage-bot/manage-messages checks and the bot-permission check by hand.                                                                                                     | `autodelete/add/*.ts`, `autodelete/TODO.md` | The old router declares `perms: { runner: ["manage_bot"] }` (35+ uses). Copied checks drift; a missed one is a security bug.                                                                             |
| 5   | **No docs.** Only a 100-character `description`.                                                                                                                                                                             |                                             | Help pages, the website and `slashPlainText` come from the old router's docs (`nr.globalCommand` usage, description, examples). Ported commands would vanish from the docs.                              |
| 6   | **Handlers do I/O directly.** They call `client.channels.fetch`, `target_guild.members._add` (with `@ts-expect-error`) and `new Database(...)`.                                                                              | `autodelete/add/channel.ts` and others      | Phase 6 removes discord.js, so these have to be rewritten anyway. It also means they can't be unit-tested.                                                                                               |
| 7   | **Only one kind of output.** An interaction can only reply or edit its own message. There are no follow-ups, messages to other channels, channel creation, modals or select menus. Deferred button responses `throw "TODO"`. | `sendButtonClickResponse`                   | Tickets, channel management, the button games and the editmsg modals all need more. Each one would escape the framework back to raw REST.                                                                |
| 8   | **Optional args aren't typed** (`FlattenArgs` has a TODO). Argument errors repeat the message (`"error in argument [m]: m"`) and are collected through a shared variable inside `Promise.all`.                               | `addRoute`                                  | Small bugs, but in the code every command goes through.                                                                                                                                                  |
| 9   | **Plain strings aren't escaped.** `formatMarkdownTextInternal` has "TODO escape", and `u()` marks text as "localized" without any localization.                                                                              |                                             | User text is pasted as raw markdown. `u()` everywhere is noise.                                                                                                                                          |
| 10  | **Leftovers.** A `require()`-based registry ("todo: this shouldn't register global state"), HMR scaffolding, `updateGuildSlashCommands` throws, `console.log` error handling.                                                | `fancyuser.ts`, `fancyhmr.ts`               | Clean-up.                                                                                                                                                                                                |

## libfancy v2: what to change

1. **Store element state in the DB.** Generalise the `games` table into an `elements` table: `id`, `kind`, `state` (JSON), `stage`, `last_used`. The button games use it too, so there is one persistence mechanism, not two. Keep the existing cleanup.
2. **Buttons carry a message, not a position.** `custom_id` = `kind|id|stage|msg`, where `msg` is a small serialised tagged union per element: `{t: "pick", c: "rock"}`. The handler is `update(state, msg, ctx)`. A `stage` mismatch gets "This button is no longer active", exactly as tictactoe does today. Budget: 100 characters per `custom_id`.
3. **Handlers are `(ctx, input) → Response`, with effects as data.** `ctx` gives read access: guild settings, the caller's resolved permissions, the clock. Changes and messages come back as effects: `db.set`, `queueEvent`, `rest.send`, `followUp`, `openModal`. The framework runs them, so handlers import neither `client` nor `globalKnex`. Multi-step flows (create channel → post → store) are either a small `await`-style effect runner or explicit continuations; pick one and use it everywhere. This is also Code quality item 6, and makes a later Roc port mechanical.
4. **Declared requirements.** `requires: { guild: true, runner: ["manage_bot"], bot_in: ["ManageMessages", "channel"] }` (the last one: Manage Messages in the `channel` argument). The framework checks these and gives the existing error texts. The copied checks are deleted.
5. **One definition gives every surface.** Slash command, text command (through the existing argument parser, while text stays), help/docs page, website reference, and usage counter labels. Docs metadata lives on the command: usage, description, examples. The recorded website examples keep working.
6. **Fill the gaps:** typed optional args, select menus, modals, deferred button updates, follow-ups, button styles (all render as gray today).
7. **Text safety:** plain strings are escaped by default, with an explicit `raw(...)` for trusted markdown. Drop `u()` unless localization is actually planned.
8. **Errors through `reportError`** and the structured logger. One `× Error:` style.
9. **A static registry:** a plain list of features, no `require()` calls, no HMR.

## How to sequence Phase 8

1. Build v2 alongside libfancy. Prove it with four ports chosen to cover every hard part:
    - rock-paper-scissors (persistent element, restart survival)
    - `autodelete add channel` (declared permissions, typed args, DB)
    - one button game (stage, the existing `games` rows)
    - ticket creation (multi-step REST, a message to another channel)

    Each one keeps its scenario tests unchanged, plus a new test that a button still works after a bot restart.

2. Move the other 9 libfancy commands, then delete v1.
3. Port the old router's commands feature by feature, using the Phase 4 usage data for the order, with button-over-reaction changes as each feature is ported. Delete the old router when it's empty.

Doing step 1 first costs a few weeks. Without it, Phase 8 would migrate 132 commands onto a framework that loses every button on deploy and can't express tickets.
