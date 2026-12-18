// Opening a ticket with the CREATETICKET button (posted by the /ticket panel): the
// channel, its header message, an existing ticket, a missing or full category, the
// welcome message and its pings, the question asked before, autoclose and its warning, and
// restarts. The invitation reaction opens tickets the same way (ticket-panel.test.ts).

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { buttonsOf, textOf } from "../harness/layout";
import {
	ALL_PERMISSIONS,
	Perm,
	type FakeChannel,
	type FakeGuild,
	type FakeMessage,
	type FakeUser,
} from "../../sim/fake-discord";
import { Panel, untimed } from "../harness/features/panels";
import {
	addTicketCategory,
	postTicketButton,
} from "../harness/features/tickets";
import { sleep } from "../../src/lib/sleep";
import { waitForBot } from "../../sim/fake-discord/waiting";
import { ROUTES } from "../../sim/fake-discord/route-names";

/**
 * The bot's timers run this many times faster (sim/start-bot/fast-timers.cjs): an autoclose
 * of 1 s comes 200 ms after the ticket opens.
 */
const SCALE = 5;

describe("ticket creation: the CREATETICKET button", () => {
	const t = useBot({ timerScale: SCALE });

	/**
	 * Resolves once the autoclose of the ticket in `s` has run (whatever it did), from the
	 * bot's event number `from` on.
	 */
	const autocloseRan = (s: Setup, from = 0) =>
		t.bot.waitForEvent(
			{
				event: "memoryTimedEventRan",
				guild: s.guild.id,
				kind: "ticket_autoclose",
			},
			{ from },
		);

	type Setup = {
		guild: FakeGuild;
		owner: FakeUser;
		member: FakeUser;
		config: FakeChannel;
		category: FakeChannel;
		staff: { id: string };
		button: FakeMessage;
		customId: string;
		/** with `invitation`: the message whose reactions open tickets */
		invitation?: FakeMessage;
	};

	type Ids = { category: string; config: string; staff: string };

	/**
	 * A guild with a ticket category (@everyone can't see it, interpunct and the staff
	 * role can), its ticket config stored before the bot sees the guild, and a
	 * CREATETICKET button posted with the ticket panel's Post the button.
	 */
	async function setup(
		opts: {
			ticket?: (ids: Ids) => object;
			botPermissions?: bigint;
			/** what the staff role's overwrite on the category allows */
			staffAllow?: bigint;
			/** channels already in the category */
			fill?: number;
			/** anyone may mention the staff role (old texts ping only such roles) */
			staffMentionable?: boolean;
			/** an invitation to react on, in #config, as set up before the button */
			invitation?: boolean;
		} = {},
	): Promise<Setup> {
		const guild = t.discord.createGuild({
			botPermissions: opts.botPermissions,
		});
		const staff = guild.addRole("staff");
		if (opts.staffMentionable) guild.setRoleMentionable(staff, true);
		const config = guild.addChannel("config");
		const category = addTicketCategory(guild, [
			{
				id: staff.id,
				type: 0,
				allow: opts.staffAllow ?? Perm.ViewChannel,
				deny: 0n,
			},
		]);
		for (let i = 0; i < (opts.fill ?? 0); i++)
			guild.addChannel("old-" + i, { parent_id: category.id });
		const member = guild.addUser("member");
		const ticket = opts.ticket?.({
			category: category.id,
			config: config.id,
			staff: staff.id,
		}) ?? {
			category: category.id,
			welcome: "Please describe your request.",
			deleteAfter: 1000,
		};
		const invitation = opts.invitation
			? t.discord.existingMessage(
					config,
					guild.owner,
					"React to open a ticket.",
				)
			: undefined;
		await t.bot.query(
			"insert into guilds (id, prefix, ticket) values (?, ?, ?)",
			[
				guild.id,
				"ip!",
				JSON.stringify({
					...ticket,
					...(invitation
						? {
								invitation: {
									channel: config.id,
									message: invitation.id,
								},
							}
						: {}),
				}),
			],
		);
		t.discord.deliverGuild(guild);

		const { button, customId } = await postTicketButton(
			t.discord,
			config,
			guild.owner,
			"Ticket",
		);
		return {
			guild,
			owner: guild.owner,
			member,
			config,
			category,
			staff,
			button,
			customId,
			...(invitation ? { invitation } : {}),
		};
	}

	/** `user` reacts 📬 on the invitation; resolves once the bot has answered in their ticket. */
	async function react(s: Setup, user: FakeUser = s.member) {
		const start = t.discord.mark();
		t.discord.userReacts(s.invitation!, user, "📬");
		await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.postMessage &&
				c.params.channel === ticketOf(s, user)?.id,
			{ after: start },
		);
		return { start };
	}

	/** `user` clicks the button; resolves with the defer and the edited answer. */
	async function press(s: Setup, user: FakeUser = s.member) {
		const start = t.discord.mark();
		const click = t.discord.clickButton(s.button, user, s.customId);
		const first = await t.discord.waitForInteractionResponse(click);
		const answer = await t.discord.waitForInteractionResponse(click, {
			nth: 1,
		});
		return { start, first, answer };
	}

	/** What a message shows (a card's text too) and may ping (not the transport's other fields). */
	function shown(body: any) {
		return t.discord.redact({
			content: textOf(body),
			allowed_mentions: body.allowed_mentions,
		});
	}

	function ticketOf(s: Setup, user: FakeUser = s.member) {
		return t.discord.channelNamed(s.guild, "ticket-" + user.id)!;
	}

	// ---------------------------------------------------------------- the channel

	it("creates the channel with the category's overwrites plus one for the creator, then the header", async () => {
		const s = await setup();
		const { start, first, answer } = await press(s);
		expect(first).toEqual({
			kind: "callback",
			type: 5,
			data: { flags: 64 },
		});
		const channel = ticketOf(s);
		expect(answer).toEqual({
			kind: "edit_original",
			data: {
				content: `Your ticket is open: <#${channel.id}>.`,
				allowed_mentions: { parse: [], users: [], roles: [] },
				components: [],
			},
		});
		const created = t.discord.callsSince(
			start,
			(c) => c.route === ROUTES.createChannel,
		)[0]!;
		expect(t.discord.redact(created.body)).toEqual({
			name: "ticket-<user:member>",
			type: 0,
			parent_id: "<channel:TICKETS>",
			topic: "~ <@<user:member>>'s ticket",
			permission_overwrites: [
				{
					id: "<guild:test guild>",
					type: 0,
					allow: "0",
					deny: String(Perm.ViewChannel),
				},
				{
					id: "<role:inter·punct>",
					type: 0,
					allow: String(Perm.ViewChannel),
					deny: "0",
				},
				{
					id: "<role:staff>",
					type: 0,
					allow: String(Perm.ViewChannel),
					deny: "0",
				},
				{
					id: "<user:member>",
					type: 1,
					allow: String(Perm.ViewChannel),
					deny: "0",
				},
			],
		});
		const header = t.discord.callsSince(
			start,
			(c) =>
				c.route === ROUTES.postMessage &&
				c.params.channel === channel.id,
		)[0]!;
		expect(shown(header.body)).toEqual({
			content: "<@<user:member>>, Please describe your request.",
			allowed_mentions: {
				parse: [],
				users: ["<user:member>"],
				roles: [],
			},
		});
		// a card, with the Close button in it, before the answer
		expect(header.body.flags).toBe(1 << 15);
		expect(buttonsOf(header.body).map((b) => [b.label, b.style])).toEqual([
			["Close", 4],
		]);
		// nothing else: no reaction, no staff ping until the creator writes
		expect(
			t.discord
				.callsSince(start, (c) => c.method !== "GET")
				.map((c) => c.route),
		).toEqual([
			"POST /interactions/:interaction/:token/callback",
			ROUTES.createChannel,
			ROUTES.postMessage,
			"PATCH /webhooks/:app/:token/messages/@original",
		]);
	});

	it("with assignment on, the header has Close and Claim buttons", async () => {
		const s = await setup({
			ticket: (ids) => ({
				category: ids.category,
				welcome: "Hi.",
				claiming: true,
			}),
		});
		const { start } = await press(s);
		const channel = ticketOf(s);
		const header = t.discord.callsSince(
			start,
			(c) =>
				c.route === ROUTES.postMessage &&
				c.params.channel === channel.id,
		)[0]!;
		expect(buttonsOf(header.body).map((b) => b.label)).toEqual([
			"Close",
			"Claim",
		]);
	});

	it("anyone can press it; the presser's permissions aren't checked", async () => {
		const s = await setup();
		const nobody = t.discord.createUser("nobody");
		s.guild.addMember(nobody);
		const { answer } = await press(s, nobody);
		expect(answer.data.content).toBe(
			`Your ticket is open: <#${ticketOf(s, nobody).id}>.`,
		);
	});

	// ---------------------------------------------------------------- an existing ticket

	it("an open ticket: answers with its link, and posts nothing in it", async () => {
		const s = await setup();
		const first = await press(s);
		const channel = ticketOf(s);
		const again = await press(s);
		expect(again.answer).toEqual({
			...first.answer,
			data: {
				...first.answer.data,
				content: `You have a ticket open already: <#${channel.id}>.`,
			},
		});
		expect(
			t.discord.callsSince(
				again.start,
				(c) => c.route === ROUTES.createChannel,
			),
		).toEqual([]);
		// the answer is the link: the ticket gets no "your ticket is here" ping
		expect(
			t.discord.callsSince(
				again.start,
				(c) => c.method !== "GET" && c.params.channel === channel.id,
			),
		).toEqual([]);
	});

	it("an open ticket, asked for by reaction: the stored alreadyOpen text in it, with {Mention} and {Name}", async () => {
		const s = await setup({
			invitation: true,
			staffMentionable: true,
			ticket: (ids) => ({
				category: ids.category,
				welcome: "Hi.",
				texts: {
					alreadyOpen:
						"{Name} ({Mention}): over here, <@&" + ids.staff + ">",
				},
			}),
		});
		t.discord.allowPings(); // the stored message pings the staff role
		await press(s);
		const again = await react(s);
		const msg = t.discord.callsSince(
			again.start,
			(c) =>
				c.route === ROUTES.postMessage &&
				c.params.channel === ticketOf(s).id,
		)[0]!;
		expect(shown(msg.body)).toEqual({
			content: "member (<@<user:member>>): over here, <@&<role:staff>>",
			allowed_mentions: {
				parse: [],
				users: ["<user:member>"],
				roles: ["<role:staff>"],
			},
		});
	});

	it("an old alreadyOpen text pings neither @everyone nor a role nobody may mention", async () => {
		const s = await setup({
			invitation: true,
			ticket: (ids) => ({
				category: ids.category,
				welcome: "Hi.",
				texts: {
					alreadyOpen: "@everyone {Mention} <@&" + ids.staff + ">",
				},
			}),
		});
		await press(s);
		const again = await react(s);
		const msg = t.discord.callsSince(
			again.start,
			(c) =>
				c.route === ROUTES.postMessage &&
				c.params.channel === ticketOf(s).id,
		)[0]!;
		expect(shown(msg.body).allowed_mentions).toEqual({
			parse: [],
			users: ["<user:member>"],
			roles: [],
		});
	});

	it("a channel named ticket-<user> anywhere in the server counts as their ticket; closing-ticket-<user> doesn't", async () => {
		const s = await setup();
		const elsewhere = s.guild.addChannel("ticket-" + s.member.id);
		await t.discord.eventsHandled(); // CHANNEL_CREATE
		const { answer } = await press(s);
		expect(answer.data.content).toBe(
			`You have a ticket open already: <#${elsewhere.id}>.`,
		);

		const other = t.discord.createUser("other");
		s.guild.addMember(other);
		s.guild.addChannel("closing-ticket-" + other.id, {
			parent_id: s.category.id,
		});
		await t.discord.eventsHandled();
		const { start } = await press(s, other);
		expect(
			t.discord.callsSince(
				start,
				(c) => c.route === ROUTES.createChannel,
			),
		).toHaveLength(1);
	});

	// ---------------------------------------------------------------- the category

	it("tickets turned off after the button was posted: says how to set them up", async () => {
		const s = await setup();
		// the panel's Turn tickets off, and its confirmation (a private reply)
		t.discord.storeInteractionReplies = true;
		try {
			const panel = await Panel.open(
				t.discord,
				s.config,
				s.owner,
				"ip!ticket",
			);
			await panel.press("Turn tickets off");
			const confirm = new Panel(
				t.discord,
				t.discord.botMessagesIn(s.config).at(-1)!,
				s.owner,
			);
			expect(confirm.text).toMatch(/^\*\*Turn tickets off\?\*\*/);
			await confirm.press("Turn tickets off");
			expect(confirm.text).toMatch(/^Tickets are off\./);
		} finally {
			t.discord.storeInteractionReplies = false;
		}
		const click = t.discord.clickButton(s.button, s.member, s.customId);
		expect(
			t.discord.redact(await t.discord.waitForInteractionResponse(click)),
		).toEqual({
			kind: "callback",
			type: 4,
			data: {
				content:
					"<:error:0> Tickets are not set up on this server. An admin can set them up with </ticket:<id>>; see <https://interpunct.info/help/ticket/setup>.",
				flags: 64,
				allowed_mentions: { parse: [], users: [], roles: [] },
				components: [],
			},
		});
	});

	const MISSING = {
		kind: "edit_original",
		data: {
			content:
				"<:error:0> The ticket category is missing. Ask an admin to choose one in </ticket:<id>>.",
			allowed_mentions: { parse: [], users: [], roles: [] },
			components: [],
		},
	};

	it("the category was deleted: asks for it to be set again", async () => {
		const s = await setup({
			ticket: () => ({ category: "123456789012345678" }),
		});
		const { start, answer } = await press(s);
		expect(t.discord.redact(answer)).toEqual(MISSING);
		expect(
			t.discord.callsSince(
				start,
				(c) => c.route === ROUTES.createChannel,
			),
		).toEqual([]);
	});

	it("the stored category is a text channel: the same answer", async () => {
		const s = await setup({
			ticket: (ids) => ({ category: ids.config }),
		});
		const { answer } = await press(s);
		expect(t.discord.redact(answer)).toEqual(MISSING);
	});

	/**
	 * Discord refuses to create the channel (status `status`): the press is deferred, then
	 * answered privately with what to check and a code for the support server; nothing is
	 * posted in the channel.
	 */
	async function pressRefused(s: Setup, status: number) {
		const { start, first, answer } = await press(s);
		expect(first).toEqual({
			kind: "callback",
			type: 5,
			data: { flags: 64 },
		});
		expect(answer).toEqual({
			kind: "edit_original",
			data: {
				content: expect.stringMatching(
					/^<:error:0> Discord refused inter·punct a permission it needed for that\. Check inter·punct's role permissions in this channel and the channel's own permissions, then try again\. If it happens again, tell the support server this code: `\w+`\./,
				),
				allowed_mentions: { parse: [] },
			},
		});
		const refused = t.discord.callsSince(
			start,
			(c) => c.route === ROUTES.createChannel,
		)[0]!;
		expect(refused.status).toBe(status);
		expect(
			t.discord.callsSince(
				start,
				(c) => c.params.channel === s.config.id,
			),
		).toEqual([]);
	}

	it("the category is full (50 channels): says so, without asking Discord", async () => {
		const s = await setup({ fill: 50 });
		const { start, answer } = await press(s);
		expect(t.discord.redact(answer)).toEqual({
			kind: "edit_original",
			data: {
				content:
					"<:error:0> The ticket category is full: Discord allows 50 channels in a category. Ask an admin to delete old tickets, or to choose another category in </ticket:<id>>.",
				allowed_mentions: { parse: [], users: [], roles: [] },
				components: [],
			},
		});
		expect(
			t.discord.callsSince(
				start,
				(c) => c.route === ROUTES.createChannel,
			),
		).toEqual([]);
	});

	it("the bot can't manage channels: Discord refuses, what to check", async () => {
		t.bot.allowErrorLogs();
		const s = await setup({
			botPermissions:
				ALL_PERMISSIONS & ~Perm.Administrator & ~Perm.ManageChannels,
		});
		await pressRefused(s, 403);
	});

	it("a category overwrite allows a permission the bot lacks: Discord refuses, what to check", async () => {
		t.bot.allowErrorLogs();
		const s = await setup({
			botPermissions:
				ALL_PERMISSIONS & ~Perm.Administrator & ~Perm.MentionEveryone,
			staffAllow: Perm.ViewChannel | Perm.MentionEveryone,
		});
		await pressRefused(s, 403);
	});

	// ---------------------------------------------------------------- the welcome message

	it("no welcome message: the ticket starts with a short one of the bot's", async () => {
		const s = await setup({
			ticket: (ids) => ({ category: ids.category }),
		});
		const { start } = await press(s);
		const header = t.discord.callsSince(
			start,
			(c) =>
				c.route === ROUTES.postMessage &&
				c.params.channel === ticketOf(s).id,
		)[0]!;
		expect(t.discord.redact(textOf(header.body))).toBe(
			"<@<user:member>>, Thanks for opening a ticket. Write what you need here, and the staff will answer.",
		);
	});

	it("transcripts on: the first message says messages are copied", async () => {
		const s = await setup({
			ticket: (ids) => ({
				category: ids.category,
				welcome: "Hi.",
				transcripts: ids.config,
			}),
		});
		const { start } = await press(s);
		const header = t.discord.callsSince(
			start,
			(c) =>
				c.route === ROUTES.postMessage &&
				c.params.channel === ticketOf(s).id,
		)[0]!;
		expect(t.discord.redact(textOf(header.body))).toBe(
			"<@<user:member>>, Hi.\n-# A copy of each message here goes to the staff's transcripts.",
		);
	});

	it("the welcome pings the creator and what its setter could ping (welcomeMentions)", async () => {
		const s = await setup({
			ticket: (ids) => ({
				category: ids.category,
				welcome: `Hi <@&${ids.staff}> <@&111111111111111111>, {Mention} {Name}`,
				welcomeMentions: {
					parse: [],
					users: [],
					roles: [ids.staff],
				},
			}),
		});
		t.discord.allowPings(); // the staff role ping is the point
		const { start } = await press(s);
		const header = t.discord.callsSince(
			start,
			(c) =>
				c.route === ROUTES.postMessage &&
				c.params.channel === ticketOf(s).id,
		)[0]!;
		// {Mention} and {Name} are filled in
		expect(shown(header.body)).toEqual({
			content:
				"<@<user:member>>, Hi <@&<role:staff>> <@&<id>>, <@<user:member>> member",
			allowed_mentions: {
				parse: [],
				users: ["<user:member>"],
				roles: ["<role:staff>"],
			},
		});
	});

	it("a welcome stored by the old bot (no welcomeMentions) pings the roles anyone may mention", async () => {
		const s = await setup({
			staffMentionable: true,
			ticket: (ids) => ({
				category: ids.category,
				welcome: `Hi <@&${ids.staff}>`,
			}),
		});
		t.discord.allowPings();
		const { start } = await press(s);
		const header = t.discord.callsSince(
			start,
			(c) =>
				c.route === ROUTES.postMessage &&
				c.params.channel === ticketOf(s).id,
		)[0]!;
		expect(t.discord.redact(header.body.allowed_mentions)).toEqual({
			parse: [],
			users: ["<user:member>"],
			roles: ["<role:staff>"],
		});
	});

	it("the staff ping is not sent when the ticket opens", async () => {
		const s = await setup({
			ticket: (ids) => ({
				category: ids.category,
				welcome: "Hi.",
				ping: `<@&${ids.staff}> new ticket`,
			}),
		});
		const { start } = await press(s);
		await waitForBot(t.discord);
		expect(
			t.discord
				.callsSince(start, (c) => c.route === ROUTES.postMessage)
				.map((c) => t.discord.redact(textOf(c.body))),
		).toEqual(["<@<user:member>>, Hi."]);
	});

	// ---------------------------------------------------------------- the question

	it("a question: the form's answer is quoted under the welcome, the ticket counts as written in, and the staff are pinged", async () => {
		const s = await setup({
			staffMentionable: true,
			ticket: (ids) => ({
				category: ids.category,
				welcome: "Hi.",
				question: "What's your account name?",
				ping: `<@&${ids.staff}> new ticket`,
				// 300 ms at SCALE: after the answer marks the ticket written
				autoclose: 1500,
			}),
		});
		t.discord.allowPings(); // the staff role ping is the point
		const button = new Panel(t.discord, s.button, s.member);
		const start = t.discord.mark();
		await button.press("Ticket");
		await button.submit({
			"What's your account name?": "  speedy @everyone\nsecond line ",
		});
		const channel = ticketOf(s);
		await autocloseRan(s);
		expect(
			t.discord
				.callsSince(
					start,
					(c) =>
						c.method !== "GET" &&
						c.params.channel === channel.id &&
						c.route !== ROUTES.putMyReaction,
				)
				.map((c) =>
					c.route === ROUTES.postMessage
						? shown(c.body)
						: t.discord.redact([c.route, c.body]),
				),
		).toMatchInlineSnapshot(`
			[
			  {
			    "allowed_mentions": {
			      "parse": [],
			      "roles": [],
			      "users": [
			        "<user:member>",
			      ],
			    },
			    "content": "<@<user:member>>, Hi.",
			  },
			  {
			    "allowed_mentions": {
			      "parse": [],
			      "roles": [],
			      "users": [],
			    },
			    "content": "**What's your account name?** · <@<user:member>>
			> speedy @everyone
			> second line",
			  },
			  [
			    "PATCH /channels/:channel",
			    {
			      "topic": "+ <@<user:member>>'s ticket",
			    },
			  ],
			  {
			    "allowed_mentions": {
			      "parse": [],
			      "roles": [
			        "<role:staff>",
			      ],
			      "users": [],
			    },
			    "content": "<@&<role:staff>> new ticket",
			  },
			]
		`);
	});

	it("a question taken out while the member had its form open: their answer still starts the ticket", async () => {
		const s = await setup({
			ticket: (ids) => ({
				category: ids.category,
				welcome: "Hi.",
				question: "What's your account name?",
			}),
		});
		const button = new Panel(t.discord, s.button, s.member);
		await button.press("Ticket");
		const panel = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!ticket",
		);
		// the panel's second Edit: the welcome message's is first
		await panel.press("Edit", { nth: 1 });
		await panel.submit({ Question: "" });
		const start = t.discord.mark();
		await button.submit({ "What's your account name?": "speedy" });
		const channel = ticketOf(s);
		const answer = await t.discord.waitForBotMessage(channel, {
			after: start,
			matchText: /speedy/,
		});
		expect(shown(answer.body).content).toBe(
			"**Their answer** · <@<user:member>>\n> speedy",
		);
	});

	// ---------------------------------------------------------------- autoclose

	it("autoclose: a quarter of the time before (at most an hour), the creator is told when it closes", async () => {
		const s = await setup({
			ticket: (ids) => ({
				category: ids.category,
				welcome: "Hi.",
				autoclose: 10 * 60_000,
			}),
		});
		await press(s);
		const channel = ticketOf(s);
		const rows = await t.bot.query<{ id: number; due_at: string }>(
			"select id, due_at from timed_events where key = ? and completed = ? order by due_at",
			["TICKET_AUTOCLOSE:" + channel.id, false],
		);
		// the warning, then the autoclose 2.5 minutes after it
		expect(rows).toHaveLength(2);
		const apart = Number(rows[1]!.due_at) - Number(rows[0]!.due_at);
		// each is scheduled at its own now: a few milliseconds apart
		expect(Math.abs(apart - 2.5 * 60_000)).toBeLessThan(100);
		const start = t.discord.mark();
		// the warning's time passes while the bot is down
		await t.bot.restart(async () => {
			await t.bot.query(
				"update timed_events set due_at = ? where id = ?",
				[Date.now() - 1000, rows[0]!.id],
			);
		});
		const warning = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(t.discord.redact(untimed(warning.body.content))).toBe(
			"<@<user:member>>, this ticket closes <t:…:R> because nothing has been written in it yet. Write a message to keep it open.",
		);
		expect(warning.body.allowed_mentions).toEqual({
			parse: [],
			users: [s.member.id],
			roles: [],
		});
	});

	it("autoclose: no warning before an autoclose under four minutes", async () => {
		const s = await setup({
			ticket: (ids) => ({
				category: ids.category,
				welcome: "Hi.",
				autoclose: 3 * 60_000,
			}),
		});
		await press(s);
		const rows = await t.bot.query(
			"select id from timed_events where key = ? and completed = ?",
			["TICKET_AUTOCLOSE:" + ticketOf(s).id, false],
		);
		expect(rows).toHaveLength(1);
	});

	it("autoclose: a ticket nobody wrote in is closed for inactivity, by the creator", async () => {
		const s = await setup({
			ticket: (ids) => ({
				category: ids.category,
				welcome: "Hi.",
				autoclose: 1000,
				deleteAfter: 1000,
			}),
		});
		const { start } = await press(s);
		const channel = ticketOf(s);
		const closed = await t.discord.waitForBotMessage(channel, {
			after: start,
			matchText: /^🔒 Closed/,
		});
		expect(untimed(textOf(closed.body))).toBe(
			"🔒 Closed because nothing was written in it for 1 second. This channel is deleted <t:…:R>.",
		);
		await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.deleteChannel &&
				c.params.channel === channel.id,
			{ after: start },
		);
	});

	it("autoclose: a ticket the creator wrote in stays open", async () => {
		const s = await setup({
			ticket: (ids) => ({
				category: ids.category,
				invitation: { channel: ids.config, message: ids.config },
				welcome: "Hi.",
				// 300 ms at SCALE: after the message marks the ticket written
				autoclose: 1500,
			}),
		});
		const { start } = await press(s);
		const channel = ticketOf(s);
		t.discord.userSends(channel, s.member, "here's my request");
		// the autoclose runs, finds the ticket written in, and does nothing
		await autocloseRan(s);
		// the header, then the topic marked active (+), and nothing more
		expect(
			t.discord
				.callsSince(start, (c) => c.params.channel === channel.id)
				.map((c) => c.route)
				.filter(
					(r) => r !== ROUTES.putMyReaction && !r.startsWith("GET "),
				),
		).toEqual([ROUTES.postMessage, "PATCH /channels/:channel"]);
		expect((channel as { topic?: string }).topic).toBe(
			`+ <@${s.member.id}>'s ticket`,
		);
	});

	it("autoclose: without an invitation set, a ticket the creator wrote in stays open", async () => {
		const s = await setup({
			ticket: (ids) => ({
				category: ids.category,
				welcome: "Hi.",
				// 300 ms at SCALE: after the message marks the ticket written
				autoclose: 1500,
			}),
		});
		const { start } = await press(s);
		const channel = ticketOf(s);
		t.discord.userSends(channel, s.member, "here's my request");
		// the autoclose runs, finds the ticket written in, and does nothing
		await autocloseRan(s);
		expect(
			t.discord.callsSince(
				start,
				(c) =>
					c.route === ROUTES.deleteChannel ||
					(c.route === ROUTES.postMessage &&
						c.params.channel === channel.id &&
						/^🔒 Closed/.test(textOf(c.body))),
			),
		).toEqual([]);
	});

	it("autoclose: a ticket deleted before the time is left alone", async () => {
		const s = await setup({
			ticket: (ids) => ({
				category: ids.category,
				welcome: "Hi.",
				// 300 ms at SCALE: after the channel is deleted
				autoclose: 1500,
			}),
		});
		await press(s);
		const channel = ticketOf(s);
		const del = t.discord.mark();
		const from = t.bot.events().length;
		t.discord.userDeletesChannel(channel); // staff delete it by hand
		// the autoclose runs after that, finds no ticket, and does nothing
		await autocloseRan(s, from);
		expect(
			t.discord
				.callsSince(
					del,
					(c) =>
						c.method !== "GET" && c.params.channel === channel.id,
				)
				.map((c) => [c.route, c.status, c.body.content]),
		).toEqual([]);
	});

	it("autoclose: a ticket open when tickets are turned off is left alone", async () => {
		const s = await setup({
			ticket: (ids) => ({
				category: ids.category,
				welcome: "Hi.",
				// 500 ms at SCALE: after tickets are turned off below
				autoclose: 2500,
				deleteAfter: 1000,
			}),
		});
		await press(s);
		const channel = ticketOf(s);
		t.discord.storeInteractionReplies = true;
		try {
			const panel = await Panel.open(
				t.discord,
				s.config,
				s.owner,
				"ip!ticket",
			);
			await panel.press("Turn tickets off");
			const confirm = new Panel(
				t.discord,
				t.discord.botMessagesIn(s.config).at(-1)!,
				s.owner,
			);
			await confirm.press("Turn tickets off");
		} finally {
			t.discord.storeInteractionReplies = false;
		}
		const off = t.discord.mark();
		const from = t.bot.events().length;
		// the autoclose runs after that, finds tickets off, and does nothing
		await autocloseRan(s, from);
		expect(
			t.discord
				.callsSince(
					off,
					(c) =>
						c.method !== "GET" && c.params.channel === channel.id,
				)
				.map((c) => [c.route, t.discord.redact(c.body?.content ?? "")]),
		).toEqual([]);
	});

	// ---------------------------------------------------------------- restarts

	it("a button posted before a restart still opens a ticket after it", async () => {
		const s = await setup();
		await t.bot.restart();
		const { answer } = await press(s);
		expect(answer.data.content).toBe(
			`Your ticket is open: <#${ticketOf(s).id}>.`,
		);
	});

	it("an autoclose of a minute or more survives a restart", async () => {
		const MIN10 = 10 * 60 * 1000;
		const s = await setup({
			ticket: (ids) => ({
				category: ids.category,
				welcome: "Hi.",
				autoclose: MIN10,
				deleteAfter: 1000,
			}),
		});
		const before = Date.now();
		await press(s);
		const channel = ticketOf(s);
		const row = (
			await t.bot.query<{ id: number; due_at: string }>(
				"select id, due_at from timed_events where key = ? and completed = ? order by due_at desc",
				["TICKET_AUTOCLOSE:" + channel.id, false],
			)
		)[0]!;
		expect(Number(row.due_at) - before).toBeGreaterThanOrEqual(MIN10);

		// the bot restarts; while it is down, the ticket's ten minutes pass
		const start = t.discord.mark();
		await t.bot.restart(async () => {
			await t.bot.query(
				"update timed_events set due_at = ? where id = ?",
				[Date.now() - 1000, row.id],
			);
		});
		const closed = await t.discord.waitForBotMessage(channel, {
			after: start,
			matchText: /^🔒 Closed/,
		});
		expect(untimed(textOf(closed.body))).toBe(
			"🔒 Closed because nothing was written in it for 10 minutes. This channel is deleted <t:…:R>.",
		);
		await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.deleteChannel &&
				c.params.channel === channel.id,
			{ after: start },
		);
	});

	it("an autoclose under a minute is a timer: lost on a restart, as autodeletes", async () => {
		const s = await setup({
			ticket: (ids) => ({
				category: ids.category,
				welcome: "Hi.",
				autoclose: 1500,
			}),
		});
		await press(s);
		const opened = Date.now();
		const channel = ticketOf(s);
		// not stored: only the bot's timer has it
		expect(
			await t.bot.query("select id from timed_events where key = ?", [
				"TICKET_AUTOCLOSE:" + channel.id,
			]),
		).toEqual([]);
		const start = t.discord.mark();
		await t.bot.restart();
		// past the time the lost autoclose was due (1.5 s, 300 ms at SCALE)
		await sleep(opened + 1500 / SCALE + 200 - Date.now());
		expect(
			t.discord.callsSince(
				start,
				(c) => c.method !== "GET" && c.params.channel === channel.id,
			),
		).toEqual([]);
	});
});
