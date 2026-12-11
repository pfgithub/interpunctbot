# B1: the command framework

_Branch `claude/cleanup-B1`. Builds `src/bot/framework/` from `plans/framework.md` section 2 and the B1 row of 3.1, wired next to the old router and libfancy. No feature is ported: those are B2._

## What changed

| commit                            | what                                                                                                                                                                                                                                                                                                                                |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GuildState: names, topics, bot id | `src/transport/guilds.ts` keeps guild names, role names, channel names and topics, and exposes `botUserId`, `guildName`, `role`, `roles`, `channel`. Unit test `tests/unit/guild-state.test.ts`.                                                                                                                                    |
| `elements` table + retention      | `migrations/20261211120000_elements.js`; `src/retention.ts` purges `elements` with `games` (90 days). Scenario test in `games-retention.test.ts`.                                                                                                                                                                                   |
| GuildState: role `mentionable`    | needed to word the manage-bot error exactly as `messages.role()` does.                                                                                                                                                                                                                                                              |
| the framework                     | `src/bot/framework/*` (not wired yet) + `tests/unit/framework/*` (53 tests).                                                                                                                                                                                                                                                        |
| wiring + test feature             | `runtime.ts` (real dependencies, docs registration), `src/bot/features/` (feature list + the test-only `fwtest`), small hooks in `SlashCommandManager.ts` (dispatch + slash sync merge) and `index.ts` (text lookup), `tests/scenarios/framework.test.ts` (14 tests), two helpers in the fake Discord (select menus, autocomplete). |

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
- **Persistent elements are stored**, not in memory (libfancy) and not by grid position: custom_id `E|kind|id|stage|msg`, a stage compare-and-set on every update (`UPDATE … WHERE id = ? AND stage = ?`), so a double click or two processes can't both apply; a per-element lock as the fast path; buttons survive restarts (scenario test). Modals and selects opened by an element come back to `update` as element messages, so there is no `textinput_handlers` map.
- **Errors**: `fail()`/`UserError` for expected ones; anything else is reported with `reportError` (source `cmd:<name>` / `el:<kind>` / `route:<prefix>`, the error code shown to the user) and answered with today's internal-error text. No `ilt`, no empty catches.
- **Testable**: handlers get a `Ctx` interface; `testCtx()` gives a fake. The framework's own unit tests run without a bot.

## Deviations from plans/framework.md (decided here; say if wrong)

1. **No up-front copy of `games` into `elements`** (sent to the orchestrator early). The plan's B1 migration would copy every `games` row with the same id, but the old game code keeps writing `games` until each game is ported, so the copy goes stale and the two tables' new ids collide. Instead `elements` ids start at 2^31 (above anything `games`, an int4 serial, can hold), and **B2.3/G2's legacy `GAME|id|…` route should copy a `games` row into `elements` under the same id on its first click** (inside the element lock, then delete it from `games`). Untouched games age out by retention, so `games` can still go in D1.
2. **`elements` has no `guild_id`/`created_at`**: nothing reads them yet. Add `guild_id` with the first feature that must delete its elements when the bot leaves a guild.
3. **Runner permissions come from `GuildState` with the member's roles on every surface**, not from the interaction's `member.permissions`: the old router checks guild-wide permissions for everything but Manage Messages, and the interaction's value is per channel. Same results as today; unknown guild state denies.
4. **`defer`'s continuation is called `later`, not `then`**: a Response with a `then` method is a thenable, and `await`ing one would call it.
5. **Element modals** are returned as `{ modal }` from `update` (not a `Response`), so the framework can give them the element's custom_id.
6. Kept small on purpose, each with its first user named: no `member`, `roles`, `emoji`, `integer`, `number`, `enum`, `backtick`, `message`, `attachment` arguments (Stage C ports add them); no fuzzy role matching (the role argument matches ids and exact names; fuse.js is being removed by A4, so a port that needs fuzzy matching adds it with A4's replacement); no message context menu (G9), no `ctx.schedule`/`timedEvents` (B2.4: ticket autoclose), no `followUp` on ctx, no reaction/collector events (B3), no emoji state in GuildState (no argument uses it yet), no `installableByUser` flag. Role colors aren't stored (nothing shows them).
7. `messageCreate` stays in index.ts (B3). index.ts asks the framework first: the longest match is taken over both registries, and a framework command with the same name wins.

## Behaviour kept and pinned

- `tests/unit/framework/args.test.ts` `KNOWN BUG: text "2 days 3 things" drops the 3` (argumentparser.ts: an unknown unit after a number consumes the number).
- `KNOWN BUG: slash suggestions for "1h 2" drop the "1h"` (libfancy's duration autocomplete suggests `2sec`, which replaces the whole value).
- Kept as today and covered by the framework's tests, not bugs but worth knowing: `dm` requirements answer "This command cannot be used in a PM" (as `dm_only` did); text replies without a marker start with `<@user>,  ` (two spaces, as `Info.result`); interactions in DMs answer `× DMs not supported.`; libfancy-style commands answer argument errors with `error in argument [m]: m` (review item #8, for B2.2 to pin or fix).
- Small deliberate difference: the text duration parser accepts `secs`, `mins`, `hrs` (libfancy's slash parser did; one table for both). Applies only once a text command with a duration is ported.

## Checks

- `npm test`: 454 tests in 49 files pass on SQLite and on Postgres 16 (`TEST_PG_URL`, a local server), after merging `main` at `0e3c3f4`.
- `npm run lint` (now including `tests/`), `npm run knip`, `npm run format:check`: clean. The wiring commit's report file wasn't prettier-formatted; the next commit formats it.
- Memory: `GuildState` with 3,000 guilds × 15 roles × 15 channels (a third with topics): 6.76 → 8.34 KB per guild (+23 %, budget +30 %). Measured with a script feeding GUILD_CREATE payloads to the old and new `guilds.ts` (heap after `gc()`).

## For B2

- RPS (B2.1): an `element` with `encode`/`decode` of the choice; "You cannot change your selection" is `{ response: reply(…, { visibility: "private" }) }`. libfancy's custom_ids keep answering "Component has expired." from the old code.
- `autodelete add channel` (B2.2): `errorStyle: "fancy"` gives `× Error:`; libfancy's permission wording differs from the old router's ("You need permission to MANAGE_GUILD or have <@&role>…", Manage Messages checked guild-wide): either pin and add a "fancy" wording to `requires.ts`, or change it on purpose. The slash group `/autodelete` merges with the libfancy one (`mergeSlashCommand`); `ctx.guild.settings` has only the four methods the framework reads, so the port's `storage.ts` adds what it needs.
- Tic tac toe (B2.3): `usageKey: "GAME"`, the legacy route described above, `create(ctx, state, { visibility: "private" })` for play-against-yourself. The old text command posts the board as a plain channel message, not a reply: needs a small response option.
- Ticket creation (B2.4): route `CREATETICKET`, `defer("private", …)`, `ctx.discord.send`; needs channel creation on the facade and durable timers (`ctx.schedule`).
