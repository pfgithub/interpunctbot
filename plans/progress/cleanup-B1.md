# B1: the command framework

_Branch `claude/cleanup-B1`. Builds `src/bot/framework/` from `plans/framework.md` section 2 and the B1 row of 3.1, wired next to the old router and libfancy. No feature is ported: those are B2._

## What changed

| commit                            | what                                                                                                                                                                                                                                                                                                        |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GuildState: names, topics, bot id | `src/transport/guilds.ts` keeps guild names, role names, channel names and topics, and exposes `botUserId`, `guildName`, `role`, `roles`, `channel`. Unit test `tests/unit/guild-state.test.ts`.                                                                                                            |
| `elements` table + retention      | `migrations/20261211120000_elements.js`; `src/retention.ts` purges `elements` with `games` (90 days). Scenario test in `games-retention.test.ts`.                                                                                                                                                           |
| GuildState: role `mentionable`    | needed to word the manage-bot error exactly as `messages.role()` does.                                                                                                                                                                                                                                      |
| the framework                     | `src/bot/framework/*` (not wired yet) + `tests/unit/framework/*` (53 tests).                                                                                                                                                                                                                                |
| wiring + test feature             | `runtime.ts` (real dependencies, docs registration), `src/bot/features/` (feature list + the test-only `fwtest`), small hooks in `SlashCommandManager.ts` (dispatch + slash sync) and `index.ts` (text lookup), `tests/scenarios/framework.test.ts` (14 tests), an autocomplete helper in the fake Discord. |

### The framework, file by file

```
src/bot/framework/
  index.ts         what features import (pure: importing it starts no bot)
  command.ts       command(), slashGroup(), runCommand (requires → args → bot-in-channel → run, shared by both surfaces)
  args.ts          channel, role, user, word, words, duration, optional
  duration.ts      text durations (argumentparser.ts rules) and slash durations with suggestions (libfancy's)
  requires.ts      the old router's checks, order and texts; also run on every component press
  message.ts       Text (md`` escapes, raw(), mention({ping})), Msg, button/select/modal, Discord JSON
  response.ts      reply / update / modal / defer / none / error, and fail()
  errors.ts        UserError, the two interaction error styles, internal-error texts
  context.ts       Ctx (what handlers get) and Runtime (what the framework needs)
  elements.ts      persistent elements: ElementStore, custom_id codec, lock, stage compare-and-set
  routes.ts        stateless custom_id routes (existing prefixes stay byte for byte)
  feature.ts       Feature and the Registry (duplicates refused at startup)
  interactions.ts  slash commands, autocomplete, component and modal presses; sending responses
  text.ts          text commands and Info's reply style
  slash.ts         slash payloads and the merge into old groups of the same name
  docs.ts          the old router's HelpData and usage-error text
  usage.ts         the usage counters' names (today's)
  framework.ts     the Framework object index.ts and SlashCommandManager.ts talk to
  runtime.ts       the real runtime (core, GuildState, Database, knex, NewRouter docs, reportError)
  testing.ts       testCtx() and fakeGuildState() for unit tests
```

How it compares with what it replaces, for the reviewer:

- **One definition, every surface.** A `command()` gives the text command (with aliases), the slash command (renames are data), the docs page, `globalCommandHelp`, the slash form shown in help, and the usage names. The old router needs `globalCommand` + an entry in the slash table + `slashforms`; libfancy has no text form and no docs.
- **Typed arguments, both surfaces.** `run(ctx, { channel, time })` gets typed values (optional ones `T | undefined`). Text parsing keeps argumentparser.ts's rules and error texts (the scenario test pins an old-router usage error next to a framework one: same format). No discord.js caches: everything resolves against `GuildState`.
- **Declared permissions** with the old router's texts and order, also checked on every button press against the presser (the "nothing re-checked" class from the audit), and the bot's permissions in a channel argument (`bot: { in: "channel", … }`), which libfancy's autodelete commands copy by hand.
- **Responses are values**, including modals, deferred answers, updates and acknowledgements; effects go through `ctx` (`ctx.discord.send`, `ctx.elements`). Nothing pings unless a `mention({ ping: true })` says so; interpolated text is escaped.
- **Persistent elements are stored**, not in memory (libfancy) and not by grid position: custom_id `#<position>#E|kind|id|stage|msg`, a stage compare-and-set on every update (`UPDATE … WHERE id = ? AND stage = ?`), so a double click or two processes can't both apply; a per-element lock as the fast path; buttons survive restarts (scenario test). Modals opened by an element come back to `update` as element messages, so there is no `textinput_handlers` map.
- **Errors**: `fail()`/`UserError` for expected ones; anything else is reported with `reportError` (source `cmd:<name>` / `el:<kind>` / `route:<prefix>`, the error code shown to the user) and answered with today's internal-error text. No `ilt`, no empty catches.
- **Testable**: handlers get a `Ctx` interface; `testCtx()` gives a fake. The framework's own unit tests run without a bot.

## Design review and owner decisions (applied after the first report)

The independent review of `plans/framework.md` (sound with changes) and the owner's "no partial ports" decision arrived while B1 was running; both are applied in the last commits, and `plans/framework.md` now describes the framework as built (sections 2.2-2.8, 2.10-2.15) and the regrouped port plan (3.1-3.3, 4) in its own commit.

Applied in code:

- **Position prefix on custom_ids** (review 2): every custom_id is sent as `#<index>#…`, its position in the message (deterministic, unlike `fixID`'s global counter), and dispatch strips `^#.+?#` before looking anything up, as old buttons need. Uniqueness no longer depends on the element's message (the test feature has two identical inert buttons).
- **Whole top-level names** (owner): a slash name defined by both the old code and the framework is an error at startup; the merge into old slash groups is gone. One lookup order: framework first, then the old code.
- **`text: { requires }`** (review 4): a command whose text form checks something else today keeps both; `runCommand` picks by surface, the docs page shows the text form's.
- **`elements.state` is text** (review 1), the same on both databases.
- **`last_used` is written with the stage compare-and-set** (review 8); a press without a new state touches the row. The doc and code say the per-guild process lock is the guarantee and the stored stage check the backstop; `update` must not do irreversible effects (documented on `ElementDef.update`); a modal from an older render is "no longer active".
- **Cut** (review 9): select menus and `requires.dm` (no users). `installableByUser` was never added.
- **`manage_messages_here`** (review 10) names the one channel-scoped runner permission.

Decided and written down (doc):

- `games` → `elements`: since all games move together (B2.3), its migration copies the rows with the same ids; safe because `elements` ids start at 2^31 (explicit ids below the sequence never collide, and Postgres doesn't advance sequences on explicit ids). No legacy-row copy on click is needed.
- Port plan regrouped by whole names: B2.1 all of `/autodelete` (`text: false`), B2.2 ticket creation (`CREATETICKET`), B2.3 all of `/play` + the game prefixes (the old G2, plus RPS, trivia, randomword, goi; after B3). `/set` → G7 (with `fun enable/disable`), `/msgs` → G9 (welcome/goodbye, pinbottom and message tools together). C0 starts after A3, A4 and B1; cross-group helpers go to `src/lib/`; `src/events/members.ts` splits into autoban and welcome files so G7 and G9 don't share it.
- Feature events (B3) run in feature-list order and return `handled`; reactions use `message_author_id`; quickrank's emoji resolution is pinned before it changes; emoji state is ids only; the facade grows per port; RPS's usage key (today `component|fancylib`) is decided and pinned in B2.3; DMs keep "× DMs not supported."

Not done, as the review left to judgment: a post-commit hook for element effects (the rule "no irreversible effects in `update`" is enough until a port needs one).

## Fixes from the independent review of B1 (verdict: better)

- **Must:** an element press rendered its new message after storing the new stage, so a render that failed (a part with `,`/`|`, a custom_id over 100 characters) left the row a stage ahead of the buttons on screen and the element dead. The message is now rendered and checked against Discord's limits before the write, and sent after it; unit test (fails without the fix).
- Autocomplete is `(typed, ctx) => Choice[] | Promise<Choice[]>` with `{ name, value }`, word arguments take one (for `/autodelete remove`), and a failing one is reported and left unanswered.
- Framework text names that equal or word-prefix an old router name (either way) stop the bot at startup (checked on the first tick, after every old command registered). Docs paths were already refused twice by `addDocsPage`.
- `reply(…, { tone: "success" | "warning" })` reproduces `Info.success`/`Info.warn` on both surfaces.
- `Update`'s response after a new state is a reply or an error only (it is sent as a followup).
- Interactions read `channel.id ?? channel_id`; the "can't see this channel" answer counts `ok`, as before.
- The memory script is committed (`scripts/guildstate-memory.mjs`).
- Left for B2.3, as the review said: pressing an element from a legacy `GAME` route, plain channel messages (the old game commands post the board without a reply), a per-element error style. Also known: `element.create` inserts the row before rendering, so a render that throws there leaves an unused row, which retention removes after 90 days.

## Other choices made in B1

1. **`elements` has no `guild_id`/`created_at`**: nothing reads them yet. Add `guild_id` with the first feature that must delete its elements when the bot leaves a guild.
2. **Runner permissions come from `GuildState` with the member's roles on every surface**, not from the interaction's `member.permissions`: the old router checks guild-wide permissions for everything but Manage Messages, and the interaction's value is per channel. Same results as today; unknown guild state denies.
3. **`defer`'s continuation is called `later`, not `then`**: a Response with a `then` method is a thenable, and `await`ing one would call it.
4. **Element modals** are returned as `{ modal }` from `update` (not a `Response`), so the framework can give them the element's custom_id.
5. Kept small on purpose, each with its first user named in `plans/framework.md`: more argument kinds, fuzzy role matching, the context menu, `ctx.schedule`, collectors and events, emoji state.
6. `messageCreate` stays in index.ts (B3). index.ts asks the framework first: the longest match is taken over both registries, and a framework command with the same name wins.

## Behaviour kept and pinned

- `tests/unit/framework/args.test.ts` `KNOWN BUG: text "2 days 3 things" drops the 3` (argumentparser.ts: an unknown unit after a number consumes the number).
- `KNOWN BUG: slash suggestions for "1h 2" drop the "1h"` (libfancy's duration autocomplete suggests `2sec`, which replaces the whole value).
- Kept as today and covered by the framework's tests, not bugs but worth knowing: `dm` requirements answer "This command cannot be used in a PM" (as `dm_only` did); text replies without a marker start with `<@user>,  ` (two spaces, as `Info.result`); interactions in DMs answer `× DMs not supported.`; libfancy-style commands answer argument errors with `error in argument [m]: m` (review item #8, for B2.2 to pin or fix).
- Small deliberate difference: the text duration parser accepts `secs`, `mins`, `hrs` (libfancy's slash parser did; one table for both). Applies only once a text command with a duration is ported.

## Checks

- `npm test`: 512 tests pass on SQLite and on Postgres 16 (`TEST_PG_URL`, a local server), after merging `main` at `0cc06d3`.
- `npm run lint` (now including `tests/`), `npm run knip`, `npm run format:check`: clean. The wiring commit's report file wasn't prettier-formatted; the next commit formats it.
- Memory: `GuildState` with 3,000 guilds × 15 roles × 15 channels (a third with topics): 6.76 → 8.46 KB per guild (+25 %, budget +30 %; 8.34 before `mentionable` was added). Reproduce with `npm run build && node --expose-gc scripts/guildstate-memory.mjs` (heap growth after `gc()` while feeding GUILD_CREATE payloads); the baseline is the same script against `main` before B1.

## For B2

- `/autodelete` (B2.1): `text: false`; `errorStyle: "fancy"` gives `× Error:`; libfancy's permission wording differs from the old router's ("You need permission to MANAGE_GUILD or have <@&role>…", Manage Messages checked guild-wide): either pin and add a "fancy" wording to `requires.ts`, or change it on purpose. `ctx.guild.settings` has only the four methods the framework reads, so the port's `storage.ts` adds what it needs. The libfancy `/autodelete` registration must go in the same task (a name defined twice fails at startup).
- Ticket creation (B2.2): route `CREATETICKET`, `defer("private", …)`, `ctx.discord.send`; needs channel creation on the facade and durable timers (`ctx.schedule`).
- Games (B2.3): elements with `usageKey: "GAME"` (RPS: decide and pin, today `fancylib`), the `games` → `elements` migration with the same ids and a legacy `GAME` route mapping old button names, `create(ctx, state, { visibility: "private" })` for play-against-yourself. The old text commands post the board as a plain channel message, not a reply: needs a small response option. RPS's "You cannot change your selection" is `{ response: reply(…, { visibility: "private" }) }`.
