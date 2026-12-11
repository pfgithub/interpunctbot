// The edge's Prometheus metrics: GET /metrics on 127.0.0.1:INTERPUNCT_EDGE_METRICS_PORT
// (nix/monitoring.nix scrapes it as job "interpunct-edge"). Separate from the bot's
// src/metrics.ts on purpose: the edge stays small, and a compromised bot can't hide the
// edge's counts (alerts read the refusal counters from here).
//
// Labels are code-defined only (reasons, route templates, shard ids): no ids, no content.

import http from "http";

type Labels = Record<string, string>;

class Family {
	private series = new Map<string, { labels: Labels; value: number }>();
	constructor(
		readonly name: string,
		readonly help: string,
		readonly type: "counter" | "gauge",
	) {}
	private key(labels: Labels): string {
		return Object.entries(labels)
			.sort(([a], [b]) => (a < b ? -1 : 1))
			.map(([k, v]) => `${k}=${v}`)
			.join(",");
	}
	inc(labels: Labels = {}, by = 1): void {
		const k = this.key(labels);
		const s = this.series.get(k);
		if (s) s.value += by;
		else if (this.series.size < 500)
			this.series.set(k, { labels, value: by });
	}
	set(labels: Labels, value: number): void {
		const k = this.key(labels);
		const s = this.series.get(k);
		if (s) s.value = value;
		else if (this.series.size < 500) this.series.set(k, { labels, value });
	}
	render(out: string[]): void {
		out.push(
			`# HELP ${this.name} ${this.help}`,
			`# TYPE ${this.name} ${this.type}`,
		);
		for (const { labels, value } of this.series.values()) {
			const l = Object.entries(labels)
				.map(
					([k, v]) =>
						`${k}="${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`,
				)
				.join(",");
			out.push(`${this.name}${l ? "{" + l + "}" : ""} ${value}`);
		}
	}
}

/** Same name and reasons as the bot's counter (src/metrics.ts), so the alerts read either. */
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
const rss = new Family(
	"process_resident_memory_bytes",
	"Resident memory of the edge.",
	"gauge",
);

const families = [
	refused,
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
