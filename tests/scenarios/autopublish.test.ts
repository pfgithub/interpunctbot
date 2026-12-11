// /autopublish add: a rule (stored with the autodelete rules) that publishes every new
// message in an announcement channel. Who may add one, what it answers, and the rule at work.

import { describe, expect, it } from "vitest";
import { dbJson, useBot } from "../harness/bot";
import {
	ALL_PERMISSIONS,
	Perm,
	type FakeChannel,
	type FakeUser,
} from "../harness/fake-discord";

const CROSSPOST_ROUTE =
	"POST /channels/:channel_id/messages/:message_id/crosspost";
const EPHEMERAL = 1 << 6;
/** a guild whose autodelete limit is 1 (seeded) */
const LIMITED = "300000000000000003";

const sub = (name: string, options: unknown[] = []) => ({
	type: 1,
	name,
	options,
});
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
		const managers = guild.addRole("bot managers");
		const mods = guild.addRole("mods", Perm.ManageMessages);
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		const manager = t.discord.makeUser("manager");
		guild.addMember(manager, [managers]);
		const managerMod = t.discord.makeUser("manager-mod");
		guild.addMember(managerMod, [managers, mods]);
		const mod = t.discord.makeUser("mod");
		guild.addMember(mod, [mods]);
		t.discord.deliverGuild(guild);
		return {
			guild,
			general,
			news,
			managers,
			member,
			manager,
			managerMod,
			mod,
			owner: guild.owner,
		};
	}
	type S = ReturnType<typeof setup>;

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
	async function setManagerRole(s: S) {
		const start = t.discord.mark();
		t.discord.userSends(
			s.general,
			s.owner,
			`ip!set managebotrole <@&${s.managers.id}>`,
		);
		await t.discord.waitForBotMessage(s.general, { after: start });
	}
	async function storedRules(guildId: string): Promise<unknown[]> {
		const [row] = await t.bot.query<{ autodelete: string | null }>(
			"select autodelete from guilds where id = ?",
			[guildId],
		);
		return row.autodelete == null
			? []
			: dbJson<{ rules: unknown[] }>(row.autodelete).rules;
	}
	async function errorsFor(
		guildId: string,
	): Promise<{ source: string; message: string }[]> {
		return await t.bot.query<{ source: string; message: string }>(
			"select source, message from error_reports where guild = ? order by id",
			[guildId],
		);
	}

	it("registers /autopublish with these options", async () => {
		await t.bot.waitForOutput(/Slash commands up to date!/);
		const posted = t.discord.calls.find(
			(c) =>
				c.route === "POST /applications/:app/commands" &&
				c.body.name === "autopublish",
		);
		// as the sync compares it with Discord's copy (SlashCommandManager.ts normalizeSCO):
		// null, false and [] are the same as leaving the field out
		const normalized = JSON.parse(JSON.stringify(posted?.body), (_k, v) =>
			v == null || v === false || (Array.isArray(v) && v.length === 0)
				? undefined
				: v,
		);
		expect(normalized).toMatchInlineSnapshot(`
			{
			  "description": "Automatically publish announcements",
			  "name": "autopublish",
			  "options": [
			    {
			      "description": "Automatically publish messages in an announcements channel",
			      "name": "add",
			      "options": [
			        {
			          "channel_types": [
			            5,
			          ],
			          "description": "Channel to delete messages in",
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
		const r = await run(s.general, s.owner, s.general);
		expect(r.data.content).toMatchInlineSnapshot(
			`"× Error: The selected channel is not an announcements channel"`,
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
			    "content": "These types of messages will be automatically published .
			> To remove this rule, \`ip!autodelete remove 1\`",
			    "flags": 0,
			  },
			  "kind": "callback",
			  "type": 4,
			}
		`);
		expect(await storedRules(s.guild.id)).toEqual([
			{
				type: "channel",
				channel: s.news.id,
				duration: { type: "autopublish" },
				id: 1,
			},
		]);
		const msg = t.discord.userSends(s.news, s.member, "big news");
		const cp = await t.discord.waitForCall(
			(c) =>
				c.route === CROSSPOST_ROUTE && c.params.message_id === msg.id,
		);
		expect(cp.status).toBe(200);
		expect(msg.flags & 1).toBe(1);
	});

	it("a message that's already published is not reported as an error", async () => {
		// "This message has already been crossposted." (40033) used to be reported as an error.
		const s = setup();
		await run(s.general, s.owner, s.news);
		const msg = t.discord.userSends(s.news, s.member, "already out", {
			flags: 1,
		});
		const cp = await t.discord.waitForCall(
			(c) =>
				c.route === CROSSPOST_ROUTE && c.params.message_id === msg.id,
		);
		expect(cp.status).toBe(400);
		await new Promise((r) => setTimeout(r, 200));
		expect(await errorsFor(s.guild.id)).toEqual([]);
	});

	it("is listed by autodelete list", async () => {
		const s = setup();
		await run(s.general, s.owner, s.news);
		const ix = t.discord.slashCommand(s.general, s.owner, "autodelete", [
			sub("list"),
		]);
		const list = await t.discord.waitForInteractionResponse(ix);
		expect(t.discord.redact(list.data.content)).toMatchInlineSnapshot(`
			"Autodelete Rules:
			(Remove with /autodelete remove)
			1 - Automatically publish messages in #<channel:news>"
		`);
		const start = t.discord.mark();
		t.discord.userSends(s.general, s.owner, "ip!autodelete list");
		const text = await t.discord.waitForBotMessage(s.general, {
			after: start,
		});
		expect(t.discord.redact(text.body.content)).toMatchInlineSnapshot(`
			"<@<user:owner>>,  Autodelete Rules:
			\`ip!autodelete remove 1\` - Automatically publish messages in #<channel:news>"
		`);
	});

	it("add: refuses past the server's limit", async () => {
		const s = setup({ id: LIMITED });
		await run(s.general, s.owner, s.news);
		const r = await run(s.general, s.owner, s.news);
		expect(r.data.flags).toBe(EPHEMERAL);
		expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(`
			"× Error: This server has reached its autoact limit (1).
			> To increase this limit, ask on the support server
			> Make sure to include your server id which is \`<guild:test guild>\`
			> https://discord.gg/fYFZCaG25k"
		`);
		expect(await storedRules(s.guild.id)).toHaveLength(1);
	});

	describe("who may", () => {
		it("Manage Server, or the manage-bot role, and also Manage Messages", async () => {
			const s = setup();
			expect(await says(s.general, s.mod, s.news)).toMatchInlineSnapshot(
				`"× Error: You need permission to MANAGE_GUILD or have <@&> to use this command."`,
			);
			await setManagerRole(s);
			expect(await says(s.general, s.mod, s.news)).toMatchInlineSnapshot(
				`"× Error: You need permission to MANAGE_GUILD or have <@&<role:bot managers>> to use this command."`,
			);
			expect(
				await says(s.general, s.manager, s.news),
			).toMatchInlineSnapshot(
				`"× Error: You need permission to MANAGE_MESSAGES to use this command."`,
			);
			expect(await says(s.general, s.managerMod, s.news)).toContain(
				"automatically published",
			);
		});

		it("the bot needs Manage Messages in the channel", async () => {
			const s = setup({ denyBotInNews: true });
			expect(await says(s.general, s.owner, s.news))
				.toMatchInlineSnapshot(`
				"× Error: Interpunct needs permission to MANAGE_MESSAGES in <#<channel:news>> to use this command. Check:
				- Interpunct has permission to manage messages
				- No channel override permissions are set in the channel settings to block this"
			`);
			const lacking = setup({
				botPermissions:
					ALL_PERMISSIONS &
					~Perm.Administrator &
					~Perm.ManageMessages,
			});
			expect(
				await says(lacking.general, lacking.owner, lacking.news),
			).toContain("needs permission to MANAGE_MESSAGES in");
			expect(await storedRules(s.guild.id)).toEqual([]);
		});

		it("permissions are checked before the channel's type", async () => {
			const s = setup();
			expect(
				await says(s.general, s.member, s.general),
			).toMatchInlineSnapshot(
				`"× Error: You need permission to MANAGE_GUILD or have <@&> to use this command."`,
			);
		});
	});
});
