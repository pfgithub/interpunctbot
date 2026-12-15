// emoji restrict / unrestrict / inspect: what settings.test.ts doesn't cover (its
// "emoji" block has the main flow).

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { Perm, type FakeChannel, type FakeUser } from "../harness/fake-discord";

describe("emoji", () => {
	const t = useBot();

	function setup(opts: { botPermissions?: bigint } = {}) {
		const guild = t.discord.createGuild(opts);
		const channel = guild.addChannel("general");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		const emoji = t.discord.addEmoji(guild, "pog");
		return { guild, channel, member, owner: guild.owner, emoji };
	}

	async function cmd(
		channel: FakeChannel,
		user: FakeUser,
		text: string,
	): Promise<string> {
		const start = t.discord.mark();
		t.discord.userSends(channel, user, text);
		const reply = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		return t.discord.redact(reply.body.content);
	}

	it("inspect an emoji anyone can use", async () => {
		const s = setup();
		expect(await cmd(s.channel, s.member, `ip!emoji inspect ${s.emoji.id}`))
			.toMatchInlineSnapshot(`
				"<@<user:member>>, **Emoji <:pog:<emoji:pog>>**:
				**Image**: https://cdn.discordapp.com/emojis/<emoji:pog>.png"
			`);
	});

	it("the audit log reason names who ran the command", async () => {
		const s = setup();
		s.guild.addRole("vip");
		const reasons = async (text: string) => {
			const start = t.discord.mark();
			await cmd(s.channel, s.owner, text);
			return t.discord
				.callsSince(
					start,
					(c) =>
						c.route === "PATCH /guilds/:guild_id/emojis/:emoji_id",
				)
				.map((c) => c.auditLogReason);
		};
		expect(await reasons(`ip!emoji restrict ${s.emoji.id} vip`)).toEqual([
			"@owner",
		]);
		expect(await reasons(`ip!emoji unrestrict ${s.emoji.id} vip`)).toEqual([
			"@owner",
		]);
		expect(await reasons(`ip!emoji unrestrict ${s.emoji.id}`)).toEqual([
			"@owner",
		]);
	});

	it("restrict: a missing role, and the bot without Manage Emojis", async () => {
		const s = setup();
		expect(
			await cmd(
				s.channel,
				s.owner,
				`ip!emoji restrict <:pog:${s.emoji.id}>`,
			),
		).toMatchInlineSnapshot(`
			"<@<user:owner>>, <:error:0> I can\\'t find that role. Mention it, type its exact name, or use its ID.
			Usage: \`ip!emoji restrict <emoji> <role>\`
			For example: \`ip!emoji restrict :pog: @vip\`
			[Help: emoji restrict](<https://interpunct.info/help/emoji/restrict>)"
		`);
		const noPerms = setup({
			botPermissions: Perm.ViewChannel | Perm.SendMessages,
		});
		const vip = noPerms.guild.addRole("vip");
		expect(
			await cmd(
				noPerms.channel,
				noPerms.owner,
				`ip!emoji restrict <:pog:${noPerms.emoji.id}> <@&${vip.id}>`,
			),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>, <:error:0> I need the **Manage Expressions** permission in this channel to use \`ip!emoji restrict\`. Give it to my role in the channel's permissions, then try again."`,
		);
	});

	it("unrestrict: no emoji, an unknown emoji, a role of two", async () => {
		const s = setup();
		s.guild.addRole("twin");
		s.guild.addRole("twin");
		expect(await cmd(s.channel, s.owner, "ip!emoji unrestrict"))
			.toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:0> I need a custom emoji from this server here. Pick it from the emoji menu or use its ID.
				Usage: \`ip!emoji unrestrict <emoji> [role]\`
				For example: \`ip!emoji unrestrict :pog:\`
				[Help: emoji unrestrict](<https://interpunct.info/help/emoji/unrestrict>)"
			`);
		expect(await cmd(s.channel, s.owner, "ip!emoji unrestrict :pog:"))
			.toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:0> I need a custom emoji from this server here. Pick it from the emoji menu or use its ID.
				Usage: \`ip!emoji unrestrict <emoji> [role]\`
				For example: \`ip!emoji unrestrict :pog:\`
				[Help: emoji unrestrict](<https://interpunct.info/help/emoji/unrestrict>)"
			`);
		expect(
			await cmd(
				s.channel,
				s.owner,
				"ip!emoji unrestrict <:nope:123456789012345678>",
			),
		).toMatchInlineSnapshot(`
			"<@<user:owner>>, <:error:0> I need a custom emoji from this server here. Pick it from the emoji menu or use its ID.
			Usage: \`ip!emoji unrestrict <emoji> [role]\`
			For example: \`ip!emoji unrestrict :pog:\`
			[Help: emoji unrestrict](<https://interpunct.info/help/emoji/unrestrict>)"
		`);
		expect(
			await cmd(
				s.channel,
				s.owner,
				`ip!emoji unrestrict <:pog:${s.emoji.id}> twin`,
			),
		).toMatchInlineSnapshot(`
			"<@<user:owner>>, <:error:0> There are 2 roles named twin. Either rename the others or use a Role ID.
			> @twin (\`<role:twin>\`), @twin (\`<role:twin>\`)
			More than one role matches that. Mention the role or use its ID.
			Usage: \`ip!emoji unrestrict <emoji> [role]\`
			For example: \`ip!emoji unrestrict :pog:\`
			[Help: emoji unrestrict](<https://interpunct.info/help/emoji/unrestrict>)"
		`);
		expect(
			await cmd(s.channel, s.member, `ip!emoji unrestrict ${s.emoji.id}`),
		).toMatchInlineSnapshot(
			`"<@<user:member>>, <:error:0> You need the **Manage Expressions** permission to use \`ip!emoji unrestrict\`."`,
		);
	});

	it("the undo hint puts a space after a prefix that ends in a letter", async () => {
		const guild = t.discord.createGuild();
		const channel = guild.addChannel("general");
		await t.bot.query("insert into guilds (id, prefix) values (?, ?)", [
			guild.id,
			"em",
		]);
		t.discord.deliverGuild(guild);
		const emoji = t.discord.addEmoji(guild, "pog");
		guild.addRole("vip");
		expect(
			await cmd(
				channel,
				guild.owner,
				`em emoji restrict ${emoji.id} vip`,
			),
		).toContain("`em emoji unrestrict <emoji:pog>`");
	});

	it("in DMs", async () => {
		const s = setup();
		const dm = t.discord.dmChannelFor(s.member);
		expect(
			await cmd(dm, s.member, `ip!emoji inspect ${s.emoji.id}`),
		).toMatchInlineSnapshot(
			`"<@<user:member>>, <:error:0> You can only use \`emoji inspect\` in a server, not in DMs."`,
		);
	});
});
