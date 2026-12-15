// src/observability/metrics.ts, src/lib/prometheus.ts and src/observability/log.ts helpers
// that don't need a bot.

import { describe, expect, it } from "vitest";
import { Counter, Registry } from "../../src/lib/prometheus";
import { routeTemplate } from "../../src/observability/metrics";
import { formatLine } from "../../src/observability/log";

describe("routeTemplate", () => {
	it("replaces ids, tokens and emoji, keeps Discord's route words", () => {
		expect(
			routeTemplate(
				"/channels/123456789012345678/messages/223456789012345678",
			),
		).toBe("/channels/:id/messages/:id");
		expect(
			routeTemplate("/channels/1/messages/2/reactions/%F0%9F%91%8D/@me"),
		).toBe("/channels/:id/messages/:id/reactions/:emoji/@me");
		expect(
			routeTemplate("/channels/1/messages/2/reactions/custom:999/123"),
		).toBe("/channels/:id/messages/:id/reactions/:emoji/:id");
		expect(
			routeTemplate(
				"/interactions/1/aW50ZXJhY3Rpb246MTIzNDU2Nzg5/callback",
			),
		).toBe("/interactions/:id/:token/callback");
		expect(
			routeTemplate("/webhooks/1/some_Token-abc/messages/@original"),
		).toBe("/webhooks/:id/:token/messages/@original");
		expect(routeTemplate("/guilds/1/members/2/roles/3?reason=x")).toBe(
			"/guilds/:id/members/:id/roles/:id",
		);
		expect(routeTemplate("/users/@me/channels")).toBe(
			"/users/@me/channels",
		);
		expect(routeTemplate("/guilds/1/Something-Odd")).toBe(
			"/guilds/:id/:other",
		);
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
