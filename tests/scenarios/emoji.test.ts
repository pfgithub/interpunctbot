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
			"<@<user:member>>,  **Emoji <:pog:<emoji:pog>>**:
			**Image**: https://cdn.discordapp.com/emojis/<emoji:pog>.png"
		`);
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
			"<@<user:owner>>, <:error:<id>> Usage: \`ip!emoji restrict <\`<:emoji:<id>>\`> <@​role list>\`
			This command requires a role. Give a role by @mentioning it or by giving the role ID.

			More info\\: - Role Arg: \`ip!help /arg/role\` — Using Roles in Commands
			> Command Help: <https://interpunct.info/help/emoji/restrict>
			> Error Details: <https://interpunct.info/arg/role/not-found>"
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
			`"<@<user:owner>>, <:error:<id>> <@<user:bot>> needs permisison to \`Manage Emojis\` to use this command."`,
		);
	});

	it("unrestrict: no emoji, an unknown emoji, a role of two", async () => {
		const s = setup();
		s.guild.addRole("twin");
		s.guild.addRole("twin");
		expect(await cmd(s.channel, s.owner, "ip!emoji unrestrict"))
			.toMatchInlineSnapshot(`
			"<@<user:owner>>, <:error:<id>> Usage: \`ip!emoji restrict\`<:emoji:<id>>\` Role\`
			> Role can be a role name, id, or mention.
			> **More Info**: <https://interpunct.info/emoji>"
		`);
		expect(await cmd(s.channel, s.owner, "ip!emoji unrestrict :pog:"))
			.toMatchInlineSnapshot(`
			"<@<user:owner>>, <:error:<id>> Could not find emoji with the ID .
			> **More Info**: <https://interpunct.info/emoji>"
		`);
		expect(
			await cmd(
				s.channel,
				s.owner,
				"ip!emoji unrestrict <:nope:123456789012345678>",
			),
		).toMatchInlineSnapshot(`
			"<@<user:owner>>, <:error:<id>> Could not find emoji with the ID <id>.
			> **More Info**: <https://interpunct.info/emoji>"
		`);
		expect(
			await cmd(
				s.channel,
				s.owner,
				`ip!emoji unrestrict <:pog:${s.emoji.id}> twin`,
			),
		).toMatchInlineSnapshot(`
			"<@<user:owner>>, <:error:<id>> There are multiple roles named @twin. Use the ID of the role you meant instead. <https://interpunct.info/role>
			Found Roles:
			- \\*\\*ID\\*\\*\\: <role:twin>, \\*\\*Name\\*\\*\\: @twin, \\*\\*Color\\*\\*\\: #000000
			- \\*\\*ID\\*\\*\\: <role:twin>, \\*\\*Name\\*\\*\\: @twin, \\*\\*Color\\*\\*\\: #000000
			> **More Info**: <https://interpunct.info/emoji>"
		`);
		expect(
			await cmd(s.channel, s.member, `ip!emoji unrestrict ${s.emoji.id}`),
		).toMatchInlineSnapshot(
			`"<@<user:member>>, <:error:<id>> You need permisison to \`Manage Emojis\` to use this command"`,
		);
	});

	it("in DMs", async () => {
		const s = setup();
		const dm = t.discord.dmChannelFor(s.member);
		expect(await cmd(dm, s.member, `ip!emoji inspect ${s.emoji.id}`))
			.toMatchInlineSnapshot(`
			"<@<user:member>>, <:error:<id>> This command cannot be used in PMs!
			> **Support Server**: <https://interpunct.info/support>
			> **About this Error**: <https://interpunct.info/command-cannot-be-used-in-pms>"
		`);
	});
});
