import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import {
	Perm,
	type FakeChannel,
	type FakeMessage,
	type FakeUser,
} from "../harness/fake-discord";
import { rowsOf, textOf } from "../harness/layout";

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
			`<@${member.id}>, <:success:0> it works! This is the default webpage for this web server.`,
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
			`"<@<user:member>>, <:error:0> I don't know the command \`ip!definitelynotacommand\`. To see the commands, use \`ip!help\`."`,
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

	/** A button on `msg` by its label, or by the end of its custom_id. */
	const button = (msg: FakeMessage, name: string): string =>
		rowsOf(msg as any)
			.flatMap((r) => r.components)
			.find((c) => c.label === name || c.custom_id?.endsWith("|" + name))
			.custom_id;

	/** `user` opens /settings as a text command; the panel message. */
	async function openSettings(
		channel: FakeChannel,
		user: FakeUser,
	): Promise<FakeMessage> {
		const start = t.discord.mark();
		t.discord.userSends(channel, user, "ip!settings");
		await t.discord.waitForBotMessage(channel, { after: start });
		return t.discord.botMessagesIn(channel).at(-1)!;
	}

	it("only lets people with Manage Server change the prefix", async () => {
		const { channel, member, owner } = setup();
		const start = t.discord.mark();
		t.discord.userSends(channel, member, "ip!settings");
		const reply = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(t.discord.redact(reply.body.content)).toMatchInlineSnapshot(
			`"<@<user:member>>, <:error:0> You need the **Manage Server** permission to use \`ip!settings\`."`,
		);
		// nor through someone else's panel: General's → (the "g" button) checks the presser
		const panel = await openSettings(channel, owner);
		const press = await t.discord.waitForInteractionResponse(
			t.discord.clickButton(panel, member, button(panel, "g")),
		);
		expect(press.type).toBe(4);
		expect(press.data.flags & 64).toBe(64);
		expect(press.data.content).toContain(
			"You need the **Manage Server** permission",
		);
	});

	it("uses a custom prefix once set", async () => {
		const { channel, member, owner } = setup();
		// /settings → General → Change, then the Prefix form
		const panel = await openSettings(channel, owner);
		await t.discord.waitForInteractionResponse(
			t.discord.clickButton(panel, owner, button(panel, "g")),
		);
		const form = await t.discord.waitForInteractionResponse(
			t.discord.clickButton(panel, owner, button(panel, "Change")),
		);
		expect(form.type).toBe(9);
		const saved = await t.discord.waitForInteractionResponse(
			t.discord.submitLabelledModal(
				channel,
				owner,
				form.data.custom_id,
				{ prefix: { type: 4, value: "!!" } },
				{ message: panel },
			),
		);
		expect(saved.type).toBe(7);
		expect(textOf(panel as any)).toContain("**Prefix:** `!!`");

		let start = t.discord.mark();
		t.discord.userSends(channel, member, "!!test");
		await t.discord.waitForBotMessage(channel, {
			after: start,
			match: /it works!/,
		});

		// and the old prefix no longer works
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
