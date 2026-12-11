// The text `autodelete` commands: what they answer, who may use them, and what they store.
// The rules at work are in autodelete.test.ts; the slash forms in autodelete-slash.test.ts.

import { describe, expect, it } from "vitest";
import { dbJson, useBot } from "../harness/bot";
import {
	ALL_PERMISSIONS,
	Perm,
	type FakeChannel,
	type FakeUser,
} from "../harness/fake-discord";

/** a guild whose autodelete limit is 1 (seeded) */
const LIMITED = "300000000000000002";

describe("autodelete (text)", () => {
	const t = useBot({
		beforeStart: async (query) => {
			await query(
				"insert into guilds (id, prefix, autodelete_limit) values (?, 'ip!', 1)",
				[LIMITED],
			);
		},
	});

	function setup(
		opts: {
			id?: string;
			botPermissions?: bigint;
			/** overwrites denying the bot Manage Messages in these channels */
			denyBotIn?: ("config" | "auto")[];
		} = {},
	) {
		const guild = t.discord.createGuild({
			id: opts.id,
			botPermissions: opts.botPermissions,
		});
		const botRole = guild.roles.find((r) => r.name === "inter·punct")!;
		const deny = (name: "config" | "auto") =>
			opts.denyBotIn?.includes(name)
				? [
						{
							id: botRole.id,
							type: 0 as const,
							allow: 0n,
							deny: Perm.ManageMessages,
						},
					]
				: [];
		const config = guild.addChannel("config", {
			overwrites: deny("config"),
		});
		const auto = guild.addChannel("auto", { overwrites: deny("auto") });
		const managers = guild.addRole("bot managers");
		const channelMods = guild.addRole("channel mods", Perm.ManageChannels);
		const messageMods = guild.addRole("message mods", Perm.ManageMessages);
		const admins = guild.addRole("admins", Perm.ManageGuild);
		const muted = guild.addRole("muted");
		const user = (name: string, roles: (typeof muted)[]) => {
			const u = t.discord.makeUser(name);
			guild.addMember(u, roles);
			return u;
		};
		const member = user("member", [muted]);
		const channelMod = user("channel-mod", [channelMods]);
		const admin = user("admin", [admins]);
		const managerChannelMod = user("manager-channel-mod", [
			managers,
			channelMods,
		]);
		const managerMessageMod = user("manager-message-mod", [
			managers,
			messageMods,
		]);
		const adminMessageMod = user("admin-message-mod", [
			admins,
			messageMods,
		]);
		t.discord.deliverGuild(guild);
		return {
			guild,
			config,
			auto,
			managers,
			muted,
			member,
			channelMod,
			admin,
			managerChannelMod,
			managerMessageMod,
			adminMessageMod,
			owner: guild.owner,
		};
	}
	type S = ReturnType<typeof setup>;

	async function say(
		channel: FakeChannel,
		user: FakeUser,
		text: string,
	): Promise<string> {
		const start = t.discord.mark();
		t.discord.userSends(channel, user, text);
		const reply = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		return t.discord.redact(reply.body.content as string);
	}
	async function setManagerRole(s: S) {
		await say(
			s.config,
			s.owner,
			`ip!set managebotrole <@&${s.managers.id}>`,
		);
	}
	async function storedRules(guildId: string): Promise<unknown[]> {
		const [row] = await t.bot.query<{ autodelete: string | null }>(
			"select autodelete from guilds where id = ?",
			[guildId],
		);
		return row?.autodelete == null
			? []
			: dbJson<{ rules: unknown[] }>(row.autodelete).rules;
	}

	describe("add", () => {
		it("textonly: confirms and stores a textonly rule", async () => {
			const s = setup();
			expect(
				await say(
					s.config,
					s.owner,
					`ip!autodelete add 5m textonly <#${s.auto.id}>`,
				),
			).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:success:<id>> These types of messages will be automatically deleted after 5 minutes.
				> To remove this rule, \`ip!autodelete remove 1\`"
			`);
			expect(await storedRules(s.guild.id)).toEqual([
				{
					type: "textonly",
					channel: s.auto.id,
					duration: 5 * 60 * 1000,
					id: 1,
				},
			]);
		});

		it("role: by mention, or by a name close to the role's", async () => {
			const s = setup();
			await say(
				s.config,
				s.owner,
				`ip!autodelete add 1h role <@&${s.muted.id}>`,
			);
			expect(
				await say(s.config, s.owner, "ip!autodelete add 1h role mute"),
			).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:success:<id>> These types of messages will be automatically deleted after 1 hour.
				> To remove this rule, \`ip!autodelete remove 2\`"
			`);
			expect(await storedRules(s.guild.id)).toEqual([
				{ type: "role", role: s.muted.id, duration: 3600000, id: 1 },
				{ type: "role", role: s.muted.id, duration: 3600000, id: 2 },
			]);
		});

		it("user and prefix: store what was given", async () => {
			const s = setup();
			await say(
				s.config,
				s.owner,
				`ip!autodelete add 10s user <@${s.member.id}>`,
			);
			await say(
				s.config,
				s.owner,
				"ip!autodelete add 1 minute prefix https://tenor.com/ and more",
			);
			expect(await storedRules(s.guild.id)).toEqual([
				{ type: "user", user: s.member.id, duration: 10000, id: 1 },
				{
					type: "prefix",
					prefix: "https://tenor.com/ and more",
					duration: 60000,
					id: 2,
				},
			]);
		});

		it("refuses past the server's autodelete limit", async () => {
			const s = setup({ id: LIMITED });
			await say(s.config, s.owner, "ip!autodelete add 1s prefix a");
			expect(
				await say(s.config, s.owner, "ip!autodelete add 1s prefix b"),
			).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:<id>> This server has reached its autodelete limit (1).
				> List autodelete rules with /autodelete list and remove any you aren't using with /autodelete remove
				> If you really need more, ask on the support server and include your server id which is \`<guild:test guild>\`
				> <https://discord.gg/fYFZCaG25k>"
			`);
			expect(await storedRules(s.guild.id)).toHaveLength(1);
		});

		it("arguments that don't parse", async () => {
			const s = setup();
			const add = (rest: string) =>
				say(s.config, s.owner, "ip!autodelete add " + rest);
			expect(await add("soon channel #auto")).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:<id>> Usage: \`ip!autodelete add <duration> <channel, user, role, prefix or textonly> <target>\`
				I need a length of time here, like 10s, 5m or 1h.

				More info\\: - Times: \`ip!help /arg/duration\` — Give a length of time, like 10s, 5m or 1h 30m.
				> Command Help: <https://interpunct.info/help/autodelete/add>
				> Error Details: <https://interpunct.info/arg/duration/not-found>"
			`);
			expect(await add("1s everything")).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:<id>> Expected prefix | user | channel | role | textonly, got everything
				Usage: \`ip!autodelete add <duration> <channel, user, role, prefix or textonly> <target>\`
				Pick one of the options listed above.

				More info\\: - Choices: \`ip!help /arg/enum\` — Pick one of a command\\'s listed options.
				> Command Help: <https://interpunct.info/help/autodelete/add>
				> Error Details: <https://interpunct.info/arg/enum/not-found>"
			`);
			expect(await add("1s channel")).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:<id>> Usage: \`ip!autodelete add <duration> <channel, user, role, prefix or textonly> <target>\`
				I need a channel here. Type # and pick the channel, or use its ID.

				More info\\: - Channels: \`ip!help /arg/channel\` — Give a channel by mentioning it or by its ID.
				> Command Help: <https://interpunct.info/help/autodelete/add>
				> Error Details: <https://interpunct.info/arg/channel/not-found>"
			`);
			expect(await add("1s textonly nowhere")).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:<id>> Usage: \`ip!autodelete add <duration> <channel, user, role, prefix or textonly> <target>\`
				I need a channel here. Type # and pick the channel, or use its ID.

				More info\\: - Channels: \`ip!help /arg/channel\` — Give a channel by mentioning it or by its ID.
				> Command Help: <https://interpunct.info/help/autodelete/add>
				> Error Details: <https://interpunct.info/arg/channel/not-found>"
			`);
			expect(await add("1s user")).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:<id>> Usage: \`ip!autodelete add <duration> <channel, user, role, prefix or textonly> <target>\`
				I need a user here. Type @ and pick them, or use their user ID.

				More info\\: - Users: \`ip!help /arg/user\` — Give a user by mentioning them or by their ID.
				> Command Help: <https://interpunct.info/help/autodelete/add>
				> Error Details: <https://interpunct.info/arg/user/not-found>"
			`);
			expect(await add("1s role nobody here")).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:<id>> Usage: \`ip!autodelete add <duration> <channel, user, role, prefix or textonly> <target>\`
				I can\\'t find that role. Mention it, type its exact name, or use its ID.

				More info\\: - Roles: \`ip!help /arg/role\` — Give a role by mentioning it, by its name, or by its ID.
				> Command Help: <https://interpunct.info/help/autodelete/add>
				> Error Details: <https://interpunct.info/arg/role/not-found>"
			`);
			expect(await add("1s prefix")).toMatchInlineSnapshot(
				`"<@<user:owner>>, <:error:<id>> Expected prefix bad"`,
			);
			expect(await storedRules(s.guild.id)).toEqual([]);
		});

		it("a number after the duration is not dropped (known bug 20)", async () => {
			const s = setup();
			expect(
				await say(
					s.config,
					s.owner,
					`ip!autodelete add 2 days 3 channel <#${s.auto.id}>`,
				),
			).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:<id>> Expected prefix | user | channel | role | textonly, got 3
				Usage: \`ip!autodelete add <duration> <channel, user, role, prefix or textonly> <target>\`
				Pick one of the options listed above.

				More info\\: - Choices: \`ip!help /arg/enum\` — Pick one of a command\\'s listed options.
				> Command Help: <https://interpunct.info/help/autodelete/add>
				> Error Details: <https://interpunct.info/arg/enum/not-found>"
			`);
			expect(await storedRules(s.guild.id)).toEqual([]);
		});

		it("the confirmation says ip! whatever the server's prefix", async () => {
			const s = setup();
			await say(s.config, s.owner, "ip!set prefix !");
			expect(
				await say(
					s.config,
					s.owner,
					`!autodelete add 1s channel <#${s.auto.id}>`,
				),
			).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:success:<id>> These types of messages will be automatically deleted after 1 second.
				> To remove this rule, \`ip!autodelete remove 1\`"
			`);
			expect(await say(s.config, s.owner, "!autodelete list"))
				.toMatchInlineSnapshot(`
				"<@<user:owner>>,  Autodelete Rules:
				\`!autodelete remove 1\` - Remove messages in <#<channel:auto>> after 1 second"
			`);
		});
	});

	describe("who may", () => {
		const commands = (s: S) => [
			`ip!autodelete add 1s channel <#${s.auto.id}>`,
			"ip!autodelete list",
			"ip!autodelete remove 1",
		];

		it("every command: Manage Channels, and Manage Server or the manage-bot role", async () => {
			const s = setup();
			await say(
				s.config,
				s.owner,
				`ip!autodelete add 1s channel <#${s.auto.id}>`,
			);
			for (const c of commands(s)) {
				expect(await say(s.config, s.admin, c)).toBe(
					"<@<user:admin>>, <:error:<id>> You need permisison to `Manage Channels` to use this command",
				);
				expect(await say(s.config, s.channelMod, c)).toBe(
					"<@<user:channel-mod>>, <:error:<id>> You need permisison to `Manage Server` to use this command",
				);
				expect(await say(s.config, s.adminMessageMod, c)).toContain(
					"You need permisison to `Manage Channels`",
				);
			}
			await setManagerRole(s);
			expect(
				await say(s.config, s.managerMessageMod, commands(s)[1]!),
			).toContain("You need permisison to `Manage Channels`");
			expect(
				await say(s.config, s.channelMod, commands(s)[1]!),
			).toMatchInlineSnapshot(
				`"<@<user:channel-mod>>, <:error:<id>> You need permisison to \`Manage Server\` or the role @bot managers to use this command"`,
			);
			expect(
				await say(s.config, s.managerChannelMod, commands(s)[1]!),
			).toContain("Autodelete Rules:");
			expect(
				await say(s.config, s.managerChannelMod, commands(s)[0]!),
			).toContain("automatically deleted after 1 second");
			expect(
				await say(s.config, s.managerChannelMod, commands(s)[2]!),
			).toContain("Autodelete rule removed");
		});

		it("add: the bot needs Manage Messages in the channel the command is used in, not the rule's", async () => {
			const s = setup({ denyBotIn: ["config"] });
			expect(
				await say(
					s.config,
					s.owner,
					`ip!autodelete add 1s channel <#${s.auto.id}>`,
				),
			).toMatchInlineSnapshot(
				`"<@<user:owner>>, <:error:<id>> <@<user:bot>> needs permisison to \`Manage Messages\` to use this command."`,
			);
			expect(
				await say(
					s.auto,
					s.owner,
					`ip!autodelete add 1s channel <#${s.config.id}>`,
				),
			).toContain("automatically deleted after 1 second");
			// list and remove don't need it
			expect(
				await say(s.config, s.owner, "ip!autodelete list"),
			).toContain("Autodelete Rules:");
			expect(
				await say(s.config, s.owner, "ip!autodelete remove 1"),
			).toContain("Autodelete rule removed");
		});

		it("the bot without Manage Messages anywhere can still list rules", async () => {
			const s = setup({
				botPermissions:
					ALL_PERMISSIONS &
					~Perm.Administrator &
					~Perm.ManageMessages,
			});
			expect(await say(s.config, s.owner, "ip!autodelete list"))
				.toMatchInlineSnapshot(`
				"<@<user:owner>>,  Autodelete Rules:
				"
			`);
		});

		it("the permissions are checked before the arguments", async () => {
			const s = setup();
			expect(
				await say(s.config, s.member, "ip!autodelete add soon"),
			).toContain("You need permisison to `Manage Channels`");
			expect(
				await say(s.config, s.member, "ip!autodelete remove x"),
			).toContain("You need permisison to `Manage Channels`");
		});
	});

	describe("list", () => {
		it("with no rules", async () => {
			const s = setup();
			expect(await say(s.config, s.owner, "ip!autodelete list"))
				.toMatchInlineSnapshot(`
				"<@<user:owner>>,  Autodelete Rules:
				"
			`);
		});

		it('KNOWN BUG: every kind of rule (a role rule reads "from user")', async () => {
			const s = setup();
			for (const rule of [
				`1s channel <#${s.auto.id}>`,
				"2 minutes prefix !!",
				`3h user <@${s.member.id}>`,
				`4d role <@&${s.muted.id}>`,
				`5s textonly <#${s.auto.id}>`,
			])
				await say(s.config, s.owner, "ip!autodelete add " + rule);
			expect(await say(s.config, s.owner, "ip!autodelete list"))
				.toMatchInlineSnapshot(`
				"<@<user:owner>>,  Autodelete Rules:
				\`ip!autodelete remove 1\` - Remove messages in <#<channel:auto>> after 1 second
				\`ip!autodelete remove 2\` - Remove messages starting with !! after 2 minutes
				\`ip!autodelete remove 3\` - Remove messages from user <@<user:member>> after 3 hours
				\`ip!autodelete remove 4\` - Remove messages from user <@&<role:muted>> after 4 days
				\`ip!autodelete remove 5\` - Remove text-only messages in <#<channel:auto>>"
			`);
		});
	});

	describe("remove", () => {
		it("a rule that doesn't exist", async () => {
			const s = setup();
			expect(
				await say(s.config, s.owner, "ip!autodelete remove 4"),
			).toMatchInlineSnapshot(
				`"<@<user:owner>>, <:error:<id>> Autodelete rule not found? \`ip!autodelete list\`"`,
			);
		});

		it("a rule that isn't a number", async () => {
			const s = setup();
			expect(await say(s.config, s.owner, "ip!autodelete remove first"))
				.toMatchInlineSnapshot(`
					"<@<user:owner>>, <:error:<id>> Usage: \`ip!autodelete remove <rule number>\`
					I need a number here, written with digits, like 25.

					More info\\: - Numbers: \`ip!help /arg/number\` — Give a number, like 25.
					> Command Help: <https://interpunct.info/help/autodelete/remove>
					> Error Details: <https://interpunct.info/arg/number/not-found>"
				`);
			expect(await say(s.config, s.owner, "ip!autodelete remove"))
				.toMatchInlineSnapshot(`
					"<@<user:owner>>, <:error:<id>> Usage: \`ip!autodelete remove <rule number>\`
					I need a number here, written with digits, like 25.

					More info\\: - Numbers: \`ip!help /arg/number\` — Give a number, like 25.
					> Command Help: <https://interpunct.info/help/autodelete/remove>
					> Error Details: <https://interpunct.info/arg/number/not-found>"
				`);
		});
	});

	it("restrict and bypass were never finished: a notice says what to use instead", async () => {
		const s = setup();
		expect(
			await say(
				s.config,
				s.owner,
				`ip!autodelete restrict 1 <@&${s.muted.id}>`,
			),
		).toMatchInlineSnapshot(
			`
			"<@<user:owner>>, <:error:<id>> The command \`ip!autodelete restrict\` has been removed.

			It was never finished. To delete the messages of members with a role, add a role rule with \`autodelete add\`.	
			> Join the support server to complain if this removal affects you: <https://interpunct.info/support>"
		`,
		);
		expect(
			await say(
				s.config,
				s.owner,
				`ip!autodelete bypass 1 <@&${s.muted.id}>`,
			),
		).toMatchInlineSnapshot(
			`
			"<@<user:owner>>, <:error:<id>> The command \`ip!autodelete bypass\` has been removed.

			It was never finished. Members with Manage Messages in a channel can keep a message by putting \`{{DoNotDelete}}\` in it.	
			> Join the support server to complain if this removal affects you: <https://interpunct.info/support>"
		`,
		);
	});
});
