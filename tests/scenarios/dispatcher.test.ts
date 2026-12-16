// The message and reaction dispatcher (src/bot/dispatcher.ts, with src/bot/framework/{text,events}.ts):
// which messages become commands, in which order the per-message hooks run, and what a
// reaction does.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { quickrankSettings } from "../harness/features/quickrank";
import {
	Perm,
	snowflake,
	type FakeChannel,
	type FakeGuild,
	type FakeUser,
} from "../../sim/fake-discord";
import { FlowSession } from "../../sim/flow/runner";
import type { Step } from "../../sim/flow/format";
import { allComponents, type Component } from "../../sim/flow/view";
import { sleep } from "../../src/lib/sleep";
import { ROUTES } from "../harness/route-names";

/** a bot account the config's `testing.users` lists: answered like a person */
const TESTER_ID = snowflake();

describe("dispatcher", () => {
	// timers 5× faster: pinbottom's 5 s window between copies is 1 s
	const t = useBot({ testingUsers: [TESTER_ID], timerScale: 5 });

	/**
	 * Stores settings the server already has (columns of its `guilds` row) before it's
	 * delivered: the bot caches them after the first read.
	 */
	async function settingsRow(
		guild: FakeGuild,
		columns: Record<string, string>,
	) {
		columns = { prefix: "ip!", ...columns };
		const names = Object.keys(columns);
		await t.bot.query(
			`insert into guilds (id, ${names.join(", ")}) values (?, ${names.map(() => "?").join(", ")})`,
			[guild.id, ...Object.values(columns)],
		);
	}

	async function setup(columns: Record<string, string> = {}) {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = t.discord.createUser("member");
		guild.addMember(member);
		if (Object.keys(columns).length) await settingsRow(guild, columns);
		t.discord.deliverGuild(guild);
		return { guild, general, member, owner: guild.owner };
	}

	/** Plays `steps` (each must succeed) in a guild built by the test, as `users`. */
	async function play(
		guild: FakeGuild,
		users: Record<string, FakeUser>,
		...steps: Step[]
	) {
		const session = new FlowSession(t.discord);
		session.guild = guild;
		for (const [name, user] of Object.entries(users))
			session.users.set(name, user);
		t.discord.storeInteractionReplies = true;
		try {
			for (const step of steps) {
				const r = await session.run(step);
				expect(r.ok && !r.timedOut, `${r.text}: ${r.error}`).toBe(true);
			}
		} finally {
			t.discord.storeInteractionReplies = false;
		}
	}

	/** Every message the bot sent to `channel` after `start`, redacted. */
	function sentSince(start: number, channel: FakeChannel): string[] {
		return t.discord
			.callsSince(
				start,
				(c) =>
					c.route === ROUTES.postMessage &&
					c.params.channel === channel.id,
			)
			.map((c) => t.discord.redact(c.body.content ?? panelText(c.body)));
	}

	/** A Components v2 message (a panel): its first line of text, marked as a panel. */
	function panelText(body: { components?: unknown[] }): string {
		const texts = allComponents((body.components ?? []) as Component[])
			.filter((c) => c.type === 10 && c.content)
			.map((c) => c.content!);
		return texts.length ? `[panel] ${texts.join("\n").split("\n")[0]}` : "";
	}

	/** Sends `text`, waits for the first reply and a little more, returns every reply. */
	async function run(
		channel: FakeChannel,
		user: FakeUser,
		text: string,
	): Promise<string[]> {
		const start = t.discord.mark();
		t.discord.userSends(channel, user, text);
		await t.discord.waitForBotMessage(channel, { after: start });
		await t.discord.barrier(channel);
		return sentSince(start, channel);
	}

	/**
	 * Sends each of `texts`, then `@bot test` as a marker the bot does answer, and returns
	 * the bot's messages before the marker's reply.
	 */
	async function unanswered(
		channel: FakeChannel,
		user: FakeUser,
		...texts: string[]
	): Promise<string[]> {
		const start = t.discord.mark();
		for (const text of texts) t.discord.userSends(channel, user, text);
		t.discord.userSends(channel, user, `<@${t.discord.botUser.id}> test`);
		await t.discord.waitForBotMessage(channel, {
			after: start,
			match: /online and can reply/,
		});
		await t.discord.barrier(channel);
		return sentSince(start, channel).filter(
			(m) => !/online and can reply/.test(m),
		);
	}

	/**
	 * A configured ticket system (as ticket-panel.test.ts: category, invitation, welcome message,
	 * transcripts, stored as /ticket stores them) with one open ticket. With `rankEmoji`,
	 * quickrank gives SUB-10 for that emoji (stored as /quickrank stores it).
	 */
	async function ticketSetup(opts: { rankEmoji?: boolean } = {}) {
		const guild = t.discord.createGuild();
		const botRole = guild.botRole;
		const config = guild.addChannel("config");
		const requests = guild.addChannel("rank-requests");
		const category = guild.addChannel("TICKETS", {
			type: 4,
			overwrites: [
				{ id: guild.id, type: 0, allow: 0n, deny: 1024n },
				{ id: botRole.id, type: 0, allow: 1024n, deny: 0n },
			],
		});
		const transcripts = guild.addChannel("transcripts");
		// for quickrank: a role below the bot's
		const sub10 = guild.addRole("SUB-10");
		botRole.position = 100;
		const member = t.discord.createUser("member");
		guild.addMember(member);
		const invitation = t.discord.existingMessage(
			requests,
			guild.owner,
			"React 📬 to request a rank.",
		);
		const emoji = opts.rankEmoji
			? t.discord.addEmoji(guild, "sub10")
			: undefined;
		await settingsRow(guild, {
			ticket: JSON.stringify({
				category: category.id,
				invitation: {
					channel: requests.id,
					message: invitation.id,
				},
				welcome: "Please describe your request.",
				transcripts: transcripts.id,
				dmOnClose: true,
			}),
			...(emoji
				? {
						quickrank: JSON.stringify(
							quickrankSettings({ emojis: [[emoji, sub10]] }),
						),
					}
				: {}),
		});
		t.discord.deliverGuild(guild);
		let start = t.discord.mark();
		t.discord.userReacts(invitation, member, "📬");
		await t.discord.waitForCall(
			(c) => c.route === "POST /guilds/:guild/channels",
			{ after: start },
		);
		const ticket = t.discord.channelNamed(guild, "ticket-" + member.id)!;
		// the welcome message gets 🗑️, then the invitation's emoji
		await t.discord.waitForCall(
			(c) =>
				c.route.startsWith(
					"PUT /channels/:channel/messages/:message/reactions",
				) &&
				c.params.channel === ticket.id &&
				c.params.emoji === "📬",
			{ after: start },
		);
		// the creator's first message activates the ticket (a staff ping); get it over with
		start = t.discord.mark();
		t.discord.userSends(ticket, member, "hello");
		await t.discord.waitForBotMessage(transcripts, { after: start });
		await t.discord.barrier(ticket);
		return {
			guild,
			member,
			owner: guild.owner,
			config,
			invitation,
			sub10,
			emoji,
			ticket,
			transcripts,
		};
	}

	describe("prefixes", () => {
		it("spaces after the prefix are skipped; the prefix alone does nothing", async () => {
			const s = await setup();
			expect(await run(s.general, s.member, "ip!   test"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, <:success:0> I'm online and can reply.",
					]
				`);
			expect(
				await unanswered(s.general, s.member, "ip!", "ip!   "),
			).toEqual([]);
		});

		it("the mention prefix: with or without the nickname marker or a space", async () => {
			const s = await setup();
			const bot = t.discord.botUser.id;
			for (const text of [
				`<@!${bot}> test`,
				`<@${bot}>test`,
				`<@${bot}>    test`,
			])
				expect(await run(s.general, s.member, text)).toEqual([
					"<@<user:member>>, <:success:0> I'm online and can reply.",
				]);
			// a mention somewhere else in the message isn't a prefix
			expect(
				await unanswered(s.general, s.member, `hi <@${bot}> test`),
			).toEqual([]);
		});

		it("a custom prefix: matched case-insensitively, the mention keeps working", async () => {
			const s = await setup({ prefix: "q!" });
			const works = [
				"<@<user:member>>, <:success:0> I'm online and can reply.",
			];
			expect(await run(s.general, s.member, "Q!test")).toEqual(works);
			expect(await run(s.general, s.member, "q!TEST")).toEqual(works);
			expect(
				await run(
					s.general,
					s.member,
					`<@${t.discord.botUser.id}> test`,
				),
			).toEqual(works);
		});

		it("a custom prefix with capitals matches in any case", async () => {
			const s = await setup({ prefix: "Q!" });
			const works = [
				"<@<user:member>>, <:success:0> I'm online and can reply.",
			];
			expect(await run(s.general, s.member, "Q!test")).toEqual(works);
			expect(await run(s.general, s.member, "q!test")).toEqual(works);
		});

		it("a command reply shows the guild's prefix right away", async () => {
			const s = await setup();
			// the prefix is changed in /settings, General
			await play(
				s.guild,
				{ owner: s.owner },
				{ as: "owner", in: "general", slash: "settings" },
				{ click: 9, on: { contains: "inter·punct settings" } },
				{
					click: "Change",
					on: { contains: "Who can change settings" },
				},
				{ submit: { "Prefix for text commands": "$" } },
			);
			expect(await run(s.general, s.member, "$notacommand"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, <:error:0> I don't know the command \`$notacommand\`. To see the commands, use </help:<id>>.",
					]
				`);
		});

		it("the unknown-command reply follows who sees unknown commands and ignores who sees errors", async () => {
			/** A server with these settings, and a member and someone with Manage Server. */
			async function server(columns: Record<string, string>) {
				const guild = t.discord.createGuild();
				const general = guild.addChannel("general");
				const member = t.discord.createUser("member");
				const manager = t.discord.createUser("manager");
				guild.addMember(member);
				guild.addMember(manager, [
					guild.addRole("managers", Perm.ManageGuild),
				]);
				await settingsRow(guild, columns);
				t.discord.deliverGuild(guild);
				return { general, member, manager, owner: guild.owner };
			}
			const notFound = (who: string) => [
				`<@<user:${who}>>, <:error:0> I don't know the command \`ip!notacommand\`. To see the commands, use </help:<id>>.`,
			];

			// errors hidden: the unknown-command reply still shows, to everyone
			const hidden = await server({ command_errors: "never" });
			expect(
				await run(hidden.general, hidden.member, "ip!notacommand"),
			).toEqual(notFound("member"));

			// admins: those with Manage Server see it, others don't
			const admins = await server({
				command_errors: "always",
				unknown_commands: "admins",
			});
			expect(
				await unanswered(
					admins.general,
					admins.member,
					"ip!notacommand",
				),
			).toEqual([]);
			expect(
				await run(admins.general, admins.owner, "ip!notacommand"),
			).toEqual(notFound("owner"));
			expect(
				await run(admins.general, admins.manager, "ip!notacommand"),
			).toEqual(notFound("manager"));

			// never: no one sees it, a help page by its words still answers
			const never = await server({ unknown_commands: "never" });
			expect(
				await unanswered(never.general, never.owner, "ip!notacommand"),
			).toEqual([]);
			const page = await run(never.general, never.member, "ip!channels");
			expect(page.join("\n")).toContain(
				"**Full Help**: <https://interpunct.info/help/channels?syntax=text>",
			);
		});
	});

	describe("a help page by its words", () => {
		it("`ip!customcommands` (a docs page, not a command) shows the help page", async () => {
			const s = await setup();
			expect(
				await run(s.general, s.member, "ip!customcommands"),
			).toMatchSnapshot();
		});
	});

	describe("DMs", () => {
		it("the unknown-command reply names help by its slash mention, and in DMs shows the default prefix", async () => {
			const s = await setup();
			const dm = t.discord.dmChannelFor(s.member);
			expect(await run(dm, s.member, "hello there")).toEqual([
				"<@<user:member>>, <:error:0> I don't know the command `ip!hello`. To see the commands, use </help:<id>>.",
			]);
			expect(await run(s.general, s.member, "ip!hello")).toEqual([
				"<@<user:member>>, <:error:0> I don't know the command `ip!hello`. To see the commands, use </help:<id>>.",
			]);
		});

		it("need no prefix: every message is a command, ip! and the mention work too", async () => {
			const s = await setup();
			const dm = t.discord.dmChannelFor(s.member);
			const works = [
				"<@<user:member>>, <:success:0> I'm online and can reply.",
			];
			expect(await run(dm, s.member, "test")).toEqual(works);
			expect(await run(dm, s.member, "ip!test")).toEqual(works);
			expect(
				await run(dm, s.member, `<@${t.discord.botUser.id}> test`),
			).toEqual(works);
			expect(await run(dm, s.member, "hello there"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, <:error:0> I don't know the command \`ip!hello\`. To see the commands, use </help:<id>>.",
					]
				`);
		});
	});

	describe("matching", () => {
		it("the longest command name wins", async () => {
			const s = await setup();
			// `settings`, `settings events` and `settings events welcome` are all commands
			expect(await run(s.general, s.owner, "ip!settings"))
				.toMatchInlineSnapshot(`
					[
					  "[panel] <@<user:owner>>, ## inter·punct settings",
					]
				`);
			expect(await run(s.general, s.owner, "ip!settings events"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>, <:error:0> \`ip!settings events\` has been renamed to \`ip!messages\` as part of Interpunct Bot 3.0. See </help:<id>> for more information. Join the support server in \`ip!about\` if you have any issues.",
					]
				`);
			expect(await run(s.general, s.owner, "ip!settings events welcome"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>, \`ip!settings events welcome\` has a new home. The welcome and goodbye messages are set up in one place now: </msgs setup:<id>>, then **Edit** on the message.",
					]
				`);
		});

		it("a name must end at a space or the end of the message", async () => {
			const s = await setup();
			expect(await run(s.general, s.member, "ip!testing"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, <:error:0> I don't know the command \`ip!testing\`. To see the commands, use </help:<id>>.",
					]
				`);
		});

		it("a longer name that doesn't end at a space falls back to the shorter command", async () => {
			const s = await setup();
			// `warn eventually` doesn't end at a space, so `warn` runs with `eventuallyx`
			// (and, taking no arguments, answers with its usage)
			expect(await run(s.general, s.member, "ip!warn eventuallyx"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, <:error:0> There's more after the last option than I can use.
					Usage: \`ip!warn\`",
					]
				`);
		});

		it("unknown commands starting with something other than a letter get no reply", async () => {
			const s = await setup();
			expect(
				await unanswered(s.general, s.member, "ip!$10", "ip!:)"),
			).toEqual([]);
		});
	});

	describe("ignored messages", () => {
		it("bots and webhooks are ignored, unless the config lists them as testers", async () => {
			const s = await setup();
			const otherBot = t.discord.createUser("otherbot", { bot: true });
			s.guild.addMember(otherBot);
			const tester: FakeUser = {
				...t.discord.createUser("tester", { bot: true }),
				id: TESTER_ID,
			};
			s.guild.addMember(tester);
			const start = t.discord.mark();
			t.discord.userSends(s.general, otherBot, "ip!test");
			t.discord.webhookSends(s.general, "hook", "ip!test");
			t.discord.userSends(s.general, tester, "ip!test");
			await t.discord.waitForBotMessage(s.general, { after: start });
			await t.discord.barrier(s.general);
			expect(sentSince(start, s.general)).toMatchInlineSnapshot(`
				[
				  "<@<id>>, <:success:0> I'm online and can reply.",
				]
			`);
		});
	});

	describe("per-message hooks", () => {
		/** The channels the bot posted in after `start`, in order. */
		function postsSince(
			start: number,
			s: { ticket: FakeChannel; transcripts: FakeChannel },
		): string[] {
			return t.discord
				.callsSince(start, (c) => c.route === ROUTES.postMessage)
				.map((c) =>
					c.params.channel === s.ticket.id
						? "ticket"
						: c.params.channel === s.transcripts.id
							? "transcripts"
							: c.params.channel!,
				);
		}

		/** The owner keeps `text` at the bottom of the ticket (the pinbottom panel). */
		async function keepAtBottom(
			s: Awaited<ReturnType<typeof ticketSetup>>,
			text: string,
		) {
			await play(
				s.guild,
				{ owner: s.owner },
				{ as: "owner", in: s.config.name, slash: "msgs pinbottom" },
				{ click: "Keep a message at the bottom" },
				{ submit: { Channel: [s.ticket.name], Message: text } },
			);
		}

		it("ticket transcripts run before pinbottom, both before the command", async () => {
			const s = await ticketSetup();
			t.discord.allowPings(); // the pinned text is the owner's to choose
			await keepAtBottom(s, "pinned text");
			await sleep(1200); // past pinbottom's 5 s window (1 s at this timerScale)

			const start = t.discord.mark();
			t.discord.userSends(s.ticket, s.member, "ip!test");
			await t.discord.waitForBotMessage(s.ticket, {
				after: start,
				match: /online and can reply/,
			});
			await t.discord.barrier(s.ticket);
			const posts = postsSince(start, s);
			// the member's message is copied first, then the pinned message is sent again,
			// then the command answers
			expect(posts[0]).toBe("transcripts");
			expect(
				t.discord
					.callsSince(
						start,
						(c) =>
							c.route === ROUTES.postMessage &&
							c.params.channel === s.ticket.id,
					)
					.map((c) =>
						/online and can reply/.test(c.body.content)
							? "reply"
							: c.body.content,
					),
			).toEqual(["pinned text", "reply"]);
			// and the bot's two messages are copied too (in either order with the reply)
			expect(posts.filter((p) => p === "transcripts")).toHaveLength(3);
		});

		it("messages from bots are copied to transcripts but don't move the pinned message", async () => {
			const s = await ticketSetup();
			t.discord.allowPings();
			await keepAtBottom(s, "pinned text");
			await sleep(1200); // past pinbottom's window

			const start = t.discord.mark();
			t.discord.webhookSends(s.ticket, "hook", "from a webhook");
			await t.discord.waitForBotMessage(s.transcripts, { after: start });
			await t.discord.barrier(s.ticket);
			expect(postsSince(start, s)).toEqual(["transcripts"]);
		});
	});

	describe("reactions", () => {
		/** The message GETs the bot made after `start`. */
		function messageFetches(start: number): number {
			return t.discord.callsSince(
				start,
				(c) => c.route === ROUTES.getMessage,
			).length;
		}

		/** Reacts, then gives the bot 300 ms to act on it. */
		async function react(
			channel: FakeChannel,
			msgAuthor: FakeUser,
			reactor: FakeUser,
			emoji: string,
		): Promise<number> {
			const target = t.discord.userSends(channel, msgAuthor, "a message");
			await t.discord.barrier(channel);
			const start = t.discord.mark();
			t.discord.userReacts(target, reactor, emoji);
			// the bot has done what it would with the reaction (the tests assert it does
			// nothing)
			await t.discord.eventsHandled();
			return start;
		}

		it("a reaction on a message is handled without fetching the message", async () => {
			const s = await setup();
			const start = await react(s.general, s.member, s.owner, "👍");
			expect(messageFetches(start)).toBe(0);
			expect(
				t.discord.callsSince(start, (c) => c.method !== "GET"),
			).toEqual([]);
		});

		it("reactions by bots are ignored without a fetch", async () => {
			const s = await setup();
			const otherBot = t.discord.createUser("otherbot", { bot: true });
			s.guild.addMember(otherBot);
			const start = await react(s.general, s.member, otherBot, "👍");
			expect(messageFetches(start)).toBe(0);
		});

		it("tickets come before quickrank: a rank emoji on the invitation opens a ticket", async () => {
			const s = await ticketSetup({ rankEmoji: true });
			const emoji = s.emoji!;
			const start = t.discord.mark();
			t.discord.userReacts(s.invitation, s.owner, emoji);
			await t.discord.waitForCall(
				(c) => c.route === "POST /guilds/:guild/channels",
				{ after: start },
			);
			// the reaction's hooks have finished: quickrank's, which must not have acted
			await t.discord.eventsHandled();
			// quickrank would have added ✅ to the invitation for the ranker to confirm
			expect(
				t.discord
					.callsSince(
						start,
						(c) =>
							c.route.startsWith(
								"PUT /channels/:channel/messages/:message/reactions",
							) && c.params.message === s.invitation.id,
					)
					.map((c) => c.params.emoji),
			).toEqual([`sub10:${emoji.id}`]); // the ticket's: copying the first reaction
		});

		it("a reaction in a DM does nothing", async () => {
			const s = await setup();
			const dm = t.discord.dmChannelFor(s.member);
			const start = await react(dm, s.member, s.member, "👍");
			expect(messageFetches(start)).toBe(0);
			expect(
				t.discord.callsSince(start, (c) => c.method !== "GET"),
			).toEqual([]);
		});
	});
});
