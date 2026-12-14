// The edge's Prometheus metrics: GET /metrics on 127.0.0.1:INTERPUNCT_EDGE_METRICS_PORT
// (nix/monitoring.nix scrapes it as job "interpunct-edge"). Separate from the bot's
// src/observability/metrics.ts on purpose: the edge stays small, and a compromised bot can't hide the
// edge's counts (alerts read the refusal counters from here).
//
// Labels are code-defined only (reasons, route templates, shard ids, interaction types):
// no ids, no content. Each family keeps at most 500 label combinations.

import http from "http";

type Labels = Record<string, string>;

const MAX_SERIES = 500;

function labelKey(labels: Labels): string {
	return Object.entries(labels)
		.sort(([a], [b]) => (a < b ? -1 : 1))
		.map(([k, v]) => `${k}=${v}`)
		.join(",");
}
function labelText(labels: Labels, extra?: string): string {
	const parts = Object.entries(labels).map(
		([k, v]) =>
			`${k}="${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`,
	);
	if (extra) parts.push(extra);
	return parts.length ? "{" + parts.join(",") + "}" : "";
}

class Family {
	private series = new Map<string, { labels: Labels; value: number }>();
	constructor(
		readonly name: string,
		readonly help: string,
		readonly type: "counter" | "gauge",
	) {}
	inc(labels: Labels = {}, by = 1): void {
		const k = labelKey(labels);
		const s = this.series.get(k);
		if (s) s.value += by;
		else if (this.series.size < MAX_SERIES)
			this.series.set(k, { labels, value: by });
	}
	set(labels: Labels, value: number): void {
		const k = labelKey(labels);
		const s = this.series.get(k);
		if (s) s.value = value;
		else if (this.series.size < MAX_SERIES)
			this.series.set(k, { labels, value });
	}
	/** Removes every series (for gauges rebuilt at each scrape). */
	clear(): void {
		this.series.clear();
	}
	render(out: string[]): void {
		out.push(
			`# HELP ${this.name} ${this.help}`,
			`# TYPE ${this.name} ${this.type}`,
		);
		for (const { labels, value } of this.series.values())
			out.push(`${this.name}${labelText(labels)} ${value}`);
	}
}

/** A Prometheus histogram (cumulative buckets, sum, count) per label combination. */
class Histogram {
	private series = new Map<
		string,
		{ labels: Labels; buckets: number[]; sum: number; count: number }
	>();
	constructor(
		readonly name: string,
		readonly help: string,
		readonly bounds: readonly number[],
	) {}
	observe(labels: Labels, v: number): void {
		const k = labelKey(labels);
		let s = this.series.get(k);
		if (!s) {
			if (this.series.size >= MAX_SERIES) return;
			s = { labels, buckets: this.bounds.map(() => 0), sum: 0, count: 0 };
			this.series.set(k, s);
		}
		this.bounds.forEach((b, i) => {
			// one bucket per bound
			if (v <= b) s.buckets[i]!++;
		});
		s.sum += v;
		s.count++;
	}
	render(out: string[]): void {
		out.push(
			`# HELP ${this.name} ${this.help}`,
			`# TYPE ${this.name} histogram`,
		);
		for (const s of this.series.values()) {
			this.bounds.forEach((b, i) =>
				out.push(
					`${this.name}_bucket${labelText(s.labels, `le="${b}"`)} ${s.buckets[i]}`,
				),
			);
			out.push(
				`${this.name}_bucket${labelText(s.labels, 'le="+Inf"')} ${s.count}`,
				`${this.name}_sum${labelText(s.labels)} ${s.sum}`,
				`${this.name}_count${labelText(s.labels)} ${s.count}`,
			);
		}
	}
}

/** Same name and reasons as the bot's counter (src/observability/metrics.ts), so the alerts read either. */
export const refused = new Family(
	"interpunct_proxy_refused_total",
	"Requests the edge refused: route, mention, rate, body (REST) or gateway (a gateway message from a bot process).",
	"counter",
);
for (const reason of ["route", "mention", "rate", "body", "gateway"])
	refused.inc({ reason }, 0);
export const restForwarded = new Family(
	"interpunct_edge_rest_requests_total",
	"REST requests the edge forwarded to Discord, by status class.",
	"counter",
);
export const mentionsCapped = new Family(
	"interpunct_edge_mentions_capped_total",
	"Messages sent without their pings because the channel reached the mention cap.",
	"counter",
);
mentionsCapped.inc({}, 0);
export const shardReady = new Family(
	"interpunct_edge_shard_ready",
	"1 while the shard's gateway connection is ready.",
	"gauge",
);
export const shardPing = new Family(
	"interpunct_edge_shard_ping_seconds",
	"Last gateway heartbeat round trip.",
	"gauge",
);
export const shardEvents = new Family(
	"interpunct_edge_shard_events_total",
	"Shard connection events: ready, resumed, closed.",
	"counter",
);
export const backpressurePauses = new Family(
	"interpunct_edge_backpressure_pauses_total",
	"Times the edge paused reading the shards because a bot process fell behind.",
	"counter",
);
backpressurePauses.inc({}, 0);
export const botConnections = new Family(
	"interpunct_edge_bot_connections",
	"Bot processes connected to the gateway relay.",
	"gauge",
);
botConnections.set({}, 0);
export const refusedRoutes = new Family(
	"interpunct_edge_refused_requests_total",
	"REST requests the proxy refused, by reason class, method and route template (`_unmatched`: not on the allowlist).",
	"counter",
);
refusedRoutes.inc(
	{ reason: "route", method: "_unmatched", route: "_unmatched" },
	0,
);
export const restDuration = new Histogram(
	"interpunct_edge_rest_duration_seconds",
	"Time from forwarding a REST request until Discord's response headers, by method and route template.",
	[0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30],
);
export const sessionStartRemaining = new Family(
	"interpunct_edge_session_start_remaining",
	"Gateway identifies (session starts) left in the current window, from GET /gateway/bot.",
	"gauge",
);
export const sessionStartTotal = new Family(
	"interpunct_edge_session_start_total",
	"Gateway identifies allowed per window (usually a day), from GET /gateway/bot.",
	"gauge",
);
export const sessionStartReset = new Family(
	"interpunct_edge_session_start_reset_timestamp_seconds",
	"When the identify budget resets (Unix seconds), from GET /gateway/bot.",
	"gauge",
);
export const guilds = new Family(
	"interpunct_edge_guilds",
	"Guilds per shard (READY's list plus joins, minus removals), unavailable ones included.",
	"gauge",
);
export const guildsUnavailable = new Family(
	"interpunct_edge_guilds_unavailable",
	"Guilds per shard that are currently unavailable (Discord outage) or not loaded yet.",
	"gauge",
);
export const guildMembers = new Family(
	"interpunct_edge_guild_members",
	"Approximate members across all guilds: member_count on GUILD_CREATE, plus member joins minus leaves.",
	"gauge",
);
export const guildEvents = new Family(
	"interpunct_edge_guild_events_total",
	"Guild changes: `joined` (a GUILD_CREATE for a guild the shard didn't have), `removed` (GUILD_DELETE: kicked, or the server was deleted), `unavailable` (GUILD_DELETE during an outage).",
	"counter",
);
for (const event of ["joined", "removed", "unavailable"])
	guildEvents.inc({ event }, 0);
export const interactionResponse = new Histogram(
	"interpunct_edge_interaction_response_seconds",
	"Time from an INTERACTION_CREATE arriving on the gateway until Discord answered the bot's initial response (the callback), by interaction type and response type.",
	[0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3, 5, 10],
);
export const interactions = new Family(
	"interpunct_edge_interactions_total",
	"Interactions by type and outcome of the initial response: `ok`, `unknown_interaction` (Discord's 10062: answered after its 3 s limit), `already_acknowledged`, `error` (another failure), `refused` (the edge's policy refused the callback) or `unanswered` (no callback within 15 minutes).",
	"counter",
);
for (const result of ["ok", "unknown_interaction", "unanswered"])
	interactions.inc({ type: "slash", result }, 0);
const rss = new Family(
	"process_resident_memory_bytes",
	"Resident memory of the edge.",
	"gauge",
);

/** Called before each render (gauges computed at scrape time). */
const collectors = new Set<() => void>();
/** Runs `fn` before each render; the returned function stops that. */
export function onRender(fn: () => void): () => void {
	collectors.add(fn);
	return () => collectors.delete(fn);
}

const families: { render(out: string[]): void }[] = [
	refused,
	refusedRoutes,
	restDuration,
	sessionStartRemaining,
	sessionStartTotal,
	sessionStartReset,
	guilds,
	guildsUnavailable,
	guildMembers,
	guildEvents,
	interactionResponse,
	interactions,
	restForwarded,
	mentionsCapped,
	shardReady,
	shardPing,
	shardEvents,
	backpressurePauses,
	botConnections,
	rss,
];

export function render(): string {
	for (const c of collectors) c();
	rss.set({}, process.memoryUsage().rss);
	const out: string[] = [];
	for (const f of families) f.render(out);
	return out.join("\n") + "\n";
}

export function startEdgeMetrics(port: number): http.Server {
	const server = http.createServer((req, res) => {
		if (req.method !== "GET" || req.url !== "/metrics") {
			res.writeHead(404).end();
			return;
		}
		const body = render();
		res.writeHead(200, {
			"content-type": "text/plain; version=0.0.4; charset=utf-8",
		}).end(body);
	});
	server.listen(port, "127.0.0.1");
	return server;
}
