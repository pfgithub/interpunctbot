// @discordjs/core's Client over the edge: the gateway events of this process's shards
// (./edge-gateway.ts, EdgeGateway) and REST through the edge.
//
//   core.on(GatewayDispatchEvents.MessageCreate, ({ data, shardId }) => …)
//
// REST calls go through src/transport/discord-rest.ts, by route (lint refuses the handlers' `api`).
//
// Handlers read raw payloads and our own state (./guilds.ts).

import type { Client as CoreClient } from "@discordjs/core";

/**
 * The client (made in src/bot/connection.ts), without `rest` and `api`: REST calls go
 * through src/transport/discord-rest.ts, by route.
 */
export type Core = Omit<CoreClient, "rest" | "api">;
