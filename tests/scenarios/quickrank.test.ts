import { describe, expect, it } from "vitest";
import { dbJson, useBot } from "../harness/bot";
import { buttonsOf, textOf } from "../harness/layout";
import { quickrankSettings, type Ranks } from "../harness/quickrank";
import { Panel } from "../harness/panels";
import {
	ALL_PERMISSIONS,
	Perm,
	type FakeGuild,
	type FakeMessage,
	type FakeRole,
	type FakeUser,
} from "../harness/fake-discord";
import { sleep } from "../../src/lib/sleep";
import { ROUTES } from "../harness/route-names";

describe("quickrank / rank", () => {
	const t = useBot();

	/**
	 * Guild with: #general, a "member" to be ranked, ranked roles sub-10/15/20
	 * placed BELOW the bot's role (bot role moved to the top) unless botOnTop=false.
	 */
	function setup(opts: { botOnTop?: boolean } = {}) {
		const guild = t.discord.createGuild();
		const channel = guild.addChannel("general");
		const member = t.discord.createUser("member");
		guild.addMember(member);
		const sub20 = guild.addRole("SUB-20");
		const sub15 = guild.addRole("SUB-15");
		const sub10 = guild.addRole("SUB-10");
		const botRole = guild.botRole;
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

	/**
	 * Delivers the server to the bot, with `ranks` set up as the /quickrank panel stores
	 * them (quickrank-slash.test.ts sets them up through the panel) and `ticket` settings.
	 */
	async function deliver(
		s: S,
		ranks?: Ranks,
		ticket?: object,
	): Promise<void> {
		if (ranks || ticket)
			await t.bot.query(
				"insert into guilds (id, prefix, quickrank, ticket) values (?, ?, ?, ?)",
				[
					s.guild.id,
					"ip!",
					ranks ? JSON.stringify(quickrankSettings(ranks)) : null,
					ticket ? JSON.stringify(ticket) : null,
				],
			);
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

	it("the old setup commands say ranks are set up in /quickrank now", async () => {
		const s = setup();
		await deliver(s);
		const replies: string[] = [];
		for (const c of [
			`quickrank add named sub-10 <@&${s.sub10.id}>`,
			`quickrank add reaction <:sub10:1> <@&${s.sub10.id}>`,
			`quickrank add time <10m <@&${s.sub10.id}>`,
			`quickrank add provides <@&${s.sub10.id}> -> <@&${s.sub15.id}>`,
			`quickrank set role <@&${s.sub10.id}>`,
			`quickrank remove role <@&${s.sub10.id}>`,
			"quickrank list",
		])
			replies.push(
				c.split(" <")[0]!.replace(" sub-10", "") +
					" → " +
					(await cmd(s, s.member, "ip!" + c)),
			);
		expect(replies).toMatchInlineSnapshot(`
			[
			  "quickrank add named → <@<user:member>>, \`ip!quickrank add named\` has a new home. Ranks are set up in one place now: </quickrank:<id>>, then **Add a rank**, or **Edit** on a rank to change its names, emoji, time or what it also gives. Who may give ranks is on the panel too.",
			  "quickrank add reaction → <@<user:member>>, \`ip!quickrank add reaction\` has a new home. Ranks are set up in one place now: </quickrank:<id>>, then **Add a rank**, or **Edit** on a rank to change its names, emoji, time or what it also gives. Who may give ranks is on the panel too.",
			  "quickrank add time → <@<user:member>>, \`ip!quickrank add time\` has a new home. Ranks are set up in one place now: </quickrank:<id>>, then **Add a rank**, or **Edit** on a rank to change its names, emoji, time or what it also gives. Who may give ranks is on the panel too.",
			  "quickrank add provides → <@<user:member>>, \`ip!quickrank add provides\` has a new home. Ranks are set up in one place now: </quickrank:<id>>, then **Add a rank**, or **Edit** on a rank to change its names, emoji, time or what it also gives. Who may give ranks is on the panel too.",
			  "quickrank set role → <@<user:member>>, \`ip!quickrank set role\` has a new home. Ranks are set up in one place now: </quickrank:<id>>, then **Add a rank**, or **Edit** on a rank to change its names, emoji, time or what it also gives. Who may give ranks is on the panel too.",
			  "quickrank remove role → <@<user:member>>, \`ip!quickrank remove role\` has a new home. Ranks are set up in one place now: </quickrank:<id>>, then **Add a rank**, or **Edit** on a rank to change its names, emoji, time or what it also gives. Who may give ranks is on the panel too.",
			  "quickrank list → <@<user:member>>, \`ip!quickrank list\` has a new home. Ranks are set up in one place now: </quickrank:<id>>, then **Add a rank**, or **Edit** on a rank to change its names, emoji, time or what it also gives. Who may give ranks is on the panel too.",
			]
		`);
		// nothing was stored
		const rows = await t.bot.query<{ quickrank: unknown }>(
			"select quickrank from guilds where id = ?",
			[s.guild.id],
		);
		expect(rows[0]?.quickrank ?? null).toBeNull();
	});

	it("rank by name gives the role and announces it", async () => {
		const s = setup();
		await deliver(s, { named: [["gold pot", s.sub10]] });
		const start = t.discord.mark();
		expect(
			await cmd(s, s.owner, `ip!rank <@${s.member.id}> gold pot`),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>, <@<user:member>>, You were given the role <@&<role:SUB-10>> by <@<user:owner>>"`,
		);
		const put = t.discord.callsSince(
			start,
			(c) => c.route === ROUTES.putRole,
		);
		expect(put).toHaveLength(1);
		expect(put[0]!.params.user).toBe(s.member.id);
		expect(
			t.discord.redact(
				JSON.stringify({
					role: put[0]!.params.role,
					reason: put[0]!.auditLogReason,
				}),
			),
		).toMatchInlineSnapshot(
			`"{"role":"<role:SUB-10>","reason":"Given by owner (<user:owner>)"}"`,
		);
		expect(rolesOf(s.guild, s.member)).toEqual(["SUB-10"]);
	});

	it("rank follows provides chains", async () => {
		const s = setup();
		await deliver(s, {
			named: [["sub-10", s.sub10]],
			provides: [
				[s.sub10, s.sub15],
				[s.sub15, s.sub20],
			],
		});
		expect(
			await cmd(s, s.owner, `ip!rank <@${s.member.id}> sub-10`),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>, <@<user:member>>, You were given the roles <@&<role:SUB-10>>, <@&<role:SUB-15>>, and <@&<role:SUB-20>> by <@<user:owner>>"`,
		);
		expect(rolesOf(s.guild, s.member)).toEqual([
			"SUB-10",
			"SUB-15",
			"SUB-20",
		]);
	});

	it("KNOWN BUG: a rank whose second role fails is left half given", async () => {
		t.bot.allowErrorLogs();
		const s = setup();
		await deliver(s, {
			named: [["sub-10", s.sub10]],
			provides: [[s.sub10, s.sub15]],
		});
		// Discord has SUB-15 above the bot; the bot's cache hasn't heard, so its checks pass
		s.sub15.position = 200;
		const start = t.discord.mark();
		const answer = await cmd(
			s,
			s.owner,
			`ip!rank <@${s.member.id}> sub-10`,
		);
		expect(
			answer.replace(/`[a-z0-9]{1,10}`/g, "`<code>`"),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>, <:error:0> Discord refused me a permission I needed for that. Check my role's permissions in this channel and the channel's own permissions, then try again. If it happens again, tell the support server this code: \`<code>\`. [Support server](<https://interpunct.info/support>)"`,
		);
		expect(
			t.discord
				.callsSince(start, (c) => c.route === ROUTES.putRole)
				.map((c) => t.discord.redact(c.params.role)),
		).toEqual(["<role:SUB-10>", "<role:SUB-15>"]);
		// the first role stays; nothing says so
		expect(rolesOf(s.guild, s.member)).toEqual(["SUB-10"]);
	});

	it("rank by time: sub-N gives every '<' time role at or above N", async () => {
		const s = setup();
		await deliver(s, {
			times: [
				[10, s.sub10],
				[15, s.sub15],
				[20, s.sub20],
			],
		});
		await cmd(s, s.owner, `ip!rank <@${s.member.id}> sub-12`);
		expect(rolesOf(s.guild, s.member)).toEqual(["SUB-15", "SUB-20"]);
	});

	it("rank when the member already has the role", async () => {
		const s = setup();
		s.guild.members.get(s.member.id)!.roles.push(s.sub10.id);
		await deliver(s, { named: [["sub-10", s.sub10]] });
		expect(
			await cmd(s, s.owner, `ip!rank <@${s.member.id}> sub-10`),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>, No roles were given. member already has @SUB-10"`,
		);
	});

	it("rank with an unknown name", async () => {
		const s = setup();
		await deliver(s, { named: [["sub-10", s.sub10]] });
		expect(await cmd(s, s.owner, `ip!rank <@${s.member.id}> nonsense`))
			.toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:0> I don\\'t know that rank. See the rank names in \`ip!quickrank\`.

				More info\\: - Quickrank: \`ip!help quickrank\` — Let moderators give ranks from a member\\'s message, by name or by a reaction.

				> More Info: <https://interpunct.info/errors/quickrank/invalid-role>"
			`);
	});

	it("rank refused for someone without Manage Roles", async () => {
		const s = setup();
		const other = t.discord.createUser("other");
		s.guild.addMember(other);
		await deliver(s, { named: [["sub-10", s.sub10]] });
		const start = t.discord.mark();
		expect(await cmd(s, s.member, `ip!rank <@${other.id}> sub-10`))
			.toMatchInlineSnapshot(`
				"<@<user:member>>, <:error:0> You need the Manage Roles permission to use this command.

				More info\\: - Permissions: \`ip!help /errors/perm\` — Fixing missing permissions and role order

				> More Info: <https://interpunct.info/errors/perm/manage-roles>"
			`);
		expect(
			t.discord.callsSince(start, (c) => c.route === ROUTES.putRole),
		).toEqual([]);
	});

	it("rank refused when the ranker's highest role is below the role", async () => {
		const s = setup();
		const mod = t.discord.createUser("mod");
		const modRole = s.guild.addRole("mod", Perm.ManageRoles);
		modRole.position = 1; // below the SUB roles
		s.guild.addMember(mod, [modRole]);
		await deliver(s, { named: [["sub-10", s.sub10]] });
		expect(await cmd(s, mod, `ip!rank <@${s.member.id}> sub-10`))
			.toMatchInlineSnapshot(`
				"<@<user:mod>>, <:error:0> You can\\'t give that role\\: it isn\\'t below your highest role.

				More info\\: - Permissions: \`ip!help /errors/perm\` — Fixing missing permissions and role order

				> More Info: <https://interpunct.info/errors/theirperms/manage-roles/not-high-enough>"
			`);
		expect(rolesOf(s.guild, s.member)).toEqual([]);
	});

	it("rank gives a rank whose provided role the member has already, even if the ranker can't give that one", async () => {
		const s = setup();
		const mod = t.discord.createUser("mod");
		const modRole = s.guild.addRole("mod", Perm.ManageRoles);
		modRole.position = 50;
		s.sub20.position = 60; // above the mod's highest role
		s.guild.addMember(mod, [modRole]);
		s.guild.members.get(s.member.id)!.roles.push(s.sub20.id);
		await deliver(s, {
			named: [["sub-10", s.sub10]],
			provides: [[s.sub10, s.sub20]],
		});
		// like reaction ranking, Give a rank and the ticket's rank menu: a role the member
		// has is skipped, so the ranker's rights over it don't matter
		expect(
			await cmd(s, mod, `ip!rank <@${s.member.id}> sub-10`),
		).toMatchInlineSnapshot(
			`"<@<user:mod>>, <@<user:member>>, You were given the role <@&<role:SUB-10>> by <@<user:mod>>"`,
		);
		expect(rolesOf(s.guild, s.member)).toEqual(["SUB-10", "SUB-20"]);
	});

	it("an Administrator can't rank a role above their highest role", async () => {
		const s = setup();
		const admin = t.discord.createUser("admin");
		const admins = s.guild.addRole("admins", Perm.Administrator);
		admins.position = 1; // below the SUB roles
		s.guild.addMember(admin, [admins]);
		await deliver(s, { named: [["sub-10", s.sub10]] });
		expect(await cmd(s, admin, `ip!rank <@${s.member.id}> sub-10`))
			.toMatchInlineSnapshot(`
			"<@<user:admin>>, <:error:0> You can\\'t give that role\\: it isn\\'t below your highest role.

			More info\\: - Permissions: \`ip!help /errors/perm\` — Fixing missing permissions and role order

			> More Info: <https://interpunct.info/errors/theirperms/manage-roles/not-high-enough>"
		`);
		expect(rolesOf(s.guild, s.member)).toEqual([]);
	});

	it("the quickrank manager role can rank without Manage Roles", async () => {
		const s = setup();
		const verifier = t.discord.createUser("verifier");
		const verifiers = s.guild.addRole("verifiers");
		s.guild.addMember(verifier, [verifiers]);
		await deliver(s, {
			named: [["sub-10", s.sub10]],
			managerRole: verifiers,
		});
		expect(
			await cmd(s, verifier, `ip!rank <@${s.member.id}> sub-10`),
		).toMatchInlineSnapshot(
			`"<@<user:verifier>>, <@<user:member>>, You were given the role <@&<role:SUB-10>> by <@<user:verifier>>"`,
		);
		expect(rolesOf(s.guild, s.member)).toEqual(["SUB-10"]);
	});

	it("rank refused for a role above the bot's highest role", async () => {
		const s = setup({ botOnTop: false });
		await deliver(s, { named: [["sub-10", s.sub10]] });
		expect(await cmd(s, s.owner, `ip!rank <@${s.member.id}> sub-10`))
			.toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:0> I can\\'t give that role\\: it isn\\'t below my highest role.

				More info\\: - Permissions: \`ip!help /errors/perm\` — Fixing missing permissions and role order

				> More Info: <https://interpunct.info/errors/ourperms/manage-roles/not-high-enough>"
			`);
		expect(rolesOf(s.guild, s.member)).toEqual([]);
	});

	it("rank refused if the bot's role was moved below the ranked role later", async () => {
		const s = setup();
		await deliver(s, { named: [["sub-10", s.sub10]] });
		s.guild.updateRole(s.botRole, { position: 1 });
		expect(await cmd(s, s.owner, `ip!rank <@${s.member.id}> sub-10`))
			.toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:0> I can\\'t give that role\\: it isn\\'t below my highest role.

				More info\\: - Permissions: \`ip!help /errors/perm\` — Fixing missing permissions and role order

				> More Info: <https://interpunct.info/errors/ourperms/manage-roles/not-high-enough>"
			`);
		expect(rolesOf(s.guild, s.member)).toEqual([]);
	});

	/** The owner opens Apps → interpunct on the member's message: the menu. */
	async function messageMenu(s: S) {
		const target = t.discord.userSends(s.channel, s.member, "run 9:41");
		const ix = t.discord.messageCommand(target, s.owner, "interpunct");
		const menu = await t.discord.waitForInteractionResponse(ix);
		return { ix, menu };
	}
	/** The menu's buttons: label and emoji name. */
	const menuButtons = (menu: any) =>
		buttonsOf(menu.data).map((b) => [b.label, b.emoji?.name]);

	it("Apps → interpunct, when Discord fails to load a rank's emoji: an error on my side", async () => {
		t.bot.allowErrorLogs(); // the failure is reported
		const s = setup();
		const emoji = t.discord.addEmoji(s.guild, "sub10");
		await deliver(s, { emojis: [[emoji, s.sub10]] });
		t.discord.refuseRoutes.set(ROUTES.getEmoji, 1);
		const { menu } = await messageMenu(s);
		expect(textOf(menu.data)).toMatch(
			/^<:error:0> Something went wrong on my side/,
		);
	});

	it("an animated rank emoji stays animated (Apps → interpunct, the panel)", async () => {
		const s = setup();
		const emoji = t.discord.addEmoji(s.guild, "dance", { animated: true });
		await deliver(s, { emojis: [[emoji, s.sub10]] });
		const { menu } = await messageMenu(s);
		const button = (menu.data.components as any[])
			.flatMap((r) => r.components)
			.find((b) => b.label === "Give SUB-10");
		expect(button.emoji).toMatchObject({ id: emoji.id, name: "dance" });
		expect(button.emoji.animated).toBe(true);
		const panel = await Panel.open(
			t.discord,
			s.channel,
			s.owner,
			"ip!quickrank",
		);
		expect(panel.text).toContain(`<a:dance:${emoji.id}>`);
	});

	it("Add many ranks: a role with no letters or digits takes no emoji", async () => {
		const s = setup();
		const star = s.guild.addRole("⭐");
		t.discord.addEmoji(s.guild, "__");
		await deliver(s);
		const panel = await Panel.open(
			t.discord,
			s.channel,
			s.owner,
			"ip!quickrank",
		);
		await panel.choose("Choose roles", [star.id]);
		const [row] = await t.bot.query<{ quickrank: string }>(
			"select quickrank from guilds where id = ?",
			[s.guild.id],
		);
		// it's a rank by its name alone
		expect(
			dbJson<{ byEmoji: Record<string, string> }>(row!.quickrank).byEmoji,
		).toEqual({});
	});

	it("Apps → interpunct, a rank whose emoji was deleted since: its button without it", async () => {
		const s = setup();
		const emoji = t.discord.addEmoji(s.guild, "sub10");
		await deliver(s, { emojis: [[emoji, s.sub10]] });
		// deleted, and the gateway hasn't said so yet
		s.guild.emojis = [];
		const { menu } = await messageMenu(s);
		expect(menuButtons(menu)).toContainEqual(["Give SUB-10", undefined]);
	});

	it("the /quickrank panel, when Discord fails to load an emoji: an error on my side", async () => {
		t.bot.allowErrorLogs(); // the failure is reported
		const s = setup();
		const emoji = t.discord.addEmoji(s.guild, "sub10");
		await deliver(s, { emojis: [[emoji, s.sub10]] });
		t.discord.refuseRoutes.set(ROUTES.getEmoji, 1);
		const panel = await Panel.open(
			t.discord,
			s.channel,
			s.owner,
			"ip!quickrank",
		);
		expect(panel.message.content).toMatch(
			/^<@\d+>, <:error:0> Something went wrong on my side/,
		);
	});

	it("Undo, when Discord fails to edit the announcement: the roles are taken back, and an error on my side", async () => {
		t.bot.allowErrorLogs(); // the failure is reported
		const s = setup();
		await deliver(s, { bare: [s.sub10] });
		const { ix } = await messageMenu(s);
		const menu = new Panel(t.discord, t.discord.replyMessage(ix), s.owner);
		const press = t.discord.clickButton(
			menu.message,
			s.owner,
			menu.button("Give SUB-10")!.custom_id!,
		);
		await t.discord.waitForInteractionResponse(press);
		const given = new Panel(
			t.discord,
			t.discord.replyMessage(press),
			s.owner,
		);
		expect(rolesOf(s.guild, s.member)).toEqual(["SUB-10"]);
		t.discord.refuseRoutes.set(ROUTES.editMessage, 1);
		const start = t.discord.mark();
		const undone = await given.press("Undo");
		expect(rolesOf(s.guild, s.member)).toEqual([]);
		// the announcement's edit was refused
		expect(
			t.discord
				.callsSince(start, (c) => c.route === ROUTES.editMessage)
				.map((c) => c.status),
		).toEqual([400]);
		expect(undone.map((r) => [r.type, textOf(r.data)])).toEqual([
			[
				4,
				expect.stringMatching(
					/^<:error:0> Something went wrong on my side/,
				),
			],
		]);
	});

	it("Undo, after the announcement was deleted: the roles are taken back", async () => {
		const s = setup();
		await deliver(s, { bare: [s.sub10] });
		const { ix } = await messageMenu(s);
		const menu = new Panel(t.discord, t.discord.replyMessage(ix), s.owner);
		const press = t.discord.clickButton(
			menu.message,
			s.owner,
			menu.button("Give SUB-10")!.custom_id!,
		);
		await t.discord.waitForInteractionResponse(press);
		const given = new Panel(
			t.discord,
			t.discord.replyMessage(press),
			s.owner,
		);
		const announcement = t.discord
			.botMessagesIn(s.channel)
			.find((m) => m.content.includes("for this"))!;
		t.discord.userDeletes(announcement);
		const start = t.discord.mark();
		const undone = await given.press("Undo");
		expect(rolesOf(s.guild, s.member)).toEqual([]);
		expect(
			t.discord
				.callsSince(start, (c) => c.route === ROUTES.editMessage)
				.map((c) => [c.params.message, c.status]),
		).toEqual([[announcement.id, 404]]);
		expect(
			undone.map((r) => [r.type, t.discord.redact(textOf(r.data))]),
		).toEqual([[7, "Took <@&<role:SUB-10>> back from <@<user:member>>."]]);
	});

	it("Give a rank, Type their time: the timed rank the time is under, or why none", async () => {
		const s = setup();
		await deliver(s, {
			times: [
				[10, s.sub10],
				[15, s.sub15],
				[20, s.sub20],
			],
		});
		const { ix, menu } = await messageMenu(s);
		expect(menuButtons(menu)).toContainEqual(["Give a rank", undefined]);
		const menuPanel = new Panel(
			t.discord,
			t.discord.replyMessage(ix),
			s.owner,
		);
		const press = t.discord.clickButton(
			menuPanel.message,
			s.owner,
			menuPanel.button("Give a rank")!.custom_id!,
		);
		await t.discord.waitForInteractionResponse(press);
		const give = new Panel(
			t.discord,
			t.discord.replyMessage(press),
			s.owner,
		);
		const typed = async (time: string) => {
			await give.press("Type their time");
			return (await give.submit({ Time: time })).map((r) =>
				t.discord.redact(textOf(r.data)),
			);
		};
		expect(await typed("soon")).toEqual([
			"<:warning:0> I can't read `soon` as a time: try something like `9:41` or `12m 5s`.",
		]);
		expect(await typed("25:00")).toEqual([
			"<:warning:0> No timed rank is for a time of `25:00`.",
		]);
		// under 15 minutes, the smallest time it is under
		expect(await typed("12:30")).toEqual([
			"Gave <@<user:member>> <@&<role:SUB-15>>.\n-# I posted it under their message.",
		]);
		expect(rolesOf(s.guild, s.member)).toEqual(["SUB-15"]);
	});

	it("Give a rank where I can't post: the role is given, the panel says so and Undo works", async () => {
		const s = setup();
		await deliver(s, { times: [[15, s.sub15]] });
		const { ix } = await messageMenu(s);
		const menuPanel = new Panel(
			t.discord,
			t.discord.replyMessage(ix),
			s.owner,
		);
		const press = t.discord.clickButton(
			menuPanel.message,
			s.owner,
			menuPanel.button("Give a rank")!.custom_id!,
		);
		await t.discord.waitForInteractionResponse(press);
		const give = new Panel(
			t.discord,
			t.discord.replyMessage(press),
			s.owner,
		);
		// Discord refuses the bot's messages in the channel before the bot hears of the
		// change (no CHANNEL_UPDATE yet)
		s.channel.permission_overwrites = [
			{
				id: t.discord.botUser.id,
				type: 1,
				allow: 0n,
				deny: Perm.SendMessages,
			},
		];
		await give.press("Type their time");
		const answer = (await give.submit({ Time: "12:30" })).map((r) =>
			t.discord.redact(textOf(r.data)),
		);
		expect(answer).toEqual([
			"Gave <@<user:member>> <@&<role:SUB-15>>.\n-# Discord didn't let me post it in that channel.",
		]);
		expect(rolesOf(s.guild, s.member)).toEqual(["SUB-15"]);
		// Undo still takes the role back
		await give.press("Undo");
		expect(rolesOf(s.guild, s.member)).toEqual([]);
	});

	it("Give a rank with more than 25 ranks: a select per 25, every rank offered", async () => {
		const s = setup();
		const many = Array.from({ length: 30 }, (_, i) =>
			s.guild.addRole(`R${i + 1}`),
		);
		await deliver(s, { bare: many });
		const { ix } = await messageMenu(s);
		const menuPanel = new Panel(
			t.discord,
			t.discord.replyMessage(ix),
			s.owner,
		);
		const press = t.discord.clickButton(
			menuPanel.message,
			s.owner,
			menuPanel.button("Give a rank")!.custom_id!,
		);
		const panel = await t.discord.waitForInteractionResponse(press);
		const selects = buttonsOf(panel.data).filter((c) => c.options);
		expect(selects.map((c) => [c.placeholder, c.options.length])).toEqual([
			["Choose a rank (1 to 25)", 25],
			["Choose a rank (26 to 30)", 5],
		]);
		const give = new Panel(
			t.discord,
			t.discord.replyMessage(press),
			s.owner,
		);
		const last = selects[1].options[4].label;
		await give.choose("Choose a rank (26 to 30)", [last]);
		expect(rolesOf(s.guild, s.member)).toEqual([last]);
	});

	it("reaction ranking: react with the rank emoji, then ✅, gives the role", async () => {
		const s = setup();
		const emoji = t.discord.addEmoji(s.guild, "sub10");
		await deliver(s, { emojis: [[emoji, s.sub10]] });

		const target = t.discord.userSends(s.channel, s.member, "my run: 9:58");
		let start = t.discord.mark();
		t.discord.userReacts(target, s.owner, emoji);
		// the bot adds ✅ for the ranker to confirm
		const check = await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.putMyReaction &&
				c.params.message === target.id,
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
		const put = t.discord.callsSince(
			start,
			(c) => c.route === ROUTES.putRole,
		);
		expect(
			t.discord.redact(
				JSON.stringify({
					role: put[0]!.params.role,
					reason: put[0]!.auditLogReason,
				}),
			),
		).toMatchInlineSnapshot(
			`"{"role":"<role:SUB-10>","reason":"Given by owner (<user:owner>)"}"`,
		);
		expect(rolesOf(s.guild, s.member)).toEqual(["SUB-10"]);
	});

	it("reaction ranking ignores people who can't manage roles", async () => {
		const s = setup();
		const other = t.discord.createUser("other");
		s.guild.addMember(other);
		const emoji = t.discord.addEmoji(s.guild, "sub10");
		await deliver(s, { emojis: [[emoji, s.sub10]] });
		const target = t.discord.userSends(s.channel, s.member, "my run");
		const start = t.discord.mark();
		t.discord.userReacts(target, other, emoji);
		// marker: something the bot does answer, then check nothing else happened
		t.discord.userSends(s.channel, s.member, "ip!test");
		await t.discord.waitForBotMessage(s.channel, { after: start });
		// the reactions are handled too
		await t.discord.eventsHandled();
		expect(
			t.discord
				.callsSince(start, (c) => c.method !== "GET")
				.map((c) => c.route),
		).toEqual(["POST /channels/:channel/messages"]);
	});

	describe("argument errors", () => {
		it("rank: a bad sub time, no matching time, no names, nobody", async () => {
			const s = setup();
			await deliver(s, { times: [[10, s.sub10]] });
			expect(await cmd(s, s.owner, `ip!rank <@${s.member.id}> subway`))
				.toMatchInlineSnapshot(`
					"<@<user:owner>>, <:error:0> I need a number of minutes after sub, like sub-10.

					More info\\: - Quickrank: \`ip!help quickrank\` — Let moderators give ranks from a member\\'s message, by name or by a reaction.

					> More Info: <https://interpunct.info/errors/quickrank/invalid-sub-time>"
				`);
			expect(
				await cmd(s, s.owner, `ip!rank <@${s.member.id}> sub-30`),
			).toMatchInlineSnapshot(
				`"<@<user:owner>>, <:error:0> Usage: \`ip!rank <member> <ranks>\` (<https://interpunct.info/help/quickrank/rank>)"`,
			);
			expect(
				await cmd(s, s.owner, `ip!rank <@${s.member.id}>`),
			).toMatchInlineSnapshot(
				`"<@<user:owner>>, <:error:0> Usage: \`ip!rank <member> <ranks>\` (<https://interpunct.info/help/quickrank/rank>)"`,
			);
			expect(await cmd(s, s.owner, "ip!rank nobody sub-5"))
				.toMatchInlineSnapshot(`
					"<@<user:owner>>, <:error:0> I need a user here. Type @ and pick them, or use their user ID.
					Usage: \`ip!rank <member> <ranks>\`
					For example: \`ip!rank @member gold pot\`
					[Help: rank](<https://interpunct.info/help/quickrank/rank>)"
				`);
		});

		it("rank sub--5: not a number of minutes, so a usage error", async () => {
			const s = setup();
			await deliver(s, {
				times: [
					[10, s.sub10],
					[15, s.sub15],
				],
			});
			expect(
				await cmd(s, s.owner, `ip!rank <@${s.member.id}> sub--5`),
			).toContain("I need a number of minutes after sub, like sub-10.");
			expect(rolesOf(s.guild, s.member)).toEqual([]);
		});

		it("rank: a time rule stored with > gives nothing", async () => {
			const s = setup();
			// the old `quickrank add time` refused >, but rules stored before it did stay
			await deliver(s, { timesOver: [[20, s.sub20]] });
			expect(
				await cmd(s, s.owner, `ip!rank <@${s.member.id}> sub-30`),
			).toMatchInlineSnapshot(
				`"<@<user:owner>>, <:error:0> Usage: \`ip!rank <member> <ranks>\` (<https://interpunct.info/help/quickrank/rank>)"`,
			);
			expect(rolesOf(s.guild, s.member)).toEqual([]);
		});

		it("rank: a role that was deleted", async () => {
			const s = setup();
			const gone = s.guild.addRole("gone");
			await deliver(s, { named: [["gone", gone]] });
			t.discord.dispatch("GUILD_ROLE_DELETE", {
				guild_id: s.guild.id,
				role_id: gone.id,
			});
			s.guild.roles.splice(s.guild.roles.indexOf(gone), 1);
			expect(await cmd(s, s.owner, `ip!rank <@${s.member.id}> gone`))
				.toMatchInlineSnapshot(`
					"<@<user:owner>>, <:error:0> One of the roles that rank gives was deleted. Delete the rank in \`ip!quickrank\` \\(Edit, then Delete this rank\\) and add it again with the new role.

					More info\\: - Quickrank: \`ip!help quickrank\` — Let moderators give ranks from a member\\'s message, by name or by a reaction.

					> More Info: <https://interpunct.info/errors/quickrank/deleted-role>"
				`);
		});

		it("rank: a user of another server", async () => {
			const s = setup();
			const other = t.discord.createGuild();
			const stranger = t.discord.createUser("stranger");
			other.addMember(stranger);
			t.discord.deliverGuild(other);
			await deliver(s, { named: [["sub-10", s.sub10]] });
			const start = t.discord.mark();
			expect(await cmd(s, s.owner, `ip!rank <@${stranger.id}> sub-10`))
				.toMatchInlineSnapshot(`
					"<@<user:owner>>, <:error:0> I could not find that member on this server.

					More info\\: - Quickrank: \`ip!help quickrank\` — Let moderators give ranks from a member\\'s message, by name or by a reaction.

					> More Info: <https://interpunct.info/errors/quickrank/invalid-member>"
				`);
			expect(
				t.discord.callsSince(start, (c) => c.route === ROUTES.putRole),
			).toEqual([]);
		});

		it("rank in a DM", async () => {
			const user = t.discord.createUser("dmuser");
			const dm = t.discord.dmChannelFor(user);
			const start = t.discord.mark();
			t.discord.userSends(dm, user, "ip!rank <@1> sub-10");
			const reply = await t.discord.waitForBotMessage(dm, {
				after: start,
			});
			expect(t.discord.redact(reply.body.content)).toMatchInlineSnapshot(
				`"<@<user:dmuser>>, <:error:0> You can only use </rank:<id>> in a server, not in DMs."`,
			);
		});
	});

	describe("reaction ranking", () => {
		/** `role`'s rank emoji (made before the server is delivered). */
		function rankEmoji(s: S, role: FakeRole = s.sub10) {
			return t.discord.addEmoji(s.guild, "rank" + role.name);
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
					c.route === ROUTES.putMyReaction &&
					c.params.message === target.id,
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
			const emoji = rankEmoji(s);
			await deliver(s, { emojis: [[emoji, s.sub10]] });
			const target = t.discord.userSends(s.channel, s.member, "my run");
			expect(
				await rankByReaction(s, target, s.owner, emoji),
			).toMatchInlineSnapshot(
				`"<@<user:member>>, You were given the role <@&<role:SUB-10>> by <@<user:owner>> | pings {"parse":[],"users":["<user:owner>","<user:member>"],"roles":[]}"`,
			);
		});

		it("a provided role the ranker can't manage", async () => {
			const s = setup();
			const mod = t.discord.createUser("mod");
			const modRole = s.guild.addRole("mod", Perm.ManageRoles);
			modRole.position = 50;
			s.sub20.position = 60;
			s.guild.addMember(mod, [modRole]);
			const emoji = rankEmoji(s);
			await deliver(s, {
				emojis: [[emoji, s.sub10]],
				provides: [[s.sub10, s.sub20]],
			});
			const target = t.discord.userSends(s.channel, s.member, "my run");
			expect(
				await rankByReaction(s, target, mod, emoji),
			).toMatchInlineSnapshot(
				`"<@<user:mod>>, :x: @SUB-20 is above your highest role, so you can't give it. | pings {"parse":[],"users":["<user:mod>"],"roles":[]}"`,
			);
			expect(rolesOf(s.guild, s.member)).toEqual([]);
		});

		it("a role above the bot's", async () => {
			const s = setup();
			const emoji = rankEmoji(s);
			await deliver(s, { emojis: [[emoji, s.sub10]] });
			s.guild.updateRole(s.botRole, { position: 1 });
			const target = t.discord.userSends(s.channel, s.member, "my run");
			expect(
				await rankByReaction(s, target, s.owner, emoji),
			).toMatchInlineSnapshot(
				`"<@<user:owner>>, :x: @SUB-10 is above my highest role: move my role above it to let me give it. | pings {"parse":[],"users":["<user:owner>"],"roles":[]}"`,
			);
			expect(rolesOf(s.guild, s.member)).toEqual([]);
		});

		it("the bot without Manage Roles", async () => {
			const s = setup();
			const emoji = rankEmoji(s);
			await deliver(s, { emojis: [[emoji, s.sub10]] });
			s.guild.setRolePermissions(
				s.botRole,
				ALL_PERMISSIONS & ~Perm.Administrator & ~Perm.ManageRoles,
			);
			const target = t.discord.userSends(s.channel, s.member, "my run");
			expect(
				await rankByReaction(s, target, s.owner, emoji),
			).toMatchInlineSnapshot(
				`"<@<user:owner>>, :x: I need the **Manage Roles** permission to give @SUB-10. | pings {"parse":[],"users":["<user:owner>"],"roles":[]}"`,
			);
			expect(rolesOf(s.guild, s.member)).toEqual([]);
		});

		it("a deleted role", async () => {
			const s = setup();
			const gone = s.guild.addRole("gone");
			const emoji = rankEmoji(s, gone);
			await deliver(s, { emojis: [[emoji, gone]] });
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
			const verifier = t.discord.createUser("verifier");
			const verifiers = s.guild.addRole("verifiers");
			s.guild.addMember(verifier, [verifiers]);
			const emoji = rankEmoji(s);
			await deliver(s, {
				emojis: [[emoji, s.sub10]],
				managerRole: verifiers,
			});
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
			const emoji = rankEmoji(s);
			await deliver(s, { emojis: [[emoji, s.sub10]] });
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
			const emoji = rankEmoji(s);
			await deliver(
				s,
				{ emojis: [[emoji, s.sub10]] },
				{ category: category.id },
			);
			const header = t.discord.existingMessage(
				ticket,
				t.discord.botUser,
				"welcome",
			);
			const start = t.discord.mark();
			t.discord.userReacts(header, s.owner, emoji);
			await t.discord.waitForCall(
				(c) =>
					c.route === ROUTES.putMyReaction &&
					c.params.message === header.id,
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

		it("the bot's message in a non-ticket channel of the ticket category is ignored", async () => {
			const s = setup();
			const category = s.guild.addChannel("TICKETS", { type: 4 });
			const rules = s.guild.addChannel("rules", {
				parent_id: category.id,
				topic: `Ask <@${s.member.id}> about tickets`,
			});
			const emoji = rankEmoji(s);
			await deliver(
				s,
				{ emojis: [[emoji, s.sub10]] },
				{ category: category.id },
			);
			const own = t.discord.existingMessage(
				rules,
				t.discord.botUser,
				"hello",
			);
			const start = t.discord.mark();
			t.discord.userReacts(own, s.owner, emoji);
			t.discord.userSends(rules, s.member, "ip!test");
			await t.discord.waitForBotMessage(rules, { after: start });
			// the reactions are handled too
			await t.discord.eventsHandled();
			expect(
				t.discord
					.callsSince(start, (c) => c.method !== "GET")
					.map((c) => c.route),
			).toEqual(["POST /channels/:channel/messages"]);
		});

		it("the bot's own message outside a ticket is ignored", async () => {
			const s = setup();
			const emoji = rankEmoji(s);
			await deliver(s, { emojis: [[emoji, s.sub10]] });
			const own = t.discord.existingMessage(
				s.channel,
				t.discord.botUser,
				"hello",
			);
			const start = t.discord.mark();
			t.discord.userReacts(own, s.owner, emoji);
			t.discord.userSends(s.channel, s.member, "ip!test");
			await t.discord.waitForBotMessage(s.channel, { after: start });
			// the reactions are handled too
			await t.discord.eventsHandled();
			expect(
				t.discord
					.callsSince(start, (c) => c.method !== "GET")
					.map((c) => c.route),
			).toEqual(["POST /channels/:channel/messages"]);
			expect(rolesOf(s.guild, t.discord.botUser)).toEqual([
				"inter·punct",
			]);
		});

		it("the author left the server: the ranker is told", async () => {
			const s = setup();
			const emoji = rankEmoji(s);
			await deliver(s, { emojis: [[emoji, s.sub10]] });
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
			await deliver(s);
			const other = setup();
			const theirs = rankEmoji(other);
			await deliver(other, { emojis: [[theirs, other.sub10]] });
			const target = t.discord.userSends(s.channel, s.member, "my run");
			const start = t.discord.mark();
			t.discord.userReacts(target, s.owner, theirs);
			t.discord.userSends(s.channel, s.member, "ip!test");
			await t.discord.waitForBotMessage(s.channel, { after: start });
			// the reactions are handled too
			await t.discord.eventsHandled();
			expect(
				t.discord
					.callsSince(start, (c) => c.method !== "GET")
					.map((c) => c.route),
			).toEqual(["POST /channels/:channel/messages"]);
		});

		it("forged: a ticket whose topic names someone of another server ranks nobody", async () => {
			const s = setup();
			const stranger = t.discord.createUser("stranger");
			const category = s.guild.addChannel("TICKETS", { type: 4 });
			const ticket = s.guild.addChannel("ticket-" + stranger.id, {
				parent_id: category.id,
				topic: `~ <@${stranger.id}>'s ticket`,
			});
			const emoji = rankEmoji(s);
			await deliver(
				s,
				{ emojis: [[emoji, s.sub10]] },
				{ category: category.id },
			);
			const other = t.discord.createGuild();
			other.addMember(stranger);
			t.discord.deliverGuild(other);
			const header = t.discord.existingMessage(
				ticket,
				t.discord.botUser,
				"welcome",
			);
			const start = t.discord.mark();
			t.discord.userReacts(header, s.owner, emoji);
			await t.discord.waitForCall(
				(c) =>
					c.route === ROUTES.putMyReaction &&
					c.params.message === header.id,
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
				t.discord.callsSince(start, (c) => c.route === ROUTES.putRole),
			).toEqual([]);
		});

		it("unicode emojis and emojis that aren't ranks are ignored", async () => {
			const s = setup();
			const emoji = rankEmoji(s);
			const other = t.discord.addEmoji(s.guild, "notarank");
			await deliver(s, { emojis: [[emoji, s.sub10]] });
			const target = t.discord.userSends(s.channel, s.member, "my run");
			const start = t.discord.mark();
			t.discord.userReacts(target, s.owner, "🙂");
			t.discord.userReacts(target, s.owner, other);
			t.discord.userSends(s.channel, s.member, "ip!test");
			await t.discord.waitForBotMessage(s.channel, { after: start });
			// the reactions are handled too
			await t.discord.eventsHandled();
			expect(
				t.discord
					.callsSince(start, (c) => c.method !== "GET")
					.map((c) => c.route),
			).toEqual(["POST /channels/:channel/messages"]);
		});

		it("a second rank emoji before ✅ adds its role to the same ranking", async () => {
			const s = setup();
			const e10 = rankEmoji(s, s.sub10);
			const e15 = rankEmoji(s, s.sub15);
			await deliver(s, {
				emojis: [
					[e10, s.sub10],
					[e15, s.sub15],
				],
			});
			const target = t.discord.userSends(s.channel, s.member, "my run");
			const start = t.discord.mark();
			t.discord.userReacts(target, s.owner, e10);
			await t.discord.waitForCall(
				(c) => c.route === ROUTES.putMyReaction,
				{
					after: start,
				},
			);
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

		it("a second rank emoji before the bot's ✅ joins the ranking", async () => {
			const s = setup();
			const e10 = rankEmoji(s, s.sub10);
			const e15 = rankEmoji(s, s.sub15);
			await deliver(s, {
				emojis: [
					[e10, s.sub10],
					[e15, s.sub15],
				],
			});
			const target = t.discord.userSends(s.channel, s.member, "my run");
			const start = t.discord.mark();
			t.discord.userReacts(target, s.owner, e10);
			t.discord.userReacts(target, s.owner, e15);
			await t.discord.waitForCall(
				(c) => c.route === ROUTES.putMyReaction,
				{ after: start },
			);
			t.discord.userReacts(target, s.owner, "✅");
			await t.discord.waitForBotMessage(s.channel, { after: start });
			expect(rolesOf(s.guild, s.member)).toEqual(["SUB-10", "SUB-15"]);
		});

		it("two rank emojis at once start one ranking", async () => {
			const s = setup();
			const e10 = rankEmoji(s, s.sub10);
			const e15 = rankEmoji(s, s.sub15);
			await deliver(s, {
				emojis: [
					[e10, s.sub10],
					[e15, s.sub15],
				],
			});
			const target = t.discord.userSends(s.channel, s.member, "my run");
			const start = t.discord.mark();
			// the second comes before the bot has added its ✅
			t.discord.userReacts(target, s.owner, e10);
			t.discord.userReacts(target, s.owner, e15);
			await t.discord.waitForCall(
				(c) => c.route === ROUTES.putMyReaction,
				{
					after: start,
				},
			);
			await sleep(200);
			t.discord.userReacts(target, s.owner, "✅");
			const answer = await t.discord.waitForBotMessage(s.channel, {
				after: start,
			});
			// every reaction's hook has finished
			await t.discord.eventsHandled();
			// one ranking: one ✅ and one announcement, giving each role once
			expect(
				t.discord.callsSince(
					start,
					(c) => c.route === ROUTES.putMyReaction,
				),
			).toHaveLength(1);
			expect(
				t.discord.callsSince(
					start,
					(c) => c.route === "POST /channels/:channel/messages",
				),
			).toHaveLength(1);
			const given = t.discord
				.callsSince(start, (c) => c.route === ROUTES.putRole)
				.map((c) => t.discord.redact(c.params.role!));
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

	it("a panel row stored by the code before: its rank page and its list read as they were", async () => {
		const s = setup();
		await deliver(s, { bare: [s.sub10] });
		const panel = await Panel.open(
			t.discord,
			s.channel,
			s.owner,
			"ip!quickrank",
		);
		// the panel's row as the code stores it: changing a rank, with no emojis listed;
		// a later stage, so the next press redraws from it
		const store = (state: unknown) =>
			t.bot.query(
				"update elements set state = ?, stage = stage + 1 where id = (select max(id) from elements where kind = 'QUICKRANK')",
				[JSON.stringify(state)],
			);
		await store({
			ranks: [{ role: s.sub10.id, names: [], gives: [] }],
			draft: {
				role: s.sub10.id,
				names: ["sub10"],
				gives: [],
				time: 600_000,
				editing: s.sub10.id,
			},
		});
		await panel.press("Add a rank");
		expect(panel.text).toContain("## Change <@&");
		expect(panel.button("Delete this rank")).toBeDefined();
		// a new rank's page, and the list
		await store({
			ranks: [],
			draft: { role: "", names: [], gives: [] },
			emojis: [],
		});
		await panel.press("‹ Cancel");
		expect(panel.text).toContain("## New rank");
		await store({
			ranks: [{ role: s.sub10.id, names: ["sub10"], gives: [] }],
		});
		await panel.press("‹ Cancel");
		expect(panel.button("Add a rank")).toBeDefined();
	});

	it("a panel row that doesn't fit the panel's state is drawn again from the list", async () => {
		const s = setup();
		await deliver(s, { bare: [s.sub10] });
		const panel = await Panel.open(
			t.discord,
			s.channel,
			s.owner,
			"ip!quickrank",
		);
		await t.bot.query(
			"update elements set state = ? where id = (select max(id) from elements where kind = 'QUICKRANK')",
			[JSON.stringify({ ranks: "not a list", draft: { role: 5 } })],
		);
		await panel.press("Add a rank");
		expect(panel.button("Add a rank")).toBeDefined();
		expect(panel.text).toContain("<@&");
	});

	it("a panel row whose draft doesn't fit is rejected by the state check and drawn again from the list", async () => {
		const s = setup();
		await deliver(s, { bare: [s.sub10] });
		const panel = await Panel.open(
			t.discord,
			s.channel,
			s.owner,
			"ip!quickrank",
		);
		await t.bot.query(
			"update elements set state = ?, stage = stage + 1 where id = (select max(id) from elements where kind = 'QUICKRANK')",
			[
				JSON.stringify({
					ranks: [],
					draft: { role: 5, names: "not a list" },
				}),
			],
		);
		await panel.press("Add a rank");
		// the check refuses the row before render sees it
		expect(panel.button("Add a rank")).toBeDefined();
		expect(t.bot.output()).toContain("the stored state doesn't fit");
		expect(t.bot.output()).not.toContain("r.gives is not iterable");
	});
});
