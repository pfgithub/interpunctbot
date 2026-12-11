import { describe, expect, it, vi } from "vitest";
import { useBot, dbJson } from "../harness/bot";
import {
	ALL_PERMISSIONS,
	Perm,
	type FakeChannel,
	type FakeGuild,
	type FakeMessage,
	type FakeUser,
} from "../harness/fake-discord";

const CREATE_CHANNEL = "POST /guilds/:guild_id/channels";
const EDIT_CHANNEL = "PATCH /channels/:channel_id";
const DELETE_CHANNEL = "DELETE /channels/:channel_id";

describe("tickets", () => {
	// usage counters (tickets opened/closed) written every second
	const t = useBot({ env: { INTERPUNCT_USAGE_FLUSH_SECONDS: "1" } });

	type Setup = {
		guild: FakeGuild;
		owner: FakeUser;
		member: FakeUser;
		config: FakeChannel;
		requests: FakeChannel;
		category: FakeChannel;
		invitation: FakeMessage;
		logs: FakeChannel;
		uploads: FakeChannel;
		transcripts: FakeChannel;
	};

	/** Guild with a correctly set up (but not yet configured) ticket category + invitation message. */
	function setup(
		opts: {
			categoryOverwrites?:
				"hidden" | "none" | "visible" | "hidden-from-bot";
			botPermissions?: bigint;
		} = {},
	): Setup {
		const guild = t.discord.createGuild({
			botPermissions: opts.botPermissions,
		});
		const botRole = guild.roles.find((r) => r.name === "inter·punct")!;
		const config = guild.addChannel("config");
		const requests = guild.addChannel("rank-requests");
		const mode = opts.categoryOverwrites ?? "hidden";
		// as in /help/ticket/setup: @everyone can't view, interpunct can
		const category = guild.addChannel("TICKETS", {
			type: 4,
			overwrites:
				mode === "none"
					? []
					: [
							{
								id: guild.id,
								type: 0,
								allow:
									mode === "visible" ? Perm.ViewChannel : 0n,
								deny:
									mode === "visible" ? 0n : Perm.ViewChannel,
							},
							...(mode === "hidden"
								? [
										{
											id: botRole.id,
											type: 0 as const,
											allow: Perm.ViewChannel,
											deny: 0n,
										},
									]
								: []),
						],
		});
		const logs = guild.addChannel("ticket-logs");
		const uploads = guild.addChannel("uploads");
		const transcripts = guild.addChannel("transcripts");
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
			invitation,
			logs,
			uploads,
			transcripts,
		};
	}

	/** Run a text command in #config and return the bot's (redacted) reply. */
	async function cmd(
		s: Setup,
		text: string,
		user: FakeUser = s.owner,
	): Promise<string> {
		const start = t.discord.mark();
		t.discord.userSends(s.config, user, text);
		const reply = await t.discord.waitForBotMessage(s.config, {
			after: start,
		});
		return t.discord.redact(reply.body.content);
	}

	function inviteLink(s: Setup) {
		return `https://discord.com/channels/${s.guild.id}/${s.requests.id}/${s.invitation.id}`;
	}

	/** category + invitation + welcome (+ extra commands), all succeeding. */
	async function configure(s: Setup, ...extra: string[]) {
		for (const c of [
			"ip!ticket category TICKETS",
			"ip!ticket invitation " + inviteLink(s),
			"ip!ticket welcome Please describe your request.",
			"ip!ticket deletetime 1s",
			...extra,
		]) {
			expect(await cmd(s, c)).toMatch(/<:success:<id>>/);
		}
	}

	/** member reacts 📬 on the invitation; resolves with the created channel + its header message. */
	async function openTicket(s: Setup, user: FakeUser = s.member) {
		const start = t.discord.mark();
		t.discord.userReacts(s.invitation, user, "📬");
		const created = await t.discord.waitForCall(
			(c) => c.route === CREATE_CHANNEL,
			{ after: start },
		);
		const channel = t.discord.channelNamed(s.guild, "ticket-" + user.id)!;
		const header = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		// header gets the invitation emoji
		await t.discord.waitForCall(
			(c) =>
				c.route.startsWith(
					"PUT /channels/:channel_id/messages/:message_id/reactions",
				) &&
				c.params.channel_id === channel.id &&
				c.params.emoji === "📬",
			{ after: start },
		);
		const headerMsg = t.discord.botMessagesIn(channel)[0];
		return { start, created, channel, header, headerMsg };
	}

	// ---------------------------------------------------------------- configuration

	it("ticket setup commands need Manage Server", async () => {
		const s = setup();
		for (const c of [
			"ticket category TICKETS",
			"ticket welcome hi",
			"ticket ping @here",
			"ticket autoclose 15min",
			"ticket deletetime 1min",
			"ticket creatorcanclose no",
			"ticket dmonclose yes",
			"ticket info",
			"ticket diagnose",
			"ticket invitation " + inviteLink(s),
			"ticket disable",
		]) {
			expect(await cmd(s, "ip!" + c, s.member), c).toBe(
				"<@<user:member>>, <:error:<id>> You need permisison to `Manage Server` to use this command",
			);
		}
		expect(
			await cmd(
				s,
				`ip!ticket logs <#${s.logs.id}> <#${s.uploads.id}>`,
				s.member,
			),
		).toMatchInlineSnapshot(
			`"<@<user:member>>, <:error:<id>> Ticket logs are discontinued\\: Discord now expires attachment links, so the log viewer couldn\\'t open them. Use \`ip!ticket transcripts\` instead\\: it copies every message \\(and attachment\\) sent in a ticket into a channel."`,
		);
		expect(
			await cmd(
				s,
				`ip!ticket transcripts <#${s.transcripts.id}>`,
				s.member,
			),
		).toMatchInlineSnapshot(
			`"<@<user:member>>, <:error:<id>> You need permisison to \`Manage Server\` to use this command"`,
		);
	});

	it("walks through setup with next-step suggestions", async () => {
		const s = setup();
		expect(await cmd(s, "ip!ticket welcome Hi there"))
			.toMatchInlineSnapshot(`
			"<@<user:owner>>, <:success:<id>> Success! Ticket welcome message set.
			The next step is to set the category for tickets to be added to with.
			- \`ip!ticket category <CATEGORY NAME>\` — Active tickets will be put into the category you set. It must be empty and with the right permissions.
			More info in \`ip!help ticket setup\`"
		`);
		expect(await cmd(s, "ip!ticket category TICKETS"))
			.toMatchInlineSnapshot(`
			"<@<user:owner>>, <:success:<id>> Success! Tickets will be created in the <#<channel:TICKETS>> channel.
			The next step is to create an invitation message.
			- \`ip!ticket invitation <invitation message link>\` — Set the invitation message. Reacting to the invitation message will create a ticket.
			More info in \`ip!help ticket setup\`"
		`);
		expect(await cmd(s, "ip!ticket invitation " + inviteLink(s)))
			.toMatchInlineSnapshot(`
			"<@<user:owner>>, <:success:<id>> The ticket invitation message is set!
			React to the invitation message to pick the reaction.
			Ticketing is all set up! For more settings, check the docs: \`ip!help ticket\`
			To keep a record of what is said in tickets, set a transcripts channel.
			- \`ip!ticket transcripts #ticket-transcripts\` — Log all messages sent in a ticket to #ticket-transcripts. Does not log edits."
		`);
		// note: dm_on_close defaults to true before `ticket dmonclose` is ever used
		expect(await cmd(s, "ip!ticket info")).toMatchInlineSnapshot(`
			"<@<user:owner>>,  \`\`\`json
			{"dm_on_close":true,"joinmsg":"Hi there","joinmsgMentions":{"parse":[],"users":[],"roles":[]},"category":"<channel:TICKETS>","invitation":{"channel":"<channel:rank-requests>","message":"<id>"}}
			\`\`\`"
		`);
		expect(await cmd(s, "ip!ticket diagnose")).toMatchInlineSnapshot(`
			"<@<user:owner>>,  TODO    Ticketing is all set up! For more settings, check the docs: \`ip!help ticket\`
			To keep a record of what is said in tickets, set a transcripts channel.
			- \`ip!ticket transcripts #ticket-transcripts\` — Log all messages sent in a ticket to #ticket-transcripts. Does not log edits."
		`);
	});

	it("other config commands confirm their setting", async () => {
		const s = setup();
		await configure(s);
		const out: string[] = [];
		for (const c of [
			"ticket ping <@&123456789012345678>",
			"ticket ping",
			"ticket autoclose 15min",
			"ticket autoclose 0s",
			"ticket deletetime 2min",
			"ticket deletetime 0s",
			"ticket creatorcanclose no",
			"ticket creatorcanclose yes",
			"ticket dmonclose yes",
			"ticket dmonclose no",
			"ticket welcome",
			`ticket transcripts <#${s.transcripts.id}>`,
			`ticket logs <#${s.logs.id}> <#${s.uploads.id}>`,
		]) {
			out.push(
				t.discord.redact(`ip!${c}`) +
					`\n  → ${await cmd(s, "ip!" + c)}`,
			);
		}
		expect(out.join("\n")).toMatchInlineSnapshot(`
			"ip!ticket ping <@&<id>>
			  → <@<user:owner>>, <:success:<id>> Success! Ticket ping set.
			Ticketing is all set up! For more settings, check the docs: \`ip!help ticket\`
			To keep a record of what is said in tickets, set a transcripts channel.
			- \`ip!ticket transcripts #ticket-transcripts\` — Log all messages sent in a ticket to #ticket-transcripts. Does not log edits.
			ip!ticket ping
			  → <@<user:owner>>, <:success:<id>> Success! Ticket ping removed.
			Ticketing is all set up! For more settings, check the docs: \`ip!help ticket\`
			To keep a record of what is said in tickets, set a transcripts channel.
			- \`ip!ticket transcripts #ticket-transcripts\` — Log all messages sent in a ticket to #ticket-transcripts. Does not log edits.
			ip!ticket autoclose 15min
			  → <@<user:owner>>, <:success:<id>> Success! Tickets will be automatically closed if no one has said anything after the time period.
			Ticketing is all set up! For more settings, check the docs: \`ip!help ticket\`
			To keep a record of what is said in tickets, set a transcripts channel.
			- \`ip!ticket transcripts #ticket-transcripts\` — Log all messages sent in a ticket to #ticket-transcripts. Does not log edits.
			ip!ticket autoclose 0s
			  → <@<user:owner>>, <:success:<id>> Success! Ticket autoclose removed.
			Ticketing is all set up! For more settings, check the docs: \`ip!help ticket\`
			To keep a record of what is said in tickets, set a transcripts channel.
			- \`ip!ticket transcripts #ticket-transcripts\` — Log all messages sent in a ticket to #ticket-transcripts. Does not log edits.
			ip!ticket deletetime 2min
			  → <@<user:owner>>, <:success:<id>> Success! Tickets will deleted in 2 minutes after closing.
			Ticketing is all set up! For more settings, check the docs: \`ip!help ticket\`
			To keep a record of what is said in tickets, set a transcripts channel.
			- \`ip!ticket transcripts #ticket-transcripts\` — Log all messages sent in a ticket to #ticket-transcripts. Does not log edits.
			ip!ticket deletetime 0s
			  → <@<user:owner>>, <:success:<id>> Success! Ticket delete time set to default (1min).
			Ticketing is all set up! For more settings, check the docs: \`ip!help ticket\`
			To keep a record of what is said in tickets, set a transcripts channel.
			- \`ip!ticket transcripts #ticket-transcripts\` — Log all messages sent in a ticket to #ticket-transcripts. Does not log edits.
			ip!ticket creatorcanclose no
			  → <@<user:owner>>, <:success:<id>> Success! The author of the ticket can only close it before they've sent any messages.
			Ticketing is all set up! For more settings, check the docs: \`ip!help ticket\`
			To keep a record of what is said in tickets, set a transcripts channel.
			- \`ip!ticket transcripts #ticket-transcripts\` — Log all messages sent in a ticket to #ticket-transcripts. Does not log edits.
			ip!ticket creatorcanclose yes
			  → <@<user:owner>>, <:success:<id>> Success! The author of the ticket can close it themselves
			Ticketing is all set up! For more settings, check the docs: \`ip!help ticket\`
			To keep a record of what is said in tickets, set a transcripts channel.
			- \`ip!ticket transcripts #ticket-transcripts\` — Log all messages sent in a ticket to #ticket-transcripts. Does not log edits.
			ip!ticket dmonclose yes
			  → <@<user:owner>>, <:success:<id>> Success! The author of the ticket will be DMed when the ticket is closed.
			Ticketing is all set up! For more settings, check the docs: \`ip!help ticket\`
			To keep a record of what is said in tickets, set a transcripts channel.
			- \`ip!ticket transcripts #ticket-transcripts\` — Log all messages sent in a ticket to #ticket-transcripts. Does not log edits.
			ip!ticket dmonclose no
			  → <@<user:owner>>, <:success:<id>> Success! The author of the ticket will not be DMed when the ticket is closed
			Ticketing is all set up! For more settings, check the docs: \`ip!help ticket\`
			To keep a record of what is said in tickets, set a transcripts channel.
			- \`ip!ticket transcripts #ticket-transcripts\` — Log all messages sent in a ticket to #ticket-transcripts. Does not log edits.
			ip!ticket welcome
			  → <@<user:owner>>, <:success:<id>> Success! Ticket welcome message removed.
			The next step is to set a join message. <@<user:bot>> will send it when a new ticket is created.
			- \`ip!ticket welcome <Welcome Message...>\` — Set the message to be sent to users when they create a ticket. Do \`ip!ticket welcome\` to unset.
			More info in \`ip!help ticket setup\`
			ip!ticket transcripts <#<channel:transcripts>>
			  → <@<user:owner>>, <:success:<id>> Success! Messages people send in tickets will be copied into <#<channel:transcripts>>
			The next step is to set a join message. <@<user:bot>> will send it when a new ticket is created.
			- \`ip!ticket welcome <Welcome Message...>\` — Set the message to be sent to users when they create a ticket. Do \`ip!ticket welcome\` to unset.
			More info in \`ip!help ticket setup\`
			ip!ticket logs <#<channel:ticket-logs>> <#<channel:uploads>>
			  → <@<user:owner>>, <:error:<id>> Ticket logs are discontinued\\: Discord now expires attachment links, so the log viewer couldn\\'t open them. Use \`ip!ticket transcripts\` instead\\: it copies every message \\(and attachment\\) sent in a ticket into a channel."
		`);
	});

	it("ticket category: rejects missing / misconfigured categories", async () => {
		const missing = setup();
		expect(
			await cmd(missing, "ip!ticket category NOPE"),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>, <:error:<id>> I could not find a category with that name. Make sure you have made a category and its permissions look like this: https://i.imgur.com/IgmAku7.png"`,
		);
		const noOverwrite = setup({ categoryOverwrites: "none" });
		expect(
			await cmd(noOverwrite, "ip!ticket category TICKETS"),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>, <:error:<id>> Make sure your permissions for <#<channel:TICKETS>> are set up like this: https://i.imgur.com/IgmAku7.png"`,
		);
		const visible = setup({ categoryOverwrites: "visible" });
		expect(
			await cmd(visible, "ip!ticket category TICKETS"),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>, <:error:<id>> @everyone must not be allowed to Read Text Channels & See Voice Channels in <#<channel:TICKETS>>. Your permissions should look something like this: https://i.imgur.com/IgmAku7.png"`,
		);
		const hiddenFromBot = setup({ categoryOverwrites: "hidden-from-bot" });
		expect(
			await cmd(hiddenFromBot, "ip!ticket category TICKETS"),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>, <:error:<id>> I need permission to View Channels in <#<channel:TICKETS>>. Check that my permissions and channel overwrites are correct."`,
		);
		const noManage = setup({
			botPermissions:
				ALL_PERMISSIONS & ~Perm.Administrator & ~Perm.ManageChannels,
		});
		expect(
			await cmd(noManage, "ip!ticket category TICKETS"),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>, <:error:<id>> I need permission to MANAGE CHANNELS in <#<channel:TICKETS>>. Check that my permissions and channel overwrites are correct."`,
		);
	});

	it("ticket invitation: rejects bad links and other servers' messages", async () => {
		const s = setup();
		expect(
			await cmd(s, "ip!ticket invitation not a link"),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>, <:error:<id>> Right click/tap and hold the message you want to use as an invitation message and select Copy Message Link. Then use it \`ip!ticket invitation PASTE\`"`,
		);
		expect(
			await cmd(
				s,
				`ip!ticket invitation https://discord.com/channels/123456789012345678/${s.requests.id}/${s.invitation.id}`,
			),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>, <:error:<id>> The message you linked is on a different server. Please select a message from this server to be the ticket invitation."`,
		);
		expect(
			await cmd(
				s,
				`ip!ticket invitation https://discord.com/channels/${s.guild.id}/${s.requests.id}/123456789012345678`,
			),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>, <:error:<id>> I could not find the message you linked in <#<channel:rank-requests>>. Maybe I don't have permission to view it? Make sure I have permission to Read Messages and View Message History."`,
		);
	});

	it("ticket disable: asks for confirmation with buttons, then disables", async () => {
		const s = setup();
		await configure(s);
		const start = t.discord.mark();
		t.discord.userSends(s.config, s.owner, "ip!ticket disable");
		const prompt = await t.discord.waitForBotMessage(s.config, {
			after: start,
		});
		expect(t.discord.redact(prompt.body)).toMatchObject({
			content:
				"<@<user:owner>>,  Are you sure you want to disable tickets?",
			components: [
				{
					type: 1,
					components: [
						{ type: 2, style: 4, label: "Disable Tickets" },
						{ type: 2, style: 1, label: "Cancel" },
					],
				},
			],
		});
		const promptMsg = t.discord.botMessagesIn(s.config).at(-1)!;
		const destructiveId: string =
			prompt.body.components[0].components[0].custom_id;
		const click = t.discord.clickButton(promptMsg, s.owner, destructiveId);
		expect(
			t.discord.redact(await t.discord.waitForInteractionResponse(click)),
		).toEqual({
			kind: "callback",
			type: 7,
			data: {
				content: "<:success:<id>> Success! Tickets have been disabled.",
				allowed_mentions: { parse: [], users: [], roles: [] },
				components: [],
			},
		});

		// reacting on the old invitation does nothing now
		const after = t.discord.mark();
		t.discord.userReacts(s.invitation, s.member, "📬");
		await new Promise((r) => setTimeout(r, 800));
		expect(t.discord.callsSince(after, (c) => c.method !== "GET")).toEqual(
			[],
		);
	});

	// ---------------------------------------------------------------- lifecycle

	it("reacting on the invitation creates a private ticket channel with the welcome message", async () => {
		const s = setup();
		await configure(s);
		const { start, created, channel, header } = await openTicket(s);

		expect(created.status).toBe(201);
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
					id: "<user:member>",
					type: 1,
					allow: String(Perm.ViewChannel),
					deny: "0",
				},
			],
		});
		expect(t.discord.redact(header.body.content)).toBe(
			"<@<user:member>>, Please describe your request.",
		);
		expect(t.discord.redact(header.body.allowed_mentions)).toEqual({
			parse: [],
			users: ["<user:member>"],
			roles: [],
		});

		// invitation: bot adds its own 📬 (first reaction), and removes the member's
		const inviteCalls = t.discord
			.callsSince(
				start,
				(c) =>
					c.params.message_id === s.invitation.id &&
					c.method !== "GET",
			)
			.map((c) => t.discord.redact(`${c.method} ${c.path}`));
		expect(inviteCalls).toContain(
			`PUT /channels/<channel:rank-requests>/messages/<id>/reactions/${encodeURIComponent("📬")}/@me`,
		);
		expect(inviteCalls).toContain(
			`DELETE /channels/<channel:rank-requests>/messages/<id>/reactions/${encodeURIComponent("📬")}/<user:member>`,
		);

		// header message gets the invitation emoji (and a Close button)
		const headerReacts = t.discord
			.callsSince(
				start,
				(c) =>
					c.params.channel_id === channel.id &&
					c.route ===
						"PUT /channels/:channel_id/messages/:message_id/reactions/:emoji/@me",
			)
			.map((c) => c.params.emoji);
		expect(headerReacts).toEqual(["📬"]);
	});

	it("a second request while a ticket is open points at the existing ticket", async () => {
		const s = setup();
		await configure(s);
		const { channel } = await openTicket(s);
		const start = t.discord.mark();
		t.discord.userReacts(s.invitation, s.member, "📬");
		const again = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(t.discord.redact(again.body.content)).toBe(
			"<@<user:member>>, Your ticket is here.",
		);
		await new Promise((r) => setTimeout(r, 300));
		expect(
			t.discord.callsSince(start, (c) => c.route === CREATE_CHANNEL),
		).toEqual([]);
	});

	it("first message from the creator marks the ticket active and sends the ping", async () => {
		t.discord.allowPings(); // the staff role ping is the point
		const s = setup();
		await configure(s, "ip!ticket ping <@&123456789012345678> new ticket");
		const { channel } = await openTicket(s);
		const start = t.discord.mark();
		t.discord.userSends(channel, s.member, "I'd like the speedrunner role");
		const edit = await t.discord.waitForCall(
			(c) =>
				c.route === EDIT_CHANNEL && c.params.channel_id === channel.id,
			{ after: start },
		);
		expect(t.discord.redact(edit.body)).toEqual({
			topic: "+ <@<user:member>>'s ticket",
		});
		const ping = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(t.discord.redact(ping.body.content)).toBe("<@&<id>> new ticket");
		expect(ping.body.allowed_mentions).toEqual({
			parse: [],
			users: [],
			roles: ["123456789012345678"],
		});

		// later messages don't ping again
		const later = t.discord.mark();
		t.discord.userSends(channel, s.member, "hello?");
		await new Promise((r) => setTimeout(r, 500));
		expect(t.discord.callsSince(later, (c) => c.method !== "GET")).toEqual(
			[],
		);
	});

	it("🗑️ on the ticket closes it, then deletes the channel after deletetime", async () => {
		const s = setup();
		await configure(s);
		const { channel, headerMsg } = await openTicket(s);
		const start = t.discord.mark();
		t.discord.userReacts(headerMsg, s.owner, "🗑️");
		const edit = await t.discord.waitForCall(
			(c) =>
				c.route === EDIT_CHANNEL && c.params.channel_id === channel.id,
			{ after: start },
		);
		expect(t.discord.redact(edit.body)).toEqual({
			name: "closing-ticket-<user:member>",
			topic: "× <@<user:member>>'s ticket",
		});
		const closed = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(t.discord.redact(closed.body.content)).toBe(
			"Ticket closed by <@<user:owner>>. This channel will be deleted in 1 second.",
		);
		const del = await t.discord.waitForCall(
			(c) =>
				c.route === DELETE_CHANNEL &&
				c.params.channel_id === channel.id,
			{ after: start },
		);
		expect(del.status).toBe(200);
		expect(del.at - closed.at).toBeGreaterThanOrEqual(900);
		// counted for the usage charts (src/usage.ts)
		const counted = async (key: string) => {
			const [row] = await t.bot.query<{ n: number | null }>(
				"select sum(count) as n from usage_daily where metric = 'ticket' and key = ?",
				[key],
			);
			return Number(row?.n ?? 0);
		};
		await vi.waitFor(
			async () => {
				expect(await counted("opened")).toBeGreaterThanOrEqual(1);
				expect(await counted("closed")).toBeGreaterThanOrEqual(1);
			},
			{ timeout: 5000 },
		);
	});

	it("the creator can close their own ticket by default", async () => {
		const s = setup();
		await configure(s);
		const { channel, headerMsg } = await openTicket(s);
		t.discord.userSends(channel, s.member, "never mind");
		await new Promise((r) => setTimeout(r, 300));
		const start = t.discord.mark();
		t.discord.userReacts(headerMsg, s.member, "🗑️");
		await t.discord.waitForCall(
			(c) =>
				c.route === DELETE_CHANNEL &&
				c.params.channel_id === channel.id,
			{ after: start },
		);
	});

	it("creatorcanclose no: the creator can't close after talking", async () => {
		const s = setup();
		await configure(s, "ip!ticket creatorcanclose no");
		const { channel, headerMsg } = await openTicket(s);
		t.discord.userSends(channel, s.member, "hello");
		await t.discord.waitForCall(
			(c) =>
				c.route === EDIT_CHANNEL && c.params.channel_id === channel.id,
		);
		const start = t.discord.mark();
		t.discord.userReacts(headerMsg, s.member, "🗑️");
		const refusal = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(refusal.body.content).toBe(
			"You cannot close your own ticket after sending messages in it.",
		);
		await new Promise((r) => setTimeout(r, 1500));
		expect(
			t.discord.callsSince(
				start,
				(c) => c.route === DELETE_CHANNEL || c.route === EDIT_CHANNEL,
			),
		).toEqual([]);
	});

	it("transcripts: messages sent in a ticket are copied to the transcripts channel", async () => {
		const s = setup();
		await configure(s, `ip!ticket transcripts <#${s.transcripts.id}>`);
		const opened = t.discord.mark();
		const { channel, header } = await openTicket(s);
		expect(t.discord.redact(header.body.content)).toBe(
			"<@<user:member>>, Please describe your request.\n\nMessages sent in this channel will be logged and visible to moderators.",
		);
		// the header itself is copied first
		await t.discord.waitForBotMessage(s.transcripts, { after: opened });
		const start = t.discord.mark();
		t.discord.userSends(channel, s.member, "my request");
		const copy = await t.discord.waitForBotMessage(s.transcripts, {
			after: start,
		});
		expect(t.discord.redact(copy.body)).toMatchObject({
			content:
				"<@<user:member>>'s ticket: [<@<user:member>>]: my request",
			allowed_mentions: { parse: [], roles: [], users: [] },
		});
	});

	it("dmonclose yes: DMs the creator when the ticket is closed", async () => {
		const s = setup();
		await configure(s, "ip!ticket dmonclose yes");
		const { headerMsg } = await openTicket(s);
		const start = t.discord.mark();
		t.discord.userReacts(headerMsg, s.owner, "🗑️");
		const dm = t.discord.dmChannelFor(s.member);
		const msg = await t.discord.waitForBotMessage(dm, { after: start });
		expect(t.discord.redact(msg.body.content)).toBe(
			"Your ticket in <#<channel:rank-requests>> was closed by <@<user:owner>>.",
		);
	});

	it("autoclose: closes a ticket nobody wrote in", async () => {
		const s = setup();
		await configure(s, "ip!ticket autoclose 1s");
		const { start, channel } = await openTicket(s);
		const notice = await t.discord.waitForBotMessage(channel, {
			after: start,
			match: /inactivity$/,
		});
		expect(notice.body.content).toBe("1 second inactivity");
		const closed = await t.discord.waitForBotMessage(channel, {
			after: start,
			match: /^Ticket closed/,
		});
		expect(t.discord.redact(closed.body.content)).toBe(
			"Ticket closed by <@<user:member>> for inactivity. This channel will be deleted in 1 second.",
		);
		await t.discord.waitForCall(
			(c) =>
				c.route === DELETE_CHANNEL &&
				c.params.channel_id === channel.id,
			{ after: start },
		);
	});

	it("autoclose: leaves a ticket alone once the creator has written", async () => {
		const s = setup();
		await configure(s, "ip!ticket autoclose 1s");
		const { channel } = await openTicket(s);
		t.discord.userSends(channel, s.member, "here's my request");
		await new Promise((r) => setTimeout(r, 2000));
		expect(
			t.discord.calls.filter(
				(c) =>
					c.route === DELETE_CHANNEL &&
					c.params.channel_id === channel.id,
			),
		).toEqual([]);
	});

	// ---------------------------------------------------------------- slash commands & buttons

	it("/ticket subcommands route to the text commands", async () => {
		const s = setup();
		await configure(s);
		const i = t.discord.slashCommand(s.config, s.owner, "ticket", [
			{
				type: 1,
				name: "deletetime",
				options: [{ type: 3, name: "time", value: "5s" }],
			},
		]);
		const res = await t.discord.waitForInteractionResponse(i);
		expect(t.discord.redact(res)).toMatchInlineSnapshot(`
			{
			  "data": {
			    "allowed_mentions": {
			      "parse": [],
			      "roles": [],
			      "users": [],
			    },
			    "components": [],
			    "content": "<:success:<id>> Success! Tickets will deleted in 5 seconds after closing.
			Ticketing is all set up! For more settings, check the docs: \`/help command:ticket\`
			To keep a record of what is said in tickets, set a transcripts channel.
			- \`/ticket logs_transcripts log_channel:#ticket-transcripts\` — Log all messages sent in a ticket to #ticket-transcripts. Does not log edits.",
			  },
			  "kind": "callback",
			  "type": 4,
			}
		`);
	});

	it("📝 self-assign (enable_assignment; no command sets it, so it's seeded in the database)", async () => {
		// same guild as setup(), but the ticket config is written before the bot sees the guild
		const guild = t.discord.createGuild();
		const botRole = guild.roles.find((r) => r.name === "inter·punct")!;
		const requests = guild.addChannel("rank-requests");
		const category = guild.addChannel("TICKETS", {
			type: 4,
			overwrites: [
				{ id: guild.id, type: 0, allow: 0n, deny: Perm.ViewChannel },
				{ id: botRole.id, type: 0, allow: Perm.ViewChannel, deny: 0n },
			],
		});
		const member = t.discord.makeUser("member");
		const helper = t.discord.makeUser("helper");
		guild.addMember(member);
		guild.addMember(helper);
		const invitation = t.discord.existingMessage(
			requests,
			guild.owner,
			"React 📬 to request a rank.",
		);
		const ticket = {
			main: {
				category: category.id,
				invitation: { channel: requests.id, message: invitation.id },
				joinmsg: "Hi.",
				deletetime: 1000,
				enable_assignment: true,
			},
		};
		await t.bot.query(
			"insert into guilds (id, prefix, ticket) values (?, ?, ?)",
			[guild.id, "ip!", JSON.stringify(ticket)],
		);
		t.discord.deliverGuild(guild);
		const s = { guild, member, invitation } as unknown as Setup;

		const { channel, headerMsg, start } = await openTicket(s);
		const headerReacts = t.discord
			.callsSince(
				start,
				(c) =>
					c.params.channel_id === channel.id &&
					c.route ===
						"PUT /channels/:channel_id/messages/:message_id/reactions/:emoji/@me",
			)
			.map((c) => c.params.emoji);
		// the header has buttons; 📝 on any message of the ticket still claims it
		expect(headerReacts).toEqual(["📬"]);

		// the creator can't assign their own ticket
		let mark = t.discord.mark();
		t.discord.userReacts(headerMsg, member, "📝");
		await new Promise((r) => setTimeout(r, 300));
		expect(
			t.discord.callsSince(
				mark,
				(c) => c.route === "POST /channels/:channel_id/messages",
			),
		).toEqual([]);

		mark = t.discord.mark();
		t.discord.userReacts(headerMsg, helper, "📝");
		const assigned = await t.discord.waitForBotMessage(channel, {
			after: mark,
		});
		expect(t.discord.redact(assigned.body.content)).toMatchInlineSnapshot(
			`"This ticket has been assigned to <@<user:helper>>."`,
		);
		expect(t.discord.redact(assigned.body.allowed_mentions)).toEqual({
			parse: [],
			users: ["<user:helper>"],
			roles: [],
		});
	});

	it("ticket ping / welcome: @everyone/@here and roles nobody may mention need Mention Everyone; users don't", async () => {
		const s = setup();
		await configure(s);
		const mod = t.discord.makeUser("mod");
		s.guild.everyone.permissions &= ~Perm.MentionEveryone;
		s.guild.addMember(mod, [s.guild.addRole("mod", Perm.ManageGuild)]);
		const say = async (text: string) => {
			const start = t.discord.mark();
			t.discord.userSends(s.config, mod, text);
			await t.discord.waitForBotMessage(s.config, {
				after: start,
				match: /<:success:/,
			});
			return t.discord
				.callsSince(
					start,
					(c) => c.route === "POST /channels/:channel_id/messages",
				)
				.map((c) => t.discord.redact(c.body.content).split("\n")[0]);
		};
		expect(
			await say("ip!ticket ping @here <@&123456789012345678> new ticket"),
		).toMatchInlineSnapshot(`
			[
			  "<@<user:mod>>, <:warning:<id>> To include @everyone or @here in the ticket ping, you must have permission to MENTION_EVERYONE.",
			  "<@<user:mod>>, <:warning:<id>> <@&<id>> isn't mentionable and you don't have permission to MENTION_EVERYONE, so it won't be pinged.",
			  "<@<user:mod>>, <:success:<id>> Success! Ticket ping set.",
			]
		`);
		expect(await say("ip!ticket welcome Hi @everyone"))
			.toMatchInlineSnapshot(`
			[
			  "<@<user:mod>>, <:warning:<id>> To include @everyone or @here in the ticket welcome message, you must have permission to MENTION_EVERYONE.",
			  "<@<user:mod>>, <:success:<id>> Success! Ticket welcome message set.",
			]
		`);
		const [row] = await t.bot.query<any>(
			"select ticket from guilds where id = ?",
			[s.guild.id],
		);
		const main = dbJson(row.ticket).main;
		expect([main.ping, main.joinmsg]).toEqual([
			"here <@&123456789012345678> new ticket",
			"Hi everyone",
		]);
	});

	it("an admin without Mention Everyone: the ping and welcome ping users and mentionable roles, not other roles", async () => {
		t.discord.allowPings(); // the mentionable role ping is the point
		const s = setup();
		const open = s.guild.addRole("helpers");
		s.guild.setRoleMentionable(open, true);
		const closed = s.guild.addRole("staff");
		const helper = t.discord.makeUser("helper");
		s.guild.addMember(helper);
		await configure(s);
		const mod = t.discord.makeUser("mod");
		s.guild.everyone.permissions &= ~Perm.MentionEveryone;
		s.guild.addMember(mod, [s.guild.addRole("mod", Perm.ManageGuild)]);
		const text = `<@&${open.id}> <@&${closed.id}> <@${helper.id}>`;
		for (const c of [
			`ip!ticket ping ${text} new ticket`,
			`ip!ticket welcome Hi! ${text}`,
		]) {
			const start = t.discord.mark();
			t.discord.userSends(s.config, mod, c);
			await t.discord.waitForBotMessage(s.config, {
				after: start,
				match: /<:success:/,
			});
			const said = t.discord
				.callsSince(
					start,
					(m) => m.route === "POST /channels/:channel_id/messages",
				)
				.map((m) => t.discord.redact(m.body.content));
			expect(said[0]).toMatch(
				/^<@<user:mod>>, <:warning:<id>> <@&<role:staff>> isn.t mentionable/,
			);
		}
		// the bot has Mention Everyone, but only what the mod could ping is allowed
		const { channel, header } = await openTicket(s);
		expect(header.body.allowed_mentions).toEqual({
			parse: [],
			users: [s.member.id, helper.id],
			roles: [open.id],
		});
		const start = t.discord.mark();
		t.discord.userSends(channel, s.member, "hello");
		const ping = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(ping.body.content).toBe(text + " new ticket");
		expect(ping.body.allowed_mentions).toEqual({
			parse: [],
			users: [helper.id],
			roles: [open.id],
		});

		// set by someone with Mention Everyone, the same text pings both roles
		await cmd(s, `ip!ticket ping ${text} new ticket`);
		const [row] = await t.bot.query<any>(
			"select ticket from guilds where id = ?",
			[s.guild.id],
		);
		expect(dbJson(row.ticket).main.pingMentions).toEqual({
			parse: [],
			users: [helper.id],
			roles: [open.id, closed.id],
		});
	});

	it("the createticketbtn button opens a ticket, like the invitation reaction", async () => {
		const s = setup();
		await configure(s);
		let start = t.discord.mark();
		// (a backticked last argument, e.g. `Open a ticket`, gets a usage error: the
		// backtick parser only matches when something follows the closing backtick)
		t.discord.userSends(s.config, s.owner, "ip!createticketbtn Ticket");
		const posted = await t.discord.waitForBotMessage(s.config, {
			after: start,
		});
		const msg = t.discord.botMessagesIn(s.config).at(-1)!;
		const id = posted.body.components[0].components[0].custom_id;

		start = t.discord.mark();
		let click = t.discord.clickButton(msg, s.member, id);
		expect(await t.discord.waitForInteractionResponse(click)).toEqual({
			kind: "callback",
			type: 5,
			data: { flags: 64 },
		});
		const edit = await t.discord.waitForInteractionResponse(click, {
			nth: 1,
		});
		expect(
			t.discord.callsSince(start, (c) => c.route === CREATE_CHANNEL),
		).toHaveLength(1);
		const channel = t.discord.channelNamed(
			s.guild,
			"ticket-" + s.member.id,
		)!;
		expect(edit).toEqual({
			kind: "edit_original",
			data: {
				content: `Your ticket: <#${channel.id}>`,
				allowed_mentions: { parse: [], users: [], roles: [] },
				components: [],
			},
		});
		const header = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(t.discord.redact(header.body.content)).toMatchInlineSnapshot(
			`"<@<user:member>>, Please describe your request."`,
		);

		// clicking again points at the existing ticket
		start = t.discord.mark();
		click = t.discord.clickButton(msg, s.member, id);
		const again = await t.discord.waitForInteractionResponse(click, {
			nth: 1,
		});
		expect(again.data.content).toBe(edit.data.content);
		expect(
			t.discord.callsSince(start, (c) => c.route === CREATE_CHANNEL),
		).toEqual([]);
	});

	it("the createticketbtn button explains when tickets aren't set up", async () => {
		const s = setup();
		const start = t.discord.mark();
		t.discord.userSends(s.config, s.owner, "ip!createticketbtn Ticket");
		const posted = await t.discord.waitForBotMessage(s.config, {
			after: start,
		});
		const msg = t.discord.botMessagesIn(s.config).at(-1)!;
		const click = t.discord.clickButton(
			msg,
			s.member,
			posted.body.components[0].components[0].custom_id,
		);
		expect(
			t.discord.redact(await t.discord.waitForInteractionResponse(click)),
		).toMatchInlineSnapshot(`
			{
			  "data": {
			    "allowed_mentions": {
			      "parse": [],
			      "roles": [],
			      "users": [],
			    },
			    "components": [],
			    "content": "<:error:<id>> Tickets are not set up on this server. An admin can set them up with \`ticket category\`; see <https://interpunct.info/help/ticket/setup>.",
			    "flags": 64,
			  },
			  "kind": "callback",
			  "type": 4,
			}
		`);
	});
});
