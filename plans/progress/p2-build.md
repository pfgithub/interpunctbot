# Phase 2d + 2a.4 — build modernization & dependencies (branch `claude/p2-build`)

Status: **done**. Full suite 263/263 green, 3 consecutive runs after a clean
`npm ci`; `npm run typecheck`, eslint (0 errors) and `npm audit --audit-level=high`
(0 vulnerabilities) all pass.

## Commits (in order)

1. **Yarn 3 → npm** (pushed first, for the Nix branch). `package-lock.json`
   reproduces exactly the versions `yarn.lock` resolved (only
   platform-specific optional binaries differ). Every entry has `resolved` +
   `integrity` (needed by `fetchNpmDeps`/`buildNpmPackage`). Removed `.yarn/`
   (66 MB cache), `.yarnrc*`, `yarn.lock`, `yarn-error.log`, `.gitattributes`
   (yarn-only), the `packageManager` field. README / `tests/README.md` / CI use npm.
   **Dockerfile, docker-compose.yml, `.dockeringore` deleted**: Node 16.9, three
   conflicting `CMD`s, migrations at build time; the deploy target is NixOS.
2. **Node 24 + TypeScript 5.9**: `.nvmrc` = 24, `engines.node >= 24`,
   `@types/node` 24, CI reads `.nvmrc`. `tests/tsconfig.json` type-checks the
   tests; `npm run typecheck` = bot + tests + tools. Removed `ts-node`, `nyc`,
   `mocha`, `@istanbuljs/nyc-config-typescript`, `source-map-support`,
   `static-server`, `.nycrc.json`, `.DS_Store`. `npm run docs` now builds and runs
   `node built --gen-docs` (was ts-node; verified it generates `docs/`).
3. **knex 0.20 → 3.3, pg 8.23, global fetch, js-yaml 4, no html-minifier**;
   removed `bookshelf`, `async-request`, `@types/request`, `node-fetch`,
   `html-minifier`.
4. **Dead code deleted** (every file in the plan's list, grep-verified unimported,
   plus `helpers.getTwoPlayers`); `assets/assetmanager.ts` →
   `tools/assetmanager/` with its own no-emit tsconfig; the bot's tsconfig no
   longer includes `assets/`, so nothing from it lands in `built/`.
5. **discord.js 14.11 → 14.28.1**, `discord-api-types` 0.38.62 (single copy),
   **sqlite3 → better-sqlite3 13**, eslint 7 → 10 (flat config), prettier 1 → 3,
   `npm audit` + lint in CI, test-harness fidelity fixes.
6. knip (advisory CI step), `main` → `built/index.js`, this report.

## Things other branches must know when merging

- **Test harness changed** (`tests/harness/fake-discord.ts`, `bot.ts`). All are
  "behave like real Discord" fixes needed by discord.js 14.28:
    - MESSAGE_CREATE gateway events carry `channel_type` (discord.js needs it for
      uncached DM channels — DMs silently stopped working in tests without it);
    - roles carry `colors: { primary_color, … }` (`displayHexColor` throws without it);
    - `%40original` / `%40me` in paths are accepted (@discordjs/rest 2 encodes `@`);
    - gateway echoes of REST actions (`dispatchSoon`) are flushed before any later
      dispatch, so the event stream stays in creation order. Without this,
      discord.js 14.28 regresses `channel.lastMessageId` to the bot's own message
      and `Info.shouldAlert()` changes;
    - `startBot` waits for `Slash commands up to date!` after `Ready`;
    - `redact()` normalizes `embed/avatars/N.png` (default avatar of `#0` users is
      now `(id >> 22) % 6`, i.e. random per run).
    - New `TEST_PG_URL=postgres://… npm test` runs the suite on Postgres (see below).
- **Test changes**: intents snapshot now lists the current names
  (`GuildModeration`, `GuildExpressions`) — same bits; ticket `setTopic` no
  longer re-sends the unchanged name; `/spoiler` "KNOWN BUG: a file the upload
  library can't sniff" is **flipped** — @discordjs/rest 2 fixed it (the bug-fix
  branch listed `/spoiler` generic error in 2c: this part is resolved by the
  upgrade; check whether anything is left for it).
- `src/discordjs-compat.d.ts`: discord.js 14.16 removed `send()`/`sendTyping()`
  from `PartialGroupDMChannel`, i.e. from the `TextBasedChannel` union. I restored
  the old typing with a module augmentation instead of editing ~30 call sites in
  files other branches are editing. Runtime unchanged (bots never get group-DM
  messages). Follow-up: `channel.isSendable()` at call sites, then delete the file.
- Knex 3: `insert().returning("id")` now yields `[{ id }]`, fixed in
  `tictactoe.ts` (the two `createGame`s). If another branch adds a
  `.returning()`, destructure the row. `import { knex, Knex } from "knex"`; the
  query-builder type is `Knex.QueryBuilder`.
- `config/knexfile.example.json` and the harness use client **`better-sqlite3`**.
  A dev's existing `config/knexfile.json` with `"client": "sqlite3"` must be
  changed (the `sqlite3` package is gone). Production (`pg`) is unaffected.
- `.npmrc` (legacy-peer-deps) existed only in commit 1 and is gone.
- npm 11 `allowScripts` in package.json: `better-sqlite3` is **denied** — it
  ships prebuilt binaries (`prebuilds/linux-x64.node` etc., glibc + musl) and the
  install script would only compile from source. **Nix branch**: the prebuilt
  is a generic glibc binary (untested on NixOS; may need libstdc++ via
  autoPatchelf), or `buildNpmPackage` can rebuild it from source
  (`npm rebuild better-sqlite3`, needs python3 + a C++ toolchain). Only dev and
  tests use SQLite, so the production package could also drop it.
- eslint: flat config `eslint.config.mjs`; rules that are new since
  eslint 7 / typescript-eslint 4 are set to warn (68 warnings, 0 errors).
  Prettier 3 is configured (tabs, double quotes, as before) but **nothing was
  reformatted**; `.prettierignore` explains.

## Behaviour changes (all minimal, called out)

- **randomword**: the collector's handlers are now registered before
  `await sendTyping()`. A guess arriving while that request was in flight was
  dropped (pre-existing race; discord.js 14.28's REST latency made the test hit
  it every time).
- **Ticket HTML logs and generated docs are no longer minified**
  (html-minifier: ReDoS CVE-2022-37620). Ticket-log snapshots were unchanged.
- **/spoiler** with an unsniffable file succeeds instead of a generic error
  (library fix).
- `fetch`: Node's global fetch replaces node-fetch 2 (pastebin lists, inspirobot,
  speedrun.com, opentdb, bot-list stats, spoiler download). Same API for the
  calls we make; differences only in edge cases (e.g. redirects/compression handled
  by undici).

## Postgres verification (knex 3)

Tests use SQLite, production Postgres, so I ran the whole suite against a local
Postgres 16 with `TEST_PG_URL`, on the old (knex 0.20) and new (knex 3) code,
sequentially:

- knex 0.20: 19 failures; knex 3: 11 (all a subset of the 0.20 ones, before the
  discord.js upgrade); final state: 11–13, flaky.
- Deterministic ones are test-side dialect assumptions: tests `JSON.parse` a `json`
  column that `pg` returns already parsed (9), `completed` is `false` not `0` (1).
- The flaky ones (both versions) are around first-time guild settings-row creation
  (`Database.getOrLoadData` / `_set` — the area of the pinned "/set prefix lost"
  KNOWN BUG, owned by the bug-fix branch): e.g. a reply shows the
  `@inter·punct` prefix instead of `ip!`, or a command times out. Worth a look
  when that bug is fixed; a CI job with a Postgres service would keep this honest
  once the tests are dialect-agnostic.
- Snowflakes: ids are stored as `string` columns; the `bigInteger` columns
  (`timed_events_at2.for_guild`, `errors.guild`) come back as strings from `pg`
  (no precision loss in production). On **SQLite** they come back as JS numbers
  and lose precision — pre-existing, unchanged by this branch (both sqlite3 and
  better-sqlite3 do this; better-sqlite3's `safeIntegers` would return `BigInt`,
  a separate change).
- knex 3 ships with the Nix deploy on Postgres 16/17.

## Left for the owner / later

- TypeScript: npm `latest` is now **7.0** (the native port). I stayed on 5.9 as
  asked; typescript-eslint 8 supports `<6.1`. Revisit when tooling supports 7.
- knip finds 6 more unreachable files not on the plan's list (their registrations
  in `src/fancy/fancyuser.ts` are commented out): `src/commands/fun/tictactoe.ts`,
  `src/fancy/user/commands/command/add.ts`, `…/dev/reload_libfancy.ts`,
  `…/dev/restart.ts`, `…/run.ts`, `src/fancy/user/permissions/get_permissions.ts`.
  Ignored in `knip.json` for now; delete if they're not coming back. knip runs in
  CI as an advisory step (`continue-on-error`).
- `cleanLogs()` in `shardmanager.ts` (plan 2d) not removed: it touches log paths
  and the Nix/logging work is in other branches.
- History rewrite to drop `.yarn/cache` from `.git` (plan "Repo cleanup") not done
  (needs a force-push; owner's call).
- `src/discordjs-compat.d.ts` follow-up (see above); eslint warnings.
- `moment`/`moment-duration-format` kept as allowed.

## Merge of main (p2-security, 5b50f9c)

Merged `origin/main` into this branch (no rebase). Conflicts resolved:
`quote.ts` (kept `isPrototypeKey`, dropped node-fetch), `fun.ts`
(kept main's removal of `console.log(res)`), `helpers.ts` (`getTwoPlayers`
stays deleted, with its new `pingUsers` import), `report_error.ts` (now
identical to main), harness `queryDb` (uses `knexConfig`, so better-sqlite3 /
`TEST_PG_URL`). 270/270 green, 3 runs; lint 0 errors; knip, audit clean.
Not done (optional): `report_error.ts` upsert via `onConflict().merge()`, and
`safekeys.ts` → `Object.hasOwn` (needs tsconfig `lib` raised from es2019; I left
`lib`/`target` as they were to keep the emitted output unchanged).
