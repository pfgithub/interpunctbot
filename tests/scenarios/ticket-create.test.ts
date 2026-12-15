// Opening a ticket with the CREATETICKET button (posted by the /ticket panel): the
// channel, its header message, an existing ticket, a missing or full category, the
// welcome message and its pings, autoclose and restarts. The invitation reaction opens
// tickets the same way (tickets.test.ts).

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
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
import { bodyText, Panel, untimed, waitForBotText } from "../harness/panels";
import { postTicketButton } from "../harness/tickets";

const CREATE_CHANNEL = "POST /guilds/:guild_id/channels";
const DELETE_CHANNEL = "DELETE /channels/:channel_id";
const POST_MSG = "POST /channels/:channel_id/messages";
const PUT_REACTION =
	"PUT /channels/:channel_id/messages/:message_id/reactions/:emoji/@me";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("ticket creation: the CREATETICKET button", () => {
	const t = useBot();

	type Setup = {
		guild: FakeGuild;
		owner: FakeUser;
		member: FakeUser;
		config: FakeChannel;
		category: FakeChannel;
		staff: { id: string };
		button: FakeMessage;
		customId: string;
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
		} = {},
	): Promise<Setup> {
		const guild = t.discord.createGuild({
			botPermissions: opts.botPermissions,
		});
		const botRole = guild.roles.find((r) => r.name === "inter·punct")!;
		const staff = guild.addRole("staff");
		const config = guild.addChannel("config");
		const category = guild.addChannel("TICKETS", {
			type: 4,
			overwrites: [
				{ id: guild.id, type: 0, allow: 0n, deny: Perm.ViewChannel },
				{ id: botRole.id, type: 0, allow: Perm.ViewChannel, deny: 0n },
				{
					id: staff.id,
					type: 0,
					allow: opts.staffAllow ?? Perm.ViewChannel,
					deny: 0n,
				},
			],
		});
		for (let i = 0; i < (opts.fill ?? 0); i++)
			guild.addChannel("old-" + i, { parent_id: category.id });
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		const ticket = opts.ticket?.({
			category: category.id,
			config: config.id,
			staff: staff.id,
		}) ?? {
			main: {
				category: category.id,
				joinmsg: "Please describe your request.",
				deletetime: 1000,
			},
		};
		await t.bot.query(
			"insert into guilds (id, prefix, ticket) values (?, ?, ?)",
			[guild.id, "ip!", JSON.stringify(ticket)],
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
		};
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

	function reactionsOn(start: number, channel: FakeChannel) {
		return t.discord
			.callsSince(
				start,
				(c) =>
					c.route === PUT_REACTION &&
					c.params.channel_id === channel.id,
			)
			.map((c) => c.params.emoji);
	}

	/** What a message shows and may ping (not the transport's other fields). */
	function shown(body: any) {
		return t.discord.redact({
			content: body.content,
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
			(c) => c.route === CREATE_CHANNEL,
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
			(c) => c.route === POST_MSG && c.params.channel_id === channel.id,
		)[0]!;
		expect(shown(header.body)).toEqual({
			content: "<@<user:member>>, Please describe your request.",
			allowed_mentions: {
				parse: [],
				users: ["<user:member>"],
				roles: [],
			},
		});
		// the Close button, then the button's emoji as a reaction, all before the answer
		expect(
			header.body.components[0].components.map(
				(b: { label: string; style: number }) => [b.label, b.style],
			),
		).toEqual([["Close", 4]]);
		expect(reactionsOn(start, channel)).toEqual(["📬"]);
		// nothing else: no staff ping until the creator writes
		expect(
			t.discord
				.callsSince(start, (c) => c.method !== "GET")
				.map((c) => c.route),
		).toEqual([
			"POST /interactions/:interaction_id/:token/callback",
			CREATE_CHANNEL,
			POST_MSG,
			PUT_REACTION,
			"PATCH /webhooks/:app/:token/messages/@original",
		]);
	});

	it("with assignment on, the header has Close and Claim buttons, and 📬", async () => {
		const s = await setup({
			ticket: (ids) => ({
				main: {
					category: ids.category,
					joinmsg: "Hi.",
					enable_assignment: true,
				},
			}),
		});
		const { start } = await press(s);
		const channel = ticketOf(s);
		const header = t.discord.callsSince(
			start,
			(c) => c.route === POST_MSG && c.params.channel_id === channel.id,
		)[0]!;
		expect(
			header.body.components[0].components.map(
				(b: { label: string }) => b.label,
			),
		).toEqual(["Close", "Claim"]);
		expect(reactionsOn(start, channel)).toEqual(["📬"]);
	});

	it("anyone can press it; the presser's permissions aren't checked", async () => {
		const s = await setup();
		const nobody = t.discord.makeUser("nobody");
		s.guild.addMember(nobody);
		const { answer } = await press(s, nobody);
		expect(answer.data.content).toBe(
			`Your ticket is open: <#${ticketOf(s, nobody).id}>.`,
		);
	});

	// ---------------------------------------------------------------- an existing ticket

	it("an open ticket: says so in it with 📬, and answers with its link", async () => {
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
				(c) => c.route === CREATE_CHANNEL,
			),
		).toEqual([]);
		const msg = t.discord.callsSince(
			again.start,
			(c) => c.route === POST_MSG && c.params.channel_id === channel.id,
		)[0]!;
		expect(shown(msg.body)).toEqual({
			content: "<@<user:member>>, Your ticket is here.",
			allowed_mentions: {
				parse: [],
				users: ["<user:member>"],
				roles: [],
			},
		});
		expect(reactionsOn(again.start, channel)).toEqual(["📬"]);
	});

	it("an open ticket: the stored doublejoin message, with {Mention} and {Name}", async () => {
		const s = await setup({
			ticket: (ids) => ({
				main: {
					category: ids.category,
					joinmsg: "Hi.",
					messages: {
						doublejoin:
							"{Name} ({Mention}): over here, <@&" +
							ids.staff +
							">",
					},
				},
			}),
		});
		t.discord.allowPings(); // the stored message pings the staff role
		await press(s);
		const again = await press(s);
		const msg = t.discord.callsSince(
			again.start,
			(c) =>
				c.route === POST_MSG && c.params.channel_id === ticketOf(s).id,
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

	it("a channel named ticket-<user> anywhere in the server counts as their ticket; closing-ticket-<user> doesn't", async () => {
		const s = await setup();
		const elsewhere = s.guild.addChannel("ticket-" + s.member.id);
		await sleep(100); // CHANNEL_CREATE
		const { answer } = await press(s);
		expect(answer.data.content).toBe(
			`You have a ticket open already: <#${elsewhere.id}>.`,
		);

		const other = t.discord.makeUser("other");
		s.guild.addMember(other);
		s.guild.addChannel("closing-ticket-" + other.id, {
			parent_id: s.category.id,
		});
		await sleep(100);
		const { start } = await press(s, other);
		expect(
			t.discord.callsSince(start, (c) => c.route === CREATE_CHANNEL),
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
					"<:error:0> Tickets are not set up on this server. An admin can set them up with `/ticket`; see <https://interpunct.info/help/ticket/setup>.",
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
				"<:error:0> The ticket category is missing. Ask an admin to choose one in `/ticket`.",
			allowed_mentions: { parse: [], users: [], roles: [] },
			components: [],
		},
	};

	it("the category was deleted: asks for it to be set again", async () => {
		const s = await setup({
			ticket: () => ({ main: { category: "123456789012345678" } }),
		});
		const { start, answer } = await press(s);
		expect(t.discord.redact(answer)).toEqual(MISSING);
		expect(
			t.discord.callsSince(start, (c) => c.route === CREATE_CHANNEL),
		).toEqual([]);
	});

	it("the stored category is a text channel: the same answer", async () => {
		const s = await setup({
			ticket: (ids) => ({ main: { category: ids.config } }),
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
					/^<:error:0> Discord refused me a permission I needed for that\. Check my role's permissions in this channel and the channel's own permissions, then try again\. If it happens again, tell the support server this code: `\w+`\./,
				),
				allowed_mentions: { parse: [] },
			},
		});
		const refused = t.discord.callsSince(
			start,
			(c) => c.route === CREATE_CHANNEL,
		)[0]!;
		expect(refused.status).toBe(status);
		expect(
			t.discord.callsSince(
				start,
				(c) => c.params.channel_id === s.config.id,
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
					"<:error:0> The ticket category is full: Discord allows 50 channels in a category. Ask an admin to delete old tickets, or to choose another category in `/ticket`.",
				allowed_mentions: { parse: [], users: [], roles: [] },
				components: [],
			},
		});
		expect(
			t.discord.callsSince(start, (c) => c.route === CREATE_CHANNEL),
		).toEqual([]);
	});

	it("the bot can't manage channels: Discord refuses, what to check", async () => {
		const s = await setup({
			botPermissions:
				ALL_PERMISSIONS & ~Perm.Administrator & ~Perm.ManageChannels,
		});
		await pressRefused(s, 403);
	});

	it("a category overwrite allows a permission the bot lacks: Discord refuses, what to check", async () => {
		const s = await setup({
			botPermissions:
				ALL_PERMISSIONS & ~Perm.Administrator & ~Perm.MentionEveryone,
			staffAllow: Perm.ViewChannel | Perm.MentionEveryone,
		});
		await pressRefused(s, 403);
	});

	// ---------------------------------------------------------------- the welcome message

	it("no welcome message: says how to set one", async () => {
		const s = await setup({
			ticket: (ids) => ({ main: { category: ids.category } }),
		});
		const { start } = await press(s);
		const header = t.discord.callsSince(
			start,
			(c) =>
				c.route === POST_MSG && c.params.channel_id === ticketOf(s).id,
		)[0]!;
		expect(t.discord.redact(header.body.content)).toBe(
			"<@<user:member>>, No welcome message has been set. Admins can write one in `/ticket`.",
		);
	});

	it("transcripts on: the welcome message says messages are logged", async () => {
		const s = await setup({
			ticket: (ids) => ({
				main: {
					category: ids.category,
					joinmsg: "Hi.",
					transcripts: ids.config,
				},
			}),
		});
		const { start } = await press(s);
		const header = t.discord.callsSince(
			start,
			(c) =>
				c.route === POST_MSG && c.params.channel_id === ticketOf(s).id,
		)[0]!;
		expect(t.discord.redact(header.body.content)).toBe(
			"<@<user:member>>, Hi.\n\nMessages sent in this channel will be logged and visible to moderators.",
		);
	});

	it("the welcome pings the creator and what its setter could ping (joinmsgMentions)", async () => {
		const s = await setup({
			ticket: (ids) => ({
				main: {
					category: ids.category,
					joinmsg: `Hi <@&${ids.staff}> <@&111111111111111111>, {Mention} {Name}`,
					joinmsgMentions: {
						parse: [],
						users: [],
						roles: [ids.staff],
					},
				},
			}),
		});
		t.discord.allowPings(); // the staff role ping is the point
		const { start } = await press(s);
		const header = t.discord.callsSince(
			start,
			(c) =>
				c.route === POST_MSG && c.params.channel_id === ticketOf(s).id,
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

	it("a welcome stored by the old bot (no joinmsgMentions) pings every role it mentions", async () => {
		const s = await setup({
			ticket: (ids) => ({
				main: {
					category: ids.category,
					joinmsg: `Hi <@&${ids.staff}>`,
				},
			}),
		});
		t.discord.allowPings();
		const { start } = await press(s);
		const header = t.discord.callsSince(
			start,
			(c) =>
				c.route === POST_MSG && c.params.channel_id === ticketOf(s).id,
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
				main: {
					category: ids.category,
					joinmsg: "Hi.",
					ping: `<@&${ids.staff}> new ticket`,
				},
			}),
		});
		const { start } = await press(s);
		await sleep(300);
		expect(
			t.discord
				.callsSince(start, (c) => c.route === POST_MSG)
				.map((c) => t.discord.redact(c.body.content)),
		).toEqual(["<@<user:member>>, Hi."]);
	});

	// ---------------------------------------------------------------- autoclose

	it("autoclose: a ticket nobody wrote in is closed for inactivity, by the creator", async () => {
		const s = await setup({
			ticket: (ids) => ({
				main: {
					category: ids.category,
					joinmsg: "Hi.",
					autoclose: 1000,
					deletetime: 1000,
				},
			}),
		});
		const { start } = await press(s);
		const channel = ticketOf(s);
		const closed = await waitForBotText(t.discord, channel, {
			after: start,
			match: /^🔒 Closed/,
		});
		expect(untimed(bodyText(closed.body))).toBe(
			"🔒 Closed because nothing was written in it for 1 second. This channel is deleted <t:…:R>.",
		);
		await t.discord.waitForCall(
			(c) =>
				c.route === DELETE_CHANNEL &&
				c.params.channel_id === channel.id,
			{ after: start },
		);
	});

	it("autoclose: a ticket the creator wrote in stays open", async () => {
		const s = await setup({
			ticket: (ids) => ({
				main: {
					category: ids.category,
					invitation: { channel: ids.config, message: ids.config },
					joinmsg: "Hi.",
					autoclose: 1000,
				},
			}),
		});
		const { start } = await press(s);
		const channel = ticketOf(s);
		t.discord.userSends(channel, s.member, "here's my request");
		await sleep(2000);
		// the header, then the topic marked active (+), and nothing more
		expect(
			t.discord
				.callsSince(start, (c) => c.params.channel_id === channel.id)
				.map((c) => c.route)
				.filter((r) => r !== PUT_REACTION && !r.startsWith("GET ")),
		).toEqual([POST_MSG, "PATCH /channels/:channel_id"]);
		expect((channel as { topic?: string }).topic).toBe(
			`+ <@${s.member.id}>'s ticket`,
		);
	});

	it("autoclose: without an invitation set, a ticket the creator wrote in stays open", async () => {
		const s = await setup({
			ticket: (ids) => ({
				main: {
					category: ids.category,
					joinmsg: "Hi.",
					autoclose: 1000,
				},
			}),
		});
		const { start } = await press(s);
		const channel = ticketOf(s);
		t.discord.userSends(channel, s.member, "here's my request");
		await sleep(2000);
		expect(
			t.discord.callsSince(
				start,
				(c) =>
					c.route === DELETE_CHANNEL ||
					(c.route === POST_MSG &&
						c.params.channel_id === channel.id &&
						/^🔒 Closed/.test(bodyText(c.body))),
			),
		).toEqual([]);
	});

	it("autoclose: a ticket deleted before the time is left alone", async () => {
		const s = await setup({
			ticket: (ids) => ({
				main: {
					category: ids.category,
					joinmsg: "Hi.",
					autoclose: 1000,
				},
			}),
		});
		await press(s);
		const channel = ticketOf(s);
		const del = t.discord.mark();
		t.discord.userDeletesChannel(channel); // staff delete it by hand
		await sleep(2000);
		expect(
			t.discord
				.callsSince(
					del,
					(c) =>
						c.method !== "GET" &&
						c.params.channel_id === channel.id,
				)
				.map((c) => [c.route, c.status, c.body.content]),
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
				main: {
					category: ids.category,
					joinmsg: "Hi.",
					autoclose: MIN10,
					deletetime: 1000,
				},
			}),
		});
		const before = Date.now();
		await press(s);
		const channel = ticketOf(s);
		const row = (
			await t.bot.query<{ id: number; due_at: string }>(
				"select id, due_at from timed_events where search = ? and completed = ? order by due_at desc",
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
		const closed = await waitForBotText(t.discord, channel, {
			after: start,
			match: /^🔒 Closed/,
		});
		expect(untimed(bodyText(closed.body))).toBe(
			"🔒 Closed because nothing was written in it for 10 minutes. This channel is deleted <t:…:R>.",
		);
		await t.discord.waitForCall(
			(c) =>
				c.route === DELETE_CHANNEL &&
				c.params.channel_id === channel.id,
			{ after: start },
		);
	});

	it("an autoclose under a minute is a timer: lost on a restart, as autodeletes", async () => {
		const s = await setup({
			ticket: (ids) => ({
				main: {
					category: ids.category,
					joinmsg: "Hi.",
					autoclose: 1500,
				},
			}),
		});
		await press(s);
		const channel = ticketOf(s);
		const start = t.discord.mark();
		await t.bot.restart();
		await sleep(2500);
		expect(
			t.discord.callsSince(
				start,
				(c) => c.method !== "GET" && c.params.channel_id === channel.id,
			),
		).toEqual([]);
	});
});

describe("ticket autoclose with two bot processes", () => {
	// production layout: the scheduler (process 0) runs every stored timed event, also
	// those of guilds that process 1 holds
	const t = useBot({ shards: 2, botProcesses: 2, timerScale: 100 });

	it("a stored autoclose of a guild on the other process closes the ticket like the timer did", async () => {
		let id: string;
		do id = snowflake();
		while (shardOf(id, 2) !== 1);
		const guild = t.discord.createGuild({ id });
		const botRole = guild.roles.find((r) => r.name === "inter·punct")!;
		const config = guild.addChannel("config");
		const logs = guild.addChannel("ticket-logs");
		const category = guild.addChannel("TICKETS", {
			type: 4,
			overwrites: [
				{ id: guild.id, type: 0, allow: 0n, deny: Perm.ViewChannel },
				{ id: botRole.id, type: 0, allow: Perm.ViewChannel, deny: 0n },
			],
		});
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		await t.bot.query(
			"insert into guilds (id, prefix, ticket) values (?, ?, ?)",
			[
				guild.id,
				"ip!",
				JSON.stringify({
					main: {
						category: category.id,
						joinmsg: "Hi.",
						autoclose: 10 * 60 * 1000,
						deletetime: 1000,
						logs: { pretty: logs.id, uploads_2: undefined },
					},
				}),
			],
		);
		t.discord.deliverGuild(guild);
		const { button, customId } = await postTicketButton(
			t.discord,
			config,
			guild.owner,
		);
		let start = t.discord.mark();
		const click = t.discord.clickButton(button, member, customId);
		await t.discord.waitForInteractionResponse(click, { nth: 1 });
		const channel = t.discord.channelNamed(guild, "ticket-" + member.id)!;
		await t.discord.waitForBotMessage(logs, { after: start });

		// the ten minutes pass
		start = t.discord.mark();
		await t.bot.query(
			"update timed_events set due_at = ? where search = ?",
			[Date.now() - 1000, "TICKET_AUTOCLOSE:" + channel.id],
		);
		await t.discord.waitForCall(
			(c) =>
				c.route === DELETE_CHANNEL &&
				c.params.channel_id === channel.id,
			{ after: start },
		);
		// the old logs channel gets the close notice, as when the owner process closed it
		const closed = await t.discord.waitForBotMessage(logs, {
			after: start,
		});
		expect(t.discord.redact(closed.body.embeds)).toMatchObject([
			{ description: "Closed by <@<user:member>> for inactivity" },
		]);

		// and process 0 hasn't taken the guild into its cache: still one server in all
		start = t.discord.mark();
		t.discord.userSends(config, guild.owner, "ip!stats");
		const stats = await t.discord.waitForBotMessage(config, {
			after: start,
			match: /Statistics/,
		});
		expect(stats.body.content).toMatch(/\*\*Servers\*\*: 1 total/);
	});
});
