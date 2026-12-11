import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import {
	ALL_PERMISSIONS,
	Perm,
	type FakeMessage,
} from "../harness/fake-discord";

const DELETE_ROUTE = "DELETE /channels/:channel_id/messages/:message_id";

describe("autodelete", () => {
	const t = useBot();

	/** Fresh guild: owner runs commands in #config; rules target #auto. */
	function setup() {
		const guild = t.discord.createGuild();
		const config = guild.addChannel("config");
		const auto = guild.addChannel("auto");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		return { guild, config, auto, member, owner: guild.owner };
	}

	async function addRule(
		s: ReturnType<typeof setup>,
		rule: string,
	): Promise<string> {
		const start = t.discord.mark();
		t.discord.userSends(s.config, s.owner, "ip!autodelete add " + rule);
		const reply = await t.discord.waitForBotMessage(s.config, {
			after: start,
		});
		return t.discord.redact(reply.body.content);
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
			"select source, message from error_reports where guild = ? order by id",
			[guildId],
		);
	}

	it("channel rule: confirms, then deletes messages in that channel after the duration", async () => {
		const s = setup();
		expect(await addRule(s, `1s channel <#${s.auto.id}>`))
			.toMatchInlineSnapshot(`
			"<@<user:owner>>, <:success:<id>> These types of messages will be automatically deleted after 1 second.
			> To remove this rule, \`ip!autodelete remove 1\`"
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
		await addRule(s, `1s channel <#${s.auto.id}>`);
		const msg = t.discord.userSends(s.config, s.member, "hello");
		await expectNotDeleted(msg, 1800);
	});

	it("prefix rule", async () => {
		const s = setup();
		expect(await addRule(s, "1s prefix https://tenor.com/"))
			.toMatchInlineSnapshot(`
			"<@<user:owner>>, <:success:<id>> These types of messages will be automatically deleted after 1 second.
			> To remove this rule, \`ip!autodelete remove 1\`"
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
		await addRule(s, `1s user <@${s.member.id}>`);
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
		await addRule(s, `1s role <@&${muted.id}>`);
		const fromMuted = t.discord.userSends(s.auto, mutedUser, "hi");
		const fromMember = t.discord.userSends(s.auto, s.member, "hi");
		await waitForDelete(fromMuted);
		await expectNotDeleted(fromMember, 500);
	});

	it("textonly rule: deletes plain text, keeps links and attachments", async () => {
		const s = setup();
		await addRule(s, `1s textonly <#${s.auto.id}>`);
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
		await addRule(s, `1s channel <#${s.auto.id}>`);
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
		await addRule(s, `2s channel <#${s.auto.id}>`);
		const msg = t.discord.userSends(s.auto, s.member, "important");
		await new Promise((r) => setTimeout(r, 300));
		t.discord.userPins(msg, s.owner);
		await expectNotDeleted(msg, 2500);
	});

	it("requires Manage Channels + Manage Server to add rules", async () => {
		const s = setup();
		const start = t.discord.mark();
		t.discord.userSends(
			s.config,
			s.member,
			`ip!autodelete add 1s channel <#${s.auto.id}>`,
		);
		const reply = await t.discord.waitForBotMessage(s.config, {
			after: start,
		});
		expect(t.discord.redact(reply.body.content)).toMatchInlineSnapshot(
			`"<@<user:member>>, <:error:<id>> You need permisison to \`Manage Channels\` to use this command"`,
		);
	});

	it("a month prints as one month, in the confirmation and the list", async () => {
		// durationFormat is shared with /autodelete (known bugs 16, 17)
		const s = setup();
		expect(await addRule(s, `1mo channel <#${s.auto.id}>`)).toContain(
			"automatically deleted after 1 month.\n",
		);
		await addRule(s, "1y prefix !!");
		const start = t.discord.mark();
		t.discord.userSends(s.config, s.owner, "ip!autodelete list");
		const list = await t.discord.waitForBotMessage(s.config, {
			after: start,
		});
		expect(t.discord.redact(list.body.content)).toMatchInlineSnapshot(`
			"<@<user:owner>>,  Autodelete Rules:
			\`ip!autodelete remove 1\` - Remove messages in <#<channel:auto>> after 1 month
			\`ip!autodelete remove 2\` - Remove messages starting with !! after 1 year"
		`);
	});

	it("lists and removes rules", async () => {
		const s = setup();
		await addRule(s, `1s channel <#${s.auto.id}>`);
		await addRule(s, "5m prefix !!");

		let start = t.discord.mark();
		t.discord.userSends(s.config, s.owner, "ip!autodelete list");
		const list = await t.discord.waitForBotMessage(s.config, {
			after: start,
		});
		expect(t.discord.redact(list.body.content)).toMatchInlineSnapshot(`
			"<@<user:owner>>,  Autodelete Rules:
			\`ip!autodelete remove 1\` - Remove messages in <#<channel:auto>> after 1 second
			\`ip!autodelete remove 2\` - Remove messages starting with !! after 5 minutes"
		`);

		start = t.discord.mark();
		t.discord.userSends(s.config, s.owner, "ip!autodelete remove 1");
		const removed = await t.discord.waitForBotMessage(s.config, {
			after: start,
		});
		expect(t.discord.redact(removed.body.content)).toMatchInlineSnapshot(
			`"<@<user:owner>>, <:success:<id>> Autodelete rule removed"`,
		);

		const msg = t.discord.userSends(s.auto, s.member, "survives now");
		await expectNotDeleted(msg, 1800);
	});

	// ---- behaviour that used to be wrong or noisy ----
	// The fixes are in; these keep them fixed.

	it("channel rule: deletes webhook messages too (PluralKit, crossposts, integrations)", async () => {
		const s = setup();
		await addRule(s, `1s channel <#${s.auto.id}>`);
		const msg = t.discord.webhookSends(
			s.auto,
			"PluralKit proxy",
			"hello from a webhook",
		);
		await waitForDelete(msg);
	});

	it("a role rule doesn't break rule processing for webhook messages (no member)", async () => {
		// Used to throw "Cannot read properties of null (reading 'roles')": the role rule
		// read msg.member!.roles for every message; webhooks have no member.
		const s = setup();
		const someRole = s.guild.addRole("some role");
		await addRule(s, `1s role <@&${someRole.id}>`);
		await addRule(s, `1s channel <#${s.auto.id}>`);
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
		await addRule(s, `1s channel <#${s.auto.id}>`);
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
		await addRule(s, `1s channel <#${s.auto.id}>`);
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
