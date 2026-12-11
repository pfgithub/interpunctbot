# Phase 6: transport swap + token-isolating edge process

_Session 1, 2026-12-10._

## Summary

Token isolation stage 2 is built, tested and on `main`, and since the fourth round it is
**the only layout** (owner decision): no switch, no ShardingManager, the bot never logs in
with a token. Rolling back means deploying an earlier commit. The first three rounds below
describe how it was built (behind a switch at the time).

- **The edge** (`src/edge/`) is the only process with the token. It runs the gateway shards
  (`@discordjs/ws`, shard count from `GET /gateway/bot`). It also runs a REST proxy with a
  policy: a route allowlist, mentions off unless the bot asked, a per-channel cap on pinging
  messages, and rate caps on mass actions.
- **The bot** talks to the edge over two unix sockets and **never has the token**. discord.js
  still runs every handler: its REST client points at the edge's socket, and its gateway
  events come from the edge through a custom sharding strategy (`ws.buildStrategy`). One bot
  process can hold several shards.
- **NixOS:** `services.interpunct.edge.enable` gives two hardened units. `interpunct-edge.service`
  is socket-activated and gets the token credential; `interpunct.service` gets no token and
  runs `edge.botProcesses` bot processes.
- **Tests:** the whole scenario suite runs through the edge (`TEST_EDGE=1`, a new CI job),
  plus policy, multi-shard and memory tests. A new VM test (`vm-edge`) checks the isolation
  on a real systemd.

Second round (same day):

- **Edge metrics:** the edge serves its own metrics, scraped as `interpunct-edge`, and
  the alerts work with the edge on.
- **`ip!stats`** counts across bot processes again.
- **Cache diet:** only the bot's own messages are cached, and members and users only while
  they're active. With 3,000 guilds and traffic: heap 194 → 114 MB, RSS ~770 → ~490 MB.
- **`@discordjs/core` adapter:** the interaction and pin handlers, and guild join/leave (on
  our own guild state), run on it.

Third round (same day):

- **Our own guild state:** roles, channel overwrites, the bot's roles and `permissionsFor`.
  `Info.myChannelPerms`, the autodelete rules and member join/leave (autoban, welcome,
  goodbye) run on it and on the raw events.
- **A memory regression found and fixed:** each handler of a message loaded the guild's
  settings row separately. Loads are now shared while one is in flight. With 3,000 guilds
  and 20,000 messages: RSS ~760 MB before Phase 6's cache work → **~470 MB**; heap 194 →
  127–167 MB.

Fourth round (same day): the edge is the only path. See "Fourth round: edge only" below.

Not done, and moved to Phase 8 (agreed with the coordinator): the `messageCreate` dispatcher
with `Info` and the old commands, reaction handlers/collectors, and the slash-command
helpers. Until they move, discord.js's guild/channel/role caches stay.

## What landed (commits on `main`)

| commit               | what                                                                                                                                                                                                                                                                                                                                                                                               |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `a37e7fa`            | Bug fix found by the edge's extra latency: `createTimer().end()` before `over()` lost the wakeup, so quickrank hung forever when the ✅ arrived before the bot's own ✅ reaction call returned.                                                                                                                                                                                                    |
| `415554d`            | Stage 1: the edge's REST proxy and policy, `INTERPUNCT_EDGE_SOCKET_DIR` in the bot, `useBot({ edge: true })` / `TEST_EDGE=1` in the harness, the `test-edge` CI job, `tests/edge/policy.test.ts`, `tests/scenarios/edge.test.ts`.                                                                                                                                                                  |
| `03b161d`            | Refusals carry `x-interpunct-edge-refused`; the bot counts them as `interpunct_proxy_refused_total` (session 2's hook, with `rate`/`body` reasons added).                                                                                                                                                                                                                                          |
| `cbb8b1e`, `e5a259d` | Test/lint follow-ups after rebasing onto sessions 5 and 6.                                                                                                                                                                                                                                                                                                                                         |
| `75163f5`            | Stage 2: the gateway in the edge (`src/edge/gateway.ts`), the bot's `EdgeStrategy` (`src/transport/edge-client.ts`), several shards per bot process (`INTERPUNCT_BOT_PROCESS=i/n`), once-per-bot jobs keyed on "has shard 0", heartbeat files per shard plus `heartbeat/shard-count`, and per-shard event routing in the fake Discord. Behind the edge, the harness gives the bot no token at all. |
| `e0c9bc6`            | `npmDepsHash` for the new direct dependencies.                                                                                                                                                                                                                                                                                                                                                     |
| `1b2038f`            | Stage 3: the NixOS module (`edge.*` options), the launcher in `src/shardmanager.ts`, the `vm-edge` check, and monitoring targets per bot process.                                                                                                                                                                                                                                                  |
| `5239aa9`            | Edge memory: backpressure from the bot's socket to the shards' sockets, plus `tests/scenarios/edge-memory.test.ts`.                                                                                                                                                                                                                                                                                |
| `f13cb73`            | Edge `/metrics` (`src/edge/metrics.ts`) with a scrape job and alerts, `ip!stats` across bot processes, and no eval in edge-mode bot processes; details below.                                                                                                                                                                                                                                      |
| `e39d771`            | Cache diet (`src/transport/cache.ts`). The fake now sends `mentions` and answers op 8 like Discord; the `test-edge` CI job also sweeps every second.                                                                                                                                                                                                                                               |
| `cdd835d`            | Our own guild state with `permissionsFor` (`src/transport/guilds.ts`). `Info.myChannelPerms`, the autodelete rules (raw MESSAGE_CREATE) and member join/leave (raw GUILD_MEMBER_ADD/REMOVE) run on it. `tests/scenarios/member-events.test.ts` pinned autoban/welcome/goodbye before the port; the fake has `systemChannelId` and records `X-Audit-Log-Reason`.                                    |
| `d6962b6`            | `Database.getOrLoadData`: one in-flight row load per guild, shared (the memory fix above).                                                                                                                                                                                                                                                                                                         |
| `366cead`            | The `@discordjs/core` adapter (`src/transport/core.ts`) and our own guild state (`src/transport/guilds.ts`). The interaction handler, the pin-cancels-autodelete handler and guild join/leave (data deletion) moved to it. New `npmDepsHash`.                                                                                                                                                      |

## How it works

```
                 discord.com (gateway + REST)
                          │  token
        ┌─────────────────┴─────────────────┐
        │ interpunct-edge.service           │  DynamicUser interpunct-edge
        │  @discordjs/ws shards             │  LoadCredential=token
        │  REST proxy + policy              │
        └──────┬──────────────────┬─────────┘
   gateway.sock│                  │rest.sock   /run/interpunct-edge, root:interpunct-edge-clients 0660
        ┌──────┴──────────────────┴─────────┐  (systemd socket units)
        │ interpunct.service                │  DynamicUser interpunct, no token,
        │  launcher → bot process 0..n-1    │  SupplementaryGroups=interpunct-edge-clients
        │  discord.js Client per process    │
        └───────────────────────────────────┘
```

- **REST** (`src/edge/rest-proxy.ts`, `src/edge/policy.ts`). The bot's `@discordjs/rest`
  sends to `http://interpunct-edge/api` through an undici `Agent` bound to `rest.sock`, with
  a placeholder token. The edge checks the call against the policy. If it passes, the edge
  replaces `Authorization` with the real token (interaction/webhook-token routes go without
  it) and passes the response back unchanged, rate-limit headers included, so discord.js keeps
  doing the rate limiting.
    - **Allowlist:** about 50 routes, taken from the code and a survey of every discord.js
      call. Leaving the guild, kicks, role create/edit, webhooks, invites, `PATCH /users/@me`,
      application edits, threads and everything else are refused with 403
      `interpunct-edge: refused (…)`.
    - **Path normalization:** paths are normalized before matching. `..`, `%2F`, empty
      segments and bad escapes are refused, so the route Discord sees is the route that was
      checked.
    - **Mentions:** a message without `allowed_mentions` gets `{parse: []}`. This covers JSON
      bodies, multipart uploads (only the `payload_json` part is rewritten; files stay byte for
      byte) and interaction responses of types 4 and 7. `parse: ["roles"]` is refused because no
      feature uses it. `@everyone`/`@here` and explicit role pings are allowed when the bot asks,
      but only for 60 messages per channel per hour (`edge.mentionCap`). Past the cap the message
      is still sent, without the ping, and the edge logs it.
    - **Rate caps:** 30 bans per guild per minute, 30 channel creates per guild per minute,
      60 channel deletes per minute, 120 DM channel opens per minute.
    - **Logs:** refusals are logged by route template and reason. Ids and tokens are masked,
      and no content is logged.
- **Gateway** (`src/edge/gateway.ts`). This is newline-delimited JSON over `gateway.sock`.
    1. A bot process says hello with its index, the process count and its intents. The intents
       must be within what `bot.ts` uses.
    2. The edge answers with the shard count and that process's shards (`id % n == i`).
    3. On `start`, the edge starts a `@discordjs/ws` manager for those shards, sharing one
       identify throttler across processes. It relays every shard event (dispatch, ready,
       hello, resumed, closed, heartbeat, error).
    4. From the bot it forwards only presence updates (op 3) and member requests (op 8, at most
       5 per guild per minute).

    If a bot process disconnects, the edge closes its shards, so the next process identifies
    afresh, like a restart today. If the edge goes away, a bot process exits and the launcher
    restarts it after 5 s; socket activation queues the connection until the edge is back. A
    second connection for shards that already have a bot process is refused.

- **Bot side** (`src/transport/edge-client.ts`). `EdgeStrategy` implements `@discordjs/ws`'s
  `IShardingStrategy` and re-emits the relayed events on discord.js's manager. The `Client`,
  its caches, `client.ws.ping`, shard status and every handler work unchanged, and so do
  session 2's metrics hooks in `bot.ts` (`raw`, `shardReady`, `rest.on("response")`, …).
    - **Errors:** a handler that throws becomes an unhandled rejection, as it did with
      discord.js's own shards.
    - **Process identity:** with no ShardingManager, `processId(client)` and
      `isFirstProcess(client)` replace `client.shard?.ids[0]` for usage rows, metrics ports, log
      tags, the timed-event scheduler, error/game retention and the slash-command sync.
- **Launcher** (`src/shardmanager.ts`). With `INTERPUNCT_EDGE_SOCKET_DIR` set, it forks
  `INTERPUNCT_BOT_PROCESSES` bot processes, each with `INTERPUNCT_BOT_PROCESS=i/n`, and
  restarts any that exits. Without it, it runs the ShardingManager exactly as before.

## Second round: metrics, flags, stats, cache, adapter

- **Edge metrics** (`src/edge/metrics.ts`): set `INTERPUNCT_EDGE_METRICS_PORT` (Nix:
  `services.interpunct.edge.metricsPort`; `interpunct.monitoring.edgeMetricsPort`,
  default 9399, sets it) and the edge serves `GET /metrics` on loopback. It exports:
    - `interpunct_proxy_refused_total{reason}`: route/mention/rate/body, plus `gateway` for
      gateway messages it refuses. The bot's counter has the same name; the alerts take the
      larger of the two per-job counts, so a compromised bot can't hide refusals.
    - `interpunct_edge_rest_requests_total{status}` and `interpunct_edge_mentions_capped_total`;
    - `interpunct_edge_shard_ready{shard}`, `interpunct_edge_shard_ping_seconds{shard}` and
      `interpunct_edge_shard_events_total{shard,event}` (ready/resumed/closed);
    - `interpunct_edge_backpressure_pauses_total`, `interpunct_edge_bot_connections` and
      `process_resident_memory_bytes`.

    Alerts (`nix/monitoring/alerts.yml`):
    - new: `EdgeDown`, `ProxyRefusedGateway`, `ProxyRateCap`;
    - extended for the edge's series: `ShardGatewayNotReady` and `GatewayReconnectLoop`;
    - per-job maximum instead of sum: `ProxyRefusedRoute`, `ProxyRefusedMention`;
    - `ShardDown` keeps working, with one target per bot process.

    `promtool test rules` has a second group for edge mode. `vm-monitoring` now runs with the
    edge on (two bot targets plus the edge target), and `vm-edge` scrapes the edge.

- **Node flags:**
    - **Edge:** runs with `--disable-proto=delete --disallow-code-generation-from-strings`,
      in the module and in the harness.
    - **Bot processes behind the launcher:** `--disable-proto=delete` always, and
      `--disallow-code-generation-from-strings` when the launcher has it. The module passes it
      in edge mode (Postgres). `vm-edge` checks both flags on every bot process and the edge.
    - **SQLite exception:** better-sqlite3 builds row objects with `new Function`
      (`lib/database.js` `rowFactory`), so a SQLite bot can't run with the no-eval flag. That's
      why the harness adds it only on Postgres, and **it matters for Phase 7**: SQLite in
      production means dropping that flag or patching/replacing better-sqlite3's row factory.
- **`ip!stats` across processes** (`src/ShardHelper.ts`). Behind the edge, a bot process
  asks the launcher over its IPC channel; the launcher collects every process's shard ids,
  guild and user counts (3 s timeout) and answers. Under the ShardingManager it uses
  `fetchClientValues`, never `broadcastEval`, which can't run without eval.
  `edge-shards.test.ts` checks it with the launcher and 2 bot processes.
- **Cache diet** (`src/transport/cache.ts`):
    - messages: only the bot's own are cached (the vote/game reaction tallies read them),
      swept an hour after their last change;
    - members and users: kept while the user was active in the last 30 minutes (message
      author or mention, reaction, interaction, join/update, tracked from raw events before
      discord.js handles them), plus the bot itself; swept every 10 minutes
      (`INTERPUNCT_CACHE_SWEEP_S` / `INTERPUNCT_CACHE_ACTIVE_S`).

    The whole suite also passes with a sweep every second (CI's `test-edge` job). That run
    found two gaps in the fake Discord, both fixed the way Discord behaves: it now sends the
    mentioned users with their members in `mentions`, and it answers op 8 (member requests)
    with `GUILD_MEMBERS_CHUNK`.

    One deliberate test change: `viewmsgsource needs read access` now lets the bot see the
    hidden channel. It used to pass only because the fake sent the bot a message from a
    channel it can't see, and the bot kept it.

- **Adapter** (`src/transport/core.ts`): `export const core` in `bot.ts` is an
  `@discordjs/core` `Client` over discord.js's dispatch stream (`raw`) and the same
  `@discordjs/rest` instance, so the same rate limits apply and calls go through the edge
  when it's on.
    - **Moved so far:** the interaction dispatcher (`SlashCommandManager`, session 5's ack
      logic unchanged), the pin handler that cancels autodeletes, and guild join/leave.
    - **Guild state:** join/leave uses our own guild state (`src/transport/guilds.ts`): per
      shard, READY's guilds, availability and outages. A join is a GUILD_CREATE for a guild
      the shard didn't have, and only joins cancel a pending data deletion. A test restarts a
      two-shard bot and checks that the GUILD_CREATEs after READY aren't counted as joins.
    - **Dependencies:** `@discordjs/core` 2.7 brings a nested `@discordjs/ws` 2, used only for
      an event-name constant.

### Cache diet, measured

One bot process, 3,000 fake guilds (15 channels, 15 roles, 25 members each), then 20,000
messages from members. Measured after a forced GC, 3 runs each:

|                                                   | heap used | RSS        | cached members / users / messages |
| ------------------------------------------------- | --------- | ---------- | --------------------------------- |
| before (`MessageManager: 50`, members/users kept) | 194 MB    | 762–796 MB | 81,000 / 78,001 / 20,000          |
| diet, before the first member sweep               | 154 MB    | ~491 MB    | 81,000 / 78,001 / 0               |
| diet, after the sweep (users inactive)            | 114 MB    | 472–498 MB | 3,000 (the bot's) / 1 / 0         |

What's left in the heap is guilds, 45,000 channels and 45,000 roles (≈ 80 MB above the
empty bot's ~30 MB). Those are what a hand-written cache would shrink next: keep only
permission-relevant channel fields and drop roles' unused fields.

## Memory

All numbers were measured with the harness: one shard, fake guilds with 15 channels, 15 roles
and 25 members each, RSS after the identify burst, Node 24.

| guilds | bot without edge | bot behind edge | edge                                    |
| ------ | ---------------- | --------------- | --------------------------------------- |
| 0      | 131 MB           | 129 MB          | 88 MB                                   |
| 2,000  | 294 MB           | 308 MB          | 197 MB (before the backpressure fix)    |
| 6,000  | 500 MB           | 457–480 MB      | 345 MB before the fix → **98 MB** after |

- **Edge:** its live heap after GC is ~14 MB; it keeps no state. Before `5239aa9` it read
  the identify burst as fast as TCP allowed and queued it for the slower bot. Now it pauses
  the shards' sockets while the bot's socket is congested, so the burst waits in kernel
  buffers, as it did before. `edge-memory.test.ts` fails if this stops working (it reaches
  into `@discordjs/ws` internals, pinned at 1.2.3).
- **Bot:** a bot process costs what it did before, per guild. The saving comes from
  process count, not from the caches. Each Node process carries ~130 MB of baseline, so
  going from one process per shard to a few bot processes plus the edge (~100 MB) saves
  roughly 130 MB per process dropped. The caches (members above all) are the same total,
  split over fewer processes, and they're the next lever (see below).

## Testing

- `npm test` (no edge) and `TEST_EDGE=1 npm test` (everything through the edge, the bot
  with no token) pass: 40 files, 382 tests on the final `main`. CI runs both (`test` and
  `test-edge` jobs).
- **Policy unit tests** (`tests/edge/policy.test.ts`): path normalization, the allowlist,
  mention rules and the cap, rate caps, the multipart rewrite.
- **Edge scenarios** (`tests/scenarios/edge.test.ts`) play a compromised bot against the
  real edge and the fake Discord:
    - refused routes never reach Discord;
    - the token is added and isn't put on interaction routes;
    - mentions are turned off, `parse: roles` is refused, and pings over the cap are dropped;
    - uploads are rewritten;
    - mass bans are capped.
- **Shards** (`tests/scenarios/edge-shards.test.ts`):
    - two shards in one bot process both answer;
    - the edge identifies with the token, and the token is not in the bot's config, environment
      or output;
    - a second process is refused for shards that already have one, as are intents the bot
      doesn't use;
    - with two bot processes each gets its shard, op 4 is refused, and a departing process
      closes only its own shard.
- **Memory:** `tests/scenarios/edge-memory.test.ts`.
- **NixOS VM tests**, run here under TCG (no KVM in this container):
    - `nix build .#checks.x86_64-linux.vm-edge`: **passes**.
        - Edge mode with 2 shards in 2 bot processes: migrations, `ip!help` answered, and the
          edge splits the shards (`0 of 2`, `1 of 2`).
        - Metrics on 9400 and 9401, heartbeat files for both shards and `shard-count`.
        - `/run/credentials/interpunct.service` holds only `listing_top.gg`; the edge's holds only
          `token`.
        - The token is in no bot process's environment **or readable memory** (a scan of
          `/proc/<pid>/mem`).
        - As the bot's uid, `cat` of the edge's token credential and of `/proc/<edge>/environ`
          fail. The sockets are `660 root interpunct-edge-clients`.
        - `systemd-analyze security` scores 1.3 for both units. The heartbeat, backup and restore
          subtests pass too.
    - `nix build .#checks.x86_64-linux.vm` (the non-edge layout, since removed): **passes**.
    - `interpunct.service`'s evaluated environment and serviceConfig for the host config
      were **identical** before and after the module change (edge off).
- **Local launcher run** without the VM: the edge plus `shardmanager.js` with 2 bot
  processes under `--permission`. Each process got its shard and became Ready, and the
  heartbeat files were written. Unix-socket connects work under the permission model.

## Fourth round: edge only (owner decision)

Removed:

- **The non-edge path in the code:**
    - `readToken()` and the bot's token handling in `src/config.ts` (`DISCORD_TOKEN`,
      `token` in `config.json`);
    - the direct-to-Discord REST/gateway in `bot.ts`;
    - the ShardingManager (`src/shardmanager.ts` is now `src/launcher.ts`, the launcher only);
    - `client.shard` paths in `ShardHelper.ts`, `ip!stats` and `processId()`/`isFirstProcess()`.
- **Development:** the edge reads the token from its systemd credential in production and
  from `DISCORD_TOKEN` in development. `scripts/dev.sh` (`npm run run-built`) starts the edge
  and one bot process; README updated.
- **NixOS:**
    - **Removed options:** `services.interpunct.edge.enable` and `totalShards`
      (`mkRemovedOptionModule`s say what to use instead), and `metricsProcesses`.
    - **Units:** the edge units are unconditional; the bot unit always gets
      `--disallow-code-generation-from-strings` and the edge sockets' group, and never the token.
    - **Remaining options:** `edge.botProcesses`, `edge.totalShards`, `edge.mentionCap` and
      `edge.metricsPort`.
    - **Host config** (`nix/hosts/interpunct`): `edge.botProcesses = 2`, shard count from
      Discord, `maxOldSpaceSize` 1024 → 2048 since each process holds the guilds of several
      shards. The `ShardMemoryHigh` threshold went from 1.2 to 2.4 GB to match.
- **Monitoring:**
    - **Targets:** bot targets are labelled `process` (they're bot processes, not shards), and
      the edge target is unconditional.
    - **Alerts:** `ShardGatewayNotReady` and `GatewayReconnectLoop` read the edge's per-shard
      series. The alert names stay; summaries say "Bot process N".
    - **Dashboards:** legends say "process N".
- **Deploy:** the health check also requires `interpunct-edge.service` active. Its
  `INTERPUNCT_TOTAL_SHARDS` fallback is gone: the bot always writes `heartbeat/shard-count`.
- **Tests and CI:**
    - every test runs the edge in front of the bot, so `TEST_EDGE` and the `edge` option are
      gone;
    - one `test` job plus the Postgres job, which now also sweeps the member/user cache every
      second;
    - `vm-edge` folded into `vm`, and `vm-monitoring` and `deploy` updated;
    - `nix/tests/local-smoke.sh` runs the edge and the launcher, and passes from the Nix store
      against Postgres.
- **Second paths:** `nix/hosts/interpunct-test`, `nixosConfigurations.interpunct-test`, its
  `host-test` check and `hosting/` (docker-compose).
    - `nix/install` installs `.#interpunct`.
    - The agent scripts default to `interpunct`.

Deploy notes (no switching any more): the first deploy of this restarts everything and every
shard identifies afresh. The shard count becomes Discord's recommendation (`/gateway/bot`). Watch `journalctl -u interpunct-edge | grep refused` and
`interpunct_proxy_refused_total` for a day: a route the allowlist misses shows up there, and
the fix is one line in `src/edge/policy.ts`. Rollback: deploy the previous commit.

## Third round: own state, ported handlers, memory

- **Guild state** (`src/transport/guilds.ts`, `guildState` in `bot.ts`).
    - **Sources:** READY, GUILD_CREATE/UPDATE/DELETE, GUILD_ROLE__, CHANNEL__, THREAD_* and
      the bot's own GUILD_MEMBER_UPDATE.
    - **Contents:** per guild the owner, the system channel, role permissions and positions,
      and the bot's roles; per channel the type and overwrites (threads point to their parent).
    - **`permissionsFor(channel, user, roles)`** follows discord.js's
      `GuildChannel.memberPermissions`: owner and Administrator get everything, then the
      @everyone, role and member overwrites. Before switching `Info.myChannelPerms` over, both
      answers were compared on every call through both suites: 3,026 calls, all identical.
    - **`botOutranks()`** is discord.js's `member.manageable` (role position, ties by id).
- **Moved to it:**
    - **`Info.myChannelPerms`.** It falls back to discord.js only for a channel the state
      doesn't know yet.
    - **The autodelete rules,** now a core MESSAGE_CREATE handler on the raw payload: author,
      member roles, attachments/embeds/components, `{{DoNotDelete}}` with the author's channel
      permissions from the state, and the bot's delete permission for the pause logic.
    - **Member join** (raw GUILD_MEMBER_ADD): name-screening autoban (`bannable` = outranks +
      Ban Members, REST ban with the same reason) and the welcome message (system channel and
      channel type from the state, sent through `core.api`).
    - **Member leave** (raw GUILD_MEMBER_REMOVE): the goodbye message. The event has only
      the user, so `{Name}` is their global name or username. Before the cache diet a cached
      member's nickname was used; after it, most leavers weren't cached anyway.
    - **Tests:** `tests/scenarios/member-events.test.ts` was written and passing against the
      old code before the port. It covers the autoban reason, no ban when outranked or without
      Ban Members, old configs' `{SystemMessagesChannel}` welcome/goodbye, and a
      non-text-channel target.
- **discord.js's caches:** they stay at the diet's level: guilds, channels, roles and emojis
  kept, members/users only while active, messages only the bot's own. What still reads them
  (the dispatcher and `Info`, the old commands, reaction collectors, slash-command helpers,
  argument parsing via `channels/roles/emojis.resolve`) is Phase 8's port. Lower limits
  would break those today.
- **Memory**, one bot process, 3,000 fake guilds (15 channels, 15 roles, 25 members each),
  20,000 messages (steady over ~20 s unless noted), after a forced GC:

    |                                         | RSS                         | heap   |
    | --------------------------------------- | --------------------------- | ------ |
    | before the cache work (`f13cb73`)       | 759–761 MB                  | 194 MB |
    | cache diet (`e39d771`)                  | 740–754 MB                  | 153 MB |
    | own state + ported handlers (`cdd835d`) | 978–982 MB                  | 167 MB |
    | + shared row loads (`d6962b6`), now     | **454–481 MB** (burst: 467) | 167 MB |
    | now, after the member sweep             | **444–478 MB**              | 127 MB |
    - **Our own state** costs ~13 MB of heap for 3,000 guilds (~4 KB per guild).
    - **What `cdd835d` showed:** the RSS jump didn't grow with traffic (20,000 and 40,000
      messages both ~980 MB), so it was a high-water mark, not a leak. It came from two
      handlers each loading a cold guild's settings row at once; the old command path already
      did this. Sharing the in-flight load fixed it.
    - **RSS after a one-second burst of 20,000 messages** varies a lot between runs (e.g.
      491–747 MB at the same commit), so the table uses steady traffic.

- **Checks on the final state (local; CI isn't starting jobs right now):**
    - `npm test`; `TEST_EDGE=1` with the 1 s sweep; `JOURNAL_STREAM=8:12345`;
    - Postgres 17 (local throwaway server), and Postgres + edge;
    - lint and knip.

    One run of Postgres + edge had a single failure in `button-games` ("join → move →
    out-of-turn give up → give up", 65 ms). The file passed 3 of 3 runs alone and the full
    set passed on the rerun: a timing flake under load, not tied to these changes as far as
    I can tell.

    Both flakes were real races in the bot, since fixed:
    - **button games** (`2b4178a`): two clicks on the same game could interleave; a per-game
      lock (`withGameLock` in `tictactoe.ts`) serializes them.
    - **spyfall** (`join with ➕, start with ✅`, a 10 s timeout under `JOURNAL_STREAM`): the
      reaction collector started only after Discord answered the bot's own ✅, so a ➕ in
      between was lost and the game had too few players. The collector now starts first. A
      test reproduces it every time by delaying the fake's answer to the bot's reactions.

## What's left

1. **Phase 8:** the `messageCreate` dispatcher, `Info` and the old commands, reaction
   handlers and collectors move to `core` and the guild state as each feature is ported.
   Then discord.js's `Client` and guild caches go (~80 MB per 3,000 guilds).
2. **Gateway-side member requests:** discord.js still sends op 8 through the edge for
   `guild.members.fetch()`; the edge caps it at 5 per guild per minute.
3. **`IPAddressDeny` for the bot.** The bot still needs the third-party APIs (inspirobot,
   pastebin, speedrun.com, attachment CDN), and those hosts' IPs change, so it keeps general
   network access. It has no token to use on discord.com.
4. **Gateway resume across bot restarts:** a bot restart re-identifies its shards, as
   today. The edge could keep sessions and resume instead, but the bot would need its
   state (guilds.ts plus whatever discord.js still caches) to survive, which goes with item 1.

## Changes in other sessions' areas

- `src/metrics.ts` (session 2): `proxyRefused()` takes `rate` and `body` reasons, both
  zero-initialized. `nix/monitoring.nix`: targets come from
  `services.interpunct.metricsProcesses` (per bot process behind the edge).
- `src/commands/fun/helpers.ts`: the `createTimer` fix (`a37e7fa`).
- `src/SlashCommandManager.ts`, `src/fancy/lib/TimedEventsAt2.ts` (via `bot.ts`), `index.ts`:
  "first shard" checks go through `isFirstProcess()`/`processId()`.
- `tests/harness/fake-discord.ts`:
    - per-shard event routing (guild events go to `(guild_id >> 22) % count`, DMs to shard 0;
      a no-op with one shard);
    - `recommendedShards`, `identifies`, and `authorization` on recorded calls.
- `tests/harness/bot.ts`: the `edge`, `edgeEnv` and `shards` options, plus
  `allowEdgeRefusals()`/`edgeOutput()`. A test fails if the edge refused something it didn't
  expect.
- `.github/workflows/test.yml`: the `test-edge` job (also with the aggressive cache sweep).
- `nix/monitoring/alerts.yml` + `alerts.test.yml`, `nix/monitoring.nix` (edge scrape job,
  `edgeMetricsPort`, the edge unit in the node exporter's systemd list),
  `nix/tests/monitoring.nix` (edge mode): session 2's files.
- `src/ShardHelper.ts`, the `ip!stats` command in `src/commands/fun.ts`.
- `tests/scenarios/message-tools.test.ts`: the `viewmsgsource` test change above.
- `src/Database.ts` (`getOrLoadData` shares in-flight loads), `src/Info.ts`
  (`myChannelPerms`), `index.ts` (autodelete, member events, `runEvent` takes a guild id).
- `plans/modernization.md`: Phase 7 (the better-sqlite3 / no-eval note) and Phase 8 (the
  rest of the port).
