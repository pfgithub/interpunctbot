// @discordjs/core's Client over the edge: the gateway events of this process's shards
// (./edge-client.ts, EdgeGateway) and REST through the edge.
//
//   core.on(GatewayDispatchEvents.MessageCreate, ({ data, api, shardId }) => …)
//
// Handlers read raw payloads and our own state (./guilds.ts).

import { Client as CoreClient } from "@discordjs/core";
import type { REST } from "@discordjs/rest";
import type { EdgeGateway } from "./edge-client";

export type Core = CoreClient;

export function createCore(rest: REST, gateway: EdgeGateway): Core {
	return new CoreClient({ rest, gateway });
}
