// rank finds members the bot hasn't seen: the bot keeps no members (src/transport/guilds.ts
// has only its own roles), so it fetches the ones it needs.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";

describe("rank: members the bot hasn't cached", () => {
	const t = useBot();

	it("rank by id finds a member the bot hasn't cached", async () => {
		const guild = t.discord.createGuild();
		const channel = guild.addChannel("general");
		const quiet = t.discord.makeUser("quiet");
		guild.addMember(quiet);
		const sub10 = guild.addRole("SUB-10");
		guild.roles.find((r) => r.name === "inter·punct")!.position = 100;
		// a rank named sub-10, as the /quickrank panel stores it
		await t.bot.query(
			"insert into guilds (id, prefix, quickrank) values (?, ?, ?)",
			[
				guild.id,
				"ip!",
				JSON.stringify({
					nameAlias: { "sub-10": { name: "sub-10", role: sub10.id } },
					timeAlias: [],
					emojiAlias: {},
					providesAlias: {},
				}),
			],
		);
		t.discord.deliverGuild(guild);
		const start = t.discord.mark();
		t.discord.userSends(channel, guild.owner, `ip!rank ${quiet.id} sub-10`);
		const reply = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(t.discord.redact(reply.body.content)).toMatchInlineSnapshot(
			`"<@<user:owner>>, <@<user:quiet>>, You were given the role <@&<role:SUB-10>> by <@<user:owner>>"`,
		);
		expect(guild.members.get(quiet.id)!.roles).toEqual([sub10.id]);
	});
});
