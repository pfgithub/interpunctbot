import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { Perm } from "../harness/fake-discord";

describe("text commands", () => {
	const t = useBot();

	/** A fresh guild per test: owner, one ordinary member, #general. */
	function setup(
		opts: { botPermissions?: bigint; everyonePermissions?: bigint } = {},
	) {
		const guild = t.discord.createGuild({
			botPermissions: opts.botPermissions,
		});
		if (opts.everyonePermissions !== undefined)
			guild.everyone.permissions = opts.everyonePermissions;
		const channel = guild.addChannel("general");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		return { guild, channel, member, owner: guild.owner };
	}

	it("ip!test replies with success", async () => {
		const { channel, member } = setup();
		const start = t.discord.mark();
		t.discord.userSends(channel, member, "ip!test");
		const reply = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(reply.body.content).toBe(
			`<@${member.id}>, <:success:508840840416854026> it works! This is the default webpage for this web server.`,
		);
		expect(reply.body.allowed_mentions).toEqual({
			parse: [],
			users: [],
			roles: [],
		});
	});

	it("falls back to a plain ✅ without the external emoji permission", async () => {
		const { channel, member } = setup({
			botPermissions:
				Perm.ViewChannel | Perm.SendMessages | Perm.ReadMessageHistory,
			everyonePermissions: Perm.ViewChannel | Perm.SendMessages,
		});
		const start = t.discord.mark();
		t.discord.userSends(channel, member, "ip!test");
		const reply = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(reply.body.content).toMatch(/^<@\d+>, ✅ it works!/);
	});

	it("is case-insensitive and answers a mention prefix", async () => {
		const { channel, member } = setup();
		let start = t.discord.mark();
		t.discord.userSends(channel, member, "IP!TEST");
		await t.discord.waitForBotMessage(channel, {
			after: start,
			match: /it works!/,
		});

		start = t.discord.mark();
		t.discord.userSends(channel, member, `<@${t.discord.botUser.id}> test`);
		await t.discord.waitForBotMessage(channel, {
			after: start,
			match: /it works!/,
		});
	});

	it("reports unknown commands", async () => {
		const { channel, member } = setup();
		const start = t.discord.mark();
		t.discord.userSends(channel, member, "ip!definitelynotacommand");
		const reply = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(t.discord.redact(reply.body.content)).toMatchInlineSnapshot(
			`"<@<user:member>>, <:error:<id>> Command \`ip!definitelynotacommand\` not found. Type \`ip!help\` for a list of commands."`,
		);
	});

	it("ignores ordinary messages and other bots", async () => {
		const { guild, channel, member } = setup();
		const otherBot = t.discord.makeUser("otherbot", { bot: true });
		guild.addMember(otherBot);
		const start = t.discord.mark();
		t.discord.userSends(channel, member, "hello there");
		t.discord.userSends(channel, otherBot, "ip!test");
		// then something that does get answered, so we know the bot has processed the earlier messages
		t.discord.userSends(channel, member, "ip!test");
		await t.discord.waitForBotMessage(channel, { after: start });
		await new Promise((r) => setTimeout(r, 200));
		expect(
			t.discord
				.callsSince(start, (c) => c.method !== "GET")
				.map((c) => c.route),
		).toEqual(["POST /channels/:channel_id/messages"]);
	});

	it("only lets people with Manage Server change the prefix", async () => {
		const { channel, member } = setup();
		const start = t.discord.mark();
		t.discord.userSends(channel, member, "ip!set prefix !!");
		const reply = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(t.discord.redact(reply.body.content)).toMatchInlineSnapshot(
			`"<@<user:member>>, <:error:<id>> You need permisison to \`Manage Server\` to use this command"`,
		);
	});

	it("uses a custom prefix once set", async () => {
		const { channel, member, owner } = setup();
		let start = t.discord.mark();
		t.discord.userSends(channel, owner, "ip!set prefix !!");
		const set = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(t.discord.redact(set.body.content)).toMatchInlineSnapshot(`
			"<@<user:owner>>, <:success:<id>> Prefix changed to !!.
			> Try it out with \`!!test\`."
		`);

		start = t.discord.mark();
		t.discord.userSends(channel, member, "!!test");
		await t.discord.waitForBotMessage(channel, {
			after: start,
			match: /it works!/,
		});

		// and the old prefix no longer works
		start = t.discord.mark();
		t.discord.userSends(channel, member, "ip!test");
		t.discord.userSends(channel, member, "!!test"); // marker
		await t.discord.waitForBotMessage(channel, {
			after: start,
			match: /it works!/,
		});
		await new Promise((r) => setTimeout(r, 200));
		expect(
			t.discord.callsSince(
				start,
				(c) => c.route === "POST /channels/:channel_id/messages",
			),
		).toHaveLength(1);
	});
});
