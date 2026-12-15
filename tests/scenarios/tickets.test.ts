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
import { bodyText, Panel, untimed, waitForBotText } from "../harness/panels";
import { postTicketButton } from "../harness/tickets";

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

	/**
	 * Guild with a correctly set up ticket category and an invitation message. `stored`:
	 * ticket settings stored before the bot sees the guild, over those of a server that set
	 * tickets up before the /ticket panel (an invitation to react on, a welcome message, a
	 * delete time of a second); without it, tickets aren't set up.
	 */
	async function setup(
		opts: {
			categoryOverwrites?:
				"hidden" | "none" | "visible" | "hidden-from-bot";
			botPermissions?: bigint;
			stored?:
				| Record<string, unknown>
				| ((s: {
						transcripts: FakeChannel;
				  }) => Record<string, unknown>);
		} = {},
	): Promise<Setup> {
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
			const main = {
				category: category.id,
				invitation: { channel: requests.id, message: invitation.id },
				joinmsg: "Please describe your request.",
				joinmsgMentions: { parse: [], users: [], roles: [] },
				deletetime: 1000,
				// the default of a server that never turned it off
				dm_on_close: true,
				...extra,
			};
			await t.bot.query(
				"insert into guilds (id, prefix, ticket) values (?, ?, ?)",
				[guild.id, "ip!", JSON.stringify({ main })],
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
		return t.discord.redact(bodyText(reply.body));
	}

	/** The ticket settings stored for the guild. */
	async function stored(s: Setup): Promise<any> {
		const [row] = await t.bot.query<{ ticket: unknown }>(
			"select ticket from guilds where id = ?",
			[s.guild.id],
		);
		return row?.ticket == null ? undefined : dbJson(row.ticket).main;
	}

	/** The panel's warning replies (private followups or replies) among `responses`. */
	const warnings = (responses: any[]) =>
		responses
			.filter((r) => r.kind !== "callback" || r.type === 4)
			.map((r) => t.discord.redact(bodyText(r.data)));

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
		const headerMsg = t.discord.botMessagesIn(channel)[0]!;
		return { start, created, channel, header, headerMsg };
	}

	// ---------------------------------------------------------------- configuration

	it("the ticket panel needs Manage Server; the old setup commands say where they went", async () => {
		const s = await setup();
		expect(await cmd(s, "ip!ticket", s.member)).toMatchInlineSnapshot(
			`"<@<user:member>>, <:error:0> You need the **Manage Server** permission to use \`ip!ticket\`."`,
		);
		const slash = t.discord.slashCommand(s.config, s.member, "ticket");
		expect(
			t.discord.redact(
				bodyText(
					(await t.discord.waitForInteractionResponse(slash)).data,
				),
			),
		).toMatchInlineSnapshot(
			`"<:error:0> You need the **Manage Server** permission to use </ticket:<id>>."`,
		);
		// nor can they use the owner's panel
		const panel = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!ticket",
		);
		expect(
			warnings(
				await panel.choose(
					"Choose a category",
					[s.category.id],
					s.member,
				),
			),
		).toMatchInlineSnapshot(`
			[
			  "<:error:0> You need the **Manage Server** permission to do that.",
			]
		`);
		expect(await stored(s)).toBeUndefined();

		// the same answer for anyone
		const said = new Set<string>();
		for (const c of [
			"ticket category TICKETS",
			"ticket invitation " +
				`https://discord.com/channels/${s.guild.id}/${s.requests.id}/${s.invitation.id}`,
			"ticket welcome hi",
			"ticket ping @here",
			"ticket transcripts #transcripts",
			"ticket autoclose 15min",
			"ticket deletetime 1min",
			"ticket creatorcanclose no",
			"ticket dmonclose yes",
			"ticket info",
			"ticket diagnose",
			"ticket disable",
			"createticketbtn Open a ticket",
			`ticket logs <#${s.logs.id}> <#${s.uploads.id}>`,
		])
			for (const user of [s.owner, s.member])
				said.add(
					(await cmd(s, "ip!" + c, user)).replace(
						/^<@<user:\w+>>, /,
						"",
					),
				);
		expect([...said]).toMatchInlineSnapshot(`
			[
			  "\`ip!ticket category\` has a new home. Tickets are set up in one place now: \`/ticket\` (or \`ticket\`) has every setting, posts the button members press, and opens a test ticket.",
			  "\`ip!ticket invitation\` has a new home. Tickets are set up in one place now: \`/ticket\` (or \`ticket\`) has every setting, posts the button members press, and opens a test ticket.",
			  "\`ip!ticket welcome\` has a new home. Tickets are set up in one place now: \`/ticket\` (or \`ticket\`) has every setting, posts the button members press, and opens a test ticket.",
			  "\`ip!ticket ping\` has a new home. Tickets are set up in one place now: \`/ticket\` (or \`ticket\`) has every setting, posts the button members press, and opens a test ticket.",
			  "\`ip!ticket transcripts\` has a new home. Tickets are set up in one place now: \`/ticket\` (or \`ticket\`) has every setting, posts the button members press, and opens a test ticket.",
			  "\`ip!ticket autoclose\` has a new home. Tickets are set up in one place now: \`/ticket\` (or \`ticket\`) has every setting, posts the button members press, and opens a test ticket.",
			  "\`ip!ticket deletetime\` has a new home. Tickets are set up in one place now: \`/ticket\` (or \`ticket\`) has every setting, posts the button members press, and opens a test ticket.",
			  "\`ip!ticket creatorcanclose\` has a new home. Tickets are set up in one place now: \`/ticket\` (or \`ticket\`) has every setting, posts the button members press, and opens a test ticket.",
			  "\`ip!ticket dmonclose\` has a new home. Tickets are set up in one place now: \`/ticket\` (or \`ticket\`) has every setting, posts the button members press, and opens a test ticket.",
			  "\`ip!ticket info\` has a new home. Tickets are set up in one place now: \`/ticket\` (or \`ticket\`) has every setting, posts the button members press, and opens a test ticket.",
			  "\`ip!ticket diagnose\` has a new home. Tickets are set up in one place now: \`/ticket\` (or \`ticket\`) has every setting, posts the button members press, and opens a test ticket.",
			  "\`ip!ticket disable\` has a new home. Tickets are set up in one place now: \`/ticket\` (or \`ticket\`) has every setting, posts the button members press, and opens a test ticket.",
			  "\`ip!createticketbtn\` has a new home. Tickets are set up in one place now: \`/ticket\` (or \`ticket\`) has every setting, posts the button members press, and opens a test ticket.",
			  "\`ip!ticket logs\` has a new home. Ticket logs are discontinued (Discord now expires attachment links). Choose a transcripts channel in \`/ticket\` instead: it copies every message and attachment sent in a ticket.",
			]
		`);
		expect(await stored(s)).toBeUndefined();
	});

	it("the panel says what's missing until tickets work: a category, then the button", async () => {
		const s = await setup();
		const panel = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!ticket",
		);
		const status = () => {
			const lines = panel.text.split("\n");
			return lines[lines.indexOf("## 🎫 Tickets") + 1];
		};
		expect(status()).toBe("-# Not set up: choose a category.");
		expect(panel.button("Post the button")?.disabled).toBe(true);

		await panel.choose("Choose a category", [s.category.id]);
		expect(status()).toBe(
			"-# Almost ready: post the button where members ask for help.",
		);
		expect(await stored(s)).toEqual({
			dm_on_close: true,
			category: s.category.id,
		});

		await panel.press("Post the button");
		await panel.submit({
			Channel: [s.requests.id],
			Message: "Ask for a rank here.",
			Button: "Request a rank",
		});
		const posted = t.discord.botMessagesIn(s.requests).at(-1)!;
		expect(t.discord.redact([posted.content, posted.components]))
			.toMatchInlineSnapshot(`
				[
				  "Ask for a rank here.",
				  [
				    {
				      "components": [
				        {
				          "custom_id": "#0#CREATETICKET",
				          "emoji": {
				            "name": "🎫",
				          },
				          "label": "Request a rank",
				          "style": 1,
				          "type": 2,
				        },
				      ],
				      "type": 1,
				    },
				  ],
				]
			`);
		expect(t.discord.redact(status())).toBe(
			"-# Ready: members open tickets with the button in <#<channel:rank-requests>>.",
		);
		expect(await stored(s)).toEqual({
			dm_on_close: true,
			category: s.category.id,
			button: { channel: s.requests.id, message: posted.id },
		});
	});

	it("the panel stores each setting, and takes it back", async () => {
		const s = await setup();
		const staff = s.guild.addRole("staff");
		const panel = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!ticket",
		);
		await panel.choose("Choose a category", [s.category.id]);
		await panel.choose("Nobody is pinged", [staff.id]);
		await panel.choose("No transcripts", [s.transcripts.id]);
		await panel.choose("Never", ["After 1 hour"]);
		await panel.choose("Delete it after a minute", [
			"Delete it after 5 minutes",
		]);
		await panel.choose("Only staff close tickets, nobody is told", []);
		await panel.press("Edit"); // the welcome message
		await panel.submit({ "Welcome message": "Hi {Mention}!" });
		expect(await stored(s)).toEqual({
			category: s.category.id,
			ping: `<@&${staff.id}>`,
			pingMentions: { parse: [], users: [], roles: [staff.id] },
			transcripts: s.transcripts.id,
			autoclose: 60 * 60_000,
			deletetime: 5 * 60_000,
			creator_cannot_close: true,
			dm_on_close: false,
			joinmsg: "Hi {Mention}!",
			joinmsgMentions: { parse: [], users: [], roles: [] },
		});
		// the staff can see the category, so they see every ticket
		expect(
			s.category.permission_overwrites.find((o) => o.id === staff.id),
		).toEqual({
			id: staff.id,
			type: 0,
			allow:
				Perm.ViewChannel | Perm.SendMessages | Perm.ReadMessageHistory,
			deny: 0n,
		});
		expect(panel.text).toContain("> Hi {Mention}!");

		await panel.choose("Nobody is pinged", []);
		await panel.choose("No transcripts", []);
		await panel.choose("Never", ["Never"]);
		await panel.choose("Delete it after a minute", [
			"Delete it after 1 minute",
		]);
		await panel.choose("Only staff close tickets, nobody is told", [
			"creator",
			"dm",
		]);
		await panel.press("Edit");
		await panel.submit({ "Welcome message": "" });
		expect(await stored(s)).toEqual({
			category: s.category.id,
			creator_cannot_close: false,
			dm_on_close: true,
			joinmsg: "",
		});
	});

	it("the panel says what's wrong with a category, and Fix it fixes it", async () => {
		const problem = async (s: Setup) => {
			const panel = await Panel.open(
				t.discord,
				s.config,
				s.owner,
				"ip!ticket",
			);
			await panel.choose("Choose a category", [s.category.id]);
			return panel;
		};
		/** the panel's status, and what it says is wrong */
		const shown = (panel: Panel) => {
			const lines = panel.text.split("\n");
			return t.discord.redact(
				[
					lines[lines.indexOf("## 🎫 Tickets") + 1],
					...lines.filter((l) => l.startsWith("⚠️")),
				].join("\n"),
			);
		};
		const out: string[] = [];
		for (const opts of [
			{ categoryOverwrites: "none" },
			{ categoryOverwrites: "visible" },
			{ categoryOverwrites: "hidden-from-bot" },
			{
				botPermissions:
					ALL_PERMISSIONS &
					~Perm.Administrator &
					~Perm.ManageChannels,
			},
		] as const)
			out.push(shown(await problem(await setup(opts))));
		expect(out).toMatchInlineSnapshot(`
			[
			  "-# Members can't open tickets yet: fix the category.
			⚠️ Everyone can see <#<channel:TICKETS>>, so everyone would see every ticket. In the category's permissions, turn off **View Channel** for @everyone.",
			  "-# Members can't open tickets yet: fix the category.
			⚠️ Everyone can see <#<channel:TICKETS>>, so everyone would see every ticket. In the category's permissions, turn off **View Channel** for @everyone.",
			  "-# Members can't open tickets yet: fix the category.
			⚠️ I need **View Channel** and **Manage Channels** in <#<channel:TICKETS>> to make tickets. Turn them on for my role in the category's permissions.",
			  "-# Members can't open tickets yet: fix the category.
			⚠️ I need **View Channel** and **Manage Channels** in <#<channel:TICKETS>> to make tickets. Turn them on for my role in the category's permissions.",
			]
		`);

		const s = await setup({ categoryOverwrites: "visible" });
		const panel = await problem(s);
		expect(panel.button("Open a test ticket")?.disabled).toBe(true);
		await panel.press("Fix it");
		expect(shown(panel)).toMatchInlineSnapshot(
			`"-# Almost ready: post the button where members ask for help."`,
		);
		expect(panel.button("Fix it")).toBeUndefined();
		expect(
			s.category.permission_overwrites.find((o) => o.id === s.guild.id),
		).toMatchObject({ allow: 0n, deny: Perm.ViewChannel });

		// the category is deleted: the panel can make one.
		// KNOWN BUG: it doesn't say the category was deleted (categoryProblem's line is
		// only shown with Fix it, which a deleted category doesn't get)
		t.discord.userDeletesChannel(s.category);
		await new Promise((r) => setTimeout(r, 200));
		const again = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!ticket",
		);
		expect(shown(again)).toMatchInlineSnapshot(
			`"-# Members can't open tickets yet: fix the category."`,
		);
		await again.press("Make one");
		const made = t.discord.channelNamed(s.guild, "Tickets")!;
		expect(made.type).toBe(4);
		expect((await stored(s)).category).toBe(made.id);
		expect(shown(again)).toMatchInlineSnapshot(
			`"-# Almost ready: post the button where members ask for help."`,
		);
	});

	it("Turn tickets off: asks first, then removes every setting; the old invitation does nothing", async () => {
		const s = await setup({ stored: {} });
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
			expect(t.discord.ephemeralFor.get(confirm.message.id)).toBe(
				s.owner.id,
			);
			expect(confirm.text).toMatchInlineSnapshot(`
				"**Turn tickets off?**
				Every ticket setting is removed. Ticket channels that are open now stay. You can't undo this."
			`);
			expect(await stored(s)).toBeDefined();
			await confirm.press("Turn tickets off");
			expect(t.discord.redact(confirm.text)).toMatchInlineSnapshot(
				`"Tickets are off. To set them up again, use </ticket:<id>>."`,
			);
		} finally {
			t.discord.storeInteractionReplies = false;
		}
		expect(await stored(s)).toBeUndefined();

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
		const s = await setup({ stored: {} });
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
		const s = await setup({ stored: {} });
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
		// as `ticket ping <@&…> new ticket` stored it, before the panel
		const s = await setup({
			stored: {
				ping: "<@&123456789012345678> new ticket",
				pingMentions: {
					parse: [],
					users: [],
					roles: ["123456789012345678"],
				},
			},
		});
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
		const s = await setup({ stored: {} });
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
		expect(t.discord.redact(untimed(bodyText(closed.body)))).toBe(
			"🔒 Closed by <@<user:owner>>. This channel is deleted <t:…:R>.",
		);
		const del = await t.discord.waitForCall(
			(c) =>
				c.route === DELETE_CHANNEL &&
				c.params.channel_id === channel.id,
			{ after: start },
		);
		expect(del.status).toBe(200);
		expect(del.at - closed.at).toBeGreaterThanOrEqual(900);
		// counted for the usage charts (src/observability/usage.ts)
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
		const s = await setup({ stored: {} });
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

	it("members can't close their own ticket (creator_cannot_close): the creator can't close after talking", async () => {
		const s = await setup({ stored: { creator_cannot_close: true } });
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
		const s = await setup({
			stored: (c) => ({ transcripts: c.transcripts.id }),
		});
		const opened = t.discord.mark();
		const { channel, header } = await openTicket(s);
		expect(t.discord.redact(header.body.content)).toBe(
			"<@<user:member>>, Please describe your request.\n\nMessages sent in this channel will be logged and visible to moderators.",
		);
		// the header itself is copied first
		await t.discord.waitForBotMessage(s.transcripts, { after: opened });
		const start = t.discord.mark();
		t.discord.userSends(channel, s.member, "my request");
		// (the header's own copy can still be in flight: wait for this message's)
		const copy = await t.discord.waitForBotMessage(s.transcripts, {
			after: start,
			match: /: my request$/,
		});
		expect(t.discord.redact(copy.body)).toMatchObject({
			content:
				"<@<user:member>>'s ticket: [<@<user:member>>]: my request",
			allowed_mentions: { parse: [], roles: [], users: [] },
		});
	});

	it("tell the member when it closes (dm_on_close): DMs the creator when the ticket is closed", async () => {
		const s = await setup({ stored: { dm_on_close: true } });
		const { headerMsg } = await openTicket(s);
		const start = t.discord.mark();
		t.discord.userReacts(headerMsg, s.owner, "🗑️");
		const dm = t.discord.dmChannelFor(s.member);
		const msg = await t.discord.waitForBotMessage(dm, { after: start });
		expect(t.discord.redact(msg.body.content)).toBe(
			"Your ticket on **test guild** was closed by <@<user:owner>>.",
		);
	});

	it("autoclose: closes a ticket nobody wrote in", async () => {
		const s = await setup({ stored: { autoclose: 1000 } });
		const { start, channel } = await openTicket(s);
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

	it("autoclose: leaves a ticket alone once the creator has written", async () => {
		const s = await setup({ stored: { autoclose: 1000 } });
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

	it("📝 self-assign (enable_assignment; the panel doesn't set it, so it's seeded in the database)", async () => {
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

	it("staff and a welcome set by someone without Mention Everyone: no @everyone/@here, and roles nobody may mention aren't pinged", async () => {
		const s = await setup({ stored: {} });
		const mod = t.discord.makeUser("mod");
		s.guild.everyone.permissions &= ~Perm.MentionEveryone;
		s.guild.addMember(mod, [s.guild.addRole("mod", Perm.ManageGuild)]);
		const staff = s.guild.addRole("staff");
		const panel = await Panel.open(t.discord, s.config, mod, "ip!ticket");
		expect(warnings(await panel.choose("Nobody is pinged", [staff.id])))
			.toMatchInlineSnapshot(`
			[
			  "<:warning:0> <@&<role:staff>> isn't mentionable and you don't have permission to MENTION_EVERYONE, so it won't be pinged. Turn on **Allow anyone to @mention this role** in the role's settings.",
			]
		`);
		await panel.press("Edit");
		expect(
			warnings(await panel.submit({ "Welcome message": "Hi @everyone" })),
		).toMatchInlineSnapshot(`
			[
			  "<:warning:0> To include @everyone or @here in the welcome message, you must have permission to MENTION_EVERYONE.",
			]
		`);
		const main = await stored(s);
		expect([main.ping, main.pingMentions, main.joinmsg]).toEqual([
			`<@&${staff.id}>`,
			{ parse: [], users: [], roles: [] },
			"Hi everyone",
		]);
	});

	it("an admin without Mention Everyone: the staff ping and welcome ping users and mentionable roles, not other roles", async () => {
		t.discord.allowPings(); // the mentionable role ping is the point
		const s = await setup({ stored: {} });
		const open = s.guild.addRole("helpers");
		s.guild.setRoleMentionable(open, true);
		const closed = s.guild.addRole("staff");
		const helper = t.discord.makeUser("helper");
		s.guild.addMember(helper);
		const mod = t.discord.makeUser("mod");
		s.guild.everyone.permissions &= ~Perm.MentionEveryone;
		s.guild.addMember(mod, [s.guild.addRole("mod", Perm.ManageGuild)]);
		const panel = await Panel.open(t.discord, s.config, mod, "ip!ticket");
		const notPinged =
			/^<:warning:0> <@&<role:staff>> isn.t mentionable and you don.t have permission to MENTION_EVERYONE, so it won.t be pinged\./;
		expect(
			warnings(
				await panel.choose("Nobody is pinged", [open.id, closed.id]),
			),
		).toEqual([expect.stringMatching(notPinged)]);
		await panel.press("Edit");
		const text = `<@&${open.id}> <@&${closed.id}> <@${helper.id}>`;
		expect(
			warnings(await panel.submit({ "Welcome message": `Hi! ${text}` })),
		).toEqual([expect.stringMatching(notPinged)]);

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
		expect(ping.body.content).toBe(`<@&${open.id}> <@&${closed.id}>`);
		expect(ping.body.allowed_mentions).toEqual({
			parse: [],
			users: [],
			roles: [open.id],
		});

		// chosen by someone with Mention Everyone, the same staff are both pinged
		const owners = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!ticket",
		);
		expect(
			warnings(
				await owners.choose("Nobody is pinged", [open.id, closed.id]),
			),
		).toEqual([]);
		expect((await stored(s)).pingMentions).toEqual({
			parse: [],
			users: [],
			roles: [open.id, closed.id],
		});
	});

	it("the button the panel posts opens a ticket, like the invitation reaction", async () => {
		const s = await setup({ stored: {} });
		const { button, customId } = await postTicketButton(
			t.discord,
			s.config,
			s.owner,
		);

		let start = t.discord.mark();
		let click = t.discord.clickButton(button, s.member, customId);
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
				content: `Your ticket is open: <#${channel.id}>.`,
				allowed_mentions: { parse: [], users: [], roles: [] },
				components: [],
			},
		});
		const header = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(t.discord.redact(header.body.content)).toBe(
			"<@<user:member>>, Please describe your request.",
		);

		// pressing again points at the open ticket
		start = t.discord.mark();
		click = t.discord.clickButton(button, s.member, customId);
		const again = await t.discord.waitForInteractionResponse(click, {
			nth: 1,
		});
		expect(again.data.content).toBe(
			`You have a ticket open already: <#${channel.id}>.`,
		);
		expect(
			t.discord.callsSince(start, (c) => c.route === CREATE_CHANNEL),
		).toEqual([]);
	});
});
