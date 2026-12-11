// The adapter for moving off discord.js's Client (Phase 6, stage 3): an @discordjs/core
// Client over the same dispatch stream and REST client that discord.js uses. Handlers move
// here one at a time; until the last one has moved, discord.js keeps running next to it.
//
//   core.on(GatewayDispatchEvents.MessageCreate, ({ data, api, shardId }) => …)
//
// Events arrive before discord.js has applied them to its caches (they come from its "raw"
// event), so a ported handler reads raw payloads and our own state (./guilds.ts), not
// discord.js structures.

import { EventEmitter } from "events";
import { Client as CoreClient } from "@discordjs/core";
import type * as Discord from "discord.js";
import type { GatewaySendPayload } from "discord-api-types/v10";

/** @discordjs/core's Gateway: getShardCount, send, and "dispatch" events (data, shardId). */
class DiscordJsGateway extends EventEmitter {
	constructor(private client: Discord.Client) {
		super();
		client.on(
			"raw",
			(packet: { op?: number; t?: string | null }, shardId: number) => {
				if (packet.op === 0 && packet.t)
					this.emit("dispatch", packet, shardId);
			},
		);
	}
	getShardCount(): number {
		return this.client.options.shardCount ?? 1;
	}
	send(shardId: number, payload: GatewaySendPayload): void {
		this.client.ws.shards.get(shardId)?.send(payload);
	}
}

export type Core = CoreClient;

export function createCore(client: Discord.Client): Core {
	// discord.js's REST is @discordjs/rest's REST (the same instance: same rate limits, and
	// through the edge when the bot runs behind one)
	return new CoreClient({
		rest: client.rest,
		gateway: new DiscordJsGateway(client),
	});
}
