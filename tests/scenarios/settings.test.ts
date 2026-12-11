import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import {
	ALL_PERMISSIONS,
	Perm,
	type FakeChannel,
	type FakeUser,
} from "../harness/fake-discord";

describe("settings", () => {
	const t = useBot();

	function setup(opts: { botPermissions?: bigint } = {}) {
		const guild = t.discord.createGuild({
			botPermissions: opts.botPermissions,
		});
		const channel = guild.addChannel("general");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		return { guild, channel, member, owner: guild.owner };
	}
	type S = ReturnType<typeof setup>;

	async function cmd(
		s: { channel: FakeChannel },
		user: FakeUser,
		text: string,
	): Promise<string> {
		const start = t.discord.mark();
		t.discord.userSends(s.channel, user, text);
		const reply = await t.discord.waitForBotMessage(s.channel, {
			after: start,
		});
		return t.discord.redact(reply.body.content);
	}

	/**
	 * Send `text`, then an `ip!test` marker. Returns the non-GET calls the bot
	 * made for `text` (everything before the marker's reply).
	 */
	async function callsFor(s: S, user: FakeUser, text: string) {
		const start = t.discord.mark();
		t.discord.userSends(s.channel, user, text);
		await new Promise((r) => setTimeout(r, 300));
		const marker = t.discord.mark();
		t.discord.userSends(s.channel, s.owner, "ip!test");
		await t.discord.waitForBotMessage(s.channel, {
			after: marker,
			match: /it works!/,
		});
		return t.discord
			.callsSince(start)
			.slice(0, marker - start)
			.filter((c) => c.method !== "GET");
	}

	describe("prefix", () => {
		it("empty prefix is refused", async () => {
			const s = setup();
			expect(
				await cmd(s, s.owner, "ip!set prefix"),
			).toMatchInlineSnapshot(
				`"<@<user:owner>>, <:error:<id>> The current prefix for this server is ip!. To change it, use \`ip!set prefix new_prefix\`"`,
			);
		});

		it("prefix can contain spaces and is trimmed; the hint keeps the space", async () => {
			const s = setup();
			expect(await cmd(s, s.owner, "ip!set prefix   hey bot  "))
				.toMatchInlineSnapshot(`
				"<@<user:owner>>, <:success:<id>> Prefix changed to hey bot.
				> Try it out with \`hey bot test\`."
			`);
			expect(await cmd(s, s.member, "hey bot test")).toMatch(/it works!/);
		});

		it("`ip!prefix` alias", async () => {
			const s = setup();
			expect(await cmd(s, s.owner, "ip!prefix $")).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:success:<id>> Prefix changed to $.
				> Try it out with \`$test\`."
			`);
		});

		it("the mention prefix still works after changing it", async () => {
			const s = setup();
			await cmd(s, s.owner, "ip!set prefix $");
			expect(
				await cmd(s, s.member, `<@!${t.discord.botUser.id}> test`),
			).toMatch(/it works!/);
		});
	});

	describe("manage bot role", () => {
		it("lets members with the role run manage_bot commands", async () => {
			const s = setup();
			const botManagers = s.guild.addRole("bot managers");
			const manager = t.discord.makeUser("manager");
			s.guild.addMember(manager, [botManagers]);

			expect(
				await cmd(s, manager, "ip!set prefix !!"),
			).toMatchInlineSnapshot(
				`"<@<user:manager>>, <:error:<id>> You need permisison to \`Manage Server\` to use this command"`,
			);
			expect(
				await cmd(
					s,
					s.owner,
					`ip!set managebotrole <@&${botManagers.id}>`,
				),
			).toMatchInlineSnapshot(
				`"<@<user:owner>>, <:success:<id>> set @bot managers"`,
			);
			expect(await cmd(s, manager, "ip!set prefix !!"))
				.toMatchInlineSnapshot(`
				"<@<user:manager>>, <:success:<id>> Prefix changed to !!.
				> Try it out with \`!!test\`."
			`);
			// people without the role are told about it
			expect(
				await cmd(s, s.member, "!!set prefix ip!"),
			).toMatchInlineSnapshot(
				`"<@<user:member>>, <:error:<id>> You need permisison to \`Manage Server\` or the role @bot managers to use this command"`,
			);
		});
	});

	describe("role arguments by name", () => {
		function roleSetup() {
			const s = setup();
			for (const name of [
				"Gold Pot",
				"Golden",
				"Moderator",
				"Mod",
				"Verified",
				"Unverified",
				"sub-10",
				"sub-15",
				"Administrator",
				"Event Pings",
				"Supporters of the Very Long Role Name Club",
			])
				s.guild.addRole(name);
			return s;
		}

		it("an exact name (any case, optional @) wins; otherwise a fuzzy match, nearest the start of the name", async () => {
			const s = roleSetup();
			const results: string[] = [];
			for (const query of [
				"mod",
				"@golden",
				"moderater",
				"modrator",
				"gold",
				"verif",
				"unverifed",
				"sub10",
				"sub-1",
				"admin",
				"admn",
				"pings",
				"evnt",
				"xyz",
				"an extremely long role name over thirty-two characters",
				"very long role",
				"supporters of the very long role name clob",
				// 32+ characters, not from the start: fuse.js 5.0 beta found nothing
				"ers of the very long role name club",
			]) {
				const reply = await cmd(
					s,
					s.owner,
					`ip!set managebotrole ${query}`,
				);
				const similar = /names similar to .*\n> (.*)/.exec(reply);
				results.push(
					query +
						" → " +
						(/set (@.*)/.exec(reply)?.[1] ??
							(similar
								? "several: " + similar[1]
								: /arg\/role\/not-found/.test(reply)
									? "not found"
									: reply)),
				);
			}
			expect(results).toMatchInlineSnapshot(`
				[
				  "mod → @Mod",
				  "@golden → @Golden",
				  "moderater → @Moderator",
				  "modrator → @Moderator",
				  "gold → several: @Golden (\`<role:Golden>\`), @Gold Pot (\`<role:Gold Pot>\`)",
				  "verif → several: @Unverified (\`<role:Unverified>\`), @Verified (\`<role:Verified>\`)",
				  "unverifed → @Unverified",
				  "sub10 → @sub-10",
				  "sub-1 → several: @sub-15 (\`<role:sub-15>\`), @sub-10 (\`<role:sub-10>\`)",
				  "admin → @Administrator",
				  "admn → not found",
				  "pings → @Event Pings",
				  "evnt → not found",
				  "xyz → not found",
				  "an extremely long role name over thirty-two characters → not found",
				  "very long role → @Supporters of the Very Long Role Name Club",
				  "supporters of the very long role name clob → @Supporters of the Very Long Role Name Club",
				  "ers of the very long role name club → @Supporters of the Very Long Role Name Club",
				]
			`);
		});

		it("several fuzzy matches say that more than one role matches", async () => {
			const s = roleSetup();
			const reply = await cmd(s, s.owner, "ip!set managebotrole gold");
			expect(reply).toMatch(
				/similar to gold[\s\S]*More than one role matches that/,
			);
			expect(reply).not.toMatch(/exact same name/);
		});
	});

	describe("show errors", () => {
		it("set showerrors confirms with a hint; bad value shows usage", async () => {
			const s = setup();
			expect(await cmd(s, s.owner, "ip!set showerrors admins"))
				.toMatchInlineSnapshot(`
				"<@<user:owner>>, <:success:<id>> Bot errors will only be shown to members with the \`Manage Server\` permission.
				> Unknown command errors will still be shown to all users. To show them for admins or disable them entirely, use \`ip!set showunknowncommand admins\` or \`ip!set showunknowncommand never\`"
			`);
			expect(await cmd(s, s.owner, "ip!set show errors sometimes"))
				.toMatchInlineSnapshot(`
					"<@<user:owner>>, <:error:<id>> Expected always | admins | never, got sometimes
					Usage: \`ip!set ShowErrors <always|admins|never>\`
					Pick one of the options listed above.

					More info\\: - Choices: \`ip!help /arg/enum\` — Pick one of a command\\'s listed options.
					> Command Help: <https://interpunct.info/help/settings/show-errors>
					> Error Details: <https://interpunct.info/arg/enum/not-found>"
				`);
		});

		it("never: command errors are not shown to anyone", async () => {
			const s = setup();
			await cmd(s, s.owner, "ip!set showerrors never");
			expect(await callsFor(s, s.member, "ip!set prefix !!")).toEqual([]);
			expect(await callsFor(s, s.owner, "ip!set prefix")).toEqual([]);
		});

		it("admins: shown to people who can manage the bot only", async () => {
			const s = setup();
			await cmd(s, s.owner, "ip!set showerrors admins");
			expect(await callsFor(s, s.member, "ip!set prefix !!")).toEqual([]);
			expect(await cmd(s, s.owner, "ip!set prefix")).toMatch(/error/);
		});
	});

	describe("show unknown command", () => {
		it("set showunknowncommand confirms", async () => {
			const s = setup();
			expect(
				await cmd(s, s.owner, "ip!set showunknowncommand never"),
			).toMatchInlineSnapshot(
				`"<@<user:owner>>, <:success:<id>> Unknown command messages will be hidden. If a command is not working and not giving any output, try re-enabling unknown command messages with \`ip!set show unknown command always\`"`,
			);
		});

		it("never: unknown commands are ignored", async () => {
			const s = setup();
			await cmd(s, s.owner, "ip!set showunknowncommand never");
			expect(await callsFor(s, s.member, "ip!nosuchcommand")).toEqual([]);
			expect(await callsFor(s, s.owner, "ip!nosuchcommand")).toEqual([]);
		});

		it("admins: only people who can manage the bot see the error", async () => {
			const s = setup();
			await cmd(s, s.owner, "ip!set show unknown command admins");
			expect(await callsFor(s, s.member, "ip!nosuchcommand")).toEqual([]);
			expect(
				await cmd(s, s.owner, "ip!nosuchcommand"),
			).toMatchInlineSnapshot(
				`"<@<user:owner>>, <:error:<id>> Command \`ip!nosuchcommand\` not found. Type \`ip!help\` for a list of commands."`,
			);
		});

		it("unknown commands starting with a non-letter are always ignored ($10)", async () => {
			const s = setup();
			expect(await callsFor(s, s.member, "ip!$10")).toEqual([]);
		});
	});

	describe("autoban", () => {
		it("add / list / clear", async () => {
			const s = setup();
			expect(await cmd(s, s.owner, "ip!autoban list"))
				.toMatchInlineSnapshot(`
				"<@<user:owner>>,  Users with these words in their name (not case-sensitive) will be banned when they join the server:
				*Autoban is not enabled on this server*"
			`);
			expect(
				await cmd(s, s.owner, "ip!autoban add\ntwitch.tv\ndiscord.gg"),
			).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:success:<id>> Users with these words in their name (not case-sensitive) will be banned when they join the server:
				(new) - twitch.tv
				(new) - discord.gg"
			`);
			expect(await cmd(s, s.owner, "ip!autoban add\nfree nitro"))
				.toMatchInlineSnapshot(`
				"<@<user:owner>>, <:success:<id>> Users with these words in their name (not case-sensitive) will be banned when they join the server:
				- twitch.tv
				- discord.gg
				(new) - free nitro"
			`);
			expect(await cmd(s, s.owner, "ip!autoban list"))
				.toMatchInlineSnapshot(`
				"<@<user:owner>>,  Users with these words in their name (not case-sensitive) will be banned when they join the server:
				- twitch.tv
				- discord.gg
				- free nitro"
			`);
			expect(
				await cmd(s, s.owner, "ip!autoban clear"),
			).toMatchInlineSnapshot(
				`"<@<user:owner>>, <:success:<id>> Autoban is now disabled on this server"`,
			);
			expect(await cmd(s, s.owner, "ip!autoban list"))
				.toMatchInlineSnapshot(`
				"<@<user:owner>>,  Users with these words in their name (not case-sensitive) will be banned when they join the server:
				*Autoban is not enabled on this server*"
			`);
		});

		it("add with no words explains the format", async () => {
			const s = setup();
			expect(await cmd(s, s.owner, "ip!autoban add"))
				.toMatchInlineSnapshot(`
					"<@<user:owner>>, <:error:<id>> Put the words on the lines after \`ip!autoban add\`, one word per line.

					More info\\: - Autoban: \`ip!help autoban\` — Ban members whose names contain certain words, when they join

					> More Info: <https://interpunct.info/errors/autoban/no-words>"
				`);
		});

		it("needs Ban Members", async () => {
			const s = setup();
			expect(
				await cmd(s, s.member, "ip!autoban add\nspam"),
			).toMatchInlineSnapshot(
				`"<@<user:member>>, <:error:<id>> You need permisison to \`Ban Members\` to use this command"`,
			);
		});

		it("bans people who join with a listed word in their name (case-insensitive)", async () => {
			const s = setup();
			await cmd(s, s.owner, "ip!autoban add\ntwitch.tv");
			const start = t.discord.mark();
			const spammer = t.discord.makeUser("Follow me on TWITCH.TV/xyz");
			s.guild.addMember(spammer);
			const ban = await t.discord.waitForCall(
				(c) => c.route === "PUT /guilds/:guild_id/bans/:user_id",
				{ after: start },
			);
			expect(ban.params.user_id).toBe(spammer.id);
			expect(ban.status).toBe(204);
		});

		it("doesn't ban people without listed words", async () => {
			const s = setup();
			await cmd(s, s.owner, "ip!autoban add\ntwitch.tv");
			const start = t.discord.mark();
			s.guild.addMember(t.discord.makeUser("normal person"));
			await new Promise((r) => setTimeout(r, 500));
			expect(
				t.discord.callsSince(start, (c) => c.method !== "GET"),
			).toEqual([]);
		});

		it("without Ban Members at join time: no ban attempt", async () => {
			const s = setup();
			await cmd(s, s.owner, "ip!autoban add\ntwitch.tv");
			const botRole = s.guild.roles.find(
				(r) => r.name === "inter·punct",
			)!;
			s.guild.setRolePermissions(
				botRole,
				ALL_PERMISSIONS & ~Perm.Administrator & ~Perm.BanMembers,
			);
			const start = t.discord.mark();
			s.guild.addMember(t.discord.makeUser("twitch.tv/spam"));
			await new Promise((r) => setTimeout(r, 500));
			expect(
				t.discord.callsSince(start, (c) => c.method !== "GET"),
			).toEqual([]);
		});
	});

	describe("emoji", () => {
		it("restrict / inspect / unrestrict", async () => {
			const s = setup();
			const emoji = t.discord.addEmoji(s.guild, "pog");
			const vip = s.guild.addRole("vip");
			const mods = s.guild.addRole("mods");

			const start = t.discord.mark();
			expect(
				await cmd(
					s,
					s.owner,
					`ip!emoji restrict <:pog:${emoji.id}> <@&${vip.id}>`,
				),
			).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:success:<id>> Role @vip added to restrictions for <:pog:<emoji:pog>>. This emoji can now only be used by members with any of these roles:
				- <@&<role:vip>>

				> If this was a mistake, reset the restrictions for this emoji with \`ip!emoji unrestrict <emoji:pog>\`"
			`);
			const patch = t.discord.callsSince(
				start,
				(c) => c.route === "PATCH /guilds/:guild_id/emojis/:emoji_id",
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
				s,
				s.owner,
				`ip!emoji restrict <:pog:${emoji.id}> <@&${mods.id}>`,
			);
			expect(emoji.roles.sort()).toEqual([vip.id, mods.id].sort());
			expect(
				await cmd(s, s.member, `ip!emoji inspect <:pog:${emoji.id}>`),
			).toMatchInlineSnapshot(`
				"<@<user:member>>,  **Emoji <:pog:<emoji:pog>>**:
				This emoji can only be used by members with at least one of these roles:
				- <@&<role:vip>>
				- <@&<role:mods>>
				**Image**: https://cdn.discordapp.com/emojis/<emoji:pog>.png"
			`);

			expect(
				await cmd(
					s,
					s.owner,
					`ip!emoji unrestrict <:pog:${emoji.id}> vip`,
				),
			).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:success:<id>> Role <@&<role:vip>> removed from restrictions for <:pog:<emoji:pog>>. This emoji can now only be used by members with any of these roles:
				- <@&<role:mods>>

				> If this was a mistake, reset the restrictions for this emoji with \`ip!emoji unrestrict <emoji:pog>\`"
			`);
			expect(emoji.roles).toEqual([mods.id]);
			expect(
				await cmd(s, s.owner, `ip!emoji unrestrict <:pog:${emoji.id}>`),
			).toMatchInlineSnapshot(
				`"<@<user:owner>>, <:success:<id>> Removed all restrictions for <:pog:<emoji:pog>>. Anyone can now use this emoji."`,
			);
			expect(emoji.roles).toEqual([]);
		});

		it("restrict needs Manage Emojis", async () => {
			const s = setup();
			const emoji = t.discord.addEmoji(s.guild, "pog");
			const vip = s.guild.addRole("vip");
			expect(
				await cmd(
					s,
					s.member,
					`ip!emoji restrict <:pog:${emoji.id}> <@&${vip.id}>`,
				),
			).toMatchInlineSnapshot(
				`"<@<user:member>>, <:error:<id>> You need permisison to \`Manage Emojis\` to use this command"`,
			);
		});

		it("unknown emoji / unknown role", async () => {
			const s = setup();
			const emoji = t.discord.addEmoji(s.guild, "pog");
			expect(
				await cmd(
					s,
					s.owner,
					"ip!emoji inspect <:nope:123456789012345678>",
				),
			).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:<id>> Usage: \`ip!emoji inspect <emoji>\`
				I need a custom emoji from this server he​re. Pick it from the emoji menu or use its ID.

				More info\\: - Emojis: \`ip!help /arg/emoji\` — Give one of this server\\'s custom emojis.
				> Command Help: <https://interpunct.info/help/emoji/inspect>
				> Error Details: <https://interpunct.info/arg/emoji/not-found>"
			`);
			expect(
				await cmd(
					s,
					s.owner,
					`ip!emoji unrestrict <:pog:${emoji.id}> no such role`,
				),
			).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:<id>> Usage: \`ip!emoji unrestrict <emoji> [role]\`
				I can\\'t find that role. Mention it, type its exact name, or use its ID.

				More info\\: - Roles: \`ip!help /arg/role\` — Give a role by mentioning it, by its name, or by its ID.
				> Command Help: <https://interpunct.info/help/emoji/unrestrict>
				> Error Details: <https://interpunct.info/arg/role/not-found>"
			`);
		});
	});
});
