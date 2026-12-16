// Prometheus metrics in the text exposition format, without a dependency: counters, gauges
// and histograms with labels, in a registry that renders them. The bot processes
// (src/observability/bot-metrics.ts) and the edge (src/edge/edge-metrics.ts) each have a registry.
//
// A metric's label names are fixed in code; every label value goes through the registry's
// series limit: past it, new label combinations are counted under "_other", so a bug that
// passes something unbounded can't blow up memory or Prometheus.
//
// serveMetrics serves a registry's text as GET /metrics, for both.

import http from "node:http";
import type { Logger } from "../observability/log";

type Labels = Record<string, string>;

interface Rendered {
	render(out: string[]): void;
}

export class Registry {
	private readonly metrics: Rendered[] = [];
	private readonly beforeRender = new Set<() => void>();
	/** `maxSeries`: label combinations per metric before "_other". */
	constructor(readonly maxSeries: number) {}

	add(m: Rendered): void {
		this.metrics.push(m);
	}

	/** Runs `fn` before each render (values read at scrape time); the result stops that. */
	onRender(fn: () => void): () => void {
		this.beforeRender.add(fn);
		return () => this.beforeRender.delete(fn);
	}

	render(): string {
		for (const fn of this.beforeRender) fn();
		const out: string[] = [];
		for (const m of this.metrics) m.render(out);
		return out.join("\n") + "\n";
	}
}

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

/** A number as Prometheus writes it. */
export function formatValue(n: number): string {
	if (Number.isNaN(n)) return "NaN";
	if (n === Infinity) return "+Inf";
	if (n === -Infinity) return "-Inf";
	return String(n);
}

abstract class Labeled<V> implements Rendered {
	protected series = new Map<string, { values: string[]; v: V }>();
	constructor(
		private readonly registry: Registry,
		readonly name: string,
		readonly help: string,
		readonly type: "counter" | "gauge" | "histogram",
		readonly labelNames: readonly string[],
		private readonly init: () => V,
	) {
		registry.add(this);
	}
	abstract render(out: string[]): void;
	protected get(labels: Labels): V {
		// eslint-disable-next-line local/no-proto-key-lookup -- label names are the metric's own, fixed in code
		let values = this.labelNames.map((n) => String(labels[n] ?? ""));
		let key = values.join("\0");
		let s = this.series.get(key);
		if (!s) {
			if (this.series.size >= this.registry.maxSeries) {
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

/** A metric with one number per label combination. */
abstract class Valued extends Labeled<{ n: number }> {
	render(out: string[]): void {
		this.header(out);
		for (const { values, v } of this.series.values())
			out.push(
				`${this.name}${labelString(this.labelNames, values)} ${formatValue(v.n)}`,
			);
	}
	inc(labels: Labels = {}, by = 1): void {
		this.get(labels).n += by;
	}
}

export class Counter extends Valued {
	constructor(
		registry: Registry,
		name: string,
		help: string,
		labelNames: readonly string[] = [],
	) {
		super(registry, name, help, "counter", labelNames, () => ({ n: 0 }));
	}
	/** A counter only goes up: a negative `by` throws. */
	override inc(labels: Labels = {}, by = 1): void {
		if (by < 0) throw new RangeError(`${this.name} can't go down (${by})`);
		super.inc(labels, by);
	}
}

export class Gauge extends Valued {
	/** `collect`: sets the gauge's values at each render (values read at scrape time). */
	constructor(
		registry: Registry,
		name: string,
		help: string,
		labelNames: readonly string[] = [],
		private readonly collect?: (g: Gauge) => void,
	) {
		super(registry, name, help, "gauge", labelNames, () => ({ n: 0 }));
	}
	set(labels: Labels, n: number): void {
		this.get(labels).n = n;
	}
	override render(out: string[]): void {
		this.collect?.(this);
		super.render(out);
	}
}

/** Cumulative buckets (`le`), sum and count per label combination. */
export class Histogram extends Labeled<{
	buckets: number[];
	sum: number;
	count: number;
}> {
	constructor(
		registry: Registry,
		name: string,
		help: string,
		readonly bounds: readonly number[],
		labelNames: readonly string[] = [],
	) {
		super(registry, name, help, "histogram", labelNames, () => ({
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
					`${this.name}_bucket${labelString(this.labelNames, values, `le="${formatValue(b)}"`)} ${v.buckets[i]}`,
				),
			);
			out.push(
				`${this.name}_bucket${labelString(this.labelNames, values, 'le="+Inf"')} ${v.count}`,
				`${this.name}_sum${labelString(this.labelNames, values)} ${formatValue(v.sum)}`,
				`${this.name}_count${labelString(this.labelNames, values)} ${v.count}`,
			);
		}
	}
}

/**
 * Serves `render()` as GET /metrics on `host`:`port` (a query string is ignored); anything
 * else is a 404, and a render that throws a 500. A server that fails (its port taken) is
 * logged, not thrown: the process runs on without its metrics. The server doesn't keep the
 * process alive. `onListening` runs once it listens.
 */
export function serveMetrics(opts: {
	port: number;
	host: string;
	render: () => string;
	log: Logger;
	onListening?: () => void;
}): http.Server {
	const { port, host, log } = opts;
	const server = http.createServer((req, res) => {
		if (
			req.method !== "GET" ||
			(req.url ?? "").split("?")[0] !== "/metrics"
		) {
			res.writeHead(404).end();
			return;
		}
		try {
			const body = opts.render();
			res.writeHead(200, {
				"content-type": "text/plain; version=0.0.4; charset=utf-8",
			}).end(body);
		} catch (e) {
			log.error("render failed", { err: e });
			res.writeHead(500).end();
		}
	});
	server.on("error", (e) => log.error("server failed", { port, err: e }));
	server.listen(port, host, opts.onListening);
	server.unref();
	return server;
}
