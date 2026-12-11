# D3: strict lint rules and `noUncheckedIndexedAccess`

Branch `claude/cleanup-D3`, from `main` at `2b5fe1a`, with `origin/main` merged at `d97f473f` (DOC2, DOC3).

## 1. `noUncheckedIndexedAccess`

It is on in every tsconfig. The bot's `tsconfig.json` sets it, and the tests', the demo's and `tools/coverage-report`'s extend it.

**How the fixes went in.** The flag can't be turned on until every error is fixed, so the fixes landed first, one commit per folder:

- `src/edge` + `src/lib` + `src/transport` + the root `src` files
- `src/bot/framework`
- `src/bot/features`, in 3 commits
- `src/docs`
- `tests/harness`, `tests/unit`, `tests/scenarios` (in 3 commits), `tests/edge`, `tests/fixtures`
- `demo`, `tools`

The flag-on commit (`a7b6f4a`) comes last. Until then, `no-unnecessary-type-assertion` was off for one commit range (`ba82cde`..`a7b6f4a`): every `!` the fixes add counts as "unnecessary" until the flag is on. The flag-on commit turns that rule back on.

About 300 errors in the bot and about 400 in tests/demo/tools. What the fixes look like:

- **Narrowing where it reads naturally:**
    - `for…of` instead of index loops.
    - Destructuring plus `=== undefined` checks, e.g. elements' custom_id parts and the message-link ids.
    - `Object.entries` instead of `Object.keys` plus an index.
- **Helpers where one pattern repeats:**
    - `firstAndRest` (`framework/args.ts`) returns a two-group pattern's match as typed `[first, rest]`. It is used by ID_FIRST, WORD, emoji and backticks.
    - `arg(args, i)` in `docs/dg.ts` throws on a missing argument. `confirm` has already checked the counts; an unconfirmed page threw a TypeError at the same spot before.
    - `lastArg()`/`top()` in `parseDG.ts`.
    - The fake's typed route params: `RouteParams<T>` reads the `:name` segments of the template.
- **`!` where an invariant makes it safe, with a short comment:** split's first part, non-optional regex groups, an index inside loop or board bounds, fixed tables, bot-made custom_ids, one bucket per bound, and so on. In tests, `!` is used without comments where a missing value fails the test anyway.
- **dg.ts's `commands.X.discord!` are gone** (D1 follow-up):
    - Command, Emoji and Blockquote, which other commands call, are typed constants.
    - CmdSummary renders the usage line itself, instead of calling UsageSummary with a made-up `{ safe: "never" }` argument. That text could only show for a framework command without a docs page, and every one has a page.

**Bugs:** none of the indexes was a reachable crash.

- The features pass marked no spot where today's code could crash on user input or stored data. One borderline case: `speedrun/commands.ts` `run.players[0]!` assumes speedrun.com returns at least one player per run. Without one it crashes exactly as it did before.
- The demo has two `!` that would pass `undefined` along if their assumption broke: `state.users[0]!` and `sideAt(i)`.

## 2. Lint

`npm run lint:eslint` already ran with `--max-warnings 0`, and CI runs that script, so a warning fails CI. No rule is set to `warn` any more, and unused `eslint-disable` directives are errors (`reportUnusedDisableDirectives: "error"`).

The base is now **`strictTypeChecked`** (it was `recommendedTypeChecked`).

**Turned on as errors:**

| rule                                                                                                                                                                                                                                                                          | what it took                                                                                                                                                                                                                                                                                                                                                                                                         |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| every former `warn` (no-unused-vars, no-shadow, eqeqeq, no-floating-promises, local/no-proto-key-lookup, no-unnecessary-type-assertion, no-redundant-type-constituents, no-unused-expressions, no-unsafe-enum-comparison, prefer-promise-reject-errors, and the core-JS ones) | nothing (they had no hits)                                                                                                                                                                                                                                                                                                                                                                                           |
| ban-ts-comment, no-empty, no-require-imports (`.ts`)                                                                                                                                                                                                                          | nothing. Three stale disable directives were removed.                                                                                                                                                                                                                                                                                                                                                                |
| return-await, `error-handling-correctness-only`                                                                                                                                                                                                                               | nothing. It reports only a `return promise` inside try/catch, which skips the catch.                                                                                                                                                                                                                                                                                                                                 |
| restrict-plus-operands, restrict-template-expressions                                                                                                                                                                                                                         | two `String()`s. Both keep the recommended options, which allow numbers.                                                                                                                                                                                                                                                                                                                                             |
| no-deprecated                                                                                                                                                                                                                                                                 | <ul><li>`Buffer#slice` → `subarray`, `substr` → `slice`.</li><li>`interactionChannelId()` reads `channel.id`, falling back to the deprecated `channel_id`.</li><li>The fake checks `ManageGuildExpressions` (the same bit as before).</li><li>Three uses are kept, each with a reason: `default_permission` in the registration diff, the fake's `Response#formData`, the coverage tool's `parseAstAsync`.</li></ul> |
| use-unknown-in-catch-callback-variable                                                                                                                                                                                                                                        | every `.catch((e: unknown) => …)`                                                                                                                                                                                                                                                                                                                                                                                    |
| no-unsafe-assignment/-member-access/-call/-return/-argument, no-explicit-any, **for the bot and tools**                                                                                                                                                                       | <ul><li>`JSON.parse` results and knex rows are asserted to their row types where they're read.</li><li>`getURL<T>` returns the type it's given.</li><li>`isPostgres(knex)` (`db.ts`) is the one place that reads knex's client name.</li><li>Empty Maps and arrays get their type arguments.</li><li>The knexfile entry and the paper soccer emoji are read with `ownGet`.</li></ul>                                 |
| the rest of strictTypeChecked with no hits                                                                                                                                                                                                                                    | free. One `no-unsafe-class-instance-assignment` is kept with a reason: testCtx's stand-in ElementStore, which throws on use.                                                                                                                                                                                                                                                                                         |

**Left off, each with a one-line reason in the config:**

- **no-non-null-assertion:** with the flag on, a `!` marks an invariant and its comment says why. Banning `!` would only move that comment into a disable directive.
- **no-empty-function:** the no-op callbacks are deliberate.
- **require-await:** async functions without an `await` implement async interfaces.
- **no-unsafe-\* and no-explicit-any in `tests/` and `demo/`:** about 2,000 hits. They come from the fake Discord's REST bodies, the payloads tests read back, and the demo's flow steps (`step as Record<string, any>`). Typing those is a task of its own; see "Left over".
- **no-unnecessary-condition** (55 hits): defensive checks on data from Discord, the database and other processes (whose types can be wrong), plus exhaustive else-ifs. Removing them would trust those types; there's no dead code to gain.
- **no-unsafe-enum-assignment:** Discord's numbers go into discord-api-types' enum fields.
- **no-dynamic-delete:** stored settings are JSON objects edited by key.
- **no-misused-spread:** `[...text]` splits into code points on purpose (text toys, boards). Splitting by grapheme would change the output.
- **Style only:** no-confusing-void-expression, no-unnecessary-type-parameters/-conversion/-template-expression/-type-arguments, no-meaningless-void-operator.
- `prefer-regexp-exec` and `no-var-requires` are gone from the config; neither is in the current sets.

## 3. Follow-ups

| from                                                                | what                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| review-D2 7: dead discord.js references                             | <ul><li>`no-network.cjs` patches the bot's undici only.</li><li>The test name and the fake's comment no longer mention discord.js.</li><li>The fake's `PATCH /guilds/:g/members/:u` route is deleted: it served discord.js's role manager, and nothing sends it now.</li><li>`plans/framework.md` §2.10 says D1/D2 are done. The §1 inventory describes the old code and is left as it was.</li></ul>                                                            |
| review-D2 7: edge allows GET /gateway/bot for bots                  | The rule is removed and there's a test that it's refused. The edge reads `/gateway/bot` with its own client, so nothing else is affected (edge scenario tests pass).                                                                                                                                                                                                                                                                                             |
| review D1: no test that the edge refuses a member PATCH             | Added to the policy test.                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| review F2: clearing `heldResponses` doesn't release a held response | `heldResponses` is now a small class. `hold(route)` returns the release function, `wait(route)` waits, `clear()` releases everything still held, and holding a route again releases the previous hold. Unit tests added.                                                                                                                                                                                                                                         |
| review G1: `updateAutodelete` accepts an async change; deleted row  | <ul><li>**Bug, pinned then fixed:** `f1276fc` is the KNOWN BUG test, `5157235` the fix. If the guild's row was deleted after this instance loaded it (the bot left, and data deletion ran), the change was applied to the defaults, the UPDATE hit no row, and the caller got a rule id as if it were stored. Now it throws and writes nothing.</li><li>`change` is typed `NotPromise<R>`, so an async change is a compile error. A type test pins it.</li></ul> |
| D1: SlashCommandManager snake_case, `enterSafeMode`, `client.user!` | <ul><li>Names are camelCase.</li><li>`enterSafeMode` was a JSON round-trip with an identity replacer, so the same bytes were sent again; the retry now posts the body as is. The retry itself stays, because the handler gets its error from it. **Owner choice:** drop the retry, and pass on the first error instead.</li><li>`client.user!` was already gone.</li></ul>                                                                                       |
| D1: dg.ts `discord!`, the `safe: "never"` callers, the two HelpData | <ul><li>`discord!` and `safe: "never"`: see §1.</li><li>`framework/docs.ts` uses `registry.ts`'s HelpData.</li><li>dg's `assert` argument checks stay: `confirm` is a validator, and assert reads fine there.</li></ul>                                                                                                                                                                                                                                          |
| D1: knip's exports check folder by folder                           | Not done: it's a new check rather than a strictness ratchet of the lint, and its advisory list mixes in the framework index's re-exports. It's still a candidate for D4 or its own task.                                                                                                                                                                                                                                                                         |
| D2: `activity.ts` commented-out code                                | Removed; the request body is unchanged.                                                                                                                                                                                                                                                                                                                                                                                                                          |
| D2: `ShardHelper.ts` name                                           | Moved to `src/processStats.ts` in a move-only commit (the importers follow the path).                                                                                                                                                                                                                                                                                                                                                                            |
| D2: errorChannel from any process                                   | Not done: it's a behaviour change, as D2 said, so it needs its own task.                                                                                                                                                                                                                                                                                                                                                                                         |
| D2: `WAIT_GUILD_MS`, comments comparing to discord.js               | No change: the first was a note only, and the comments are accurate.                                                                                                                                                                                                                                                                                                                                                                                             |

## Other changes

- `tests/scenarios/error-reports.test.ts` waits for the log lines that hold the error codes. Under load, a full run once saw the report's row before the bot's stdout chunk arrived. The assertion is the same, now inside `vi.waitFor`.
- `src/edge/policy.ts`, `tests/harness/*` and `plans/framework.md` belong to no other running task. The changes there are the follow-ups above.

## Left over

- **Typing the fake Discord's REST bodies and the demo's flow steps**, so that `no-unsafe-*`/`no-explicit-any` can come on in `tests/` and `demo/` (about 2,000 hits, mostly `fake-discord.ts` and a few big scenario files).
- **`Database._set` has the deleted-row pattern too.** Its second `update()` after `getOrLoadData()` can also hit no row when the instance has the row cached. When the row isn't cached, the reload re-inserts the guild's row: settings written by a command in a guild the bot has just left would come back. Not pinned: it needs a race between a settings write and data deletion. It belongs to the data deletion follow-up (D4 / privacy).
- **Owner choices:** whether to drop the Invalid Form Body retry; the errorChannel change (D2).

## Checks (head of the branch)

- `npm test`:
    - SQLite: 122 files, 1,182 passed, 1 skipped.
    - Postgres 16 (`TEST_PG_URL`, as in CI; CI runs 17): 121 files + 1 skipped, 1,183 passed, 1 skipped.
- `npm run lint`, `npm run knip`, `npm run format:check`: clean.
- `npm run website:build`: builds, link check OK (252 pages). `website/dist` is identical (`diff -r`) to the build of `origin/main` at `d97f473f`.
- Every commit passes typecheck, lint, knip and format. The full suite ran:
    - at the flag-on commit;
    - at the `no-unsafe` commit;
    - after the merge (one flaky failure, fixed in `05c570a`);
    - at the head.

    Between those, I ran the scenario and unit files for what each commit touched.
