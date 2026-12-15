// What the edge (src/edge) and the bot processes (src/transport/edge-gateway.ts,
// src/bot/connection.ts) say to each other, defined once for both sides: the intents, the
// gateway relay's messages, the REST proxy's refusal marker and the sockets' names.
//
// The gateway relay (gateway.sock) speaks newline-delimited JSON, one connection per bot
// process:
//   bot → edge  hello    this process's index, the number of processes, the intents
//   edge → bot  hello    the shard count and this process's shards (id % processes == index)
//   bot → edge  start    connect them, with this presence
//   edge → bot  started  they are connecting
//   edge → bot  event    one of a shard's events (@discordjs/ws's)
//   bot → edge  send     a gateway payload for a shard: presence updates (op 3) and member
//                        requests (op 8) only
// The bot's messages come from another process: the edge checks every field (gateway.ts).

import {
	GatewayIntentBits,
	type GatewayDispatchPayload,
	type GatewayPresenceUpdateData,
	type GatewaySendPayload,
} from "discord-api-types/v10";

/** The edge's unix sockets, in its socket directory (socket-path.ts). */
export type EdgeSocketName = "rest" | "gateway";

/** The intents the bot asks for, and the most the edge allows. */
export const INTENTS =
	GatewayIntentBits.Guilds |
	GatewayIntentBits.GuildMembers | // privileged
	GatewayIntentBits.GuildModeration |
	GatewayIntentBits.GuildExpressions |
	GatewayIntentBits.GuildMessages |
	GatewayIntentBits.GuildMessageReactions |
	GatewayIntentBits.DirectMessages |
	GatewayIntentBits.DirectMessageReactions |
	GatewayIntentBits.MessageContent; // privileged

/** What a bot process sends the relay. */
export type BotToEdge =
	| { t: "hello"; process: number; processes: number; intents: number }
	| { t: "start"; presence: GatewayPresenceUpdateData | null }
	| { t: "send"; shard: number; d: GatewaySendPayload };

/** One of a shard's events, as the relay passes it on. */
export type ShardEvent =
	| { event: "dispatch"; data: GatewayDispatchPayload }
	| { event: "ready"; data?: unknown }
	| { event: "hello" }
	| { event: "resumed" }
	| { event: "closed"; code: number }
	| {
			event: "heartbeat";
			latency: number;
			heartbeatAt?: number;
			ackAt?: number;
	  }
	| { event: "error"; message: string };

/** What the relay sends a bot process. */
export type EdgeToBot =
	| { t: "hello"; shardCount: number; shardIds: number[] }
	| { t: "started" }
	| ({ t: "event"; shard: number } & ShardEvent);

/**
 * The header on a REST response the edge's policy refused (403); its value is the refusal's
 * class, which the bot counts (interpunct_proxy_refused_total).
 */
export const REFUSED_HEADER = "x-interpunct-edge-refused";

/** The classes of REST refusals. */
export const REST_REFUSALS = ["route", "mention", "rate", "body"] as const;
export type RestRefusal = (typeof REST_REFUSALS)[number];

export function isRestRefusal(v: unknown): v is RestRefusal {
	return (REST_REFUSALS as readonly unknown[]).includes(v);
}
