# R1: repository basics

_2026-12-11. Audit of every tracked file outside `src/` and `tests/`, then fixes._

Each finding: **file**: problem → **fix** (done in R1), **keep** (why), or **D4** (left for the final review).

## Audit

### Root files

- **`package.json`**: named `votebot`, no `private`, no description, repository or homepage → **fix**: `interpunctbot`, `"private": true`, description, repository, homepage, bugs (and `package-lock.json`'s copy of the name).
- **`package.json` `version`**: `1.0.0`, never bumped, and `nix/package.nix` / `nix/website.nix` repeat it by hand → **fix**: policy written down (the bot isn't released or published; a deploy is identified by its commit, `current-rev` and `interpunct_build_info`; the version stays `1.0.0`), and the Nix packages read it from `package.json`.
- **`package.json` `main`** (`built/index.js`): no package imports the app, but knip resolves the root entry (`index.ts`) through it → **keep**.
- **`package.json` scripts**: `run-built` and `test-watch`/`build-watch` don't say what they do or follow the `a:b` naming the others use; `run-built` needs a separate build first → **fix**: `dev` (builds, then `scripts/dev.sh`), `test:watch`, `build:watch`; every script listed in the README.
- **`package.json` scripts `docs:examples`, `coverage`**: inline `VAR=value` is POSIX-shell only → **keep**: there's no easy cross-platform form (vitest has no `--env`; the alternatives are a wrapper script or a test change in `tests/`, which port sessions are editing), and development is Linux/macOS/WSL anyway (`scripts/dev.sh` is bash, deploys are Nix; the owner ruled out native Windows for X1). Said in the README.
- **`package.json` `engines`** (`>=24`), **`.nvmrc`** (`24`), `flake.nix` dev shell (`nodejs_24`), `nix/package.nix` (`nodejs_24`), CI (`node-version-file: .nvmrc`), dependabot (no `@types/node` majors) → **keep**: they agree.
- **`package.json` `allowScripts`**: `better-sqlite3: false` → **keep** (`nix/package.nix` compiles it itself; documented there).
- **`tsconfig.json`**: `target: es2020`, `lib: ["es2019"]` for a Node 24 app (the lib even lags the target) → **fix**: `es2024` for both, with `useDefineForClassFields: false` so class fields keep their emitted semantics (see "tsconfig" below).
- **`tsconfig.json` `module: commonjs`** → **keep**, see "ESM" below.
- **`tests/tsconfig.json`**: overrides `target es2022`/`lib es2023`, older than the root after the change → **fix**: inherits the root's.
- **`.gitignore`**: `config.json` and `knexfile.json` are unanchored (they ignore the real files only because they match `config/config.json` by basename); `logs`, `.restarting_interaction` and `secret.json` are files nothing writes or reads any more; `coverage` unanchored (A1 follow-up); `assets/*/inter/`, `res/`, `Makefile`, `assets/token` belong to the asset tool (deleted below); `heartbeat/` (written by `bot.ts` into the cwd in development) missing → **fix**.
- **`.prettierignore`**: `/docs` (no such folder); `assets/` (no text files left after the tool goes) → **fix**. `package-lock.json`, `words.json`, generated website folders, `plans/roc-samples/`, snapshots → **keep**.
- **`eslint.config.mjs`**: ignores `docs/**` (gone); project list names `tools/assetmanager/tsconfig.json` (deleted below) → **fix**. The rule set itself (the `warn`s, the `any` rules off) → **D3** (strict lint ratchet, already queued).
- **`package.json` `lint:eslint`**: lints `index.ts bot.ts src tests tools` but not `messages.ts` (root file, part of the bot) → **fix**: added; it already passes with 0 warnings.
- **`knip.json`**: entry `tools/assetmanager/assetmanager.ts` (deleted below) → **fix**. The rest matches the tree → **keep**.
- **`vitest.config.mts`** → **keep** (current, commented).
- **`.prettierrc.json`** → **keep**.
- **`.git-blame-ignore-revs`** → **keep** (the formatting commits; README now says how to use it).
- **`LICENSE`**: MIT, "Copyright (c) 2024 pfg"; the project dates from 2018 (first migration) and `nix/package.nix` says MIT too → **keep**: names agree; whether the year should be a range is the owner's call (copyright notice), raised in the summary, not changed.
- **`README.md`**: `npm run run-built`/`build-watch` (renamed), no list of scripts, `tools/assetmanager/` row (deleted) → **fix**. A developer README otherwise current → **keep**.
- **`CLAUDE.md`** → **keep** (no renamed script appears in it).
- **`index.ts`, `bot.ts`, `messages.ts`, `words.json`** at the root → **D4** (moved under `src/` there; not in R1 by rule).
- **`flake.nix`, `flake.lock`**: description and inputs current; `devShells` gives Node 24 → **keep**.

### `config/`

- **`config.example.json`**: placeholder sentences as values (A5 follow-up, already in `plans/cleanup.md`) → **D4** (it's read by `src/config.ts`; fixing the example belongs with a config change).
- **`knexfile.example.json`** (SQLite `data.db` in the cwd) → **keep**.
- **`emojis/papersoccer.json`**: the paper-soccer emoji ids the bot reads → **keep** (`nix/package.nix` ships it).

### `scripts/`

- **`dev.sh`**: the development runner (edge + one bot process) → **keep**; now `npm run dev`.
- **`guildstate-memory.mjs`**: the GuildState memory measurement cited in `plans/framework.md` (budget per guild) → **keep**, listed in the README: rerun when `GuildState` grows (G6/G11 emoji ids are the last planned addition).
- **`agent/*`** (`ssh.sh`, `ws-proxycommand.mjs`, `deploy-test-vm.sh`, `vm-deploy.sh`, `tunnel-selftest.py`, `rescue-access.sh`): live operations tooling. `plans/deploy-runbook.md` ("Agent access", install from a rescue system) and `nix/agent-access.nix` (the server side; `ws-proxycommand.mjs` is its client) both use them → **keep**, listed in the README with a pointer to the runbook.

### `tools/`

- **`assetmanager/`**: with paper soccer "locked in" it is switched off (`if (false as true)`), so the list of emojis it syncs is empty, and a run **deletes every emoji** on every server its token's bot is in ("No longer needed"). It writes `config/emojis.json`, a file the bot doesn't read (the bot reads `config/emojis/papersoccer.json`); the checkers emojis were never managed by it (ids hard-coded in `src/commands/fun/gamelib/checkers.ts`); it uses discord.js's `Client` (which D2 drops) and requires the cwd to end in `/interpunctbot` → **fix: deleted**. The emoji ids it once wrote are in `config/emojis/papersoccer.json`; the source art stays in `assets/` (below), and git history has the tool if paper soccer's emojis are ever regenerated. This reverses the "keep it" note in `plans/modernization.md` ("Asset tooling"), which was written before anyone noticed what a run does now; that note is updated.
- **`coverage-report/`**: the second half of `npm run coverage` → **keep**.

### `assets/`

- **`paper soccer/`** (name with a space; `ball.ase` Aseprite source, PNG layers) → **fix**: renamed `paper-soccer/` (no references once the tool is gone).
- **`checkers/*.png`, `checkers.afdesign`** (Affinity Designer source, 120 KB): the art behind the checkers emojis the bot uses → **keep** (sources for the emojis; nothing generates them).
- **`emojis/emoji.png`**: 128×128 "EMOJI" image, referenced nowhere → **keep** with the other art (probably the icon of the emoji helper servers); **D4** asks the owner.
- No README said what any of it is → **fix**: `assets/README.md`.

### `.github/`

- **`dependabot.yml`**: grouped weekly updates for root npm, `website/` and actions; ignores `@types/node` majors (Node is pinned to 24) → **keep**.
- **`workflows/test.yml`**: runs `npm test`, `typecheck`, `lint:eslint`, `format:check`, `knip`, the Nix build, Postgres, the website build. No renamed script → **keep**. It runs `typecheck` and `lint:eslint` separately instead of `npm run lint`, so a failure names the step → **keep**.
- **`workflows/deploy.yml`, `pages.yml`, `flake-update.yml`, `deploy/known_hosts`** → **keep** (A6 reviewed them; nothing here names a renamed script). `flake-update.yml` not building `website`/monitoring is an existing follow-up (A6).

### `nix/`

- **`package.nix`, `website.nix`**: `version = "1.0.0"` repeated by hand → **fix**: read from `package.json`. `pname` (`interpunct`) and `meta` (MIT, "inter·punct, a Discord bot") → **keep**.
- Everything else (`module.nix`, `deploy.nix`, `monitoring*`, `hosts/`, `install/`, `tests/`, `agent-access.nix`) → **keep** (A6 and M1 reviewed; no project metadata or script names in them).

### `migrations/`, `eslint-rules/`, `website/`

- **`migrations/*.js`**: knex migrations, applied in production; never edited → **keep**.
- **`eslint-rules/no-proto-key-lookup.mjs`** → **keep**.
- **`website/`**: its own `package.json` (`interpunct-website`, private), README current → **keep**.

### `plans/`

- **`plans/progress/*`**, **`plans/roc-*`**: reports and the Roc evaluation → **keep** (history; D4 decides what stays).
- **`deploy-runbook.md`**: names `docs:examples`, `docs:gen`, `website:build` (not renamed) and `scripts/agent/` (kept) → **keep**.

## tsconfig: target and lib

`es2024` is what Node 24 runs natively (TS 5.9 has no `es2025` target). What changes in `built/`:

- With a target of ES2022 or later, TypeScript defaults `useDefineForClassFields` to `true`: class fields become `Object.defineProperty` at construction, and a field that is only declared (`foo!: T` without `declare`) becomes an own `undefined` property that hides what a base class or a prototype set. That would change runtime behaviour (discord.js subclasses, fields assigned by base constructors), so R1 sets `useDefineForClassFields: false`, which keeps today's assignment semantics.
- The rest is syntax the old target lowered: `??=`/`||=`, numeric separators, class static blocks, `#private` fields (none used), now emitted as written. Same behaviour.
- `lib` goes from es2019 to es2024: types only (`Array.prototype.at`, `Object.hasOwn`, `structuredClone` typings, `Error` `cause`, …).

Measured by compiling before and after (with `useDefineForClassFields: false`) and diffing `built/` without source maps: 17 of the emitted files differ, and only in `??=`/`||=` and numeric separators (`10_000`) now emitted as written, and `Info.msgopts` emitted as a static block instead of an assignment after the class. All equivalent.

`tests/tsconfig.json` sets `useDefineForClassFields: true` explicitly: the tests were compiled with the ES2022 default before, and would otherwise inherit the root's `false`.

## ESM

Not done (by rule). Worth doing later, not now: the code uses `require()` lazy loads (`src/fancy`, `ticket.ts`) to break import cycles and `__dirname` (`src/paths.ts`); the harness preloads `.cjs` files with `node -r`. ESM would need each of those reworked, and buys little at runtime for a server app. After D1/D2 delete the old router and discord.js's `Client` (the main users of the lazy `require`s), it's a much smaller change; a candidate for after Stage D.

## Done

Commits on `claude/cleanup-R1`, each passing `npm test`, `npm run lint`, `npm run knip`, `npm run format:check` and `npm run website:build`; `nix build .#default .#website` built with the `package.json`/Nix version change.

1. This audit.
2. `package.json` metadata; the version policy in the README; the Nix packages take the version from `package.json`.
3. Scripts: `dev` (was `run-built`, now builds first), `build:watch`, `test:watch`; `lint:eslint` covers `messages.ts`; README lists every script and `scripts/`.
4. `tsconfig.json`: es2024.
5. `tools/assetmanager` deleted.
6. `assets/paper soccer` → `assets/paper-soccer` (a move only).
7. Ignore files; `assets/README.md`.

## Left for D4 / the owner

- `LICENSE` year (2024; the project dates from 2018): the owner's call.
- `assets/emojis/emoji.png`: unreferenced; ask the owner what it was.
- `config/config.example.json` placeholder values (existing A5 follow-up).
- Moving `index.ts`, `bot.ts`, `messages.ts`, `words.json` under `src/` (D4 by rule).
- ESM: worth it after D1/D2, not before (above).
