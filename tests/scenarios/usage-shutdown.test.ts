// Usage counters (src/observability/command-usage.ts) with the production flush interval (5 minutes):
// nothing is written per command, and what was counted since the last flush is
// written when the bot gets SIGTERM (systemd stops the service that way).
// Its own file: the last test stops the bot.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";

describe("usage counters on shutdown", () => {
	const t = useBot();

	it("no database write per command; SIGTERM flushes, then the bot exits", async () => {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		t.discord.deliverGuild(guild);
		for (let i = 0; i < 3; i++) {
			const start = t.discord.mark();
			t.discord.userSends(general, guild.owner, "ip!ping");
			await t.discord.waitForBotMessage(general, { after: start });
		}
		await new Promise((r) => setTimeout(r, 500));
		expect(await t.bot.query("select * from usage_daily")).toEqual([]);

		expect(await t.bot.kill("SIGTERM")).toBe(0);
		expect(t.bot.output()).toContain(
			"bot: saving the usage counters before exiting signal=SIGTERM",
		);
		const rows = await t.bot.query<{
			metric: string;
			key: string;
			count: number;
			guilds: number;
			process: number;
		}>(
			"select process, metric, key, count, guilds from usage_daily where metric = 'command'",
		);
		expect(
			rows.map((r) => ({
				...r,
				count: Number(r.count),
				guilds: Number(r.guilds),
				process: Number(r.process),
			})),
		).toEqual([
			{
				process: 0,
				metric: "command",
				key: "prefix_default|ping",
				count: 3,
				guilds: 1,
			},
		]);
	});
});
