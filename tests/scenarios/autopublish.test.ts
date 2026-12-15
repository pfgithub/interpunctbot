// /autopublish add: a rule (stored with the autodelete rules) that publishes every new
// message in an announcement channel. Who may add one, what it answers, the rule at work,
// and its card on the autodelete panel, where it's deleted.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { lastMessage, panelSession, play } from "../harness/panels";
import {
	ALL_PERMISSIONS,
	Perm,
	type FakeChannel,
	type FakeUser,
} from "../harness/fake-discord";
import {
	storedDeleteRule,
	storedRules as storedAutodeleteRules,
	waitForDelete,
} from "../harness/autodelete";
import { sleep } from "../../src/lib/sleep";
import { sub } from "../harness/slash-options";
import { ROUTES } from "../harness/route-names";

const EPHEMERAL = 1 << 6;
/** a guild whose autodelete limit is 1 (seeded) */
const LIMITED = "300000000000000003";

const chan = (name: string, value: string) => ({ type: 7, name, value });

describe("/autopublish", () => {
	const t = useBot({
		beforeStart: async (query) => {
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
		const botRole = guild.roles.find((r) => r.name === "inter·punct")!;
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
		const admins = guild.addRole("admins", Perm.ManageGuild);
		const mods = guild.addRole("mods", Perm.ManageMessages);
		const member = t.discord.createUser("member");
		guild.addMember(member);
		const admin = t.discord.createUser("admin");
		guild.addMember(admin, [admins]);
		const adminMod = t.discord.createUser("admin-mod");
		guild.addMember(adminMod, [admins, mods]);
		const mod = t.discord.createUser("mod");
		guild.addMember(mod, [mods]);
		t.discord.deliverGuild(guild);
		return {
			guild,
			general,
			news,
			member,
			admin,
			adminMod,
			mod,
			owner: guild.owner,
		};
	}

	async function run(
		channel: FakeChannel,
		user: FakeUser,
		target: FakeChannel,
	): Promise<any> {
		const ix = t.discord.slashCommand(channel, user, "autopublish", [
			sub("add", [chan("channel", target.id)]),
		]);
		return await t.discord.waitForInteractionResponse(ix);
	}
	async function says(
		channel: FakeChannel,
		user: FakeUser,
		target: FakeChannel,
	): Promise<string> {
		return t.discord.redact(
			(await run(channel, user, target)).data.content,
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

	it("registers /autopublish with these options", async () => {
		await t.bot.waitForEvent({ event: "slashCommandsSynced" });
		const posted = t.discord.calls.find(
			(c) =>
				c.route === "POST /applications/:app/commands" &&
				c.body.name === "autopublish",
		);
		// as the sync compares it with Discord's copy (src/bot/slash-sync.ts normalizeOptions):
		// null, false and [] are the same as leaving the field out
		const normalized = JSON.parse(JSON.stringify(posted?.body), (_k, v) =>
			v == null || v === false || (Array.isArray(v) && v.length === 0)
				? undefined
				: v,
		);
		expect(normalized).toMatchInlineSnapshot(`
			{
			  "contexts": [
			    0,
			  ],
			  "default_member_permissions": "8224",
			  "description": "Publish new messages in an announcement channel automatically.",
			  "name": "autopublish",
			  "options": [
			    {
			      "description": "Publish every new message in an announcement channel automatically.",
			      "name": "add",
			      "options": [
			        {
			          "channel_types": [
			            5,
			          ],
			          "description": "The announcement channel to publish messages from",
			          "name": "channel",
			          "required": true,
			          "type": 7,
			        },
			      ],
			      "type": 1,
			    },
			  ],
			  "type": 1,
			}
		`);
	});

	it("add: only accepts announcement channels", async () => {
		const s = setup();
		// Discord's channel picker offers only announcement channels (channel_types), so only
		// an outdated or forged command gets here: the answer is the channel argument's
		// usage error, which doesn't say why the channel was refused
		const r = await run(s.general, s.owner, s.general);
		expect(r.data.content).toMatchInlineSnapshot(
			`
			"<:error:0> I need a channel here. Type # and pick the channel, or use its ID.
			Usage: \`/autopublish add channel:<channel>\`
			[Help: autopublish add](<https://interpunct.info/help/autopublish/add>)"
		`,
		);
	});

	it("add: confirms, then crossposts every new message in the channel", async () => {
		const s = setup();
		const r = await run(s.general, s.owner, s.news);
		expect(t.discord.redact(r)).toMatchInlineSnapshot(`
			{
			  "data": {
			    "allowed_mentions": {
			      "parse": [],
			      "roles": [],
			      "users": [],
			    },
			    "components": [],
			    "content": "These types of messages will be automatically published.
			> To remove it, use </autodelete:<id>>",
			  },
			  "kind": "callback",
			  "type": 4,
			}
		`);
		expect(await storedRules(s.guild.id)).toEqual([
			{
				type: "publish",
				id: 1,
				channel: s.news.id,
				disabled: false,
			},
		]);
		const msg = t.discord.userSends(s.news, s.member, "big news");
		const cp = await t.discord.waitForCall(
			(c) => c.route === ROUTES.crosspost && c.params.message === msg.id,
		);
		expect(cp.status).toBe(200);
		expect(msg.flags & 1).toBe(1);
	});

	it("a message that's already published is not reported as an error", async () => {
		// "This message has already been crossposted." (40033) is expected, not an error.
		const s = setup();
		await run(s.general, s.owner, s.news);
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
		await run(s.general, s.owner, s.news);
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

	it("a refused crosspost is reported, and the channel's delete rules still run", async () => {
		const s = setup();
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
						storedDeleteRule(2, 500, { channels: [s.news.id] }),
					],
					nextId: 3,
				}),
			],
		);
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

	it("shows on the autodelete panel, and is deleted there", async () => {
		const s = setup();
		await run(s.general, s.owner, s.news);
		const session = panelSession(t.discord, s.guild);
		await play(session, [
			{ as: "owner", in: "general", slash: "autodelete" },
		]);
		expect(lastMessage(session, "general", "owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used /autodelete):
			  ## 🧹 Autodelete
			  -# 1 rule
			  📣 #news · published automatically
			  -# Every new announcement goes to the servers following it
			  [‹ All settings]
			  [Edit]
			  [➕ Add a rule]"
		`);
		await play(session, [{ click: "Edit" }]);
		expect(lastMessage(session, "general", "owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /autodelete):
			  📣 #news · published automatically
			  -# Every new announcement goes to the servers following it
			  -# This kind of rule can only be deleted here.
			  [‹ Back] [Delete this rule]"
		`);
		await play(session, [{ click: "Delete this rule" }]);
		expect(lastMessage(session, "general", "owner")).toContain(
			"No rules yet.",
		);
		expect(await storedRules(s.guild.id)).toEqual([]);
		const msg = t.discord.userSends(s.news, s.member, "not published");
		await t.discord.barrier(s.news);
		expect(
			t.discord.calls.filter(
				(c) =>
					c.route === ROUTES.crosspost && c.params.message === msg.id,
			),
		).toEqual([]);
	});

	it("add: refuses past the server's limit", async () => {
		const s = setup({ id: LIMITED });
		await run(s.general, s.owner, s.news);
		const r = await run(s.general, s.owner, s.news);
		expect(r.data.flags).toBe(EPHEMERAL);
		expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(
			`"<:error:0> A server can have 1 rule: delete the ones you don't use, or ask on the support server: <https://interpunct.info/support>"`,
		);
		expect(await storedRules(s.guild.id)).toHaveLength(1);
	});

	describe("who may", () => {
		it("Manage Server and Manage Messages", async () => {
			const s = setup();
			expect(await says(s.general, s.mod, s.news)).toMatchInlineSnapshot(
				`"<:error:0> You need the **Manage Server** permission to use </autopublish add:<id>>."`,
			);
			expect(
				await says(s.general, s.admin, s.news),
			).toMatchInlineSnapshot(
				`"<:error:0> You need the **Manage Messages** permission to use </autopublish add:<id>>."`,
			);
			expect(await says(s.general, s.adminMod, s.news)).toContain(
				"automatically published",
			);
		});

		it("the bot needs Manage Messages in the channel", async () => {
			const s = setup({ denyBotInNews: true });
			expect(
				await says(s.general, s.owner, s.news),
			).toMatchInlineSnapshot(
				`"<:error:0> I need the **Manage Messages** permission in <#<channel:news>> to use </autopublish add:<id>>. Give it to my role in the channel's permissions, then try again."`,
			);
			const lacking = setup({
				botPermissions:
					ALL_PERMISSIONS &
					~Perm.Administrator &
					~Perm.ManageMessages,
			});
			expect(
				await says(lacking.general, lacking.owner, lacking.news),
			).toContain("I need the **Manage Messages** permission in");
			expect(await storedRules(s.guild.id)).toEqual([]);
		});

		it("permissions are checked before the channel's type", async () => {
			const s = setup();
			expect(
				await says(s.general, s.member, s.general),
			).toMatchInlineSnapshot(
				`"<:error:0> You need the **Manage Server** permission to use </autopublish add:<id>>."`,
			);
		});
	});
});
