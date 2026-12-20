// Autodelete rules at work: what each kind of rule deletes, what it leaves, and the Discord
// errors it expects. Rules are added on the autodelete panel (autodelete-slash.test.ts).

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import {
	addRuleSteps,
	storedDeleteRule,
	type RuleParts,
	waitForDelete as waitForDeleteOf,
	expectNotDeleted as expectNotDeletedOf,
} from "../harness/features/autodelete";
import {
	ALL_PERMISSIONS,
	Perm,
	type FakeMessage,
} from "../../sim/fake-discord";
import { lastMessage, panelSession, play } from "../harness/features/panels";

describe("autodelete", () => {
	// timers 20× faster: a rule's 1 s takes 0.05 s
	const SCALE = 20;
	const t = useBot({
		timerScale: SCALE,
	});
	const waitForDelete = (msg: FakeMessage, timeout?: number) =>
		waitForDeleteOf(t.discord, msg, timeout);
	const expectNotDeleted = (
		msg: FakeMessage,
		until: Parameters<typeof expectNotDeletedOf>[2],
	) => expectNotDeletedOf(t.discord, msg, until);

	/** Fresh guild: owner opens the panel in #config; rules target #auto. */
	function setup() {
		const guild = t.discord.createGuild();
		const config = guild.addChannel("config");
		const auto = guild.addChannel("auto");
		const member = guild.addUser("member");
		t.discord.deliverGuild(guild);
		const session = panelSession(t.discord, guild);
		return { guild, config, auto, member, owner: guild.owner, session };
	}

	/** Adds a rule on the panel; returns the panel as it shows afterwards. */
	async function addRule(
		s: ReturnType<typeof setup>,
		rule: RuleParts,
	): Promise<string> {
		await play(s.session, [
			{ as: "owner", in: "config", slash: "autodelete" },
			...addRuleSteps(rule),
		]);
		return lastMessage(s.session, "config", "owner");
	}

	async function errorsFor(
		guildId: string,
	): Promise<{ source: string; message: string }[]> {
		return await t.bot.query<{ source: string; message: string }>(
			"select source, message from error_reports where guild_id = ? order by id",
			[guildId],
		);
	}

	it("channel rule: shows on the panel, then deletes messages in that channel after the time", async () => {
		const s = setup();
		expect(await addRule(s, { in: ["auto"], after: "1s" }))
			.toMatchInlineSnapshot(`
				"inter·punct (only owner, edited, owner used /autodelete):
				  ## 🗑️ Autodelete
				  -# 1 rule
				  #auto · after 1 second
				  -# Every message
				  [‹ All settings]
				  [Edit]
				  [➕ Add a rule]"
			`);

		const sentAt = Date.now();
		const msg = t.discord.userSends(s.auto, s.member, "hello");
		const del = await waitForDelete(msg);
		expect(del.status).toBe(204);
		// after the rule's 1 s (0.05 s at this timerScale), not at once
		expect(del.at - sentAt).toBeGreaterThanOrEqual(900 / SCALE);
		expect(msg.deleted).toBe(true);
	});

	it("channel rule: leaves other channels alone", async () => {
		const s = setup();
		await addRule(s, { in: ["auto"], after: "1s" });
		const msg = t.discord.userSends(s.config, s.member, "hello");
		const inAuto = t.discord.userSends(s.auto, s.member, "hello");
		await expectNotDeleted(msg, { after: inAuto });
	});

	it("prefix rule", async () => {
		const s = setup();
		expect(
			await addRule(s, {
				which: { prefixes: ["https://tenor.com/"] },
				after: "1s",
			}),
		).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /autodelete):
			  ## 🗑️ Autodelete
			  -# 1 rule
			  Every channel · after 1 second
			  -# Messages starting with \`https://tenor.com/\`
			  [‹ All settings]
			  [Edit]
			  [➕ Add a rule]"
		`);
		const other = t.discord.userSends(s.auto, s.member, "not a gif");
		const gif = t.discord.userSends(
			s.auto,
			s.member,
			"https://tenor.com/view/abc",
		);
		await expectNotDeleted(other, { after: gif });
	});

	it("user rule", async () => {
		const s = setup();
		const other = t.discord.createUser("other");
		s.guild.addMember(other);
		s.session.users.set("other", other);
		await addRule(s, { from: ["member"], after: "1s" });
		const fromOther = t.discord.userSends(s.auto, other, "hi");
		const fromMember = t.discord.userSends(s.auto, s.member, "hi");
		await expectNotDeleted(fromOther, { after: fromMember });
	});

	it("role rule", async () => {
		const s = setup();
		const muted = s.guild.addRole("muted");
		const mutedUser = t.discord.createUser("muted-user");
		s.guild.addMember(mutedUser, [muted]);
		s.session.roles.set("muted", muted);
		await addRule(s, { from: ["muted"], after: "1s" });
		const fromMember = t.discord.userSends(s.auto, s.member, "hi");
		const fromMuted = t.discord.userSends(s.auto, mutedUser, "hi");
		await expectNotDeleted(fromMember, { after: fromMuted });
	});

	it("chat rule: deletes plain text, keeps links and attachments", async () => {
		const s = setup();
		await addRule(s, { in: ["auto"], which: "chat", after: "1s" });
		const link = t.discord.userSends(
			s.auto,
			s.member,
			"look https://example.com",
		);
		const image = t.discord.userSends(s.auto, s.member, "", {
			attachments: [
				{
					id: "1",
					filename: "a.png",
					size: 1,
					url: "https://cdn.example/a.png",
					proxy_url: "https://cdn.example/a.png",
				},
			],
		});
		const text = t.discord.userSends(s.auto, s.member, "just chatting");
		await expectNotDeleted(link, { after: text });
		await expectNotDeleted(image, { after: text });
	});

	it("{{DoNotDelete}} bypasses the rule for people with Manage Messages", async () => {
		const s = setup();
		await addRule(s, { in: ["auto"], after: "1s" });
		const byOwner = t.discord.userSends(
			s.auto,
			s.owner,
			"keep this {{DoNotDelete}}",
		);
		const byMember = t.discord.userSends(
			s.auto,
			s.member,
			"keep this {{DoNotDelete}}",
		);
		await expectNotDeleted(byOwner, { after: byMember });
	});

	it("pinning a message cancels its pending autodelete", async () => {
		const s = setup();
		// 0.5 s at this timerScale: time enough to pin it first
		await addRule(s, { in: ["auto"], after: "10s" });
		const msg = t.discord.userSends(s.auto, s.member, "important");
		await t.discord.barrier(s.auto);
		t.discord.userPins(msg, s.owner);
		await t.discord.eventsHandled();
		const later = t.discord.userSends(s.auto, s.member, "not pinned");
		await expectNotDeleted(msg, { after: later });
	});

	it("requires Manage Server and Manage Messages to open the panel", async () => {
		const s = setup();
		await play(s.session, [
			{ as: "member", in: "config", slash: "autodelete" },
		]);
		expect(lastMessage(s.session, "config", "member"))
			.toMatchInlineSnapshot(`
			"inter·punct (only member, member used /autodelete):
			  :error: You need the **Manage Server** permission to use /autodelete."
		`);
	});

	it("a month prints as one month, in the confirmation and the list", async () => {
		// durationFormat (known bugs 16, 17)
		const s = setup();
		await addRule(s, { in: ["auto"], after: "1mo" });
		expect(await addRule(s, { which: { prefixes: ["!!"] }, after: "1y" }))
			.toMatchInlineSnapshot(`
				"inter·punct (only owner, edited, owner used /autodelete):
				  ## 🗑️ Autodelete
				  -# 2 rules
				  #auto · after 1 month
				  -# Every message
				  Every channel · after 1 year
				  -# Messages starting with \`!!\`
				  [‹ All settings]
				  [Edit]
				  [Edit]
				  [➕ Add a rule]"
			`);
	});

	it("lists and removes rules", async () => {
		const s = setup();
		await addRule(s, { in: ["auto"], after: "1s" });
		expect(await addRule(s, { which: { prefixes: ["!!"] }, after: "5m" }))
			.toMatchInlineSnapshot(`
				"inter·punct (only owner, edited, owner used /autodelete):
				  ## 🗑️ Autodelete
				  -# 2 rules
				  #auto · after 1 second
				  -# Every message
				  Every channel · after 5 minutes
				  -# Messages starting with \`!!\`
				  [‹ All settings]
				  [Edit]
				  [Edit]
				  [➕ Add a rule]"
			`);

		// the first rule's Edit, then Delete this rule
		await play(s.session, [
			{ click: "Edit", on: { contains: "#auto · after 1 second" } },
			{ click: "Delete this rule" },
		]);
		expect(lastMessage(s.session, "config", "owner"))
			.toMatchInlineSnapshot(`
				"inter·punct (only owner, edited, owner used /autodelete):
				  ## 🗑️ Autodelete
				  -# 1 rule
				  🗑️ Rule deleted.
				  Every channel · after 5 minutes
				  -# Messages starting with \`!!\`
				  [‹ All settings]
				  [↩️ Undo]
				  [Edit]
				  [➕ Add a rule]"
			`);

		const msg = t.discord.userSends(s.auto, s.member, "survives now");
		// no rule is left that would delete a later message
		// outlasts the removed rule's 1 s (0.05 s at this timerScale)
		await expectNotDeleted(msg, { windowMs: 300 });
	});

	it("a rule for a channel also deletes in the channel's threads", async () => {
		const guild = t.discord.createGuild();
		const auto = guild.addChannel("auto");
		const other = guild.addChannel("other");
		const autoThread = guild.addChannel("auto thread", {
			type: 11,
			parent_id: auto.id,
		});
		const otherThread = guild.addChannel("other thread", {
			type: 11,
			parent_id: other.id,
		});
		const member = guild.addUser("member");
		await t.bot.query(
			"insert into guilds (id, prefix, autodelete) values (?, 'ip!', ?)",
			[
				guild.id,
				JSON.stringify({
					rules: [storedDeleteRule(1, 1000, { channels: [auto.id] })],
					nextId: 2,
				}),
			],
		);
		t.discord.deliverGuild(guild);
		const inOther = t.discord.userSends(otherThread, member, "kept");
		const inAuto = t.discord.userSends(autoThread, member, "deleted");
		await expectNotDeleted(inOther, { after: inAuto });
	});

	it("a rule kept to its channels leaves their threads and the channels of a category it names alone", async () => {
		const guild = t.discord.createGuild();
		const category = guild.addChannel("category", { type: 4 });
		const inCategory = guild.addChannel("in category", {
			parent_id: category.id,
		});
		const auto = guild.addChannel("auto");
		const autoThread = guild.addChannel("auto thread", {
			type: 11,
			parent_id: auto.id,
		});
		const member = guild.addUser("member");
		await t.bot.query(
			"insert into guilds (id, prefix, autodelete) values (?, 'ip!', ?)",
			[
				guild.id,
				JSON.stringify({
					rules: [
						storedDeleteRule(1, 1000, {
							channels: [auto.id, category.id],
							exactChannels: true,
						}),
					],
					nextId: 2,
				}),
			],
		);
		t.discord.deliverGuild(guild);
		const inThread = t.discord.userSends(autoThread, member, "kept");
		const inChild = t.discord.userSends(inCategory, member, "kept");
		const inAuto = t.discord.userSends(auto, member, "deleted");
		await expectNotDeleted(inThread, { after: inAuto });
		await expectNotDeleted(inChild, { windowMs: 0 });
	});

	it("a rule that waits longer than a year is left out, not shortened", async () => {
		// reported: the stored rule doesn't fit
		t.bot.allowErrorLogs();
		const guild = t.discord.createGuild();
		const auto = guild.addChannel("auto");
		const member = guild.addUser("member");
		await t.bot.query(
			"insert into guilds (id, prefix, autodelete) values (?, 'ip!', ?)",
			[
				guild.id,
				JSON.stringify({
					rules: [
						storedDeleteRule(1, 1e15),
						storedDeleteRule(2, 2000),
					],
					nextId: 3,
				}),
			],
		);
		t.discord.deliverGuild(guild);
		const msg = t.discord.userSends(auto, member, "deleted after 2 s");
		await waitForDelete(msg);
		const queued = await t.bot.query<{ n: number }>(
			"select count(*) as n from timed_events where guild_id = ?",
			[guild.id],
		);
		// a year away would be stored; the 2 s rule's delete is kept in memory
		expect(Number(queued[0]?.n)).toBe(0);
	});

	// ---- webhooks and expected Discord errors ----

	it("channel rule: deletes webhook messages too (PluralKit, crossposts, integrations)", async () => {
		const s = setup();
		await addRule(s, { in: ["auto"], after: "1s" });
		const msg = t.discord.webhookSends(
			s.auto,
			"PluralKit proxy",
			"hello from a webhook",
		);
		await waitForDelete(msg);
	});

	it("{{DoNotDelete}} from a webhook keeps the message", async () => {
		const s = setup();
		await addRule(s, { in: ["auto"], after: "1s" });
		const kept = t.discord.webhookSends(
			s.auto,
			"Announcements",
			"keep this {{DoNotDelete}}",
		);
		const deleted = t.discord.webhookSends(
			s.auto,
			"Announcements",
			"this one goes",
		);
		await expectNotDeleted(kept, { after: deleted });
	});

	it("a role rule doesn't break rule processing for webhook messages (no member)", async () => {
		// Webhook messages have no member: the role rule must not read one.
		const s = setup();
		const someRole = s.guild.addRole("some role");
		s.session.roles.set("some role", someRole);
		await addRule(s, { from: ["some role"], after: "1s" });
		await addRule(s, { in: ["auto"], after: "1s" });
		const msg = t.discord.webhookSends(
			s.auto,
			"PluralKit proxy",
			"hello from a webhook",
		);
		await waitForDelete(msg);
		expect(await errorsFor(s.guild.id)).toEqual([]);
	});

	it("a message deleted before its autodelete fires is not reported as an error", async () => {
		// Unknown Message (10008) is expected here, not an error to report.
		const s = setup();
		// 0.5 s at this timerScale: time enough to delete it first
		await addRule(s, { in: ["auto"], after: "10s" });
		const msg = t.discord.userSends(
			s.auto,
			s.member,
			"oops, deleting this myself",
		);
		await t.discord.barrier(s.auto);
		t.discord.userDeletes(msg);
		const del = await waitForDelete(msg);
		expect(del.status).toBe(404);
		// the delete has run, and its failure wasn't reported
		const ran = await t.bot.waitForEvent({
			event: "memoryTimedEventRan",
			guild: s.guild.id,
			kind: "delete_message",
		});
		expect(ran).toMatchObject({ ok: true });
		expect(await errorsFor(s.guild.id)).toEqual([]);
	});

	it("losing Manage Messages after adding a rule is an expected failure, not an error report", async () => {
		// A server that takes away Manage Messages makes every delete fail with Missing Permissions.
		// Pausing the rule after repeated denials is in autodelete-permissions.test.ts.
		const s = setup();
		await addRule(s, { in: ["auto"], after: "1s" });
		const botRole = s.guild.botRole;
		s.guild.setRolePermissions(
			botRole,
			ALL_PERMISSIONS & ~Perm.Administrator & ~Perm.ManageMessages,
		);
		const msg = t.discord.userSends(s.auto, s.member, "can't touch this");
		const msg2 = t.discord.userSends(s.auto, s.member, "or this");
		expect((await waitForDelete(msg)).status).toBe(403);
		expect((await waitForDelete(msg2)).status).toBe(403);
		// both deletes have run, and neither failure was reported
		const deleteRun = {
			event: "memoryTimedEventRan",
			guild: s.guild.id,
			kind: "delete_message",
		} as const;
		await t.bot.waitForEvent(deleteRun, { count: 2 });
		const reported = t.bot
			.events()
			.filter(
				(e) =>
					e.event === "memoryTimedEventRan" &&
					e.guild === s.guild.id &&
					!e.ok,
			);
		expect(reported).toEqual([]);
		expect(await errorsFor(s.guild.id)).toEqual([]);
	});
});
