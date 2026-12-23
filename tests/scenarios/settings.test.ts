import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { replyTo } from "../harness/conversation";
import { Perm, type FakeChannel, type FakeUser } from "../../sim/fake-discord";
import type { Step, World } from "../../sim/flow/format";
import {
	OPEN_GENERAL,
	playSettings,
	settingsColumn,
} from "../harness/features/settings";
import { lastMessage } from "../harness/features/panels";

describe("settings", () => {
	const t = useBot();

	function setup() {
		const guild = t.discord.createGuild();
		const channel = guild.addChannel("general");
		const member = guild.addUser("member");
		t.discord.deliverGuild(guild);
		return { guild, channel, member, owner: guild.owner };
	}

	const WORLD: World = {
		channels: [{ name: "general" }],
		users: [{ name: "owner", owner: true }, { name: "member" }],
	};

	/**
	 * A server built from WORLD with the panel steps played in #general (every one must
	 * succeed); text commands go to the same channel with cmd() and callsFor().
	 */
	async function play(steps: Step[]) {
		const session = await playSettings(t.discord, WORLD, steps);
		return {
			session,
			guild: session.guild,
			channel: session.channel("general"),
			owner: session.user("owner"),
			member: session.user("member"),
		};
	}

	const openGeneral = OPEN_GENERAL;
	const column = (guildId: string, name: string) =>
		settingsColumn(t.bot, guildId, name);

	const cmd = (s: { channel: FakeChannel }, user: FakeUser, text: string) =>
		replyTo(t.discord, s.channel, user, text);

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
		await t.discord.barrier(s.channel);
		const marker = t.discord.mark();
		t.discord.userSends(s.channel, s.owner, "ip!test");
		await t.discord.waitForBotMessage(s.channel, {
			after: marker,
			match: /online and can reply/,
		});
		return t.discord
			.callsSince(start)
			.slice(0, marker - start)
			.filter((c) => c.method !== "GET");
	}

	/** only ❌ on the member's message: a hidden error's one sign */
	const onlyCross = (
		calls: { route: string; params: { emoji?: string } }[],
	) => calls.map((c) => [c.route, c.params.emoji]);
	const CROSS = [
		["PUT /channels/:channel/messages/:message/reactions/:emoji/@me", "❌"],
	];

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
				  "\`ip!set prefix\` has a new home. Open </settings:<id>>, then **General**.",
				  "\`ip!set prefix\` has a new home. Open </settings:<id>>, then **General**.",
				  "\`ip!prefix\` has a new home. Open </settings:<id>>, then **General**.",
				  "\`ip!prefix\` has a new home. Open </settings:<id>>, then **General**.",
				]
			`);
			expect(await cmd(s, s.member, "ip!test")).toMatch(
				/online and can reply/,
			);
		});

		it("a prefix set in General can contain spaces and is trimmed; old commands name it", async () => {
			const s = await play([
				...openGeneral,
				{ click: "Change" },
				{ submit: { "Prefix for text commands": "   hey bot  " } },
			]);
			expect(await cmd(s, s.member, "hey bot test")).toMatch(
				/online and can reply/,
			);
			expect(
				await cmd(s, s.owner, "hey bot set prefix"),
			).toMatchInlineSnapshot(
				`"\`hey bot set prefix\` has a new home. Open </settings:<id>>, then **General**."`,
			);
		}, 60_000);

		it("an empty prefix, with nothing typed to keep, changes nothing", async () => {
			const s = await play([
				...openGeneral,
				{ click: "Change" },
				{ submit: { "Prefix for text commands": "   " } },
			]);
			expect(lastMessage(s.session, "general", "owner"))
				.toMatchInlineSnapshot(`
				"inter·punct (only owner, owner used a component):
				  :warning: The prefix can't be empty."
			`);
			expect(await column(s.guild.id, "prefix")).toBe("ip!");
		}, 60_000);

		it("the mention prefix still works after changing it", async () => {
			const s = await play([
				...openGeneral,
				{ click: "Change" },
				{ submit: { "Prefix for text commands": "$" } },
			]);
			expect(
				await cmd(s, s.member, `<@!${t.discord.botUser.id}> test`),
			).toMatch(/online and can reply/);
			expect(await cmd(s, s.member, "$test")).toMatch(
				/online and can reply/,
			);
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
				`"\`ip!set managebotrole\` isn't a command anymore. There's no bot manager role. Changing inter·punct's settings needs the **Manage Server** permission, which a server admin gives to a role in Server Settings → Roles."`,
			);
			expect(await column(s.guild.id, "manage_bot_role")).toBeFalsy();
		});

		it("a member with a stored bot manager role is refused, and told why", async () => {
			const guild = t.discord.createGuild();
			const channel = guild.addChannel("general");
			const managers = guild.addRole("bot managers");
			const manager = guild.addUser("manager", [managers]);
			await t.bot.query(
				"insert into guilds (id, prefix, manage_bot_role) values (?, ?, ?)",
				[guild.id, "ip!", managers.id],
			);
			t.discord.deliverGuild(guild);
			const s = { channel };
			expect(await cmd(s, manager, "ip!settings")).toMatchInlineSnapshot(
				`"<:error:0> inter·punct's bot manager role was removed, so @bot managers no longer lets you use \`ip!settings\`. You need **Manage Server** now. A server admin gives permissions to roles in Server Settings → Roles."`,
			);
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
				  "\`ip!set showerrors\` has a new home. Open </settings:<id>>, then **General**.",
				  "\`ip!set show errors\` has a new home. Open </settings:<id>>, then **General**.",
				  "\`ip!set showunknowncommand\` has a new home. Open </settings:<id>>, then **General**.",
				  "\`ip!set show unknown command\` has a new home. Open </settings:<id>>, then **General**.",
				  "\`ip!settings unknownCommandMessages\` has a new home. Open </settings:<id>>, then **General**.",
				  "\`ip!settings commandFailureMessages\` has a new home. Open </settings:<id>>, then **General**.",
				]
			`);
			expect(await column(s.guild.id, "command_errors")).toBeFalsy();
			expect(await column(s.guild.id, "unknown_commands")).toBeFalsy();
		});

		// a member's missing permission and the owner's missing argument
		const memberError = "ip!purge 4";
		const ownerError = "ip!emoji";

		it("errors to everyone (the default)", async () => {
			const s = setup();
			expect(await cmd(s, s.member, memberError)).toMatch(/error/);
			expect(await cmd(s, s.owner, ownerError)).toMatch(/error/);
		});

		it("errors to nobody: command errors are not shown to anyone, only ❌ on the message", async () => {
			const s = await play([
				...openGeneral,
				{ select: ["never"], placeholder: "Errors" },
			]);
			expect(await column(s.guild.id, "command_errors")).toBe("never");
			expect(onlyCross(await callsFor(s, s.member, memberError))).toEqual(
				CROSS,
			);
			expect(onlyCross(await callsFor(s, s.owner, ownerError))).toEqual(
				CROSS,
			);
		}, 60_000);

		it("errors to admins: shown to people with Manage Server only", async () => {
			const s = await play([
				...openGeneral,
				{ select: ["admins"], placeholder: "Errors" },
			]);
			expect(await column(s.guild.id, "command_errors")).toBe("admins");
			expect(onlyCross(await callsFor(s, s.member, memberError))).toEqual(
				CROSS,
			);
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
				`"<:error:0> There's no command \`ip!nosuchcommand\`. To see the commands, use </help:<id>>."`,
			);
		}, 60_000);

		it("unknown commands starting with a non-letter are always ignored ($10)", async () => {
			const s = setup();
			expect(await callsFor(s, s.member, "ip!$10")).toEqual([]);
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
				  "\`set prefix\` has a new home. Open </settings:<id>>, then **General**.",
				  "\`prefix\` has a new home. Open </settings:<id>>, then **General**.",
				  "\`set managebotrole\` isn't a command anymore. There's no bot manager role. Changing inter·punct's settings needs the **Manage Server** permission, which a server admin gives to a role in Server Settings → Roles.",
				  "\`set showerrors\` has a new home. Open </settings:<id>>, then **General**.",
				  "\`set showunknowncommand\` has a new home. Open </settings:<id>>, then **General**.",
				  "\`fun\` has a new home. Open </settings:<id>>, then **General**.",
				  "\`autoban add\` has a new home. Autoban words are in one place now: </autoban:<id>> lists them, adds some and removes some.",
				  "\`autoban list\` has a new home. Autoban words are in one place now: </autoban:<id>> lists them, adds some and removes some.",
				  "\`autoban clear\` has a new home. Autoban words are in one place now: </autoban:<id>> lists them, adds some and removes some.",
				  "<:error:0> You can only use \`ip!settings\` in a server, not in DMs.",
				  "<:error:0> You can only use \`ip!autoban\` in a server, not in DMs.",
				]
			`);
		});
	});

	describe("the first page", () => {
		it("each area's line says where it stands on the server", async () => {
			const guild = t.discord.createGuild();
			const general = guild.addChannel("general");
			const rules = guild.addChannel("rules");
			await t.bot.query(
				`insert into guilds (id, prefix, autoban, pinbottom, speedrun_game, speedrun_category, member_messages)
				values (?, 'ip!', ?, ?, 'game-celeste', 'cat-any', ?)`,
				[
					guild.id,
					JSON.stringify(["twitch.tv", "free nitro"]),
					JSON.stringify({ [rules.id]: { message: "Be nice" } }),
					JSON.stringify({
						welcome: {
							message: "Welcome {Mention}",
							channel: general.id,
						},
					}),
				],
			);
			t.discord.deliverGuild(guild);
			const page = await cmd(
				{ channel: general },
				guild.owner,
				"ip!settings",
			);
			expect(page.split("\n").slice(0, 20)).toMatchInlineSnapshot(`
				[
				  "## inter·punct settings",
				  "-# For test guild. Each one's own command opens it too, like </quickrank:<id>>.",
				  "👋 **Welcome and goodbye**",
				  "-# Welcome: <#<channel:general>> · Goodbye: not set up",
				  "🎫 **Tickets**",
				  "-# Off",
				  "⭐ **Quickrank**",
				  "-# No ranks yet.",
				  "🗑️ **Autodelete**",
				  "-# No rules yet.",
				  "📌 **Pinned at the bottom**",
				  "-# In 1 channel",
				  "🚫 **Autoban**",
				  "-# 2 words",
				  "💬 **Saved replies**",
				  "-# None yet.",
				  "🏁 **Speedrun**",
				  "-# On",
				  "⚙️ **General**",
				  "-# Prefix \`ip!\` · fun on",
				]
			`);
		});

		it("areas that need fixing are listed first, in their own card; Role buttons is a button", async () => {
			const guild = t.discord.createGuild();
			const general = guild.addChannel("general");
			// inter·punct can't send messages here: the pinned message isn't posted
			const locked = guild.addChannel("locked", {
				overwrites: [
					{
						id: t.discord.botUser.id,
						type: 1,
						allow: 0n,
						deny: Perm.SendMessages,
					},
				],
			});
			await t.bot.query(
				"insert into guilds (id, prefix, pinbottom) values (?, 'ip!', ?)",
				[
					guild.id,
					JSON.stringify({ [locked.id]: { message: "Be nice" } }),
				],
			);
			t.discord.deliverGuild(guild);
			const page = await cmd(
				{ channel: general },
				guild.owner,
				"ip!settings",
			);
			const lines = page.split("\n");
			expect(lines.slice(2, 5)).toEqual([
				"**Needs fixing**",
				"📌 **Pinned at the bottom**",
				"-# In 1 channel · ⚠️ not posted",
			]);
			expect(page).not.toContain("Post a message with buttons");
			expect(page.match(/Pinned at the bottom/g)).toHaveLength(1);
		});

		it("an area the member may not open says what they'd need", async () => {
			const session = await playSettings(
				t.discord,
				{
					roles: [{ name: "Managers", permissions: ["ManageGuild"] }],
					channels: [{ name: "general" }],
					users: [
						{ name: "owner", owner: true },
						{ name: "manager", roles: ["Managers"] },
					],
				},
				[
					{ as: "manager", in: "general", slash: "settings" },
					// Autoban, the sixth area
					{ click: 6, on: { contains: "inter·punct settings" } },
				],
			);
			expect(
				session.transcript("general", "manager").split("\n").at(-1),
			).toMatchInlineSnapshot(
				`"  :warning: You need the **Ban Members** permission to open Autoban."`,
			);
		});
	});

	describe("fun on and off", () => {
		it("`fun` says it's in /settings → General, and changes nothing", async () => {
			const s = setup();
			expect(
				await cmd(s, s.owner, "ip!fun disable"),
			).toMatchInlineSnapshot(
				`"\`ip!fun\` has a new home. Open </settings:<id>>, then **General**."`,
			);
			expect(await column(s.guild.id, "fun_enabled")).toBeFalsy();
		});
	});
});
