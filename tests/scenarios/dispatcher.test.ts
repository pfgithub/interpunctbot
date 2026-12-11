// The message and reaction dispatcher (src/bot/main.ts, then src/bot/framework/{text,events}.ts):
// which messages become commands, in which order the per-message hooks run, and what a
// reaction does. These pin today's behaviour before the dispatcher moves to @discordjs/core.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import {
	snowflake,
	type FakeChannel,
	type FakeUser,
} from "../harness/fake-discord";

const POST_MSG = "POST /channels/:channel_id/messages";
const GET_MSG = "GET /channels/:channel_id/messages/:message_id";
/** a bot account the config's `testing.users` lists: answered like a person */
const TESTER_ID = snowflake();

describe("dispatcher", () => {
	const t = useBot({ testingUsers: [TESTER_ID] });

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		return { guild, general, member, owner: guild.owner };
	}

	/** Every message the bot sent to `channel` after `start`, redacted. */
	function sentSince(start: number, channel: FakeChannel): string[] {
		return t.discord
			.callsSince(
				start,
				(c) =>
					c.route === POST_MSG && c.params.channel_id === channel.id,
			)
			.map((c) => t.discord.redact(c.body.content ?? ""));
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
		await new Promise((r) => setTimeout(r, 150));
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
			match: /it works!/,
		});
		await new Promise((r) => setTimeout(r, 150));
		return sentSince(start, channel).filter((m) => !/it works!/.test(m));
	}

	/** A configured ticket system (as tickets.test.ts) with one open ticket. */
	async function ticketSetup() {
		const guild = t.discord.createGuild();
		const botRole = guild.roles.find((r) => r.name === "inter·punct")!;
		const config = guild.addChannel("config");
		const requests = guild.addChannel("rank-requests");
		guild.addChannel("TICKETS", {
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
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		const invitation = t.discord.userSends(
			requests,
			guild.owner,
			"React 📬 to request a rank.",
		);
		for (const c of [
			"ip!ticket category TICKETS",
			`ip!ticket invitation https://discord.com/channels/${guild.id}/${requests.id}/${invitation.id}`,
			"ip!ticket welcome Please describe your request.",
			`ip!ticket transcripts <#${transcripts.id}>`,
		])
			expect((await run(config, guild.owner, c))[0]).toMatch(
				/<:success:<id>>/,
			);
		let start = t.discord.mark();
		t.discord.userReacts(invitation, member, "📬");
		await t.discord.waitForCall(
			(c) => c.route === "POST /guilds/:guild_id/channels",
			{ after: start },
		);
		const ticket = t.discord.channelNamed(guild, "ticket-" + member.id)!;
		// the welcome message gets 🗑️, then the invitation's emoji
		await t.discord.waitForCall(
			(c) =>
				c.route.startsWith(
					"PUT /channels/:channel_id/messages/:message_id/reactions",
				) &&
				c.params.channel_id === ticket.id &&
				c.params.emoji === "📬",
			{ after: start },
		);
		// the creator's first message activates the ticket (a staff ping); get it over with
		start = t.discord.mark();
		t.discord.userSends(ticket, member, "hello");
		await t.discord.waitForBotMessage(transcripts, { after: start });
		await new Promise((r) => setTimeout(r, 300));
		return {
			guild,
			member,
			owner: guild.owner,
			config,
			invitation,
			sub10,
			ticket,
			transcripts,
		};
	}

	describe("prefixes", () => {
		it("spaces after the prefix are skipped; the prefix alone does nothing", async () => {
			const s = setup();
			expect(await run(s.general, s.member, "ip!   test"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:success:<id>> it works! This is the default webpage for this web server.",
				]
			`);
			expect(
				await unanswered(s.general, s.member, "ip!", "ip!   "),
			).toEqual([]);
		});

		it("the mention prefix: with or without the nickname marker or a space", async () => {
			const s = setup();
			const bot = t.discord.botUser.id;
			for (const text of [
				`<@!${bot}> test`,
				`<@${bot}>test`,
				`<@${bot}>    test`,
			])
				expect(await run(s.general, s.member, text)).toEqual([
					"<@<user:member>>, <:success:<id>> it works! This is the default webpage for this web server.",
				]);
			// a mention somewhere else in the message isn't a prefix
			expect(
				await unanswered(s.general, s.member, `hi <@${bot}> test`),
			).toEqual([]);
		});

		it("a custom prefix: matched case-insensitively, the mention keeps working", async () => {
			const s = setup();
			await run(s.general, s.owner, "ip!set prefix q!");
			const works = [
				"<@<user:member>>, <:success:<id>> it works! This is the default webpage for this web server.",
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

		it("KNOWN BUG: a custom prefix with capitals never matches", async () => {
			const s = setup();
			await run(s.general, s.owner, "ip!set prefix Q!");
			// the message is lowercased before the comparison, the prefix isn't
			expect(
				await unanswered(s.general, s.member, "q!test", "Q!test"),
			).toEqual([]);
			expect(
				await run(
					s.general,
					s.member,
					`<@${t.discord.botUser.id}> test`,
				),
			).toEqual([
				"<@<user:member>>, <:success:<id>> it works! This is the default webpage for this web server.",
			]);
		});

		it("a command reply shows the guild's prefix right away", async () => {
			const s = setup();
			await run(s.general, s.owner, "ip!set prefix $");
			expect(await run(s.general, s.member, "$notacommand"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> Command \`$notacommand\` not found. Type \`$help\` for a list of commands.",
				]
			`);
		});

		it("the unknown-command reply follows showunknowncommand and ignores showerrors", async () => {
			const guild = t.discord.createGuild();
			const general = guild.addChannel("general");
			const managers = guild.addRole("managers");
			const member = t.discord.makeUser("member");
			const manager = t.discord.makeUser("manager");
			guild.addMember(member);
			guild.addMember(manager, [managers]);
			t.discord.deliverGuild(guild);
			const owner = guild.owner;
			const notFound = (who: string) => [
				`<@<user:${who}>>, <:error:<id>> Command \`ip!notacommand\` not found. Type \`ip!help\` for a list of commands.`,
			];

			// errors hidden: the unknown-command reply still shows, to everyone
			await run(general, owner, "ip!set showerrors never");
			expect(await run(general, member, "ip!notacommand")).toEqual(
				notFound("member"),
			);

			// admins: Manage Server or the manage-bot role see it, others don't
			await run(general, owner, "ip!set showerrors always");
			await run(
				general,
				owner,
				`ip!set managebotrole <@&${managers.id}>`,
			);
			await run(general, owner, "ip!set showunknowncommand admins");
			expect(await unanswered(general, member, "ip!notacommand")).toEqual(
				[],
			);
			expect(await run(general, owner, "ip!notacommand")).toEqual(
				notFound("owner"),
			);
			expect(await run(general, manager, "ip!notacommand")).toEqual(
				notFound("manager"),
			);

			// never: no one sees it, a help page by its words still answers
			await run(general, owner, "ip!set showunknowncommand never");
			expect(await unanswered(general, owner, "ip!notacommand")).toEqual(
				[],
			);
			const page = await run(general, member, "ip!channels");
			expect(page.join("\n")).toContain(
				"**Full Help**: <https://interpunct.info/help/channels?syntax=text>",
			);
		});
	});

	describe("DMs", () => {
		it("need no prefix: every message is a command, ip! and the mention work too", async () => {
			const s = setup();
			const dm = t.discord.dmChannelFor(s.member);
			const works = [
				"<@<user:member>>, <:success:<id>> it works! This is the default webpage for this web server.",
			];
			expect(await run(dm, s.member, "test")).toEqual(works);
			expect(await run(dm, s.member, "ip!test")).toEqual(works);
			expect(
				await run(dm, s.member, `<@${t.discord.botUser.id}> test`),
			).toEqual(works);
			expect(await run(dm, s.member, "hello there"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> Command \`hello the​re\` not found. Type \`help\` for a list of commands.",
				]
			`);
		});
	});

	describe("matching", () => {
		it("the longest command name wins", async () => {
			const s = setup();
			// `settings`, `settings events` and `settings events welcome` are all commands
			expect(await run(s.general, s.owner, "ip!settings"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> \`settings\` has been renamed to \`help\` as part of Interpunct Bot 3.0. See \`help\` for more information. Join the support server in \`about\` if you have any issues.",
				]
			`);
			expect(await run(s.general, s.owner, "ip!settings events"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> \`settings events\` has been renamed to \`messages\` as part of Interpunct Bot 3.0. See \`help\` for more information. Join the support server in \`about\` if you have any issues.",
				]
			`);
			expect(await run(s.general, s.owner, "ip!settings events welcome"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>, <:error:<id>> Usage: \`ip!messages set welcome <channel> <message>\`
					I need a channel here. Type # and pick the channel, or use its ID.

					More info\\: - Channels: \`ip!help /arg/channel\` — Give a channel by mentioning it or by its ID.
					> Command Help: <https://interpunct.info/help/messages/set-welcome>
					> Error Details: <https://interpunct.info/arg/channel/not-found>",
					]
				`);
		});

		it("a name must end at a space or the end of the message", async () => {
			const s = setup();
			expect(await run(s.general, s.member, "ip!testing"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> Command \`ip!testing\` not found. Type \`ip!help\` for a list of commands.",
				]
			`);
		});

		it("KNOWN BUG: a longer name that doesn't end at a space hides the shorter command", async () => {
			const s = setup();
			// `warn eventually` matches first and fails the word check, so `warn`
			// (which takes no arguments either way) is never tried: unknown command
			expect(await run(s.general, s.member, "ip!warn eventuallyx"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> Command \`ip!warn eventuallyx\` not found. Type \`ip!help\` for a list of commands.",
				]
			`);
		});

		it("unknown commands starting with something other than a letter get no reply", async () => {
			const s = setup();
			expect(
				await unanswered(s.general, s.member, "ip!$10", "ip!:)"),
			).toEqual([]);
		});
	});

	describe("ignored messages", () => {
		it("bots and webhooks are ignored, unless the config lists them as testers", async () => {
			const s = setup();
			const otherBot = t.discord.makeUser("otherbot", { bot: true });
			s.guild.addMember(otherBot);
			const tester: FakeUser = {
				...t.discord.makeUser("tester", { bot: true }),
				id: TESTER_ID,
			};
			s.guild.addMember(tester);
			const start = t.discord.mark();
			t.discord.userSends(s.general, otherBot, "ip!test");
			t.discord.webhookSends(s.general, "hook", "ip!test");
			t.discord.userSends(s.general, tester, "ip!test");
			await t.discord.waitForBotMessage(s.general, { after: start });
			await new Promise((r) => setTimeout(r, 200));
			expect(sentSince(start, s.general)).toMatchInlineSnapshot(`
				[
				  "<@<id>>, <:success:<id>> it works! This is the default webpage for this web server.",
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
				.callsSince(start, (c) => c.route === POST_MSG)
				.map((c) =>
					c.params.channel_id === s.ticket.id
						? "ticket"
						: c.params.channel_id === s.transcripts.id
							? "transcripts"
							: c.params.channel_id!,
				);
		}

		it("ticket transcripts run before pinbottom, both before the command", async () => {
			const s = await ticketSetup();
			t.discord.allowPings(); // the pinned text is the owner's to choose
			expect(
				(
					await run(
						s.ticket,
						s.owner,
						`ip!pinbottom <#${s.ticket.id}> pinned text`,
					)
				).at(-1),
			).toMatch(/<:success:<id>>/);
			await new Promise((r) => setTimeout(r, 5500)); // pinbottom waits 5 s between sends

			const start = t.discord.mark();
			t.discord.userSends(s.ticket, s.member, "ip!test");
			await t.discord.waitForBotMessage(s.ticket, {
				after: start,
				match: /it works!/,
			});
			await new Promise((r) => setTimeout(r, 300));
			const posts = postsSince(start, s);
			// the member's message is copied first, then the pinned message is sent again,
			// then the command answers
			expect(posts[0]).toBe("transcripts");
			expect(
				t.discord
					.callsSince(
						start,
						(c) =>
							c.route === POST_MSG &&
							c.params.channel_id === s.ticket.id,
					)
					.map((c) =>
						/it works!/.test(c.body.content)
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
			await run(
				s.ticket,
				s.owner,
				`ip!pinbottom <#${s.ticket.id}> pinned text`,
			);
			await new Promise((r) => setTimeout(r, 5500));

			const start = t.discord.mark();
			t.discord.webhookSends(s.ticket, "hook", "from a webhook");
			await t.discord.waitForBotMessage(s.transcripts, { after: start });
			await new Promise((r) => setTimeout(r, 300));
			expect(postsSince(start, s)).toEqual(["transcripts"]);
		});
	});

	describe("reactions", () => {
		/** The message GETs the bot made after `start`. */
		function messageFetches(start: number): number {
			return t.discord.callsSince(start, (c) => c.route === GET_MSG)
				.length;
		}

		/** Reacts, then waits until the bot has answered a marker command after it. */
		async function react(
			channel: FakeChannel,
			msgAuthor: FakeUser,
			reactor: FakeUser,
			emoji: string,
		): Promise<number> {
			const target = t.discord.userSends(channel, msgAuthor, "a message");
			await new Promise((r) => setTimeout(r, 100));
			const start = t.discord.mark();
			t.discord.userReacts(target, reactor, emoji);
			await new Promise((r) => setTimeout(r, 300));
			return start;
		}

		it("a reaction on a message is handled without fetching the message", async () => {
			const s = setup();
			const start = await react(s.general, s.member, s.owner, "👍");
			expect(messageFetches(start)).toBe(0);
			expect(
				t.discord.callsSince(start, (c) => c.method !== "GET"),
			).toEqual([]);
		});

		it("reactions by bots are ignored without a fetch", async () => {
			const s = setup();
			const otherBot = t.discord.makeUser("otherbot", { bot: true });
			s.guild.addMember(otherBot);
			const start = await react(s.general, s.member, otherBot, "👍");
			expect(messageFetches(start)).toBe(0);
		});

		it("tickets come before quickrank: a rank emoji on the invitation opens a ticket", async () => {
			const s = await ticketSetup();
			const emoji = t.discord.addEmoji(s.guild, "sub10");
			expect(
				await run(
					s.config,
					s.owner,
					`ip!quickrank add reaction <:sub10:${emoji.id}> <@&${s.sub10.id}>`,
				),
			).toEqual(["<@<user:owner>>, <:success:<id>> Done!"]);
			const start = t.discord.mark();
			t.discord.userReacts(s.invitation, s.owner, emoji);
			await t.discord.waitForCall(
				(c) => c.route === "POST /guilds/:guild_id/channels",
				{ after: start },
			);
			await new Promise((r) => setTimeout(r, 500));
			// quickrank would have added ✅ to the invitation for the ranker to confirm
			expect(
				t.discord
					.callsSince(
						start,
						(c) =>
							c.route.startsWith(
								"PUT /channels/:channel_id/messages/:message_id/reactions",
							) && c.params.message_id === s.invitation.id,
					)
					.map((c) => c.params.emoji),
			).toEqual([`sub10:${emoji.id}`]); // the ticket's: copying the first reaction
		});

		it("a reaction in a DM does nothing", async () => {
			const s = setup();
			const dm = t.discord.dmChannelFor(s.member);
			const start = await react(dm, s.member, s.member, "👍");
			expect(messageFetches(start)).toBe(0);
			expect(
				t.discord.callsSince(start, (c) => c.method !== "GET"),
			).toEqual([]);
		});
	});
});
