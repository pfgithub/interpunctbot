import { describe, expect, it } from "vitest";
import { dbJson, useBot } from "../harness/bot";
import { buttonsOf, textOf } from "../harness/layout";
import { quickrankSettings, type Ranks } from "../harness/features/quickrank";
import { Panel } from "../harness/features/panels";
import {
	ALL_PERMISSIONS,
	Perm,
	type FakeGuild,
	type FakeMessage,
	type FakeRole,
	type FakeUser,
} from "../../sim/fake-discord";
import { sleep } from "../../src/lib/sleep";
import { ROUTES } from "../../sim/fake-discord/route-names";

describe("quickrank / rank", () => {
	const t = useBot();

	/**
	 * Guild with: #general, a "member" to be ranked, ranked roles sub-10/15/20
	 * placed BELOW the bot's role (bot role moved to the top) unless botOnTop=false.
	 */
	function setup(opts: { botOnTop?: boolean } = {}) {
		const guild = t.discord.createGuild();
		const channel = guild.addChannel("general");
		const member = guild.addUser("member");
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
			`"<@<user:member>> got <@&<role:SUB-10>>, from <@<user:owner>>."`,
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
			`"<@<user:member>> got <@&<role:SUB-10>>, <@&<role:SUB-15>>, and <@&<role:SUB-20>>, from <@<user:owner>>."`,
		);
		expect(rolesOf(s.guild, s.member)).toEqual([
			"SUB-10",
			"SUB-15",
			"SUB-20",
		]);
	});

	it("a rank whose second role Discord refuses: the first stays given, and the ranker is told which wasn't and why", async () => {
		const s = setup();
		await deliver(s, {
			named: [["sub-10", s.sub10]],
			provides: [[s.sub10, s.sub15]],
		});
		// Discord has SUB-15 above the bot; the bot's cache hasn't heard, so its checks pass
		s.sub15.position = 200;
		const start = t.discord.mark();
		await cmd(s, s.owner, `ip!rank <@${s.member.id}> sub-10`);
		await t.discord.barrier(s.channel);
		// the channel is told what was given; the ranker, what wasn't and why
		expect(
			t.discord
				.callsSince(
					start,
					(c) =>
						c.route === ROUTES.postMessage &&
						c.params.channel === s.channel.id,
				)
				.map((c) => t.discord.redact(c.body.content)),
		).toMatchInlineSnapshot(`
			[
			  "<@<user:member>> got <@&<role:SUB-10>>, from <@<user:owner>>.",
			  "<@<user:owner>>, <:error:0> Discord didn't let inter·punct give <@&<role:SUB-15>>: move inter·punct's role above it and check it has the **Manage Roles** permission, then give the rank again.",
			]
		`);
		expect(
			t.discord
				.callsSince(start, (c) => c.route === ROUTES.putRole)
				.map((c) => t.discord.redact(c.params.role)),
		).toEqual(["<role:SUB-10>", "<role:SUB-15>"]);
		// Discord can't give roles as one change: the role it gave stays
		expect(rolesOf(s.guild, s.member)).toEqual(["SUB-10"]);
	});

	it("a rank whose only role Discord refuses: nothing is announced, and the ranker is told why", async () => {
		const s = setup();
		await deliver(s, { named: [["sub-10", s.sub10]] });
		s.sub10.position = 200;
		expect(
			await cmd(s, s.owner, `ip!rank <@${s.member.id}> sub-10`),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>, <:error:0> Discord didn't let inter·punct give <@&<role:SUB-10>>: move inter·punct's role above it and check it has the **Manage Roles** permission, then give the rank again."`,
		);
		expect(rolesOf(s.guild, s.member)).toEqual([]);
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
			`"<@<user:owner>>, <@<user:member>> has <@&<role:SUB-10>> already."`,
		);
	});

	it("rank with an unknown name", async () => {
		const s = setup();
		await deliver(s, { named: [["sub-10", s.sub10]] });
		expect(await cmd(s, s.owner, `ip!rank <@${s.member.id}> nonsense`))
			.toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:0> There's no rank by that name. See the rank names in \`ip!quickrank\`.

				More info:
				- Quickrank: \`ip!help quickrank\` — Let moderators give ranks from a member's message, by name or by a reaction.

				> More Info: <https://interpunct.info/errors/quickrank/invalid-role>"
			`);
	});

	it("rank refused for someone without Manage Roles", async () => {
		const s = setup();
		const other = t.discord.createUser("other");
		s.guild.addMember(other);
		await deliver(s, { named: [["sub-10", s.sub10]] });
		const start = t.discord.mark();
		expect(
			await cmd(s, s.member, `ip!rank <@${other.id}> sub-10`),
		).toMatchInlineSnapshot(
			`"<@<user:member>>, <:error:0> You need the **Manage Roles** permission or a quickrank role to give ranks."`,
		);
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
				"<@<user:mod>>, <:error:0> You can't give that role: it isn't below your highest role.

				More info:
				- Permissions: \`ip!help /errors/perm\` — Fixing missing permissions and role order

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
			`"<@<user:member>> got <@&<role:SUB-10>>, from <@<user:mod>>."`,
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
				"<@<user:admin>>, <:error:0> You can't give that role: it isn't below your highest role.

				More info:
				- Permissions: \`ip!help /errors/perm\` — Fixing missing permissions and role order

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
			`"<@<user:member>> got <@&<role:SUB-10>>, from <@<user:verifier>>."`,
		);
		expect(rolesOf(s.guild, s.member)).toEqual(["SUB-10"]);
	});

	it("rank refused for a role above the bot's highest role", async () => {
		const s = setup({ botOnTop: false });
		await deliver(s, { named: [["sub-10", s.sub10]] });
		expect(await cmd(s, s.owner, `ip!rank <@${s.member.id}> sub-10`))
			.toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:0> inter·punct can't give that role: the role must be below inter·punct's highest role.

				More info:
				- Permissions: \`ip!help /errors/perm\` — Fixing missing permissions and role order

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
				"<@<user:owner>>, <:error:0> inter·punct can't give that role: the role must be below inter·punct's highest role.

				More info:
				- Permissions: \`ip!help /errors/perm\` — Fixing missing permissions and role order

				> More Info: <https://interpunct.info/errors/ourperms/manage-roles/not-high-enough>"
			`);
		expect(rolesOf(s.guild, s.member)).toEqual([]);
	});

	/**
	 * `by` (the owner) picks Apps → Give rank on the member's message (`content`): the
	 * answer, and the panel it opened (when it opened one).
	 */
	async function giveRank(
		s: S,
		opts: {
			content?: string;
			by?: FakeUser;
			before?: () => Promise<void>;
		} = {},
	) {
		const target = t.discord.userSends(
			s.channel,
			s.member,
			opts.content ?? "run 9:41",
		);
		await opts.before?.();
		const by = opts.by ?? s.owner;
		const ix = t.discord.messageCommand(target, by, "Give rank");
		const r = await t.discord.waitForInteractionResponse(ix);
		return {
			r,
			answer: t.discord.redact(textOf(r.data)),
			give: () => new Panel(t.discord, t.discord.replyMessage(ix), by),
		};
	}

	/** Deletes `role` from the server, as Discord tells the bot. */
	function deleteRole(s: S, role: FakeRole) {
		t.discord.dispatch("GUILD_ROLE_DELETE", {
			guild_id: s.guild.id,
			role_id: role.id,
		});
		s.guild.roles.splice(s.guild.roles.indexOf(role), 1);
	}
	/** The panel's buttons: label and emoji name. */
	const panelButtons = (r: any) =>
		buttonsOf(r.data).map((b) => [b.label, b.emoji?.name]);

	it("Apps → Give rank shows a rank's emoji from guild state, without asking Discord", async () => {
		const s = setup();
		const emoji = t.discord.addEmoji(s.guild, "sub10");
		await deliver(s, { emojis: [[emoji, s.sub10]] });
		t.discord.refuseRoutes.set(ROUTES.getEmoji, 1);
		const { r } = await giveRank(s);
		expect(panelButtons(r)).toContainEqual(["SUB-10", "sub10"]);
	});

	it("an animated rank emoji stays animated (Apps → Give rank, the /quickrank panel)", async () => {
		const s = setup();
		const emoji = t.discord.addEmoji(s.guild, "dance", { animated: true });
		await deliver(s, { emojis: [[emoji, s.sub10]] });
		const { r } = await giveRank(s);
		const button = buttonsOf(r.data).find(
			(b) => b.label === "SUB-10",
		) as any;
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

	it("Apps → Give rank, a rank whose emoji was deleted since: its button without it", async () => {
		const s = setup();
		const emoji = t.discord.addEmoji(s.guild, "sub10");
		await deliver(s, { emojis: [[emoji, s.sub10]] });
		s.guild.emojis = [];
		t.discord.sendEmojis(s.guild);
		await t.discord.eventsHandled();
		const { r } = await giveRank(s);
		expect(panelButtons(r)).toContainEqual(["SUB-10", undefined]);
	});

	it("the /quickrank panel shows the emojis from guild state, without asking Discord", async () => {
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
		expect(panel.text).toContain(`<:sub10:${emoji.id}>`);
	});

	it("Undo, when Discord fails to edit the announcement: the roles are taken back, and an error on my side", async () => {
		t.bot.allowErrorLogs(); // the failure is reported
		const s = setup();
		await deliver(s, { bare: [s.sub10] });
		const given = (await giveRank(s)).give();
		await given.press("SUB-10");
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
					/^<:error:0> Something went wrong on inter·punct's side/,
				),
			],
		]);
	});

	it("Undo, after the announcement was deleted: the roles are taken back", async () => {
		const s = setup();
		await deliver(s, { bare: [s.sub10] });
		const given = (await giveRank(s)).give();
		await given.press("SUB-10");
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
		const give = (await giveRank(s)).give();
		const typed = async (time: string) => {
			await give.press("Type their time");
			return (await give.submit({ Time: time })).map((r) =>
				t.discord.redact(textOf(r.data)),
			);
		};
		expect(await typed("soon")).toEqual([
			"<:warning:0> `soon` isn't a time: try something like `9:41` or `12m 5s`.",
		]);
		expect(await typed("25:00")).toEqual([
			"<:warning:0> No timed rank is for a time of `25:00`.",
		]);
		// under 15 minutes, the smallest time it is under
		expect(await typed("12:30")).toEqual([
			"Gave <@<user:member>> <@&<role:SUB-15>>.\n-# Posted it under their message.",
		]);
		expect(rolesOf(s.guild, s.member)).toEqual(["SUB-15"]);
	});

	it("Give a rank where inter·punct can't post: the role is given, the panel says so and Undo works", async () => {
		const s = setup();
		await deliver(s, { times: [[15, s.sub15]] });
		const give = (await giveRank(s)).give();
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
			"Gave <@<user:member>> <@&<role:SUB-15>>.\n-# Discord didn't let inter·punct post it in that channel.",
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
		const { r: panel, give: opened } = await giveRank(s);
		const selects = buttonsOf(panel.data).filter((c) => c.options);
		expect(selects.map((c) => [c.placeholder, c.options!.length])).toEqual([
			["Choose a rank (1 to 25)", 25],
			["Choose a rank (26 to 30)", 5],
		]);
		const give = opened();
		const last = selects[1]!.options![4]!.label;
		await give.choose("Choose a rank (26 to 30)", [last]);
		expect(rolesOf(s.guild, s.member)).toEqual([last]);
	});

	it("Undo crosses out the announcement and says who took the roles back", async () => {
		const s = setup();
		await deliver(s, { bare: [s.sub10] });
		const given = (await giveRank(s)).give();
		await given.press("SUB-10");
		const announcement = t.discord
			.botMessagesIn(s.channel)
			.find((m) => m.content.includes("for this"))!;
		const start = t.discord.mark();
		await given.press("Undo");
		expect(rolesOf(s.guild, s.member)).toEqual([]);
		expect(t.discord.redact(announcement.content)).toBe(
			"~~<@<user:member>> got <@&<role:SUB-10>> for this.~~ Taken back by <@<user:owner>>.",
		);
		const removed = t.discord.callsSince(
			start,
			(c) =>
				c.route === "DELETE /guilds/:guild/members/:user/roles/:role",
		);
		expect(
			removed.map((c) => t.discord.redact(c.auditLogReason ?? "")),
		).toEqual(["Taken back by owner (<user:owner>)"]);
	});

	it("Undo by a moderator who lost Manage Roles since: refused, the roles stay", async () => {
		const s = setup();
		const modRole = s.guild.addRole("mod", Perm.ManageRoles);
		modRole.position = 50;
		const mod = t.discord.createUser("mod");
		s.guild.addMember(mod, [modRole]);
		await deliver(s, { bare: [s.sub10] });
		const given = (await giveRank(s, { by: mod })).give();
		await given.press("SUB-10");
		s.guild.setRolePermissions(modRole, 0n);
		await t.discord.eventsHandled();
		const undone = await given.press("Undo");
		expect(undone.map((r) => t.discord.redact(textOf(r.data)))).toEqual([
			"<:error:0> You need the **Manage Roles** permission or a quickrank role to take ranks back.",
		]);
		expect(rolesOf(s.guild, s.member)).toEqual(["SUB-10"]);
	});

	it("Give a rank: the member's message quoted, ranks they have greyed out, what ranks also give", async () => {
		const s = setup();
		const gone = s.guild.addRole("gone");
		// 21 ranks: more than the buttons hold, so a select
		const many = Array.from({ length: 19 }, (_, i) =>
			s.guild.addRole(`R${i + 1}`),
		);
		s.guild.members.get(s.member.id)!.roles.push(s.sub15.id);
		await deliver(s, {
			bare: [s.sub15, ...many],
			provides: [
				[s.sub10, s.sub20],
				[s.sub10, gone],
			],
		});
		deleteRole(s, gone);
		// a message with no text (a picture alone)
		const { give } = await giveRank(s, { content: "" });
		const panel = give();
		expect(t.discord.redact(panel.text)).toBe(
			"Give <@<user:member>> a rank for their message:\n" +
				"> *(no text)*\n" +
				"-# SUB-10 also gives SUB-20 and deleted role · Greyed out: they have it already.",
		);
		const select = panel.select("Choose a rank")!;
		expect(
			select
				.options!.filter((o) => o.description)
				.map((o) => [o.label, o.description]),
		).toEqual([["SUB-15", "They have it already"]]);
	});

	it("Give a rank with more than 100 ranks: the first 100, and a note to give the others with rank", async () => {
		const s = setup();
		const many = Array.from({ length: 101 }, (_, i) =>
			s.guild.addRole(`R${i + 1}`),
		);
		await deliver(s, { bare: many });
		const { give } = await giveRank(s);
		const panel = give();
		expect(
			buttonsOf(panel.message)
				.filter((c) => c.options)
				.reduce((n, c) => n + c.options!.length, 0),
		).toBe(100);
		expect(panel.text.split("\n").at(-1)).toBe(
			"-# Only the first 100 ranks fit here: give the others with `rank`.",
		);
	});

	it("Give a rank after the member left the server: says so", async () => {
		const s = setup();
		await deliver(s, { times: [[15, s.sub15]] });
		const { answer } = await giveRank(s, {
			before: async () => {
				t.discord.memberLeaves(s.guild, s.member);
				await t.discord.eventsHandled();
			},
		});
		expect(answer).toBe(
			"<:error:0> The member who sent that message left the server.",
		);
	});

	it("Give a rank after its only rank's role was deleted: no ranks to give, and where to set them up", async () => {
		const s = setup();
		await deliver(s, { times: [[15, s.sub15]] });
		deleteRole(s, s.sub15);
		expect((await giveRank(s)).answer).toBe(
			"<:error:0> There are no ranks you can give. To set them up, use </quickrank:<id>>.",
		);
	});

	it("Give a rank, a rank deleted in /quickrank meanwhile: it can't be given any more", async () => {
		const s = setup();
		await deliver(s, { times: [[15, s.sub15]] });
		const { give } = await giveRank(s);
		const panel = give();
		const settings = await Panel.open(
			t.discord,
			s.channel,
			s.owner,
			"ip!quickrank",
		);
		await settings.press("Edit");
		await settings.press("Delete this rank");
		const answer = await panel.press("SUB-15");
		expect(answer.map((r) => t.discord.redact(textOf(r.data)))).toEqual([
			"<:error:0> That rank can't be given any more.",
		]);
		expect(rolesOf(s.guild, s.member)).toEqual([]);
	});

	it("Apps → Give rank on a member: the same panel for them, with no message; the channel is told on its own", async () => {
		const s = setup();
		await deliver(s, { bare: [s.sub10] });
		const ix = t.discord.userCommand(
			s.channel,
			s.member,
			s.owner,
			"Give rank",
		);
		await t.discord.waitForInteractionResponse(ix);
		const panel = new Panel(t.discord, t.discord.replyMessage(ix), s.owner);
		expect(t.discord.redact(panel.text)).toBe(
			"Give <@<user:member>> a rank:",
		);
		const answer = await panel.press("SUB-10");
		expect(answer.map((r) => t.discord.redact(textOf(r.data)))).toEqual([
			"Gave <@<user:member>> <@&<role:SUB-10>>.\n-# Posted it in the channel.",
		]);
		expect(rolesOf(s.guild, s.member)).toEqual(["SUB-10"]);
		const announcement = t.discord.botMessagesIn(s.channel).at(-1)!;
		expect(announcement.message_reference).toBeUndefined();
		await panel.press("Undo");
		expect(rolesOf(s.guild, s.member)).toEqual([]);
	});

	it("Apps → Give rank says why when it can't: a bot, inter·punct's own message, no quickrank role", async () => {
		const s = setup();
		const helper = t.discord.createUser("helper");
		s.guild.addMember(helper);
		await deliver(s, { bare: [s.sub10] });
		const answers: string[] = [];
		const answer = async (ix: { id: string }) =>
			answers.push(
				t.discord.redact(
					textOf(
						(await t.discord.waitForInteractionResponse(ix)).data,
					),
				),
			);
		await answer(
			t.discord.userCommand(
				s.channel,
				t.discord.botUser,
				s.owner,
				"Give rank",
			),
		);
		await cmd(s, s.owner, "ip!cube");
		const mine = t.discord.botMessagesIn(s.channel).at(-1)!;
		await answer(t.discord.messageCommand(mine, s.owner, "Give rank"));
		await answer(
			t.discord.userCommand(s.channel, s.member, helper, "Give rank"),
		);
		expect(answers).toMatchInlineSnapshot(`
			[
			  "<:error:0> Bots can't be given ranks.",
			  "<:error:0> That's inter·punct's own message: give a rank on the member's message.",
			  "<:error:0> You need the **Manage Roles** permission or a quickrank role to give ranks.",
			]
		`);
	});

	it("an old menu's rank button still gives that rank", async () => {
		const s = setup();
		await deliver(s, { bare: [s.sub10] });
		const target = t.discord.userSends(s.channel, s.member, "run 9:41");
		const id = `MSGACT|rank|${s.channel.id}|${target.id}|${s.sub10.id}`;
		const old = t.discord.botMessageWith(s.channel, [id]);
		const r = await t.discord.waitForInteractionResponse(
			t.discord.clickButton(old, s.owner, id),
		);
		expect(t.discord.redact(textOf(r.data))).toBe(
			"Gave <@<user:member>> <@&<role:SUB-10>>.\n-# Posted it under their message.",
		);
		expect(rolesOf(s.guild, s.member)).toEqual(["SUB-10"]);
	});

	it("the /quickrank panel: a rank whose role was deleted, and a bot without Manage Roles, say what to fix", async () => {
		const s = setup();
		const gone = s.guild.addRole("gone");
		await deliver(s, { named: [["gone", gone]] });
		deleteRole(s, gone);
		const panel = await Panel.open(
			t.discord,
			s.channel,
			s.owner,
			"ip!quickrank",
		);
		expect(panel.text).toContain(
			"⚠️ One of its roles was deleted: Edit it to choose another.",
		);
		const other = setup();
		await deliver(other, { named: [["sub-10", other.sub10]] });
		other.guild.setRolePermissions(
			other.botRole,
			ALL_PERMISSIONS & ~Perm.Administrator & ~Perm.ManageRoles,
		);
		await t.discord.eventsHandled();
		const refused = await Panel.open(
			t.discord,
			other.channel,
			other.owner,
			"ip!quickrank",
		);
		expect(refused.text).toContain(
			"⚠️ inter·punct needs the **Manage Roles** permission to give ranks. Give it to inter·punct's role in Server Settings → Roles.",
		);
	});

	it("Add many ranks at once: a role whose name another rank has isn't added, and the reply says to add it with Add a rank", async () => {
		const s = setup();
		await deliver(s, { named: [["SUB-10", s.sub15]] });
		const panel = await Panel.open(
			t.discord,
			s.channel,
			s.owner,
			"ip!quickrank",
		);
		const answer = await panel.choose("Choose roles", [s.sub10.id]);
		expect(
			answer
				.filter((r) => r.kind !== "callback" || r.type !== 7)
				.map((r) => t.discord.redact(textOf(r.data))),
		).toEqual([
			"<@&<role:SUB-10>>: another rank has that name, so add it with **Add a rank**.",
		]);
		expect(panel.text).toContain("-# 1 rank\n");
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
			`"<@<user:member>> got <@&<role:SUB-10>> for this, from <@<user:owner>>."`,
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
					"<@<user:owner>>, <:error:0> Give a number of minutes after sub, like sub-10.

					More info:
					- Quickrank: \`ip!help quickrank\` — Let moderators give ranks from a member's message, by name or by a reaction.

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
					"<@<user:owner>>, <:error:0> This needs a user. Type @ and pick them, or use their user ID.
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
			).toContain("Give a number of minutes after sub, like sub-10.");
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
					"<@<user:owner>>, <:error:0> One of the roles that rank gives was deleted. Delete the rank in \`ip!quickrank\` (Edit, then Delete this rank) and add it again with the new role.

					More info:
					- Quickrank: \`ip!help quickrank\` — Let moderators give ranks from a member's message, by name or by a reaction.

					> More Info: <https://interpunct.info/errors/quickrank/deleted-role>"
				`);
		});

		it("rank: a user of another server", async () => {
			const s = setup();
			const other = t.discord.createGuild();
			const stranger = other.addUser("stranger");
			t.discord.deliverGuild(other);
			await deliver(s, { named: [["sub-10", s.sub10]] });
			const start = t.discord.mark();
			expect(await cmd(s, s.owner, `ip!rank <@${stranger.id}> sub-10`))
				.toMatchInlineSnapshot(`
					"<@<user:owner>>, <:error:0> Couldn't find that member on this server.

					More info:
					- Quickrank: \`ip!help quickrank\` — Let moderators give ranks from a member's message, by name or by a reaction.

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
				`"<@<user:dmuser>>, <:error:0> You can only use \`ip!rank\` in a server, not in DMs."`,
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
			emoji: string | { id: string; name: string },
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
			const replyTo = answer.body.message_reference?.message_id;
			return t.discord.redact(
				answer.body.content +
					" | pings " +
					JSON.stringify(answer.body.allowed_mentions) +
					(replyTo === undefined
						? ""
						: ` | reply to ${replyTo === target.id ? "the message" : replyTo}`),
			);
		}

		it("the announcement is a reply to the message and pings the member only", async () => {
			const s = setup();
			const emoji = rankEmoji(s);
			await deliver(s, { emojis: [[emoji, s.sub10]] });
			const target = t.discord.userSends(s.channel, s.member, "my run");
			expect(
				await rankByReaction(s, target, s.owner, emoji),
			).toMatchInlineSnapshot(
				`"<@<user:member>> got <@&<role:SUB-10>> for this, from <@<user:owner>>. | pings {"parse":[],"users":["<user:member>"],"roles":[]} | reply to the message"`,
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
				`"<@<user:mod>>, <:error:0> @SUB-20 is above your highest role, so you can't give it. | pings {"parse":[],"users":["<user:mod>"],"roles":[]}"`,
			);
			expect(rolesOf(s.guild, s.member)).toEqual([]);
		});

		it("a provided role Discord refuses: the rank's other role is announced, and the ranker told which wasn't given", async () => {
			const s = setup();
			const emoji = rankEmoji(s);
			await deliver(s, {
				emojis: [[emoji, s.sub10]],
				provides: [[s.sub10, s.sub15]],
			});
			// Discord has SUB-15 above the bot; the bot's cache hasn't heard, so its checks pass
			s.sub15.position = 200;
			const target = t.discord.userSends(s.channel, s.member, "my run");
			const start = t.discord.mark();
			await rankByReaction(s, target, s.owner, emoji);
			// the ranker is told after the announcement
			await t.discord.waitForCall(
				(c) =>
					c.route === ROUTES.postMessage &&
					c.params.channel === s.channel.id &&
					String(c.body.content).includes("didn't let"),
				{ after: start },
			);
			expect(
				t.discord
					.callsSince(
						start,
						(c) =>
							c.route === ROUTES.postMessage &&
							c.params.channel === s.channel.id,
					)
					.map((c) => t.discord.redact(c.body.content)),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:member>> got <@&<role:SUB-10>> for this, from <@<user:owner>>.",
				  "<@<user:owner>>, <:error:0> Discord didn't let inter·punct give <@&<role:SUB-15>>: move inter·punct's role above it and check it has the **Manage Roles** permission, then give the rank again.",
				]
			`);
			expect(rolesOf(s.guild, s.member)).toEqual(["SUB-10"]);
		});

		it("a moderator who lost Manage Roles before their ✅: told they need it", async () => {
			const s = setup();
			const mod = t.discord.createUser("mod");
			const modRole = s.guild.addRole("mod", Perm.ManageRoles);
			modRole.position = 50;
			s.guild.addMember(mod, [modRole]);
			const emoji = rankEmoji(s);
			await deliver(s, { emojis: [[emoji, s.sub10]] });
			const target = t.discord.userSends(s.channel, s.member, "my run");
			const start = t.discord.mark();
			t.discord.userReacts(target, mod, emoji);
			await t.discord.waitForCall(
				(c) =>
					c.route === ROUTES.putMyReaction &&
					c.params.message === target.id,
				{ after: start },
			);
			s.guild.setRolePermissions(modRole, 0n);
			await t.discord.eventsHandled();
			t.discord.userReacts(target, mod, "✅");
			const answer = await t.discord.waitForBotMessage(s.channel, {
				after: start,
			});
			expect(t.discord.redact(answer.body.content)).toBe(
				"<@<user:mod>>, <:error:0> You need the **Manage Roles** permission to give @SUB-10.",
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
				`"<@<user:owner>>, <:error:0> @SUB-10 is above inter·punct's highest role: move inter·punct's role above it so it can give the role. | pings {"parse":[],"users":["<user:owner>"],"roles":[]}"`,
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
				`"<@<user:owner>>, <:error:0> inter·punct needs the **Manage Roles** permission to give @SUB-10. | pings {"parse":[],"users":["<user:owner>"],"roles":[]}"`,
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
				`"<@<user:owner>>, <:error:0> One of the roles that rank gives was deleted. | pings {"parse":[],"users":["<user:owner>"],"roles":[]}"`,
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
				`"<@<user:member>> got <@&<role:SUB-10>> for this, from <@<user:verifier>>. | pings {"parse":[],"users":["<user:member>"],"roles":[]} | reply to the message"`,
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
				`"<@<user:owner>>, <@<user:member>> has <@&<role:SUB-10>> already. | pings {"parse":[],"users":["<user:owner>"],"roles":[]}"`,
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
				`"<@<user:member>> got <@&<role:SUB-10>>, from <@<user:owner>>."`,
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
				`"<@<user:owner>>, <@<user:member>> isn't on the server. | pings {"parse":[],"users":["<user:owner>"],"roles":[]}"`,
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
				`"<@<user:owner>>, <@<user:stranger>> isn't on the server."`,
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

		it("a unicode rank emoji ranks as a server emoji does", async () => {
			const s = setup();
			await deliver(s, { emojis: [[{ id: "🏆" }, s.sub10]] });
			const target = t.discord.userSends(s.channel, s.member, "my run");
			expect(await rankByReaction(s, target, s.owner, "🏆")).toContain(
				"got <@&<role:SUB-10>> for this",
			);
			expect(rolesOf(s.guild, s.member)).toEqual(["SUB-10"]);
		});

		it("taking the ✅ off takes the roles back and crosses out the announcement", async () => {
			const s = setup();
			const emoji = rankEmoji(s);
			await deliver(s, {
				emojis: [[emoji, s.sub10]],
				provides: [[s.sub10, s.sub15]],
			});
			const target = t.discord.userSends(s.channel, s.member, "my run");
			await rankByReaction(s, target, s.owner, emoji);
			expect(rolesOf(s.guild, s.member)).toEqual(["SUB-10", "SUB-15"]);
			const start = t.discord.mark();
			t.discord.userUnreacts(target, s.owner, "✅");
			const edit = await t.discord.waitForCall(
				(c) => c.route === ROUTES.editMessage,
				{ after: start },
			);
			expect(t.discord.redact(edit.body.content)).toBe(
				"~~<@<user:member>> got <@&<role:SUB-10>> and <@&<role:SUB-15>> for this.~~ Taken back by <@<user:owner>>.",
			);
			expect(rolesOf(s.guild, s.member)).toEqual([]);
			// once only: the ✅ again starts nothing, and off again takes nothing
			const after = t.discord.mark();
			t.discord.userReacts(target, s.owner, "✅");
			t.discord.userUnreacts(target, s.owner, "✅");
			await t.discord.eventsHandled();
			expect(
				t.discord
					.callsSince(after, (c) => c.method !== "GET")
					.map((c) => c.route),
			).toEqual([]);
		});

		it("someone else's ✅ coming off takes nothing back", async () => {
			const s = setup();
			const emoji = rankEmoji(s);
			await deliver(s, { emojis: [[emoji, s.sub10]] });
			const target = t.discord.userSends(s.channel, s.member, "my run");
			await rankByReaction(s, target, s.owner, emoji);
			t.discord.userReacts(target, s.member, "✅");
			t.discord.userUnreacts(target, s.member, "✅");
			await t.discord.eventsHandled();
			expect(rolesOf(s.guild, s.member)).toEqual(["SUB-10"]);
		});

		it("taking the ✅ off after losing Manage Roles: told so in the channel, the roles stay", async () => {
			const s = setup();
			const mod = t.discord.createUser("mod");
			const modRole = s.guild.addRole("mod", Perm.ManageRoles);
			modRole.position = 50;
			s.guild.addMember(mod, [modRole]);
			const emoji = rankEmoji(s);
			await deliver(s, { emojis: [[emoji, s.sub10]] });
			const target = t.discord.userSends(s.channel, s.member, "my run");
			await rankByReaction(s, target, mod, emoji);
			s.guild.setRolePermissions(modRole, 0n);
			await t.discord.eventsHandled();
			const start = t.discord.mark();
			t.discord.userUnreacts(target, mod, "✅");
			const answer = await t.discord.waitForBotMessage(s.channel, {
				after: start,
			});
			expect(t.discord.redact(answer.body.content)).toBe(
				"<@<user:mod>>, <:error:0> You need the **Manage Roles** permission or a quickrank role to take ranks back.",
			);
			expect(rolesOf(s.guild, s.member)).toEqual(["SUB-10"]);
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
				`"<@<user:member>> got <@&<role:SUB-10>> and <@&<role:SUB-15>> for this, from <@<user:owner>>."`,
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
