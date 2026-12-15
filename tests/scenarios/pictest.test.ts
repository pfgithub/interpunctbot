// The picture tests (src/bot/features/pictest), loaded only with INTERPUNCT_PICTURE_TESTS=1
// and only for the bot's owners: watching a channel reports the attachments of what is sent
// there, and pictest flags reports a linked message's.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { snowflake, type FakeUser } from "../harness/fake-discord";

const OWNER_ID = "900000000000000002";

describe("pictest", () => {
	const t = useBot({
		owners: [OWNER_ID],
		env: { INTERPUNCT_PICTURE_TESTS: "1" },
		edgeEnv: { INTERPUNCT_PICTURE_TESTS: "1" },
	});

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const owner: FakeUser = {
			...t.discord.makeUser("hoster"),
			id: OWNER_ID,
		};
		guild.addMember(owner);
		t.discord.deliverGuild(guild);
		return { guild, general, owner };
	}

	const picture = (filename: string, flags: number) => ({
		id: snowflake(),
		filename,
		size: 1,
		url: `https://cdn.discordapp.com/attachments/1/2/${filename}`,
		proxy_url: `https://media.discordapp.net/attachments/1/2/${filename}`,
		content_type: "image/png",
		flags,
	});

	async function botSays(
		send: () => unknown,
		channel: ReturnType<typeof setup>["general"],
		match?: RegExp,
	) {
		const start = t.discord.mark();
		send();
		const posted = await t.discord.waitForBotMessage(channel, {
			after: start,
			...(match ? { match } : {}),
		});
		return t.discord.redact(posted.body.content);
	}

	it("only the bot's owners can use it", async () => {
		const s = setup();
		const member = t.discord.makeUser("member");
		s.guild.addMember(member);
		expect(
			await botSays(
				() =>
					t.discord.userSends(s.general, member, "ip!pictest watch"),
				s.general,
			),
		).toBe(
			"<@<user:member>>, <:error:0> Only the bot's owner can use </pictest watch:<id>>.",
		);
	});

	it("watch reports the attachments of each message sent with a file", async () => {
		const s = setup();
		expect(
			await botSays(
				() =>
					t.discord.userSends(s.general, s.owner, "ip!pictest watch"),
				s.general,
			),
		).toBe(
			"<@<id>>, Watching this channel for 15 minutes: send a message with a picture.",
		);
		expect(
			await botSays(
				() =>
					t.discord.userSends(s.general, s.owner, "look", {
						attachments: [picture("cat.png", 8 | 16)],
					}),
				s.general,
				/🔎/,
			),
		).toMatch(
			/^🔎 \*\*message <id> from <@<id>>, when it was sent\*\* \(Message Create\)\n• attachment `cat\.png`: flags 24 \(spoiler, EXPLICIT\), not signed \(no ex\/is\/hm\)$/,
		);
	});

	it("flags reports a linked message's attachments", async () => {
		const s = setup();
		const m = t.discord.userSends(s.general, s.owner, "here", {
			attachments: [picture("dog.png", 0)],
		});
		expect(
			await botSays(
				() =>
					t.discord.userSends(
						s.general,
						s.owner,
						`ip!pictest flags https://discord.com/channels/${s.guild.id}/${s.general.id}/${m.id}`,
					),
				s.general,
			),
		).toMatch(
			/^<@<id>>, \*\*message <id> now\*\*\n• attachment `dog\.png`: flags 0 \(none\), not signed \(no ex\/is\/hm\)\nI'll post any Message Update on it for 15 minutes\.$/,
		);
	});
});
