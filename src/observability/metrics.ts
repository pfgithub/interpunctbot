// The bot process's Prometheus metrics, on the counters, gauges and histograms of
// src/lib/prometheus.ts: one section per part of the bot (the process, the gateway, REST,
// commands and errors, timed events, games, retention and data deletion, the edge's
// refusals), each with the functions the code calls to count. src/observability/db-stats.ts
// adds gauges read from the database (guilds per feature, table sizes, usage).
//
// What a metric may carry: code-defined names only (event types, command names, results,
// route templates, HTTP status codes). Never message content, user/guild/channel ids or
// names users chose. Every label value goes through a per-metric series limit, so a bug that
// passes something unbounded can't blow up memory or Prometheus.
//
// A label whose values are a fixed list is exported at 0 for each of them from the start, so
// graphs, rate() and the alert rules have a series before the first event.
//
// Exposition: startMetrics listens on INTERPUNCT_METRICS_HOST (127.0.0.1 by default), port
// INTERPUNCT_METRICS_PORT + the bot process's index, and serves GET /metrics in the
// Prometheus text format. One port per bot process (each runs several shards), scraped
// individually (nix/monitoring.nix generates the targets from the number of bot processes).
// Not started without INTERPUNCT_METRICS_PORT (tests, development).

import http from "node:http";
import {
	monitorEventLoopDelay,
	performance,
	type EventLoopUtilization,
} from "node:perf_hooks";
import { log } from "./log";
import { env } from "../env";
import { matchRoute } from "../lib/discord-routes";
import { REST_REFUSALS, type RestRefusal } from "../edge/protocol";
import {
	Counter,
	formatValue,
	Gauge,
	Histogram,
	Registry,
} from "../lib/prometheus";

/** This process's metrics; startMetrics() serves them. */
export const registry = new Registry(2000);

/** Exports `counter` at 0 for each of a label's values. */
function zeroed(
	counter: Counter,
	label: string,
	values: readonly string[],
): void {
	for (const v of values) counter.inc({ [label]: v }, 0);
}

// ---- process ------------------------------------------------------------------------

const startTime = Date.now() / 1000;
const loopDelay = monitorEventLoopDelay({ resolution: 20 });
let lastElu: EventLoopUtilization | undefined;
let lastCpu = process.cpuUsage();
let cpuSeconds = 0;

new Gauge(
	registry,
	"process_start_time_seconds",
	"Start time of the process (Unix seconds).",
	[],
	(g) => g.set({}, startTime),
);
new Gauge(
	registry,
	"process_resident_memory_bytes",
	"Resident set size.",
	[],
	(g) => g.set({}, process.memoryUsage.rss()),
);
new Gauge(
	registry,
	"nodejs_heap_bytes",
	"V8 heap and other memory, from process.memoryUsage().",
	["kind"],
	(g) => {
		const m = process.memoryUsage();
		g.set({ kind: "used" }, m.heapUsed);
		g.set({ kind: "total" }, m.heapTotal);
		g.set({ kind: "external" }, m.external);
		g.set({ kind: "array_buffers" }, m.arrayBuffers);
	},
);
registry.add({
	render(out) {
		const now = process.cpuUsage();
		cpuSeconds +=
			(now.user - lastCpu.user + now.system - lastCpu.system) / 1e6;
		lastCpu = now;
		out.push(
			"# HELP process_cpu_seconds_total User + system CPU time.",
			"# TYPE process_cpu_seconds_total counter",
			`process_cpu_seconds_total ${formatValue(cpuSeconds)}`,
		);
	},
});
// Event-loop lag since the previous scrape (the histogram is reset on every scrape; with one
// Prometheus scraping every 30 s each value covers the last 30 s).
new Gauge(
	registry,
	"nodejs_eventloop_lag_seconds",
	"Event-loop delay since the previous scrape.",
	["quantile"],
	(g) => {
		const s = (ns: number) => (Number.isFinite(ns) ? ns : 0) / 1e9;
		g.set({ quantile: "0.5" }, s(loopDelay.percentile(50)));
		g.set({ quantile: "0.9" }, s(loopDelay.percentile(90)));
		g.set({ quantile: "0.99" }, s(loopDelay.percentile(99)));
		g.set({ quantile: "1" }, s(loopDelay.max));
		loopDelay.reset();
	},
);
new Gauge(
	registry,
	"nodejs_eventloop_utilization",
	"Fraction of time the event loop was busy since the previous scrape.",
	[],
	(g) => {
		const now = performance.eventLoopUtilization();
		g.set(
			{},
			lastElu
				? performance.eventLoopUtilization(now, lastElu).utilization
				: now.utilization,
		);
		lastElu = now;
	},
);

// ---- gateway ------------------------------------------------------------------------

const gatewayEvents = new Counter(
	registry,
	"interpunct_gateway_events_total",
	"Gateway dispatches received, by type.",
	["type"],
);
const gatewayConnections = new Counter(
	registry,
	"interpunct_gateway_connection_events_total",
	"Gateway connection changes: ready, resumed, reconnecting, disconnected.",
	["event"],
);
/** The gauges read from the gateway at each scrape (startMetrics adds them). */
function gatewayGauges(gateway: GatewayStatus): void {
	new Gauge(
		registry,
		"interpunct_gateway_ping_seconds",
		"Heartbeat round trip to the gateway, averaged over this process's shards.",
		[],
		(g) => g.set({}, gateway.ping >= 0 ? gateway.ping / 1000 : NaN),
	);
	new Gauge(
		registry,
		"interpunct_gateway_ready",
		"1 once every shard of this process has been ready.",
		[],
		(g) => g.set({}, gateway.ready ? 1 : 0),
	);
}

/** Gateway dispatch types are upper-case names from Discord; anything else is "_invalid". */
export function gatewayEvent(type: string | null | undefined): void {
	if (!type) return;
	gatewayEvents.inc({
		type: /^[A-Z_]{1,48}$/.test(type) ? type : "_invalid",
	});
}
export function gatewayConnection(
	event: "ready" | "resumed" | "reconnecting" | "disconnected",
): void {
	gatewayConnections.inc({ event });
}

// ---- REST ---------------------------------------------------------------------------

const restRequests = new Counter(
	registry,
	"interpunct_rest_requests_total",
	"Discord REST responses by method, route template and status (429 = rate limited).",
	["method", "route", "status"],
);
const restRateLimits = new Counter(
	registry,
	"interpunct_rest_ratelimit_waits_total",
	"Times the REST client waited for a rate limit before sending.",
	["scope"],
);

/**
 * The route table's template for a request path ("/channels/123/messages/456" →
 * "/channels/:channel/messages/:message", src/lib/discord-routes.ts), or "_unmatched", so ids,
 * tokens and emoji never become label values.
 */
export function routeTemplate(path: string): string {
	// split always returns at least one part
	return matchRoute(undefined, path.split("?")[0]!)?.template ?? "_unmatched";
}
export function restResponse(
	method: string,
	path: string,
	status: number,
): void {
	restRequests.inc({
		method: /^[A-Z]{3,7}$/.test(method) ? method : "_other",
		route: routeTemplate(path),
		status: String(status | 0),
	});
}
zeroed(restRateLimits, "scope", ["global", "route"]);
export function restRateLimited(global: boolean): void {
	restRateLimits.inc({ scope: global ? "global" : "route" });
}

// ---- commands and errors ------------------------------------------------------------

const commands = new Counter(
	registry,
	"interpunct_commands_total",
	"Finished commands by invocation kind, command name and result (src/observability/command-usage.ts).",
	["kind", "command", "result"],
);
const errors = new Counter(
	registry,
	"interpunct_errors_total",
	"Errors passed to reportError(), by source.",
	["source"],
);

/** `name` is a code-defined command name ("unknown" for anything else), see src/observability/command-usage.ts. */
export function commandFinished(
	kind: string,
	name: string,
	result: string,
): void {
	commands.inc({ kind, command: name.slice(0, 64), result });
}
const usageEvents = new Counter(
	registry,
	"interpunct_usage_events_total",
	"Feature events counted by src/observability/command-usage.ts countEvent(): metric and its code-defined key (autodelete rule type, message-content feature, custom command type, ticket opened/closed, …).",
	["metric", "key"],
);
/** `metric` and `key` are code-defined names (src/observability/command-usage.ts EventMetric). */
export function usageEvent(metric: string, key: string): void {
	usageEvents.inc({ metric, key: key.slice(0, 64) });
}
export function errorReported(source: string): void {
	errors.inc({ source: /^[\w .:-]{1,40}$/.test(source) ? source : "_other" });
}
const unhandled = new Counter(
	registry,
	"interpunct_unhandled_rejections_total",
	"Unhandled promise rejections.",
);
unhandled.inc({}, 0);
export function unhandledRejection(): void {
	unhandled.inc();
}

// ---- timed events (src/jobs/timed-events.ts) ----------------------------------

const timedQueued = new Counter(
	registry,
	"interpunct_timed_events_queued_total",
	"Timed events queued, by store (`memory`: less than 60 s ahead, a setTimeout; `db`) and kind (send_pm: reminders, delete_message: autodelete, ticket_autoclose, ticket_delete: tickets).",
	["store", "kind"],
);
const timedMemoryPending = new Gauge(
	registry,
	"interpunct_timed_events_memory_pending",
	"Timed events waiting in this process's memory (lost on restart).",
);
const timedFired = new Counter(
	registry,
	"interpunct_timed_events_finished_total",
	"Timed events run, by kind and result.",
	["kind", "result"],
);
const timedLag = new Histogram(
	registry,
	"interpunct_timed_event_lag_seconds",
	"How late a timed event started compared to its scheduled time.",
	[0.1, 0.5, 1, 5, 15, 60, 300, 1800, 3600, 6 * 3600, 86400],
	["store"],
);
const timedDb = new Gauge(
	registry,
	"interpunct_timed_events_db_pending",
	"Uncompleted timed events in the database (all processes; exported by process 0): `pending` all, `overdue` more than 5 minutes past their time.",
	["state"],
);

timedMemoryPending.set({}, 0);
export function timedEventQueued(store: "memory" | "db", kind: string): void {
	timedQueued.inc({
		store,
		kind: /^[a-z_]{1,32}$/.test(kind) ? kind : "_other",
	});
	if (store === "memory") timedMemoryPending.inc({}, 1);
}
/** An in-memory event's timer fired (also when it was canceled meanwhile). */
export function timedEventMemoryDone(): void {
	timedMemoryPending.inc({}, -1);
}
export function timedEventStarted(
	store: "memory" | "db",
	scheduledAtMs: number,
): void {
	timedLag.observe({ store }, Math.max(0, Date.now() - scheduledAtMs) / 1000);
}
export function timedEventFinished(
	kind: string,
	result: "ok" | "error" | "expected_error",
): void {
	timedFired.inc({
		kind: /^[a-z_]{1,32}$/.test(kind) ? kind : "_other",
		result,
	});
}
const autodeletePerm = new Counter(
	registry,
	"interpunct_autodelete_permission_total",
	"Autodelete matches in a channel where the bot lacks Manage Messages (src/bot/features/autodelete/pause.ts): `denied` (queued anyway, the rule isn't paused yet), `skipped` (the rule is paused there), and the transitions `paused` / `resumed`.",
	["state"],
);
const AUTODELETE_PERMISSION_STATES = [
	"denied",
	"skipped",
	"paused",
	"resumed",
] as const;
zeroed(autodeletePerm, "state", AUTODELETE_PERMISSION_STATES);
export function autodeletePermission(
	state: (typeof AUTODELETE_PERMISSION_STATES)[number],
): void {
	autodeletePerm.inc({ state });
}
/** The uncompleted timed events in the database, counted by the scheduling process. */
export function timedEventsInDb(counts: {
	pending: number;
	overdue: number;
}): void {
	timedDb.set({ state: "pending" }, counts.pending);
	timedDb.set({ state: "overdue" }, counts.overdue);
}

// ---- games ----------------------------------------------------------------------------

const GAME_ENDS = ["won", "tie", "gave_up", "canceled", "nobody"] as const;
/** How a game ended. */
export type GameEnd = (typeof GAME_ENDS)[number];
const gameLabel = (game: string) =>
	/^[a-z0-9_]{1,24}$/.test(game) ? game : "_other";
const gamesStarted = new Counter(
	registry,
	"interpunct_games_started_total",
	"Games started (src/bot/features/games), by game: the game's command name.",
	["game"],
);
const gamesEnded = new Counter(
	registry,
	"interpunct_games_ended_total",
	"Games that ended, by game and how: `won`, `tie`, `gave_up` (a player gave up), `canceled` (before anyone joined), `nobody` (trivia nobody got right, a randomword nobody typed).",
	["game", "how"],
);
const gameMoves = new Histogram(
	registry,
	"interpunct_game_moves",
	"How many presses that changed a game's board it took, observed when it ended (the button games; not trivia and randomword).",
	[1, 2, 3, 5, 10, 20, 30, 50, 100, 200],
	["game"],
);
const gamesAbandoned = new Counter(
	registry,
	"interpunct_games_abandoned_total",
	"Games that never ended, deleted after 90 days without a press (src/jobs/retention.ts), by game.",
	["game"],
);
/** Exports the counters at 0 for each game, so every panel has a series from the start. */
export function gameMetrics(games: {
	started: readonly string[];
	canEnd: readonly string[];
}): void {
	for (const game of games.started)
		gamesStarted.inc({ game: gameLabel(game) }, 0);
	for (const game of games.canEnd) {
		gamesAbandoned.inc({ game: gameLabel(game) }, 0);
		for (const how of GAME_ENDS)
			gamesEnded.inc({ game: gameLabel(game), how }, 0);
	}
}
export function gameStarted(game: string): void {
	gamesStarted.inc({ game: gameLabel(game) });
}
export function gameEnded(game: string, how: GameEnd, moves?: number): void {
	gamesEnded.inc({ game: gameLabel(game), how });
	if (moves !== undefined)
		gameMoves.observe({ game: gameLabel(game) }, moves);
}
export function gameAbandoned(game: string): void {
	gamesAbandoned.inc({ game: gameLabel(game) });
}

// ---- retention and data deletion -----------------------------------------------------

const retentionRows = new Counter(
	registry,
	"interpunct_retention_deleted_total",
	"Rows deleted by the retention jobs, by what they delete (not `job`: Prometheus sets that label): games (unused 90 days), error_reports (unseen 30 days), usage_daily (older than 400 days), guild_data (servers whose data was deleted after the bot was removed).",
	["data"],
);
const RETAINED_DATA = [
	"games",
	"error_reports",
	"usage_daily",
	"guild_data",
] as const;
zeroed(retentionRows, "data", RETAINED_DATA);
export function retentionDeleted(
	data: (typeof RETAINED_DATA)[number],
	rows: number,
): void {
	retentionRows.inc({ data }, rows);
}
const guildDeletions = new Counter(
	registry,
	"interpunct_guild_data_deletions_total",
	"Delayed data deletions of servers the bot was removed from (src/db/guild-deletion.ts): `deleted`, `still_member` (canceled: the bot is in the server), `retry` (Discord couldn't tell).",
	["result"],
);
const GUILD_DELETION_RESULTS = ["deleted", "still_member", "retry"] as const;
zeroed(guildDeletions, "result", GUILD_DELETION_RESULTS);
export function guildDataDeletion(
	result: (typeof GUILD_DELETION_RESULTS)[number],
): void {
	guildDeletions.inc({ result });
}

const guildReconciliations = new Counter(
	registry,
	"interpunct_guild_reconciled_total",
	"Servers the startup reconciliation (src/db/guild-deletion.ts) found with stored data but not in READY: `scheduled` (a pending deletion added) or `dry_run` (only logged).",
	["result"],
);
const RECONCILE_RESULTS = ["scheduled", "dry_run"] as const;
zeroed(guildReconciliations, "result", RECONCILE_RESULTS);
export function guildReconciled(
	result: (typeof RECONCILE_RESULTS)[number],
	guilds: number,
): void {
	guildReconciliations.inc({ result }, guilds);
}

// ---- edge / REST proxy --------------------------------------------------------------

const proxyRefusals = new Counter(
	registry,
	"interpunct_proxy_refused_total",
	"Requests the edge's REST proxy refused: `route` (not on the allowlist), `mention` (a mention the bot may not send), `rate` (a rate cap: mass bans, channel deletes, DMs) or `body` (malformed or too large).",
	["reason"],
);
zeroed(proxyRefusals, "reason", REST_REFUSALS);
export function proxyRefused(reason: RestRefusal): void {
	proxyRefusals.inc({ reason });
}

// ---- exposition ---------------------------------------------------------------------

export function renderMetrics(): string {
	return registry.render();
}

/** Whether this process exports metrics (INTERPUNCT_METRICS_PORT set). */
export function metricsEnabled(): boolean {
	return env.metricsPort !== undefined;
}

/** What the gateway gauges read at each scrape (the bot's EdgeGateway). */
export type GatewayStatus = {
	/** the shards' heartbeat round trip (ms); negative before the first */
	readonly ping: number;
	readonly ready: boolean;
};

let server: http.Server | undefined;
/**
 * Serve /metrics on INTERPUNCT_METRICS_HOST:(INTERPUNCT_METRICS_PORT + processIndex), with
 * the gateway's gauges. Does nothing without INTERPUNCT_METRICS_PORT. Never throws: a busy
 * port is logged, and the bot runs on.
 */
export function startMetrics(opts: {
	processIndex: number;
	gateway: GatewayStatus;
}): void {
	const base = env.metricsPort;
	if (server || !base) return;
	loopDelay.enable();
	gatewayGauges(opts.gateway);
	const port = base + opts.processIndex;
	const host = env.metricsHost;
	server = http.createServer((req, res) => {
		if (
			req.method !== "GET" ||
			(req.url ?? "").split("?")[0] !== "/metrics"
		) {
			res.writeHead(404).end();
			return;
		}
		try {
			const body = renderMetrics();
			res.writeHead(200, {
				"content-type": "text/plain; version=0.0.4; charset=utf-8",
			}).end(body);
		} catch (e) {
			log.error("metrics: render failed", { err: e });
			res.writeHead(500).end();
		}
	});
	server.on("error", (e) =>
		log.error("metrics: server error", { port, err: e }),
	);
	server.listen(port, host, () =>
		log.info("metrics: listening", { host, port }),
	);
	server.unref();
}
