# Tests

```
npm test           # build (tsc) + run everything
npx vitest run tests/scenarios/autodelete.test.ts
npx vitest run --project unit   # unit tests only (tests/unit): they import the code, no build
```

Needs Node 24 or newer.

## How it works

The scenario tests don't mock the bot's Discord libraries. They run the **real bot** (`built/src/bot/main.js`,
compiled by `tests/harness/global-setup.ts`) as a child process against a **fake
Discord** (`sim/fake-discord.ts`). The fake speaks the actual REST API and
the gateway protocol. Tests:

1. build a world: `discord.createGuild()`, `guild.addChannel()`, `guild.addRole()`, `guild.addUser(name, roles)` (or `discord.createUser()` and `guild.addMember()`), then `discord.deliverGuild(guild)`
2. make things happen: `discord.userSends(channel, user, "ip!test")`, `webhookSends`, `userPins`, `userDeletes`, …
3. assert on what the bot did over REST: `discord.waitForBotMessage(channel, { after })`, `discord.waitForCall(pred)`, `discord.callsSince(mark)`

`sim/` is what the tests, the demo (`npm run demo`) and the NixOS VM tests (`nix/`) share:
the fake Discord, `sim/start-bot.ts` (which starts the edge and the bot against it), the flow
runner (`sim/flow/`) and the commands nix runs (`sim/bin/`). The fake's parts are in
`sim/fake-discord/`; `FakeDiscord` in `sim/fake-discord.ts` is what tests use, and hands
each kind of work to one of them:

| File                                  | Has                                                                                                    |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `world.ts`                            | ids, permissions, guilds, channels, members and messages, and how they look on the wire                |
| `actions.ts`                          | what others than the bot do: `userSends`, `userPins`, `userReacts`, `memberLeaves`, `guildOutage`, …   |
| `interactions.ts`                     | the interactions users make (`slashCommand`, `clickButton`, `submitModal`, …) and a reply as a message |
| `gateway.ts`                          | the shards' WebSocket connections, identify and READY, dispatching events in order                     |
| `rest.ts`                             | answering REST calls: the route table, recording, latency, refusals, held answers, third-party stubs   |
| `routes.ts`, `routes/`                | the REST routes, one file per kind of resource                                                         |
| `waiting.ts`                          | `waitForCall`, `waitForBotMessage`, `barrier`, and `waitForBot` (the bot has nothing left to do)       |
| `route-names.ts`                      | names for the REST routes tests look for                                                               |
| `latency.ts`                          | the delays `discord.latency` adds to REST calls and gateway events                                     |
| `protocol.ts`, `checks.ts`, `text.ts` | recorded calls, Discord's errors and pings; what Discord refuses in a body; a message's text           |

Because the tests only see the Discord protocol, they don't depend on which
Discord library the bot uses or how its code is arranged.

`useBot()` (in `tests/harness/bot.ts`) gives each test **file** a fake Discord, temp config
dir (`INTERPUNCT_CONFIG_DIR`), migrated database (SQLite, or Postgres with `TEST_PG_URL`) and
bot process. The files a vitest worker runs with the same options share them, one file at a
time (`tests/harness/shared-bots.ts`), as servers share one bot in production, so **each test
creates its own guild**, and a file doesn't count on what the bot holds for every server:

- `t.bot.events()` and `t.bot.output()` start where the file started; a wait for an event
  with no `from` looks at every event since the bot started (its ready and slash command
  sync).
- The bot counts as busy (`waitForBot`, `discord.eventsHandled`) only with work for the
  file's own guilds (the ones it created: `discord.beginScope()`), and an error the bot
  logs about another file's guild doesn't fail the file's test.
- A file that checks what the bot does as it starts or stops, or what it holds for every
  server (a count over a whole table), takes a bot of its own: `useBot({ ownBot: true })`.
  `beforeStart`, `shards`, `botProcesses`, `credentials` and `cwd` give one too; other
  options (`env`, `extraFeatures`, …) are shared by the files that give the same ones.
- The scenario files don't run isolated (`isolate: false`), so a file's module-level
  changes to vitest (a snapshot serializer: `useCompactSnapshots()` in
  `tests/harness/wire.ts`) are undone when it ends.

A test talks to the bot with `tests/harness/conversation.ts` (`replyTo`, `postsAnswering`,
`pressComponent`), names the routes it looks for with `sim/fake-discord/route-names.ts`,
builds slash options with `tests/harness/slash-options.ts` and reads layouts with
`tests/harness/layout.ts`; features with more to set up have their own file in
`tests/harness/features/` (`panels.ts`, `tickets.ts`, `autodelete.ts`, `quickrank.ts`,
`settings.ts`). `tests/harness/gen-docs/` runs the docs generator for `tests/gen-docs/`.

Unit tests (`tests/unit/`) are laid out like the code they test (`tests/unit/bot/framework/`
for `src/bot/framework/`, `tests/unit/sim/` for `sim/`, …); what several of them share is in
`tests/unit/helpers/`. They share their worker's loaded node_modules, but each file loads the
project's modules afresh (`tests/unit/setup/fresh-modules.ts`); a file that changes the
environment or a global undoes it (`vi.stubEnv` with `vi.unstubAllEnvs()`).

### Things to know

- **Ordering:** use `const start = discord.mark()` before acting and pass `{ after: start }`
  when waiting. Don't use `Date.now()` for ordering, because two calls can land in the same millisecond.
- **Unimplemented routes fail the test.** If the bot calls a REST route the fake doesn't
  implement, the test fails and names the route. Add it to `installRoutes()` with
  realistic behaviour, including Discord's error codes (10008 Unknown Message, 50013 Missing
  Permissions, …).
- **Changes after delivery are events.** Once a guild is delivered, `addRole`, `addMember`,
  `addChannel` and `setRolePermissions` dispatch the matching gateway events (`GUILD_MEMBER_ADD`
  etc.), the same as real Discord. A second `GUILD_CREATE` replaces the bot's state of that guild (it isn't a join).
- **Snapshots:** pass bot output through `discord.redact()`, which replaces snowflakes with
  stable names like `<user:member>` and `<channel:auto>`.
- **No network:** `sim/start-bot/no-network.cjs` is preloaded into the bot and refuses
  any non-localhost connection.
- **Third-party HTTP:** the bot's `fetch()` requests to the hosts listed in `no-network.cjs`
  go to the fake instead. Register responses with
  `discord.external.set("host/path?query", { status, body, contentType, headers })`; a key ending
  in `*` matches by prefix. `discord.externalCalls` records every request. A request without a
  stub fails the test.
- **Components:** like Discord, the fake only sends a click or a select for a custom_id that
  is on the message (`clickButton` and `chooseInSelect` throw otherwise), so no test aims at
  a forged id (`CLAUDE.md`'s threat model). To press what a user's client still shows after
  the bot changed the message, press it on `discord.olderRender(msg)`, taken before the
  change. Buttons the bot's code no longer makes (older versions' ids) go on
  `discord.botMessageWith(channel, customIds)`. An ephemeral reply's buttons are on
  `discord.replyMessage(interaction)`.
- **Interactions:** an UPDATE_MESSAGE (type 7) response, or an `@original` edit after a type 6/7
  response, edits the stored message the component is on, like real Discord.
  Like Discord, the fake rejects a second initial response (40060 "Interaction has already been
  acknowledged"), an initial response more than 3 s after the interaction (10062 "Unknown
  interaction", `discord.interactionDeadlineMs`), and a followup or `@original` edit/delete
  before the initial response (10015). A test fails if the bot sent any of these.
- **Slow Discord:** `discord.slowRoutes.set("PUT /guilds/:guild/members/:user/roles/:role", 3200)`
  delays that route's responses (cleared after each test), e.g. to make a handler miss the 3 s limit.
- **Per-test settings:** what a test sets on the fake (slow, refused and held routes,
  `allowPings`, `storeInteractionReplies`, `interactionDeadlineMs`, `latency`, `external` stubs)
  is reset after each test (`discord.resetBetweenTests()`, called by `useBot`), so there's no
  need for try/finally around them.
- **Latency:** `discord.latency.set({ restMs, gatewayMs, routes })` (`sim/fake-discord/latency.ts`)
  delays every REST call and gateway event; none by default. The demo uses `DEMO_LATENCY`.
  `discord.inflight` counts REST requests not answered yet.
- **Interaction replies as messages:** with `discord.storeInteractionReplies = true` a reply,
  deferred reply ("thinking…", filled by the `@original` edit or the first followup) and each
  followup become messages in the channel with `interaction_metadata`, as on Discord;
  ephemeral ones are listed in `discord.ephemeralFor` (message id → the one user who sees
  them) and get no gateway events. Off by default; the demo and flows turn it on.
  `discord.interact(type, channel, user, data, { message })` sends any interaction.
- **Pre-existing state:** `discord.existingMessage(channel, user, text)` stores a message without
  a gateway event (it was there before the bot joined). To start a guild with settings that no
  command can set, insert its `guilds` row with `bot.query(...)` before `deliverGuild()`; the bot
  caches settings after the first read.
- **Long timers:** `useBot({ timerScale: 60 })` makes every timer of 1 s or more that the bot's own
  code sets 60× shorter (`sim/start-bot/fast-timers.cjs`),
  so a 60 s timeout takes 1 s. Libraries' safety timeouts (database pool, REST requests, gateway)
  keep their length. `Date.now()` isn't scaled. It applies to the whole file, so keep such tests in their own file (`long-timers.test.ts`).
  A shared bot starts unscaled and takes each file's scale for the timers set while the file
  runs (`bot.setTimerScale`); a timer set as the bot starts needs `ownBot`.
- **Restarts:** the edge leaves 20 ms between two identifies of a shard bucket in the tests
  (`INTERPUNCT_TEST_IDENTIFY_INTERVAL_MS`, set by `sim/start-bot/edge.ts`) where Discord asks
  for 5 s, so `bot.restart()` takes about half a second.
- **Database:** `bot.query(sql, bindings)` reads the bot's database (SQLite, or Postgres with `TEST_PG_URL`). For example, the
  `error_reports` table shows what the bot would have reported in production (one row per
  guild + fingerprint, with a `count`). To seed rows for the file's guilds before its tests,
  pass `useBot({ seed: async query => { ... } })`; for rows the bot reads as it starts,
  `useBot({ beforeStart: async query => { ... } })` (a bot of the file's own). `openDb(bot)` gives a test its own
  connection pool, e.g. to hold a transaction open while the bot works. Some writes come after
  the bot's reply (a button game's row: `savedGame()` in `tests/scenarios/games-buttons.test.ts`), so wait for
  the row rather than reading it right after the reply.
- **Pings:** the fake works out what each bot message (REST send/edit or interaction response)
  would ping, the way Discord does: no `allowed_mentions` means everything in its text (the
  content and every components v2 text display).
  A test fails if a bot message would ping `@everyone`/`@here` or a role, unless it calls
  `t.discord.allowPings()` because that ping is the point (pinbottom, the ticket staff ping, …).
  User pings aren't checked.
- **Node flags:** the bot runs with `--disable-proto=delete`, as in production.
- **Extra features:** `useBot({ extraFeatures: ["test"] })` gives the bot the framework's test
  features (`tests/fixtures/features/`); `["uxSamples"]` the UX style guide's samples
  (`demo/features/ux-samples/`). The bot itself has neither; `globalSetup` builds them with it
  (`tsconfig.test-build.json`).
- **Bot output** is printed when a test fails. `bot.output()` has all of it.

### Pinning current behaviour

The goal of these tests is to pin down **what the bot does today**, so that
modernization doesn't change behaviour by accident. Behaviour we know is wrong is still pinned, with a name that says so:

- `KNOWN BUG: …`: wrong behaviour. Fixing the bug means flipping the assertion.
- `NOISY: …`: correct for users, but it logs errors that shouldn't be logged.

The bot's code has a few hooks for the tests, each a no-op when its env var is unset (every
variable is listed in `src/env.ts`): `DISCORD_API_URL` (the edge's upstream), `INTERPUNCT_CONFIG_DIR`
(config.json and knexfile.json), `INTERPUNCT_EXTRA_FEATURES` (features the bot loads beside its
own, set by `useBot({ extraFeatures })`), `INTERPUNCT_STATS_SECONDS` and
`INTERPUNCT_USAGE_FLUSH_SECONDS` (shorter stats and usage intervals), and `NODE_ENV=test`
(test-only assertions, e.g. `createCollectors` in `src/bot/framework/events.ts`, which `useBot` fails a test on).

`tests/scenarios/deploy.test.ts` runs the bot with the production layout used by the NixOS
module (`useBot({ cwd, credentials: true, env })`): another cwd, `INTERPUNCT_STATE_DIR`,
settings in `INTERPUNCT_CONFIG_FILE` and a `$CREDENTIALS_DIRECTORY` (without a token).

## The edge

Every test runs the edge (`src/edge`, the only process with the token, as in production)
in front of the bot: the bot sends its REST calls over a unix socket to the edge, which adds
the token if its policy allows the call, and gets its gateway events from the edge's shards.
The bot gets no token at all. `useBot({ botProcesses: n })` runs the launcher
(`src/launcher.ts`) with n bot processes, `useBot({ shards: n })` makes the fake recommend n
shards. A test fails if the edge refused anything, unless it calls
`t.bot.allowEdgeRefusals()`; `t.bot.edgeOutput()` has the edge's log.
`tests/scenarios/edge.test.ts` plays a compromised bot against the edge's socket;
`tests/unit/edge/policy.test.ts` unit-tests the policy.

The bot keeps no members or users (`src/transport/guilds.ts` has guilds, channels, roles and
the bot's own roles); it fetches the ones it needs. Like Discord, the fake puts mentioned users (with their member) in `mentions` and answers
gateway member requests (op 8) with one `GUILD_MEMBERS_CHUNK`.

## Flows

`tests/scenarios/flows.test.ts` runs the demo's flows (`demo/flows/*.json`: a world and the steps users
take in it, [`demo/README.md`](../demo/README.md)) against the real bot, the same way `npm run demo`
plays them, and snapshots what each channel shows. A flow is a scenario written as data: one that
needs no assertions beyond `expect` steps and a transcript can be a flow instead of a test.

## Help on the website

`tests/scenarios/help-site.test.ts` runs /help for every topic page and plays the example flows
(`demo/flows/examples/*.json`, each naming the command whose page shows it) against the real bot
like any other scenario: it fails if /help doesn't answer with a panel or an example's step
fails, and snapshots each example's channel. The website build runs it with `HELP_SITE_OUT=…`
(`npm run docs:record`) to record them, drawn by the demo's renderer, for the pages; that output
is a build product and is never committed.

`tests/gen-docs/help-drift.test.ts` checks help is in step with the code (`src/bot/site/drift.ts`):
every command has a help entry, links between pages resolve, every page's short part fits one
/help panel, the settings areas pages name exist, and every command has an example. It lists
what to fix; the website build runs the same check.

## Running against Postgres

Production uses Postgres; the suite defaults to SQLite. To run it against a
Postgres server (each bot, and each unit test of the database, gets its own throwaway
database, dropped afterwards: `sim/test-db.ts`):

```
TEST_PG_URL=postgres://postgres@127.0.0.1:5432/postgres npm test
```

CI runs the suite on both SQLite and Postgres 17 (`test-postgres` job). Tests
that read the database directly must not assume one dialect: read JSON columns
with `dbJson()` from `tests/harness/bot.ts` (SQLite returns text, `pg` returns
the parsed value), compare booleans with `Boolean(…)` (SQLite returns `0`/`1`),
and double-quote any camelCase column name (Postgres lowercases unquoted names).

## Coverage

```
npm run coverage
```

runs the whole suite with coverage of both the code the tests import directly (vitest's v8
provider) and the bot and edge processes they start: `sim/start-bot.ts` gives those
`NODE_V8_COVERAGE` when `BOT_COVERAGE_DIR` is set and keeps the part about `built/` when the
bot stops. `scripts/coverage-report.mts` maps that back to the TypeScript through tsc's inline
source maps, merges the two, and writes `coverage/index.html` and `coverage/summary.md` (lines
covered per file under `src/`, worst first). Files nothing loaded count as uncovered. A bot
killed with SIGKILL writes no coverage, and plain `npm test` doesn't collect any.
