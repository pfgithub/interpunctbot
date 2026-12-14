// Prometheus metrics.
//
// One module with small hook points, so the transport (src/bot/connection.ts: the edge's gateway events and
// the REST client) only has to call a handful of functions:
//
//   gatewayEvent(type)                 a gateway dispatch arrived (type = "MESSAGE_CREATE", …)
//   gatewayConnection(what)            ready / resumed / reconnecting / disconnected
//   setGatewayInfo(() => {ping, ready}) read at scrape time
//   restResponse(method, path, status) a REST call finished (path = the request path; it is
//                                      reduced to a route template here, ids and tokens removed)
//   restRateLimited(global)            the REST client waited for a rate limit
//   commandFinished(kind, name, result) called by src/observability/usage.ts countResult()
//   errorReported(source)              called by reportError()
//   usageEvent(metric, key)            called by src/observability/usage.ts countEvent()
//   timedEvent*                        src/jobs/timed-events.ts
//   retentionDeleted(job, rows)        a retention job deleted rows
//   guildDataDeletion(result)          src/db/guild-deletion.ts processed a removed guild
//   guildReconciled(result, n)         its startup reconciliation found removed guilds
//   proxyRefused(reason)               the edge's REST proxy refused a request (reasons:
//                                      see proxyRefusals below); alert rules watch it
// src/observability/db-stats.ts adds gauges read from the database (guilds per feature, table sizes, usage).
//
// What a metric may carry: code-defined names only (event types, command names, results,
// route templates, HTTP status codes). Never message content, user/guild/channel ids or
// names users chose. Every label value goes through a per-metric series limit, so a bug that
// passes something unbounded can't blow up memory or Prometheus.
//
// Exposition: startMetrics(i) listens on 127.0.0.1:(INTERPUNCT_METRICS_PORT + i) and serves
// GET /metrics in the Prometheus text format. One port per bot process (each runs several
// shards), scraped individually (nix/monitoring.nix generates the targets from the number of
// bot processes). Not started without INTERPUNCT_METRICS_PORT (tests, development).
//
// No dependency (prom-client): counters, gauges and one histogram type are all we need.

import http from "node:http";
import {
	monitorEventLoopDelay,
	performance,
	type EventLoopUtilization,
} from "node:perf_hooks";
import { log } from "./log";

type Labels = Record<string, string>;

/** At most this many label combinations per metric; the rest are counted under "_other". */
const MAX_SERIES = 2000;

function escapeLabel(v: string): string {
	return v.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n");
}
function labelString(
	names: readonly string[],
	values: readonly string[],
	extra = "",
): string {
	// a series has one value per label name
	const parts = names.map((n, i) => `${n}="${escapeLabel(values[i]!)}"`);
	if (extra) parts.push(extra);
	return parts.length ? "{" + parts.join(",") + "}" : "";
}
function fmt(n: number): string {
	if (Number.isNaN(n)) return "NaN";
	if (n === Infinity) return "+Inf";
	if (n === -Infinity) return "-Inf";
	return String(n);
}

interface Metric {
	render(out: string[]): void;
}
const registry: Metric[] = [];

class Labeled<V> {
	protected series = new Map<string, { values: string[]; v: V }>();
	constructor(
		readonly name: string,
		readonly help: string,
		readonly type: "counter" | "gauge" | "histogram",
		readonly labelNames: readonly string[],
		private init: () => V,
	) {
		registry.push(this as unknown as Metric);
	}
	protected get(labels: Labels): V {
		// eslint-disable-next-line local/no-proto-key-lookup -- label names are the metric's own, fixed in code
		let values = this.labelNames.map((n) => String(labels[n] ?? ""));
		let key = values.join("\0");
		let s = this.series.get(key);
		if (!s) {
			if (this.series.size >= MAX_SERIES) {
				values = this.labelNames.map(() => "_other");
				key = values.join("\0");
				s = this.series.get(key);
			}
			if (!s) this.series.set(key, (s = { values, v: this.init() }));
		}
		return s.v;
	}
	/** Removes every series (for gauges rebuilt from a fresh read). */
	clear(): void {
		this.series.clear();
	}
	protected header(out: string[]): void {
		out.push(
			`# HELP ${this.name} ${this.help}`,
			`# TYPE ${this.name} ${this.type}`,
		);
	}
}

export class Counter extends Labeled<{ n: number }> implements Metric {
	constructor(
		name: string,
		help: string,
		labelNames: readonly string[] = [],
	) {
		super(name, help, "counter", labelNames, () => ({ n: 0 }));
	}
	inc(labels: Labels = {}, by = 1): void {
		this.get(labels).n += by;
	}
	render(out: string[]): void {
		this.header(out);
		for (const { values, v } of this.series.values())
			out.push(
				`${this.name}${labelString(this.labelNames, values)} ${fmt(v.n)}`,
			);
	}
}

export class Gauge extends Labeled<{ n: number }> implements Metric {
	constructor(
		name: string,
		help: string,
		labelNames: readonly string[] = [],
		private collect?: (g: Gauge) => void,
	) {
		super(name, help, "gauge", labelNames, () => ({ n: 0 }));
	}
	set(labels: Labels, n: number): void {
		this.get(labels).n = n;
	}
	inc(labels: Labels = {}, by = 1): void {
		this.get(labels).n += by;
	}
	render(out: string[]): void {
		this.collect?.(this);
		this.header(out);
		for (const { values, v } of this.series.values())
			out.push(
				`${this.name}${labelString(this.labelNames, values)} ${fmt(v.n)}`,
			);
	}
}

export class Histogram
	extends Labeled<{ buckets: number[]; sum: number; count: number }>
	implements Metric
{
	constructor(
		name: string,
		help: string,
		readonly bounds: readonly number[],
		labelNames: readonly string[] = [],
	) {
		super(name, help, "histogram", labelNames, () => ({
			buckets: bounds.map(() => 0),
			sum: 0,
			count: 0,
		}));
	}
	observe(labels: Labels, v: number): void {
		const h = this.get(labels);
		// one bucket per bound
		this.bounds.forEach((b, i) => {
			if (v <= b) h.buckets[i]!++;
		});
		h.sum += v;
		h.count++;
	}
	render(out: string[]): void {
		this.header(out);
		for (const { values, v } of this.series.values()) {
			this.bounds.forEach((b, i) =>
				out.push(
					`${this.name}_bucket${labelString(this.labelNames, values, `le="${fmt(b)}"`)} ${v.buckets[i]}`,
				),
			);
			out.push(
				`${this.name}_bucket${labelString(this.labelNames, values, 'le="+Inf"')} ${v.count}`,
			);
			out.push(
				`${this.name}_sum${labelString(this.labelNames, values)} ${fmt(v.sum)}`,
			);
			out.push(
				`${this.name}_count${labelString(this.labelNames, values)} ${v.count}`,
			);
		}
	}
}

// ---- process ------------------------------------------------------------------------

const startTime = Date.now() / 1000;
const loopDelay = monitorEventLoopDelay({ resolution: 20 });
let lastElu: EventLoopUtilization | undefined;
let lastCpu = process.cpuUsage();
let cpuSeconds = 0;

new Gauge(
	"process_start_time_seconds",
	"Start time of the process (Unix seconds).",
	[],
	(g) => g.set({}, startTime),
);
new Gauge("process_resident_memory_bytes", "Resident set size.", [], (g) =>
	g.set({}, process.memoryUsage.rss()),
);
new Gauge(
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
registry.push({
	render(out) {
		const now = process.cpuUsage();
		cpuSeconds +=
			(now.user - lastCpu.user + now.system - lastCpu.system) / 1e6;
		lastCpu = now;
		out.push(
			"# HELP process_cpu_seconds_total User + system CPU time.",
			"# TYPE process_cpu_seconds_total counter",
			`process_cpu_seconds_total ${fmt(cpuSeconds)}`,
		);
	},
});
// Event-loop lag since the previous scrape (the histogram is reset on every scrape; with one
// Prometheus scraping every 30 s each value covers the last 30 s).
new Gauge(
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
	"interpunct_gateway_events_total",
	"Gateway dispatches received, by type.",
	["type"],
);
const gatewayConnections = new Counter(
	"interpunct_gateway_connection_events_total",
	"Gateway connection changes: ready, resumed, reconnecting, disconnected.",
	["event"],
);
let gatewayInfo: () => { ping: number; ready: boolean } = () => ({
	ping: -1,
	ready: false,
});
new Gauge(
	"interpunct_gateway_ping_seconds",
	"Last heartbeat round trip to the gateway.",
	[],
	(g) => {
		const p = gatewayInfo().ping;
		g.set({}, p >= 0 ? p / 1000 : NaN);
	},
);
new Gauge(
	"interpunct_gateway_ready",
	"1 while the gateway connection is ready.",
	[],
	(g) => g.set({}, gatewayInfo().ready ? 1 : 0),
);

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
export function setGatewayInfo(
	fn: () => { ping: number; ready: boolean },
): void {
	gatewayInfo = fn;
}

// ---- REST ---------------------------------------------------------------------------

const restRequests = new Counter(
	"interpunct_rest_requests_total",
	"Discord REST responses by method, route template and status (429 = rate limited).",
	["method", "route", "status"],
);
const restRateLimits = new Counter(
	"interpunct_rest_ratelimit_waits_total",
	"Times the REST client waited for a rate limit before sending.",
	["scope"],
);

// Path segments kept as they are; everything else becomes a placeholder. A fixed list, so
// emoji names (reactions), webhook/interaction tokens and ids never become label values.
const ROUTE_WORDS = new Set([
	"@me",
	"@original",
	"activities",
	"applications",
	"archived",
	"audit-logs",
	"auto-moderation",
	"bans",
	"bot",
	"bulk-ban",
	"bulk-delete",
	"callback",
	"channels",
	"commands",
	"connections",
	"crosspost",
	"emojis",
	"entitlements",
	"followers",
	"gateway",
	"guilds",
	"integrations",
	"interactions",
	"invites",
	"member",
	"members",
	"messages",
	"nick",
	"oauth2",
	"permissions",
	"pins",
	"polls",
	"preview",
	"private",
	"prune",
	"public",
	"reactions",
	"recipients",
	"regions",
	"roles",
	"rules",
	"scheduled-events",
	"search",
	"slack",
	"github",
	"stickers",
	"templates",
	"thread-members",
	"threads",
	"typing",
	"users",
	"vanity-url",
	"voice",
	"voice-states",
	"webhooks",
	"welcome-screen",
	"widget",
	"widget.json",
	"widget.png",
	"answers",
	"expire",
]);
/** "/channels/123/messages/456" → "/channels/:id/messages/:id"; tokens → ":token". */
export function routeTemplate(path: string): string {
	// split always returns at least one part
	const segs = path
		.split("?")[0]!
		.split("/")
		.filter((s) => s !== "");
	const out: string[] = [];
	for (const s of segs) {
		const prev = out[out.length - 2];
		if (/^\d{1,20}$/.test(s)) out.push(":id");
		// /webhooks/:id/<token>, /interactions/:id/<token>/callback
		else if (
			(prev === "webhooks" || prev === "interactions") &&
			out[out.length - 1] === ":id"
		)
			out.push(":token");
		else if (out[out.length - 1] === "reactions") out.push(":emoji");
		else if (ROUTE_WORDS.has(s)) out.push(s);
		else out.push(":other");
	}
	return "/" + out.join("/");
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
// exported at 0 from the start, so graphs and rate() have a series before the first event
restRateLimits.inc({ scope: "global" }, 0);
restRateLimits.inc({ scope: "route" }, 0);
export function restRateLimited(global: boolean): void {
	restRateLimits.inc({ scope: global ? "global" : "route" });
}

// ---- commands and errors ------------------------------------------------------------

const commands = new Counter(
	"interpunct_commands_total",
	"Finished commands by invocation kind, command name and result (src/observability/usage.ts).",
	["kind", "command", "result"],
);
const errors = new Counter(
	"interpunct_errors_total",
	"Errors passed to reportError(), by source.",
	["source"],
);

/** `name` is a code-defined command name ("unknown" for anything else), see src/observability/usage.ts. */
export function commandFinished(
	kind: string,
	name: string,
	result: string,
): void {
	commands.inc({ kind, command: name.slice(0, 64), result });
}
const usageEvents = new Counter(
	"interpunct_usage_events_total",
	"Feature events counted by src/observability/usage.ts countEvent(): metric and its code-defined key (autodelete rule type, message-content feature, custom command type, ticket opened/closed, …).",
	["metric", "key"],
);
/** `metric` and `key` are code-defined names (src/observability/usage.ts EventMetric). */
export function usageEvent(metric: string, key: string): void {
	usageEvents.inc({ metric, key: key.slice(0, 64) });
}
export function errorReported(source: string): void {
	errors.inc({ source: /^[\w .:-]{1,40}$/.test(source) ? source : "_other" });
}
const unhandled = new Counter(
	"interpunct_unhandled_rejections_total",
	"Unhandled promise rejections.",
);
unhandled.inc({}, 0);
export function unhandledRejection(): void {
	unhandled.inc();
}

// ---- timed events (src/jobs/timed-events.ts) ----------------------------------

const timedQueued = new Counter(
	"interpunct_timed_events_queued_total",
	"Timed events queued, by store (`memory`: less than 60 s ahead, a setTimeout; `db`) and kind (send_pm: reminders, delete_message: autodelete, ticket_autoclose, ticket_delete: tickets).",
	["store", "kind"],
);
const timedMemoryPending = new Gauge(
	"interpunct_timed_events_memory_pending",
	"Timed events waiting in this process's memory (lost on restart).",
);
const timedFired = new Counter(
	"interpunct_timed_events_finished_total",
	"Timed events run, by kind and result.",
	["kind", "result"],
);
const timedLag = new Histogram(
	"interpunct_timed_event_lag_seconds",
	"How late a timed event started compared to its scheduled time.",
	[0.1, 0.5, 1, 5, 15, 60, 300, 1800, 3600, 6 * 3600, 86400],
	["store"],
);
const timedDb = new Gauge(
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
	"interpunct_autodelete_permission_total",
	"Autodelete matches in a channel where the bot lacks Manage Messages (src/bot/features/autodelete/pause.ts): `denied` (queued anyway, the rule isn't paused yet), `skipped` (the rule is paused there), and the transitions `paused` / `resumed`.",
	["state"],
);
for (const state of ["denied", "skipped", "paused", "resumed"])
	autodeletePerm.inc({ state }, 0);
export function autodeletePermission(
	state: "denied" | "skipped" | "paused" | "resumed",
): void {
	autodeletePerm.inc({ state });
}
export function setTimedEventsDb(pending: number, overdue: number): void {
	timedDb.set({ state: "pending" }, pending);
	timedDb.set({ state: "overdue" }, overdue);
}

// ---- games ----------------------------------------------------------------------------

/** How a game ended. */
export type GameEnd = "won" | "tie" | "gave_up" | "canceled" | "nobody";
const GAME_ENDS: readonly GameEnd[] = [
	"won",
	"tie",
	"gave_up",
	"canceled",
	"nobody",
];
const gameLabel = (game: string) =>
	/^[a-z0-9_]{1,24}$/.test(game) ? game : "_other";
const gamesStarted = new Counter(
	"interpunct_games_started_total",
	"Games started (src/bot/features/games), by game: the game's command name.",
	["game"],
);
const gamesEnded = new Counter(
	"interpunct_games_ended_total",
	"Games that ended, by game and how: `won`, `tie`, `gave_up` (a player gave up), `canceled` (before anyone joined), `nobody` (trivia nobody got right, a randomword nobody typed).",
	["game", "how"],
);
const gameMoves = new Histogram(
	"interpunct_game_moves",
	"How many presses that changed a game's board it took, observed when it ended (the button games; not trivia and randomword).",
	[1, 2, 3, 5, 10, 20, 30, 50, 100, 200],
	["game"],
);
const gamesAbandoned = new Counter(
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
	"interpunct_retention_deleted_total",
	"Rows deleted by the retention jobs, by what they delete (not `job`: Prometheus sets that label): games (unused 90 days), error_reports (unseen 30 days), usage_daily (older than 400 days), guild_data (servers whose data was deleted after the bot was removed).",
	["data"],
);
for (const data of ["games", "error_reports", "usage_daily", "guild_data"])
	retentionRows.inc({ data }, 0);
export function retentionDeleted(
	data: "games" | "error_reports" | "usage_daily" | "guild_data",
	rows: number,
): void {
	retentionRows.inc({ data }, rows);
}
const guildDeletions = new Counter(
	"interpunct_guild_data_deletions_total",
	"Delayed data deletions of servers the bot was removed from (src/db/guild-deletion.ts): `deleted`, `still_member` (canceled: the bot is in the server), `retry` (Discord couldn't tell).",
	["result"],
);
for (const result of ["deleted", "still_member", "retry"])
	guildDeletions.inc({ result }, 0);
export function guildDataDeletion(
	result: "deleted" | "still_member" | "retry",
): void {
	guildDeletions.inc({ result });
}

const guildReconciliations = new Counter(
	"interpunct_guild_reconciled_total",
	"Servers the startup reconciliation (src/db/guild-deletion.ts) found with stored data but not in READY: `scheduled` (a pending deletion added) or `dry_run` (only logged).",
	["result"],
);
for (const result of ["scheduled", "dry_run"])
	guildReconciliations.inc({ result }, 0);
export function guildReconciled(
	result: "scheduled" | "dry_run",
	n: number,
): void {
	guildReconciliations.inc({ result }, n);
}

// ---- edge / REST proxy --------------------------------------------------------------

const proxyRefusals = new Counter(
	"interpunct_proxy_refused_total",
	"Requests the edge's REST proxy refused: `route` (not on the allowlist), `mention` (a mention the bot may not send), `rate` (a rate cap: mass bans, channel deletes, DMs) or `body` (malformed or too large).",
	["reason"],
);
export function proxyRefused(
	reason: "route" | "mention" | "rate" | "body",
): void {
	proxyRefusals.inc({ reason });
}
// Exported at 0 everywhere, so the alert rules have a series to watch from the start.
proxyRefusals.inc({ reason: "route" }, 0);
proxyRefusals.inc({ reason: "mention" }, 0);
proxyRefusals.inc({ reason: "rate" }, 0);
proxyRefusals.inc({ reason: "body" }, 0);

// ---- exposition ---------------------------------------------------------------------

export function renderMetrics(): string {
	const out: string[] = [];
	for (const m of registry) m.render(out);
	return out.join("\n") + "\n";
}

/** Whether this process exports metrics (INTERPUNCT_METRICS_PORT set). */
export function metricsEnabled(): boolean {
	return !!Number(process.env.INTERPUNCT_METRICS_PORT);
}

let server: http.Server | undefined;
/**
 * Serve /metrics on 127.0.0.1:(INTERPUNCT_METRICS_PORT + offset). Does nothing without
 * INTERPUNCT_METRICS_PORT. Never throws: a busy port is logged, and the bot runs on.
 */
export function startMetrics(offset: number): void {
	const base = Number(process.env.INTERPUNCT_METRICS_PORT);
	if (server || !base) return;
	loopDelay.enable();
	const port = base + offset;
	const host = process.env.INTERPUNCT_METRICS_HOST ?? "127.0.0.1";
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
