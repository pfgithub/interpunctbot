// Prometheus metrics (src/observability/bot-metrics.ts): with INTERPUNCT_METRICS_PORT set the bot
// serves /metrics on 127.0.0.1 (the port + the bot process's index; 0 here). Checks the
// counters move and that the output carries no ids and no content.

import { describe, expect, it, vi } from "vitest";
import { freePort, useBot } from "../harness/bot";
import { sleep } from "../harness/conversation";

const port = await freePort();

describe("metrics endpoint", () => {
	const t = useBot({ env: { INTERPUNCT_METRICS_PORT: String(port) } });

	async function scrape(): Promise<string> {
		const res = await fetch(`http://127.0.0.1:${port}/metrics`);
		expect(res.status).toBe(200);
		expect(res.headers.get("content-type")).toMatch(
			/^text\/plain; version=0\.0\.4/,
		);
		return await res.text();
	}
	/** The value of one series, by its exact name+labels (0 if absent). */
	function value(text: string, series: string): number {
		const line = text.split("\n").find((l) => l.startsWith(series + " "));
		return line ? Number(line.slice(series.length + 1)) : 0;
	}

	it("counts commands, gateway events and REST calls, without ids or content", async () => {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		t.discord.deliverGuild(guild);

		const before = await scrape();
		const secret = "metrics-secret-content-4815162342";
		let start = t.discord.mark();
		t.discord.userSends(general, guild.owner, "ip!help " + secret);
		await t.discord.waitForBotMessage(general, { after: start });
		start = t.discord.mark();
		t.discord.userSends(general, guild.owner, "ip!nosuchcommand " + secret);
		await t.discord.waitForBotMessage(general, { after: start });
		// the counters are bumped right after the reply is sent
		await sleep(200);
		const after = await scrape();

		const delta = (s: string) => value(after, s) - value(before, s);
		expect(
			delta(
				`interpunct_commands_total{kind="prefix_default",command="help",result="ok"}`,
			),
		).toBe(1);
		expect(
			delta(
				`interpunct_commands_total{kind="prefix_default",command="unknown",result="ok"}`,
			),
		).toBe(1);
		expect(
			delta(`interpunct_gateway_events_total{type="MESSAGE_CREATE"}`),
		).toBeGreaterThanOrEqual(2);
		expect(
			delta(
				`interpunct_rest_requests_total{method="POST",route="/channels/:channel/messages",status="200"}`,
			),
		).toBeGreaterThanOrEqual(2);
		expect(value(after, "interpunct_gateway_ready")).toBe(1);
		expect(value(after, "process_resident_memory_bytes")).toBeGreaterThan(
			0,
		);
		expect(after).toMatch(
			/^nodejs_eventloop_lag_seconds\{quantile="0.99"\} /m,
		);
		// the edge counts refusals itself (interpunct_edge_refused_total); the bot doesn't
		expect(after).not.toContain("refused");

		// no snowflakes (ids are 17–20 digits), no content
		expect(after).not.toMatch(/(?<![\d.])\d{17,20}(?![\d.])/);
		expect(after).not.toContain(secret);
		expect(after).not.toContain(guild.id);
	});

	it("counts a gateway reconnect; the bot's ready handlers run once", async () => {
		const series = (event: string) =>
			`interpunct_gateway_connection_events_total{event="${event}"}`;
		const before = await scrape();
		expect(value(before, series("ready"))).toBe(1);
		expect(before).toMatch(/^interpunct_gateway_ping_seconds /m);
		const from = t.bot.events().length;
		t.discord.dropGateway();
		// the fake can't resume: the shard identifies again and is ready again
		await vi.waitFor(
			async () => expect(value(await scrape(), series("ready"))).toBe(2),
			{ timeout: 15_000 },
		);
		const after = await scrape();
		expect(value(after, series("reconnecting"))).toBeGreaterThanOrEqual(1);
		expect(value(after, series("disconnected"))).toBe(0);
		expect(value(after, "interpunct_gateway_ready")).toBe(1);
		// a reconnect isn't the bot becoming ready again
		expect(
			t.bot
				.events()
				.slice(from)
				.filter((e) => e.event === "ready"),
		).toEqual([]);
	});

	it("serves nothing but GET /metrics", async () => {
		expect((await fetch(`http://127.0.0.1:${port}/`)).status).toBe(404);
		expect(
			(
				await fetch(`http://127.0.0.1:${port}/metrics`, {
					method: "POST",
				})
			).status,
		).toBe(404);
	});
});
