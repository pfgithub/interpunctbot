import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import {
	Perm,
	type FakeChannel,
	type FakeMessage,
	type FakeUser,
} from "../../sim/fake-discord";
import { idByLabelOrName, textOf } from "../harness/layout";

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
		const member = guild.addUser("member");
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
			`<:success:0> inter·punct is online and can reply.`,
		);
		// a reply to the command, which doesn't ping its author
		expect(reply.body.message_reference).toEqual({
			message_id: expect.any(String),
			fail_if_not_exists: false,
		});
		expect(reply.body.allowed_mentions).toEqual({
			parse: [],
			users: [],
			roles: [],
		});
	});

	it("without Read Message History, the answer names the author instead of replying", async () => {
		const { channel, member } = setup({
			botPermissions:
				Perm.ViewChannel |
				Perm.SendMessages |
				Perm.EmbedLinks |
				Perm.AddReactions |
				Perm.UseExternalEmojis,
			everyonePermissions: Perm.ViewChannel | Perm.SendMessages,
		});
		const start = t.discord.mark();
		t.discord.userSends(channel, member, "ip!ping");
		const reply = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(reply.body.content).toMatch(new RegExp(`^<@${member.id}>, `));
		expect(reply.body.message_reference).toBeUndefined();
	});

	it("falls back to a plain ✅ without the external emoji permission", async () => {
		const { channel, member } = setup({
			// everything /test checks for, but not Use External Emojis
			botPermissions:
				Perm.ViewChannel |
				Perm.SendMessages |
				Perm.ReadMessageHistory |
				Perm.EmbedLinks |
				Perm.AddReactions |
				Perm.ManageMessages,
			everyonePermissions: Perm.ViewChannel | Perm.SendMessages,
		});
		const start = t.discord.mark();
		t.discord.userSends(channel, member, "ip!test");
		const reply = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(reply.body.content).toMatch(
			/^✅ inter·punct is online and can reply/,
		);
	});

	it("is case-insensitive and answers a mention prefix", async () => {
		const { channel, member } = setup();
		let start = t.discord.mark();
		t.discord.userSends(channel, member, "IP!TEST");
		await t.discord.waitForBotMessage(channel, {
			after: start,
			match: /online and can reply/,
		});

		start = t.discord.mark();
		t.discord.userSends(channel, member, `<@${t.discord.botUser.id}> test`);
		await t.discord.waitForBotMessage(channel, {
			after: start,
			match: /online and can reply/,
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
			`"<:error:0> There's no command \`ip!definitelynotacommand\`. To see the commands, use </help:<id>>."`,
		);
	});

	it("an unknown command close to one suggests it", async () => {
		const { channel, member } = setup();
		const start = t.discord.mark();
		t.discord.userSends(channel, member, "ip!purg 5");
		const reply = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(t.discord.redact(reply.body.content)).toBe(
			"<:error:0> There's no command `ip!purg`. Did you mean `ip!purge`? To see the commands, use </help:<id>>.",
		);
	});

	it("ignores ordinary messages and other bots", async () => {
		const { guild, channel, member } = setup();
		const otherBot = t.discord.createUser("otherbot", { bot: true });
		guild.addMember(otherBot);
		const start = t.discord.mark();
		t.discord.userSends(channel, member, "hello there");
		t.discord.userSends(channel, otherBot, "ip!test");
		// then something that does get answered, so we know the bot has processed the earlier messages
		t.discord.userSends(channel, member, "ip!test");
		await t.discord.waitForBotMessage(channel, { after: start });
		await t.discord.barrier(channel);
		expect(
			t.discord
				.callsSince(start, (c) => c.method !== "GET")
				.map((c) => c.route),
		).toEqual(["POST /channels/:channel/messages"]);
	});

	/** A button on `msg` by its label, or by the end of its custom_id. */
	const button = (msg: FakeMessage, name: string): string =>
		idByLabelOrName(msg, name);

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
			`"<:error:0> You need the **Manage Server** permission to use \`ip!settings\`."`,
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
			match: /online and can reply/,
		});

		// and the old prefix no longer works
		start = t.discord.mark();
		t.discord.userSends(channel, member, "!!test");
		await t.discord.waitForBotMessage(channel, {
			after: start,
			match: /online and can reply/,
		});

		// and the old prefix no longer works
		start = t.discord.mark();
		t.discord.userSends(channel, member, "ip!test");
		t.discord.userSends(channel, member, "!!test"); // marker
		await t.discord.waitForBotMessage(channel, {
			after: start,
			match: /online and can reply/,
		});
		await t.discord.barrier(channel);
		expect(
			t.discord.callsSince(
				start,
				(c) => c.route === "POST /channels/:channel/messages",
			),
		).toHaveLength(1);
	});
});
