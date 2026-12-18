// /autopublish: the autodelete panel's publishing page, a menu of the announcement channels
// whose new messages are published (a rule each, stored with the autodelete rules). Who may
// open it, the menu saving the rules, the rules at work and what they skip, and their cards
// on the autodelete panel, whose Edit opens the page.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { lastMessage, panelSession, play } from "../harness/features/panels";
import { Perm } from "../../sim/fake-discord";
import {
	storedDeleteRule,
	storedRules as storedAutodeleteRules,
	waitForDelete,
} from "../harness/features/autodelete";
import { sleep } from "../../src/lib/sleep";
import { ROUTES } from "../../sim/fake-discord/route-names";

/** a guild whose autodelete limit is 1 (seeded) */
const LIMITED = "300000000000000003";

describe("/autopublish", () => {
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

	function setup(
		opts: {
			id?: string;
			botPermissions?: bigint;
			/** an overwrite denying the bot Manage Messages in #news */
			denyBotInNews?: boolean;
		} = {},
	) {
		const guild = t.discord.createGuild({
			id: opts.id,
			botPermissions: opts.botPermissions,
		});
		const botRole = guild.botRole;
		const general = guild.addChannel("general");
		const news = guild.addChannel("news", {
			type: 5,
			overwrites: opts.denyBotInNews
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
		const updates = guild.addChannel("updates", { type: 5 });
		const admins = guild.addRole("admins", Perm.ManageGuild);
		const mods = guild.addRole("mods", Perm.ManageMessages);
		const member = guild.addUser("member");
		const admin = guild.addUser("admin", [admins]);
		const adminMod = guild.addUser("admin-mod", [admins, mods]);
		const mod = guild.addUser("mod", [mods]);
		t.discord.deliverGuild(guild);
		return {
			guild,
			general,
			news,
			updates,
			member,
			admin,
			adminMod,
			mod,
			owner: guild.owner,
		};
	}

	/** `user` opens /autopublish in #general: the page, as `user` sees it. */
	async function open(
		s: ReturnType<typeof setup>,
		user = "owner",
	): Promise<{ session: ReturnType<typeof panelSession>; page: string }> {
		const session = panelSession(t.discord, s.guild);
		await play(session, [
			{ as: user, in: "general", slash: "autopublish" },
		]);
		return { session, page: lastMessage(session, "general", user) };
	}
	/** Chooses `channels` in the page's menu (the menu's whole value), as the owner. */
	async function choose(
		session: ReturnType<typeof panelSession>,
		channels: string[],
	): Promise<string> {
		await play(session, [
			{
				as: "owner",
				in: "general",
				select: channels,
				placeholder: "Choose announcement channels",
			},
		]);
		return lastMessage(session, "general", "owner");
	}
	/** A publish rule for #news, stored as the page stores it, with `more` rules after it. */
	async function storePublish(
		s: ReturnType<typeof setup>,
		more: unknown[] = [],
	) {
		await t.bot.query(
			"insert into guilds (id, prefix, autodelete) values (?, 'ip!', ?) on conflict (id) do update set autodelete = excluded.autodelete",
			[
				s.guild.id,
				JSON.stringify({
					rules: [
						{
							type: "publish",
							id: 1,
							channel: s.news.id,
							disabled: false,
						},
						...more,
					],
					nextId: 2 + more.length,
				}),
			],
		);
	}
	async function errorsFor(
		guildId: string,
	): Promise<{ source: string; message: string }[]> {
		return await t.bot.query<{ source: string; message: string }>(
			"select source, message from error_reports where guild_id = ? order by id",
			[guildId],
		);
	}

	it("registers /autopublish, a command without options", async () => {
		await t.bot.waitForEvent({ event: "slashCommandsSynced" });
		const posted = t.discord.calls.find(
			(c) =>
				c.route === "POST /applications/:app/commands" &&
				c.body.name === "autopublish",
		);
		expect(posted?.body.description).toMatchInlineSnapshot(
			`"Publish every new message in announcement channels to the servers that follow them."`,
		);
		expect(posted?.body.options ?? []).toEqual([]);
		expect(posted?.body.default_member_permissions).toBe("8224");
	});

	it("opens the publishing page privately; choosing channels saves a rule for each, which publishes every new message", async () => {
		const s = setup();
		const { session, page } = await open(s);
		expect(page).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used /autopublish):
			  ## 📣 Publish announcements
			  -# Every new message in these announcement channels is published to the servers that follow them, the moment it's sent. Messages someone published already are skipped.
			  Nothing is published automatically: choose channels below.
			  [‹ Back]
			  ⟨select: Choose announcement channels⟩"
		`);
		expect(await choose(session, ["news", "updates"]))
			.toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /autopublish):
			  ## 📣 Publish announcements
			  -# Every new message in these announcement channels is published to the servers that follow them, the moment it's sent. Messages someone published already are skipped.
			  Published: #news, #updates
			  [‹ Back]
			  ⟨select: Choose announcement channels⟩"
		`);
		expect(await storedRules(s.guild.id)).toEqual([
			{ type: "publish", id: 1, channel: s.news.id, disabled: false },
			{ type: "publish", id: 2, channel: s.updates.id, disabled: false },
		]);
		const msg = t.discord.userSends(s.news, s.member, "big news");
		const cp = await t.discord.waitForCall(
			(c) => c.route === ROUTES.crosspost && c.params.message === msg.id,
		);
		expect(cp.status).toBe(200);
		expect(msg.flags & 1).toBe(1);

		// taking #news out of the menu deletes its rule
		expect(await choose(session, ["updates"])).toContain(
			"Published: #updates",
		);
		expect(await storedRules(s.guild.id)).toEqual([
			{ type: "publish", id: 2, channel: s.updates.id, disabled: false },
		]);
		const after = t.discord.userSends(s.news, s.member, "not published");
		await t.discord.barrier(s.news);
		expect(
			t.discord.calls.filter(
				(c) =>
					c.route === ROUTES.crosspost &&
					c.params.message === after.id,
			),
		).toEqual([]);
	});

	it("a message that's already published is not reported as an error", async () => {
		// "This message has already been crossposted." (40033) is expected, not an error.
		const s = setup();
		await storePublish(s);
		const msg = t.discord.userSends(s.news, s.member, "already out", {
			flags: 1,
		});
		const cp = await t.discord.waitForCall(
			(c) => c.route === ROUTES.crosspost && c.params.message === msg.id,
		);
		expect(cp.status).toBe(400);
		await sleep(200);
		expect(await errorsFor(s.guild.id)).toEqual([]);
	});

	it("a pin's system message is not crossposted (Discord refuses system messages)", async () => {
		const s = setup();
		await storePublish(s);
		const msg = t.discord.userSends(s.news, s.member, "big news");
		await t.discord.waitForCall(
			(c) => c.route === ROUTES.crosspost && c.params.message === msg.id,
		);
		const start = t.discord.mark();
		const notice = t.discord.userPins(msg, s.owner);
		// a message sent after the notice is crossposted, so the notice has been read
		const after = t.discord.userSends(s.news, s.member, "more news");
		await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.crosspost && c.params.message === after.id,
			{ after: start },
		);
		expect(
			t.discord.callsSince(
				start,
				(c) =>
					c.route === ROUTES.crosspost &&
					c.params.message === notice.id,
			),
		).toEqual([]);
	});

	it("an unexpected refusal is reported, and the channel's delete rules still run", async () => {
		const s = setup();
		await storePublish(s, [
			storedDeleteRule(2, 500, { channels: [s.news.id] }),
		]);
		t.bot.allowErrorLogs();
		t.discord.refuseRoutes.set(ROUTES.crosspost, 1);
		const refused = t.discord.userSends(s.news, s.member, "refused");
		await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.crosspost && c.params.message === refused.id,
		);
		await waitForDelete(t.discord, refused);
		await t.bot.waitForEvent({
			event: "errorReportSaved",
			guild: s.guild.id,
			source: "MessageCreate",
		});
		expect((await errorsFor(s.guild.id)).map((e) => e.source)).toEqual([
			"MessageCreate",
		]);
	});

	it("without Manage Messages in the channel: nothing is tried or reported, and the page says what to fix", async () => {
		const s = setup({ denyBotInNews: true });
		await storePublish(s);
		const msg = t.discord.userSends(s.news, s.member, "big news");
		await t.discord.barrier(s.news);
		await sleep(200);
		expect(
			t.discord.calls.filter(
				(c) =>
					c.route === ROUTES.crosspost && c.params.message === msg.id,
			),
		).toEqual([]);
		expect(await errorsFor(s.guild.id)).toEqual([]);
		expect((await open(s)).page).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used /autopublish):
			  ## 📣 Publish announcements
			  -# Every new message in these announcement channels is published to the servers that follow them, the moment it's sent. Messages someone published already are skipped.
			  Published: #news
			  ⚠️ I can't publish others' messages in #news: give @inter·punct **Manage Messages** there
			  [‹ Back]
			  ⟨select: Choose announcement channels⟩"
		`);
	});

	it("a channel deleted, or made a text channel, since: the page and the rule's card say so", async () => {
		const s = setup();
		await storePublish(s, [
			{ type: "publish", id: 2, channel: s.updates.id, disabled: false },
		]);
		t.discord.userDeletesChannel(s.news);
		s.guild.setChannelType(s.updates, 0);
		await sleep(200);
		expect((await open(s)).page).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used /autopublish):
			  ## 📣 Publish announcements
			  -# Every new message in these announcement channels is published to the servers that follow them, the moment it's sent. Messages someone published already are skipped.
			  Published: #news, #updates
			  ⚠️ That channel is gone: remove it from the list
			  ⚠️ #updates isn't an announcement channel any more: messages there can't be published
			  [‹ Back]
			  ⟨select: Choose announcement channels⟩"
		`);
		const session = panelSession(t.discord, s.guild);
		await play(session, [
			{ as: "owner", in: "general", slash: "autodelete" },
		]);
		expect(lastMessage(session, "general", "owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used /autodelete):
			  ## 🗑️ Autodelete
			  -# 2 rules · ⚠️ 2 need fixing
			  📣 #news · published automatically
			  -# Every new message goes to the servers following it
			  ⚠️ That channel is gone: remove it from the list
			  📣 #updates · published automatically
			  -# Every new message goes to the servers following it
			  ⚠️ #updates isn't an announcement channel any more: messages there can't be published
			  [‹ All settings]
			  [Edit]
			  [Edit]
			  [➕ Add a rule] [📣 Publish announcements]"
		`);
	});

	it("shows on the autodelete panel; its Edit opens the publishing page", async () => {
		const s = setup();
		await storePublish(s);
		const session = panelSession(t.discord, s.guild);
		await play(session, [
			{ as: "owner", in: "general", slash: "autodelete" },
		]);
		expect(lastMessage(session, "general", "owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used /autodelete):
			  ## 🗑️ Autodelete
			  -# 1 rule
			  📣 #news · published automatically
			  -# Every new message goes to the servers following it
			  [‹ All settings]
			  [Edit]
			  [➕ Add a rule] [📣 Publish announcements]"
		`);
		await play(session, [{ click: "Edit" }]);
		expect(lastMessage(session, "general", "owner")).toContain(
			"Publish announcements",
		);
		expect(await choose(session, [])).toContain(
			"Nothing is published automatically",
		);
		await play(session, [{ click: "‹ Back" }]);
		expect(lastMessage(session, "general", "owner")).toContain(
			"No rules yet.",
		);
		expect(await storedRules(s.guild.id)).toEqual([]);
	});

	it("choosing more channels than the server's limit adds what fits and says why", async () => {
		const s = setup({ id: LIMITED });
		const { session } = await open(s);
		expect(await choose(session, ["news", "updates"]))
			.toMatchInlineSnapshot(`
				"inter·punct (only owner, owner used a component):
				  :warning: A server can have 1 rule: delete the ones you don't use, or ask on [the support server](<https://interpunct.info/support>)."
			`);
		expect(await storedRules(s.guild.id)).toHaveLength(1);
	});

	it("needs Manage Server and Manage Messages", async () => {
		const s = setup();
		const says = async (user: string) => {
			const session = panelSession(t.discord, s.guild);
			await play(session, [
				{ as: user, in: "general", slash: "autopublish" },
			]);
			return lastMessage(session, "general", user);
		};
		expect(await says("mod")).toContain(
			"You need the **Manage Server** permission",
		);
		expect(await says("admin")).toContain(
			"You need the **Manage Messages** permission",
		);
		expect(await says("admin-mod")).toContain("Publish announcements");
	});
});
