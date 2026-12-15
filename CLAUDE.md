# Working on interpunctbot

A Discord bot (TypeScript, Node 24). Read `plans/roadmap.md` for open work; `plans/` also has the design references (`framework.md`, `ux-style.md`, `security.md`, `docs-style.md`) and the runbooks. `plans/` holds what is still true or still to do: when a piece of work finishes, remove its plan rather than marking it done (git history keeps it).

## Layout today

- `src/edge/`: the only process that holds the bot token: gateway shards and a REST proxy with a policy.
- `src/bot/main.ts`, `src/bot/app.ts`, `src/launcher.ts`: the bot processes behind the edge: `@discordjs/core` over the edge's gateway events and REST, and our own guild state (`src/transport/`). `createBot()` (`app.ts`) builds everything once and `startBot()` connects it; no module connects, registers or starts anything when imported.
- One command framework (`src/bot/framework/`, `plans/framework.md` section 2); every feature is in `src/bot/features/`. Features only tests or the demo use are outside it (`tests/fixtures/features/`, `demo/features/`) and given to the bot with `useBot({ extraFeatures })`. `src/bot/dispatcher.ts` reads messages, `src/bot/interactions/` answers interactions (through the framework, which also answers the ones no feature takes), and `src/bot/slash-commands.ts` / `slash-sync.ts` register the slash commands. Docs pages (DG markup) are written with the commands and features they describe; `src/docs/` has their registry, the DG renderers and the website generator.
- `src/db/guild-row.ts`, `src/db/connection.ts`: knex over Postgres (production) and SQLite (tests).
- `src/observability/`: logs, metrics, usage counts and error reports. `src/jobs/`: timed events and retention. `src/lib/`: small helpers that know nothing of the bot or the database.
- File names are kebab-case.
- `tests/`: scenario tests run the real bot against a fake Discord (`tests/README.md`); `demo/` runs it in a Discord-like page (`npm run demo`, `demo/README.md`).

## Rules

- **Behaviour doesn't change by accident.** Before refactoring code, make sure a test covers what it does; if none does, add one first (pinning today's behaviour, even if wrong). A known-wrong behaviour you find is pinned as a `KNOWN BUG:` test and reported, not silently fixed inside a refactor. Never edit a test's expected output to make a refactor pass; if a test must change, say why in the commit message.
- **Moving a file and editing it are separate commits**, so `git log --follow` and review keep working.
- **Commits are small and each one passes** `npm test`, `npm run lint`, `npm run knip`, `npm run format:check`.
- Run the suite on Postgres too when you touch the database layer: `TEST_PG_URL=postgres://… npm test` (CI runs both).
- Tests: each test creates its own guild; use `discord.mark()` for ordering; a bot ping of @everyone/@here/a role fails the test unless the test calls `t.discord.allowPings()`; minute-long timers use `useBot({ timerScale })`.
- Formatting is prettier's (`npm run format`); eslint has no style rules.
- Logs go through `logger(area)` (`src/observability/log.ts`): `log.warn("event", { fields })`, a fixed lowercase event with its values in fields, and the levels as its header defines them.
- A formatting-only commit says so in its subject ("… (no other changes)") and adds its hash to `.git-blame-ignore-revs`.
- Docs text (command summaries, descriptions, arguments, examples, help pages) follows `plans/docs-style.md`.
- Removing a text command: add a removed-command notice for its name (and aliases) saying why or what to use instead.
- No new runtime dependency without a reason in the commit message; removing one is welcome.
- npm scripts are for what agents, CI or deploys run; no watch-mode or one-off convenience scripts.
- Code comments say what the code does and why, not its history ("changed from…", "used to…"); history belongs in commit messages.
- User text used as an object key goes through a `Map`, `Object.hasOwn` or a null-prototype object (`src/lib/safekeys.ts`, lint rule `local/no-proto-key-lookup`).
- Threat model for components: Discord only delivers a component interaction whose custom_id is on the message it came from, and a modal submit only for a modal the bot opened, so a custom_id can't be forged; don't add checks against forged ids. Ids that come from user text, command arguments or stored settings still get checked against the guild.
- Pushes to `main` don't deploy; the `production` branch and the manual Deploy workflow do. Never push to `production`.

## Commands

```bash
npm ci
npm test                 # builds, then runs every test (~2 min on 4 cores)
npx vitest run tests/scenarios/autodelete.test.ts
npx vitest run --project unit   # the unit tests alone: no build (~10 s)
npm run lint             # eslint (0 warnings allowed) + type-check of bot, tests, tools and demo
npm run knip
npm run format:check
```
