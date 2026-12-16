// src/lib/prometheus.ts: the counters and gauges, and how they render.

import { describe, expect, it } from "vitest";
import { Counter, Gauge, Registry } from "../../../src/lib/prometheus";

describe("Counter", () => {
	it("caps the number of series", () => {
		const c = new Counter(new Registry(2000), "test_capped_total", "test", [
			"k",
		]);
		for (let i = 0; i < 2100; i++) c.inc({ k: "v" + i });
		const out: string[] = [];
		c.render(out);
		expect(out.length).toBe(2 + 2000 + 1);
		expect(out.at(-1)).toBe(`test_capped_total{k="_other"} 100`);
	});

	it("refuses to go down", () => {
		const c = new Counter(new Registry(10), "test_down_total", "test");
		c.inc({}, 2);
		expect(() => c.inc({}, -3)).toThrow(
			"test_down_total can't go down (-3)",
		);
		const out: string[] = [];
		c.render(out);
		expect(out.at(-1)).toBe("test_down_total 2");
	});
});

describe("Gauge", () => {
	it("reads its values at each render", () => {
		const registry = new Registry(10);
		let n = 1;
		new Gauge(registry, "test_gauge", "test", ["k"], (g) =>
			g.set({ k: "a" }, n),
		);
		expect(registry.render()).toBe(
			'# HELP test_gauge test\n# TYPE test_gauge gauge\ntest_gauge{k="a"} 1\n',
		);
		n = 2;
		expect(registry.render()).toContain('test_gauge{k="a"} 2\n');
	});
});
