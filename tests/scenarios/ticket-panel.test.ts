// Tickets: the /ticket panel (who may open it, what it says is missing, each setting, Open a
// test ticket, Fix it, Turn tickets off), and a ticket's life from the invitation or the button
// to its close (the staff ping, closing and deleting, transcripts, autoclose, self-assign).

import { describe, expect, it, vi } from "vitest";
import { useBot } from "../harness/bot";
import { textOf } from "../harness/layout";
import { ALL_PERMISSIONS, Perm, type FakeUser } from "../../sim/fake-discord";
import { formValue, Panel, untimed } from "../harness/features/panels";
import {
	postTicketButton,
	reactForTicket,
	setUpTicketServer,
	panelReplies,
	storedTicketSettings,
	type TicketServer,
	type TicketServerOptions,
} from "../harness/features/tickets";
import { replyTo } from "../harness/conversation";
import { sleep } from "../../src/lib/sleep";
import { waitForBot } from "../../sim/fake-discord/waiting";
import { ROUTES } from "../../sim/fake-discord/route-names";

/**
 * The bot's timers run this many times faster (sim/start-bot/fast-timers.cjs): a ticket's
 * delete of 1 s comes 200 ms after the close.
 */
const SCALE = 5;

describe("tickets", () => {
	// usage counters (tickets opened/closed) written every second (200 ms at SCALE)
	const t = useBot({
		env: { INTERPUNCT_USAGE_FLUSH_SECONDS: "1" },
		timerScale: SCALE,
	});

	type Setup = TicketServer;
	/** what a member needs to use the ticket panel */
	const MANAGES_TICKETS =
		Perm.ManageGuild | Perm.ManageChannels | Perm.ManageRoles;
	const setup = (opts?: TicketServerOptions) =>
		setUpTicketServer(t.discord, t.bot, opts);
	/** A role that may manage tickets, and sees and manages the hidden ticket category. */
	function ticketManagers(s: TicketServer) {
		const role = s.guild.addRole("mod", MANAGES_TICKETS);
		s.guild.setOverwrites(s.category, [
			...s.category.permission_overwrites,
			{
				id: role.id,
				type: 0,
				allow: Perm.ViewChannel | Perm.ManageRoles,
				deny: 0n,
			},
		]);
		return role;
	}

	/** Run a text command in #config and return the bot's (redacted) reply. */
	const cmd = (s: Setup, text: string, user: FakeUser = s.owner) =>
		replyTo(t.discord, s.config, user, text);

	const stored = (s: Setup) => storedTicketSettings(t.bot, s.guild.id);

	/** The panel's warning replies (private followups or replies) among `responses`. */
	const warnings = (responses: any[]) => panelReplies(t.discord, responses);

	/** `user` reacts 📬 on the invitation: their ticket (tests/harness/features/tickets.ts). */
	const openTicket = (s: Setup, user: FakeUser = s.member) =>
		reactForTicket(t.discord, s.guild, s.invitation, user);

	// ---------------------------------------------------------------- configuration

	it("a member without the permissions can't use the ticket panel; the old setup commands say where they went", async () => {
		const s = await setup();
		expect(await cmd(s, "ip!ticket", s.member)).toMatchInlineSnapshot(
			`"<:error:0> You need the **Manage Server** permission to use \`ip!ticket\`."`,
		);
		const slash = t.discord.slashCommand(s.config, s.member, "ticket");
		expect(
			t.discord.redact(
				textOf(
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
		expect(await stored(s))?.toBeUndefined();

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
			`ticket logs <#${s.config.id}> <#${s.transcripts.id}>`,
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
			  "\`ip!ticket category\` has a new home. Tickets are set up in one place now: </ticket:<id>> has every setting, posts the button members press, and opens a test ticket.",
			  "\`ip!ticket invitation\` has a new home. Tickets are set up in one place now: </ticket:<id>> has every setting, posts the button members press, and opens a test ticket.",
			  "\`ip!ticket welcome\` has a new home. Tickets are set up in one place now: </ticket:<id>> has every setting, posts the button members press, and opens a test ticket.",
			  "\`ip!ticket ping\` has a new home. Tickets are set up in one place now: </ticket:<id>> has every setting, posts the button members press, and opens a test ticket.",
			  "\`ip!ticket transcripts\` has a new home. Tickets are set up in one place now: </ticket:<id>> has every setting, posts the button members press, and opens a test ticket.",
			  "\`ip!ticket autoclose\` has a new home. Tickets are set up in one place now: </ticket:<id>> has every setting, posts the button members press, and opens a test ticket.",
			  "\`ip!ticket deletetime\` has a new home. Tickets are set up in one place now: </ticket:<id>> has every setting, posts the button members press, and opens a test ticket.",
			  "\`ip!ticket creatorcanclose\` has a new home. Tickets are set up in one place now: </ticket:<id>> has every setting, posts the button members press, and opens a test ticket.",
			  "\`ip!ticket dmonclose\` has a new home. Tickets are set up in one place now: </ticket:<id>> has every setting, posts the button members press, and opens a test ticket.",
			  "\`ip!ticket info\` has a new home. Tickets are set up in one place now: </ticket:<id>> has every setting, posts the button members press, and opens a test ticket.",
			  "\`ip!ticket diagnose\` has a new home. Tickets are set up in one place now: </ticket:<id>> has every setting, posts the button members press, and opens a test ticket.",
			  "\`ip!ticket disable\` has a new home. Tickets are set up in one place now: </ticket:<id>> has every setting, posts the button members press, and opens a test ticket.",
			  "\`ip!createticketbtn\` has a new home. Tickets are set up in one place now: </ticket:<id>> has every setting, posts the button members press, and opens a test ticket.",
			  "\`ip!ticket logs\` has a new home. Ticket logs are replaced by transcripts, which copy every message and file sent in a ticket. Choose a transcripts channel in </ticket:<id>>.",
			]
		`);
		expect(await stored(s))?.toBeUndefined();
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
		expect(status()).toBe("-# Almost ready: post the button.");
		expect(await stored(s))?.toEqual({
			dmOnClose: true,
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
			"-# Ready: members open tickets with [the button](https://discord.com/channels/<guild:test guild>/<channel:rank-requests>/<id>) in <#<channel:rank-requests>>.",
		);
		expect(await stored(s))?.toEqual({
			dmOnClose: true,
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
		// the menu shows the staff roles it stored
		expect(
			(
				panel.select("Nobody is pinged") as {
					default_values?: unknown[];
				}
			).default_values,
		).toEqual([{ id: staff.id, type: "role" }]);
		await panel.choose("No transcripts", [s.transcripts.id]);
		await panel.choose("Never", ["After 1 hour"]);
		await panel.choose("Delete it after a minute", [
			"Delete it after 5 minutes",
		]);
		await panel.choose("Only staff close tickets, nobody is told", []);
		await panel.press("Edit"); // the welcome message
		await panel.submit({ "Welcome message": "Hi {Mention}!" });
		expect(await stored(s))?.toEqual({
			category: s.category.id,
			staff: [staff.id],
			pingMentions: { parse: [], users: [], roles: [staff.id] },
			transcripts: s.transcripts.id,
			autoclose: 60 * 60_000,
			deleteAfter: 5 * 60_000,
			creatorCannotClose: true,
			dmOnClose: false,
			welcome: "Hi {Mention}!",
			welcomeMentions: { parse: [], users: [], roles: [] },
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
		expect(await stored(s))?.toEqual({
			category: s.category.id,
			creatorCannotClose: false,
			dmOnClose: true,
			welcome: "",
		});
	});

	it("the question before a ticket opens is set and cleared in its form", async () => {
		const s = await setup();
		const panel = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!ticket",
		);
		await panel.choose("Choose a category", [s.category.id]);
		// the panel's second Edit: the welcome message's is first
		const pressQuestion = () => panel.press("Edit", { nth: 1 });
		await pressQuestion();
		await panel.submit({ Question: "  What's your account name?  " });
		expect((await stored(s))?.question).toBe("What's your account name?");
		expect(panel.text).toContain(
			"**Question before it opens**\n> What's your account name?",
		);
		await pressQuestion();
		await panel.submit({ Question: "" });
		expect(await stored(s))?.not.toHaveProperty("question");
		expect(panel.text).toContain("**Question before it opens**\n-# None.");
	});

	it("Open a test ticket opens one for the presser, and says where", async () => {
		const s = await setup();
		const panel = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!ticket",
		);
		await panel.choose("Choose a category", [s.category.id]);
		const before = new Set(s.guild.channels.map((c) => c.id));
		const start = t.discord.mark();
		const said = (await panel.press("Open a test ticket"))
			.filter((r) => r.kind !== "callback" || r.type === 4)
			.map((r) => textOf(r.data));
		const made = t.discord
			.callsSince(start)
			.filter((c) => c.route === ROUTES.createChannel);
		expect(made).toHaveLength(1);
		expect(made[0]!.body.parent_id).toBe(s.category.id);
		const opened = s.guild.channels.filter((c) => !before.has(c.id));
		expect(opened).toHaveLength(1);
		expect(said).toEqual([`Test ticket opened: <#${opened[0]!.id}>.`]);
	});

	it("Open a test ticket with a ticket open already says so", async () => {
		const s = await setup();
		const panel = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!ticket",
		);
		await panel.choose("Choose a category", [s.category.id]);
		await panel.press("Open a test ticket");
		const said = warnings(await panel.press("Open a test ticket"));
		expect(said).toEqual([
			"You already have a ticket open: <#<channel:ticket-user:owner>>. Close it to open a test one.",
		]);
	});

	it("Open a test ticket in a full category says so, and what to do", async () => {
		const s = await setup({ stored: {} });
		// Discord allows 50 channels in a category
		for (let i = 0; i < 50; i++)
			s.guild.addChannel(`old-${i}`, { parent_id: s.category.id });
		const panel = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!ticket",
		);
		const said = (await panel.press("Open a test ticket"))
			.filter((r) => r.kind !== "callback" || r.type === 4)
			.map((r) => textOf(r.data));
		expect(said).toEqual([
			"The ticket category is full. It has 50 channels, Discord's limit. Delete old tickets or choose another category above.",
		]);
	});

	it("Open a test ticket after the category was deleted says so", async () => {
		const s = await setup({ stored: {} });
		const panel = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!ticket",
		);
		t.discord.userDeletesChannel(s.category);
		await t.discord.eventsHandled();
		const said = (await panel.press("Open a test ticket"))
			.filter((r) => r.kind !== "callback" || r.type === 4)
			.map((r) => textOf(r.data));
		expect(said).toEqual([
			"The ticket category was deleted. Choose another one above.",
		]);
	});

	it("a category where @everyone can't send messages: the panel says members couldn't write", async () => {
		const s = await setup({ stored: {} });
		s.guild.setOverwrites(s.category, [
			...s.category.permission_overwrites.filter(
				(o) => o.id !== s.guild.id,
			),
			{
				id: s.guild.id,
				type: 0,
				allow: 0n,
				deny: Perm.ViewChannel | Perm.SendMessages,
			},
		]);
		await t.discord.eventsHandled();
		const panel = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!ticket",
		);
		expect(
			t.discord.redact(
				panel.text.split("\n").filter((l) => l.startsWith("⚠️")),
			),
		).toEqual([
			"⚠️ @everyone can't send messages in <#<channel:TICKETS>>, so members couldn't write in their ticket. In the category's permissions, set **Send Messages** for @everyone to neutral.",
		]);
	});

	it("the panel with everything to say at once stays within Discord's 40 components, and the ⋯ menu has the rare actions", async () => {
		const s = await setup({
			stored: (x) => ({
				logsChannel: x.transcripts.id,
				unposted: { text: "ipd1.zzz", label: "Open" },
			}),
		});
		s.guild.setOverwrites(s.category, [
			...s.category.permission_overwrites.filter(
				(o) => o.id !== s.guild.id,
			),
			{
				id: s.guild.id,
				type: 0,
				allow: 0n,
				deny: Perm.ViewChannel | Perm.SendMessages,
			},
		]);
		await t.discord.eventsHandled();
		// the fake refuses a message past 40 components
		const panel = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!ticket",
		);
		const text = t.discord.redact(panel.text);
		expect(text).toContain(
			"set **Send Messages** for @everyone to neutral",
		);
		expect(text).toContain("⚠️ The button's message isn't posted.");
		// no room for the offer to make a transcripts channel: its menu still picks one
		expect(text).not.toContain("Or make a new one");
		await panel.press("Stop the logs");
		expect((await stored(s))?.logsStopped).toBe(true);
	});

	it("help on tickets shows someone who can set them up that they're on, and in which category", async () => {
		const s = await setup({ stored: {} });
		const page = await cmd(s, "ip!help ticket");
		expect(page).toContain("On, in <#<channel:TICKETS>>");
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
			{ categoryAccess: "none" },
			{ categoryAccess: "visible" },
			{ categoryAccess: "hidden-from-bot" },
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
			  "-# Members can't open tickets until the category is fixed.
			⚠️ Everyone can see <#<channel:TICKETS>>, so everyone would see every ticket. In the category's permissions, turn off **View Channel** for @everyone.",
			  "-# Members can't open tickets until the category is fixed.
			⚠️ Everyone can see <#<channel:TICKETS>>, so everyone would see every ticket. In the category's permissions, turn off **View Channel** for @everyone.",
			  "-# Members can't open tickets until the category is fixed.
			⚠️ inter·punct needs **View Channel** and **Manage Channels** in <#<channel:TICKETS>> to make tickets. Turn them on for inter·punct's role in the category's permissions.",
			  "-# Members can't open tickets until the category is fixed.
			⚠️ inter·punct needs **View Channel** and **Manage Channels** in <#<channel:TICKETS>> to make tickets. Turn them on for inter·punct's role in the category's permissions.",
			]
		`);

		const s = await setup({ categoryAccess: "visible" });
		const panel = await problem(s);
		expect(panel.button("Open a test ticket")?.disabled).toBe(true);
		await panel.press("Fix it");
		expect(shown(panel)).toMatchInlineSnapshot(
			`"-# Almost ready: post the button."`,
		);
		expect(panel.button("Fix it")).toBeUndefined();
		expect(
			s.category.permission_overwrites.find((o) => o.id === s.guild.id),
		).toMatchObject({ allow: 0n, deny: Perm.ViewChannel });

		// the category is deleted: the panel says so, and can make one
		t.discord.userDeletesChannel(s.category);
		await t.discord.eventsHandled();
		const again = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!ticket",
		);
		expect(shown(again)).toMatchInlineSnapshot(
			`
			"-# Members can't open tickets until the category is fixed.
			⚠️ The ticket category was deleted. Choose another."
		`,
		);
		await again.press("Make one");
		const made = t.discord.channelNamed(s.guild, "Tickets")!;
		expect(made.type).toBe(4);
		expect((await stored(s))?.category).toBe(made.id);
		expect(shown(again)).toMatchInlineSnapshot(
			`"-# Almost ready: post the button."`,
		);
	});

	it("Make one, Fix it and Staff, when Discord refuses for a permission: the warning says what inter·punct's role needs", async () => {
		const s = await setup({
			categoryAccess: "visible",
			botPermissions:
				ALL_PERMISSIONS & ~Perm.Administrator & ~Perm.ManageChannels,
		});
		const panel = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!ticket",
		);
		const said = [warnings(await panel.press("Make one"))];
		await panel.choose("Choose a category", [s.category.id]);
		said.push(warnings(await panel.press("Fix it")));
		said.push(
			warnings(
				await panel.choose("Nobody is pinged", [
					s.guild.addRole("staff").id,
				]),
			),
		);
		expect(said).toMatchInlineSnapshot(`
			[
			  [
			    "<:warning:0> Couldn't do that. inter·punct's role needs **Manage Channels** and **Manage Roles** in the server settings.",
			  ],
			  [
			    "<:warning:0> Couldn't do that. inter·punct's role needs **Manage Channels** and **Manage Roles** in the server settings.",
			  ],
			  [
			    "<:warning:0> Couldn't do that. inter·punct's role needs **Manage Channels** and **Manage Roles** in the server settings.",
			  ],
			]
		`);
		expect(t.discord.channelNamed(s.guild, "Tickets")).toBeUndefined();
	});

	it("staff roles leave a category the presser can't see as it is", async () => {
		// the category is hidden from @everyone; the mod has no overwrite there
		const s = await setup({ stored: {} });
		const modRole = s.guild.addRole("mod", MANAGES_TICKETS);
		const mod = t.discord.createUser("mod");
		s.guild.addMember(mod, [modRole]);
		const helpers = s.guild.addRole("helpers");
		const panel = await Panel.open(t.discord, s.config, mod, "ip!ticket");
		expect(
			warnings(await panel.choose("Nobody is pinged", [helpers.id])),
		).toEqual([
			"<:warning:0> You can't see <#<channel:TICKETS>> or manage its permissions, so inter·punct won't change them for you.",
		]);
		expect(
			s.category.permission_overwrites.some((o) => o.id === helpers.id),
		).toBe(false);
		expect((await stored(s))?.staff).toBeUndefined();
	});

	it("Manage Server alone doesn't open the ticket panel: it also needs Manage Channels and Manage Roles", async () => {
		const s = await setup({ stored: {} });
		// a member who manages the server but not its channels or roles
		const admin = t.discord.createUser("admin");
		s.guild.addMember(admin, [s.guild.addRole("admins", Perm.ManageGuild)]);
		expect(await cmd(s, "ip!ticket", admin)).toMatchInlineSnapshot(
			`"<:error:0> You need the **Manage Channels** permission to use \`ip!ticket\`."`,
		);
		expect(
			t.discord.channelNamed(s.guild, "ticket-transcripts"),
		).toBeUndefined();
	});

	it("a role taken off the staff stops seeing the ticket category", async () => {
		const s = await setup({ stored: {} });
		const before = s.guild.addRole("old staff");
		const after = s.guild.addRole("new staff");
		const panel = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!ticket",
		);
		await panel.choose("Nobody is pinged", [before.id]);
		await panel.choose("Nobody is pinged", [after.id]);
		const sees = (role: { id: string }) =>
			s.category.permission_overwrites.some(
				(o) => o.id === role.id && o.allow & Perm.ViewChannel,
			);
		expect([sees(before), sees(after)]).toEqual([false, true]);
		// no staff at all: nobody keeps it
		await panel.choose("Nobody is pinged", []);
		expect([sees(before), sees(after)]).toEqual([false, false]);
	});

	it("Post the button in a channel the presser can't send in: not posted, with a warning; the panel says why, and the form has what was typed", async () => {
		const s = await setup({ stored: {} });
		const modRole = s.guild.addRole("mod", MANAGES_TICKETS);
		const mod = t.discord.createUser("mod");
		s.guild.addMember(mod, [modRole]);
		const hidden = s.guild.addChannel("staff-only", {
			overwrites: [
				{
					id: modRole.id,
					type: 0,
					allow: 0n,
					deny: Perm.ViewChannel | Perm.SendMessages,
				},
			],
		});
		const panel = await Panel.open(t.discord, s.config, mod, "ip!ticket");
		await panel.press("Post the button");
		expect(
			warnings(
				await panel.submit({
					Channel: [hidden.id],
					Message: "Ask the staff here.",
					Button: "Ask",
				}),
			),
		).toMatchInlineSnapshot(`
			[
			  "<:warning:0> You can't send messages in <#<channel:staff-only>>, so inter·punct won't post there for you. Choose another channel.
			Nothing was posted. The form still has what you wrote.",
			]
		`);
		expect(t.discord.botMessagesIn(hidden)).toEqual([]);
		expect(t.discord.redact(panel.text)).toContain(
			"⚠️ The button's message isn't posted. You can't send messages in <#<channel:staff-only>>, so inter·punct won't post there for you. Choose another channel.",
		);
		await panel.press("Post the button");
		expect(
			["channel", "text", "label"].map((k) => formValue(panel.form, k)),
		).toEqual([[hidden.id], "Ask the staff here.", "Ask"]);
		// in a channel they can send in, it's posted as they typed it
		await panel.submit({ Channel: [s.config.id] });
		const posted = t.discord.botMessagesIn(s.config).at(-1)!;
		expect(posted.content).toBe("Ask the staff here.");
		expect((await stored(s))?.unposted).toBeUndefined();
		expect(panel.text).not.toContain("isn't posted");
	});

	it("Post the button with a design code that doesn't read: not posted, with a warning, and the form has it again", async () => {
		const s = await setup({ stored: {} });
		const panel = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!ticket",
		);
		await panel.press("Post the button");
		expect(
			warnings(
				await panel.submit({
					Channel: [s.requests.id],
					Message: "ipd1.cut-short",
				}),
			),
		).toMatchInlineSnapshot(`
			[
			  "<:warning:0> That design code is cut short or changed. Copy it from the website again.
			Nothing was posted. The form still has what you wrote.",
			]
		`);
		expect(t.discord.redact(panel.text)).toMatchInlineSnapshot(`
			"## 🎫 Tickets
			-# Ready: members open tickets by reacting in <#<channel:rank-requests>>.
			-# Reacting to https://discord.com/channels/<guild:test guild>/<channel:rank-requests>/<id> also opens a ticket.
			**Category**
			-# New tickets are channels in it.
			**Staff**
			-# Pinged when the member first writes in their ticket.
			**Transcripts**
			-# A copy of every message sent in tickets: in a channel, in a forum post for each ticket, or both.
			-# Or make a new one that only your staff can see.
			**Close tickets nobody writes in**
			**Welcome message**
			> Please describe your request.
			**Question before it opens**
			-# None.
			⚠️ The button's message isn't posted. That design code is cut short or changed. Copy it from the website again."
		`);
		await panel.press("Post the button");
		expect(formValue(panel.form, "text")).toBe("ipd1.cut-short");
	});

	it("the transcripts menu refuses a channel the presser can't send in", async () => {
		const s = await setup({ stored: {} });
		const modRole = s.guild.addRole("mod", MANAGES_TICKETS);
		const mod = t.discord.createUser("mod");
		s.guild.addMember(mod, [modRole]);
		const hidden = s.guild.addChannel("staff-only", {
			overwrites: [
				{
					id: modRole.id,
					type: 0,
					allow: 0n,
					deny: Perm.ViewChannel | Perm.SendMessages,
				},
			],
		});
		const panel = await Panel.open(t.discord, s.config, mod, "ip!ticket");
		expect(
			warnings(await panel.choose("No transcripts", [hidden.id])),
		).toEqual([
			"<:warning:0> You can't send messages in <#<channel:staff-only>>, so inter·punct won't post there for you. Choose another channel.",
		]);
		expect((await stored(s))?.transcripts).toBeUndefined();
	});

	it("when marking the ticket written fails, the member's command in it still runs", async () => {
		const s = await setup({
			stored: {},
			botPermissions: ALL_PERMISSIONS & ~Perm.Administrator,
		});
		const { channel } = await openTicket(s);
		// the bot may no longer edit the ticket's topic
		const botId = t.discord.botUser.id;
		s.guild.setOverwrites(channel, [
			...channel.permission_overwrites.filter((o) => o.id !== botId),
			{
				id: botId,
				type: 1,
				allow:
					Perm.ViewChannel |
					Perm.SendMessages |
					Perm.ReadMessageHistory,
				deny: Perm.ManageChannels,
			},
		]);
		await t.discord.eventsHandled();
		const start = t.discord.mark();
		t.discord.userSends(channel, s.member, "ip!ping");
		const answer = await t.discord.waitForBotMessage(channel, {
			after: start,
			match: /Pong|misses/,
		});
		expect(answer).toBeDefined();
		// the ticket wasn't marked written: Discord refused the edit
		expect(
			t.discord.callsSince(
				start,
				(c) => c.route === ROUTES.editChannel && c.status === 403,
			),
		).toHaveLength(1);
	});

	it("a welcome longer than a message holds is saved as typed, with a warning; the panel says why, the form has it again, and tickets start with the default welcome", async () => {
		const s = await setup({ stored: {} });
		const panel = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!ticket",
		);
		const typed = "c".repeat(2500);
		await panel.press("Edit");
		expect(warnings(await panel.submit({ "Welcome message": typed })))
			.toMatchInlineSnapshot(`
				[
				  "<:warning:0> That's too long. A message holds 2000 characters, and this one comes to 2622.
				Saved. Until that's fixed, tickets start with the default welcome.",
				]
			`);
		expect((await stored(s))?.welcome).toBe(typed);
		expect(t.discord.redact(panel.text)).toContain(
			"⚠️ That's too long. A message holds 2000 characters, and this one comes to 2622. Until then, tickets start with the default welcome.",
		);
		await panel.press("Edit");
		expect(formValue(panel.form, "welcome")).toBe(typed);
		const { header } = await openTicket(s);
		expect(t.discord.redact(textOf(header))).toMatchInlineSnapshot(
			`"<@<user:member>>\nThanks for opening a ticket. Write what you need here and the staff will answer."`,
		);
	});

	it("Make one for transcripts hides it from everyone, even when the category is public", async () => {
		const s = await setup({ categoryAccess: "visible", stored: {} });
		const panel = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!ticket",
		);
		await panel.press("Make one");
		const made = t.discord.channelNamed(s.guild, "ticket-transcripts")!;
		expect((await stored(s))?.transcripts).toBe(made.id);
		expect(
			made.permission_overwrites.find((o) => o.id === s.guild.id),
		).toMatchObject({ allow: 0n, deny: Perm.ViewChannel });
	});

	it("Make one, when Discord fails for another reason: an error on my side, not a permission to fix", async () => {
		t.bot.allowErrorLogs(); // the failure is reported
		const s = await setup();
		const panel = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!ticket",
		);
		t.discord.refuseRoutes.set(ROUTES.createChannel, 1);
		expect(warnings(await panel.press("Make one"))).toEqual([
			expect.stringMatching(
				/^<:error:0> Something went wrong on inter·punct's side/,
			),
		]);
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
			expect(untimed(confirm.text)).toMatchInlineSnapshot(`
				"**Turn tickets off?**
				Every ticket setting is removed. Ticket channels that are open now stay. You can't undo this.
				-# **Don't ask again** does it now, and next time does it without asking.
				-# Expires <t:…:R>"
			`);
			expect(await stored(s))?.toBeDefined();
			await confirm.press("Turn tickets off");
			expect(t.discord.redact(confirm.text)).toMatchInlineSnapshot(
				`"Tickets are off."`,
			);
		} finally {
			t.discord.storeInteractionReplies = false;
		}
		expect(await stored(s))?.toBeUndefined();

		// reacting on the old invitation does nothing now
		const after = t.discord.mark();
		t.discord.userReacts(s.invitation, s.member, "📬");
		await waitForBot(t.discord);
		expect(t.discord.callsSince(after, (c) => c.method !== "GET")).toEqual(
			[],
		);
	});

	// ---------------------------------------------------------------- lifecycle

	it("reacting on the invitation creates a private ticket channel with the welcome message", async () => {
		const s = await setup({ stored: {} });
		const { start, created, channel, headerCall } = await openTicket(s);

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
		expect(t.discord.redact(textOf(headerCall.body))).toBe(
			"<@<user:member>>\nPlease describe your request.",
		);
		expect(t.discord.redact(headerCall.body.allowed_mentions)).toEqual({
			parse: [],
			users: ["<user:member>"],
			roles: [],
		});

		// invitation: bot adds its own 📬 (first reaction), and removes the member's
		const inviteCalls = t.discord
			.callsSince(
				start,
				(c) =>
					c.params.message === s.invitation.id && c.method !== "GET",
			)
			.map((c) => t.discord.redact(`${c.method} ${c.path}`));
		expect(inviteCalls).toContain(
			`PUT /channels/<channel:rank-requests>/messages/<id>/reactions/${encodeURIComponent("📬")}/@me`,
		);
		expect(inviteCalls).toContain(
			`DELETE /channels/<channel:rank-requests>/messages/<id>/reactions/${encodeURIComponent("📬")}/<user:member>`,
		);

		// the header has a Close button and no reaction
		expect(
			t.discord.callsSince(
				start,
				(c) =>
					c.params.channel === channel.id &&
					c.route === ROUTES.putMyReaction,
			),
		).toEqual([]);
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
			"<@<user:member>>, your ticket is here.",
		);
		await waitForBot(t.discord);
		expect(
			t.discord.callsSince(
				start,
				(c) => c.route === ROUTES.createChannel,
			),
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
				c.route === ROUTES.editChannel &&
				c.params.channel === channel.id,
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
		await t.discord.barrier(channel);
		expect(t.discord.callsSince(later, (c) => c.method !== "GET")).toEqual(
			[],
		);
	});

	it("two quick first messages from the creator mark the ticket and ping the staff once", async () => {
		t.discord.allowPings(); // the staff role ping is the point
		const s = await setup({
			stored: { ping: "<@&123456789012345678> new ticket" },
		});
		const { channel } = await openTicket(s);
		const start = t.discord.mark();
		t.discord.userSends(channel, s.member, "hello");
		t.discord.userSends(channel, s.member, "I need help");
		await waitForBot(t.discord);
		// the second is handled before the gateway says the topic was marked written
		const calls = t.discord
			.callsSince(
				start,
				(c) => c.method !== "GET" && c.params.channel === channel.id,
			)
			.map((c) => t.discord.redact(c.body.content ?? c.route));
		expect(calls).toEqual([
			"PATCH /channels/:channel",
			"<@&<id>> new ticket",
		]);
	});

	it("🗑️ on the ticket closes it, then deletes the channel after deletetime", async () => {
		const s = await setup({ stored: {} });
		const { channel, header } = await openTicket(s);
		const start = t.discord.mark();
		t.discord.userReacts(header, s.owner, "🗑️");
		const edit = await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.editChannel &&
				c.params.channel === channel.id,
			{ after: start },
		);
		expect(t.discord.redact(edit.body)).toEqual({
			name: "closing-ticket-<user:member>",
			topic: "× <@<user:member>>'s ticket",
		});
		const closed = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(t.discord.redact(untimed(textOf(closed.body)))).toBe(
			"🔒 Closed by <@<user:owner>>. This channel is deleted <t:…:R>.",
		);
		const del = await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.deleteChannel &&
				c.params.channel === channel.id,
			{ after: start },
		);
		expect(del.status).toBe(200);
		// deletetime (1 s, 200 ms at SCALE) after the rename, which comes before the delete is
		// scheduled
		expect(del.at - edit.at).toBeGreaterThanOrEqual(1000 / SCALE - 5);
		// counted for the usage charts (src/observability/command-usage.ts)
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
		const { channel, header } = await openTicket(s);
		t.discord.userSends(channel, s.member, "never mind");
		await t.discord.barrier(channel);
		const start = t.discord.mark();
		t.discord.userReacts(header, s.member, "🗑️");
		await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.deleteChannel &&
				c.params.channel === channel.id,
			{ after: start },
		);
	});

	it("members can't close their own ticket (creatorCannotClose): the creator can't close after talking", async () => {
		const s = await setup({ stored: { creatorCannotClose: true } });
		const { channel, header } = await openTicket(s);
		t.discord.userSends(channel, s.member, "hello");
		await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.editChannel &&
				c.params.channel === channel.id,
		);
		const start = t.discord.mark();
		t.discord.userReacts(header, s.member, "🗑️");
		const refusal = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(refusal.body.content).toBe(
			"You can't close your own ticket once you've written in it.",
		);
		// past the delete a close would have scheduled (1 s, 200 ms at SCALE)
		await sleep(1000 / SCALE + 300);
		// this ticket only: an earlier test's ticket can be deleted meanwhile
		expect(
			t.discord.callsSince(
				start,
				(c) =>
					(c.route === ROUTES.deleteChannel ||
						c.route === ROUTES.editChannel) &&
					c.params.channel === channel.id,
			),
		).toEqual([]);
	});

	it("transcripts: messages sent in a ticket are copied to the transcripts channel", async () => {
		const s = await setup({
			stored: (c) => ({ transcripts: c.transcripts.id }),
		});
		const opened = t.discord.mark();
		const { channel, headerCall } = await openTicket(s);
		expect(t.discord.redact(textOf(headerCall.body))).toBe(
			"<@<user:member>>\nPlease describe your request.\n-# Messages here are copied to the staff's transcripts.",
		);
		// the header itself is copied first
		await t.discord.waitForBotMessage(s.transcripts, { after: opened });
		const start = t.discord.mark();
		t.discord.userSends(channel, s.member, "my request");
		// (the header's own copy can still be in flight: wait for this message's)
		const copy = await t.discord.waitForBotMessage(s.transcripts, {
			after: start,
			match: /\nmy request$/,
		});
		expect(t.discord.redact(copy.body)).toMatchObject({
			content:
				"-# 🎫 <@<user:member>>'s ticket · <@<user:member>>\nmy request",
			allowed_mentions: { parse: [], roles: [], users: [] },
		});
	});

	it("tell the member when it closes (dmOnClose): DMs the creator when the ticket is closed", async () => {
		const s = await setup({ stored: { dmOnClose: true } });
		const { header } = await openTicket(s);
		const start = t.discord.mark();
		t.discord.userReacts(header, s.owner, "🗑️");
		const dm = t.discord.dmChannelFor(s.member);
		const msg = await t.discord.waitForBotMessage(dm, { after: start });
		expect(t.discord.redact(msg.body.content)).toBe(
			"Your ticket on **test guild** was closed by <@<user:owner>>.",
		);
	});

	it("autoclose: closes a ticket nobody wrote in", async () => {
		const s = await setup({ stored: { autoclose: 1000 } });
		const { start, channel } = await openTicket(s);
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

	it("autoclose: leaves a ticket alone once the creator has written", async () => {
		// 500 ms at SCALE: after the message marks the ticket written
		const s = await setup({ stored: { autoclose: 2500 } });
		const { channel } = await openTicket(s);
		t.discord.userSends(channel, s.member, "here's my request");
		// the autoclose runs, finds the ticket written in, and does nothing
		await t.bot.waitForEvent({
			event: "memoryTimedEventRan",
			guild: s.guild.id,
			kind: "ticket_autoclose",
		});
		expect(
			t.discord.calls.filter(
				(c) =>
					c.route === ROUTES.deleteChannel &&
					c.params.channel === channel.id,
			),
		).toEqual([]);
	});

	// ---------------------------------------------------------------- slash commands & buttons

	it("📝 self-assign (claiming; the panel doesn't set it, so it's seeded in the database)", async () => {
		const s = await setup({ stored: { claiming: true } });
		const helper = t.discord.createUser("helper");
		s.guild.addMember(helper);
		const { channel, header, start } = await openTicket(s);
		// the header has buttons and no reactions; 📝 on any message of the ticket still claims it
		expect(
			t.discord.callsSince(
				start,
				(c) =>
					c.params.channel === channel.id &&
					c.route === ROUTES.putMyReaction,
			),
		).toEqual([]);

		// the creator can't assign their own ticket
		let mark = t.discord.mark();
		t.discord.userReacts(header, s.member, "📝");
		await waitForBot(t.discord);
		expect(
			t.discord.callsSince(
				mark,
				(c) => c.route === "POST /channels/:channel/messages",
			),
		).toEqual([]);

		mark = t.discord.mark();
		t.discord.userReacts(header, helper, "📝");
		const assigned = await t.discord.waitForBotMessage(channel, {
			after: mark,
		});
		expect(t.discord.redact(assigned.body.content)).toMatchInlineSnapshot(
			`"📝 <@<user:helper>> is taking care of this ticket."`,
		);
		expect(t.discord.redact(assigned.body.allowed_mentions)).toEqual({
			parse: [],
			users: [],
			roles: [],
		});
	});

	it("staff and a welcome set by someone without Mention Everyone: no @everyone/@here, and roles nobody may mention aren't pinged", async () => {
		const s = await setup({ stored: {} });
		const mod = t.discord.createUser("mod");
		s.guild.everyone.permissions &= ~Perm.MentionEveryone;
		// the panel needs Manage Channels and Manage Roles besides Manage Server, and the
		// staff change the category's permissions
		s.guild.addMember(mod, [ticketManagers(s)]);
		const staff = s.guild.addRole("staff");
		const panel = await Panel.open(t.discord, s.config, mod, "ip!ticket");
		expect(warnings(await panel.choose("Nobody is pinged", [staff.id])))
			.toMatchInlineSnapshot(`
			[
			  "<:warning:0> <@&<role:staff>> isn't mentionable and you don't have the **Mention Everyone** permission, so it won't be pinged. Turn on **Allow anyone to @mention this role** in the role's settings.",
			]
		`);
		await panel.press("Edit");
		expect(
			warnings(await panel.submit({ "Welcome message": "Hi @everyone" })),
		).toMatchInlineSnapshot(`
			[
			  "<:warning:0> To include @everyone or @here in the welcome message, you need the **Mention Everyone** permission.",
			]
		`);
		const settings = await stored(s);
		expect([
			settings?.staff,
			settings?.pingMentions,
			settings?.welcome,
		]).toEqual([
			[staff.id],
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
		const helper = t.discord.createUser("helper");
		s.guild.addMember(helper);
		const mod = t.discord.createUser("mod");
		s.guild.everyone.permissions &= ~Perm.MentionEveryone;
		// the panel needs Manage Channels and Manage Roles besides Manage Server, and the
		// staff change the category's permissions
		s.guild.addMember(mod, [ticketManagers(s)]);
		const panel = await Panel.open(t.discord, s.config, mod, "ip!ticket");
		const notPinged =
			/^<:warning:0> <@&<role:staff>> isn.t mentionable and you don.t have the \*\*Mention Everyone\*\* permission, so it won.t be pinged\./;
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
		const { channel, headerCall } = await openTicket(s);
		expect(headerCall.body.allowed_mentions).toEqual({
			parse: [],
			users: [s.member.id, helper.id],
			roles: [open.id],
		});
		const start = t.discord.mark();
		t.discord.userSends(channel, s.member, "hello");
		const ping = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(ping.body.content).toBe(
			`<@&${open.id}> <@&${closed.id}>, <@${s.member.id}> is waiting for an answer here.`,
		);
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
		expect((await stored(s))?.pingMentions).toEqual({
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
			t.discord.callsSince(
				start,
				(c) => c.route === ROUTES.createChannel,
			),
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
		expect(t.discord.redact(textOf(header.body))).toBe(
			"<@<user:member>>\nPlease describe your request.",
		);

		// pressing again points at the open ticket
		start = t.discord.mark();
		click = t.discord.clickButton(button, s.member, customId);
		const again = await t.discord.waitForInteractionResponse(click, {
			nth: 1,
		});
		expect(again.data.content).toBe(
			`You already have a ticket open: <#${channel.id}>.`,
		);
		expect(
			t.discord.callsSince(
				start,
				(c) => c.route === ROUTES.createChannel,
			),
		).toEqual([]);
	});

	it("a panel row stored by the code before reads as it was", async () => {
		const s = await setup({ stored: {} });
		const panel = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!ticket",
		);
		// the panel's row as the code stores it (the ticket settings, staff as a list); a
		// later stage, so the next press redraws from it
		await t.bot.query(
			"update elements set state = ?, stage = stage + 1 where id = (select max(id) from elements where kind = 'TICKETS')",
			[
				JSON.stringify({
					category: s.category.id,
					staff: [s.botRole.id],
					welcome: "Hello from the stored panel",
					question: "What do you need?",
					deleteAfter: 60_000,
					creatorCannotClose: true,
					dmOnClose: false,
				}),
			],
		);
		await panel.press("Turn tickets off");
		expect(panel.text).toContain("Hello from the stored panel");
		expect(panel.text).toContain("What do you need?");
	});

	it("a panel row that doesn't fit the ticket settings is drawn again from them", async () => {
		const s = await setup({ stored: { welcome: "From the settings" } });
		const panel = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!ticket",
		);
		await t.bot.query(
			"update elements set state = ?, stage = stage + 1 where id = (select max(id) from elements where kind = 'TICKETS')",
			[JSON.stringify({ category: 5, welcome: "From the broken row" })],
		);
		await panel.press("Turn tickets off");
		expect(panel.text).toContain("From the settings");
		expect(panel.text).not.toContain("From the broken row");
	});
});
