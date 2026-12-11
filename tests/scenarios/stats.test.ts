// Product and growth numbers from the database (src/stats.ts): the first bot process
// exports them as gauges on /metrics and writes them to stats_daily. Here they are read
// every second (INTERPUNCT_STATS_SECONDS=1; 15 minutes in production).

import net from "node:net";
import { describe, expect, it, vi } from "vitest";
import { useBot } from "../harness/bot";

async function freePort(): Promise<number> {
	const srv = net.createServer();
	await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
	const port = (srv.address() as net.AddressInfo).port;
	await new Promise((r) => srv.close(r));
	return port;
}
const port = await freePort();

describe("stats", () => {
	const t = useBot({
		env: {
			INTERPUNCT_METRICS_PORT: String(port),
			INTERPUNCT_STATS_SECONDS: "1",
			INTERPUNCT_USAGE_FLUSH_SECONDS: "1",
		},
	});

	async function scrape(): Promise<string> {
		return await (await fetch(`http://127.0.0.1:${port}/metrics`)).text();
	}
	function value(text: string, series: string): number {
		const line = text.split("\n").find((l) => l.startsWith(series + " "));
		return line ? Number(line.slice(series.length + 1)) : NaN;
	}

	it("exports configured features, usage, table sizes and errors, and writes stats_daily", async () => {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const auto = guild.addChannel("auto");
		t.discord.deliverGuild(guild);
		const say = async (text: string) => {
			const start = t.discord.mark();
			t.discord.userSends(general, guild.owner, text);
			await t.discord.waitForBotMessage(general, { after: start });
		};
		await say("ip!set prefix !");
		await say(`!autodelete add 1h channel <#${auto.id}>`);
		await say("!nosuchcommand");

		let text = "";
		await vi.waitFor(
			async () => {
				text = await scrape();
				expect(
					value(
						text,
						`interpunct_configured_guilds{feature="prefix"}`,
					),
				).toBeGreaterThanOrEqual(1);
				expect(
					value(
						text,
						`interpunct_configured_guilds{feature="autodelete"}`,
					),
				).toBeGreaterThanOrEqual(1);
				expect(
					value(text, `interpunct_autodelete_rules{type="channel"}`),
				).toBeGreaterThanOrEqual(1);
				expect(
					value(
						text,
						`interpunct_usage_guilds{metric="active",key="any"}`,
					),
				).toBeGreaterThanOrEqual(1);
				expect(
					value(
						text,
						`interpunct_usage_guilds{metric="active_30d",key="any"}`,
					),
				).toBeGreaterThanOrEqual(1);
			},
			{ timeout: 15_000, interval: 500 },
		);
		expect(
			value(
				text,
				`interpunct_usage_today{metric="command",key="prefix_custom|autodelete add"}`,
			),
		).toBeGreaterThanOrEqual(1);
		expect(
			value(
				text,
				`interpunct_usage_today{metric="kind",key="prefix_custom"}`,
			),
		).toBeGreaterThanOrEqual(2);
		// the event counters are live (no database round trip)
		expect(
			value(
				text,
				`interpunct_usage_events_total{metric="unknown_command",key="replied"}`,
			),
		).toBeGreaterThanOrEqual(1);
		expect(
			value(text, `interpunct_db_rows{table="guilds"}`),
		).toBeGreaterThan(0);
		expect(
			value(text, `interpunct_db_rows{table="usage_daily"}`),
		).toBeGreaterThan(0);
		expect(value(text, `interpunct_games_active{window="1d"}`)).toBe(0);
		expect(value(text, `interpunct_error_fingerprints{state="new"}`)).toBe(
			0,
		);
		expect(value(text, "interpunct_guild_deletions_pending")).toBe(0);
		expect(
			value(text, `interpunct_retention_deleted_total{data="games"}`),
		).toBe(0);
		// no ids
		expect(text).not.toMatch(/(?<![\d.])\d{17,20}(?![\d.])/);

		const rows = await t.bot.query<{
			day: string;
			shard: number;
			metric: string;
			key: string;
			value: number | string;
		}>("select * from stats_daily");
		const get = (metric: string, key: string) =>
			Number(
				rows.find((r) => r.metric === metric && r.key === key)?.value ??
					NaN,
			);
		expect(get("configured_guilds", "prefix")).toBeGreaterThanOrEqual(1);
		expect(get("autodelete_rules", "channel")).toBeGreaterThanOrEqual(1);
		expect(get("db_rows", "guilds")).toBeGreaterThan(0);
		// each process writes its own guild count (one process here)
		expect(get("guilds", "all")).toBeGreaterThanOrEqual(1);
		const today = new Date().toISOString().slice(0, 10);
		for (const r of rows) {
			expect(r.day).toBe(today);
			expect(Number(r.shard)).toBe(0);
			expect(r.metric).toMatch(/^[a-z_]+$/);
			expect(r.key).toMatch(/^[a-z0-9_]+$/);
		}
	});
});
