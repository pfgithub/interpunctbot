// The edge's Prometheus metrics: GET /metrics on 127.0.0.1:INTERPUNCT_EDGE_METRICS_PORT
// (nix/monitoring.nix scrapes it as job "interpunct-edge"). Separate from the bot's
// src/observability/bot-metrics.ts on purpose: the edge stays small, and a compromised bot can't hide the
// edge's counts (alerts read the refusal counters from here).
//
// Labels are code-defined only (reasons, route templates, shard ids, interaction types):
// no ids, no content. Each metric keeps at most 500 label combinations (src/lib/prometheus.ts).

import type http from "http";
import { logger, type Logger } from "../observability/log";
import {
	Counter,
	Gauge,
	Histogram,
	Registry,
	serveMetrics,
} from "../lib/prometheus";
import { MINUTE } from "../lib/time-units";
import { REST_REFUSALS } from "../edge-protocol/protocol";

/** Label combinations per metric before "_other": the edge's labels are few (shards, routes). */
const MAX_SERIES = 500;
const registry = new Registry(MAX_SERIES);

/**
 * How long Discord lets an interaction be answered (its token's lifetime): the edge counts
 * one without an answer by then as unanswered (./interactions.ts).
 */
export const INTERACTION_LIFETIME_MS = 15 * MINUTE;

/** Every refusal, REST or gateway: the one counter the refusal alerts read. */
export const refused = new Counter(
	registry,
	"interpunct_edge_refused_total",
	"Requests the edge refused, by reason (route, mention, rate, body: REST; gateway: a gateway message from a bot process), method and route template (`_unmatched`: not on the allowlist; `_gateway` for gateway messages).",
	["reason", "method", "route"],
);
for (const reason of REST_REFUSALS)
	refused.inc({ reason, method: "_unmatched", route: "_unmatched" }, 0);
refused.inc({ reason: "gateway", method: "_gateway", route: "_gateway" }, 0);
/** A gateway message the relay refused. */
export function refusedGateway(): void {
	refused.inc({ reason: "gateway", method: "_gateway", route: "_gateway" });
}
export const restForwarded = new Counter(
	registry,
	"interpunct_edge_rest_requests_total",
	"REST requests the edge forwarded to Discord, by status class.",
	["status"],
);
export const mentionsCapped = new Counter(
	registry,
	"interpunct_edge_mentions_capped_total",
	"Messages sent without their pings because the channel reached the mention cap.",
);
mentionsCapped.inc({}, 0);
export const shardReady = new Gauge(
	registry,
	"interpunct_edge_shard_ready",
	"1 while the shard's gateway connection is ready.",
	["shard"],
);
export const shardPing = new Gauge(
	registry,
	"interpunct_edge_shard_ping_seconds",
	"Last gateway heartbeat round trip.",
	["shard"],
);
export const shardEvents = new Counter(
	registry,
	"interpunct_edge_shard_events_total",
	"Shard connection events: ready, resumed, closed.",
	["shard", "event"],
);
export const backpressurePauses = new Counter(
	registry,
	"interpunct_edge_backpressure_pauses_total",
	"Times the edge paused reading the shards because a bot process fell behind.",
);
backpressurePauses.inc({}, 0);
export const botConnections = new Gauge(
	registry,
	"interpunct_edge_bot_connections",
	"Bot processes connected to the gateway relay.",
);
botConnections.set({}, 0);
export const restDuration = new Histogram(
	registry,
	"interpunct_edge_rest_duration_seconds",
	"Time from forwarding a REST request until Discord's response headers, by method and route template.",
	[0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30],
	["method", "route"],
);
export const sessionStartRemaining = new Gauge(
	registry,
	"interpunct_edge_session_start_remaining",
	"Gateway identifies (session starts) left in the current window, from GET /gateway/bot.",
);
export const sessionStartTotal = new Gauge(
	registry,
	"interpunct_edge_session_start_total",
	"Gateway identifies allowed per window (usually a day), from GET /gateway/bot.",
);
export const sessionStartReset = new Gauge(
	registry,
	"interpunct_edge_session_start_reset_timestamp_seconds",
	"When the identify budget resets (Unix seconds), from GET /gateway/bot.",
);
export const guilds = new Gauge(
	registry,
	"interpunct_edge_guilds",
	"Guilds per shard (READY's list plus joins, minus removals), unavailable ones included.",
	["shard"],
);
export const guildsUnavailable = new Gauge(
	registry,
	"interpunct_edge_guilds_unavailable",
	"Guilds per shard that are currently unavailable (Discord outage) or not loaded yet.",
	["shard"],
);
export const guildMembers = new Gauge(
	registry,
	"interpunct_edge_guild_members",
	"Approximate members across all guilds: member_count on GUILD_CREATE, plus member joins minus leaves.",
);
export const guildEvents = new Counter(
	registry,
	"interpunct_edge_guild_events_total",
	"Guild changes: `joined` (a GUILD_CREATE for a guild the shard didn't have), `removed` (GUILD_DELETE: kicked, or the server was deleted), `unavailable` (GUILD_DELETE during an outage).",
	["event"],
);
for (const event of ["joined", "removed", "unavailable"])
	guildEvents.inc({ event }, 0);
export const interactionResponse = new Histogram(
	registry,
	"interpunct_edge_interaction_response_seconds",
	"Time from an INTERACTION_CREATE arriving on the gateway until Discord answered the bot's initial response (the callback), by interaction type and response type.",
	[0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3, 5, 10],
	["type", "response"],
);
export const interactions = new Counter(
	registry,
	"interpunct_edge_interactions_total",
	"Interactions by type and outcome of the initial response: `ok`, `unknown_interaction` (Discord's 10062: answered after its 3 s limit), `already_acknowledged`, `error` (another failure), `refused` (the edge's policy refused the callback) or `unanswered` (no callback within " +
		INTERACTION_LIFETIME_MS / MINUTE +
		" minutes).",
	["type", "result"],
);
for (const result of ["ok", "unknown_interaction", "unanswered"])
	interactions.inc({ type: "slash", result }, 0);
new Gauge(
	registry,
	"process_resident_memory_bytes",
	"Resident memory of the edge.",
	[],
	(g) => g.set({}, process.memoryUsage.rss()),
);

/** Runs `fn` before each render (gauges computed at scrape time); the result stops that. */
export function onRender(fn: () => void): () => void {
	return registry.onRender(fn);
}

export function render(): string {
	return registry.render();
}

/**
 * Serves /metrics on localhost. A server that fails (its port taken) is logged, not
 * thrown: the edge holds the shards and the token and runs on without its metrics.
 */
export function startEdgeMetrics(
	port: number,
	log: Logger = logger("edge metrics"),
): http.Server {
	return serveMetrics({ port, host: "127.0.0.1", render, log });
}
