import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import {
	Perm,
	type FakeGuild,
	type FakeRole,
	type FakeUser,
} from "../harness/fake-discord";

const PATCH_MEMBER = "PATCH /guilds/:guild_id/members/:user_id";

describe("quickrank / rank", () => {
	const t = useBot();

	/**
	 * Guild with: #general, a "member" to be ranked, ranked roles sub-10/15/20
	 * placed BELOW the bot's role (bot role moved to the top) unless botOnTop=false.
	 */
	function setup(opts: { botOnTop?: boolean } = {}) {
		const guild = t.discord.createGuild();
		const channel = guild.addChannel("general");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		const sub20 = guild.addRole("SUB-20");
		const sub15 = guild.addRole("SUB-15");
		const sub10 = guild.addRole("SUB-10");
		const botRole = guild.roles.find((r) => r.name === "inter·punct")!;
		if (opts.botOnTop ?? true) botRole.position = 100;
		return {
			guild,
			channel,
			member,
			owner: guild.owner,
			sub10,
			sub15,
			sub20,
			botRole,
		};
	}
	type S = ReturnType<typeof setup>;

	function deliver(s: S) {
		t.discord.deliverGuild(s.guild);
	}

	async function cmd(s: S, user: FakeUser, text: string): Promise<string> {
		const start = t.discord.mark();
		t.discord.userSends(s.channel, user, text);
		const reply = await t.discord.waitForBotMessage(s.channel, {
			after: start,
		});
		return t.discord.redact(reply.body.content);
	}

	function rolesOf(guild: FakeGuild, user: FakeUser): string[] {
		return guild.members
			.get(user.id)!
			.roles.map((id) => guild.roles.find((r) => r.id === id)!.name)
			.sort();
	}

	async function addNamed(s: S, name: string, role: FakeRole) {
		return cmd(
			s,
			s.owner,
			`ip!quickrank add named \`${name}\` <@&${role.id}>`,
		);
	}

	it("add named: confirms with Done!", async () => {
		const s = setup();
		deliver(s);
		expect(await addNamed(s, "sub-10", s.sub10)).toMatchInlineSnapshot(
			`"<@<user:owner>>, <:success:<id>> Done!"`,
		);
	});

	it("rank by name gives the role and announces it", async () => {
		const s = setup();
		deliver(s);
		await addNamed(s, "gold pot", s.sub10);
		const start = t.discord.mark();
		expect(
			await cmd(s, s.owner, `ip!rank <@${s.member.id}> gold pot`),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>,  <@<user:member>>, You were given the role <@&<role:SUB-10>> by <@<user:owner>>"`,
		);
		const patch = t.discord.callsSince(
			start,
			(c) => c.route === PATCH_MEMBER,
		);
		expect(patch).toHaveLength(1);
		expect(patch[0].params.user_id).toBe(s.member.id);
		expect(rolesOf(s.guild, s.member)).toEqual(["SUB-10"]);
	});

	it("rank follows provides chains", async () => {
		const s = setup();
		deliver(s);
		await addNamed(s, "sub-10", s.sub10);
		expect(
			await cmd(
				s,
				s.owner,
				`ip!quickrank add provides <@&${s.sub10.id}> -> <@&${s.sub15.id}>`,
			),
		).toMatchInlineSnapshot(`"<@<user:owner>>, <:success:<id>> done"`);
		await cmd(
			s,
			s.owner,
			`ip!quickrank add provides <@&${s.sub15.id}> -> <@&${s.sub20.id}>`,
		);
		expect(
			await cmd(s, s.owner, `ip!rank <@${s.member.id}> sub-10`),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>,  <@<user:member>>, You were given the roles <@&<role:SUB-10>>, <@&<role:SUB-15>>, and <@&<role:SUB-20>> by <@<user:owner>>"`,
		);
		expect(rolesOf(s.guild, s.member)).toEqual([
			"SUB-10",
			"SUB-15",
			"SUB-20",
		]);
	});

	it("rank by time: sub-N gives every '<' time role at or above N", async () => {
		const s = setup();
		deliver(s);
		expect(
			await cmd(
				s,
				s.owner,
				`ip!quickrank add time <10m <@&${s.sub10.id}>`,
			),
		).toMatchInlineSnapshot(`"<@<user:owner>>, <:success:<id>> Done!"`);
		await cmd(s, s.owner, `ip!quickrank add time <15m <@&${s.sub15.id}>`);
		await cmd(s, s.owner, `ip!quickrank add time <20m <@&${s.sub20.id}>`);
		await cmd(s, s.owner, `ip!rank <@${s.member.id}> sub-12`);
		expect(rolesOf(s.guild, s.member)).toEqual(["SUB-15", "SUB-20"]);
	});

	it("rank when the member already has the role", async () => {
		const s = setup();
		s.guild.members.get(s.member.id)!.roles.push(s.sub10.id);
		deliver(s);
		await addNamed(s, "sub-10", s.sub10);
		expect(
			await cmd(s, s.owner, `ip!rank <@${s.member.id}> sub-10`),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>,  <@<user:owner>>, No roles were given. member already has @SUB-10"`,
		);
	});

	it("rank with an unknown name", async () => {
		const s = setup();
		deliver(s);
		await addNamed(s, "sub-10", s.sub10);
		expect(await cmd(s, s.owner, `ip!rank <@${s.member.id}> nonsense`))
			.toMatchInlineSnapshot(`
			"<@<user:owner>>, <:error:<id>> I could not find that role. Make sure you spelled it right, and that it is configured with \`ip!help quickrank\` .

			More info\\: - Quickrank: \`ip!help quickrank\` — allow moderators to rank people quickly

			> More Info: <https://interpunct.info/errors/quickrank/invalid-role>"
		`);
	});

	it("rank refused for someone without Manage Roles", async () => {
		const s = setup();
		const other = t.discord.makeUser("other");
		s.guild.addMember(other);
		deliver(s);
		await addNamed(s, "sub-10", s.sub10);
		const start = t.discord.mark();
		expect(await cmd(s, s.member, `ip!rank <@${other.id}> sub-10`))
			.toMatchInlineSnapshot(`
				"<@<user:member>>, <:error:<id>> You need the Manage Roles permission to use this command.

				More info\\: - Permissions: \`ip!help /errors/perm\` — Fixing missing permissions and role order

				> More Info: <https://interpunct.info/errors/perm/manage-roles>"
			`);
		expect(
			t.discord.callsSince(start, (c) => c.route === PATCH_MEMBER),
		).toEqual([]);
	});

	it("rank refused when the ranker's highest role is below the role", async () => {
		const s = setup();
		const mod = t.discord.makeUser("mod");
		const modRole = s.guild.addRole("mod", Perm.ManageRoles);
		modRole.position = 1; // below the SUB roles
		s.guild.addMember(mod, [modRole]);
		deliver(s);
		await addNamed(s, "sub-10", s.sub10);
		expect(await cmd(s, mod, `ip!rank <@${s.member.id}> sub-10`))
			.toMatchInlineSnapshot(`
				"<@<user:mod>>, <:error:<id>> You can\\'t give that role\\: it isn\\'t below your highest role.

				More info\\: - Permissions: \`ip!help /errors/perm\` — Fixing missing permissions and role order

				> More Info: <https://interpunct.info/errors/theirperms/manage-roles/not-high-enough>"
			`);
		expect(rolesOf(s.guild, s.member)).toEqual([]);
	});

	it("the quickrank manager role can rank without Manage Roles", async () => {
		const s = setup();
		const verifier = t.discord.makeUser("verifier");
		const verifiers = s.guild.addRole("verifiers");
		s.guild.addMember(verifier, [verifiers]);
		deliver(s);
		await addNamed(s, "sub-10", s.sub10);
		expect(
			await cmd(s, s.owner, `ip!quickrank set role <@&${verifiers.id}>`),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>, <:success:<id>> Quickrank role set to <@&<role:verifiers>>! Members with the <@&<role:verifiers>> role can give any user these roles with quickrank: <@&<role:SUB-10>>"`,
		);
		expect(
			await cmd(s, verifier, `ip!rank <@${s.member.id}> sub-10`),
		).toMatchInlineSnapshot(
			`"<@<user:verifier>>,  <@<user:member>>, You were given the role <@&<role:SUB-10>> by <@<user:verifier>>"`,
		);
		expect(rolesOf(s.guild, s.member)).toEqual(["SUB-10"]);
	});

	it("adding a role above the bot's highest role is refused", async () => {
		const s = setup({ botOnTop: false });
		deliver(s);
		expect(await addNamed(s, "sub-10", s.sub10)).toMatchInlineSnapshot(`
			"<@<user:owner>>, <:error:<id>> I can\\'t give that role\\: it isn\\'t below my highest role.

			More info\\: - Permissions: \`ip!help /errors/perm\` — Fixing missing permissions and role order

			> More Info: <https://interpunct.info/errors/ourperms/manage-roles/not-high-enough>"
		`);
	});

	it("rank refused if the bot's role was moved below the ranked role later", async () => {
		const s = setup();
		deliver(s);
		await addNamed(s, "sub-10", s.sub10);
		s.botRole.position = 1;
		t.discord.dispatch("GUILD_ROLE_UPDATE", {
			guild_id: s.guild.id,
			role: {
				id: s.botRole.id,
				name: s.botRole.name,
				color: 0,
				hoist: false,
				icon: null,
				unicode_emoji: null,
				position: 1,
				permissions: s.botRole.permissions.toString(),
				managed: false,
				mentionable: false,
				flags: 0,
			},
		});
		expect(await cmd(s, s.owner, `ip!rank <@${s.member.id}> sub-10`))
			.toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:<id>> I can\\'t give that role\\: it isn\\'t below my highest role.

				More info\\: - Permissions: \`ip!help /errors/perm\` — Fixing missing permissions and role order

				> More Info: <https://interpunct.info/errors/ourperms/manage-roles/not-high-enough>"
			`);
		expect(rolesOf(s.guild, s.member)).toEqual([]);
	});

	it("quickrank add named needs Manage Server (manage_bot)", async () => {
		const s = setup();
		deliver(s);
		expect(
			await cmd(
				s,
				s.member,
				`ip!quickrank add named \`x\` <@&${s.sub10.id}>`,
			),
		).toMatchInlineSnapshot(
			`"<@<user:member>>, <:error:<id>> You need permisison to \`Manage Server\` to use this command"`,
		);
	});

	it("quickrank list: not set up, then the full configuration", async () => {
		const s = setup();
		deliver(s);
		expect(
			await cmd(s, s.owner, "ip!quickrank list"),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>, <:error:<id>> Quickrank has not been set up yet on this server."`,
		);
		const emoji = t.discord.addEmoji(s.guild, "sub10");
		await addNamed(s, "sub-10", s.sub10);
		await cmd(
			s,
			s.owner,
			`ip!quickrank add reaction <:sub10:${emoji.id}> <@&${s.sub10.id}>`,
		);
		await cmd(s, s.owner, `ip!quickrank add time <15m <@&${s.sub15.id}>`);
		await cmd(
			s,
			s.owner,
			`ip!quickrank add provides <@&${s.sub10.id}> -> <@&${s.sub15.id}>`,
		);
		expect(await cmd(s, s.owner, "ip!quickrank list"))
			.toMatchInlineSnapshot(`
			"<@<user:owner>>,  Users with permission to manage roles are allowed to use quickrank
			- <@&<role:SUB-10>>: react with <:sub10:<emoji:sub10>>✅ or use the command \`ip!rank @user sub-10\`. This role also gives <@&<role:SUB-15>> when given with quickrank.
			- <@&<role:SUB-15>>: use the command \`ip!rank @user sub-15\`."
		`);
	});

	it("quickrank remove role removes every alias for it", async () => {
		const s = setup();
		deliver(s);
		await addNamed(s, "sub-10", s.sub10);
		await cmd(s, s.owner, `ip!quickrank add time <10m <@&${s.sub10.id}>`);
		expect(
			await cmd(s, s.owner, `ip!quickrank remove role <@&${s.sub10.id}>`),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>, <:success:<id>> ok. (gone @SUB-10) (removed 2 roles.)"`,
		);
		expect(
			await cmd(s, s.owner, `ip!quickrank remove role <@&${s.sub10.id}>`),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>, <:error:<id>> not ok:( not gone @SUB-10 ):"`,
		);
		expect(
			await cmd(s, s.owner, `ip!rank <@${s.member.id}> sub-10`),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>, <:error:<id>> Usage: \`ip!rank <user> <comma, separated, list, of, role, names>\` (<https://interpunct.info/help/quickrank/rank>)"`,
		);
	});

	it("duplicate names and duplicate provides are refused", async () => {
		const s = setup();
		deliver(s);
		await addNamed(s, "sub-10", s.sub10);
		expect(await addNamed(s, "SUB-10", s.sub15)).toMatchInlineSnapshot(`
			"<@<user:owner>>, <:error:<id>> That name is already used by another rank. Pick a different name, or see the existing names with \`ip!quickrank list\`.

			More info\\: - Quickrank: \`ip!help quickrank\` — allow moderators to rank people quickly

			> More Info: <https://interpunct.info/errors/quickrank/name-already-used>"
		`);
		await cmd(
			s,
			s.owner,
			`ip!quickrank add provides <@&${s.sub10.id}> -> <@&${s.sub15.id}>`,
		);
		expect(
			await cmd(
				s,
				s.owner,
				`ip!quickrank add provides <@&${s.sub10.id}> -> <@&${s.sub15.id}>`,
			),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>, <:error:<id>> already provides :x: bad."`,
		);
	});

	it("reaction ranking: react with the rank emoji, then ✅, gives the role", async () => {
		const s = setup();
		deliver(s);
		const emoji = t.discord.addEmoji(s.guild, "sub10");
		expect(
			await cmd(
				s,
				s.owner,
				`ip!quickrank add reaction <:sub10:${emoji.id}> <@&${s.sub10.id}>`,
			),
		).toMatchInlineSnapshot(`"<@<user:owner>>, <:success:<id>> Done!"`);

		const target = t.discord.userSends(s.channel, s.member, "my run: 9:58");
		let start = t.discord.mark();
		t.discord.userReacts(target, s.owner, emoji);
		// the bot adds ✅ for the ranker to confirm
		const check = await t.discord.waitForCall(
			(c) =>
				c.route ===
					"PUT /channels/:channel_id/messages/:message_id/reactions/:emoji/@me" &&
				c.params.message_id === target.id,
			{ after: start },
		);
		expect(check.params.emoji).toBe("✅");

		start = t.discord.mark();
		t.discord.userReacts(target, s.owner, "✅");
		const announce = await t.discord.waitForBotMessage(s.channel, {
			after: start,
		});
		expect(t.discord.redact(announce.body.content)).toMatchInlineSnapshot(
			`"<@<user:member>>, You were given the role <@&<role:SUB-10>> by <@<user:owner>>"`,
		);
		expect(rolesOf(s.guild, s.member)).toEqual(["SUB-10"]);
	});

	it("reaction ranking ignores people who can't manage roles", async () => {
		const s = setup();
		const other = t.discord.makeUser("other");
		s.guild.addMember(other);
		deliver(s);
		const emoji = t.discord.addEmoji(s.guild, "sub10");
		await cmd(
			s,
			s.owner,
			`ip!quickrank add reaction <:sub10:${emoji.id}> <@&${s.sub10.id}>`,
		);
		const target = t.discord.userSends(s.channel, s.member, "my run");
		const start = t.discord.mark();
		t.discord.userReacts(target, other, emoji);
		// marker: something the bot does answer, then check nothing else happened
		t.discord.userSends(s.channel, s.member, "ip!test");
		await t.discord.waitForBotMessage(s.channel, { after: start });
		await new Promise((r) => setTimeout(r, 300));
		expect(
			t.discord
				.callsSince(start, (c) => c.method !== "GET")
				.map((c) => c.route),
		).toEqual(["POST /channels/:channel_id/messages"]);
	});
});
