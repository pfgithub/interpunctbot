# Review of U1: `@discordjs/ws` 1 → 2, `undici` 6 → 8

Reviewed `claude/cleanup-U1` at `02e7dd3` against `origin/main` (`9557b3e`). The review branch `claude/cleanup-U1-review` adds only this file. No code changes were needed.

**Verdict: BETTER than main. No must-fix items.**

## Checks run

| check                                                  | result                                                         |
| ------------------------------------------------------ | -------------------------------------------------------------- |
| `npm test` (SQLite)                                    | 522 passed                                                     |
| `TEST_PG_URL=… npm test` (Postgres 16)                 | 522 passed                                                     |
| `npm run lint`, `npm run knip`, `npm run format:check` | clean                                                          |
| `nix build .#default`                                  | builds                                                         |
| `npm ls`                                               | no invalid, missing or peer problems                           |
| standalone bridge script (below)                       | JSON, multipart, reason header, 4xx, timeout all correct       |
| planted typos in the usage dashboard                   | label-name typo caught; typo inside a regex alternation missed |

Tests ran on Node 22.23 here (undici 8 needs ≥ 22.19). Production is on Node 24.

## 1. `@discordjs/ws` 2

I compared the installed `@discordjs/ws` 1.2.3 (nested under discord.js) with 2.0.4, both in `dist/index.js`.

- **Positional events.** The v2 `SimpleShardingStrategy` forwards each shard event as `manager.emit(event, ...args, shardId)`. Shards emit `ready(payload.d)`, `dispatch(payload)`, `hello()`, `resumed()`, `closed(code)`, `heartbeat({ackAt, heartbeatAt, latency})` and `error(Error)`. Every listener in `src/edge/gateway.ts` matches these, and the relay keeps the v1 payload contents (`data` for dispatch is still the whole gateway payload).
- **SocketError.** In v1, `onError` swallowed the four network codes and emitted any other error as `error`. In v2, `onError` emits `socketError` for every error. The edge listener copies v1 exactly: it drops those four codes and relays the rest through the same `relayError`. Correct.
- **Unchanged:** `SimpleIdentifyThrottler` (byte-identical: `shardId % maxConcurrency`, 5 s window), `buildIdentifyThrottler(manager)`, `retrieveSessionInfo`/`updateSessionInfo`, defaults `encoding: "json"` and `compression: null`, and `useIdentifyCompression: false`, so identify isn't compressed. The socket is still the `ws` package (`shouldUseGlobalFetchAndWebSocket()` is false on Node), so `connection.pause()/resume()`, which the backpressure code uses, still exist. The shared throttler and the M1 identify-budget metric (`GET /gateway/bot` through the edge's own `REST`) don't depend on the ws version.
- **Upstream behaviour change, not mentioned in the worker's report (nit, documentation only).** v2's `onError` sets `failedToConnectDueToNetworkError = true` for _every_ socket error. v1 set it only for the four network codes. As a result, after a non-network websocket error (a protocol error such as an invalid frame or an oversized payload) followed by an unexpected close code, v2 **re-identifies** where v1 resumed. Network errors re-identify in both versions. Such errors are rare, so the effect is an occasional extra identify against the session-start budget. The edge can't change this without patching the library. The report's line "resume handling is the same code in both versions" is slightly too strong.

## 2. undici 8

- **Upstream paths.** The edge has three:
    1. The REST proxy: `request(…, { dispatcher: upstreamAgent })` with `Agent({ allowH2: false })`. This is its only `request()` call.
    2. The gateway's `GET /gateway/bot` and the manager's `fetchGatewayInformation`.
    3. The bot's REST.

    Paths 2 and 3 go through `@discordjs/rest`, whose undici 6 negotiates only HTTP/1.1. Path 3 additionally passes `Dispatcher1Wrapper`, which forces `allowH2: false`, and reaches a unix socket over plain HTTP. HTTP/1.1 is kept everywhere.

- **The bridge (`Undici6Dispatcher`).** undici 6's top-level `request()` calls `fn.call(dispatcher, {...opts, origin, path, method}, handler)`, so `dispatcher` reaches `dispatch`, where undici 8's `DispatcherBase` throws. Stripping it is right. `@discordjs/rest` builds multipart bodies with the _global_ `FormData` (`new FormData()` and `Blob` parts with filenames), which undici 8's `isUndiciFormData` refuses, so the copy is needed. It keeps filenames and content types because iterating yields `File`s and `append(name, file)` keeps `file.name`. JSON bodies are strings and pass through untouched.

    I verified the bridge with a standalone script: `REST` (undici 6) → `Undici6Dispatcher(Agent(socketPath))` → an HTTP server on a unix socket. Results:
    - JSON POST: correct body, content type and length.
    - Multipart: two files (PNG with a sniffed type, text with an explicit type) plus `payload_json`, with `filename=` and `Content-Type` on each part.
    - `X-Audit-Log-Reason`: arrives URI-encoded, as before.
    - A 400 becomes a `DiscordAPIError` with the code.
    - The `timeout` abort works.
    - The server saw HTTP/1.1.

- **Robustness.** It relies on two public behaviours, `Dispatcher1Wrapper` (exported in undici 8) and `opts.dispatcher` being left in by undici 6, plus one `instanceof globalThis.FormData` check. If undici 6 stops leaking `dispatcher`, the strip is a no-op. If `@discordjs/rest` moves to undici ≥ 7, the wrapper passes new-style handlers through untouched. A break would show at once: the upload and REST scenario tests all run through the bridge (the worker saw them fail before the FormData fix). The lockfile pins the exact versions for CI and nix, so I don't think tighter ranges in `package.json` are needed. If you prefer belt and braces, pinning `undici` to `~8.14` until D2 would be harmless.
- **Lockfile.** Two copies each of ws (1.2.3 under discord.js, 2.0.4 top level) and undici (6.29.2 under discord.js and under `@discordjs/rest`, 8.14.1 top level), plus a nested `@discordjs/collection` 2.1.1 under discord.js's ws (discord.js itself holds 1.5.3). All are forced by discord.js 14 and `@discordjs/rest` and end with D2. The ws upgrade also removes the old second copy of ws 2 under `@discordjs/core`.

## 3. Security

- `ALLOWED_INTENTS`, `src/edge/policy.ts`, the op 3/op 8 send filter and the member-request cap are untouched.
- In the REST proxy, only the `dispatcher` line was added. The upstream URL is still built from the bot's path after `normalizePath` matched it. `DROP_HEADERS` still removes hop-by-hop headers and `authorization`, which is re-added from the edge's token only on routes that use auth. undici 8's header validation (`transfer-encoding`, `keep-alive`, `upgrade`, `connection`, `expect`) is the same as undici 6's. With `allowH2: false` no HTTP/2 framing or pseudo-headers are involved, so the change opens no path around the policy.
- The token stays in the edge. The bot's `Undici6Dispatcher` only reaches `rest.sock`, and the bot still sends its placeholder token. No new log line includes headers or options. The new `relayError` logs only `error.message`, as before.

## 4. Relay protocol and `EdgeStrategy`

- The relay messages and their fields are unchanged.
- `EdgeStrategy` now takes its types from discord.js's `buildStrategy` option, so it is typed against discord.js's ws 1. It emits the v1 event names (`dispatch`, `ready`, `hello`, `resumed`, `closed`, `heartbeat`, `error`) with v1's object payloads through one typed `emit`.
- The status constants (Idle 0, Connecting 1, Ready 3) match ws 1's `WebSocketShardStatus`. Runtime behaviour is identical.
- Resume and reconnect on the bot side are unchanged. When a bot process leaves, the edge still destroys its shards, so the next process identifies afresh.

## 5. The M1 nits

- **Relay close.** `onRender` returns an unsubscribe function. The relay's `server.on("close")` clears both intervals and closes the `GuildCounter`. A unit test covers it. Fine.
- **`result="refused"`.** It is a single fixed label value, set only on the callback route and only for an interaction the tracker holds as pending, so it is bounded. Every policy refusal on that route counts (route, body, mention, rate cap). Like `error`, it settles the interaction, so a later retry that succeeds isn't counted as `ok`. That is consistent with how `responded` treats any first answer. Unit and scenario tests cover it.
- **Selector check.** I planted two typos in `interpunct-usage.json`:
    - `key` → `kye` (a label-name typo): **caught**, and the test names the selector.
    - `|autodelete|` → `|autodelte|` inside the `metric=~"(ticket|…)_30d"` alternation: **missed**, because the regex still matches the other alternatives.

    Expressions containing `or vector(0)` are skipped entirely, and recording rules and alerts aren't checked. These are nits for a follow-up: checking each alternative of a plain `a|b|c` alternation separately, and checking `or vector(0)` expressions without requiring a match, would close most of the gap.

## 6. `tests/harness/no-network.cjs`

The blocking is done at `net.Socket.prototype.connect`, which every undici copy reaches (`net.connect`, and `tls.connect` through `TLSSocket`, a subclass of `Socket`). Every outgoing non-local connection is therefore still refused, whichever undici makes it.

The fetch _stub redirect_ now patches both the top-level undici and discord.js's nested copy. Resolving undici from `dirname(require.resolve("discord.js"))` finds `node_modules/discord.js/node_modules/undici`, which is what discord.js requires for attachment downloads. `@discordjs/rest`'s nested undici is used only for `request()` to the edge socket, never `fetch`, so it needs no patch. Correct.

## Must-fix

None.

## Nits / follow-ups (not blocking)

1. In `plans/progress/cleanup-U1.md`, note the v2 re-identify-after-socket-error behaviour change (section 1).
2. Selector check: catch typos inside regex alternations and in `or vector(0)` expressions (section 5).
3. `nix/tests/monitoring-fixtures/edge.prom` still has the old HELP text (the worker already listed this).
4. Optional: pin `undici` to `~8.14` until D2. Not needed while the lockfile and the scenario tests guard the bridge.
