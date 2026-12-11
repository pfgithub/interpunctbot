# Review of D2: drop discord.js's `Client` and its caches

_2026-12-11. Independent review of `claude/cleanup-D2` at `305a871d` (main merged at `609d969b`). Branch `claude/cleanup-D2-review`, based on it, adds a pinning test and one fix._

**Verdict: BETTER than main, with one must-fix. It is fixed on this branch.**

The bot now runs on `@discordjs/core`, `@discordjs/rest` and `GuildState`, and `discord.js` is gone from the dependencies. Heap per guild is down from ~45 KiB to ~7 KiB, and nothing user-facing changed except the four named differences. `EdgeGateway` follows discord.js's shard handling closely, and in two places it is more correct (below). One case regressed: a shard that resumed during its startup wait for guilds never became ready, so the process's `ready` never came. That is fixed in `b6d9120`.

## Must-fix (done on this branch)

1. **A shard that resumes while it waits for its guilds is never ready.** A shard can close after READY but before all its GUILD_CREATEs have come: a 1006, a missed heartbeat ack, or op 7 during the identify burst. `EdgeGateway` dropped the wait on `closed`, and `resumed` then set `shard.ready = true` without `shardReady`/`ready`. The process's `ready` never fired, so these never started: the slash sync, `reportRestart`, the timed events, the retention and deletion sweeps, `updateActivity` and the heartbeat files. The heartbeat files decide the uptime alert. The `interpunct_gateway_ready` gauge also stayed 0. discord.js kept its 15 s `readyTimeout` running across the close (`WebSocketShard.checkReady`, not cleared on `Closed`), so on main the bot was ready 15 s after the last guild.
    - `17bbe56` adds `tests/unit/edge-gateway.test.ts`, a unit test over a stand-in edge socket. It pins today's lifecycle and has this case as a `KNOWN BUG:` test.
    - `b6d9120` fixes it. A close stops the timer but keeps the missing guilds. RESUMED waits again, for the replayed GUILD_CREATEs or 15 s. A fresh READY replaces the missing guilds as before. The test now checks that the shard is ready 15 s after the replayed guild and that `ready` comes once.

## 1. Gateway and shard lifecycle

I compared `EdgeGateway` with discord.js 14.28's `WebSocketManager`/`WebSocketShard` (main's `node_modules`):

| case                                     | discord.js (main)                                                                                                                  | `EdgeGateway`                                                                                                         |                               |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| READY with guilds                        | WaitingForGuilds; ready once every guild has a GUILD_CREATE/GUILD_DELETE, or 15 s after the last one                               | same; the timer restarts at each guild                                                                                | same                          |
| READY with no guilds                     | `onReadyPacket` → `checkReady` runs before the READY dispatch reaches `raw`, so `ready` handlers ran before `GuildState` saw READY | dispatch first, then the check                                                                                        | better                        |
| ready once                               | `checkShardsReady` returns if the manager is Ready                                                                                 | `allReady` guard                                                                                                      | same                          |
| resume after ready                       | status Ready, `shardResume`                                                                                                        | `resumed`, in `readyShards()`                                                                                         | same                          |
| reconnect, invalid session (fresh READY) | WaitingForGuilds again, `shardReady` again, no second `ready`                                                                      | same                                                                                                                  | same                          |
| close codes                              | `UNRECOVERABLE_CLOSE_CODES`: 4004, 4010, 4011, 4012, 4013, 4014 → `shardDisconnect`, else `shardReconnecting`                      | the same set                                                                                                          | same                          |
| guild unavailable at startup             | counts when its GUILD_CREATE/GUILD_DELETE comes, else the 15 s timeout                                                             | same; `GuildState` keeps READY's guilds as unavailable, as `guilds.cache` did, so ip!stats' server count is unchanged | same                          |
| GUILD_CREATE after ready                 | plain event                                                                                                                        | plain event                                                                                                           | same                          |
| shard that never gets READY              | never ready                                                                                                                        | never ready                                                                                                           | same                          |
| close during the guild wait, then resume | the timer keeps running, so the shard is ready after it (even while still closed)                                                  | never ready (fixed: waits again after RESUMED)                                                                        | **regression, fixed**         |
| close during the wait, unrecoverable     | ready after 15 s while dead                                                                                                        | not ready                                                                                                             | acceptable: the shard is dead |
| ping                                     | the average of shard pings, -1 each before a heartbeat                                                                             | same formula                                                                                                          | same                          |
| `interpunct_gateway_ready`               | manager status, sticky once Ready                                                                                                  | `allReady`, sticky                                                                                                    | same                          |

**Start twice or never?** `ready` is emitted once (`allReady`). Its listeners are `bot.ts`'s, then `index.ts`'s, in the same order as main because `bot.ts` is imported first. `beat` is registered once too. "Never" was only the resume case above; a process with no shards never was ready on main either.

**Identify and presence payloads:** byte-identical. I ran a scratch scenario on main and on D2 that records `t.discord.identifies` (token masked) and the last op 3, and the JSON outputs are identical, key order included. The only wire difference is one fewer `GET /gateway/bot`, from the edge's own calls.

The new unit test pins all of the above except the discord.js comparison itself.

## 2. Process 0, 2-process and edge-shard tests, VM

- `edge-shards.test.ts` (ip!stats across processes), `data-deletion-processes.test.ts` (process 0's sweep asking Discord for a guild that's on process 1) and the timed-event tests pass in the full runs below.
- The NixOS VM test (`nix build .#checks.x86_64-linux.vm`: the edge and 2 bot processes on Postgres against the smoke fake) passes at the review head. There's no KVM here, so it ran under TCG with `--option system-features "kvm nixos-test …"`, in 267 s. All 10 subtests pass, among them both shards' Ready, the bot answering, metrics per process and the heartbeat ping. The edge's `ECONNREFUSED 127.0.0.1:47000` and one "Bad Gateway" in the log come after the smoke fake exits, which `vm.nix:188` expects.

## 3. Difference 1: "Serving about N users"

On the fake, with 10 guilds of 25 members and one ip!stats right after startup, main says **261** and D2 says **2**. The fake puts every member in GUILD_CREATE.

Real Discord doesn't. The bot has no `GUILD_PRESENCES` intent (pinned in `boot.test.ts`), and Discord's docs say that without it GUILD_CREATE's `members` holds only the bot and users in voice channels. So in production, main's count was the users active in the last 30 minutes, the bot, and leftovers kept until the next 10-minute sweep. The leftovers are the voice users from startup, the members of op 8 chunks (role counts) and the authors of referenced messages. D2's number is main's swept state without those leftovers. It drops only in the first ≤10 minutes after an op 8 fetch or a restart, and by roughly those leftovers. I couldn't check this against production.

**Acceptable.** It's an "about" figure that was already the recent-activity count. If the owner wants "users" to mean everyone in the bot's servers, `GuildState` already keeps each guild's `memberCount`, so a sum is cheap. That would be a deliberate change of number, in its own task.

## 4. Difference 2: no `GET /gateway/bot` from the bot

The bot never used the answer. The edge's sharding strategy already gave discord.js the shard ids and count. In D2 the edge says them in its `hello` (`shardCount`, `shardIds`), and those come from the edge's own `GET /gateway/bot` (`src/edge/gateway.ts`, `getShardCount`, or `totalShards`). The edge also owns the gateway URL (`@discordjs/ws`), the identify throttling across processes (`max_concurrency`, `getThrottler`) and the session-start budget metrics (refreshed every 10 min). Nothing regressed.

Nit: the edge's REST policy still allows `GET /gateway/bot` for bot processes (`src/edge/policy.ts:41`), which no longer call it. Removing it would tighten the policy; that's its own task.

## 5. Error channel and guild-deletion deps with 2 processes

- **Error channel:** I ran a scratch 2-process scenario on main and on D2. The error channel's guild is on shard 1, and a malformed setting is read in a guild on each shard. Both send exactly one report, from process 1, with `allowed_mentions: { parse: [] }`. Process 0 logs `could not send to the error reporting channel` on both. Only the text after `err=` differs: main's is `TypeError: Cannot read properties of null (reading 'send')`, D2's is `the channel isn't on this process's shards`.
- **Guild deletion:** `inCache` = `GuildState.has` and `isBotInGuild` = `core.rest.get(Routes.guild)`. `data-deletion-processes.test.ts` covers process 0 asking Discord for a guild on process 1, and it passes on both databases. One improvement: `GuildState` forgets a shard's guilds on a fresh READY, but discord.js kept stale guilds from before the reconnect in `guilds.cache`, which could make `inCache` true for a guild the bot had left.

## 6. Memory

Reproduced with the worker's method: the scenario harness's `startBot`, 0 and 3,000 guilds (15 channels, 15 roles, 25 members each), `--expose-gc` and a preload that GCs and samples every second, read 8 s after Ready:

|                  | heap, 0 guilds | heap, 3,000 | heap per guild | RSS, 3,000 |
| ---------------- | -------------: | ----------: | -------------: | ---------: |
| main (`f0ca987`) |       36.2 MiB |   167.6 MiB |       44.9 KiB |    268 MiB |
| D2 (`305a871`)   |       27.2 MiB |    47.8 MiB |        7.0 KiB |    143 MiB |

The heap figures match the report (44.8 → 7.0 KB per guild, 166 → 47 MB). RSS is lower than the report's on both sides; RSS depends on the machine, but the ratio is similar.

## 7. Leftovers

- `package.json`: no `discord.js` and no `@discordjs/collection`. `package-lock.json` has no `node_modules/discord.js`. `@discordjs/collection` stays only as a dependency of `@discordjs/rest` and `@discordjs/ws`. `INTERPUNCT_CACHE_*` appears nowhere outside `plans/progress`. `nix/` and the CI workflow are clean.
- `src/`: only descriptive comments ("as discord.js's X") and fun/eval's documented fake input `client.guilds.cache.size`, which is user-visible text and should stay. `src/events/activity.ts:50-52` has commented-out `client.` lines; the worker listed them for D3.
- Nits for D3:
    - `tests/harness/no-network.cjs:93-121`: the discord.js undici branch is dead now (`resolveFrom("discord.js")` is always undefined), and the comment at :93 names discord.js.
    - `tests/scenarios/interaction-replies.test.ts:110`: the test is named "discord.js reads the echoed replies without errors"; it now checks that the bot does.
    - `tests/harness/fake-discord.ts:725,2688`: comments about discord.js caching and `GuildMemberRoleManager`.
    - `plans/framework.md:36`: the inventory row for transport lists `cache.ts` and "core over discord.js's dispatch stream". It's an inventory of the old code, so leaving it is fine, but `:494` could say D2 is done.
- `README.md`, `CLAUDE.md` and `tests/README.md` are updated and accurate.

## Smaller notes (no change needed)

- The application id now comes from READY's `application.id`, not `client.user.id`. They are equal for this bot.
- `WAIT_GUILD_MS`'s timer isn't `unref()`'d (discord.js's was). It's harmless in a long-running process.
- The KNOWN BUG commit's suite: it adds only the unit file to the D2 head, whose suite passed. I ran the full suite at the fix commit, not at the KNOWN BUG commit.

## DOC2

`claude/cleanup-DOC2` (`e220d55`) and D2 change no files in common, and `git merge-tree` of the two merges cleanly. I see no semantic overlap: DOC2 is docs text, the framework docs and sitegen, and D2 doesn't touch those.

## Checks

| what                                                   | D2 head `305a871`                              | review head                                                                       |
| ------------------------------------------------------ | ---------------------------------------------- | --------------------------------------------------------------------------------- |
| `npm test`, SQLite                                     | 119 files, 1,148 passed, 1 skipped             | 120 files, 1,158 passed, 1 skipped                                                |
| `npm test`, Postgres 16 (CI's env, no sweep variables) | 118 + 1 skipped files, 1,149 passed, 1 skipped | 119 + 1 skipped files, 1,159 passed, 1 skipped                                    |
| `npm run lint`, `knip`, `format:check`                 |                                                | clean                                                                             |
| `npm run website:build`                                |                                                | builds, link check OK (250 pages); `website/dist` identical (`diff -r`) to main's |
| `nix build .#default`                                  |                                                | builds                                                                            |
| `nix build .#checks.x86_64-linux.vm`                   |                                                | passes (10 subtests, TCG)                                                         |
