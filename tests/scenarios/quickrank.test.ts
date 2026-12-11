import { describe, expect, it } from "vitest";
import { dbJson, useBot } from "../harness/bot";
import {
	Perm,
	type FakeGuild,
	type FakeMessage,
	type FakeRole,
	type FakeUser,
} from "../harness/fake-discord";

const PUT_ROLE = "PUT /guilds/:guild_id/members/:user_id/roles/:role_id";
const PUT_MY_REACTION =
	"PUT /channels/:channel_id/messages/:message_id/reactions/:emoji/@me";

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
		const put = t.discord.callsSince(start, (c) => c.route === PUT_ROLE);
		expect(put).toHaveLength(1);
		expect(put[0]!.params.user_id).toBe(s.member.id);
		expect(
			t.discord.redact(
				JSON.stringify({
					role: put[0]!.params.role_id,
					reason: put[0]!.auditLogReason,
				}),
			),
		).toMatchInlineSnapshot(
			`"{"role":"<role:SUB-10>","reason":"Given by <@<user:owner>> (owner)"}"`,
		);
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

	it("KNOWN BUG: a rank whose second role fails is left half given", async () => {
		const s = setup();
		deliver(s);
		await addNamed(s, "sub-10", s.sub10);
		await cmd(
			s,
			s.owner,
			`ip!quickrank add provides <@&${s.sub10.id}> -> <@&${s.sub15.id}>`,
		);
		// Discord has SUB-15 above the bot; the bot's cache hasn't heard, so its checks pass
		s.sub15.position = 200;
		const start = t.discord.mark();
		const answer = await cmd(
			s,
			s.owner,
			`ip!rank <@${s.member.id}> sub-10`,
		);
		expect(answer.replace(/`[a-z0-9]{1,10}`/g, "`<code>`"))
			.toMatchInlineSnapshot(`
			"<@<user:owner>>, <:error:<id>> <@<user:bot>> does not have some of the permissions it needs to run this command.
			For help, ask on the support server with your error code \`<code>\`
			> **Support Server**: <https://interpunct.info/support>
			> **Error Code**: \`<code>\`"
		`);
		expect(
			t.discord
				.callsSince(start, (c) => c.route === PUT_ROLE)
				.map((c) => t.discord.redact(c.params.role_id)),
		).toEqual(["<role:SUB-10>", "<role:SUB-15>"]);
		// the first role stays; nothing says so
		expect(rolesOf(s.guild, s.member)).toEqual(["SUB-10"]);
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
				"<@<user:owner>>, <:error:<id>> I don\\'t know that rank. See the rank names with \`ip!quickrank list\`.

				More info\\: - Quickrank: \`ip!help quickrank\` — Let moderators give ranks with one command or a reaction.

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
			t.discord.callsSince(start, (c) => c.route === PUT_ROLE),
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

	it("an Administrator can't rank a role above their highest role", async () => {
		const s = setup();
		const admin = t.discord.makeUser("admin");
		const admins = s.guild.addRole("admins", Perm.Administrator);
		admins.position = 1; // below the SUB roles
		s.guild.addMember(admin, [admins]);
		deliver(s);
		await addNamed(s, "sub-10", s.sub10);
		expect(await cmd(s, admin, `ip!rank <@${s.member.id}> sub-10`))
			.toMatchInlineSnapshot(`
			"<@<user:admin>>, <:error:<id>> You can\\'t give that role\\: it isn\\'t below your highest role.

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
			`"<@<user:owner>>, <:error:<id>> Usage: \`ip!rank <member> <ranks>\` (<https://interpunct.info/help/quickrank/rank>)"`,
		);
	});

	it("duplicate names and duplicate provides are refused", async () => {
		const s = setup();
		deliver(s);
		await addNamed(s, "sub-10", s.sub10);
		expect(await addNamed(s, "SUB-10", s.sub15)).toMatchInlineSnapshot(`
			"<@<user:owner>>, <:error:<id>> That name is already used by another rank. Pick a different name, or see the existing names with \`ip!quickrank list\`.

			More info\\: - Quickrank: \`ip!help quickrank\` — Let moderators give ranks with one command or a reaction.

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
		const put = t.discord.callsSince(start, (c) => c.route === PUT_ROLE);
		expect(
			t.discord.redact(
				JSON.stringify({
					role: put[0]!.params.role_id,
					reason: put[0]!.auditLogReason,
				}),
			),
		).toMatchInlineSnapshot(
			`"{"role":"<role:SUB-10>","reason":"Given by <@<user:owner>> (owner)"}"`,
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

	describe("argument and setup errors", () => {
		it("add named: a name with a comma, a reserved name, an unknown role", async () => {
			const s = setup();
			deliver(s);
			expect(await addNamed(s, "a, b", s.sub10)).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:<id>> Rank names can\\'t contain commas\\: \`ip!rank\` uses commas to separate names.

				More info\\: - Quickrank: \`ip!help quickrank\` — Let moderators give ranks with one command or a reaction.

				> More Info: <https://interpunct.info/errors/quickrank/name/comma-not-allowed>"
			`);
			expect(await addNamed(s, "__proto__", s.sub10))
				.toMatchInlineSnapshot(`
					"<@<user:owner>>, <:error:<id>> Usage: \`ip!quickrank add named <name> <role>\`
					That name has a character I can\\'t use. Remove any \\* \\_ \\\` \\~ \\\\ \\< \\> \\[ \\' \\( \\) \\: and the words every​one and he​re, then try again.

					More info\\: - Names with spaces: \`ip!help /arg/backtick\` — Put a name that has spaces between backticks, like \\\`gold pot\\\`.
					> Command Help: <https://interpunct.info/help/quickrank/name>
					> Error Details: <https://interpunct.info/arg/backtick/unsafe>"
				`);
			expect(
				await cmd(s, s.owner, "ip!quickrank add named `x` nonexistent"),
			).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:<id>> Usage: \`ip!quickrank add named <name> <role>\`
				I can\\'t find that role. Mention it, type its exact name, or use its ID.

				More info\\: - Roles: \`ip!help /arg/role\` — Give a role by mentioning it, by its name, or by its ID.
				> Command Help: <https://interpunct.info/help/quickrank/name>
				> Error Details: <https://interpunct.info/arg/role/not-found>"
			`);
		});

		it("add named: a role by a similar name, and several similar names", async () => {
			const s = setup();
			deliver(s);
			expect(await cmd(s, s.owner, "ip!quickrank add named `ten` sub-1O"))
				.toMatchInlineSnapshot(`
					"<@<user:owner>>, <:error:<id>> There are 2 roles with names similar to sub-1O. Either be more specific or use a Role ID.
					> @SUB-10 (\`<role:SUB-10>\`), @SUB-15 (\`<role:SUB-15>\`)
					Usage: \`ip!quickrank add named <name> <role>\`
					More than one role matches that. Mention the role or use its ID.

					More info\\: - Roles: \`ip!help /arg/role\` — Give a role by mentioning it, by its name, or by its ID.
					> Command Help: <https://interpunct.info/help/quickrank/name>
					> Error Details: <https://interpunct.info/arg/role/multiple-found>"
				`);
			expect(await cmd(s, s.owner, "ip!quickrank add named `any` sub"))
				.toMatchInlineSnapshot(`
					"<@<user:owner>>, <:error:<id>> There are 3 roles with names similar to sub. Either be more specific or use a Role ID.
					> @SUB-10 (\`<role:SUB-10>\`), @SUB-15 (\`<role:SUB-15>\`), @SUB-20 (\`<role:SUB-20>\`)
					Usage: \`ip!quickrank add named <name> <role>\`
					More than one role matches that. Mention the role or use its ID.

					More info\\: - Roles: \`ip!help /arg/role\` — Give a role by mentioning it, by its name, or by its ID.
					> Command Help: <https://interpunct.info/help/quickrank/name>
					> Error Details: <https://interpunct.info/arg/role/multiple-found>"
				`);
		});

		it("add named: a single word needs no backticks; a newline in backticks is a quirk", async () => {
			const s = setup();
			deliver(s);
			expect(
				await cmd(
					s,
					s.owner,
					`ip!quickrank add named ten <@&${s.sub10.id}>`,
				),
			).toMatchInlineSnapshot(`"<@<user:owner>>, <:success:<id>> Done!"`);
			expect(
				await cmd(
					s,
					s.owner,
					`ip!quickrank add named \`two\nlines\` <@&${s.sub15.id}>`,
				),
			).toMatchInlineSnapshot(`"<@<user:owner>>, <:success:<id>> Done!"`);
			const rows = await t.bot.query<{ quickrank: string }>(
				"select quickrank from guilds where id = ?",
				[s.guild.id],
			);
			// a JSON column: text on SQLite, an object on Postgres
			expect(
				t.discord.redact(JSON.stringify(dbJson(rows[0]!.quickrank))),
			).toMatchInlineSnapshot(
				`"{"nameAlias":{"ten":{"name":"ten","role":"<role:SUB-10>"},"\`two":{"name":"\`two","role":"<role:SUB-15>"}},"timeAlias":[],"emojiAlias":{},"providesAlias":{}}"`,
			);
		});

		it("@everyone and an integration's role are refused as ranks", async () => {
			const s = setup();
			const booster = s.guild.addRole("Server Booster");
			booster.managed = true;
			deliver(s);
			expect(
				await cmd(
					s,
					s.owner,
					`ip!quickrank add named everyone <@&${s.guild.id}>`,
				),
			).toMatchInlineSnapshot(
				`"<@<user:owner>>, <:error:<id>> @everyone can't be a rank."`,
			);
			expect(
				await cmd(
					s,
					s.owner,
					`ip!quickrank add named boost <@&${booster.id}>`,
				),
			).toMatchInlineSnapshot(
				`"<@<user:owner>>, <:error:<id>> That role belongs to an integration (like a bot's own role or the Server Booster role), so I can't give it."`,
			);
			expect(
				await cmd(
					s,
					s.owner,
					`ip!quickrank add provides <@&${s.sub10.id}> -> <@&${booster.id}>`,
				),
			).toMatchInlineSnapshot(
				`"<@<user:owner>>, <:error:<id>> That role belongs to an integration (like a bot's own role or the Server Booster role), so I can't give it."`,
			);
		});

		it("add reaction: a unicode emoji, an emoji already used", async () => {
			const s = setup();
			deliver(s);
			const emoji = t.discord.addEmoji(s.guild, "sub10");
			expect(
				await cmd(
					s,
					s.owner,
					`ip!quickrank add reaction 🙂 <@&${s.sub10.id}>`,
				),
			).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:<id>> Usage: \`ip!quickrank add reaction <emoji> <role>\`
				I need a custom emoji from this server he​re. Pick it from the emoji menu or use its ID.

				More info\\: - Emojis: \`ip!help /arg/emoji\` — Give one of this server\\'s custom emojis.
				> Command Help: <https://interpunct.info/help/quickrank/reaction>
				> Error Details: <https://interpunct.info/arg/emoji/not-found>"
			`);
			await cmd(
				s,
				s.owner,
				`ip!quickrank add reaction <:sub10:${emoji.id}> <@&${s.sub10.id}>`,
			);
			expect(
				await cmd(
					s,
					s.owner,
					`ip!quickrank add reaction <:sub10:${emoji.id}> <@&${s.sub15.id}>`,
				),
			).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:<id>> That emoji is already used by another rank. Pick a different emoji, or see the existing emojis with \`ip!quickrank list\`.

				More info\\: - Quickrank: \`ip!help quickrank\` — Let moderators give ranks with one command or a reaction.

				> More Info: <https://interpunct.info/errors/quickrank/emoji-already-used>"
			`);
		});

		it("add reaction: an emoji of another server", async () => {
			const s = setup();
			const other = t.discord.createGuild();
			const foreign = t.discord.addEmoji(other, "elsewhere");
			t.discord.deliverGuild(other);
			deliver(s);
			expect(
				await cmd(
					s,
					s.owner,
					`ip!quickrank add reaction <:elsewhere:${foreign.id}> <@&${s.sub10.id}>`,
				),
			).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:<id>> Usage: \`ip!quickrank add reaction <emoji> <role>\`
				I need a custom emoji from this server he​re. Pick it from the emoji menu or use its ID.

				More info\\: - Emojis: \`ip!help /arg/emoji\` — Give one of this server\\'s custom emojis.
				> Command Help: <https://interpunct.info/help/quickrank/reaction>
				> Error Details: <https://interpunct.info/arg/emoji/not-found>"
			`);
		});

		it("add named needs the runner to manage the role", async () => {
			const s = setup();
			const admin = t.discord.makeUser("admin");
			const managers = s.guild.addRole(
				"server managers",
				Perm.ManageGuild,
			);
			s.guild.addMember(admin, [managers]);
			deliver(s);
			expect(
				await cmd(
					s,
					admin,
					`ip!quickrank add named \`x\` <@&${s.sub10.id}>`,
				),
			).toMatchInlineSnapshot(`
				"<@<user:admin>>, <:error:<id>> You need the Manage Roles permission to use this command.

				More info\\: - Permissions: \`ip!help /errors/perm\` — Fixing missing permissions and role order

				> More Info: <https://interpunct.info/errors/perm/manage-roles>"
			`);
		});

		it("add time > is refused; a > rule stored before isn't listed", async () => {
			const s = setup();
			await t.bot.query(
				"insert into guilds (id, prefix, quickrank) values (?, ?, ?)",
				[
					s.guild.id,
					"ip!",
					JSON.stringify({
						nameAlias: {},
						timeAlias: [
							{ ms: 1200000, ltgt: ">", role: s.sub20.id },
						],
						emojiAlias: {},
						providesAlias: {},
					}),
				],
			);
			deliver(s);
			expect(
				await cmd(
					s,
					s.owner,
					`ip!quickrank add time >20m <@&${s.sub20.id}>`,
				),
			).toMatchInlineSnapshot(
				`"<@<user:owner>>, <:error:<id>> Only < times work: rank sub-N gives the role when N minutes is at most the time, like <10m."`,
			);
			await cmd(
				s,
				s.owner,
				`ip!quickrank add time <10m <@&${s.sub10.id}>`,
			);
			expect(await cmd(s, s.owner, "ip!quickrank list"))
				.toMatchInlineSnapshot(`
				"<@<user:owner>>,  Users with permission to manage roles are allowed to use quickrank
				- <@&<role:SUB-10>>: use the command \`ip!rank @user sub-10\`."
			`);
		});

		it("add time: a bad comparison or duration", async () => {
			const s = setup();
			deliver(s);
			expect(
				await cmd(
					s,
					s.owner,
					`ip!quickrank add time 10m <@&${s.sub10.id}>`,
				),
			).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:<id>> Expected \\< | \\>
				Usage: \`ip!quickrank add time <\\<time> <role>\`
				Pick one of the options listed above.

				More info\\: - Choices: \`ip!help /arg/enum\` — Pick one of a command\\'s listed options.
				> Command Help: <https://interpunct.info/help/quickrank/time>
				> Error Details: <https://interpunct.info/arg/enum/not-found>"
			`);
			expect(
				await cmd(
					s,
					s.owner,
					`ip!quickrank add time <soon <@&${s.sub10.id}>`,
				),
			).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:<id>> Usage: \`ip!quickrank add time <\\<time> <role>\`
				I need a length of time he​re, like 10s, 5m or 1h.

				More info\\: - Times: \`ip!help /arg/duration\` — Give a length of time, like 10s, 5m or 1h 30m.
				> Command Help: <https://interpunct.info/help/quickrank/time>
				> Error Details: <https://interpunct.info/arg/duration/not-found>"
			`);
		});

		it("add provides: no arrow, an unknown role, the bot can't manage the first role", async () => {
			const s = setup();
			const high = s.guild.addRole("high");
			high.position = 200;
			deliver(s);
			expect(
				await cmd(
					s,
					s.owner,
					`ip!quickrank add provides <@&${s.sub10.id}> <@&${s.sub15.id}>`,
				),
			).toMatchInlineSnapshot(
				`
				"<@<user:owner>>, <:error:<id>> Usage: \`ip!quickrank add provides <role> -\\> <role given with it>\`
				Make one quickrank role also give another role.
				> Command Help: <https://interpunct.info/help/quickrank/provides>
				> Error Details: <https://interpunct.info/help/quickrank/provides>"
			`,
			);
			expect(
				await cmd(
					s,
					s.owner,
					`ip!quickrank add provides nonexistent -> <@&${s.sub15.id}>`,
				),
			).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:<id>> Usage: \`ip!quickrank add provides <role> -\\> <role given with it>\`
				I can\\'t find that role. Mention it, type its exact name, or use its ID.

				More info\\: - Roles: \`ip!help /arg/role\` — Give a role by mentioning it, by its name, or by its ID.
				> Command Help: <https://interpunct.info/help/quickrank/provides>
				> Error Details: <https://interpunct.info/arg/role/not-found>"
			`);
			expect(
				await cmd(
					s,
					s.owner,
					`ip!quickrank add provides <@&${high.id}> -> <@&${s.sub15.id}>`,
				),
			).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:<id>> I can\\'t give that role\\: it isn\\'t below my highest role.

				More info\\: - Permissions: \`ip!help /errors/perm\` — Fixing missing permissions and role order

				> More Info: <https://interpunct.info/errors/ourperms/manage-roles/not-high-enough>"
			`);
		});

		it("set role: refused when the runner can't manage a quickrank role; before setup", async () => {
			const s = setup();
			const verifiers = s.guild.addRole("verifiers");
			const admin = t.discord.makeUser("admin");
			const managers = s.guild.addRole(
				"server managers",
				Perm.ManageGuild,
			);
			s.guild.addMember(admin, [managers]);
			deliver(s);
			expect(
				await cmd(
					s,
					admin,
					`ip!quickrank set role <@&${verifiers.id}>`,
				),
			).toMatchInlineSnapshot(
				`"<@<user:admin>>, <:success:<id>> Quickrank role set to <@&<role:verifiers>>! Members with the <@&<role:verifiers>> role can give any user roles with quickrank. Quickrank is not yet configued."`,
			);
			await addNamed(s, "sub-10", s.sub10);
			expect(
				await cmd(
					s,
					admin,
					`ip!quickrank set role <@&${verifiers.id}>`,
				),
			).toMatchInlineSnapshot(`
				"<@<user:admin>>, <:error:<id>> You need the Manage Roles permission to use this command.

				More info\\: - Permissions: \`ip!help /errors/perm\` — Fixing missing permissions and role order

				> More Info: <https://interpunct.info/errors/perm/manage-roles>"
			`);
		});

		it("rank: a bad sub time, no matching time, a deleted role, nobody, no names", async () => {
			const s = setup();
			deliver(s);
			await cmd(
				s,
				s.owner,
				`ip!quickrank add time <10m <@&${s.sub10.id}>`,
			);
			expect(await cmd(s, s.owner, `ip!rank <@${s.member.id}> subway`))
				.toMatchInlineSnapshot(`
					"<@<user:owner>>, <:error:<id>> I need a number of minutes after sub, like sub-10.

					More info\\: - Quickrank: \`ip!help quickrank\` — Let moderators give ranks with one command or a reaction.

					> More Info: <https://interpunct.info/errors/quickrank/invalid-sub-time>"
				`);
			expect(
				await cmd(s, s.owner, `ip!rank <@${s.member.id}> sub-30`),
			).toMatchInlineSnapshot(
				`"<@<user:owner>>, <:error:<id>> Usage: \`ip!rank <member> <ranks>\` (<https://interpunct.info/help/quickrank/rank>)"`,
			);
			expect(
				await cmd(s, s.owner, `ip!rank <@${s.member.id}>`),
			).toMatchInlineSnapshot(
				`"<@<user:owner>>, <:error:<id>> Usage: \`ip!rank <member> <ranks>\` (<https://interpunct.info/help/quickrank/rank>)"`,
			);
			expect(await cmd(s, s.owner, "ip!rank nobody sub-5"))
				.toMatchInlineSnapshot(`
					"<@<user:owner>>, <:error:<id>> Usage: \`ip!rank <member> <ranks>\`
					I need a user he​re. Type @ and pick them, or use their user ID.

					More info\\: - Users: \`ip!help /arg/user\` — Give a user by mentioning them or by their ID.
					> Command Help: <https://interpunct.info/help/quickrank/rank>
					> Error Details: <https://interpunct.info/arg/user/not-found>"
				`);
		});

		it("rank: a role that was deleted", async () => {
			const s = setup();
			deliver(s);
			const gone = s.guild.addRole("gone");
			await addNamed(s, "gone", gone);
			t.discord.dispatch("GUILD_ROLE_DELETE", {
				guild_id: s.guild.id,
				role_id: gone.id,
			});
			s.guild.roles.splice(s.guild.roles.indexOf(gone), 1);
			expect(await cmd(s, s.owner, `ip!rank <@${s.member.id}> gone`))
				.toMatchInlineSnapshot(`
					"<@<user:owner>>, <:error:<id>> One of the roles that rank gives was deleted. Remove it with \`ip!quickrank remove role\` and add the new role again.

					More info\\: - Quickrank: \`ip!help quickrank\` — Let moderators give ranks with one command or a reaction.

					> More Info: <https://interpunct.info/errors/quickrank/deleted-role>"
				`);
		});

		it("rank: a user of another server", async () => {
			const s = setup();
			const other = t.discord.createGuild();
			const stranger = t.discord.makeUser("stranger");
			other.addMember(stranger);
			t.discord.deliverGuild(other);
			deliver(s);
			await addNamed(s, "sub-10", s.sub10);
			const start = t.discord.mark();
			expect(await cmd(s, s.owner, `ip!rank <@${stranger.id}> sub-10`))
				.toMatchInlineSnapshot(`
					"<@<user:owner>>, <:error:<id>> I could not find that member on this server.

					More info\\: - Quickrank: \`ip!help quickrank\` — Let moderators give ranks with one command or a reaction.

					> More Info: <https://interpunct.info/errors/quickrank/invalid-member>"
				`);
			expect(
				t.discord.callsSince(start, (c) => c.route === PUT_ROLE),
			).toEqual([]);
		});

		it("a role of another server is not found", async () => {
			const s = setup();
			const other = t.discord.createGuild();
			const foreign = other.addRole("foreign");
			t.discord.deliverGuild(other);
			deliver(s);
			expect(await addNamed(s, "x", foreign)).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:<id>> Usage: \`ip!quickrank add named <name> <role>\`
				I can\\'t find that role. Mention it, type its exact name, or use its ID.

				More info\\: - Roles: \`ip!help /arg/role\` — Give a role by mentioning it, by its name, or by its ID.
				> Command Help: <https://interpunct.info/help/quickrank/name>
				> Error Details: <https://interpunct.info/arg/role/not-found>"
			`);
			expect(
				await cmd(
					s,
					s.owner,
					`ip!quickrank remove role <@&${foreign.id}>`,
				),
			).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:<id>> Usage: \`ip!quickrank remove role <role>\`
				I can\\'t find that role. Mention it, type its exact name, or use its ID.

				More info\\: - Roles: \`ip!help /arg/role\` — Give a role by mentioning it, by its name, or by its ID.
				> Command Help: <https://interpunct.info/help/quickrank/remove/role>
				> Error Details: <https://interpunct.info/arg/role/not-found>"
			`);
		});
	});

	describe("who may use the setup commands", () => {
		it("every setup command needs Manage Server or the bot manager role", async () => {
			const s = setup();
			deliver(s);
			const emoji = t.discord.addEmoji(s.guild, "sub10");
			const replies: string[] = [];
			for (const c of [
				`quickrank add reaction <:sub10:${emoji.id}> <@&${s.sub10.id}>`,
				`quickrank add time <10m <@&${s.sub10.id}>`,
				`quickrank add provides <@&${s.sub10.id}> -> <@&${s.sub15.id}>`,
				`quickrank set role <@&${s.sub10.id}>`,
				`quickrank remove role <@&${s.sub10.id}>`,
				"quickrank list",
			])
				replies.push(
					c.split(" <")[0] +
						" → " +
						(await cmd(s, s.member, "ip!" + c)),
				);
			expect(replies).toMatchInlineSnapshot(`
				[
				  "quickrank add reaction → <@<user:member>>, <:error:<id>> You need permisison to \`Manage Server\` to use this command",
				  "quickrank add time → <@<user:member>>, <:error:<id>> You need permisison to \`Manage Server\` to use this command",
				  "quickrank add provides → <@<user:member>>, <:error:<id>> You need permisison to \`Manage Server\` to use this command",
				  "quickrank set role → <@<user:member>>, <:error:<id>> You need permisison to \`Manage Server\` to use this command",
				  "quickrank remove role → <@<user:member>>, <:error:<id>> You need permisison to \`Manage Server\` to use this command",
				  "quickrank list → <@<user:member>>, <:error:<id>> You need permisison to \`Manage Server\` to use this command",
				]
			`);
		});

		it("list: the quickrank role or the bot manager role may see it", async () => {
			const s = setup();
			const verifier = t.discord.makeUser("verifier");
			const verifiers = s.guild.addRole("verifiers");
			s.guild.addMember(verifier, [verifiers]);
			const botManager = t.discord.makeUser("botmanager");
			const botManagers = s.guild.addRole("bot managers");
			s.guild.addMember(botManager, [botManagers]);
			deliver(s);
			await addNamed(s, "sub-10", s.sub10);
			await cmd(s, s.owner, `ip!quickrank set role <@&${verifiers.id}>`);
			await cmd(s, s.owner, `ip!set managebotrole <@&${botManagers.id}>`);
			expect(await cmd(s, verifier, "ip!quickrank list"))
				.toMatchInlineSnapshot(`
				"<@<user:verifier>>,  Users with permission to manage roles or users with the role <@&<role:verifiers>> are allowed to use quickrank
				- <@&<role:SUB-10>>: use the command \`ip!rank @user sub-10\`."
			`);
			expect(await cmd(s, botManager, "ip!quickrank list"))
				.toMatchInlineSnapshot(`
				"<@<user:botmanager>>,  Users with permission to manage roles or users with the role <@&<role:verifiers>> are allowed to use quickrank
				- <@&<role:SUB-10>>: use the command \`ip!rank @user sub-10\`."
			`);
		});

		it("in a DM", async () => {
			const user = t.discord.makeUser("dmuser");
			const dm = t.discord.dmChannelFor(user);
			const start = t.discord.mark();
			t.discord.userSends(dm, user, "ip!rank <@1> sub-10");
			const reply = await t.discord.waitForBotMessage(dm, {
				after: start,
			});
			expect(t.discord.redact(reply.body.content)).toMatchInlineSnapshot(
				`"<@<user:dmuser>>, <:error:<id>> This command cannot be used in a PM"`,
			);
		});
	});

	describe("reaction ranking", () => {
		async function withEmoji(s: S, role: FakeRole = s.sub10) {
			const emoji = t.discord.addEmoji(s.guild, "rank" + role.name);
			await cmd(
				s,
				s.owner,
				`ip!quickrank add reaction <:${emoji.name}:${emoji.id}> <@&${role.id}>`,
			);
			return emoji;
		}

		/** `by` reacts with `emoji`, waits for the bot's ✅, then clicks it; the bot's answer. */
		async function rankByReaction(
			s: S,
			target: FakeMessage,
			by: FakeUser,
			emoji: { id: string; name: string },
		): Promise<string> {
			const start = t.discord.mark();
			t.discord.userReacts(target, by, emoji);
			await t.discord.waitForCall(
				(c) =>
					c.route === PUT_MY_REACTION &&
					c.params.message_id === target.id,
				{ after: start },
			);
			t.discord.userReacts(target, by, "✅");
			const answer = await t.discord.waitForBotMessage(s.channel, {
				after: start,
			});
			return t.discord.redact(
				answer.body.content +
					" | pings " +
					JSON.stringify(answer.body.allowed_mentions),
			);
		}

		it("the success message pings the ranker and the member, no roles", async () => {
			const s = setup();
			deliver(s);
			const emoji = await withEmoji(s);
			const target = t.discord.userSends(s.channel, s.member, "my run");
			expect(
				await rankByReaction(s, target, s.owner, emoji),
			).toMatchInlineSnapshot(
				`"<@<user:member>>, You were given the role <@&<role:SUB-10>> by <@<user:owner>> | pings {"parse":[],"users":["<user:owner>","<user:member>"],"roles":[]}"`,
			);
		});

		it("a provided role the ranker can't manage", async () => {
			const s = setup();
			const mod = t.discord.makeUser("mod");
			const modRole = s.guild.addRole("mod", Perm.ManageRoles);
			modRole.position = 50;
			s.sub20.position = 60;
			s.guild.addMember(mod, [modRole]);
			deliver(s);
			const emoji = await withEmoji(s);
			await cmd(
				s,
				s.owner,
				`ip!quickrank add provides <@&${s.sub10.id}> -> <@&${s.sub20.id}>`,
			);
			const target = t.discord.userSends(s.channel, s.member, "my run");
			expect(
				await rankByReaction(s, target, mod, emoji),
			).toMatchInlineSnapshot(
				`"<@<user:mod>>, :x: You do not have permission to manage @SUB-20. | pings {"parse":[],"users":["<user:mod>"],"roles":[]}"`,
			);
			expect(rolesOf(s.guild, s.member)).toEqual([]);
		});

		it("a role above the bot's", async () => {
			const s = setup();
			deliver(s);
			const emoji = await withEmoji(s);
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
			const target = t.discord.userSends(s.channel, s.member, "my run");
			expect(
				await rankByReaction(s, target, s.owner, emoji),
			).toMatchInlineSnapshot(
				`"<@<user:owner>>, :x: I do not have permission to manage @SUB-10. | pings {"parse":[],"users":["<user:owner>"],"roles":[]}"`,
			);
			expect(rolesOf(s.guild, s.member)).toEqual([]);
		});

		it("a deleted role", async () => {
			const s = setup();
			const gone = s.guild.addRole("gone");
			deliver(s);
			const emoji = await withEmoji(s, gone);
			t.discord.dispatch("GUILD_ROLE_DELETE", {
				guild_id: s.guild.id,
				role_id: gone.id,
			});
			s.guild.roles.splice(s.guild.roles.indexOf(gone), 1);
			const target = t.discord.userSends(s.channel, s.member, "my run");
			expect(
				await rankByReaction(s, target, s.owner, emoji),
			).toMatchInlineSnapshot(
				`"<@<user:owner>>, :x: Role not found. | pings {"parse":[],"users":["<user:owner>"],"roles":[]}"`,
			);
		});

		it("the quickrank role may rank by reaction without Manage Roles", async () => {
			const s = setup();
			const verifier = t.discord.makeUser("verifier");
			const verifiers = s.guild.addRole("verifiers");
			s.guild.addMember(verifier, [verifiers]);
			deliver(s);
			const emoji = await withEmoji(s);
			await cmd(s, s.owner, `ip!quickrank set role <@&${verifiers.id}>`);
			const target = t.discord.userSends(s.channel, s.member, "my run");
			expect(
				await rankByReaction(s, target, verifier, emoji),
			).toMatchInlineSnapshot(
				`"<@<user:member>>, You were given the role <@&<role:SUB-10>> by <@<user:verifier>> | pings {"parse":[],"users":["<user:verifier>","<user:member>"],"roles":[]}"`,
			);
			expect(rolesOf(s.guild, s.member)).toEqual(["SUB-10"]);
		});

		it("a member who already has the role", async () => {
			const s = setup();
			s.guild.members.get(s.member.id)!.roles.push(s.sub10.id);
			deliver(s);
			const emoji = await withEmoji(s);
			const target = t.discord.userSends(s.channel, s.member, "my run");
			expect(
				await rankByReaction(s, target, s.owner, emoji),
			).toMatchInlineSnapshot(
				`"<@<user:owner>>, No roles were given. member already has @SUB-10 | pings {"parse":[],"users":["<user:owner>","<user:member>"],"roles":[]}"`,
			);
		});

		it("on the bot's message in a ticket, the ticket's member gets the role", async () => {
			const s = setup();
			const category = s.guild.addChannel("TICKETS", { type: 4 });
			const ticket = s.guild.addChannel("ticket-" + s.member.id, {
				parent_id: category.id,
				topic: `~ <@${s.member.id}>'s ticket`,
			});
			await t.bot.query(
				"insert into guilds (id, prefix, ticket) values (?, ?, ?)",
				[
					s.guild.id,
					"ip!",
					JSON.stringify({ main: { category: category.id } }),
				],
			);
			deliver(s);
			const emoji = await withEmoji(s);
			const header = t.discord.existingMessage(
				ticket,
				t.discord.botUser,
				"welcome",
			);
			const start = t.discord.mark();
			t.discord.userReacts(header, s.owner, emoji);
			await t.discord.waitForCall(
				(c) =>
					c.route === PUT_MY_REACTION &&
					c.params.message_id === header.id,
				{ after: start },
			);
			t.discord.userReacts(header, s.owner, "✅");
			const answer = await t.discord.waitForBotMessage(ticket, {
				after: start,
			});
			expect(t.discord.redact(answer.body.content)).toMatchInlineSnapshot(
				`"<@<user:member>>, You were given the role <@&<role:SUB-10>> by <@<user:owner>>"`,
			);
			expect(rolesOf(s.guild, s.member)).toEqual(["SUB-10"]);
		});

		it("the bot's own message outside a ticket is ignored", async () => {
			const s = setup();
			deliver(s);
			const emoji = await withEmoji(s);
			const own = t.discord.existingMessage(
				s.channel,
				t.discord.botUser,
				"hello",
			);
			const start = t.discord.mark();
			t.discord.userReacts(own, s.owner, emoji);
			t.discord.userSends(s.channel, s.member, "ip!test");
			await t.discord.waitForBotMessage(s.channel, { after: start });
			await new Promise((r) => setTimeout(r, 300));
			expect(
				t.discord
					.callsSince(start, (c) => c.method !== "GET")
					.map((c) => c.route),
			).toEqual(["POST /channels/:channel_id/messages"]);
			expect(rolesOf(s.guild, t.discord.botUser)).toEqual([
				"inter·punct",
			]);
		});

		it("the author left the server: the ranker is told", async () => {
			const s = setup();
			deliver(s);
			const emoji = await withEmoji(s);
			const target = t.discord.userSends(s.channel, s.member, "my run");
			t.discord.memberLeaves(s.guild, s.member);
			expect(
				await rankByReaction(s, target, s.owner, emoji),
			).toMatchInlineSnapshot(
				`"<@<user:owner>>, Member <@<user:member>> not found. Are they still on the server? | pings {"parse":[],"users":["<user:owner>"],"roles":[]}"`,
			);
		});

		it("forged: another server's rank emoji does nothing here", async () => {
			const s = setup();
			deliver(s);
			const other = setup();
			deliver(other);
			const theirs = await withEmoji(other);
			const target = t.discord.userSends(s.channel, s.member, "my run");
			const start = t.discord.mark();
			t.discord.userReacts(target, s.owner, theirs);
			t.discord.userSends(s.channel, s.member, "ip!test");
			await t.discord.waitForBotMessage(s.channel, { after: start });
			await new Promise((r) => setTimeout(r, 300));
			expect(
				t.discord
					.callsSince(start, (c) => c.method !== "GET")
					.map((c) => c.route),
			).toEqual(["POST /channels/:channel_id/messages"]);
		});

		it("forged: a ticket whose topic names someone of another server ranks nobody", async () => {
			const s = setup();
			const stranger = t.discord.makeUser("stranger");
			const category = s.guild.addChannel("TICKETS", { type: 4 });
			const ticket = s.guild.addChannel("ticket-" + stranger.id, {
				parent_id: category.id,
				topic: `~ <@${stranger.id}>'s ticket`,
			});
			await t.bot.query(
				"insert into guilds (id, prefix, ticket) values (?, ?, ?)",
				[
					s.guild.id,
					"ip!",
					JSON.stringify({ main: { category: category.id } }),
				],
			);
			deliver(s);
			const other = t.discord.createGuild();
			other.addMember(stranger);
			t.discord.deliverGuild(other);
			const emoji = await withEmoji(s);
			const header = t.discord.existingMessage(
				ticket,
				t.discord.botUser,
				"welcome",
			);
			const start = t.discord.mark();
			t.discord.userReacts(header, s.owner, emoji);
			await t.discord.waitForCall(
				(c) =>
					c.route === PUT_MY_REACTION &&
					c.params.message_id === header.id,
				{ after: start },
			);
			t.discord.userReacts(header, s.owner, "✅");
			const answer = await t.discord.waitForBotMessage(ticket, {
				after: start,
			});
			expect(t.discord.redact(answer.body.content)).toMatchInlineSnapshot(
				`"<@<user:owner>>, Member <@<user:stranger>> not found. Are they still on the server?"`,
			);
			expect(
				t.discord.callsSince(start, (c) => c.route === PUT_ROLE),
			).toEqual([]);
		});

		it("unicode emojis and emojis that aren't ranks are ignored", async () => {
			const s = setup();
			deliver(s);
			await withEmoji(s);
			const other = t.discord.addEmoji(s.guild, "notarank");
			const target = t.discord.userSends(s.channel, s.member, "my run");
			const start = t.discord.mark();
			t.discord.userReacts(target, s.owner, "🙂");
			t.discord.userReacts(target, s.owner, other);
			t.discord.userSends(s.channel, s.member, "ip!test");
			await t.discord.waitForBotMessage(s.channel, { after: start });
			await new Promise((r) => setTimeout(r, 300));
			expect(
				t.discord
					.callsSince(start, (c) => c.method !== "GET")
					.map((c) => c.route),
			).toEqual(["POST /channels/:channel_id/messages"]);
		});

		it("a second rank emoji before ✅ adds its role to the same ranking", async () => {
			const s = setup();
			deliver(s);
			const e10 = await withEmoji(s, s.sub10);
			const e15 = await withEmoji(s, s.sub15);
			const target = t.discord.userSends(s.channel, s.member, "my run");
			const start = t.discord.mark();
			t.discord.userReacts(target, s.owner, e10);
			await t.discord.waitForCall((c) => c.route === PUT_MY_REACTION, {
				after: start,
			});
			t.discord.userReacts(target, s.owner, e15);
			t.discord.userReacts(target, s.owner, "✅");
			const answer = await t.discord.waitForBotMessage(s.channel, {
				after: start,
			});
			expect(t.discord.redact(answer.body.content)).toMatchInlineSnapshot(
				`"<@<user:member>>, You were given the roles <@&<role:SUB-10>> and <@&<role:SUB-15>> by <@<user:owner>>"`,
			);
			expect(rolesOf(s.guild, s.member)).toEqual(["SUB-10", "SUB-15"]);
		});

		it("two rank emojis at once start one ranking", async () => {
			const s = setup();
			deliver(s);
			const e10 = await withEmoji(s, s.sub10);
			const e15 = await withEmoji(s, s.sub15);
			const target = t.discord.userSends(s.channel, s.member, "my run");
			const start = t.discord.mark();
			// the second comes before the bot has added its ✅
			t.discord.userReacts(target, s.owner, e10);
			t.discord.userReacts(target, s.owner, e15);
			await t.discord.waitForCall((c) => c.route === PUT_MY_REACTION, {
				after: start,
			});
			await new Promise((r) => setTimeout(r, 200));
			t.discord.userReacts(target, s.owner, "✅");
			const answer = await t.discord.waitForBotMessage(s.channel, {
				after: start,
			});
			await new Promise((r) => setTimeout(r, 500));
			// one ranking: one ✅ and one announcement. The second emoji may or may not
			// have joined it (whether it came before the collector started), so it gives
			// SUB-10, perhaps SUB-15, each once.
			expect(
				t.discord.callsSince(start, (c) => c.route === PUT_MY_REACTION),
			).toHaveLength(1);
			expect(
				t.discord.callsSince(
					start,
					(c) => c.route === "POST /channels/:channel_id/messages",
				),
			).toHaveLength(1);
			const given = t.discord
				.callsSince(start, (c) => c.route === PUT_ROLE)
				.map((c) => t.discord.redact(c.params.role_id!));
			expect(given[0]).toBe("<role:SUB-10>");
			expect(new Set(given).size).toBe(given.length);
			// whatever it announced is what the member has
			for (const role of given)
				expect(t.discord.redact(answer.body.content)).toContain(role);
			expect(rolesOf(s.guild, s.member)).toEqual(
				given.map((r) => r.slice("<role:".length, -1)).sort(),
			);
		});
	});
});
