# D2: drop discord.js's `Client` and its caches

Branch `claude/cleanup-D2`, from `main` at `260a1899`.

The bot talks to Discord only through `@discordjs/core` (`core.api`, `core.rest`) and `GuildState`. The edge relays the gateway over its unix socket as before. `discord.js` is no longer a dependency.

## Commits

| commit     | what                                                                                                                                                                                                                         |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `99b0f048` | SlashCommandManager's REST calls and sync use `core.rest`. The application id comes from READY (`GuildState.applicationId`), not `client.user`. `RawFile` comes from `@discordjs/rest`.                                      |
| `6871f2e9` | Tests: pin the error reporting channel (a malformed setting is reported there, with no pings; SQLite only). Nothing tested it before.                                                                                        |
| `54be103d` | Autoban, the error channel, `delete_message` timed events and the guild-deletion check (`inCache` is now `GuildState.has`, `isBotInGuild` uses `core.rest`) are on core and GuildState.                                      |
| `136642b6` | Tests: pin the gateway connection metrics across a reconnect (`FakeDiscord.dropGateway()`): one more `ready`, at least one `reconnecting`, `interpunct_gateway_ready` stays 1, and the bot's ready handlers don't run again. |
| `76d0c445` | The `Client` goes. `EdgeGateway` and `createRest()` replace it, plus the active-users counter. ShardHelper, stats, presence, heartbeat and metrics read them. discord.js and `@discordjs/collection` are removed.            |
| (docs)     | This report and `plans/modernization.md`.                                                                                                                                                                                    |

There are no moves, so no move-only commits. `src/transport/cache.ts` is deleted, and `src/transport/active-users.ts` is new; it keeps the activity tracking that the member sweep used.

## What moved where

- **Gateway:** `EdgeGateway` (`src/transport/edge-client.ts`) is the edge connection. It is also the `Gateway` that `@discordjs/core`'s `Client` takes: `getShardCount`, `send`, and `"dispatch"`. It tracks each shard the way discord.js did. A shard is ready after READY, once a `GUILD_CREATE`/`GUILD_DELETE` has arrived for every guild READY listed, or 15 s after the last one. `"ready"` fires the first time every shard is ready. A close code is reported as `"disconnected"` if discord.js counted it unrecoverable, otherwise as `"reconnecting"`. Ping is the average heartbeat latency, -1 before the first heartbeat. Dispatches reach core's handlers before the readiness check runs, so the `"ready"` handlers see every guild.
- **REST:** `createRest()` builds the `@discordjs/rest` client that discord.js built: API v10, the same undici-6 shim to the edge's socket, and the placeholder token that the edge replaces.
- **index.ts:** `ready` is now `gateway.on("ready")`. The discord.js `warn` log is gone. So is the `disconnect` handler, which listened for an event discord.js 14 never emits. `guildDeletionDeps` uses GuildState and `core.rest`.
- **bot.ts:** builds the gateway, REST, core and GuildState. The restart report, timed events, heartbeat files (`gateway.readyShards()`, `gateway.shardCount`) and metrics hooks read the gateway. The client's `allowedMentions: { parse: [] }` default applied only to sends through discord.js structures. After D1 the error channel was the last of those, and it now sets `allowed_mentions` itself, so dropping the default changes no request.
- **Presence** (`src/events/activity.ts`): one op 3 per shard of the process.
- **ip!stats** (`src/ShardHelper.ts`): each process reports its shard ids, `guildState.size` and a user count (below). `initProcessStats` takes a function, and `processStats`/`getGuilds` no longer take a client.
- **config.ts:** `Snowflake` comes from `discord-api-types`.
- **fun/eval:** it never used the client; only its documented fake input `client.guilds.cache.size` mentions it, and that answer comes from GuildState.

## Output differences

- **Identify and presence payloads:** byte-identical. I captured both on the fake's wire before and after. The identify presence is `online` with no activities, and the update sends `{ activities: [{ type: 3, name: "ip!help on N servers", url }], afk: false, since: null, status }`.
- **Registration dump** (`registration-order.test.ts` snapshot): unchanged. **`website/dist`:** see Checks.
- **ip!stats "Serving about N users":** discord.js counted its user cache. That cache held the users active in the last 30 minutes, the bot, and every member from a `GUILD_CREATE` until the next 10-minute sweep. The count is now the users active in the last 30 minutes plus the bot. This is the cache's steady state without the sweep lag. The tests mask this number. Every other stats line (servers, per-shard counts, shards, uptime) and ping, `members` and the member counts read the same numbers as before.
- **No more `GET /gateway/bot` from the bot at login.** discord.js called it through the edge before starting. The edge already tells each process its shards and the shard count.
- **Logs:** no `discord.js warning` lines.
- **Removed environment variables:** `INTERPUNCT_CACHE_SWEEP_S`/`INTERPUNCT_CACHE_ACTIVE_S` configured the member/user sweep, which no longer exists. CI's Postgres job and `quickrank-uncached.test.ts` stopped setting them. That test's input changed only in that env, and its comment now says why members are never cached.

## Memory

Bot-process heap after a forced GC, measured with 0 and with 3,000 guilds; each guild has 15 channels, 15 roles and 25 members. The bot runs behind the edge on the fake, using the scenario harness's `startBot`, with `--expose-gc` and a preload that GCs and samples every second. The script wasn't committed; it's the same setup as `edge-memory.test.ts`. "Swept" means `INTERPUNCT_CACHE_SWEEP_S=1 INTERPUNCT_CACHE_ACTIVE_S=1`, which is the state discord.js reached after its 10-minute member sweep.

|                                 | heap, 0 guilds | heap, 3,000 guilds | heap per guild | RSS, 3,000 guilds | RSS per guild |
| ------------------------------- | -------------: | -----------------: | -------------: | ----------------: | ------------: |
| before (`260a1899`), at startup |        34.6 MB |           166.0 MB |       44.84 KB |            374 MB |       79.0 KB |
| before, after the member sweep  |        34.6 MB |           128.1 MB |       31.92 KB |            366 MB |       75.0 KB |
| after (`76d0c445`)              |        26.6 MB |            47.2 MB |        7.03 KB |            194 MB |       24.9 KB |

The per-guild heap is down 84 % from startup and 78 % from the swept state. At 3,000 guilds, the process uses ~80–120 MB less heap and ~180 MB less RSS. The remaining 7 KB is GuildState (`scripts/guildstate-memory.mjs` measures it alone at ~8 KB per guild with similar guilds) plus the active-user map.

## Process 0, shards and timed events

Process 0 still runs the timed-event scheduler, the retention sweeps and the guild-deletion sweep. A stored timed event is a REST call (`core.rest`) or a feature handler; neither needs the guild's cache. For a guild that lives on another process, `inCache` (`GuildState.has`) is false in process 0, as `client.guilds.cache` was. The check then falls through to `GET /guilds/:id`, as before. The two-process tests (`edge-shards.test.ts`: ip!stats across processes) and the edge-shard tests pass.

## Checks

- Every commit was checked in a separate worktree with its own `npm ci`: `npm test` (SQLite), `npm run lint`, `npm run knip` and `npm run format:check`. `99b0f048`: 117 files, 1,142 passed, 1 skipped. `54be103d`: 118 files, 1,143 passed, 1 skipped (it includes `6871f2e9`'s test). `136642b6` and `76d0c445`: 118 files, 1,144 passed, 1 skipped.
- The new pin tests (`error-channel`, the metrics reconnect test) passed on `main` (discord.js) before the change.
- At `76d0c445`: Postgres 16 (`TEST_PG_URL`, local server; CI's env, which no longer sets the sweep variables): 118 files, 1,145 passed, 1 skipped (the SQLite-only error channel test). `npm run website:build` builds, and its link check passes (250 pages). `website/dist` is byte-identical (`diff -r`) to the build of `main` at `260a1899`. `nix build .#default` builds.
- The NixOS VM test (`nix build .#checks.x86_64-linux.vm`, the edge plus 2 bot processes on Postgres against the smoke fake) passes under TCG emulation (no KVM here; about 4 minutes). Every subtest passed, including the heartbeat ping. The shard closes (1006) at the end come from the smoke fake exiting after its check, as the test expects. One log change: "Gateway through the edge" is now logged once the edge has started the shards, which can be after "Ready". Before, it was logged at the edge's hello.
- `main` merged at `609d969b` (F2: per-process settings caches, `Database.forget` on GuildState left/joined), with no conflicts. Checks on the merge (`7243cf8d`): SQLite 119 files, 1,148 passed, 1 skipped; Postgres 16 119 files, 1,149 passed, 1 skipped; lint, knip and format:check clean.

## Follow-ups for D3

- `src/events/errorChannel.ts`: only the process that has the error channel's guild sends there. Others log a warning, as before. With core, any process could send, which would fix the old "does not work with sharding" note. That is a behaviour change, so it's left to its own task. `logError`'s `ErrorWithID.errorCode` is always `undefined` in the one caller (pinned).
- `src/events/activity.ts`: commented-out code (bots.discord.pw, the `shardCount` lines) and a `guildCount` comment are older than this task.
- `WAIT_GUILD_MS` (15 s) is the bot's own timer now, so tests with `timerScale` shorten it. That only matters if READY lists a guild whose `GUILD_CREATE` never comes; the fake always sends them.
- `src/ShardHelper.ts` is named after discord.js's ShardingManager helpers. It only collects ip!stats across processes now, so something like `processStats.ts` would fit (a move, in its own commit).
- Plain comments that compare to discord.js (`discord.js's member.displayName`, `Role.comparePositions` and others) are still accurate descriptions; D3 can keep or reword them.
