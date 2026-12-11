# Review of D3: strict lint rules and `noUncheckedIndexedAccess`

_2026-12-11. Independent review of `claude/cleanup-D3` at `3a8edfb8` (main merged at `d97f473f`; `origin/main` is now `d0d374f`, which differs only in `plans/cleanup.md`). Branch `claude/cleanup-D3-review`, based on it, adds only this file._

**Verdict: BETTER than main. No must-fix.** Three nits below; none changes what a user sees.

## 1. No user-facing change from the mechanical edits

**Method.** A `!` does nothing at runtime, and neither do `(e: unknown)` or type arguments. So I normalised every changed `src/` file on both sides: comments removed, non-null `!` removed, `: unknown` parameter annotations removed, whitespace removed. Then I read every file that still differed. That covers all of `src/bot/features`, `src/bot/framework` and `src/docs`, plus the root, edge, lib and transport files.

**Narrowing and early returns.** Each one returns or defaults only where the old code did the same, or where it would have thrown at the same spot:

- `args.ts` `firstAndRest`: index shift only (`[1]`/`[2]` → `[0]`/`[1]`). Every caller (channel, user, word, backtick, oneOf, emoji, number, messageLink) is updated consistently.
- `messageLink`: `MESSAGE_LINK_IDS` is `/g`. The new check (three ids, no fourth) is exactly the old `ids.length !== 3`.
- `role` (`only && found.length === 1`), `runtime.deleteMessages`, `slashLeaf` (`first === undefined ||`) and `elements.parseCustomId` (the extra `kind/id/stage === undefined` checks): each new condition is implied by the length check that was already there. `findTarget` and `findSlash` add `= ""` defaults that `split` never uses.
- `minesweeper` `groupNext`/`groupPrev`: the old `arr[y][w] < glimit` at the edge was `undefined < n`, which is false, giving `"||"`. The new code reaches `"||"` by the bound check. The output is the same for every x. `el` is `arr[y]`.
- `customCommands/lists` `quote = ""`, `welcome` `replaceAll`, `fwtest` `value !== undefined`, `sitegen` `slashParts` (`last` is read before the push in the same branch): same results.
- `parseDG` `lastArg()`: the same element as before. `return lastArg()` at the end is `state[0].args[0]`, because an argseparator at home throws.
- `dg.ts`:
    - `arg()` throws where `args[i].raw` threw a TypeError. Every caller is behind `confirm`.
    - Command, Emoji and Blockquote moved to constants, and Reaction calls `emojiCmd.discord` without `o`, which it never used.
    - **CmdSummary** now prints `- \`<cmd>\` — Error :(`where it printed`- never — Error :(`. That happens for a command with a docs path but no page. I checked it can't be reached: all 107 `{CmdSummary|…}` uses in the built registry resolve to a page.
- `db.ts`: `ownGet` on the knexfile, and `isPostgres()`, which reads the same field.
- `papersoccer`: `ownGet` on the emoji table. The keys are `papersoccer-<json>`, never a prototype name.
- `getURL<T>`, the `as` casts on knex rows, `Buffer#subarray` (`slice` on a Buffer was already a view), `substr` → `slice` (same arguments, non-negative start) and `metrics` `forEach`: no runtime difference.

**`!` invariants.** I checked the ones that depend on runtime data rather than fixed tables:

- `TimedEventsAt2.runBatch`: no await between the bound check and the index.
- `text.ts` `sent[0]!`: `splitAtNewlines` of a non-empty string gives at least one part.
- `panels/editor` `edit_mode` row: removing a button splices the row and leaves the mode.
- `legacy.ts` id: a set kind means the id slot exists.
- `rest-proxy` `params.interaction` on `CALLBACK_ROUTE`; `usage` `key!` (`rid` is `metric\0key`).
- The games' board indexes: within the bounds the loops build.
- `speedrun` `players[0]!`: the one borderline case, as the report says. It crashes exactly as before if the invariant breaks.

All are true or no worse than before. Since `!` is erased, none of them can change behaviour either way.

**Fake route params** (`RouteParams<T>`): types only. The cast in `route()` is sound because the regex captures exactly the template's keys.

**return-await:** with `error-handling-correctness-only` the rule found nothing, so the code didn't change.

## 2. `updateAutodelete`

- **The throw is reachable only after the bot has left the guild.** The row is deleted only by `deleteAllData`. That runs 10 minutes after GUILD_DELETE, and only once Discord's REST API confirms the bot is not in the guild (`guildDeletion.ts`).
    - The user-facing callers (`autodelete add` / `remove` via `storage.ts`) would reach the framework's error path. Its reply to a guild the bot isn't in fails anyway.
    - The other caller, `pause.ts`, runs on a message event in that guild, and those don't come once the bot is gone. Its throw path already cleans up (`forget(key)`).
    - On main the same race silently returned a rule id for a write that hit no row, so throwing is the better outcome.
- **"An async change is a type error" is correct.** I compiled a scratch file:
    - `async (f) => f.nextID` fails (`Promise<number>` is not assignable to `never`).
    - A change returning `2 | Promise<number>` fails.
    - A sync change still infers `R` (`Promise<number>`), and `addRule`'s union return type-checks.
    - One loophole: a change annotated to return `unknown` passes, because `NotPromise<unknown>` is `unknown`. That needs an explicit annotation, so it's not worth closing.
- The KNOWN BUG commit (`f1276fc`) came before the fix (`5157235`). The fix commit says why the test's expectation changed. Both follow the rules.

## 3. SlashCommandManager

- **Renames:** all of them are local to the file (`rawInteraction`, `originalFilled`, `autoDeferTimer`, `onInteraction`, `globalSlashCommands`, and the rest). Nothing outside the file referenced the old names, and the registration dump is identical (below).
- **The `enterSafeMode` removal leaves the bytes on the wire unchanged.** The old body was `JSON.parse(JSON.stringify(value, identity))`, and REST serialises it with `JSON.stringify` again. Stringifying a parsed copy gives the same string as stringifying the original: `toJSON`, undefined fields and key order all come out the same. `value` is not changed between the two posts, and `files` is passed as before.
- `interactionChannelId` (`channel?.id ?? channel_id`) replaces `i.channel_id` in `logCommand` and `answerUnknown`. It's the same id, and the framework path already read it that way.

## 4. Edge policy

- **GET /gateway/bot:** nothing outside `src/edge` calls it (no `gatewayBot`, `Routes.gatewayBot`, `api.gateway` or `/gateway/bot`).
    - Bot processes get the shard count from the edge's hello (`transport/edge-client.ts`).
    - The edge's own `fetchGatewayBot` and `WebSocketManager` use `new REST({ api: upstream })` with the token in `edge/gateway.ts`, not the policy proxy.
    - The edge scenario tests pass.
- **The member-PATCH refusal** is now in `tests/edge/policy.test.ts`'s refused list.
- **The fake's `PATCH /guilds/:g/members/:u` route is deleted.** No bot code sends it: there is no `editMember`, `guildMember(` or `members/@me` in `src/`.

## 5. `ShardHelper.ts` → `processStats.ts`

`953eb35` is a pure rename at 100% similarity. Its only other lines are the four import paths, which the commit needs to compile.

## 6. Lint config

- **Nothing is weaker than on main.**
    - Every rule that was `warn` is now `error`.
    - `ban-ts-comment`, `no-empty` and `no-require-imports` were `off` and are now on from the preset. `.cjs` files keep `no-require-imports` off.
    - `restrict-plus-operands` was off and is now on.
    - `no-unsafe-*` and `no-explicit-any` were off everywhere. They are now on except in `tests/` and `demo/`.
    - The only rules still off are `no-non-null-assertion`, `no-empty-function` and `require-await`, which main also had off, plus `strictTypeChecked` rules that main never had.
    - `restrict-template-expressions` keeps the options that `recommendedTypeChecked` had.
- **The rules left off have sound reasons**, each a comment in the config:
    - `no-unnecessary-condition`: defensive checks on untyped external data.
    - `no-misused-spread`: code-point splitting is the intended output.
    - `no-dynamic-delete`, `no-unsafe-enum-assignment`, and the style-only rules.
    - `no-non-null-assertion`: with the flag on, a `!` is the documented invariant.
- **CI fails on any warning.** `lint:eslint` runs with `--max-warnings 0`, CI runs `npm run lint:eslint`, and unused disable directives are errors.

## 7. Tests

- **Test edits are type-only, apart from three named changes.** I normalised the test files the same way as `src/`. Every scenario and unit-test change left is one of:
    - `[0]!` / `(...)[0]!` instead of destructuring;
    - `as [string, string][]`;
    - `heldResponses.hold(route)` instead of `set(route, promise)`;
    - the waitFor change below;
    - the renamed test name.

    No expected output changed, and no snapshot file changed.

- **error-reports waits for the right thing.** The line it waits for is the bot's stdout log of each error code. The DB row is written first, and stdout is a separate pipe chunk. The same assertion now runs inside `vi.waitFor`, so it can only pass once the log line has arrived.
- **HeldResponses:** `clear()` releases what's still held, and holding a route again releases the earlier hold. The new unit test covers both. `onHttp` awaits `wait(route)`, which the old `?.catch(() => {})` did for a promise that never rejects.

## 8. Checks run (at `3a8edfb8`)

| check                                        | result                                                                                                                                                                                                  |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test`, SQLite                           | 122 files passed; 1,182 passed, 1 skipped                                                                                                                                                               |
| `npm test`, Postgres 16 (`TEST_PG_URL`)      | 121 files passed + 1 skipped; 1,183 passed, 1 skipped                                                                                                                                                   |
| `npm run lint` (eslint + all four tsconfigs) | clean                                                                                                                                                                                                   |
| `npm run knip`, `npm run format:check`       | clean; advisory `knip --include exports,types`: 84 lines, the same count as main                                                                                                                        |
| `npm run website:build`                      | builds, link check OK (252 pages); `website/dist` is identical (`diff -r`) to a build of `origin/main` (`d0d374f`)                                                                                      |
| registration dump                            | `dump-registration.cjs` output is byte-identical between this branch and main (docs, help, element kinds, routes, slash forms and slash payloads in sync order); the registration snapshot is unchanged |

## Nits (not blocking)

1. **`src/Database.ts:200`: the doc comment is attached to the wrong declaration.** `NotPromise` was inserted between `/** One guild's settings: … */` and `class Database`. That comment now documents the type alias, and the class has none. To fix, move the type above the comment.
2. **A thrown `updateAutodelete` would write an `error_reports` row for a guild whose data was just deleted.** It only happens in the race in §2. The row holds ids only and is purged after 30 days. Worth one line in the data-deletion follow-up, next to the `_set` note the report already lists.
3. **CmdSummary's unreachable fallback text changed** (§1). That's fine; noted only so a future reviewer doesn't take it for a regression.

The report's open items are accurate:

- the owner choice on the Invalid Form Body retry;
- the `_set` deleted-row pattern;
- typing the fake Discord and the demo for `no-unsafe-*`;
- knip's exports check.
