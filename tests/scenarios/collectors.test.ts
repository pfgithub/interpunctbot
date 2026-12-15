// Transient collectors (src/bot/framework/events.ts) with two bot processes behind the
// edge: each guild's collector runs in the process that gets the guild's events, which
// the bot asserts in tests (src/bot/framework/events.ts; tests/harness/bot.ts fails a test whose
// bot printed a failed assertion).

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { shardOf, snowflake } from "../harness/fake-discord";

describe("collectors with two bot processes", () => {
	const t = useBot({ shards: 2, botProcesses: 2 });

	it("randomword's guess is collected on either process", async () => {
		t.discord.external.set("dummyimage.com/*", {
			status: 200,
			contentType: "image/png",
			body: "PNG",
		});
		for (const shard of [0, 1]) {
			let id: string;
			do id = snowflake();
			while (shardOf(id, 2) !== shard);
			const guild = t.discord.createGuild({ id });
			const channel = guild.addChannel("general");
			const member = t.discord.makeUser("member");
			guild.addMember(member);
			t.discord.deliverGuild(guild);

			const before = t.discord.externalCalls.length;
			let start = t.discord.mark();
			t.discord.userSends(channel, member, "ip!randomword");
			// the collector is listening once the bot starts "typing"
			await t.discord.waitForCall(
				(c) =>
					c.route === "POST /channels/:channel_id/typing" &&
					c.params.channel_id === channel.id,
				{ after: start },
			);
			const img = t.discord.externalCalls
				.slice(before)
				.find((c) => c.url.includes("dummyimage.com"))!;
			const word = decodeURIComponent(img.url.split("&text=")[1]!);

			start = t.discord.mark();
			t.discord.userSends(channel, member, word);
			const congrats = await t.discord.waitForBotMessage(channel, {
				after: start,
			});
			expect(congrats.body.content).toMatch(/^<@\d+> typed it first/);
		}
	});
});
