// pinbottom: a message the bot keeps at the bottom of a channel by posting it again after
// new messages (text `ip!pinbottom`, slash `/msgs pinbottom`). The basics (re-send, delete
// the previous copy, the 5 s throttle, mention stripping, the permission) are in
// channels.test.ts and security.test.ts; this file has the rest.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { Perm, type FakeChannel, type FakeUser } from "../harness/fake-discord";

const POST_MSG = "POST /channels/:channel_id/messages";
const DELETE_MSG = "DELETE /channels/:channel_id/messages/:message_id";

describe("pinbottom", () => {
	const t = useBot();

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const other = guild.addChannel("other");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		return { guild, general, other, member, owner: guild.owner };
	}
	type S = ReturnType<typeof setup>;

	/** Run a text command in #general; everything the bot posted there. */
	async function run(s: S, cmd: string, user: FakeUser = s.owner) {
		const start = t.discord.mark();
		t.discord.userSends(s.general, user, cmd);
		await t.discord.waitForBotMessage(s.general, {
			after: start,
			match: /^(?!<@\d+>, <:warning:)/,
		});
		await new Promise((r) => setTimeout(r, 150));
		return t.discord
			.callsSince(
				start,
				(c) =>
					c.route === POST_MSG &&
					c.params.channel_id === s.general.id,
			)
			.map((c) => t.discord.redact(c.body.content));
	}

	/** Someone chats in `channel`; what the bot posts and deletes there within `wait` ms. */
	async function chat(s: S, channel: FakeChannel, wait = 400) {
		const start = t.discord.mark();
		t.discord.userSends(channel, s.member, "chat");
		await new Promise((r) => setTimeout(r, wait));
		return botActivity(start, channel);
	}
	function botActivity(start: number, channel: FakeChannel) {
		return t.discord
			.callsSince(
				start,
				(c) =>
					(c.route === POST_MSG || c.route === DELETE_MSG) &&
					c.params.channel_id === channel.id,
			)
			.map((c) =>
				c.route === POST_MSG ? "post: " + c.body.content : "delete",
			);
	}

	it("warns about removed mentions before checking the channel", async () => {
		const s = setup();
		const mod = t.discord.makeUser("mod");
		s.guild.everyone.permissions &= ~Perm.MentionEveryone;
		s.guild.addMember(mod, [s.guild.addRole("mod", Perm.ManageGuild)]);
		const locked = s.guild.addChannel("locked", {
			overwrites: [
				{
					id: t.discord.botUser.id,
					type: 1,
					allow: 0n,
					deny: Perm.SendMessages,
				},
			],
		});
		expect(await run(s, `ip!pinbottom <#${locked.id}> @here rules`, mod))
			.toMatchInlineSnapshot(`
			[
			  "<@<user:mod>>, <:warning:<id>> To include mentions in the pinned message, you must have permission to MENTION_EVERYONE.",
			  "<@<user:mod>>, <:error:<id>> I do not have permissions to send messages in <#<channel:locked>>.",
			]
		`);
		expect(await run(s, `ip!pinbottom <#${s.other.id}> @here rules`, mod))
			.toMatchInlineSnapshot(`
			[
			  "<@<user:mod>>, <:warning:<id>> To include mentions in the pinned message, you must have permission to MENTION_EVERYONE.",
			  "<@<user:mod>>, <:success:<id>> Success!",
			]
		`);
	});

	it("a channel that isn't a text channel is refused", async () => {
		const s = setup();
		const voice = s.guild.addChannel("voice", { type: 2 });
		expect(await run(s, `ip!pinbottom <#${voice.id}> rules`))
			.toMatchInlineSnapshot(`
			[
			  "<@<user:owner>>, <:error:<id>> Cannot send messages in a 2 channel. Please select a text channel.",
			]
		`);
	});

	it("setting it again: the next message posts the new text in place of the old copy", async () => {
		const s = setup();
		await run(s, `ip!pinbottom <#${s.other.id}> first`);
		expect(await chat(s, s.other)).toEqual(["post: first"]);
		const start = t.discord.mark();
		expect(await run(s, `ip!pinbottom <#${s.other.id}> second`))
			.toMatchInlineSnapshot(`
			[
			  "<@<user:owner>>, <:success:<id>> Success!",
			]
		`);
		// nothing is posted until the next message, which needn't wait 5 s
		expect(botActivity(start, s.other)).toEqual([]);
		expect(await chat(s, s.other)).toMatchInlineSnapshot(`
			[
			  "post: second",
			  "delete",
			]
		`);
		expect(t.discord.botMessagesIn(s.other).map((m) => m.content))
			.toMatchInlineSnapshot(`
			[
			  "second",
			]
		`);
	});

	it("no message stops it; the last copy stays", async () => {
		const s = setup();
		await run(s, `ip!pinbottom <#${s.other.id}> rules`);
		expect(await chat(s, s.other)).toEqual(["post: rules"]);
		const start = t.discord.mark();
		expect(await run(s, `ip!pinbottom <#${s.other.id}>`))
			.toMatchInlineSnapshot(`
			[
			  "<@<user:owner>>, <:success:<id>> Success!",
			]
		`);
		expect(botActivity(start, s.other)).toEqual([]);
		await new Promise((r) => setTimeout(r, 5200));
		expect(await chat(s, s.other)).toEqual([]);
		expect(t.discord.botMessagesIn(s.other).map((m) => m.content)).toEqual([
			"rules",
		]);
	}, 15_000);

	it("a config stored before the port (no stored mentions; its last copy is gone) keeps working", async () => {
		t.discord.allowPings(); // the role ping is the point
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const role = guild.addRole("readers");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		await t.bot.query(
			"insert into guilds (id, prefix, channeloptions) values (?, 'ip!', ?)",
			[
				guild.id,
				JSON.stringify({
					[general.id]: {
						pinBottom: `Read the rules, <@&${role.id}>`,
						lastestPinBottom: "123456789012345678",
					},
				}),
			],
		);
		t.discord.deliverGuild(guild);
		const start = t.discord.mark();
		t.discord.userSends(general, member, "chat");
		await new Promise((r) => setTimeout(r, 400));
		// (deleting the gone copy fails quietly; main fetched it first, this deletes it)
		const posts = t.discord.callsSince(
			start,
			(c) => c.route === POST_MSG && c.params.channel_id === general.id,
		);
		expect(
			posts.map((c) => [
				t.discord.redact(c.body.content),
				t.discord.redact(c.body.allowed_mentions),
			]),
		).toEqual([
			[
				"Read the rules, <@&<role:readers>>",
				{ parse: [], users: [], roles: ["<role:readers>"] },
			],
		]);
		// the new copy is the one remembered
		const row = (
			await t.bot.query<{ channeloptions: unknown }>(
				"select channeloptions from guilds where id = ?",
				[guild.id],
			)
		)[0]!;
		const posted = t.discord.botMessagesIn(general).at(-1)!;
		// a string on SQLite, parsed already on Postgres (a json column)
		const options = (
			typeof row.channeloptions === "string"
				? JSON.parse(row.channeloptions)
				: row.channeloptions
		) as Record<string, { lastestPinBottom?: string }>;
		expect(options[general.id]!.lastestPinBottom).toBe(posted.id);
	});

	it("messages from bots and webhooks don't move it", async () => {
		const s = setup();
		await run(s, `ip!pinbottom <#${s.other.id}> rules`);
		const start = t.discord.mark();
		t.discord.webhookSends(s.other, "hook", "from a webhook");
		await new Promise((r) => setTimeout(r, 400));
		expect(botActivity(start, s.other)).toEqual([]);
	});

	it("doesn't work in DMs", async () => {
		const s = setup();
		const dm = t.discord.dmChannelFor(s.owner);
		const start = t.discord.mark();
		t.discord.userSends(dm, s.owner, `ip!pinbottom <#${s.other.id}> hi`);
		const reply = await t.discord.waitForBotMessage(dm, { after: start });
		expect(t.discord.redact(reply.body.content)).toMatchInlineSnapshot(
			`"<@<user:owner>>, <:error:<id>> This command cannot be used in a PM"`,
		);
	});

	describe("/msgs pinbottom", () => {
		async function slash(s: S, user: FakeUser, options: unknown[]) {
			const start = t.discord.mark();
			const ix = t.discord.slashCommand(s.general, user, "msgs", [
				{ type: 1, name: "pinbottom", options },
			]);
			await t.discord.waitForInteractionResponse(ix);
			await new Promise((r) => setTimeout(r, 200));
			return [
				...t.discord.interactionResponses.get(ix.id)!.map((r) => ({
					kind: r.kind,
					type: r.type,
					flags: r.data?.flags,
					content: t.discord.redact(r.data?.content),
				})),
				...t.discord
					.callsSince(
						start,
						(c) =>
							c.route === POST_MSG &&
							c.params.channel_id === s.general.id,
					)
					.map((c) => ({
						kind: "channel message",
						content: t.discord.redact(c.body.content),
					})),
			];
		}
		const channel = (id: string) => ({
			type: 7,
			name: "channel",
			value: id,
		});
		const text = (value: string) => ({ type: 3, name: "message", value });

		it("sets it, and without a message stops it", async () => {
			const s = setup();
			expect(
				await slash(s, s.owner, [channel(s.other.id), text("rules")]),
			).toMatchInlineSnapshot(`
				[
				  {
				    "content": "<:success:<id>> Success!",
				    "flags": undefined,
				    "kind": "callback",
				    "type": 4,
				  },
				]
			`);
			expect(await chat(s, s.other)).toEqual(["post: rules"]);
			await new Promise((r) => setTimeout(r, 5200));
			expect(await slash(s, s.owner, [channel(s.other.id)]))
				.toMatchInlineSnapshot(`
				[
				  {
				    "content": "<:success:<id>> Success!",
				    "flags": undefined,
				    "kind": "callback",
				    "type": 4,
				  },
				]
			`);
		}, 15_000);

		it("warns about removed mentions; needs Manage Server", async () => {
			const s = setup();
			s.guild.everyone.permissions &= ~Perm.MentionEveryone;
			const mod = t.discord.makeUser("mod");
			s.guild.addMember(mod, [s.guild.addRole("mod", Perm.ManageGuild)]);
			expect(
				await slash(s, mod, [
					channel(s.other.id),
					text("@everyone rules"),
				]),
			).toMatchInlineSnapshot(`
				[
				  {
				    "content": "<:warning:<id>> To include mentions in the pinned message, you must have permission to MENTION_EVERYONE.",
				    "flags": undefined,
				    "kind": "callback",
				    "type": 4,
				  },
				  {
				    "content": "<:success:<id>> Success!",
				    "flags": undefined,
				    "kind": "followup",
				    "type": undefined,
				  },
				]
			`);
			expect(
				await slash(s, s.member, [channel(s.other.id), text("rules")]),
			).toMatchInlineSnapshot(`
				[
				  {
				    "content": "<:error:<id>> You need permisison to \`Manage Server\` to use this command",
				    "flags": 64,
				    "kind": "callback",
				    "type": 4,
				  },
				]
			`);
		});
	});
});
