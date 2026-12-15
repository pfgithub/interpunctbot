// src/observability/metrics.ts, src/lib/prometheus.ts, src/observability/log.ts and env.ts helpers
// that don't need a bot.

import { afterEach, describe, expect, it, vi } from "vitest";
import { Counter, Gauge, Registry } from "../../src/lib/prometheus";
import { routeTemplate } from "../../src/observability/metrics";
import { formatLine, journalText } from "../../src/observability/log";
import { env } from "../../src/env";

describe("routeTemplate", () => {
	it("is the route table's template, so ids, tokens and emoji never become labels", () => {
		expect(
			routeTemplate(
				"/channels/123456789012345678/messages/223456789012345678",
			),
		).toBe("/channels/:channel/messages/:message");
		expect(
			routeTemplate("/channels/1/messages/2/reactions/%F0%9F%91%8D/@me"),
		).toBe("/channels/:channel/messages/:message/reactions/:emoji/@me");
		expect(
			routeTemplate("/channels/1/messages/2/reactions/custom:999/123"),
		).toBe("/channels/:channel/messages/:message/reactions/:emoji/:user");
		expect(
			routeTemplate(
				"/interactions/1/aW50ZXJhY3Rpb246MTIzNDU2Nzg5/callback",
			),
		).toBe("/interactions/:interaction/:token/callback");
		expect(
			routeTemplate("/webhooks/1/some_Token-abc/messages/@original"),
		).toBe("/webhooks/:app/:token/messages/:message");
		expect(routeTemplate("/guilds/1/members/2/roles/3?reason=x")).toBe(
			"/guilds/:guild/members/:user/roles/:role",
		);
		expect(routeTemplate("/users/@me/channels")).toBe(
			"/users/@me/channels",
		);
	});
	it("is _unmatched for a route not in the table", () => {
		expect(routeTemplate("/guilds/1/Something-Odd")).toBe("_unmatched");
		expect(routeTemplate("/users/@me")).toBe("_unmatched");
	});
});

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

describe("formatLine", () => {
	it("prints key=value fields, quoting where needed, errors as their message", () => {
		expect(
			formatLine("left guild", { guild: "123", n: 2, skip: undefined })
				.line,
		).toBe("left guild guild=123 n=2");
		expect(formatLine("x", { why: "a b", q: 'say "hi"' }).line).toBe(
			`x why="a b" q="say \\"hi\\""`,
		);
		const r = formatLine("failed", { err: new TypeError("bad thing") });
		expect(r.line).toBe(`failed err="TypeError: bad thing"`);
		expect(r.stack).toMatch(/^\s+at /);
	});
});

describe("journalText", () => {
	it("prefixes every line with the priority and tags the first with the process", () => {
		expect(
			journalText("error", "failed err=x\n    at f\n    at g", "2"),
		).toBe("<3>failed err=x process=2\n<3>    at f\n<3>    at g\n");
		expect(journalText("info", "hi", "")).toBe("<6>hi\n");
	});
});

describe("env.journalStream", () => {
	afterEach(() => vi.unstubAllEnvs());
	it("is systemd's device:inode, or undefined", () => {
		vi.stubEnv("JOURNAL_STREAM", "8:12345");
		expect(env.journalStream).toEqual({ device: "8", inode: "12345" });
		vi.stubEnv("JOURNAL_STREAM", "nonsense");
		expect(env.journalStream).toBeUndefined();
		vi.stubEnv("JOURNAL_STREAM", "");
		expect(env.journalStream).toBeUndefined();
	});
});
