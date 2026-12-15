import { describe, expect, it } from "vitest";
import { dbJson, useBot } from "../harness/bot";
import {
	ALL_PERMISSIONS,
	Perm,
	type FakeChannel,
	type FakeUser,
} from "../harness/fake-discord";
import { parseFlow, type Step, type World } from "../../demo/flow/flow";
import { runFlow } from "../../demo/flow/runner";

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

	const WORLD: World = {
		roles: [
			{ name: "Managers", permissions: ["ManageGuild"] },
			{ name: "Banners", permissions: ["BanMembers"] },
		],
		channels: [{ name: "general" }],
		users: [
			{ name: "owner", owner: true },
			{ name: "member" },
			{ name: "manager", roles: ["Managers"] },
			{ name: "banner", roles: ["Banners"] },
		],
	};

	/**
	 * A server built from `world` with the panel steps played in #general (every one must
	 * succeed); text commands go to the same channel with cmd() and callsFor().
	 */
	async function play(steps: Step[], world: World = WORLD) {
		const flow = parseFlow({ name: "test", world, steps }, "test");
		const run = await runFlow(t.discord, flow);
		expect(
			run.failed && `${run.failed.text}: ${run.failed.error}`,
		).toBeUndefined();
		const session = run.session;
		return {
			session,
			guild: session.guild,
			channel: session.channel("general"),
			owner: session.user("owner"),
			member: session.user("member"),
		};
	}

	/** /settings, then General's → (the last of the first page's buttons). */
	const openGeneral: Step[] = [
		{ as: "owner", in: "general", slash: "settings" },
		{ click: 9, on: { contains: "inter·punct settings" } },
	];

	async function column(guildId: string, name: string): Promise<unknown> {
		const rows = await t.bot.query<Record<string, unknown>>(
			`select "${name}" as v from guilds where id = ?`,
			[guildId],
		);
		return rows[0]?.v;
	}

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
	async function callsFor(
		s: { channel: FakeChannel; owner: FakeUser },
		user: FakeUser,
		text: string,
	) {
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

	/** A server whose guilds row starts with these columns (set before the bot sees it). */
	async function seeded(columns: Record<string, string>) {
		const guild = t.discord.createGuild();
		const channel = guild.addChannel("general");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		const names = ["prefix", ...Object.keys(columns)];
		await t.bot.query(
			`insert into guilds (id, ${names.join(", ")}) values (?, ${names.map(() => "?").join(", ")})`,
			[guild.id, "ip!", ...Object.values(columns)],
		);
		t.discord.deliverGuild(guild);
		return { guild, channel, member, owner: guild.owner };
	}

	describe("prefix", () => {
		it("the old prefix commands say it's in /settings → General, and change nothing", async () => {
			const s = setup();
			const replies: string[] = [];
			for (const text of [
				"ip!set prefix",
				"ip!set prefix !",
				"ip!prefix $",
				"ip!prefix",
			])
				replies.push(await cmd(s, s.owner, text));
			expect(replies).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, \`ip!set prefix\` has a new home. Open \`/settings\` (or mention inter·punct and type settings), then **General**.",
				  "<@<user:owner>>, \`ip!set prefix\` has a new home. Open \`/settings\` (or mention inter·punct and type settings), then **General**.",
				  "<@<user:owner>>, \`ip!prefix\` has a new home. Open \`/settings\` (or mention inter·punct and type settings), then **General**.",
				  "<@<user:owner>>, \`ip!prefix\` has a new home. Open \`/settings\` (or mention inter·punct and type settings), then **General**.",
				]
			`);
			expect(await cmd(s, s.member, "ip!test")).toMatch(/it works!/);
		});

		it("a prefix set in General can contain spaces and is trimmed; old commands name it", async () => {
			const s = await play([
				...openGeneral,
				{ click: "Change" },
				{ submit: { "Prefix for text commands": "   hey bot  " } },
			]);
			expect(await cmd(s, s.member, "hey bot test")).toMatch(/it works!/);
			expect(
				await cmd(s, s.owner, "hey bot set prefix"),
			).toMatchInlineSnapshot(
				`"<@<user:owner>>, \`hey bot set prefix\` has a new home. Open \`/settings\` (or mention inter·punct and type settings), then **General**."`,
			);
		}, 60_000);

		it("the mention prefix still works after changing it", async () => {
			const s = await play([
				...openGeneral,
				{ click: "Change" },
				{ submit: { "Prefix for text commands": "$" } },
			]);
			expect(
				await cmd(s, s.member, `<@!${t.discord.botUser.id}> test`),
			).toMatch(/it works!/);
			expect(await cmd(s, s.member, "$test")).toMatch(/it works!/);
		}, 60_000);
	});

	describe("manage bot role (gone)", () => {
		it("`set managebotrole` says there is no bot manager role, whatever follows", async () => {
			const s = setup();
			const role = s.guild.addRole("bot managers");
			expect(await cmd(s, s.owner, "ip!set managebotrole")).toBe(
				await cmd(s, s.owner, `ip!set managebotrole <@&${role.id}>`),
			);
			expect(
				await cmd(s, s.member, `ip!set managebotrole <@&${role.id}>`),
			).toMatchInlineSnapshot(
				`"<@<user:member>>, I don't have a bot manager role anymore. Changing my settings needs the **Manage Server** permission, which a server admin gives to a role in Server Settings → Roles."`,
			);
			expect(await column(s.guild.id, "managebotrole")).toBeFalsy();
		});

		it("a member with a stored bot manager role is refused, and told why", async () => {
			const guild = t.discord.createGuild();
			const channel = guild.addChannel("general");
			const managers = guild.addRole("bot managers");
			const manager = t.discord.makeUser("manager");
			guild.addMember(manager, [managers]);
			await t.bot.query(
				"insert into guilds (id, prefix, managebotrole) values (?, ?, ?)",
				[guild.id, "ip!", JSON.stringify({ role: managers.id })],
			);
			t.discord.deliverGuild(guild);
			const s = { channel };
			expect(await cmd(s, manager, "ip!settings")).toMatchInlineSnapshot(
				`"<@<user:manager>>, <:error:0> You need the **Manage Server** permission to use \`ip!settings\`. The @bot managers role doesn't count anymore, because I no longer have a bot manager role. A server admin can give Manage Server to a role in Server Settings → Roles."`,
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
			const emoji = t.discord.addEmoji(s.guild, "pog");
			return { ...s, emoji: `<:pog:${emoji.id}>` };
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
				// 32+ characters, not from the start
				"ers of the very long role name club",
			]) {
				const reply = await cmd(
					s,
					s.owner,
					`ip!emoji restrict ${s.emoji} ${query}`,
				);
				const similar = /names similar to .*\n> (.*)/.exec(reply);
				results.push(
					query +
						" → " +
						(/Role (@.*) added/.exec(reply)?.[1] ??
							(similar
								? "several: " + similar[1]
								: /I can\\?'t find that role/.test(reply)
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
			const reply = await cmd(
				s,
				s.owner,
				`ip!emoji restrict ${s.emoji} gold`,
			);
			expect(reply).toMatch(
				/similar to gold[\s\S]*More than one role matches that/,
			);
			expect(reply).not.toMatch(/exact same name/);
		});
	});

	describe("who sees errors and unknown commands", () => {
		it("the old commands say it's in /settings → General, and change nothing", async () => {
			const s = setup();
			const replies: string[] = [];
			for (const text of [
				"ip!set showerrors never",
				"ip!set show errors sometimes",
				"ip!set showunknowncommand never",
				"ip!set show unknown command admins",
				"ip!settings unknownCommandMessages",
				"ip!settings commandFailureMessages",
			])
				replies.push(await cmd(s, s.owner, text));
			expect(replies).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, \`ip!set showerrors\` has a new home. Open \`/settings\` (or mention inter·punct and type settings), then **General**.",
				  "<@<user:owner>>, \`ip!set show errors\` has a new home. Open \`/settings\` (or mention inter·punct and type settings), then **General**.",
				  "<@<user:owner>>, \`ip!set showunknowncommand\` has a new home. Open \`/settings\` (or mention inter·punct and type settings), then **General**.",
				  "<@<user:owner>>, \`ip!set show unknown command\` has a new home. Open \`/settings\` (or mention inter·punct and type settings), then **General**.",
				  "<@<user:owner>>, \`ip!settings unknownCommandMessages\` has a new home. Open \`/settings\` (or mention inter·punct and type settings), then **General**.",
				  "<@<user:owner>>, \`ip!settings commandFailureMessages\` has a new home. Open \`/settings\` (or mention inter·punct and type settings), then **General**.",
				]
			`);
			expect(await column(s.guild.id, "command_errors")).toBeFalsy();
			expect(await column(s.guild.id, "unknown_commands")).toBeFalsy();
		});

		// a member's missing permission and the owner's missing argument
		const memberError = "ip!emoji restrict";
		const ownerError = "ip!emoji inspect";

		it("errors to everyone (the default)", async () => {
			const s = setup();
			expect(await cmd(s, s.member, memberError)).toMatch(/error/);
			expect(await cmd(s, s.owner, ownerError)).toMatch(/error/);
		});

		it("errors to nobody: command errors are not shown to anyone", async () => {
			const s = await play([
				...openGeneral,
				{ select: ["never"], placeholder: "Errors" },
			]);
			expect(await column(s.guild.id, "command_errors")).toBe("never");
			expect(await callsFor(s, s.member, memberError)).toEqual([]);
			expect(await callsFor(s, s.owner, ownerError)).toEqual([]);
		}, 60_000);

		it("errors to admins: shown to people with Manage Server only", async () => {
			const s = await play([
				...openGeneral,
				{ select: ["admins"], placeholder: "Errors" },
			]);
			expect(await column(s.guild.id, "command_errors")).toBe("admins");
			expect(await callsFor(s, s.member, memberError)).toEqual([]);
			expect(await cmd(s, s.owner, ownerError)).toMatch(/error/);
		}, 60_000);

		it("unknown commands to nobody: they are ignored", async () => {
			const s = await play([
				...openGeneral,
				{ select: ["never"], placeholder: "Unknown commands" },
			]);
			expect(await column(s.guild.id, "unknown_commands")).toBe("never");
			expect(await callsFor(s, s.member, "ip!nosuchcommand")).toEqual([]);
			expect(await callsFor(s, s.owner, "ip!nosuchcommand")).toEqual([]);
		}, 60_000);

		it("unknown commands to admins: only people with Manage Server are told", async () => {
			const s = await play([
				...openGeneral,
				{ select: ["admins"], placeholder: "Unknown commands" },
			]);
			expect(await callsFor(s, s.member, "ip!nosuchcommand")).toEqual([]);
			expect(
				await cmd(s, s.owner, "ip!nosuchcommand"),
			).toMatchInlineSnapshot(
				`"<@<user:owner>>, <:error:0> I don't know the command \`ip!nosuchcommand\`. To see the commands, use \`ip!help\`."`,
			);
		}, 60_000);

		it("unknown commands starting with a non-letter are always ignored ($10)", async () => {
			const s = setup();
			expect(await callsFor(s, s.member, "ip!$10")).toEqual([]);
		});
	});

	describe("autoban", () => {
		async function words(guildId: string): Promise<unknown> {
			const v = await column(guildId, "autoban");
			return v == null ? undefined : dbJson(v);
		}

		it("the old commands say the words are in /autoban, and change nothing", async () => {
			const s = setup();
			const replies: string[] = [];
			for (const text of [
				"ip!autoban add\ntwitch.tv",
				"ip!autoban list",
				"ip!autoban clear",
			])
				replies.push(await cmd(s, s.member, text));
			expect(replies).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, \`ip!autoban add\` has a new home. Autoban words are in one place now: \`/autoban\` (or \`autoban\`) lists them, adds some and removes some.",
				  "<@<user:member>>, \`ip!autoban list\` has a new home. Autoban words are in one place now: \`/autoban\` (or \`autoban\`) lists them, adds some and removes some.",
				  "<@<user:member>>, \`ip!autoban clear\` has a new home. Autoban words are in one place now: \`/autoban\` (or \`autoban\`) lists them, adds some and removes some.",
				]
			`);
			expect(await words(s.guild.id)).toBeUndefined();
		});

		it("/autoban: add words (blank lines, spaces and repeats dropped), list them, remove some", async () => {
			const s = await play([
				{ as: "owner", in: "general", slash: "autoban" },
				{ expect: { last: { contains: "No words yet" } } },
				{ click: "Add words" },
				{
					submit: {
						"Words, one per line":
							"  twitch.tv \n\n  *bold*  \ntwitch.tv",
					},
				},
				{ expect: { last: { contains: "**2 words:**" } } },
			]);
			expect(await words(s.guild.id)).toEqual(["twitch.tv", "*bold*"]);
			await s.session.run({ click: "Add words" });
			await s.session.run({
				submit: { "Words, one per line": "free nitro\n*bold*" },
			});
			expect(await words(s.guild.id)).toEqual([
				"twitch.tv",
				"*bold*",
				"free nitro",
			]);
			const r = await s.session.run({
				select: ["twitch.tv", "free nitro"],
				placeholder: "Remove words",
			});
			expect(r.error).toBeUndefined();
			expect(await words(s.guild.id)).toEqual(["*bold*"]);
		}, 60_000);

		it("who may: Manage Server and Ban Members", async () => {
			const s = await play([
				{ as: "member", in: "general", slash: "autoban" },
				{ expect: { last: { contains: "Manage Server" } } },
				{ as: "banner", slash: "autoban" },
				{ expect: { last: { contains: "Manage Server" } } },
				{ as: "manager", slash: "autoban" },
				{ expect: { last: { contains: "Ban Members" } } },
				{ as: "owner", slash: "autoban" },
				{ expect: { last: { contains: "No words yet" } } },
			]);
			expect(s.session.transcript("general")).toMatchInlineSnapshot(`
				"inter·punct (only member, member used /autoban):
				  :error: You need the **Manage Server** permission to use /autoban.
				inter·punct (only banner, banner used /autoban):
				  :error: You need the **Manage Server** permission to use /autoban.
				inter·punct (only manager, manager used /autoban):
				  :error: You need the **Ban Members** permission to use /autoban.
				inter·punct (only owner, owner used /autoban):
				  ## 🚫 Autoban
				  -# I ban anyone who joins with one of these words in their name. Upper or lower case doesn't matter, and a word matches anywhere in the name. My role must be above theirs.
				  -# No words yet, so autoban is off. Words people put in spam accounts' names, like an invite link, go well here.
				  [‹ All settings]
				  [➕ Add words]"
			`);
		}, 60_000);

		it("says when the bot can't ban", async () => {
			await play(
				[
					{ as: "owner", in: "general", slash: "autoban" },
					{ click: "Add words" },
					{ submit: { "Words, one per line": "spam" } },
					{
						expect: {
							last: {
								contains:
									"I don't have **Ban Members**, so I can't ban anyone yet.",
							},
						},
					},
				],
				{ ...WORLD, botPermissions: ["SendMessages", "ViewChannel"] },
			);
		}, 60_000);

		it("bans people who join with a listed word in their name (case-insensitive)", async () => {
			const s = await seeded({ autoban: JSON.stringify(["twitch.tv"]) });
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

		it("autoban runs before the welcome message, which a banned member still gets", async () => {
			const guild = t.discord.createGuild();
			const channel = guild.addChannel("general");
			await t.bot.query(
				"insert into guilds (id, prefix, autoban, events) values (?, ?, ?, ?)",
				[
					guild.id,
					"ip!",
					JSON.stringify(["twitch.tv"]),
					JSON.stringify({
						userJoin: {
							action: "message",
							message: "hi {Name}",
							channel: channel.id,
						},
					}),
				],
			);
			t.discord.deliverGuild(guild);
			const start = t.discord.mark();
			guild.addMember(t.discord.makeUser("twitch.tv/spam"));
			await t.discord.waitForBotMessage(channel, { after: start });
			expect(
				t.discord
					.callsSince(start, (c) => c.method !== "GET")
					.map((c) => c.route),
			).toEqual([
				"PUT /guilds/:guild_id/bans/:user_id",
				"POST /channels/:channel_id/messages",
			]);
		});

		it("doesn't ban people without listed words", async () => {
			const s = await seeded({ autoban: JSON.stringify(["twitch.tv"]) });
			const start = t.discord.mark();
			s.guild.addMember(t.discord.makeUser("normal person"));
			await new Promise((r) => setTimeout(r, 500));
			expect(
				t.discord.callsSince(start, (c) => c.method !== "GET"),
			).toEqual([]);
		});

		it("without Ban Members at join time: no ban attempt", async () => {
			const s = await seeded({ autoban: JSON.stringify(["twitch.tv"]) });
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

	describe("in DMs", () => {
		it("the old settings commands say where they went; /settings and /autoban need a server", async () => {
			const s = setup();
			const dm = t.discord.dmChannelFor(s.member);
			const replies: string[] = [];
			for (const text of [
				"ip!set prefix !",
				"ip!prefix",
				"ip!set managebotrole 123456789012345678",
				"ip!set showerrors never",
				"ip!set showunknowncommand never",
				"ip!fun disable",
				"ip!autoban add\nspam",
				"ip!autoban list",
				"ip!autoban clear",
				"ip!settings",
				"ip!autoban",
			])
				replies.push(await cmd({ channel: dm }, s.member, text));
			expect(replies).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, \`set prefix\` has a new home. Open \`/settings\` (or mention inter·punct and type settings), then **General**.",
				  "<@<user:member>>, \`prefix\` has a new home. Open \`/settings\` (or mention inter·punct and type settings), then **General**.",
				  "<@<user:member>>, I don't have a bot manager role anymore. Changing my settings needs the **Manage Server** permission, which a server admin gives to a role in Server Settings → Roles.",
				  "<@<user:member>>, \`set showerrors\` has a new home. Open \`/settings\` (or mention inter·punct and type settings), then **General**.",
				  "<@<user:member>>, \`set showunknowncommand\` has a new home. Open \`/settings\` (or mention inter·punct and type settings), then **General**.",
				  "<@<user:member>>, \`fun\` has a new home. Open \`/settings\` (or mention inter·punct and type settings), then **General**.",
				  "<@<user:member>>, \`autoban add\` has a new home. Autoban words are in one place now: \`/autoban\` (or \`autoban\`) lists them, adds some and removes some.",
				  "<@<user:member>>, \`autoban list\` has a new home. Autoban words are in one place now: \`/autoban\` (or \`autoban\`) lists them, adds some and removes some.",
				  "<@<user:member>>, \`autoban clear\` has a new home. Autoban words are in one place now: \`/autoban\` (or \`autoban\`) lists them, adds some and removes some.",
				  "<@<user:member>>, <:error:0> You can only use \`settings\` in a server, not in DMs.",
				  "<@<user:member>>, <:error:0> You can only use \`autoban\` in a server, not in DMs.",
				]
			`);
		});
	});

	describe("fun on and off", () => {
		it("`fun` says it's in /settings → General, and changes nothing", async () => {
			const s = setup();
			expect(
				await cmd(s, s.owner, "ip!fun disable"),
			).toMatchInlineSnapshot(
				`"<@<user:owner>>, \`ip!fun\` has a new home. Open \`/settings\` (or mention inter·punct and type settings), then **General**."`,
			);
			expect(await column(s.guild.id, "fun_enabled")).toBeFalsy();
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
				"<@<user:owner>>, <:success:0> Role @vip added to restrictions for <:pog:<emoji:pog>>. This emoji can now only be used by members with any of these roles:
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
				"<@<user:member>>, **Emoji <:pog:<emoji:pog>>**:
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
				"<@<user:owner>>, <:success:0> Role <@&<role:vip>> removed from restrictions for <:pog:<emoji:pog>>. This emoji can now only be used by members with any of these roles:
				- <@&<role:mods>>

				> If this was a mistake, reset the restrictions for this emoji with \`ip!emoji unrestrict <emoji:pog>\`"
			`);
			expect(emoji.roles).toEqual([mods.id]);
			expect(
				await cmd(s, s.owner, `ip!emoji unrestrict <:pog:${emoji.id}>`),
			).toMatchInlineSnapshot(
				`"<@<user:owner>>, <:success:0> Removed all restrictions for <:pog:<emoji:pog>>. Anyone can now use this emoji."`,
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
				`"<@<user:member>>, <:error:0> You need the **Manage Expressions** permission to use \`ip!emoji restrict\`."`,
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
				"<@<user:owner>>, <:error:0> I need a custom emoji from this server here. Pick it from the emoji menu or use its ID.
				Usage: \`ip!emoji inspect <emoji>\`
				For example: \`ip!emoji inspect :pog:\`
				[Help: emoji inspect](<https://interpunct.info/help/emoji/inspect>)"
			`);
			expect(
				await cmd(
					s,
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
});
