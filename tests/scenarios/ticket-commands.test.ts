// /ticket: the slash registration, who may use it, the panel's checks of the transcripts
// channel, the category and where it posts the button, Turn tickets off's confirmation, and
// the ticket controls that tickets.test.ts doesn't cover (🗑️ outside tickets, a closing
// ticket, Reopen, the invitation's reactions, transcripts of the bot's own messages).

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
import { bodyText, Panel, untimed, waitForBotText } from "../harness/panels";
import { postTicketButton } from "../harness/tickets";

const CREATE_CHANNEL = "POST /guilds/:guild_id/channels";
const EDIT_CHANNEL = "PATCH /channels/:channel_id";
const DELETE_CHANNEL = "DELETE /channels/:channel_id";
const POST_MSG = "POST /channels/:channel_id/messages";
const PUT_REACTION =
	"PUT /channels/:channel_id/messages/:message_id/reactions/:emoji/@me";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

	/**
	 * `stored`: ticket settings stored before the bot sees the guild, over those of a server
	 * that set tickets up before the /ticket panel (an invitation to react on, a welcome
	 * message, a delete time of a second); without it, tickets aren't set up.
	 */
	async function setup(
		opts: {
			stored?:
				| Record<string, unknown>
				| ((s: {
						transcripts: FakeChannel;
				  }) => Record<string, unknown>);
			botPermissions?: bigint;
			/** extra overwrites on #config */
			configOverwrites?: (botRole: string) => object[];
			/** extra overwrites on the category */
			categoryOverwrites?: (botRole: string) => object[];
			requestsOverwrites?: (botRole: string) => object[];
			transcriptsOverwrites?: (botRole: string) => object[];
		} = {},
	): Promise<Setup> {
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
		const invitation = t.discord.existingMessage(
			requests,
			guild.owner,
			"React 📬 to request a rank.",
		);
		const extra =
			typeof opts.stored === "function"
				? opts.stored({ transcripts })
				: opts.stored;
		if (extra) {
			const settings = {
				category: category.id,
				invitation: { channel: requests.id, message: invitation.id },
				welcome: "Please describe your request.",
				welcomeMentions: { parse: [], users: [], roles: [] },
				deleteAfter: 1000,
				// the default of a server that never turned it off
				dmOnClose: true,
				...extra,
			};
			await t.bot.query(
				"insert into guilds (id, prefix, ticket) values (?, ?, ?)",
				[guild.id, "ip!", JSON.stringify(settings)],
			);
		}
		t.discord.deliverGuild(guild);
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

	/** The ticket settings stored for the guild. */
	async function stored(s: Setup): Promise<any> {
		const [row] = await t.bot.query<{ ticket: unknown }>(
			"select ticket from guilds where id = ?",
			[s.guild.id],
		);
		return row?.ticket == null ? undefined : dbJson(row.ticket);
	}

	/** The private replies among an interaction's `responses` (errors, warnings). */
	const replies = (responses: any[]) =>
		responses
			.filter((r) => r.kind !== "callback" || r.type === 4)
			.map((r) => t.discord.redact(bodyText(r.data)));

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
		// as the sync compares it with Discord's copy (src/bot/slash-command-manager.ts normalizeSCO)
		const normalized = JSON.parse(JSON.stringify(posted?.body), (_k, v) =>
			v == null || v === false || (Array.isArray(v) && v.length === 0)
				? undefined
				: v,
		);
		expect(normalized).toMatchSnapshot();
	});

	// ---------------------------------------------------------------- the /ticket panel

	/** `user` runs /ticket in the config channel: everything the answer says. */
	async function slashPanel(s: Setup, user: FakeUser) {
		const i = t.discord.slashCommand(s.config, user, "ticket", []);
		return JSON.stringify(
			t.discord.redact(await t.discord.waitForInteractionResponse(i)),
		);
	}

	it("/ticket opens the settings panel, and says what's missing", async () => {
		const s = await setup();
		const answer = await slashPanel(s, s.owner);
		expect(answer).toContain("🎫 Tickets");
		expect(answer).toContain("Choose a category");
	});

	it("/ticket needs Manage Server", async () => {
		const s = await setup();
		const answer = await slashPanel(s, s.member);
		expect(answer).not.toContain("🎫 Tickets");
		expect(answer).toContain("error");
	});

	// ---------------------------------------------------------------- the panel's checks

	it("the transcripts channel: the panel says when the bot can't see or post in it", async () => {
		const out: string[] = [];
		for (const deny of [Perm.ViewChannel, Perm.SendMessages, 0n]) {
			const s = await setup({
				transcriptsOverwrites: (bot) =>
					deny ? [{ id: bot, type: 0, allow: 0n, deny }] : [],
			});
			const panel = await Panel.open(
				t.discord,
				s.config,
				s.owner,
				"ip!ticket",
			);
			await panel.choose("No transcripts", [s.transcripts.id]);
			// stored all the same: the server can fix the permissions afterwards
			expect((await stored(s)).transcripts).toBe(s.transcripts.id);
			out.push(
				t.discord.redact(
					panel.text
						.split("\n")
						.filter((l) => l.startsWith("⚠️"))
						.join("\n"),
				),
			);
		}
		expect(out).toMatchInlineSnapshot(`
			[
			  "⚠️ I can't send messages in <#<channel:transcripts>>, so transcripts won't be copied there.",
			  "⚠️ I can't send messages in <#<channel:transcripts>>, so transcripts won't be copied there.",
			  "",
			]
		`);
	});

	it("the category: Manage Channels counts in the category, not in the channel the panel is used in", async () => {
		const problems = (panel: Panel) =>
			t.discord.redact(
				panel.text
					.split("\n")
					.filter((l) => l.startsWith("⚠️"))
					.join("\n"),
			);
		// Manage Channels taken away in #config only: the category is fine
		const inConfig = await setup({
			botPermissions: ALL_PERMISSIONS & ~Perm.Administrator,
			configOverwrites: (bot) => [
				{ id: bot, type: 0, allow: 0n, deny: Perm.ManageChannels },
			],
		});
		let panel = await Panel.open(
			t.discord,
			inConfig.config,
			inConfig.owner,
			"ip!ticket",
		);
		await panel.choose("Choose a category", [inConfig.category.id]);
		expect(problems(panel)).toBe("");
		expect(panel.button("Open a test ticket")?.disabled).toBe(false);
		// taken away in the category only: it says so
		const inCategory = await setup({
			botPermissions: ALL_PERMISSIONS & ~Perm.Administrator,
			categoryOverwrites: (bot) => [
				{ id: bot, type: 0, allow: 0n, deny: Perm.ManageChannels },
			],
		});
		panel = await Panel.open(
			t.discord,
			inCategory.config,
			inCategory.owner,
			"ip!ticket",
		);
		await panel.choose("Choose a category", [inCategory.category.id]);
		expect(problems(panel)).toBe(
			"⚠️ I need **View Channel** and **Manage Channels** in <#<channel:TICKETS>> to make tickets. Turn them on for my role in the category's permissions.",
		);
		expect(panel.button("Open a test ticket")?.disabled).toBe(true);
	});

	it("Post the button: the form's message and label, in the channel chosen; not where the bot can't post", async () => {
		const s = await setup({
			stored: {},
			transcriptsOverwrites: (bot) => [
				{ id: bot, type: 0, allow: 0n, deny: Perm.SendMessages },
			],
		});
		const panel = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!ticket",
		);
		await panel.press("Post the button");
		await panel.submit({
			Channel: [s.requests.id],
			Message: "Need a rank? Ask here.",
			Button: "Ask for a rank",
		});
		const posted = t.discord.botMessagesIn(s.requests).at(-1)!;
		expect(posted.content).toBe("Need a rank? Ask here.");
		expect(
			t.discord.redact(
				(posted.components as any[])[0].components.map(
					(b: { label: string; emoji: unknown; style: number }) => [
						b.label,
						b.emoji,
						b.style,
					],
				),
			),
		).toEqual([["Ask for a rank", { name: "🎫" }, 1]]);
		expect((await stored(s)).button).toEqual({
			channel: s.requests.id,
			message: posted.id,
		});

		const start = t.discord.mark();
		await panel.press("Post the button again");
		expect(replies(await panel.submit({ Channel: [s.transcripts.id] })))
			.toMatchInlineSnapshot(`
			[
			  "<:warning:0> I can't send messages in <#<channel:transcripts>>. Give my role **View Channel** and **Send Messages** there, then post it again.",
			]
		`);
		expect(
			t.discord.callsSince(
				start,
				(c) =>
					c.route === POST_MSG &&
					c.params.channel_id === s.transcripts.id,
			),
		).toEqual([]);
		expect((await stored(s)).button.channel).toBe(s.requests.id);
	});

	// ---------------------------------------------------------------- Turn tickets off

	/** The owner presses the panel's Turn tickets off: its private confirmation. */
	async function turnOff(s: Setup): Promise<Panel> {
		const panel = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!ticket",
		);
		await panel.press("Turn tickets off");
		return new Panel(
			t.discord,
			t.discord.botMessagesIn(s.config).at(-1)!,
			s.owner,
		);
	}

	it("Turn tickets off: Cancel leaves tickets on", async () => {
		const s = await setup({ stored: {} });
		t.discord.storeInteractionReplies = true;
		try {
			const confirm = await turnOff(s);
			await confirm.press("Cancel");
			expect(confirm.text).toBe("Canceled. Tickets are still on.");
		} finally {
			t.discord.storeInteractionReplies = false;
		}
		expect(await stored(s)).toBeTruthy();
	});

	it("Turn tickets off: only who asked can answer", async () => {
		const s = await setup({ stored: {} });
		t.discord.storeInteractionReplies = true;
		try {
			const confirm = await turnOff(s);
			// a member with Manage Server who didn't ask
			const admin = t.discord.makeUser("admin");
			s.guild.addMember(admin, [
				s.guild.addRole("admins", Perm.ManageGuild),
			]);
			expect(replies(await confirm.press("Turn tickets off", admin)))
				.toMatchInlineSnapshot(`
				[
				  "Only <@<user:owner>> can answer this. To turn tickets off yourself, use </ticket:<id>>.",
				]
			`);
			// a member without it
			expect(replies(await confirm.press("Turn tickets off", s.member)))
				.toMatchInlineSnapshot(`
				[
				  "<:error:0> You need the **Manage Server** permission to do that.",
				]
			`);
			expect(await stored(s)).toBeTruthy();

			await confirm.press("Turn tickets off");
			expect(t.discord.redact(confirm.text)).toBe(
				"Tickets are off. To set them up again, use </ticket:<id>>.",
			);
		} finally {
			t.discord.storeInteractionReplies = false;
		}
		expect(await stored(s)).toBeUndefined();
	});

	// ---------------------------------------------------------------- the controls

	it("🗑️ in a channel of the category that isn't a ticket does nothing", async () => {
		const s = await setup({ stored: {} });
		const other = s.guild.addChannel("rules", { parent_id: s.category.id });
		const msg = t.discord.userSends(other, s.owner, "the rules");
		const start = t.discord.mark();
		t.discord.userReacts(msg, s.owner, "🗑️");
		await sleep(800);
		expect(t.discord.callsSince(start, (c) => c.method !== "GET")).toEqual(
			[],
		);
	});

	it("KNOWN BUG: 📝 in a channel of the category that isn't a ticket claims it", async () => {
		const s = await setup({ stored: { claiming: true } });
		const other = s.guild.addChannel("rules", { parent_id: s.category.id });
		const msg = t.discord.userSends(other, s.member, "the rules");
		const start = t.discord.mark();
		t.discord.userReacts(msg, s.owner, "📝");
		const claimed = await t.discord.waitForBotMessage(other, {
			after: start,
		});
		expect(t.discord.redact(claimed.body.content)).toBe(
			"This ticket has been assigned to <@<user:owner>>.",
		);
	});

	it("🗑️ on a closing ticket does nothing; after a restart lost its delete, it schedules it again", async () => {
		const s = await setup({ stored: { deleteAfter: 3000 } });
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
						c.body?.name ??
							(c.body ? untimed(bodyText(c.body)) : null),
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
				"🔒 Closed by <@<user:member>>. This channel is deleted <t:…:R>.",
			],
			["DELETE /channels/:channel_id", null],
		]);
	});

	it("a delete of a minute or more is stored and happens after a restart", async () => {
		const s = await setup({ stored: { deleteAfter: 10 * 60_000 } });
		const { channel, header } = await openTicket(s);
		let start = t.discord.mark();
		t.discord.userReacts(header, s.owner, "🗑️");
		await waitForBotText(t.discord, channel, {
			after: start,
			match: /^🔒 Closed/,
		});
		const search = "TICKET_DELETE:" + channel.id;
		await vi.waitFor(async () => {
			const rows = await t.bot.query(
				"select id from timed_events where search = ? and completed = ?",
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
				"update timed_events set due_at = ? where search = ?",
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
		const s = await setup({
			stored: { creatorCannotClose: true, deleteAfter: 5 * 60_000 },
		});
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
				"<:error:0> You cannot close your own ticket after sending messages in it.",
			flags: 64,
		});
		// staff
		const start = t.discord.mark();
		expect(await press(s.owner)).toMatchObject({ type: 6 });
		const notice = await waitForBotText(t.discord, channel, {
			after: start,
			match: /^🔒 Closed/,
		});
		expect(t.discord.redact(untimed(bodyText(notice.body)))).toBe(
			"🔒 Closed by <@<user:owner>>. This channel is deleted <t:…:R>.",
		);
		await sleep(300);
		expect((await press(s.owner)).data).toMatchObject({
			content: "<:error:0> This ticket is already closing.",
		});
	});

	it("Reopen on the closed notice brings the ticket back, and it isn't deleted", async () => {
		const s = await setup({ stored: { deleteAfter: 3000 } });
		const { channel, header } = await openTicket(s);
		let start = t.discord.mark();
		t.discord.clickButton(header, s.owner, headerButton(channel, 0));
		await waitForBotText(t.discord, channel, {
			after: start,
			match: /^🔒 Closed/,
		});
		expect(channel.name).toBe("closing-ticket-" + s.member.id);
		const notice = new Panel(
			t.discord,
			t.discord.botMessagesIn(channel).at(-1)!,
			s.member,
		);
		start = t.discord.mark();
		await notice.press("Reopen");
		expect(t.discord.redact(notice.text)).toBe(
			"🔓 Reopened by <@<user:member>>.",
		);
		expect(channel.name).toBe("ticket-" + s.member.id);
		expect(t.discord.redact((channel as { topic?: string }).topic)).toBe(
			"+ <@<user:member>>'s ticket",
		);
		// the delete was due 3 seconds after the close: it deletes nothing
		await sleep(3500);
		expect(
			t.discord.callsSince(
				start,
				(c) =>
					c.route === DELETE_CHANNEL &&
					c.params.channel_id === channel.id,
			),
		).toEqual([]);
	});

	it("the header's Claim button (self-assign on): anyone but the creator", async () => {
		const s = await setup({ stored: {} });
		const row = (
			await t.bot.query<{ ticket: string }>(
				"select ticket from guilds where id = ?",
				[s.guild.id],
			)
		)[0]!;
		const ticket = dbJson(row.ticket);
		ticket.claiming = true;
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
			content: "<:error:0> You can't claim your own ticket.",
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
		const s = await setup({ stored: {} });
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
		const s = await setup({ stored: {} });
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
		const s = await setup({
			stored: (c) => ({ transcripts: c.transcripts.id }),
		});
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
		const s = await setup({
			stored: (c) => ({ transcripts: c.transcripts.id }),
		});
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
		const s = await setup({
			stored: (c) => ({ transcripts: c.transcripts.id }),
		});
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
		delete ticket.invitation;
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
		// the DM names the server
		const dm = t.discord.dmChannelFor(s.member);
		const msg = await t.discord.waitForBotMessage(dm, { after: start });
		expect(t.discord.redact(msg.body.content)).toBe(
			"Your ticket on **test guild** was closed by <@<user:owner>>.",
		);
	});

	it("a transcripts or old logs channel in another server gets nothing", async () => {
		const s = await setup({ stored: {} });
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
		ticket.transcripts = elsewhere.id;
		ticket.logsChannel = elsewhere.id;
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
		const s = await setup({
			stored: { welcome: "Hi {Mention} ({Name})!" },
		});
		const { header } = await openTicket(s);
		expect(t.discord.redact(header.content)).toBe(
			"<@<user:member>>, Hi <@<user:member>> (member)!",
		);
	});

	it("two quick presses of the ticket button create one channel", async () => {
		const s = await setup({ stored: {} });
		const { button, customId: id } = await postTicketButton(
			t.discord,
			s.config,
			s.owner,
		);
		const start = t.discord.mark();
		const a = t.discord.clickButton(button, s.member, id);
		const b = t.discord.clickButton(button, s.member, id);
		const first = await t.discord.waitForInteractionResponse(a, { nth: 1 });
		const second = await t.discord.waitForInteractionResponse(b, {
			nth: 1,
		});
		expect(
			t.discord.callsSince(start, (c) => c.route === CREATE_CHANNEL),
		).toHaveLength(1);
		const channel = t.discord.channelNamed(
			s.guild,
			"ticket-" + s.member.id,
		)!;
		expect([first.data.content, second.data.content]).toEqual([
			`Your ticket is open: <#${channel.id}>.`,
			`You have a ticket open already: <#${channel.id}>.`,
		]);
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
					category: category.id,
					invitation: {
						channel: config.id,
						message: invitation.id,
					},
					welcome: "Hi.",
					autoclose: 10 * 60 * 1000,
					deleteAfter: 5 * 60 * 1000,
					dmOnClose: false,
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
		// the autoclose, and its warning 2.5 minutes before
		const search = "TICKET_AUTOCLOSE:" + channel.id;
		let rows: { id: number }[] = [];
		await vi.waitFor(async () => {
			rows = await t.bot.query<{ id: number }>(
				"select id from timed_events where search = ? order by due_at desc",
				[search],
			);
			expect(rows).toHaveLength(2);
		});
		start = t.discord.mark();
		await t.bot.query("update timed_events set due_at = ? where id = ?", [
			Date.now() - 1000,
			rows[0]!.id,
		]);
		await waitForBotText(t.discord, channel, {
			after: start,
			match: /^🔒 Closed/,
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
				.map((c) => untimed(bodyText(c.body))),
		).toEqual([
			"🔒 Closed because nothing was written in it for 10 minutes. This channel is deleted <t:…:R>.",
		]);
	});
});
