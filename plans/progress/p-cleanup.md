# Cleanup (session 6): lint warnings, dead files, isSendable, proto-key lint rule, code generation flag

Scope: the "Follow-ups found during Phase 2" items in `plans/modernization.md` about code quality.
Behaviour is meant to stay the same. Each step was checked with the full suite (`npm test`),
`npm run typecheck`, `npx eslint --max-warnings 0 index.ts bot.ts src` and `npm run knip`
before it was pushed.

## 1. eslint warnings: 79 → 0, and warnings now fail CI

Commits `1087aee`, `7c6dacd`.

- The autofixable ones were fixed with `eslint --fix`: unnecessary type assertions, `prefer-const`,
  semicolons and brace style. The brace-style fix in `ip!stats` came out badly formatted, so that
  block was reindented by hand.
- The rest were fixed by hand:
    - removed unused imports and variables, and the unused `ApiHandler`/`ApiHolder` types;
    - `"verified" | unknown` → `string`, `0 | number` → `number`, `Snowflake | ""` → `Snowflake`
      (these are type-only changes);
    - `a && a()` → `a?.()`; `rxnRemove && x.on(…)` → `if`;
    - `responseWithNoPingsDefault` is now typed with `InteractionResponseType`, and the
      `interaction.type === 2` check uses the enum name;
    - the `production || true` dead `else` branches in `SlashCommandManager` (the per-guild
      dev command set) were removed. Commands were already always global.
- `ip!spoiler`: dropped the dead `msgt` truncation. It truncated a variable that was never used afterwards.
- `TimedEventsAt2`:
    - `try { … } finally { return … }` → `try { … } catch {} return …`. This is the same
      behaviour: the old `return` in `finally` swallowed the error.
    - The re-queued `updateNextEvent(snea)` now gets the same `.catch(reportError)` as the first
      call. Before, it was an unhandled rejection that only got logged.
- `no-unused-expressions` allows tagged templates now (`mb.description.tag\`…\`` is a builder call).
- Targeted disables, each with a reason:
    - `config.ts`: `configText = ""` drops the reference to the raw config text, which holds the token.
    - `shortenLink`: passes on whatever `fetch` threw.
- `--max-warnings 0` is set in `.github/workflows/test.yml` and in `npm run lint`.
  Plain `npx eslint …` still exits 0 on warnings, so check with `npm run lint` or the flag before pushing.

## 2. Unreachable files and knip

Commits `c0caa25`, `4d20426`.

- Deleted the six files that were in `knip.json`'s `ignore` list:
    - `src/commands/fun/tictactoe.ts`
    - `src/fancy/user/commands/command/add.ts`
    - `dev/reload_libfancy.ts`, `dev/restart.ts`
    - `src/fancy/user/commands/run.ts`
    - `src/fancy/user/permissions/get_permissions.ts`

    Checked first: nothing imports them, and the only `require`s were commented-out lines in
    `fancyuser.ts`, which are removed too. No code registers commands by scanning a directory
    (`DocsGen`'s `readdir` reads docs pages, and the misc test only greps `.docs("…")` paths).

- `src/migrate.ts` was reported as unused, but it is an entry point
  (`built/src/migrate.js`, run by `ExecStartPre` in `nix/module.nix`). Added to knip's `entry` list.
- Unused exports:
    - Un-exported whatever only its own file uses.
    - Deleted what that left fully unused: `refreshFancylib` (the hot-reload helper for the deleted
      `reload_libfancy` command, plus its router globals), `setEditInterval`'s re-export, `shownon`,
      `devMode`, `noArgs`, `boardFill`, `Board_OLD`, `MessageOptionsParameter`, and the six
      `*ArgType` aliases.
    - Kept exported on purpose, because other sessions may import them:
        - `shortenLink` (interaction fixes)
        - `purgeCompletedEvents` / `purgeOldErrorReports` / `PURGE_COMPLETED_AFTER_MS` / `EXPECTED_DISCORD_CODES` (retention, monitoring)
        - `slashFormOfTextCommand` / `slashPlainText` (docs)
        - `enterSafeMode`
- CI: `npm run knip` (files, dependencies, unlisted, unresolved, binaries) is now **blocking**.
  Export analysis stays a separate **advisory** step. It can't see through the
  `require("./x") as typeof import("./x")` lazy loads in `src/fancy`, so it reports used exports
  (`registerFancylib`, `app`, …) as unused.

## 3. `src/discordjs-compat.d.ts` → `isSendable()`

Commit `e9de633`.

`Info.channel` and `MessageLike.channel` are now typed `Discord.SendableChannels`, and the
places that build them narrow with `isSendable()`:

- the message handler returns early, because bots never get group-DM messages, the one channel
  type that isn't sendable;
- the two interaction paths reply "× This channel is not supported." for a non-sendable channel.
  This can't happen for guild interactions. An uncached channel passes through as before.

Most call sites then type-check with no change. The rest:

- the quickrank reaction handler narrows `msg.channel` once;
- the word-game reply uses the collector's channel (`msg.channel`).

The `.d.ts` file is deleted.

## 4. eslint rule against `obj[userKey]`

Commits `c923f1e`, `e5a259d`, `a625c4e`.

`eslint-rules/no-proto-key-lookup.mjs` (`local/no-proto-key-lookup`) is a type-aware rule.

**What it reports:** a computed read `obj[key]` where:

- `obj`'s type has a string index signature (a plain dictionary, not an array, tuple, `Map` or `any`);
- `key`'s type is `string` or a template literal.

Compound assignments (`+=`, `||=`) count as reads.

**What it doesn't report:**

- plain `=` writes and `delete`;
- objects declared with a `nullProto()` or `Object.create(null)` initializer (it follows the symbol, including through imports);
- keys that are `x.id`, `*_id` or `*Id` (Discord snowflakes);
- string-literal-union keys.

**Tested** by `tests/unit/eslint-proto-key.test.ts` against `tests/fixtures/proto-key-lookup.ts`.
The fixture covers each case. The test requires that exactly the lines marked `// flagged` are
reported, no more and no fewer.

It first found 139 sites. They were handled like this:

- **Real fixes:**
    - tictactoe's legal-move map → `Set` (41 sites);
    - `ignoreReactionsOnFrom` → `Set`;
    - `streplace`'s uid table → `Map`;
    - quickrank's `byRole`, and parseDiscordDG's `emoji`/`commands` tables → `nullProto()`.
- **One-line disables, each with a reason:**
    - quickrank `nameAlias`, which is null-prototype since Phase 2;
    - names Discord sends back (commands and options we registered);
    - single characters;
    - keys taken from `Object.keys` of the same object;
    - fixed tables in the docs generator (`src/docs/sitegen.ts`) and the edge policy (`src/edge/policy.ts`).
      These two files belong to the docs and transport sessions. Only comments were added there.

## 5. `--disallow-code-generation-from-strings`

Kept, on the shard processes.

- `src/shardmanager.ts` adds the flag to the shards' `execArgv`, next to `--disable-proto=delete`.
- `ip!eval` is not a problem: it is a joke that pattern-matches a few inputs and never evaluates
  anything. Kept as is.
- **One real user of code generation:** `ip!stats` used `shard.broadcastEval(fn)`, which
  turns the function into a string and `eval`s it in every shard. It now uses
  `fetchClientValues("shard.ids")` and `fetchClientValues("guilds.cache.size")`. These walk
  properties, with no eval, and give the same output. `ShardHelper` already used them.
- **Other dependencies:**
    - Scanned the runtime dependencies for `eval(` and `new Function(`. Only discord.js's
      `Client._eval` turned up, which serves `broadcastEval`; nothing calls it any more.
    - pg has none.
    - **better-sqlite3 does:** `rowFactory` uses `Function()`. It is the default _test_
      database only; production runs Postgres. So the harness passes the flag only when
      `TEST_PG_URL` is set, which is the CI `test-postgres` job.
- **Tested:**
    - The full suite on a local Postgres 16 with the flag: 333/333 passed, no `EvalError`.
    - The SQLite suite without the flag.
    - The sharded `ip!stats` path is not covered by the harness, which runs one unsharded
      process. Its correctness rests on discord.js's `_fetchProp` handler.
- **The flag is not on:**
    - the manager process (Nix `nodeFlags`). It doesn't need it, and it is the deploy session's area.
    - the edge process (transport session); it could take it too.

## Not done / notes

- No Nix changes. The shards get the flags from `src/shardmanager.ts`'s `execArgv`, the same way
  as `--disable-proto=delete`.
- No owner actions needed.
- Knip's export check stays advisory until `src/fancy` stops lazy-loading with `require()`.
  This may happen in the Phase 6 transport swap.
- **For other sessions:** check with `npm run lint` (or `--max-warnings 0`). New `obj[key]`
  reads on plain dictionaries need a Map, `ownGet()`, `nullProto()`, or a disable comment
  that gives the reason.
