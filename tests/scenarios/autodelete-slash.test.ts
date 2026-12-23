// /autodelete: the panel of the server's autodelete rules (src/bot/features/autodelete/panel.ts).
// Adding a rule from its parts and what that stores, the rules the old commands stored, the
// server's limit, who may open it, what the cards say when inter·punct can't delete, and
// changing, turning off and deleting a rule. The rules at work are in autodelete.test.ts;
// the text command in autodelete-text.test.ts.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import {
	addRuleSteps,
	storedDeleteRule,
	type RuleParts,
	storedRules as storedAutodeleteRules,
	expectNotDeleted as expectNotDeletedOf,
} from "../harness/features/autodelete";
import {
	ALL_PERMISSIONS,
	Perm,
	type FakeMessage,
} from "../../sim/fake-discord";
import { lastMessage, panelSession, play } from "../harness/features/panels";
import { messageTranscript } from "../../sim/flow/view";

/** a guild whose autodelete limit is 1 (seeded) */
const LIMITED = "300000000000000001";

describe("/autodelete", () => {
	const t = useBot({
		seed: async (query) => {
			await query(
				"insert into guilds (id, prefix, autodelete_limit) values (?, 'ip!', 1)",
				[LIMITED],
			);
		},
	});
	const storedRules = (guildId: string) =>
		storedAutodeleteRules(t.bot, guildId);
	const expectNotDeleted = (
		msg: FakeMessage,
		until: Parameters<typeof expectNotDeletedOf>[2],
	) => expectNotDeletedOf(t.discord, msg, until);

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
		const botRole = guild.botRole;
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
		const member = guild.addUser("member", [muted]);
		guild.addUser("admin", [admins]);
		guild.addUser("admin-mod", [admins, mods]);
		const mod = guild.addUser("mod", [mods]);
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
	/** the panel as the owner sees it now (a warning may have come after it) */
	const panel = (session: ReturnType<typeof panelSession>) =>
		session.discord.redact(
			session
				.messagesFor(session.channel("general"), session.user("owner"))
				.map((m) => messageTranscript(session.view(m), session.names()))
				.filter((m) => m.includes("used /autodelete"))
				.at(-1)!,
		);
	/** what the owner's open form is filled with */
	const filled = (session: ReturnType<typeof panelSession>) =>
		session.modals
			.get("owner")!
			.data.components.map((c) => c.component?.value);

	it("registers /autodelete with these options", async () => {
		await t.bot.waitForEvent({ event: "slashCommandsSynced" });
		const posted = t.discord.calls.find(
			(c) =>
				c.route === "POST /applications/:app/commands" &&
				c.body.name === "autodelete",
		);
		// as the sync compares it with Discord's copy (src/bot/slash-sync.ts normalizeOptions):
		// null, false and [] are the same as leaving the field out
		const normalized = JSON.parse(JSON.stringify(posted?.body), (_k, v) =>
			v == null || v === false || (Array.isArray(v) && v.length === 0)
				? undefined
				: v,
		);
		expect(normalized).toMatchSnapshot();
	});

	describe("adding a rule", () => {
		it("a rule can keep to its channels, leaving their threads and a category's channels alone", async () => {
			const s = setup();
			s.guild.addChannel("news", { type: 4 });
			const session = s.deliver();
			await play(session, [
				open(),
				{ click: "Add a rule" },
				{ select: ["auto", "news"], placeholder: "Every channel" },
				{ select: ["Only in these channels"], placeholder: "Threads" },
			]);
			expect(panel(session)).toContain(
				"Deletes every message in #auto, #news after 1 minute. Not in threads.",
			);
			expect(panel(session)).toContain(
				"⚠️ No message is sent right in #news, so the rule deletes nothing there.",
			);
			await play(session, [
				{ select: ["auto"], placeholder: "Every channel" },
				{ click: "Add the rule" },
			]);
			expect(await storedRules(s.guild.id)).toEqual([
				storedDeleteRule(1, 60_000, {
					channels: [s.auto.id],
					exactChannels: true,
				}),
			]);
			expect(shows(session)).toContain(
				"-# Every message · not in threads",
			);
			// back to the threads too
			await play(session, [
				{ click: "Edit" },
				{ select: ["Also in their threads"], placeholder: "Threads" },
				{ click: "Save changes" },
			]);
			expect(await storedRules(s.guild.id)).toEqual([
				storedDeleteRule(1, 60_000, { channels: [s.auto.id] }),
			]);
			expect(shows(session)).not.toContain("not in threads");
		});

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
				  ⟨select: Threads⟩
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
				  ## 🗑️ Autodelete
				  -# 1 rule
				  #auto · after 2 hours
				  -# Messages starting with \`!!\` or \`?\` from @member, @muted, except from @mods
				  [‹ All settings]
				  [Edit]
				  [➕ Add a rule]"
			`);
			expect(await storedRules(s.guild.id)).toEqual([
				storedDeleteRule(1, 2 * 60 * 60 * 1000, {
					channels: [s.auto.id],
					users: [s.member.id],
					roles: [s.muted.id],
					messages: { type: "prefix", prefixes: ["!!", "?"] },
					keepRoles: [s.mods.id],
				}),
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
				storedDeleteRule(1, 1000, {
					roles: [s.muted.id],
					messages: { type: "chat" },
				}),
			]);
			const link = t.discord.userSends(
				s.auto,
				s.member,
				"see https://example.com",
			);
			const owners = t.discord.userSends(s.auto, s.owner, "chatting");
			const chat = t.discord.userSends(s.auto, s.member, "chatting");
			await expectNotDeleted(link, { after: chat });
			await expectNotDeleted(owners, { after: chat });
		});

		it("a rule of no parts would delete everything: it can't be added", async () => {
			const s = setup();
			const session = s.deliver();
			await play(session, [open(), { click: "Add a rule" }]);
			const page = shows(session);
			expect(page).toContain(
				"⚠️ This would delete every message in the server. Choose channels, people or which messages.",
			);
			expect(page).toContain("[Add the rule](off)");
			const r = await session.run({ click: "Add the rule" });
			expect(r.error).toBe("[Add the rule] is disabled");
			expect(await storedRules(s.guild.id)).toEqual([]);
		});

		it("a custom time that isn't a time is kept on the page, and the rule can't be added until it's fixed", async () => {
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
				  :warning: \`soon\` isn't a time of at least a second. Try something like \`90s\`, \`2h 30m\` or \`3 days\`.
				  -# What you typed is kept on the page. Change it there before you save the rule."
			`);
			expect(panel(session)).toMatchInlineSnapshot(`
				"inter·punct (only owner, edited, owner used /autodelete):
				  ## New rule
				  **Delete messages in**
				  -# Channels or categories. None chosen: every channel.
				  **From**
				  -# Users, bots or roles. None chosen: anyone.
				  **Which messages**
				  **Delete after**
				  -# How long a message stays.
				  ⚠️ \`soon\` isn't a time of at least a second. Try something like \`90s\`, \`2h 30m\` or \`3 days\`.
				  **Keep the messages of**
				  -# Members with these roles, like your moderators. None chosen: no one's are kept.
				  Deletes every message in #auto after 1 minute.
				  [‹ Cancel]
				  ⟨select: Every channel⟩
				  ⟨select: Threads⟩
				  ⟨select: Anyone⟩
				  ⟨select: Which messages⟩
				  ⟨select: Delete after⟩
				  ⟨select: No one⟩
				  [Add the rule]"
			`);
			await play(session, [{ click: "Add the rule" }]);
			expect(shows(session)).toMatchInlineSnapshot(`
				"inter·punct (only owner, owner used a component):
				  :warning: \`soon\` isn't a time of at least a second. Try something like \`90s\`, \`2h 30m\` or \`3 days\`."
			`);
			expect(await storedRules(s.guild.id)).toEqual([]);
			await play(session, [
				{ select: ["Custom…"], placeholder: "Delete after" },
			]);
			expect(filled(session)).toEqual(["soon"]);
			await play(session, [
				{ submit: { "Delete after": "90s" } },
				{ click: "Add the rule" },
			]);
			expect(await storedRules(s.guild.id)).toMatchObject([
				{ channels: [s.auto.id], afterMs: 90_000 },
			]);
		});

		it("a custom time over a year is kept on the page; a time from the menu replaces it", async () => {
			const s = setup();
			const session = s.deliver();
			await play(session, [
				open(),
				{ click: "Add a rule" },
				{ select: ["auto"], placeholder: "Every channel" },
				{ select: ["Custom…"], placeholder: "Delete after" },
				{ submit: { "Delete after": "300000000 years" } },
			]);
			expect(shows(session)).toMatchInlineSnapshot(`
				"inter·punct (only owner, owner used a component):
				  :warning: A rule can wait at most a year. Try a shorter time.
				  -# What you typed is kept on the page. Change it there before you save the rule."
			`);
			expect(panel(session)).toContain(
				"⚠️ A rule can wait at most a year. Try a shorter time.",
			);
			await play(session, [
				{ select: ["Custom…"], placeholder: "Delete after" },
			]);
			expect(filled(session)).toEqual(["300000000 years"]);
			session.dismiss("owner");
			await play(session, [
				{ select: ["1 hour"], placeholder: "Delete after" },
			]);
			expect(panel(session)).not.toContain("⚠️");
			await play(session, [{ click: "Add the rule" }]);
			expect(await storedRules(s.guild.id)).toMatchObject([
				{ channels: [s.auto.id], afterMs: 3_600_000 },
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
				  :warning: A server can have 1 rule. Delete the ones you don't use, or ask on [the support server](<https://interpunct.info/support>)."
			`);
			expect(await storedRules(s.guild.id)).toHaveLength(1);
		});
	});

	it("rules with many prefixes show a few of them", async () => {
		const s = setup();
		// an older rule with more prefixes than the form takes, one of them long
		const prefixes = [
			"x".repeat(100),
			...Array.from({ length: 299 }, (_, i) => `p${i}`),
		];
		await t.bot.query(
			"insert into guilds (id, prefix, autodelete) values (?, 'ip!', ?)",
			[
				s.guild.id,
				JSON.stringify({
					rules: [
						storedDeleteRule(1, 1000, {
							messages: { type: "prefix", prefixes },
						}),
						storedDeleteRule(2, 1000, {
							messages: { type: "prefix", prefixes },
						}),
					],
					nextId: 3,
				}),
			],
		);
		const session = s.deliver();
		await play(session, [open()]);
		expect(shows(session)).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used /autodelete):
			  ## 🗑️ Autodelete
			  -# 2 rules
			  Every channel · after 1 second
			  -# Messages starting with \`xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx…\` or \`p0\` or \`p1\` and 297 more
			  Every channel · after 1 second
			  -# Messages starting with \`xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx…\` or \`p0\` or \`p1\` and 297 more
			  [‹ All settings]
			  [Edit]
			  [Edit]
			  [➕ Add a rule]"
		`);
		await play(session, [{ click: 2 }]);
		expect(shows(session)).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /autodelete):
			  ## Change the rule
			  **Delete messages in**
			  -# Channels or categories. None chosen: every channel.
			  **From**
			  -# Users, bots or roles. None chosen: anyone.
			  **Which messages**
			  -# Starting with \`xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx…\` or \`p0\` or \`p1\` or \`p2\` or \`p3\` and 295 more
			  [collapsible: All 300 texts]
			  -# Starting with \`xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx…\` or \`p0\` or \`p1\` or \`p2\` or \`p3\` or \`p4\` or \`p5\` or \`p6\` or \`p7\` or \`p8\` or \`p9\` or \`p10\` or \`p11\` or \`p12\` or \`p13\` or \`p14\` or \`p15\` or \`p16\` or \`p17\` or \`p18\` or \`p19\` or \`p20\` or \`p21\` or \`p22\` or \`p23\` and 275 more
			  **Delete after**
			  -# How long a message stays.
			  **Keep the messages of**
			  -# Members with these roles, like your moderators. None chosen: no one's are kept.
			  Deletes messages starting with \`xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx…\` or \`p0\` or \`p1\` and 297 more in every channel after 1 second.
			  [‹ Cancel] ⟨⋯ [⏸️ Turn this rule off] [🗑️ Delete this rule]⟩
			  ⟨select: Every channel⟩
			  ⟨select: Anyone⟩
			  ⟨select: Which messages⟩
			  [Change]
			  ⟨select: Delete after⟩
			  ⟨select: No one⟩
			  [Save changes]"
		`);
	});

	it("Change on a stored rule with more prefixes than the form holds says so, instead of opening the form", async () => {
		const s = setup();
		const prefixes = Array.from({ length: 300 }, (_, i) => `prefix${i}`);
		await t.bot.query(
			"insert into guilds (id, prefix, autodelete) values (?, 'ip!', ?)",
			[
				s.guild.id,
				JSON.stringify({
					rules: [
						storedDeleteRule(1, 1000, {
							messages: { type: "prefix", prefixes },
						}),
					],
					nextId: 2,
				}),
			],
		);
		const session = s.deliver();
		await play(session, [open(), { click: "Edit" }, { click: "Change" }]);
		expect(session.modals.has("owner")).toBe(false);
		expect(shows(session)).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used a component):
			  :warning: This rule has 300 texts to start with, more than the form holds. To change them, add a new rule and delete this one."
		`);
	});

	it("more texts than a rule takes are kept on the page, and the rule can't be saved until they're fewer", async () => {
		const s = setup();
		await t.bot.query(
			"insert into guilds (id, prefix, autodelete) values (?, 'ip!', ?)",
			[
				s.guild.id,
				JSON.stringify({
					rules: [
						storedDeleteRule(1, 1000, {
							messages: { type: "prefix", prefixes: ["!a"] },
						}),
					],
					nextId: 2,
				}),
			],
		);
		const session = s.deliver();
		await play(session, [open(), { click: "Edit" }]);
		const tooMany = Array.from({ length: 26 }, (_, i) => `!${i}`);
		await play(session, [
			{ click: "Change" },
			{ submit: { "Starting with": tooMany.join("\n") } },
		]);
		expect(shows(session)).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used a component):
			  :warning: A rule can have at most 25 texts to start with, and you typed 26. Put the others in another rule.
			  -# What you typed is kept on the page. Change it there before you save the rule."
		`);
		expect(panel(session)).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /autodelete):
			  ## Change the rule
			  **Delete messages in**
			  -# Channels or categories. None chosen: every channel.
			  **From**
			  -# Users, bots or roles. None chosen: anyone.
			  **Which messages**
			  -# Starting with \`!0\` or \`!1\` or \`!2\` or \`!3\` or \`!4\` and 21 more
			  [collapsible: All 26 texts]
			  -# Starting with \`!0\` or \`!1\` or \`!2\` or \`!3\` or \`!4\` or \`!5\` or \`!6\` or \`!7\` or \`!8\` or \`!9\` or \`!10\` or \`!11\` or \`!12\` or \`!13\` or \`!14\` or \`!15\` or \`!16\` or \`!17\` or \`!18\` or \`!19\` or \`!20\` or \`!21\` or \`!22\` or \`!23\` or \`!24\` and 1 more
			  ⚠️ A rule can have at most 25 texts to start with, and you typed 26. Put the others in another rule.
			  **Delete after**
			  -# How long a message stays.
			  **Keep the messages of**
			  -# Members with these roles, like your moderators. None chosen: no one's are kept.
			  Deletes messages starting with \`!0\` or \`!1\` or \`!2\` and 23 more in every channel after 1 second.
			  [‹ Cancel] ⟨⋯ [⏸️ Turn this rule off] [🗑️ Delete this rule]⟩
			  ⟨select: Every channel⟩
			  ⟨select: Anyone⟩
			  ⟨select: Which messages⟩
			  [Change]
			  ⟨select: Delete after⟩
			  ⟨select: No one⟩
			  [Save changes]"
		`);
		await play(session, [{ click: "Save changes" }]);
		expect(shows(session)).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used a component):
			  :warning: A rule can have at most 25 texts to start with, and you typed 26. Put the others in another rule."
		`);
		expect(await storedRules(s.guild.id)).toMatchObject([
			{ messages: { type: "prefix", prefixes: ["!a"] } },
		]);
		await play(session, [{ click: "Change" }]);
		expect(filled(session)).toEqual([tooMany.join("\n")]);
		await play(session, [
			{ submit: { "Starting with": tooMany.slice(1).join("\n") } },
			{ click: "Save changes" },
		]);
		expect(await storedRules(s.guild.id)).toMatchObject([
			{ messages: { type: "prefix", prefixes: tooMany.slice(1) } },
		]);
	});

	it("stored rules show as cards and open on the rule page; saving one unchanged keeps it", async () => {
		const s = setup();
		const rules = [
			storedDeleteRule(1, 1000, { channels: [s.auto.id] }),
			storedDeleteRule(2, 86400000, {
				messages: { type: "prefix", prefixes: ["!!"] },
			}),
			storedDeleteRule(3, 3600000, { roles: [s.muted.id] }),
			storedDeleteRule(4, 7200000, { users: [s.mod.id] }),
			storedDeleteRule(5, 10000, {
				channels: [s.general.id],
				messages: { type: "chat" },
			}),
		];
		await t.bot.query(
			"insert into guilds (id, prefix, autodelete) values (?, 'ip!', ?)",
			[s.guild.id, JSON.stringify({ rules, nextId: 6 })],
		);
		const session = s.deliver();
		await play(session, [open()]);
		expect(shows(session)).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used /autodelete):
			  ## 🗑️ Autodelete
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
			  [‹ Cancel] ⟨⋯ [⏸️ Turn this rule off] [🗑️ Delete this rule]⟩
			  ⟨select: Every channel⟩
			  ⟨select: Anyone⟩
			  ⟨select: Which messages⟩
			  ⟨select: Delete after⟩
			  ⟨select: No one⟩
			  [Save changes]"
		`);
		await play(session, [{ click: "Save changes" }]);
		expect((await storedRules(s.guild.id))[2]).toEqual(rules[2]);
		// the first card's Edit, then Delete this rule
		await play(session, [{ click: 2 }, { click: "Delete this rule" }]);
		expect(
			((await storedRules(s.guild.id)) as { id: number }[]).map(
				(r) => r.id,
			),
		).toEqual([2, 3, 4, 5]);
		// the list says so, with Undo, which puts it back in its place
		expect(shows(session)).toContain("🗑️ Rule deleted.");
		expect(shows(session)).toContain("[↩️ Undo]");
		await play(session, [{ click: "↩️ Undo" }]);
		expect(await storedRules(s.guild.id)).toEqual(rules);
		expect(shows(session)).not.toContain("Rule deleted");
	});

	it("rules the panel can't change show as cards that can only be deleted", async () => {
		const s = setup();
		const rules = [
			// an older bot's rules that do nothing
			{
				type: "inert",
				id: 1,
				stored: {
					type: "counting",
					channel: s.auto.id,
					duration: 1000,
				},
			},
			{
				type: "inert",
				id: 2,
				stored: {
					type: "channel",
					channel: s.general.id,
					duration: { type: "autoreact", reactions: ["👍"] },
				},
			},
			// deletes only the messages of members with a role
			storedDeleteRule(3, 60000, {
				channels: [s.auto.id],
				onlyRoles: [s.muted.id],
			}),
		];
		await t.bot.query(
			"insert into guilds (id, prefix, autodelete) values (?, 'ip!', ?)",
			[s.guild.id, JSON.stringify({ rules, nextId: 4 })],
		);
		const session = s.deliver();
		await play(session, [open()]);
		expect(shows(session)).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used /autodelete):
			  ## 🗑️ Autodelete
			  -# 3 rules
			  💤 Does nothing
			  -# A kind of rule inter·punct doesn't run. Delete it
			  💤 Does nothing
			  -# A kind of rule inter·punct doesn't run. Delete it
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
			  💤 Does nothing
			  -# A kind of rule inter·punct doesn't run. Delete it
			  -# This kind of rule can only be deleted here.
			  [‹ Back] [Delete this rule]"
		`);
		await play(session, [{ click: "‹ Back" }, { click: 4 }]);
		expect(shows(session)).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /autodelete):
			  #auto · after 1 minute
			  -# Only some roles' messages
			  -# This kind of rule can only be deleted here.
			  [‹ Back] [Delete this rule]"
		`);
		// the third rule queues the delete of a muted member's message only
		const muted = t.discord.userSends(s.auto, s.member, "deleted later");
		t.discord.userSends(s.auto, s.mod, "kept");
		// handled, autodelete's hook included
		await t.discord.barrier(s.auto);
		expect(
			await t.bot.query<{ key: string }>(
				"select key from timed_events where guild_id = ?",
				[s.guild.id],
			),
		).toEqual([{ key: "AUTODELETE:" + muted.id }]);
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
			  ## 🗑️ Autodelete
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

	it("more than five rules: pages, and a new rule shows on the last page", async () => {
		const s = setup();
		const rules = [1, 2, 3, 4, 5, 6].map((id) =>
			storedDeleteRule(id, id * 1000, { channels: [s.auto.id] }),
		);
		await t.bot.query(
			"insert into guilds (id, prefix, autodelete) values (?, 'ip!', ?)",
			[s.guild.id, JSON.stringify({ rules, nextId: 7 })],
		);
		const session = s.deliver();
		await play(session, [open()]);
		expect(shows(session)).toContain(
			"[◀️ Previous](off) [Page 1 of 2](off) [▶️ Next]",
		);
		expect(shows(session)).toContain("#auto · after 5 seconds");
		expect(shows(session)).not.toContain("#auto · after 6 seconds");
		await play(session, [{ click: "Next" }]);
		expect(shows(session)).toContain(
			"[◀️ Previous] [Page 2 of 2](off) [▶️ Next](off)",
		);
		expect(shows(session)).toContain("#auto · after 6 seconds");
		await play(session, [
			{ click: "Previous" },
			...addRuleSteps({ in: ["general"], after: "1m" }),
		]);
		expect(shows(session)).toContain("[Page 2 of 2](off)");
		expect(shows(session)).toContain("#general · after 1 minute");
	});

	it("a rule deleted elsewhere meanwhile: Save, Turn off and Edit say so", async () => {
		const s = setup();
		const rules = [1, 2, 3].map((id) =>
			storedDeleteRule(id, id * 1000, { channels: [s.auto.id] }),
		);
		await t.bot.query(
			"insert into guilds (id, prefix, autodelete) values (?, 'ip!', ?)",
			[s.guild.id, JSON.stringify({ rules, nextId: 4 })],
		);
		const session = s.deliver();
		/** admin-mod deletes the first rule from their own panel */
		const deleteFirst = [
			open("admin-mod"),
			{ as: "admin-mod", in: "general", click: 2 },
			{ as: "admin-mod", in: "general", click: "Delete this rule" },
		];
		const gone =
			"inter·punct (only owner, owner used a component):\n" +
			"  :warning: That rule was deleted already.";
		await play(session, [open(), { click: 2 }, ...deleteFirst]);
		await play(session, [
			{ as: "owner", in: "general", click: "Save changes" },
		]);
		expect(shows(session)).toBe(gone);
		expect(await storedRules(s.guild.id)).toHaveLength(2);

		await play(session, [
			{ as: "owner", in: "general", click: 2 },
			...deleteFirst,
		]);
		await play(session, [
			{ as: "owner", in: "general", click: "Turn this rule off" },
		]);
		expect(shows(session)).toBe(gone);
		expect(await storedRules(s.guild.id)).toHaveLength(1);

		await play(session, [...deleteFirst]);
		await play(session, [{ as: "owner", in: "general", click: 2 }]);
		expect(shows(session)).toBe(gone);
		expect(await storedRules(s.guild.id)).toEqual([]);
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
			  ## 🗑️ Autodelete
			  -# 1 rule
			  ⏸️ **Off** · #auto · after 1 second
			  -# Every message
			  [‹ All settings]
			  [Edit]
			  [➕ Add a rule]"
		`);
		const kept = t.discord.userSends(s.auto, s.member, "kept");
		// handled while the rule is off
		await t.discord.barrier(s.auto);
		await play(session, [
			{ click: "Edit" },
			{ click: "Turn this rule on" },
		]);
		const deleted = t.discord.userSends(s.auto, s.member, "deleted");
		await expectNotDeleted(kept, { after: deleted });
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
			expect(shows(session, "admin-mod")).toContain("## 🗑️ Autodelete");
		});
	});

	describe("when inter·punct can't delete", () => {
		it("in a rule's channel: the page and the card say where", async () => {
			const s = setup({ denyBotInAuto: true });
			const session = s.deliver();
			const steps = addRuleSteps({ in: ["auto"], after: "1m" });
			await play(session, [open(), ...steps.slice(0, -1)]);
			expect(shows(session)).toContain(
				"⚠️ Can't delete messages in #auto. Give @inter·punct **Manage Messages** there",
			);
			await play(session, steps.slice(-1));
			expect(shows(session)).toMatchInlineSnapshot(`
				"inter·punct (only owner, edited, owner used /autodelete):
				  ## 🗑️ Autodelete
				  -# 1 rule · ⚠️ 1 needs fixing
				  #auto · after 1 minute
				  -# Every message
				  ⚠️ Can't delete messages in #auto. Give @inter·punct **Manage Messages** there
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
				  ## 🗑️ Autodelete
				  -# 1 rule · ⚠️ 1 needs fixing
				  Every channel · after 1 minute
				  -# Every message from @mod
				  ⚠️ Can't delete messages in most channels. Give @inter·punct **Manage Messages**
				  [‹ All settings]
				  [Edit]
				  [➕ Add a rule]"
			`);
		});
	});
});
