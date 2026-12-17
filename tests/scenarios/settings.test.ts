import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { replyTo } from "../harness/conversation";
import type { FakeChannel, FakeUser } from "../../sim/fake-discord";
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
				  "<@<user:owner>>, \`ip!set prefix\` has a new home. Open </settings:<id>>, then **General**.",
				  "<@<user:owner>>, \`ip!set prefix\` has a new home. Open </settings:<id>>, then **General**.",
				  "<@<user:owner>>, \`ip!prefix\` has a new home. Open </settings:<id>>, then **General**.",
				  "<@<user:owner>>, \`ip!prefix\` has a new home. Open </settings:<id>>, then **General**.",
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
				`"<@<user:owner>>, \`hey bot set prefix\` has a new home. Open </settings:<id>>, then **General**."`,
			);
		}, 60_000);

		it("Keep editing on an empty prefix whose draft is gone asks to open the form again", async () => {
			const s = await play([
				...openGeneral,
				{ click: "Change" },
				{ submit: { "Prefix for text commands": "   " } },
			]);
			expect(lastMessage(s.session, "general", "owner"))
				.toMatchInlineSnapshot(`
				"inter·punct (only owner, owner used a component):
				  :warning: The prefix can't be empty.
				  [Keep editing]"
			`);
			// nobody pressed it for 90 days: retention deleted the draft
			await t.bot.query("delete from elements where kind = 'DRAFT'");
			const pressed = await s.session.run({ click: "Keep editing" });
			expect(pressed.ok).toBe(true);
			expect(lastMessage(s.session, "general", "owner"))
				.toMatchInlineSnapshot(`
				"inter·punct (only owner, owner used a component):
				  :error: This form is out of date. Press the button on the message again to open a new one."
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
				`"<@<user:member>>, \`ip!set managebotrole\` isn't a command anymore. There's no bot manager role: changing my settings needs the **Manage Server** permission, which a server admin gives to a role in Server Settings → Roles."`,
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
				`"<@<user:manager>>, <:error:0> You need the **Manage Server** permission to use </settings:<id>>. The @bot managers role doesn't count anymore, because I no longer have a bot manager role. A server admin can give Manage Server to a role in Server Settings → Roles."`,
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
				  "<@<user:owner>>, \`ip!set showerrors\` has a new home. Open </settings:<id>>, then **General**.",
				  "<@<user:owner>>, \`ip!set show errors\` has a new home. Open </settings:<id>>, then **General**.",
				  "<@<user:owner>>, \`ip!set showunknowncommand\` has a new home. Open </settings:<id>>, then **General**.",
				  "<@<user:owner>>, \`ip!set show unknown command\` has a new home. Open </settings:<id>>, then **General**.",
				  "<@<user:owner>>, \`ip!settings unknownCommandMessages\` has a new home. Open </settings:<id>>, then **General**.",
				  "<@<user:owner>>, \`ip!settings commandFailureMessages\` has a new home. Open </settings:<id>>, then **General**.",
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
				`"<@<user:owner>>, <:error:0> I don't know the command \`ip!nosuchcommand\`. To see the commands, use </help:<id>>."`,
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
				  "<@<user:member>>, \`set prefix\` has a new home. Open </settings:<id>>, then **General**.",
				  "<@<user:member>>, \`prefix\` has a new home. Open </settings:<id>>, then **General**.",
				  "<@<user:member>>, \`set managebotrole\` isn't a command anymore. There's no bot manager role: changing my settings needs the **Manage Server** permission, which a server admin gives to a role in Server Settings → Roles.",
				  "<@<user:member>>, \`set showerrors\` has a new home. Open </settings:<id>>, then **General**.",
				  "<@<user:member>>, \`set showunknowncommand\` has a new home. Open </settings:<id>>, then **General**.",
				  "<@<user:member>>, \`fun\` has a new home. Open </settings:<id>>, then **General**.",
				  "<@<user:member>>, \`autoban add\` has a new home. Autoban words are in one place now: </autoban:<id>> lists them, adds some and removes some.",
				  "<@<user:member>>, \`autoban list\` has a new home. Autoban words are in one place now: </autoban:<id>> lists them, adds some and removes some.",
				  "<@<user:member>>, \`autoban clear\` has a new home. Autoban words are in one place now: </autoban:<id>> lists them, adds some and removes some.",
				  "<@<user:member>>, <:error:0> You can only use </settings:<id>> in a server, not in DMs.",
				  "<@<user:member>>, <:error:0> You can only use </autoban:<id>> in a server, not in DMs.",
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
			expect(page.split("\n").slice(1, 21)).toMatchInlineSnapshot(`
				[
				  "-# For test guild. Each one's own command opens it too, like </quickrank:<id>>.",
				  "👋 **Welcome and goodbye**",
				  "-# Welcome: <#<channel:general>> · Goodbye: off",
				  "🎫 **Tickets**",
				  "-# Off",
				  "⭐ **Ranks**",
				  "-# No ranks yet.",
				  "🗑️ **Autodelete**",
				  "-# No rules yet.",
				  "📌 **Kept at the bottom**",
				  "-# In 1 channel",
				  "🚫 **Autoban**",
				  "-# 2 words",
				  "💬 **Saved replies**",
				  "-# None yet.",
				  "🔘 **Role buttons**",
				  "-# Post a message with buttons members press to get roles. To change one: Apps → interpunct → Edit buttons on it.",
				  "🏁 **Speedrun**",
				  "-# On",
				  "⚙️ **General**",
				]
			`);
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
				`"<@<user:owner>>, \`ip!fun\` has a new home. Open </settings:<id>>, then **General**."`,
			);
			expect(await column(s.guild.id, "fun_enabled")).toBeFalsy();
		});
	});
});
