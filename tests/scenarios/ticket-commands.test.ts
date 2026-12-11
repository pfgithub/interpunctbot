// The `ticket …` commands and /ticket: the slash registration, every subcommand's slash
// answer, permissions, argument errors, the checks of `ticket transcripts` and
// `ticket invitation`, `ticket disable`'s confirmation, and the ticket controls that
// tickets.test.ts doesn't cover (🗑️ outside tickets, a closing ticket, the invitation's
// reactions, transcripts of the bot's own messages).

import { describe, expect, it, vi } from "vitest";
import { dbJson, useBot } from "../harness/bot";
import {
	ALL_PERMISSIONS,
	Perm,
	type FakeChannel,
	type FakeGuild,
	type FakeMessage,
	type FakeUser,
	shardOf,
	snowflake,
} from "../harness/fake-discord";

const CREATE_CHANNEL = "POST /guilds/:guild_id/channels";
const EDIT_CHANNEL = "PATCH /channels/:channel_id";
const DELETE_CHANNEL = "DELETE /channels/:channel_id";
const POST_MSG = "POST /channels/:channel_id/messages";
const PUT_REACTION =
	"PUT /channels/:channel_id/messages/:message_id/reactions/:emoji/@me";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const sub = (name: string, options: unknown[] = []) => ({
	type: 1,
	name,
	options,
});
const str = (name: string, value: string) => ({ type: 3, name, value });
const chan = (name: string, value: string) => ({ type: 7, name, value });

describe("ticket commands", () => {
	const t = useBot();

	type Setup = {
		guild: FakeGuild;
		owner: FakeUser;
		member: FakeUser;
		config: FakeChannel;
		requests: FakeChannel;
		category: FakeChannel;
		transcripts: FakeChannel;
		invitation: FakeMessage;
		botRole: { id: string };
	};

	function setup(
		opts: {
			botPermissions?: bigint;
			/** extra overwrites on #config */
			configOverwrites?: (botRole: string) => object[];
			/** extra overwrites on the category */
			categoryOverwrites?: (botRole: string) => object[];
			requestsOverwrites?: (botRole: string) => object[];
			transcriptsOverwrites?: (botRole: string) => object[];
		} = {},
	): Setup {
		const guild = t.discord.createGuild({
			botPermissions: opts.botPermissions,
		});
		const botRole = guild.roles.find((r) => r.name === "inter·punct")!;
		const config = guild.addChannel("config", {
			overwrites: (opts.configOverwrites?.(botRole.id) ?? []) as never,
		});
		const requests = guild.addChannel("rank-requests", {
			overwrites: (opts.requestsOverwrites?.(botRole.id) ?? []) as never,
		});
		const category = guild.addChannel("TICKETS", {
			type: 4,
			overwrites: [
				{ id: guild.id, type: 0, allow: 0n, deny: Perm.ViewChannel },
				{ id: botRole.id, type: 0, allow: Perm.ViewChannel, deny: 0n },
				...((opts.categoryOverwrites?.(botRole.id) ?? []) as never[]),
			],
		});
		const transcripts = guild.addChannel("transcripts", {
			overwrites: (opts.transcriptsOverwrites?.(botRole.id) ??
				[]) as never,
		});
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		const invitation = t.discord.userSends(
			requests,
			guild.owner,
			"React 📬 to request a rank.",
		);
		return {
			guild,
			owner: guild.owner,
			member,
			config,
			requests,
			category,
			transcripts,
			invitation,
			botRole,
		};
	}

	function inviteLink(s: Setup) {
		return `https://discord.com/channels/${s.guild.id}/${s.requests.id}/${s.invitation.id}`;
	}

	/** A text command in #config: every message the bot posts there in answer. */
	async function say(
		s: Setup,
		text: string,
		user: FakeUser = s.owner,
		settle = 300,
	): Promise<string[]> {
		const start = t.discord.mark();
		t.discord.userSends(s.config, user, text);
		await t.discord.waitForBotMessage(s.config, { after: start });
		await sleep(settle);
		return t.discord
			.callsSince(
				start,
				(c) =>
					c.route === POST_MSG && c.params.channel_id === s.config.id,
			)
			.map((c) => t.discord.redact(c.body.content));
	}

	/** The one answer to a text command. */
	async function cmd(s: Setup, text: string, user: FakeUser = s.owner) {
		const out = await say(s, text, user, 0);
		return out[0];
	}

	async function configure(s: Setup, ...extra: string[]) {
		for (const c of [
			"ip!ticket category TICKETS",
			"ip!ticket invitation " + inviteLink(s),
			"ip!ticket welcome Please describe your request.",
			"ip!ticket deletetime 1s",
			...extra,
		])
			expect(await cmd(s, c)).toMatch(/<:success:<id>>/);
	}

	/** Every answer to a /ticket subcommand (the callback, then any followups). */
	async function slash(
		s: Setup,
		subcommand: string,
		options: unknown[] = [],
		user: FakeUser = s.owner,
	) {
		const i = t.discord.slashCommand(s.config, user, "ticket", [
			sub(subcommand, options),
		]);
		await t.discord.waitForInteractionResponse(i);
		await sleep(300);
		const all: unknown[] = [];
		for (let n = 0; ; n++) {
			try {
				all.push(
					await t.discord.waitForInteractionResponse(i, {
						nth: n,
						timeout: 50,
					}),
				);
			} catch {
				break;
			}
		}
		return t.discord.redact(all);
	}

	/** The custom_id of a button on a ticket's first message. */
	function headerButton(channel: FakeChannel, n: number): string {
		const rows = t.discord.botMessagesIn(channel)[0]!.components as {
			components: { custom_id: string }[];
		}[];
		return rows[0]!.components[n]!.custom_id;
	}

	async function openTicket(s: Setup, user: FakeUser = s.member) {
		const start = t.discord.mark();
		t.discord.userReacts(s.invitation, user, "📬");
		await t.discord.waitForCall((c) => c.route === CREATE_CHANNEL, {
			after: start,
		});
		const channel = t.discord.channelNamed(s.guild, "ticket-" + user.id)!;
		await t.discord.waitForCall(
			(c) =>
				c.route === PUT_REACTION &&
				c.params.channel_id === channel.id &&
				c.params.emoji === "📬",
			{ after: start },
		);
		return { start, channel, header: t.discord.botMessagesIn(channel)[0]! };
	}

	// ---------------------------------------------------------------- registration

	it("registers /ticket with these options", async () => {
		await t.bot.waitForOutput(/Slash commands up to date!/);
		const posted = t.discord.calls.find(
			(c) =>
				c.route === "POST /applications/:app/commands" &&
				c.body.name === "ticket",
		);
		// as the sync compares it with Discord's copy (SlashCommandManager.ts normalizeSCO)
		const normalized = JSON.parse(JSON.stringify(posted?.body), (_k, v) =>
			v == null || v === false || (Array.isArray(v) && v.length === 0)
				? undefined
				: v,
		);
		expect(normalized).toMatchSnapshot();
	});

	// ---------------------------------------------------------------- slash forms

	it("/ticket: each setting command answers as its text form", async () => {
		const s = setup();
		const out: Record<string, unknown> = {};
		out.welcome = await slash(s, "welcome", [
			str("message", "Hello there"),
		]);
		out.welcomeUnset = await slash(s, "welcome");
		out.category = await slash(s, "category", [
			chan("category", s.category.id),
		]);
		out.categoryNotACategory = await slash(s, "category", [
			chan("category", s.requests.id),
		]);
		out.invitation = await slash(s, "invitation", [
			str("message_link", inviteLink(s)),
		]);
		out.transcripts = await slash(s, "logs_transcripts", [
			chan("log_channel", s.transcripts.id),
		]);
		out.ping = await slash(s, "ping", [
			str("who", "<@&123456789012345678>"),
		]);
		out.autoclose = await slash(s, "autoclose", [str("time", "15min")]);
		out.autocloseBad = await slash(s, "autoclose", [str("time", "banana")]);
		out.deletetime = await slash(s, "deletetime", [str("time", "0s")]);
		out.creatorcanclose = await slash(s, "creatorcanclose", [
			str("can", "no"),
		]);
		out.dmonclose = await slash(s, "dmonclose", [str("dm", "no")]);
		out.diagnose = await slash(s, "diagnose");
		expect(out).toMatchSnapshot();
	});

	it("/ticket setup shows the setup guide", async () => {
		const s = setup();
		const [r, rest] = (await slash(s, "setup")) as any[];
		expect(r.type).toBe(4);
		expect(r.data.content.split("\n")[0]).toMatchInlineSnapshot(
			`"==== **Ticket setup** ===="`,
		);
		// longer than a message takes: the rest follows in a followup
		expect(rest.kind).toBe("followup");
		expect(rest.data.content).toMatch(
			/\*\*Full Help\*\*: <https:\/\/interpunct\.info\/help\/ticket\/setup>$/,
		);
	});

	it("/ticket needs Manage Server or the bot manager role", async () => {
		const s = setup();
		const out: Record<string, unknown> = {};
		for (const [name, opts] of [
			["welcome", [str("message", "hi")]],
			["category", [chan("category", s.category.id)]],
			["autoclose", [str("time", "1min")]],
			["disable", []],
			["diagnose", []],
		] as const)
			out[name] = await slash(s, name, [...opts], s.member);
		expect(out).toMatchSnapshot();
	});

	it("/ticket ping: a role nobody may mention is warned about, then the setting is saved", async () => {
		const s = setup();
		await configure(s);
		const mod = t.discord.makeUser("mod");
		s.guild.everyone.permissions &= ~Perm.MentionEveryone;
		s.guild.addMember(mod, [s.guild.addRole("mod", Perm.ManageGuild)]);
		const start = t.discord.mark();
		const answers = await slash(
			s,
			"ping",
			[str("who", "@here <@&123456789012345678> new ticket")],
			mod,
		);
		// the warnings and the confirmation are followups; nothing is posted in the channel
		const posted = t.discord
			.callsSince(
				start,
				(c) =>
					c.route === POST_MSG && c.params.channel_id === s.config.id,
			)
			.map((c) => t.discord.redact(c.body.content));
		expect({ answers, posted }).toMatchSnapshot();
	});

	it("/ticket disable asks for confirmation", async () => {
		const s = setup();
		await configure(s);
		expect(await slash(s, "disable")).toMatchInlineSnapshot(`
			[
			  {
			    "data": {
			      "allowed_mentions": {
			        "parse": [],
			        "roles": [],
			        "users": [],
			      },
			      "components": [
			        {
			          "components": [
			            {
			              "custom_id": "#0#E|TICKET_DISABLE|zik0zk|0|disable",
			              "label": "Disable Tickets",
			              "style": 4,
			              "type": 2,
			            },
			            {
			              "custom_id": "#1#E|TICKET_DISABLE|zik0zk|0|cancel",
			              "label": "Cancel",
			              "style": 1,
			              "type": 2,
			            },
			          ],
			          "type": 1,
			        },
			      ],
			      "content": "Are you sure you want to disable tickets?",
			    },
			    "kind": "callback",
			    "type": 4,
			  },
			]
		`);
	});

	// ---------------------------------------------------------------- text forms

	it("argument errors in the text forms", async () => {
		const s = setup();
		const out: string[] = [];
		for (const c of [
			"ticket autoclose",
			"ticket autoclose banana",
			"ticket deletetime soon",
			"ticket creatorcanclose maybe",
			"ticket dmonclose",
			"ticket transcripts",
			"ticket transcripts nowhere",
			"ticket category",
			"ticket invitation",
			`ticket category <#${s.category.id}>`,
		])
			out.push(
				t.discord.redact(c) + "\n  → " + (await cmd(s, "ip!" + c)),
			);
		expect(out.join("\n")).toMatchSnapshot();
	});

	it("ticket category: by ID, and in any capitalization", async () => {
		const s = setup();
		expect(await cmd(s, `ip!ticket category ${s.category.id}`))
			.toMatchInlineSnapshot(`
				"<@<user:owner>>, <:success:<id>> Success! Tickets will be created in the <#<channel:TICKETS>> channel.
				The next step is to create an invitation message.
				- \`ip!ticket invitation <message link>\` — Set the message that members react to to open a ticket.
				More info in \`ip!help ticket setup\`"
			`);
		expect(await cmd(s, `ip!ticket category tickets`))
			.toMatchInlineSnapshot(`
				"<@<user:owner>>, <:success:<id>> Success! Tickets will be created in the <#<channel:TICKETS>> channel.
				The next step is to create an invitation message.
				- \`ip!ticket invitation <message link>\` — Set the message that members react to to open a ticket.
				More info in \`ip!help ticket setup\`"
			`);
	});

	it("ticket transcripts: the bot must be able to see and post in the channel", async () => {
		const noView = setup({
			transcriptsOverwrites: (bot) => [
				{ id: bot, type: 0, allow: 0n, deny: Perm.ViewChannel },
			],
		});
		expect(
			await cmd(
				noView,
				`ip!ticket transcripts <#${noView.transcripts.id}>`,
			),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>, <:error:<id>> I need permission to read messages in <#<channel:transcripts>>"`,
		);
		const noSend = setup({
			transcriptsOverwrites: (bot) => [
				{ id: bot, type: 0, allow: 0n, deny: Perm.SendMessages },
			],
		});
		expect(
			await cmd(
				noSend,
				`ip!ticket transcripts <#${noSend.transcripts.id}>`,
			),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>, <:error:<id>> I need permission to send messages in <#<channel:transcripts>>"`,
		);
	});

	it("ticket invitation: the bot's permissions in the invitation's channel", async () => {
		const noManage = setup({
			requestsOverwrites: (bot) => [
				{ id: bot, type: 0, allow: 0n, deny: Perm.ManageMessages },
			],
		});
		expect(
			await cmd(noManage, "ip!ticket invitation " + inviteLink(noManage)),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>, <:error:<id>> In order for me to remove reactions, I need permission to Manage Messages in <#<channel:rank-requests>>."`,
		);
		const noReact = setup({
			requestsOverwrites: (bot) => [
				{ id: bot, type: 0, allow: 0n, deny: Perm.AddReactions },
			],
		});
		expect(
			await cmd(noReact, "ip!ticket invitation " + inviteLink(noReact)),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>, <:error:<id>> In order for me to add reactions, I need permission to Add Reactions in <#<channel:rank-requests>>."`,
		);
		const s = setup();
		expect(
			await cmd(
				s,
				`ip!ticket invitation https://discord.com/channels/${s.guild.id}/123456789012345678/${s.invitation.id}`,
			),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>, <:error:<id>> I could not find the channel <#<id>>. Maybe I don't have permission to view it?"`,
		);
	});

	it("ticket invitation checks Manage Channels in the ticket category, not the channel it's used in", async () => {
		// Manage Channels taken away in #config only: accepted, the category is fine
		const inConfig = setup({
			botPermissions: ALL_PERMISSIONS & ~Perm.Administrator,
			configOverwrites: (bot) => [
				{ id: bot, type: 0, allow: 0n, deny: Perm.ManageChannels },
			],
		});
		await cmd(inConfig, "ip!ticket category TICKETS");
		expect(
			await cmd(inConfig, "ip!ticket invitation " + inviteLink(inConfig)),
		).toMatch(/The ticket invitation message is set!/);
		// taken away in the category only: refused
		const inCategory = setup({
			botPermissions: ALL_PERMISSIONS & ~Perm.Administrator,
		});
		await cmd(inCategory, "ip!ticket category TICKETS");
		inCategory.category.permission_overwrites.push({
			id: inCategory.botRole.id,
			type: 0,
			allow: 0n,
			deny: Perm.ManageChannels,
		});
		t.discord.dispatch("CHANNEL_UPDATE", {
			id: inCategory.category.id,
			guild_id: inCategory.guild.id,
			type: 4,
			name: inCategory.category.name,
			permission_overwrites:
				inCategory.category.permission_overwrites.map((o) => ({
					...o,
					allow: String(o.allow),
					deny: String(o.deny),
				})),
		});
		await sleep(200);
		expect(
			await cmd(
				inCategory,
				"ip!ticket invitation " + inviteLink(inCategory),
			),
		).toBe(
			"<@<user:owner>>, <:error:<id>> In order for me to be able to open and close tickets, I need permission to Manage Channels in <#<channel:TICKETS>>.",
		);
	});

	it("ticket invitation: no reminder to react when the message has reactions", async () => {
		const s = setup();
		await cmd(s, "ip!ticket category TICKETS");
		t.discord.userReacts(s.invitation, s.owner, "🎫");
		await sleep(300);
		expect(await cmd(s, "ip!ticket invitation " + inviteLink(s)))
			.toMatchInlineSnapshot(`
				"<@<user:owner>>, <:success:<id>> The ticket invitation message is set!
				The next step is to set a join message. <@<user:bot>> will send it when a new ticket is created.
				- \`ip!ticket welcome [message]\` — Set the message sent at the top of every new ticket.
				More info in \`ip!help ticket setup\`"
			`);
	});

	it("createticketbtn needs Manage Server", async () => {
		const s = setup();
		expect(
			await cmd(s, "ip!createticketbtn Ticket", s.member),
		).toMatchInlineSnapshot(
			`"<@<user:member>>, <:error:<id>> You need permisison to \`Manage Server\` to use this command"`,
		);
	});

	it("createticketbtn: the label is the rest of the message, backticked or not", async () => {
		const s = setup();
		const labels: string[] = [];
		for (const c of [
			"ip!createticketbtn `Open a ticket`",
			"ip!createticketbtn Open a ticket",
		]) {
			const start = t.discord.mark();
			t.discord.userSends(s.config, s.owner, c);
			const posted = await t.discord.waitForBotMessage(s.config, {
				after: start,
			});
			labels.push(posted.body.components[0].components[0].label);
		}
		expect(labels).toEqual(["Open a ticket", "Open a ticket"]);
	});

	// ---------------------------------------------------------------- disable

	it("ticket disable: Cancel leaves tickets on", async () => {
		const s = setup();
		await configure(s);
		const start = t.discord.mark();
		t.discord.userSends(s.config, s.owner, "ip!ticket disable");
		const prompt = await t.discord.waitForBotMessage(s.config, {
			after: start,
		});
		const msg = t.discord.botMessagesIn(s.config).at(-1)!;
		const click = t.discord.clickButton(
			msg,
			s.owner,
			prompt.body.components[0].components[1].custom_id,
		);
		expect(await t.discord.waitForInteractionResponse(click))
			.toMatchInlineSnapshot(`
				{
				  "data": {
				    "allowed_mentions": {
				      "parse": [],
				      "roles": [],
				      "users": [],
				    },
				    "components": [],
				    "content": "Canceled. Tickets are still on.",
				  },
				  "kind": "callback",
				  "type": 7,
				}
			`);
		await sleep(300);
		expect(
			t.discord
				.callsSince(start, (c) => c.route === POST_MSG)
				.map((c) => t.discord.redact(c.body.content)),
		).toMatchInlineSnapshot(`
			[
			  "<@<user:owner>>,  Are you sure you want to disable tickets?",
			]
		`);
		const [row] = await t.bot.query<{ ticket: string | null }>(
			"select ticket from guilds where id = ?",
			[s.guild.id],
		);
		expect(row?.ticket).toBeTruthy();
	});

	it("ticket disable: only who asked can press the buttons", async () => {
		const s = setup();
		await configure(s);
		const start = t.discord.mark();
		t.discord.userSends(s.config, s.owner, "ip!ticket disable");
		const prompt = await t.discord.waitForBotMessage(s.config, {
			after: start,
		});
		const msg = t.discord.botMessagesIn(s.config).at(-1)!;
		const disableId = prompt.body.components[0].components[0].custom_id;
		const stored = async () =>
			(
				await t.bot.query<{ ticket: string | null }>(
					"select ticket from guilds where id = ?",
					[s.guild.id],
				)
			)[0]?.ticket;

		// a member with Manage Server who didn't ask
		const admin = t.discord.makeUser("admin");
		s.guild.addMember(admin, [s.guild.addRole("admins", Perm.ManageGuild)]);
		let click = t.discord.clickButton(msg, admin, disableId);
		expect(
			t.discord.redact(await t.discord.waitForInteractionResponse(click)),
		).toMatchObject({
			type: 4,
			data: {
				content: "<:error:<id>> Only <@<user:owner>> can answer this.",
				flags: 64,
			},
		});
		// a member without it
		click = t.discord.clickButton(msg, s.member, disableId);
		expect(
			t.discord.redact(await t.discord.waitForInteractionResponse(click)),
		).toMatchObject({
			type: 4,
			data: {
				content:
					"<:error:<id>> You need permisison to `Manage Server` to use this command",
				flags: 64,
			},
		});
		expect(await stored()).toBeTruthy();

		click = t.discord.clickButton(msg, s.owner, disableId);
		expect(
			t.discord.redact(
				(await t.discord.waitForInteractionResponse(click)).data
					.content,
			),
		).toBe("<:success:<id>> Success! Tickets have been disabled.");
		expect(await stored()).toBeNull();
	});

	// ---------------------------------------------------------------- the controls

	it("🗑️ in a channel of the category that isn't a ticket does nothing", async () => {
		const s = setup();
		const other = s.guild.addChannel("rules", { parent_id: s.category.id });
		await configure(s);
		const msg = t.discord.userSends(other, s.owner, "the rules");
		const start = t.discord.mark();
		t.discord.userReacts(msg, s.owner, "🗑️");
		await sleep(800);
		expect(t.discord.callsSince(start, (c) => c.method !== "GET")).toEqual(
			[],
		);
	});

	it("🗑️ on a closing ticket does nothing; after a restart lost its delete, it schedules it again", async () => {
		const s = setup();
		await configure(s, "ip!ticket deletetime 3s");
		const { channel, header } = await openTicket(s);
		let start = t.discord.mark();
		t.discord.userReacts(header, s.owner, "🗑️");
		await t.discord.waitForCall(
			(c) =>
				c.route === EDIT_CHANNEL && c.params.channel_id === channel.id,
			{ after: start },
		);
		await sleep(300);
		const calls = () =>
			t.discord
				.callsSince(
					start,
					(c) =>
						c.params.channel_id === channel.id &&
						c.method !== "GET",
				)
				.map((c) =>
					t.discord.redact([
						c.route,
						c.body?.name ?? c.body?.content,
					]),
				);
		start = t.discord.mark();
		t.discord.userReacts(header, s.member, "🗑️");
		await sleep(500);
		expect(calls()).toEqual([]);

		// a delete under a minute is a timer, lost on a restart; 🗑️ schedules it again
		await t.bot.restart();
		await sleep(3500);
		start = t.discord.mark();
		t.discord.userReacts(header, s.member, "🗑️");
		await t.discord.waitForCall(
			(c) =>
				c.route === DELETE_CHANNEL &&
				c.params.channel_id === channel.id,
			{ after: start },
		);
		expect(calls()).toEqual([
			[
				"POST /channels/:channel_id/messages",
				"Ticket closed by <@<user:member>>. This channel will be deleted in 3 seconds.",
			],
			["DELETE /channels/:channel_id", null],
		]);
	});

	it("a delete of a minute or more is stored and happens after a restart", async () => {
		const s = setup();
		await configure(s, "ip!ticket deletetime 10min");
		const { channel, header } = await openTicket(s);
		let start = t.discord.mark();
		t.discord.userReacts(header, s.owner, "🗑️");
		await t.discord.waitForBotMessage(channel, {
			after: start,
			match: /^Ticket closed/,
		});
		const search = "TICKET_DELETE:" + channel.id;
		await vi.waitFor(async () => {
			const rows = await t.bot.query(
				"select id from timed_events_at2 where search = ? and completed = ?",
				[search, false],
			);
			expect(rows).toHaveLength(1);
		});
		// a 🗑️ while it waits doesn't close it again
		start = t.discord.mark();
		t.discord.userReacts(header, s.member, "🗑️");
		await sleep(500);
		expect(
			t.discord.callsSince(
				start,
				(c) => c.method !== "GET" && c.params.channel_id === channel.id,
			),
		).toEqual([]);
		// the bot restarts; while it is down, the ten minutes pass
		start = t.discord.mark();
		await t.bot.restart(async () => {
			await t.bot.query(
				"update timed_events_at2 set time = ? where search = ?",
				[Date.now() - 1000, search],
			);
		});
		await t.discord.waitForCall(
			(c) =>
				c.route === DELETE_CHANNEL &&
				c.params.channel_id === channel.id,
			{ after: start },
		);
	});

	it("the header's Close button closes the ticket, with the 🗑️ checks", async () => {
		const s = setup();
		await configure(
			s,
			"ip!ticket creatorcanclose no",
			"ip!ticket deletetime 5min",
		);
		const { channel, header } = await openTicket(s);
		const closeId = headerButton(channel, 0);
		const press = async (user: FakeUser) => {
			const click = t.discord.clickButton(header, user, closeId);
			return t.discord.redact(
				await t.discord.waitForInteractionResponse(click),
			);
		};
		// the creator, after writing in it
		t.discord.userSends(channel, s.member, "hello");
		await t.discord.waitForCall(
			(c) =>
				c.route === EDIT_CHANNEL && c.params.channel_id === channel.id,
		);
		await sleep(200);
		expect((await press(s.member)).data).toMatchObject({
			content:
				"<:error:<id>> You cannot close your own ticket after sending messages in it.",
			flags: 64,
		});
		// staff
		const start = t.discord.mark();
		expect(await press(s.owner)).toMatchObject({ type: 6 });
		const notice = await t.discord.waitForBotMessage(channel, {
			after: start,
			match: /^Ticket closed/,
		});
		expect(t.discord.redact(notice.body.content)).toBe(
			"Ticket closed by <@<user:owner>>. This channel will be deleted in 5 minutes.",
		);
		await sleep(300);
		expect((await press(s.owner)).data).toMatchObject({
			content: "<:error:<id>> This ticket is already closing.",
		});
	});

	it("the header's Claim button (self-assign on): anyone but the creator", async () => {
		const s = setup();
		await configure(s);
		const row = (
			await t.bot.query<{ ticket: string }>(
				"select ticket from guilds where id = ?",
				[s.guild.id],
			)
		)[0]!;
		const ticket = dbJson(row.ticket);
		ticket.main.enable_assignment = true;
		await t.bot.query("update guilds set ticket = ? where id = ?", [
			JSON.stringify(ticket),
			s.guild.id,
		]);
		await t.bot.restart();
		const helper = t.discord.makeUser("helper");
		s.guild.addMember(helper);
		const { channel, header } = await openTicket(s);
		const claimId = headerButton(channel, 1);
		let click = t.discord.clickButton(header, s.member, claimId);
		expect(
			t.discord.redact(await t.discord.waitForInteractionResponse(click))
				.data,
		).toMatchObject({
			content: "<:error:<id>> You can't claim your own ticket.",
			flags: 64,
		});
		const start = t.discord.mark();
		click = t.discord.clickButton(header, helper, claimId);
		expect(await t.discord.waitForInteractionResponse(click)).toMatchObject(
			{ type: 6 },
		);
		const claimed = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(t.discord.redact(claimed.body)).toMatchObject({
			content: "This ticket has been assigned to <@<user:helper>>.",
			allowed_mentions: { users: ["<user:helper>"] },
		});
	});

	it("a header button posted before a restart still works after it", async () => {
		const s = setup();
		await configure(s);
		const { channel, header } = await openTicket(s);
		const closeId = headerButton(channel, 0);
		await t.bot.restart();
		const start = t.discord.mark();
		t.discord.clickButton(header, s.owner, closeId);
		await t.discord.waitForCall(
			(c) =>
				c.route === DELETE_CHANNEL &&
				c.params.channel_id === channel.id,
			{ after: start },
		);
	});

	it("the invitation: the first reaction is copied by the bot; with others there, it isn't", async () => {
		const s = setup();
		await configure(s);
		await openTicket(s);
		const other = t.discord.makeUser("other");
		s.guild.addMember(other);
		const start = t.discord.mark();
		t.discord.userReacts(s.invitation, other, "📬");
		await t.discord.waitForCall((c) => c.route === CREATE_CHANNEL, {
			after: start,
		});
		await sleep(300);
		expect(
			t.discord
				.callsSince(
					start,
					(c) =>
						c.params.message_id === s.invitation.id &&
						c.method !== "GET",
				)
				.map((c) => t.discord.redact(`${c.method} ${c.path}`)),
		).toMatchInlineSnapshot(`
			[
			  "DELETE /channels/<channel:rank-requests>/messages/<id>/reactions/%F0%9F%93%AC/<user:other>",
			]
		`);
	});

	it("transcripts copy the bot's own messages and attachments", async () => {
		const s = setup();
		await configure(s, `ip!ticket transcripts <#${s.transcripts.id}>`);
		const start = t.discord.mark();
		await openTicket(s);
		await sleep(500);
		expect(
			t.discord
				.callsSince(
					start,
					(c) =>
						c.route === POST_MSG &&
						c.params.channel_id === s.transcripts.id,
				)
				.map((c) => t.discord.redact(c.body.content)),
		).toMatchInlineSnapshot(`
			[
			  "<@<user:member>>'s ticket: [<@<user:bot>>]: <@<user:member>>, Please describe your request.

			Messages sent in this channel will be logged and visible to moderators.",
			]
		`);
	});

	it("transcripts: a message's first embed is copied, and each attachment is uploaded again", async () => {
		t.discord.external.set("dummyimage.com/a.png", {
			status: 200,
			body: "PNGDATA",
			contentType: "image/png",
		});
		const s = setup();
		await configure(s, `ip!ticket transcripts <#${s.transcripts.id}>`);
		const { channel } = await openTicket(s);
		await sleep(300);
		const start = t.discord.mark();
		t.discord.userSends(channel, s.member, "see this", {
			embeds: [{ title: "first" }, { title: "second" }],
			attachments: [
				{
					id: "1",
					filename: "a.png",
					size: 7,
					url: "https://dummyimage.com/a.png",
					proxy_url: "https://dummyimage.com/a.png",
				},
			],
		});
		await t.discord.waitForBotMessage(s.transcripts, {
			after: start,
			match: /^Attachment:/,
		});
		expect(
			t.discord
				.callsSince(
					start,
					(c) =>
						c.route === POST_MSG &&
						c.params.channel_id === s.transcripts.id,
				)
				.map((c) =>
					t.discord.redact({
						content: c.body.content,
						embeds: c.body.embeds,
						files: c.body._files,
						allowed_mentions: c.body.allowed_mentions,
					}),
				),
		).toMatchInlineSnapshot(`
			[
			  {
			    "allowed_mentions": {
			      "parse": [],
			      "roles": [],
			      "users": [],
			    },
			    "content": "<@<user:member>>'s ticket: [<@<user:member>>]: see this",
			    "embeds": [
			      {
			        "title": "first",
			      },
			    ],
			  },
			  {
			    "allowed_mentions": {
			      "parse": [],
			      "roles": [],
			      "users": [],
			    },
			    "content": "Attachment:",
			    "files": [
			      {
			        "content": "PNGDATA",
			        "field": "files[0]",
			        "filename": "a.png",
			      },
			    ],
			  },
			]
		`);
	});

	it("without an invitation set, transcripts, the first message and 🗑️ still work", async () => {
		const s = setup();
		await configure(s, `ip!ticket transcripts <#${s.transcripts.id}>`);
		// a ticket from before; the server then dropped the invitation (only possible in
		// the database: no command unsets it)
		const { channel, header } = await openTicket(s);
		const row = (
			await t.bot.query<{ ticket: string }>(
				"select ticket from guilds where id = ?",
				[s.guild.id],
			)
		)[0]!;
		const ticket = dbJson(row.ticket);
		delete ticket.main.invitation;
		await t.bot.query("update guilds set ticket = ? where id = ?", [
			JSON.stringify(ticket),
			s.guild.id,
		]);
		await t.bot.restart();
		let start = t.discord.mark();
		t.discord.userSends(channel, s.member, "hello");
		await t.discord.waitForBotMessage(s.transcripts, { after: start });
		await t.discord.waitForCall(
			(c) =>
				c.route === EDIT_CHANNEL && c.params.channel_id === channel.id,
			{ after: start },
		);
		start = t.discord.mark();
		t.discord.userReacts(header, s.owner, "🗑️");
		await t.discord.waitForCall(
			(c) =>
				c.route === DELETE_CHANNEL &&
				c.params.channel_id === channel.id,
			{ after: start },
		);
		// the DM names the server: there's no invitation channel to link
		const dm = t.discord.dmChannelFor(s.member);
		const msg = await t.discord.waitForBotMessage(dm, { after: start });
		expect(t.discord.redact(msg.body.content)).toBe(
			"Your ticket in test guild was closed by <@<user:owner>>.",
		);
	});

	it("a transcripts or old logs channel in another server gets nothing", async () => {
		const s = setup();
		await configure(s);
		const other = t.discord.createGuild();
		const elsewhere = other.addChannel("elsewhere");
		t.discord.deliverGuild(other);
		// only possible in the database: the commands take channels of this server
		const row = (
			await t.bot.query<{ ticket: string }>(
				"select ticket from guilds where id = ?",
				[s.guild.id],
			)
		)[0]!;
		const ticket = dbJson(row.ticket);
		ticket.main.transcripts = elsewhere.id;
		ticket.main.logs = { pretty: elsewhere.id, uploads: elsewhere.id };
		await t.bot.query("update guilds set ticket = ? where id = ?", [
			JSON.stringify(ticket),
			s.guild.id,
		]);
		await t.bot.restart();
		const start = t.discord.mark();
		const { channel } = await openTicket(s);
		t.discord.userSends(channel, s.member, "hello");
		await t.discord.waitForCall(
			(c) =>
				c.route === EDIT_CHANNEL && c.params.channel_id === channel.id,
			{ after: start },
		);
		await sleep(300);
		expect(
			t.discord.callsSince(
				start,
				(c) =>
					c.route === POST_MSG &&
					c.params.channel_id === elsewhere.id,
			),
		).toEqual([]);
	});

	it("the welcome message fills in {Mention} and {Name}", async () => {
		const s = setup();
		await configure(s, "ip!ticket welcome Hi {Mention} ({Name})!");
		const { header } = await openTicket(s);
		expect(t.discord.redact(header.content)).toBe(
			"<@<user:member>>, Hi <@<user:member>> (member)!",
		);
	});

	it("two quick presses of the ticket button create one channel", async () => {
		const s = setup();
		await configure(s);
		let start = t.discord.mark();
		t.discord.userSends(s.config, s.owner, "ip!createticketbtn Ticket");
		const posted = await t.discord.waitForBotMessage(s.config, {
			after: start,
		});
		const button = t.discord.botMessagesIn(s.config).at(-1)!;
		const id = posted.body.components[0].components[0].custom_id;
		start = t.discord.mark();
		const a = t.discord.clickButton(button, s.member, id);
		const b = t.discord.clickButton(button, s.member, id);
		const first = await t.discord.waitForInteractionResponse(a, { nth: 1 });
		const second = await t.discord.waitForInteractionResponse(b, {
			nth: 1,
		});
		expect(
			t.discord.callsSince(start, (c) => c.route === CREATE_CHANNEL),
		).toHaveLength(1);
		expect(second.data.content).toBe(first.data.content);
	});
});

describe("ticket close with two bot processes", () => {
	// production layout: the scheduler (process 0) runs every stored timed event, also
	// those of guilds that process 1 holds
	const t = useBot({ shards: 2, botProcesses: 2, timerScale: 100 });

	it("🗑️ during the delete delay after a stored autoclose doesn't close the ticket again", async () => {
		let id: string;
		do id = snowflake();
		while (shardOf(id, 2) !== 1);
		const guild = t.discord.createGuild({ id });
		const botRole = guild.roles.find((r) => r.name === "inter·punct")!;
		const config = guild.addChannel("config");
		const category = guild.addChannel("TICKETS", {
			type: 4,
			overwrites: [
				{ id: guild.id, type: 0, allow: 0n, deny: Perm.ViewChannel },
				{ id: botRole.id, type: 0, allow: Perm.ViewChannel, deny: 0n },
			],
		});
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		const invitation = t.discord.existingMessage(
			config,
			guild.owner,
			"React to open a ticket",
		);
		await t.bot.query(
			"insert into guilds (id, prefix, ticket) values (?, ?, ?)",
			[
				guild.id,
				"ip!",
				JSON.stringify({
					main: {
						category: category.id,
						invitation: {
							channel: config.id,
							message: invitation.id,
						},
						joinmsg: "Hi.",
						autoclose: 10 * 60 * 1000,
						deletetime: 5 * 60 * 1000,
						dm_on_close: false,
					},
				}),
			],
		);
		t.discord.deliverGuild(guild);
		let start = t.discord.mark();
		t.discord.userReacts(invitation, member, "📬");
		await t.discord.waitForCall((c) => c.route === CREATE_CHANNEL, {
			after: start,
		});
		const channel = t.discord.channelNamed(guild, "ticket-" + member.id)!;
		await t.discord.waitForBotMessage(channel, { after: start });
		const header = t.discord.botMessagesIn(channel)[0]!;

		// the ten minutes pass: process 0 closes the ticket
		const search = "TICKET_AUTOCLOSE:" + channel.id;
		await vi.waitFor(async () => {
			const rows = await t.bot.query(
				"select id from timed_events_at2 where search = ?",
				[search],
			);
			expect(rows).toHaveLength(1);
		});
		start = t.discord.mark();
		await t.bot.query(
			"update timed_events_at2 set time = ? where search = ?",
			[Date.now() - 1000, search],
		);
		await t.discord.waitForBotMessage(channel, {
			after: start,
			match: /^Ticket closed/,
		});
		// staff press 🗑️ while it waits to be deleted (in process 1)
		t.discord.userReacts(header, guild.owner, "🗑️");
		await sleep(1000);
		expect(
			t.discord
				.callsSince(
					start,
					(c) =>
						c.route === POST_MSG &&
						c.params.channel_id === channel.id,
				)
				.map((c) => t.discord.redact(c.body.content)),
		).toMatchInlineSnapshot(`
			[
			  "10 minutes inactivity",
			  "Ticket closed by <@<user:member>> for inactivity. This channel will be deleted in 5 minutes.",
			]
		`);
	});
});
