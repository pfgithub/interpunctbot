// The edge relays a shard's identify burst (a GUILD_CREATE per guild) to a bot that processes
// it more slowly. It must not buffer the burst in its own memory: it pauses the shards'
// sockets while the bot's socket is congested (src/edge/gateway.ts, setShardsPaused, which
// reaches into @discordjs/ws internals; this test notices if an update breaks that).
// Measured: 4,000 guilds → edge RSS ~95 MB with the pause, ~270 MB without.

import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { FakeDiscord } from "../harness/fake-discord";
import { startBot } from "../harness/bot";

const rssMb = (pid: number) =>
	+/VmRSS:\s+(\d+)/.exec(
		fs.readFileSync(`/proc/${pid}/status`, "utf8"),
	)![1]! / 1024;

describe("edge memory", () => {
	it("doesn't hold the identify burst in memory", async () => {
		const discord = await FakeDiscord.start();
		for (let g = 0; g < 4000; g++) {
			const guild = discord.createGuild();
			for (let c = 0; c < 15; c++) guild.addChannel("channel-" + c);
			for (let r = 0; r < 15; r++) guild.addRole("role-" + r);
			for (let m = 0; m < 25; m++)
				guild.addMember(discord.createUser("user" + m));
		}
		const bot = await startBot(discord, {});
		try {
			// Ready comes after every GUILD_CREATE, so the burst has gone through
			expect(rssMb(bot.edge.pid!)).toBeLessThan(170);
		} finally {
			await bot.stop();
			await discord.stop();
		}
	}, 120_000);
});
