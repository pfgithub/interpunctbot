// /ticket: the slash registration, who may use it, the panel's checks of the transcripts
// channel, the category and where it posts the button, Turn tickets off's confirmation, and
// the ticket controls that ticket-panel.test.ts doesn't cover (🗑️ outside tickets, a closing
// ticket, Reopen, the invitation's reactions, transcripts of the bot's own messages).

import { describe, expect, it, vi } from "vitest";
import { useBot } from "../harness/bot";
import { rowsOf, textOf } from "../harness/layout";
import {
	ALL_PERMISSIONS,
	Perm,
	type FakeChannel,
	type FakeUser,
} from "../../sim/fake-discord";
import { Panel, untimed } from "../harness/features/panels";
import {
	postTicketButton,
	reactForTicket,
	setUpTicketServer,
	panelReplies,
	storedTicketSettings,
	type TicketServer,
	type TicketServerOptions,
} from "../harness/features/tickets";
import { sleep } from "../../src/lib/sleep";
import { waitForBot } from "../../sim/fake-discord/waiting";
import { ROUTES } from "../../sim/fake-discord/route-names";

/**
 * The bot's timers run this many times faster (sim/start-bot/fast-timers.cjs): a ticket's
 * delete of 3 s comes 600 ms after the close.
 */
const SCALE = 5;

describe("ticket commands", () => {
	const t = useBot({ timerScale: SCALE });

	type Setup = TicketServer;
	const setup = (opts?: TicketServerOptions) =>
		setUpTicketServer(t.discord, t.bot, opts);

	const stored = (s: Setup) => storedTicketSettings(t.bot, s.guild.id);

	/** The private replies among an interaction's `responses` (errors, warnings). */
	const replies = (responses: any[]) => panelReplies(t.discord, responses);

	/** The custom_id of a button on a ticket's first message. */
	function headerButton(channel: FakeChannel, n: number): string {
		const [first] = rowsOf(t.discord.botMessagesIn(channel)[0]);
		return first!.components[n]!.custom_id!;
	}

	/** `user` reacts 📬 on the invitation: their ticket (tests/harness/features/tickets.ts). */
	const openTicket = (s: Setup, user: FakeUser = s.member) =>
		reactForTicket(t.discord, s.guild, s.invitation, user);

	// ---------------------------------------------------------------- registration

	it("registers /ticket with these options", async () => {
		await t.bot.waitForEvent({ event: "slashCommandsSynced" });
		const posted = t.discord.calls.find(
			(c) =>
				c.route === "POST /applications/:app/commands" &&
				c.body.name === "ticket",
		);
		// as the sync compares it with Discord's copy (src/bot/slash-sync.ts normalizeOptions)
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
			expect((await stored(s))?.transcripts).toBe(s.transcripts.id);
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
			  "⚠️ inter·punct can't send messages in <#<channel:transcripts>>, so transcripts won't be copied there.",
			  "⚠️ inter·punct can't send messages in <#<channel:transcripts>>, so transcripts won't be copied there.",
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
			"⚠️ inter·punct needs **View Channel** and **Manage Channels** in <#<channel:TICKETS>> to make tickets. Turn them on for inter·punct's role in the category's permissions.",
		);
		expect(panel.button("Open a test ticket")?.disabled).toBe(true);
	});

	it("Post the button: the form's message and label, in the channel chosen; not where the bot can't post; changed in place in the same channel", async () => {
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
		expect((await stored(s))?.button).toEqual({
			channel: s.requests.id,
			message: posted.id,
		});

		// Change the button: the form has the posted message's text and label; in the same
		// channel the message changes in place
		let start = t.discord.mark();
		await panel.press("Change the button");
		const form = panel.form;
		expect(JSON.stringify(form)).toContain("Need a rank? Ask here.");
		expect(JSON.stringify(form)).toContain("Ask for a rank");
		await panel.submit({ Message: "Need a rank? Ask us here." });
		expect(
			t.discord
				.callsSince(start, (c) => c.params.channel === s.requests.id)
				.map((c) => c.route),
		).toEqual([ROUTES.getMessage, ROUTES.getMessage, ROUTES.editMessage]);
		expect(t.discord.botMessagesIn(s.requests).at(-1)!.content).toBe(
			"Need a rank? Ask us here.",
		);
		expect((await stored(s))?.button?.message).toBe(posted.id);

		start = t.discord.mark();
		await panel.press("Change the button");
		expect(replies(await panel.submit({ Channel: [s.transcripts.id] })))
			.toMatchInlineSnapshot(`
				[
				  "<:warning:0> inter·punct can't send messages in <#<channel:transcripts>>. Give inter·punct's role **View Channel** and **Send Messages** there, then post it again.
				Nothing was posted. The form still has what you wrote.",
				]
			`);
		expect(
			t.discord.callsSince(
				start,
				(c) =>
					c.route === ROUTES.postMessage &&
					c.params.channel === s.transcripts.id,
			),
		).toEqual([]);
		expect((await stored(s))?.button?.channel).toBe(s.requests.id);
		// what was typed is kept for the form, until a message is posted
		expect((await stored(s))?.unposted).toEqual({
			text: "Need a rank? Ask us here.",
			label: "Ask for a rank",
			channel: s.transcripts.id,
		});
		// once I can send there, the panel says it's waiting to be sent again
		s.guild.setOverwrites(s.transcripts, []);
		await t.discord.eventsHandled();
		const again = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!ticket",
		);
		expect(again.text).toContain(
			"⚠️ The button's message isn't posted yet. Send its form again.",
		);
	});

	it("Post the button in another channel: the one posted before keeps opening tickets, and the reply says so", async () => {
		const s = await setup({ stored: {} });
		const panel = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!ticket",
		);
		await panel.press("Post the button");
		await panel.submit({ Channel: [s.requests.id] });
		const first = t.discord.botMessagesIn(s.requests).at(-1)!;
		// the form starts with the default message and label, and they're posted as they are
		expect(first.content).toBe(
			"**Need help?** Press the button to open a private channel with the staff.",
		);
		expect(
			(first.components as any[])[0].components.map(
				(b: { label: string }) => b.label,
			),
		).toEqual(["Open a ticket"]);
		await panel.press("Change the button");
		expect(
			t.discord.redact(
				replies(await panel.submit({ Channel: [s.config.id] })),
			),
		).toEqual([
			`Posted in <#<channel:config>>. [The button](https://discord.com/channels/<guild:test guild>/<channel:rank-requests>/<id>) in <#<channel:rank-requests>> still works too.`,
		]);
		expect(t.discord.messages.has(first.id)).toBe(true);
		expect((await stored(s))?.button?.channel).toBe(s.config.id);
	});

	it("an invitation set up before the button: the panel says so; Stop the reactions turns it off until Turn reactions back on", async () => {
		const s = await setup({ stored: {} });
		const panel = await Panel.open(
			t.discord,
			s.config,
			s.owner,
			"ip!ticket",
		);
		expect(t.discord.redact(panel.text)).toContain(
			"-# Ready: members open tickets by reacting in <#<channel:rank-requests>>.\n-# Reacting to https://discord.com/channels/<guild:test guild>/<channel:rank-requests>/<id> also opens a ticket.",
		);
		await panel.press("Stop the reactions");
		expect((await stored(s))?.invitationStopped).toBe(true);
		expect(t.discord.redact(panel.text)).toContain(
			"-# Almost ready: post the button.\n-# Reacting to https://discord.com/channels/<guild:test guild>/<channel:rank-requests>/<id> no longer opens a ticket.",
		);
		const start = t.discord.mark();
		t.discord.userReacts(s.invitation, s.member, "📬");
		await waitForBot(t.discord);
		expect(
			t.discord
				.callsSince(start, (c) => c.method !== "GET")
				.map((c) => c.route),
		).toEqual([]);
		await panel.press("Turn reactions back on");
		expect((await stored(s))?.invitationStopped).toBeUndefined();
		await openTicket(s, s.guild.addUser("other"));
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
		expect(await stored(s))?.toBeTruthy();
	});

	it("Turn tickets off: a presser who lost Manage Roles since can't answer", async () => {
		const s = await setup({ stored: {} });
		const modRole = s.guild.addRole(
			"mod",
			Perm.ManageGuild | Perm.ManageChannels | Perm.ManageRoles,
		);
		const mod = t.discord.createUser("mod");
		s.guild.addMember(mod, [modRole]);
		t.discord.storeInteractionReplies = true;
		try {
			const panel = await Panel.open(
				t.discord,
				s.config,
				mod,
				"ip!ticket",
			);
			await panel.press("Turn tickets off");
			const confirm = new Panel(
				t.discord,
				t.discord.botMessagesIn(s.config).at(-1)!,
				mod,
			);
			s.guild.setRolePermissions(
				modRole,
				Perm.ManageGuild | Perm.ManageChannels,
			);
			await t.discord.eventsHandled();
			expect(
				t.discord.redact(
					replies(await confirm.press("Turn tickets off")).join("\n"),
				),
			).toContain("Manage Roles");
		} finally {
			t.discord.storeInteractionReplies = false;
		}
		expect(await stored(s))?.toBeTruthy();
	});

	it("Turn tickets off: only who asked can answer", async () => {
		const s = await setup({ stored: {} });
		t.discord.storeInteractionReplies = true;
		try {
			const confirm = await turnOff(s);
			// a member who may turn tickets off but didn't ask
			const admin = t.discord.createUser("admin");
			s.guild.addMember(admin, [
				s.guild.addRole(
					"admins",
					Perm.ManageGuild | Perm.ManageChannels | Perm.ManageRoles,
				),
			]);
			expect(replies(await confirm.press("Turn tickets off", admin)))
				.toMatchInlineSnapshot(`
					[
					  "<:error:0> Only <@<user:owner>> can answer this. To turn tickets off yourself, use </ticket:<id>>.",
					]
				`);
			// a member without it
			expect(replies(await confirm.press("Turn tickets off", s.member)))
				.toMatchInlineSnapshot(`
				[
				  "<:error:0> You need the **Manage Server** permission to do that.",
				]
			`);
			expect(await stored(s))?.toBeTruthy();

			await confirm.press("Turn tickets off");
			expect(t.discord.redact(confirm.text)).toBe("Tickets are off.");
		} finally {
			t.discord.storeInteractionReplies = false;
		}
		expect(await stored(s))?.toBeUndefined();
	});

	it("Turn tickets off: Don't ask again turns them off, and the next time doesn't ask", async () => {
		const s = await setup({ stored: {} });
		t.discord.storeInteractionReplies = true;
		try {
			const confirm = await turnOff(s);
			await confirm.press("Don't ask again");
			expect(t.discord.redact(confirm.text)).toBe("Tickets are off.");
			expect(await stored(s))?.toBeUndefined();
			expect(
				await t.bot.query(
					"select user_id, ask from skipped_asks where guild_id = ?",
					[s.guild.id],
				),
			).toEqual([{ user_id: s.owner.id, ask: "ticket-disable" }]);

			// set up again, then off at once: no question
			const panel = await Panel.open(
				t.discord,
				s.config,
				s.owner,
				"ip!ticket",
			);
			await panel.choose("Choose a category", [s.category.id]);
			expect(await stored(s))?.toBeTruthy();
			expect(
				t.discord.redact(
					replies(await panel.press("Turn tickets off")).join("\n"),
				),
			).toBe("Tickets are off.");
		} finally {
			t.discord.storeInteractionReplies = false;
		}
		expect(await stored(s))?.toBeUndefined();
	});

	/** The newest Turn tickets off confirmation's stored row. */
	async function confirmationRow(): Promise<number> {
		const [row] = await t.bot.query<{ id: number | string }>(
			"select id from elements where kind = ? order by id desc limit 1",
			["TICKET_DISABLE"],
		);
		return Number(row!.id);
	}

	it("Turn tickets off: an answer after the question expired turns nothing off", async () => {
		const s = await setup({ stored: {} });
		t.discord.storeInteractionReplies = true;
		try {
			const confirm = await turnOff(s);
			// asked six minutes ago: a confirmation lasts five
			await t.bot.query("update elements set state = ? where id = ?", [
				JSON.stringify({ by: s.owner.id, at: Date.now() - 6 * 60_000 }),
				await confirmationRow(),
			]);
			await confirm.press("Turn tickets off");
			expect(t.discord.redact(confirm.text)).toBe(
				"This confirmation expired after 5 minutes, so tickets are still on. To try again, use </ticket:<id>>.",
			);
		} finally {
			t.discord.storeInteractionReplies = false;
		}
		expect(await stored(s))?.toBeTruthy();
	});

	it("Turn tickets off: a confirmation answered before its result was stored is redrawn as Tickets are off", async () => {
		const s = await setup({ stored: {} });
		t.discord.storeInteractionReplies = true;
		try {
			const confirm = await turnOff(s);
			// the state the code before stored once tickets were turned off: no result text
			await t.bot.query(
				"update elements set state = ?, stage = 1 where id = ?",
				[
					JSON.stringify({ by: s.owner.id, answer: "disabled" }),
					await confirmationRow(),
				],
			);
			// a press on the older render only redraws it
			await confirm.press("Cancel");
			expect(confirm.text).toBe("Tickets are off.");
		} finally {
			t.discord.storeInteractionReplies = false;
		}
		expect(await stored(s))?.toBeTruthy();
	});

	// ---------------------------------------------------------------- the controls

	it("🗑️ in a channel of the category that isn't a ticket does nothing", async () => {
		const s = await setup({ stored: {} });
		const other = s.guild.addChannel("rules", { parent_id: s.category.id });
		const msg = t.discord.userSends(other, s.owner, "the rules");
		const start = t.discord.mark();
		t.discord.userReacts(msg, s.owner, "🗑️");
		await waitForBot(t.discord);
		expect(t.discord.callsSince(start, (c) => c.method !== "GET")).toEqual(
			[],
		);
	});

	it("📝 in a channel of the category that isn't a ticket does nothing", async () => {
		const s = await setup({ stored: { claiming: true } });
		const other = s.guild.addChannel("rules", { parent_id: s.category.id });
		const msg = t.discord.userSends(other, s.member, "the rules");
		const start = t.discord.mark();
		t.discord.userReacts(msg, s.owner, "📝");
		await waitForBot(t.discord);
		expect(t.discord.callsSince(start, (c) => c.method !== "GET")).toEqual(
			[],
		);
	});

	it("🗑️ on a closing ticket does nothing; after a restart lost its delete, it schedules it again", async () => {
		const s = await setup({ stored: { deleteAfter: 3000 } });
		const { channel, header } = await openTicket(s);
		let start = t.discord.mark();
		t.discord.userReacts(header, s.owner, "🗑️");
		await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.editChannel &&
				c.params.channel === channel.id,
			{ after: start },
		);
		await waitForBot(t.discord);
		const closedAt = Date.now();
		const calls = () =>
			t.discord
				.callsSince(
					start,
					(c) =>
						c.params.channel === channel.id && c.method !== "GET",
				)
				.map((c) =>
					t.discord.redact([
						c.route,
						c.body?.name ??
							(c.body ? untimed(textOf(c.body)) : null),
					]),
				);
		start = t.discord.mark();
		t.discord.userReacts(header, s.member, "🗑️");
		await t.discord.eventsHandled();
		expect(calls()).toEqual([]);

		// a delete under a minute is a timer, lost on a restart; 🗑️ schedules it again
		await t.bot.restart();
		// past the time the lost delete was due
		await sleep(closedAt + 3000 / SCALE + 200 - Date.now());
		start = t.discord.mark();
		t.discord.userReacts(header, s.member, "🗑️");
		await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.deleteChannel &&
				c.params.channel === channel.id,
			{ after: start },
		);
		expect(calls()).toEqual([
			[
				"POST /channels/:channel/messages",
				"🔒 Closed by <@<user:member>>. This channel is deleted <t:…:R>.",
			],
			["DELETE /channels/:channel", null],
		]);
	});

	it("a delete of a minute or more is stored and happens after a restart", async () => {
		const s = await setup({ stored: { deleteAfter: 10 * 60_000 } });
		const { channel, header } = await openTicket(s);
		let start = t.discord.mark();
		t.discord.userReacts(header, s.owner, "🗑️");
		await t.discord.waitForBotMessage(channel, {
			after: start,
			matchText: /^🔒 Closed/,
		});
		const key = "TICKET_DELETE:" + channel.id;
		await vi.waitFor(async () => {
			const rows = await t.bot.query(
				"select id from timed_events where key = ? and completed = ?",
				[key, false],
			);
			expect(rows).toHaveLength(1);
		});
		// a 🗑️ while it waits doesn't close it again
		start = t.discord.mark();
		t.discord.userReacts(header, s.member, "🗑️");
		await t.discord.eventsHandled();
		expect(
			t.discord.callsSince(
				start,
				(c) => c.method !== "GET" && c.params.channel === channel.id,
			),
		).toEqual([]);
		// the bot restarts; while it is down, the ten minutes pass
		start = t.discord.mark();
		await t.bot.restart(async () => {
			await t.bot.query(
				"update timed_events set due_at = ? where key = ?",
				[Date.now() - 1000, key],
			);
		});
		await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.deleteChannel &&
				c.params.channel === channel.id,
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
				c.route === ROUTES.editChannel &&
				c.params.channel === channel.id,
		);
		await waitForBot(t.discord);
		expect((await press(s.member)).data).toMatchObject({
			content:
				"<:error:0> You can't close your own ticket once you've written in it.",
			flags: 64,
		});
		// staff
		const start = t.discord.mark();
		expect(await press(s.owner)).toMatchObject({ type: 6 });
		const notice = await t.discord.waitForBotMessage(channel, {
			after: start,
			matchText: /^🔒 Closed/,
		});
		expect(t.discord.redact(untimed(textOf(notice.body)))).toBe(
			"🔒 Closed by <@<user:owner>>. This channel is deleted <t:…:R>.",
		);
		await waitForBot(t.discord);
		expect((await press(s.owner)).data).toMatchObject({
			content: "<:error:0> This ticket is already closing.",
		});
	});

	it("Reopen on the closed notice brings the ticket back, and it isn't deleted", async () => {
		const s = await setup({ stored: { deleteAfter: 3000 } });
		const { channel, header } = await openTicket(s);
		let start = t.discord.mark();
		t.discord.clickButton(header, s.owner, headerButton(channel, 0));
		await t.discord.waitForBotMessage(channel, {
			after: start,
			matchText: /^🔒 Closed/,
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
		// the delete was due 3 seconds (600 ms at SCALE) after the close: it deletes nothing
		await sleep(3000 / SCALE + 200);
		expect(
			t.discord.callsSince(
				start,
				(c) =>
					c.route === ROUTES.deleteChannel &&
					c.params.channel === channel.id,
			),
		).toEqual([]);
	});

	it("the first message while closed: grey, says who closed it, Close and Claim disabled; Reopen puts it back", async () => {
		const s = await setup({ stored: { claiming: true } });
		const helper = t.discord.createUser("helper");
		s.guild.addMember(helper);
		const { channel, header } = await openTicket(s);
		const first = () => t.discord.botMessagesIn(channel)[0]!;
		const box = () =>
			(first().components as { accent_color?: number }[])[0]!;
		const buttons = () =>
			rowsOf(first())[0]!.components.map((b) => [b.label, !!b.disabled]);
		// open: green, beside the member's avatar
		expect(box().accent_color).toBe(0x23a55a);
		expect(JSON.stringify(first().components)).toContain(
			"https://cdn.discordapp.com/",
		);
		await t.discord.waitForInteractionResponse(
			t.discord.clickButton(header, helper, headerButton(channel, 1)),
		);
		await t.discord.waitForBotMessage(channel, { matchText: /📝/ });
		let start = t.discord.mark();
		t.discord.clickButton(header, s.owner, headerButton(channel, 0));
		await t.discord.waitForBotMessage(channel, {
			after: start,
			matchText: /^🔒 Closed/,
		});
		// closed: grey, who claimed it and who closed it, and the buttons disabled
		expect(box().accent_color).toBe(0x80848e);
		expect(t.discord.redact(textOf(first()))).toBe(
			"<@<user:member>>\nPlease describe your request.\n-# 📝 Claimed by <@<user:helper>>.\n-# 🔒 Closed by <@<user:owner>>.",
		);
		expect(buttons()).toEqual([
			["Close", true],
			["Claim", true],
		]);
		const notice = new Panel(
			t.discord,
			t.discord.botMessagesIn(channel).at(-1)!,
			s.member,
		);
		start = t.discord.mark();
		await notice.press("Reopen");
		await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.editMessage &&
				c.params.message === first().id,
			{ after: start },
		);
		// reopened: green again, the closed line gone, the claim kept
		expect(box().accent_color).toBe(0x23a55a);
		expect(t.discord.redact(textOf(first()))).toBe(
			"<@<user:member>>\nPlease describe your request.\n-# 📝 Claimed by <@<user:helper>>.",
		);
		expect(buttons()).toEqual([
			["Close", false],
			["Claim", false],
		]);
	});

	it("a 🗑️ on any message of the ticket finds the first message and greys it", async () => {
		const s = await setup({ stored: {} });
		const { channel } = await openTicket(s);
		const written = t.discord.userSends(channel, s.member, "hello");
		const start = t.discord.mark();
		t.discord.userReacts(written, s.member, "🗑️");
		await t.discord.waitForBotMessage(channel, {
			after: start,
			matchText: /^🔒 Closed/,
		});
		const first = t.discord.botMessagesIn(channel)[0]!;
		expect(
			(first.components as { accent_color?: number }[])[0]!.accent_color,
		).toBe(0x80848e);
		expect(rowsOf(first)[0]!.components[0]!.disabled).toBe(true);
	});

	it("a ticket closed, reopened and closed again is deleted when the second close said", async () => {
		const s = await setup({ stored: { deleteAfter: 3000 } });
		const { channel, header } = await openTicket(s);
		const closeId = headerButton(channel, 0);
		let start = t.discord.mark();
		t.discord.clickButton(header, s.owner, closeId);
		await t.discord.waitForBotMessage(channel, {
			after: start,
			matchText: /^🔒 Closed/,
		});
		const notice = new Panel(
			t.discord,
			t.discord.botMessagesIn(channel).at(-1)!,
			s.member,
		);
		await notice.press("Reopen");
		// half the delete time: the first close's delete, were it still on, would come
		// before the second close's
		await sleep(1500 / SCALE);
		start = t.discord.mark();
		t.discord.clickButton(header, s.owner, closeId);
		// the rename to closing-, before the second close schedules its delete
		const renamed = await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.editChannel &&
				c.params.channel === channel.id,
			{ after: start },
		);
		await t.discord.waitForBotMessage(channel, {
			after: start,
			matchText: /^🔒 Closed/,
		});
		const deleted = await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.deleteChannel &&
				c.params.channel === channel.id,
			{ after: start },
		);
		// 3 seconds (600 ms at SCALE) after the second close, as its notice says: the reopen
		// canceled the first close's delete
		expect(deleted.at - renamed.at).toBeGreaterThanOrEqual(
			3000 / SCALE - 5,
		);
	});

	it("the header's Claim button (claiming on): anyone but the creator; the notice, and the header says who", async () => {
		const s = await setup({ stored: { claiming: true } });
		const helper = t.discord.createUser("helper");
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
		// the header, updated in place: who claimed it, and the same buttons
		const updated = await t.discord.waitForInteractionResponse(click);
		expect(updated).toMatchObject({ type: 7 });
		expect(t.discord.redact(textOf(updated.data))).toBe(
			"<@<user:member>>\nPlease describe your request.\n-# 📝 Claimed by <@<user:helper>>.",
		);
		expect(rowsOf(updated.data)[0]!.components.map((b) => b.label)).toEqual(
			["Close", "Claim"],
		);
		// and the notice in the channel, which pings nobody
		const claimed = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(t.discord.redact(claimed.body)).toMatchObject({
			content: "📝 <@<user:helper>> is taking care of this ticket.",
			allowed_mentions: { users: [] },
		});
		// Claim's custom_id now says who claimed it
		const claimedId = headerButton(channel, 1);
		expect(t.discord.redact(claimedId)).toBe(
			"#1#TICKET_CLAIM|<user:helper>",
		);
		// someone else claims it after: the header says the newer one, in place of the first
		const other = t.discord.createUser("other");
		s.guild.addMember(other);
		click = t.discord.clickButton(header, other, claimedId);
		expect(
			t.discord.redact(
				textOf(
					(await t.discord.waitForInteractionResponse(click)).data,
				),
			),
		).toBe(
			"<@<user:member>>\nPlease describe your request.\n-# 📝 Claimed by <@<user:other>>.",
		);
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
				c.route === ROUTES.deleteChannel &&
				c.params.channel === channel.id,
			{ after: start },
		);
	});

	it("Reopen pressed on a notice someone reopened meanwhile: the ticket is open already", async () => {
		const s = await setup({ stored: { deleteAfter: 5 * 60_000 } });
		const { channel, header } = await openTicket(s);
		const start = t.discord.mark();
		t.discord.clickButton(header, s.owner, headerButton(channel, 0));
		await t.discord.waitForBotMessage(channel, {
			after: start,
			matchText: /^🔒 Closed/,
		});
		const noticeMessage = t.discord.botMessagesIn(channel).at(-1)!;
		// the owner's client still shows the notice with its Reopen button
		const ownersView = new Panel(
			t.discord,
			t.discord.olderRender(noticeMessage),
			s.owner,
		);
		await new Panel(t.discord, noticeMessage, s.member).press("Reopen");
		expect(channel.name).toBe("ticket-" + s.member.id);
		expect(replies(await ownersView.press("Reopen"))).toEqual([
			"<:error:0> This ticket is open already.",
		]);
		expect(channel.name).toBe("ticket-" + s.member.id);
	});

	it("Claim on an older header: outside a ticket, with claiming off, and on a closing ticket, says why not", async () => {
		const s = await setup({ stored: { deleteAfter: 5 * 60_000 } });
		const helper = t.discord.createUser("helper");
		s.guild.addMember(helper);
		const claim = async (where: FakeChannel) => {
			// a header posted while claiming was on
			const old = t.discord.botMessageWith(where, [
				"#0#TICKET_CLOSE",
				"#1#TICKET_CLAIM",
			]);
			const click = t.discord.clickButton(old, helper, "#1#TICKET_CLAIM");
			return t.discord.redact(
				(await t.discord.waitForInteractionResponse(click)).data
					?.content,
			);
		};
		expect(await claim(s.config)).toBe(
			"<:error:0> This isn't a ticket anymore.",
		);
		const { channel } = await openTicket(s);
		expect(await claim(channel)).toBe(
			"<:error:0> Claiming tickets is off on this server.",
		);
		const claiming = await setup({
			stored: { claiming: true, deleteAfter: 5 * 60_000 },
		});
		claiming.guild.addMember(helper);
		const ticket = await openTicket(claiming);
		const start = t.discord.mark();
		t.discord.clickButton(
			ticket.header,
			claiming.owner,
			headerButton(ticket.channel, 0),
		);
		await t.discord.waitForBotMessage(ticket.channel, {
			after: start,
			matchText: /^🔒 Closed/,
		});
		await waitForBot(t.discord);
		expect(await claim(ticket.channel)).toBe(
			"<:error:0> This ticket is closing.",
		);
	});

	it("a close Discord refuses: the ticket says there was an error, and it stays open", async () => {
		t.bot.allowErrorLogs(); // the failure is reported
		const s = await setup({ stored: {} });
		const { channel, header } = await openTicket(s);
		t.discord.refuseRoutes.set(ROUTES.editChannel, 1);
		const start = t.discord.mark();
		t.discord.clickButton(header, s.owner, headerButton(channel, 0));
		const said = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(t.discord.redact(said.body.content)).toBe(
			"<:error:0> Couldn't close the ticket.",
		);
		expect(channel.name).toBe("ticket-" + s.member.id);
		await t.bot.waitForEvent({
			event: "errorReportSaved",
			guild: s.guild.id,
			source: "route:TICKET_CLOSE",
		});
	});

	it("a delete Discord refuses: the closed ticket says so", async () => {
		const s = await setup({ stored: { deleteAfter: 3000 } });
		const { channel, header } = await openTicket(s);
		t.discord.refuseRoutes.set(ROUTES.deleteChannel, 1);
		const start = t.discord.mark();
		t.discord.clickButton(header, s.owner, headerButton(channel, 0));
		const said = await t.discord.waitForBotMessage(channel, {
			after: start,
			matchText: /Couldn't delete this channel/,
		});
		expect(t.discord.redact(said.body.content)).toBe(
			"<:error:0> Couldn't delete this channel. Check that inter·punct has **Manage Channels** here.",
		);
		expect(channel.name).toBe("closing-ticket-" + s.member.id);
	});

	it("the invitation: the first reaction is copied by the bot; with others there, it isn't", async () => {
		const s = await setup({ stored: {} });
		await openTicket(s);
		const other = t.discord.createUser("other");
		s.guild.addMember(other);
		const start = t.discord.mark();
		t.discord.userReacts(s.invitation, other, "📬");
		await t.discord.waitForCall((c) => c.route === ROUTES.createChannel, {
			after: start,
		});
		await waitForBot(t.discord);
		expect(
			t.discord
				.callsSince(
					start,
					(c) =>
						c.params.message === s.invitation.id &&
						c.method !== "GET",
				)
				.map((c) => t.discord.redact(`${c.method} ${c.path}`)),
		).toMatchInlineSnapshot(`
			[
			  "DELETE /channels/<channel:rank-requests>/messages/<id>/reactions/%F0%9F%93%AC/<user:other>",
			]
		`);
	});

	/**
	 * The copies posted in the transcripts channel since `start`: text, embeds, files. Each is
	 * silent: staff would get a notification for every message written in every ticket.
	 */
	function copies(s: Setup, start: number) {
		return t.discord
			.callsSince(
				start,
				(c) =>
					c.route === ROUTES.postMessage &&
					c.params.channel === s.transcripts.id,
			)
			.map((c) => {
				expect(c.body.flags & 4096).toBe(4096);
				return c;
			})
			.map((c) =>
				t.discord.redact({
					content: c.body.content,
					...(c.body.embeds ? { embeds: c.body.embeds } : {}),
					...(c.body._files ? { files: c.body._files } : {}),
				}),
			);
	}

	/** An image the member's message has, served at dummyimage.com/<name>. */
	function picture(
		name: string,
		opts: { size?: number; flags?: number } = {},
	) {
		t.discord.external.set("dummyimage.com/" + name, {
			status: 200,
			body: "PNGDATA",
			contentType: "image/png",
		});
		return {
			id: String(Math.floor(Math.random() * 1e9)),
			filename: name,
			size: opts.size ?? 7,
			url: "https://dummyimage.com/" + name,
			proxy_url: "https://dummyimage.com/" + name,
			...(opts.flags ? { flags: opts.flags } : {}),
		};
	}

	it("transcripts copy the bot's own messages, a card as its text", async () => {
		const s = await setup({
			stored: (c) => ({ transcripts: c.transcripts.id }),
		});
		const start = t.discord.mark();
		await openTicket(s);
		await waitForBot(t.discord);
		expect(copies(s, start)).toMatchInlineSnapshot(`
			[
			  {
			    "content": "-# 🎫 <@<user:member>>'s ticket · <@<user:bot>>
			<@<user:member>>
			Please describe your request.
			-# Messages here are copied to the staff's transcripts.",
			  },
			]
		`);
	});

	it("transcripts: one copy with the text, every embed and the files; no pings", async () => {
		const s = await setup({
			stored: (c) => ({ transcripts: c.transcripts.id }),
		});
		const { channel } = await openTicket(s);
		await waitForBot(t.discord);
		const start = t.discord.mark();
		t.discord.userSends(
			channel,
			s.member,
			"see this <@" + s.owner.id + ">",
			{
				embeds: [{ title: "first" }, { title: "second" }],
				attachments: [picture("a.png"), picture("SPOILER_b.png")],
			},
		);
		const copy = await t.discord.waitForBotMessage(s.transcripts, {
			after: start,
		});
		expect(copy.body.allowed_mentions).toEqual({
			parse: [],
			users: [],
			roles: [],
		});
		expect(copies(s, start)).toMatchInlineSnapshot(`
			[
			  {
			    "content": "-# 🎫 <@<user:member>>'s ticket · <@<user:member>>
			see this <@<user:owner>>",
			    "embeds": [
			      {
			        "title": "first",
			      },
			      {
			        "title": "second",
			      },
			    ],
			    "files": [
			      {
			        "content": "PNGDATA",
			        "field": "files[0]",
			        "filename": "a.png",
			      },
			      {
			        "content": "PNGDATA",
			        "field": "files[1]",
			        "filename": "SPOILER_b.png",
			      },
			    ],
			  },
			]
		`);
	});

	it("transcripts: a file too large to upload again is named, not downloaded", async () => {
		const s = await setup({
			stored: (c) => ({ transcripts: c.transcripts.id }),
		});
		const { channel } = await openTicket(s);
		await waitForBot(t.discord);
		const start = t.discord.mark();
		t.discord.userSends(channel, s.member, "huge", {
			// Discord's size of it
			attachments: [picture("big.png", { size: 100 * 1024 * 1024 })],
		});
		const copy = await t.discord.waitForBotMessage(s.transcripts, {
			after: start,
		});
		expect(t.discord.redact(copy.body.content)).toBe(
			"-# 🎫 <@<user:member>>'s ticket · <@<user:member>>\nhuge\n-# `big.png` is too large to copy (over 10 MB).",
		);
		expect(
			t.discord.externalCalls.some((c) => c.url.includes("big.png")),
		).toBe(false);
	});

	it("transcripts: a file that can't be downloaded is named, and the text is still copied", async () => {
		const s = await setup({
			stored: (c) => ({ transcripts: c.transcripts.id }),
		});
		const { channel } = await openTicket(s);
		await waitForBot(t.discord);
		const start = t.discord.mark();
		const gone = picture("gone.png");
		t.discord.external.set("dummyimage.com/gone.png", {
			status: 404,
			body: "",
			contentType: "text/plain",
		});
		t.discord.userSends(channel, s.member, "see this", {
			attachments: [gone],
		});
		const copy = await t.discord.waitForBotMessage(s.transcripts, {
			after: start,
		});
		expect(t.discord.redact(copy.body.content)).toBe(
			"-# 🎫 <@<user:member>>'s ticket · <@<user:member>>\nsee this\n-# `gone.png` couldn't be copied.",
		);
	});

	it("transcripts: a file Discord marked as sensitive is left out, and the copy says so", async () => {
		const s = await setup({
			stored: (c) => ({ transcripts: c.transcripts.id }),
		});
		const { channel } = await openTicket(s);
		await waitForBot(t.discord);
		const start = t.discord.mark();
		t.discord.userSends(channel, s.member, "look", {
			attachments: [picture("ok.png"), picture("bad.png", { flags: 16 })],
		});
		await t.discord.waitForBotMessage(s.transcripts, { after: start });
		expect(copies(s, start)).toMatchInlineSnapshot(`
			[
			  {
			    "content": "-# 🎫 <@<user:member>>'s ticket · <@<user:member>>
			look
			-# \`bad.png\` left out: Discord marked it as sensitive.",
			    "files": [
			      {
			        "content": "PNGDATA",
			        "field": "files[0]",
			        "filename": "ok.png",
			      },
			    ],
			  },
			]
		`);
		expect(
			t.discord.externalCalls.some((c) => c.url.includes("bad.png")),
		).toBe(false);
	});

	it("transcripts: a copy Discord marks when it's sent, or later, loses that file", async () => {
		const s = await setup({
			stored: (c) => ({ transcripts: c.transcripts.id }),
		});
		const { channel } = await openTicket(s);
		await waitForBot(t.discord);
		// marked in Discord's answer to the copy
		t.discord.fileScan.set("now.png", 64);
		let start = t.discord.mark();
		t.discord.userSends(channel, s.member, "first", {
			attachments: [picture("now.png"), picture("fine.png")],
		});
		let edit = await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.editMessage &&
				c.params.channel === s.transcripts.id,
			{ after: start },
		);
		let copy = t.discord.botMessagesIn(s.transcripts).at(-1)!;
		expect(t.discord.redact(edit.body.content)).toBe(
			"-# 🎫 <@<user:member>>'s ticket · <@<user:member>>\nfirst\n-# `now.png` left out: Discord marked it as sensitive.",
		);
		expect(copy.attachments.map((a) => a.filename)).toEqual(["fine.png"]);

		// marked in a Message Update after
		start = t.discord.mark();
		t.discord.userSends(channel, s.member, "second", {
			attachments: [picture("later.png")],
		});
		await t.discord.waitForBotMessage(s.transcripts, { after: start });
		copy = t.discord.botMessagesIn(s.transcripts).at(-1)!;
		t.discord.rescan(copy, "later.png", 128);
		edit = await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.editMessage &&
				c.params.channel === s.transcripts.id,
			{ after: start },
		);
		expect(t.discord.redact(edit.body.content)).toBe(
			"-# 🎫 <@<user:member>>'s ticket · <@<user:member>>\nsecond\n-# `later.png` left out: Discord marked it as sensitive.",
		);
		expect(copy.attachments).toEqual([]);
		// nothing was deleted
		expect(
			t.discord.callsSince(
				start,
				(c) => c.route === ROUTES.deleteMessage,
			),
		).toEqual([]);
	});

	it("without an invitation set, transcripts, the first message and 🗑️ still work", async () => {
		const s = await setup({
			stored: (c) => ({ transcripts: c.transcripts.id }),
		});
		// a ticket from before; the server then dropped the invitation (only possible in
		// the database: no command unsets it)
		const { channel, header } = await openTicket(s);
		const ticket: Record<string, unknown> = { ...(await stored(s)) };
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
				c.route === ROUTES.editChannel &&
				c.params.channel === channel.id,
			{ after: start },
		);
		start = t.discord.mark();
		t.discord.userReacts(header, s.owner, "🗑️");
		await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.deleteChannel &&
				c.params.channel === channel.id,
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
		const ticket: Record<string, unknown> = { ...(await stored(s)) };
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
				c.route === ROUTES.editChannel &&
				c.params.channel === channel.id,
			{ after: start },
		);
		await waitForBot(t.discord);
		expect(
			t.discord.callsSince(
				start,
				(c) =>
					c.route === ROUTES.postMessage &&
					c.params.channel === elsewhere.id,
			),
		).toEqual([]);
	});

	it("the welcome message fills in {Mention} and {Name}", async () => {
		const s = await setup({
			stored: { welcome: "Hi {Mention} ({Name})!" },
		});
		const { header } = await openTicket(s);
		expect(t.discord.redact(textOf(header))).toBe(
			"<@<user:member>>\nHi <@<user:member>> (member)!",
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
			t.discord.callsSince(
				start,
				(c) => c.route === ROUTES.createChannel,
			),
		).toHaveLength(1);
		const channel = t.discord.channelNamed(
			s.guild,
			"ticket-" + s.member.id,
		)!;
		expect([first.data.content, second.data.content]).toEqual([
			`Your ticket is open: <#${channel.id}>.`,
			`You already have a ticket open: <#${channel.id}>.`,
		]);
	});
});
