// emoji restrict / unrestrict / inspect.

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
					(c) => c.route === "PATCH /guilds/:guild/emojis/:emoji",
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
	it("restrict / inspect / unrestrict", async () => {
		const s = setup();
		const emoji = s.emoji;
		const vip = s.guild.addRole("vip");
		const mods = s.guild.addRole("mods");

		const start = t.discord.mark();
		expect(
			await cmd(
				s.channel,
				s.owner,
				`ip!emoji restrict <:pog:${emoji.id}> <@&${vip.id}>`,
			),
		).toMatchInlineSnapshot(`
			"<@<user:owner>>, <:success:0> Role @vip added to restrictions for <:pog:<emoji:pog>>. This emoji can now only be used by members with any of these roles:
			- <@&<role:vip>>

			> If this was a mistake, reset the restrictions for this emoji with \`ip!emoji unrestrict <emoji:pog>\`"
		`);
		const patch = t.discord.callsSince(
			start,
			(c) => c.route === "PATCH /guilds/:guild/emojis/:emoji",
		);
		expect(t.discord.redact(patch.map((c) => c.body)))
			.toMatchInlineSnapshot(`
			[
			  {
			    "roles": [
			      "<role:vip>",
			    ],
			  },
			]
		`);

		await cmd(
			s.channel,
			s.owner,
			`ip!emoji restrict <:pog:${emoji.id}> <@&${mods.id}>`,
		);
		expect(emoji.roles.sort()).toEqual([vip.id, mods.id].sort());
		expect(
			await cmd(
				s.channel,
				s.member,
				`ip!emoji inspect <:pog:${emoji.id}>`,
			),
		).toMatchInlineSnapshot(`
			"<@<user:member>>, **Emoji <:pog:<emoji:pog>>**:
			This emoji can only be used by members with at least one of these roles:
			- <@&<role:vip>>
			- <@&<role:mods>>
			**Image**: https://cdn.discordapp.com/emojis/<emoji:pog>.png"
		`);

		expect(
			await cmd(
				s.channel,
				s.owner,
				`ip!emoji unrestrict <:pog:${emoji.id}> vip`,
			),
		).toMatchInlineSnapshot(`
			"<@<user:owner>>, <:success:0> Role <@&<role:vip>> removed from restrictions for <:pog:<emoji:pog>>. This emoji can now only be used by members with any of these roles:
			- <@&<role:mods>>

			> If this was a mistake, reset the restrictions for this emoji with \`ip!emoji unrestrict <emoji:pog>\`"
		`);
		expect(emoji.roles).toEqual([mods.id]);
		expect(
			await cmd(
				s.channel,
				s.owner,
				`ip!emoji unrestrict <:pog:${emoji.id}>`,
			),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>, <:success:0> Removed all restrictions for <:pog:<emoji:pog>>. Anyone can now use this emoji."`,
		);
		expect(emoji.roles).toEqual([]);
	});

	it("KNOWN BUG: unrestrict of the last role lists no roles instead of saying anyone can use it", async () => {
		const s = setup();
		s.guild.addRole("vip");
		await cmd(s.channel, s.owner, `ip!emoji restrict ${s.emoji.id} vip`);
		expect(
			await cmd(
				s.channel,
				s.owner,
				`ip!emoji unrestrict ${s.emoji.id} vip`,
			),
		).toMatchInlineSnapshot(`
			"<@<user:owner>>, <:success:0> Role <@&<role:vip>> removed from restrictions for <:pog:<emoji:pog>>. This emoji can now only be used by members with any of these roles:

			> If this was a mistake, reset the restrictions for this emoji with \`ip!emoji unrestrict <emoji:pog>\`"
		`);
		expect(s.emoji.roles).toEqual([]);
	});

	it("restrict needs Manage Emojis", async () => {
		const s = setup();
		const emoji = s.emoji;
		const vip = s.guild.addRole("vip");
		expect(
			await cmd(
				s.channel,
				s.member,
				`ip!emoji restrict <:pog:${emoji.id}> <@&${vip.id}>`,
			),
		).toMatchInlineSnapshot(
			`"<@<user:member>>, <:error:0> You need the **Manage Expressions** permission to use \`ip!emoji restrict\`."`,
		);
	});

	it("unknown emoji / unknown role", async () => {
		const s = setup();
		const emoji = s.emoji;
		expect(
			await cmd(
				s.channel,
				s.owner,
				"ip!emoji inspect <:nope:123456789012345678>",
			),
		).toMatchInlineSnapshot(`
			"<@<user:owner>>, <:error:0> I need a custom emoji from this server here. Pick it from the emoji menu or use its ID.
			Usage: \`ip!emoji inspect <emoji>\`
			For example: \`ip!emoji inspect :pog:\`
			[Help: emoji inspect](<https://interpunct.info/help/emoji/inspect>)"
		`);
		expect(
			await cmd(
				s.channel,
				s.owner,
				`ip!emoji unrestrict <:pog:${emoji.id}> no such role`,
			),
		).toMatchInlineSnapshot(`
			"<@<user:owner>>, <:error:0> I can\\'t find that role. Mention it, type its exact name, or use its ID.
			Usage: \`ip!emoji unrestrict <emoji> [role]\`
			For example: \`ip!emoji unrestrict :pog:\`
			[Help: emoji unrestrict](<https://interpunct.info/help/emoji/unrestrict>)"
		`);
	});
});
