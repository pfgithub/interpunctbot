// Product and growth numbers from the database (src/observability/db-stats.ts): the first bot process
// exports them as gauges on /metrics and writes them to stats_daily. Here they are read
// every second (INTERPUNCT_STATS_SECONDS=1; 15 minutes in production).

import { describe, expect, it, vi } from "vitest";
import { storedDeleteRule } from "../harness/features/autodelete";
import { freePort, useBot } from "../harness/bot";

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

	it("exports every usage metric, and the 30-day ones the bot keeps", async () => {
		const day = new Date().toISOString().slice(0, 10);
		for (const [metric, key] of [
			["error_hidden", "admins"],
			["error_hidden_30d", "admins"],
			["element_stale", "redrawn"],
		] as const)
			await t.bot.query(
				"insert into usage_daily (day, process, metric, key, count, guilds) values (?, 7, ?, ?, 1, 1)",
				[day, metric, key],
			);
		// the next stats run (one a second) after the rows were stored
		const text = await vi.waitFor(async () => {
			const scraped = await scrape();
			expect(
				value(
					scraped,
					`interpunct_usage_today{metric="element_stale",key="redrawn"}`,
				),
			).toBe(1);
			return scraped;
		});
		expect(
			value(
				text,
				`interpunct_usage_guilds{metric="error_hidden_30d",key="admins"}`,
			),
		).toBe(1);
		expect(
			value(
				text,
				`interpunct_usage_today{metric="error_hidden",key="admins"}`,
			),
		).toBe(1);
		expect(
			value(
				text,
				`interpunct_usage_today{metric="element_stale",key="redrawn"}`,
			),
		).toBe(1);
	});

	it("exports configured features, usage, table sizes and errors, and writes stats_daily", async () => {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const auto = guild.addChannel("auto");
		// a prefix and an autodelete rule, as /settings and the autodelete panel store them
		await t.bot.query(
			"insert into guilds (id, prefix, autodelete) values (?, '!', ?)",
			[
				guild.id,
				JSON.stringify({
					rules: [
						storedDeleteRule(1, 3_600_000, { channels: [auto.id] }),
					],
					nextId: 2,
				}),
			],
		);
		t.discord.deliverGuild(guild);
		const say = async (text: string) => {
			const start = t.discord.mark();
			t.discord.userSends(general, guild.owner, text);
			await t.discord.waitForBotMessage(general, { after: start });
		};
		await say("!ping");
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
					value(text, `interpunct_autodelete_rules{type="all"}`),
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
				`interpunct_usage_today{metric="command",key="prefix_custom|ping"}`,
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
			value(text, `interpunct_retention_deleted_total{data="elements"}`),
		).toBe(0);
		// no ids
		expect(text).not.toMatch(/(?<![\d.])\d{17,20}(?![\d.])/);

		const rows = await t.bot.query<{
			day: string;
			process: number;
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
		expect(get("autodelete_rules", "all")).toBeGreaterThanOrEqual(1);
		expect(get("db_rows", "guilds")).toBeGreaterThan(0);
		// each process writes its own guild count (one process here)
		expect(get("guilds", "all")).toBeGreaterThanOrEqual(1);
		const today = new Date().toISOString().slice(0, 10);
		for (const r of rows) {
			expect(r.day).toBe(today);
			expect(Number(r.process)).toBe(0);
			expect(r.metric).toMatch(/^[a-z_]+$/);
			expect(r.key).toMatch(/^[a-z0-9_]+$/);
		}
	});

	it("configured guilds: each set column counts its feature once; default rows count nothing", async () => {
		const features = [
			"prefix",
			"autodelete",
			"ticket",
			"welcome",
			"goodbye",
			"custom_commands",
			"autoban",
			"quickrank",
			"pinbottom",
		];
		const counts = async () => {
			const text = await scrape();
			return new Map(
				features.map((f) => [
					f,
					value(text, `interpunct_configured_guilds{feature="${f}"}`),
				]),
			);
		};
		await vi.waitFor(async () =>
			expect(Number.isNaN((await counts()).get("prefix"))).toBe(false),
		);
		const before = await counts();
		const hi = { message: "hi", channel: "1" };
		const rows: [string, Record<string, string | null>][] = [
			// defaults, written as the bot writes them
			["910000000000000001", { prefix: "ip!" }],
			[
				"910000000000000002",
				{ prefix: "ip!", member_messages: "{}", custom_commands: "{}" },
			],
			["910000000000000003", { prefix: "!" }],
			[
				"910000000000000004",
				{
					prefix: "ip!",
					autodelete: JSON.stringify({
						rules: [storedDeleteRule(1, 1, { users: ["1"] })],
						nextId: 2,
					}),
				},
			],
			// configured, then turned off again: still stored, not counted
			[
				"910000000000000005",
				{
					prefix: "ip!",
					autodelete: JSON.stringify({ rules: [], nextId: 2 }),
					autoban: "[]",
					member_messages: JSON.stringify({
						welcome: { message: "hi" },
						goodbye: { message: "", channel: "1" },
					}),
				},
			],
			["910000000000000006", { prefix: "ip!", ticket: "{}" }],
			[
				"910000000000000007",
				{
					prefix: "ip!",
					member_messages: JSON.stringify({ welcome: hi }),
				},
			],
			[
				"910000000000000008",
				{
					prefix: "ip!",
					member_messages: JSON.stringify({ goodbye: hi }),
				},
			],
			[
				"910000000000000009",
				{
					prefix: "ip!",
					custom_commands: JSON.stringify({
						quote: { type: "quotes", pasteId: "abc" },
					}),
				},
			],
			[
				"910000000000000010",
				{ prefix: "ip!", autoban: JSON.stringify(["spam"]) },
			],
			// quickrank and pinbottom with nothing set up: not counted
			[
				"910000000000000011",
				{
					prefix: "ip!",
					quickrank: JSON.stringify({ managerRole: "1" }),
					pinbottom: JSON.stringify({ "1": { lastCopy: "2" } }),
				},
			],
			[
				"910000000000000012",
				{
					prefix: "ip!",
					quickrank: JSON.stringify({
						byName: { mod: { name: "Mod", role: "1" } },
					}),
				},
			],
			[
				"910000000000000013",
				{
					prefix: "ip!",
					pinbottom: JSON.stringify({ "1": { message: "hi" } }),
				},
			],
		];
		for (const [id, cols] of rows) {
			const names = Object.keys(cols);
			await t.bot.query(
				`insert into guilds (id, ${names.map((n) => `"${n}"`).join(", ")}) values (?, ${names.map(() => "?").join(", ")})`,
				[id, ...Object.values(cols)],
			);
		}
		await vi.waitFor(
			async () => {
				const now = await counts();
				expect(
					Object.fromEntries(
						features.map((f) => [f, now.get(f)! - before.get(f)!]),
					),
				).toEqual({
					prefix: 1,
					autodelete: 1,
					ticket: 1,
					welcome: 1,
					goodbye: 1,
					custom_commands: 1,
					autoban: 1,
					quickrank: 1,
					pinbottom: 1,
				});
			},
			{ timeout: 15_000, interval: 500 },
		);
	});
});
