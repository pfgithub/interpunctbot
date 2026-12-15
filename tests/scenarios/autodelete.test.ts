// Autodelete rules at work: what each kind of rule deletes, what it leaves, and the Discord
// errors it expects. Rules are added on the autodelete panel (autodelete-slash.test.ts).

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { addRuleSteps, type RuleParts } from "../harness/autodelete";
import {
	ALL_PERMISSIONS,
	Perm,
	type FakeMessage,
} from "../harness/fake-discord";
import { lastMessage, panelSession, play } from "../harness/panels";

const DELETE_ROUTE = "DELETE /channels/:channel_id/messages/:message_id";

describe("autodelete", () => {
	const t = useBot();

	/** Fresh guild: owner opens the panel in #config; rules target #auto. */
	function setup() {
		const guild = t.discord.createGuild();
		const config = guild.addChannel("config");
		const auto = guild.addChannel("auto");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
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

	function waitForDelete(msg: FakeMessage, timeout = 5000) {
		return t.discord.waitForCall(
			(c) => c.route === DELETE_ROUTE && c.params.message_id === msg.id,
			{ timeout },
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
		expect(msg.deleted).toBe(false);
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
				  ## 🧹 Autodelete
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
		expect(del.at - sentAt).toBeGreaterThanOrEqual(900);
		expect(msg.deleted).toBe(true);
	});

	it("channel rule: leaves other channels alone", async () => {
		const s = setup();
		await addRule(s, { in: ["auto"], after: "1s" });
		const msg = t.discord.userSends(s.config, s.member, "hello");
		await expectNotDeleted(msg, 1800);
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
			  ## 🧹 Autodelete
			  -# 1 rule
			  Every channel · after 1 second
			  -# Messages starting with \`https://tenor.com/\`
			  [‹ All settings]
			  [Edit]
			  [➕ Add a rule]"
		`);
		const gif = t.discord.userSends(
			s.auto,
			s.member,
			"https://tenor.com/view/abc",
		);
		const other = t.discord.userSends(s.auto, s.member, "not a gif");
		await waitForDelete(gif);
		await expectNotDeleted(other, 500);
	});

	it("user rule", async () => {
		const s = setup();
		const other = t.discord.makeUser("other");
		s.guild.addMember(other);
		s.session.users.set("other", other);
		await addRule(s, { from: ["member"], after: "1s" });
		const fromMember = t.discord.userSends(s.auto, s.member, "hi");
		const fromOther = t.discord.userSends(s.auto, other, "hi");
		await waitForDelete(fromMember);
		await expectNotDeleted(fromOther, 500);
	});

	it("role rule", async () => {
		const s = setup();
		const muted = s.guild.addRole("muted");
		const mutedUser = t.discord.makeUser("muted-user");
		s.guild.addMember(mutedUser, [muted]);
		s.session.roles.set("muted", muted);
		await addRule(s, { from: ["muted"], after: "1s" });
		const fromMuted = t.discord.userSends(s.auto, mutedUser, "hi");
		const fromMember = t.discord.userSends(s.auto, s.member, "hi");
		await waitForDelete(fromMuted);
		await expectNotDeleted(fromMember, 500);
	});

	it("textonly rule: deletes plain text, keeps links and attachments", async () => {
		const s = setup();
		await addRule(s, { in: ["auto"], which: "chat", after: "1s" });
		const text = t.discord.userSends(s.auto, s.member, "just chatting");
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
		await waitForDelete(text);
		await expectNotDeleted(link, 300);
		await expectNotDeleted(image, 0);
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
		await waitForDelete(byMember);
		await expectNotDeleted(byOwner, 300);
	});

	it("pinning a message cancels its pending autodelete", async () => {
		const s = setup();
		await addRule(s, { in: ["auto"], after: "2s" });
		const msg = t.discord.userSends(s.auto, s.member, "important");
		await new Promise((r) => setTimeout(r, 300));
		t.discord.userPins(msg, s.owner);
		await expectNotDeleted(msg, 2500);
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
			  ## 🧹 Autodelete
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
			  ## 🧹 Autodelete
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
			  ## 🧹 Autodelete
			  -# 1 rule
			  Every channel · after 5 minutes
			  -# Messages starting with \`!!\`
			  [‹ All settings]
			  [Edit]
			  [➕ Add a rule]"
		`);

		const msg = t.discord.userSends(s.auto, s.member, "survives now");
		await expectNotDeleted(msg, 1800);
	});

	it("KNOWN BUG: a channel rule the old commands stored skips the channel's threads; the same rule from the panel deletes there", async () => {
		// both show as "#auto · after 1 second" on the panel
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
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		await t.bot.query(
			"insert into guilds (id, prefix, autodelete) values (?, 'ip!', ?)",
			[
				guild.id,
				JSON.stringify({
					rules: [
						{
							type: "channel",
							channel: auto.id,
							duration: 1000,
							id: 1,
						},
						{
							type: "match",
							channels: [other.id],
							users: [],
							roles: [],
							messages: { type: "all" },
							duration: 1000,
							id: 2,
						},
					],
					nextID: 3,
				}),
			],
		);
		t.discord.deliverGuild(guild);
		const inAuto = t.discord.userSends(autoThread, member, "kept");
		const inOther = t.discord.userSends(otherThread, member, "deleted");
		await waitForDelete(inOther);
		await expectNotDeleted(inAuto, 300);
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
		await addRule(s, { in: ["auto"], after: "1s" });
		const msg = t.discord.userSends(
			s.auto,
			s.member,
			"oops, deleting this myself",
		);
		await new Promise((r) => setTimeout(r, 200));
		t.discord.userDeletes(msg);
		const del = await waitForDelete(msg);
		expect(del.status).toBe(404);
		await new Promise((r) => setTimeout(r, 200));
		expect(await errorsFor(s.guild.id)).toEqual([]);
	});

	it("losing Manage Messages after adding a rule is an expected failure, not an error report", async () => {
		// A server that takes away Manage Messages makes every delete fail with Missing Permissions.
		// Pausing the rule after repeated denials is in autodelete-permissions.test.ts.
		const s = setup();
		await addRule(s, { in: ["auto"], after: "1s" });
		const botRole = s.guild.roles.find((r) => r.name === "inter·punct")!;
		s.guild.setRolePermissions(
			botRole,
			ALL_PERMISSIONS & ~Perm.Administrator & ~Perm.ManageMessages,
		);
		const msg = t.discord.userSends(s.auto, s.member, "can't touch this");
		const msg2 = t.discord.userSends(s.auto, s.member, "or this");
		expect((await waitForDelete(msg)).status).toBe(403);
		expect((await waitForDelete(msg2)).status).toBe(403);
		await new Promise((r) => setTimeout(r, 300));
		expect(await errorsFor(s.guild.id)).toEqual([]);
	});
});
