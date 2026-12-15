// /autodelete: the panel of the server's autodelete rules (src/bot/features/autodelete/panel.ts).
// Adding a rule from its parts and what that stores, the rules the old commands stored, the
// server's limit, who may open it, what the cards say when inter·punct can't delete, and
// changing, turning off and deleting a rule. The rules at work are in autodelete.test.ts;
// the text command in autodelete-text.test.ts.

import { describe, expect, it } from "vitest";
import { dbJson, useBot } from "../harness/bot";
import { addRuleSteps, type RuleParts } from "../harness/autodelete";
import {
	ALL_PERMISSIONS,
	Perm,
	type FakeMessage,
} from "../harness/fake-discord";
import { lastMessage, panelSession, play } from "../harness/panels";

const DELETE_ROUTE = "DELETE /channels/:channel_id/messages/:message_id";
/** a guild whose autodelete limit is 1 (seeded) */
const LIMITED = "300000000000000001";

describe("/autodelete", () => {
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
			botPermissions?: bigint;
			id?: string;
			/** overwrites denying the bot Manage Messages in #auto */
			denyBotInAuto?: boolean;
		} = {},
	) {
		const guild = t.discord.createGuild({
			botPermissions: opts.botPermissions,
			id: opts.id,
		});
		const botRole = guild.roles.find((r) => r.name === "inter·punct")!;
		const general = guild.addChannel("general");
		const auto = guild.addChannel("auto", {
			overwrites: opts.denyBotInAuto
				? [
						{
							id: botRole.id,
							type: 0 as const,
							allow: 0n,
							deny: Perm.ManageMessages,
						},
					]
				: [],
		});
		const admins = guild.addRole("admins", Perm.ManageGuild);
		const mods = guild.addRole("mods", Perm.ManageMessages);
		const muted = guild.addRole("muted");
		const member = t.discord.makeUser("member");
		guild.addMember(member, [muted]);
		const admin = t.discord.makeUser("admin");
		guild.addMember(admin, [admins]);
		const adminMod = t.discord.makeUser("admin-mod");
		guild.addMember(adminMod, [admins, mods]);
		const mod = t.discord.makeUser("mod");
		guild.addMember(mod, [mods]);
		return {
			guild,
			general,
			auto,
			mods,
			muted,
			member,
			mod,
			owner: guild.owner,
			/** delivers the guild to the bot; then the panel can be used */
			deliver() {
				t.discord.deliverGuild(guild);
				return panelSession(t.discord, guild);
			},
		};
	}

	/** Opens the panel as `as` in #general. */
	const open = (as = "owner") => ({
		as,
		in: "general",
		slash: "autodelete",
	});
	const shows = (session: ReturnType<typeof panelSession>, as = "owner") =>
		lastMessage(session, "general", as);

	async function storedRules(guildId: string): Promise<unknown[]> {
		const [row] = await t.bot.query<{ autodelete: string | null }>(
			"select autodelete from guilds where id = ?",
			[guildId],
		);
		return row?.autodelete == null
			? []
			: dbJson<{ rules: unknown[] }>(row.autodelete).rules;
	}
	async function waitForDelete(msg: FakeMessage) {
		await t.discord.waitForCall(
			(c) => c.route === DELETE_ROUTE && c.params.message_id === msg.id,
			{ timeout: 5000 },
		);
	}
	async function expectNotDeleted(msg: FakeMessage, waitMs: number) {
		await new Promise((r) => setTimeout(r, waitMs));
		expect(
			t.discord.calls.filter(
				(c) =>
					c.route === DELETE_ROUTE && c.params.message_id === msg.id,
			),
		).toEqual([]);
	}

	it("registers /autodelete with these options", async () => {
		await t.bot.waitForOutput(/Slash commands up to date!/);
		const posted = t.discord.calls.find(
			(c) =>
				c.route === "POST /applications/:app/commands" &&
				c.body.name === "autodelete",
		);
		// as the sync compares it with Discord's copy (src/bot/slash-command-manager.ts normalizeSCO):
		// null, false and [] are the same as leaving the field out
		const normalized = JSON.parse(JSON.stringify(posted?.body), (_k, v) =>
			v == null || v === false || (Array.isArray(v) && v.length === 0)
				? undefined
				: v,
		);
		expect(normalized).toMatchSnapshot();
	});

	describe("adding a rule", () => {
		it("each part is stored, and the rule reads as a sentence before it's added", async () => {
			const s = setup();
			const session = s.deliver();
			const rule: RuleParts = {
				in: ["auto"],
				from: ["member", "muted"],
				which: { prefixes: ["!!", "?"] },
				after: "2h",
				keep: ["mods"],
			};
			const steps = addRuleSteps(rule);
			// everything but "Add the rule"
			await play(session, [open(), ...steps.slice(0, -1)]);
			expect(shows(session)).toMatchInlineSnapshot(`
				"inter·punct (only owner, edited, owner used /autodelete):
				  ## New rule
				  **Delete messages in**
				  -# Channels or categories. None chosen: every channel.
				  **From**
				  -# Users, bots or roles. None chosen: anyone.
				  **Which messages**
				  -# Starting with \`!!\` or \`?\`
				  **Delete after**
				  -# How long a message stays.
				  **Keep the messages of**
				  -# Members with these roles, like your moderators. None chosen: no one's are kept.
				  Deletes messages starting with \`!!\` or \`?\` from @member, @muted in #auto after 2 hours, except from @mods.
				  [‹ Cancel]
				  ⟨select: Every channel⟩
				  ⟨select: Anyone⟩
				  ⟨select: Which messages⟩
				  [Change]
				  ⟨select: Delete after⟩
				  ⟨select: No one⟩
				  [Add the rule]"
			`);
			await play(session, steps.slice(-1));
			expect(shows(session)).toMatchInlineSnapshot(`
				"inter·punct (only owner, edited, owner used /autodelete):
				  ## 🧹 Autodelete
				  -# 1 rule
				  #auto · after 2 hours
				  -# Messages starting with \`!!\` or \`?\` from @member, @muted, except from @mods
				  [‹ All settings]
				  [Edit]
				  [➕ Add a rule]"
			`);
			expect(await storedRules(s.guild.id)).toEqual([
				{
					type: "match",
					channels: [s.auto.id],
					users: [s.member.id],
					roles: [s.muted.id],
					messages: { type: "prefix", prefixes: ["!!", "?"] },
					duration: 2 * 60 * 60 * 1000,
					apply_roles: { exclude: [s.mods.id], include_only: [] },
					id: 1,
				},
			]);
		});

		it("chat only, from a role: deletes that role's chat, not their links or others' chat", async () => {
			const s = setup();
			const session = s.deliver();
			await play(session, [
				open(),
				...addRuleSteps({
					from: ["muted"],
					which: "chat",
					after: "1s",
				}),
			]);
			expect(await storedRules(s.guild.id)).toEqual([
				{
					type: "match",
					channels: [],
					users: [],
					roles: [s.muted.id],
					messages: { type: "textonly" },
					duration: 1000,
					id: 1,
				},
			]);
			const chat = t.discord.userSends(s.auto, s.member, "chatting");
			const link = t.discord.userSends(
				s.auto,
				s.member,
				"see https://example.com",
			);
			const owners = t.discord.userSends(s.auto, s.owner, "chatting");
			await waitForDelete(chat);
			await expectNotDeleted(link, 300);
			await expectNotDeleted(owners, 0);
		});

		it("a rule of no parts would delete everything: it can't be added", async () => {
			const s = setup();
			const session = s.deliver();
			await play(session, [open(), { click: "Add a rule" }]);
			const page = shows(session);
			expect(page).toContain(
				"⚠️ This would delete every message in the server: choose channels, people or which messages.",
			);
			expect(page).toContain("[Add the rule](off)");
			const r = await session.run({ click: "Add the rule" });
			expect(r.error).toBe("[Add the rule] is disabled");
			expect(await storedRules(s.guild.id)).toEqual([]);
		});

		it("a custom time that isn't a time is refused, and the page keeps the rule", async () => {
			const s = setup();
			const session = s.deliver();
			await play(session, [
				open(),
				{ click: "Add a rule" },
				{ select: ["auto"], placeholder: "Every channel" },
				{ select: ["Custom…"], placeholder: "Delete after" },
				{ submit: { "Delete after": "soon" } },
			]);
			expect(shows(session)).toMatchInlineSnapshot(`
				"inter·punct (only owner, owner used a component):
				  :warning: I can't read \`soon\` as a time of at least a second: try something like \`90s\`, \`2h 30m\` or \`3 days\`."
			`);
			await play(session, [
				{ select: ["Custom…"], placeholder: "Delete after" },
				{ submit: { "Delete after": "90s" } },
				{ click: "Add the rule" },
			]);
			expect(await storedRules(s.guild.id)).toMatchObject([
				{ channels: [s.auto.id], duration: 90_000 },
			]);
		});

		it("refuses past the server's autodelete limit", async () => {
			const s = setup({ id: LIMITED });
			const session = s.deliver();
			await play(session, [
				open(),
				...addRuleSteps({ which: { prefixes: ["a"] }, after: "1s" }),
				...addRuleSteps({ which: { prefixes: ["b"] }, after: "1s" }),
			]);
			expect(shows(session)).toMatchInlineSnapshot(`
				"inter·punct (only owner, owner used a component):
				  :warning: A server can have 1 rules: delete the ones you don't use, or ask on the support server: <https://interpunct.info/support>"
			`);
			expect(await storedRules(s.guild.id)).toHaveLength(1);
		});
	});

	it("rules the old commands stored show as cards and open on the same page; saving makes them rules of parts", async () => {
		const s = setup();
		const old = [
			{ type: "channel", channel: s.auto.id, duration: 1000, id: 1 },
			{ type: "prefix", prefix: "!!", duration: 86400000, id: 2 },
			{ type: "role", role: s.muted.id, duration: 3600000, id: 3 },
			{ type: "user", user: s.mod.id, duration: 7200000, id: 4 },
			{ type: "textonly", channel: s.general.id, duration: 10000, id: 5 },
		];
		await t.bot.query(
			"insert into guilds (id, prefix, autodelete) values (?, 'ip!', ?)",
			[s.guild.id, JSON.stringify({ rules: old, nextID: 6 })],
		);
		const session = s.deliver();
		await play(session, [open()]);
		expect(shows(session)).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used /autodelete):
			  ## 🧹 Autodelete
			  -# 5 rules
			  #auto · after 1 second
			  -# Every message
			  Every channel · after 1 day
			  -# Messages starting with \`!!\`
			  Every channel · after 1 hour
			  -# Every message from @muted
			  Every channel · after 2 hours
			  -# Every message from @mod
			  #general · after 10 seconds
			  -# Chat (messages without a link, a file or an embed)
			  [‹ All settings]
			  ⟨select: Show the rules for one channel⟩
			  [Edit]
			  [Edit]
			  [Edit]
			  [Edit]
			  [Edit]
			  [➕ Add a rule]"
		`);
		// the third card's Edit (the first button is ‹ All settings)
		await play(session, [{ click: 4 }]);
		expect(shows(session)).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /autodelete):
			  ## Change the rule
			  **Delete messages in**
			  -# Channels or categories. None chosen: every channel.
			  **From**
			  -# Users, bots or roles. None chosen: anyone.
			  **Which messages**
			  **Delete after**
			  -# How long a message stays.
			  **Keep the messages of**
			  -# Members with these roles, like your moderators. None chosen: no one's are kept.
			  Deletes every message from @muted in every channel after 1 hour.
			  [‹ Cancel] [⏸️ Turn this rule off] [Delete this rule]
			  ⟨select: Every channel⟩
			  ⟨select: Anyone⟩
			  ⟨select: Which messages⟩
			  ⟨select: Delete after⟩
			  ⟨select: No one⟩
			  [Save changes]"
		`);
		await play(session, [{ click: "Save changes" }]);
		expect((await storedRules(s.guild.id))[2]).toEqual({
			type: "match",
			channels: [],
			users: [],
			roles: [s.muted.id],
			messages: { type: "all" },
			duration: 3600000,
			id: 3,
		});
		// the first card's Edit, then Delete this rule
		await play(session, [{ click: 2 }, { click: "Delete this rule" }]);
		expect(
			((await storedRules(s.guild.id)) as { id: number }[]).map(
				(r) => r.id,
			),
		).toEqual([2, 3, 4, 5]);
	});

	it("rules the panel can't change show as cards that can only be deleted; KNOWN BUG: a reacting rule shows as publishing, and the page repeats the card's Edit", async () => {
		const s = setup();
		const old = [
			// stored by an older bot; none of these delete or publish anything
			{ type: "counting", channel: s.auto.id, duration: 1000, id: 1 },
			{
				type: "channel",
				channel: s.general.id,
				duration: { type: "autoreact", reactions: ["👍"] },
				id: 2,
			},
			// deletes only the messages of members with a role
			{
				type: "channel",
				channel: s.auto.id,
				duration: 60000,
				apply_roles: { exclude: [], include_only: [s.muted.id] },
				id: 3,
			},
		];
		await t.bot.query(
			"insert into guilds (id, prefix, autodelete) values (?, 'ip!', ?)",
			[s.guild.id, JSON.stringify({ rules: old, nextID: 4 })],
		);
		const session = s.deliver();
		await play(session, [open()]);
		expect(shows(session)).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used /autodelete):
			  ## 🧹 Autodelete
			  -# 3 rules
			  🔢 #auto · after 1 second
			  -# Messages that don't count
			  📣 #general · published automatically
			  -# Every new announcement goes to the servers following it
			  #auto · after 1 minute
			  -# Only some roles' messages
			  [‹ All settings]
			  ⟨select: Show the rules for one channel⟩
			  [Edit]
			  [Edit]
			  [Edit]
			  [➕ Add a rule]"
		`);
		await play(session, [{ click: 2 }]);
		expect(shows(session)).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /autodelete):
			  🔢 #auto · after 1 second
			  -# Messages that don't count
			  -# This kind of rule can only be deleted here.
			  [‹ Back] [Delete this rule]
			  [Edit]"
		`);
		await play(session, [{ click: "‹ Back" }, { click: 4 }]);
		expect(shows(session)).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /autodelete):
			  #auto · after 1 minute
			  -# Only some roles' messages
			  -# This kind of rule can only be deleted here.
			  [‹ Back] [Delete this rule]
			  [Edit]"
		`);
		// the third rule queues the delete of a muted member's message only
		const muted = t.discord.userSends(s.auto, s.member, "deleted later");
		t.discord.userSends(s.auto, s.mod, "kept");
		await new Promise((r) => setTimeout(r, 500));
		expect(
			await t.bot.query<{ search: string }>(
				"select search from timed_events where guild_id = ?",
				[s.guild.id],
			),
		).toEqual([{ search: "AUTODELETE:" + muted.id }]);
	});

	it("with three rules or more, a channel menu shows only the rules that delete in one channel", async () => {
		const s = setup();
		const session = s.deliver();
		await play(session, [
			open(),
			...addRuleSteps({ in: ["auto"], after: "1m" }),
			...addRuleSteps({ in: ["general"], after: "1m" }),
			...addRuleSteps({ from: ["mod"], after: "1m" }),
			{
				select: ["auto"],
				placeholder: "Show the rules for one channel",
			},
		]);
		expect(shows(session)).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /autodelete):
			  ## 🧹 Autodelete
			  -# 2 of 3 rules delete in #auto
			  #auto · after 1 minute
			  -# Every message
			  Every channel · after 1 minute
			  -# Every message from @mod
			  [‹ All settings]
			  ⟨select: Show the rules for one channel⟩
			  [Edit]
			  [Edit]
			  [➕ Add a rule]"
		`);
	});

	it("a rule turned off stays on the panel and deletes nothing until it's on again", async () => {
		const s = setup();
		const session = s.deliver();
		await play(session, [
			open(),
			...addRuleSteps({ in: ["auto"], after: "1s" }),
			{ click: "Edit" },
			{ click: "Turn this rule off" },
		]);
		expect(await storedRules(s.guild.id)).toMatchObject([
			{ id: 1, disabled: true },
		]);
		await play(session, [{ click: "‹ Cancel" }]);
		expect(shows(session)).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /autodelete):
			  ## 🧹 Autodelete
			  -# 1 rule
			  ⏸️ **Off** · #auto · after 1 second
			  -# Every message
			  [‹ All settings]
			  [Edit]
			  [➕ Add a rule]"
		`);
		const kept = t.discord.userSends(s.auto, s.member, "kept");
		await expectNotDeleted(kept, 1500);
		await play(session, [
			{ click: "Edit" },
			{ click: "Turn this rule on" },
		]);
		const deleted = t.discord.userSends(s.auto, s.member, "deleted");
		await waitForDelete(deleted);
	});

	describe("who may", () => {
		it("Manage Server and Manage Messages", async () => {
			const s = setup();
			const session = s.deliver();
			await play(session, [open("mod")]);
			expect(shows(session, "mod")).toMatchInlineSnapshot(`
				"inter·punct (only mod, mod used /autodelete):
				  :error: You need the **Manage Server** permission to use /autodelete."
			`);
			await play(session, [open("admin")]);
			expect(shows(session, "admin")).toMatchInlineSnapshot(`
				"inter·punct (only admin, admin used /autodelete):
				  :error: You need the **Manage Messages** permission to use /autodelete."
			`);
			await play(session, [open("admin-mod")]);
			expect(shows(session, "admin-mod")).toContain("## 🧹 Autodelete");
		});
	});

	describe("when inter·punct can't delete", () => {
		it("in a rule's channel: the page and the card say where", async () => {
			const s = setup({ denyBotInAuto: true });
			const session = s.deliver();
			const steps = addRuleSteps({ in: ["auto"], after: "1m" });
			await play(session, [open(), ...steps.slice(0, -1)]);
			expect(shows(session)).toContain(
				"⚠️ I can't delete messages in #auto: give @inter·punct **Manage Messages** there",
			);
			await play(session, steps.slice(-1));
			expect(shows(session)).toMatchInlineSnapshot(`
				"inter·punct (only owner, edited, owner used /autodelete):
				  ## 🧹 Autodelete
				  -# 1 rule
				  #auto · after 1 minute
				  -# Every message
				  ⚠️ I can't delete messages in #auto: give @inter·punct **Manage Messages** there
				  [‹ All settings]
				  [Edit]
				  [➕ Add a rule]"
			`);
		});

		it("anywhere: a rule for every channel says most channels", async () => {
			const s = setup({
				botPermissions:
					ALL_PERMISSIONS &
					~Perm.Administrator &
					~Perm.ManageMessages,
			});
			const session = s.deliver();
			await play(session, [
				open(),
				...addRuleSteps({ from: ["mod"], after: "1m" }),
			]);
			expect(shows(session)).toMatchInlineSnapshot(`
				"inter·punct (only owner, edited, owner used /autodelete):
				  ## 🧹 Autodelete
				  -# 1 rule
				  Every channel · after 1 minute
				  -# Every message from @mod
				  ⚠️ I can't delete messages in most channels: give @inter·punct **Manage Messages**
				  [‹ All settings]
				  [Edit]
				  [➕ Add a rule]"
			`);
		});
	});
});
