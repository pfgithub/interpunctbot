import { describe, expect, it } from "vitest";
import { dbJson, useBot } from "../harness/bot";
import {
	Perm as P,
	type FakeChannel,
	type FakeMessage,
	type FakeUser,
} from "../../sim/fake-discord";
import { postsAnswering } from "../harness/conversation";
import { ROUTES } from "../../sim/fake-discord/route-names";
import { layoutText } from "../harness/layout";

const QUOTES = [
	"Mathematics is written for mathematicians. - Nicolaus Copernicus",
	"",
	"The only way to learn mathematics is to do mathematics. - Paul Halmos",
	"",
	"an anonymous quote with *markdown*",
].join("\r\n");

/** JSON with every object's keys in order: Discord doesn't read embeds' key order */
function sortKeys(v: unknown): unknown {
	if (Array.isArray(v)) return v.map(sortKeys);
	if (v && typeof v === "object")
		return Object.fromEntries(
			Object.entries(v)
				.sort(([a], [b]) => a.localeCompare(b))
				.map(([k, x]) => [k, sortKeys(x)]),
		);
	return v;
}

type Stored = string | { type: "quotes"; pasteId: string };

/** A quote list of the QUOTES, stored as the /command panel stores it. */
const MATHS = { type: "quotes", pasteId: "AbCd1234" } as const;

describe("custom commands and quote lists", () => {
	const t = useBot();

	/**
	 * A guild with #general and a member, and the custom commands it already has: a string
	 * is a saved reply's text (they're added in the /command panel,
	 * custom-commands-panel.test.ts), an object is stored as it is (a quote list).
	 */
	async function setup(
		texts:
			| Record<string, Stored>
			| ((member: FakeUser) => Record<string, Stored>) = {},
	) {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = guild.addUser("member");
		const replies = typeof texts === "function" ? texts(member) : texts;
		if (Object.keys(replies).length)
			await t.bot.query(
				`insert into guilds (id, prefix, custom_commands) values (?, 'ip!', ?)`,
				[
					guild.id,
					JSON.stringify(
						Object.fromEntries(
							Object.entries(replies).map(([name, v]) => [
								name,
								typeof v === "string"
									? { type: "reply", text: v }
									: v,
							]),
						),
					),
				],
			);
		t.discord.deliverGuild(guild);
		return { guild, general, member, owner: guild.owner };
	}

	/**
	 * What the bot posts for `cmd`: each message's text (a layout's too), "↩" when it's a
	 * reply to the command, "↩ ping" when that pings, and its embeds.
	 */
	async function run(
		channel: FakeChannel,
		user: FakeUser,
		cmd: string,
		extra?: Partial<FakeMessage>,
	) {
		return (await postsAnswering(t.discord, channel, user, cmd, extra)).map(
			(c) =>
				t.discord.redact(layoutText(c.body)) +
				(c.body.message_reference
					? c.body.allowed_mentions?.replied_user
						? " ↩ ping"
						: " ↩"
					: "") +
				(c.body.embeds?.length
					? " [embed] " +
						JSON.stringify(
							sortKeys(t.discord.redact(c.body.embeds)),
						)
					: ""),
		);
	}

	/** the guild's custom commands as stored (custom_commands) */
	async function stored(guildId: string): Promise<unknown> {
		const rows = await t.bot.query<{ v: unknown }>(
			`select custom_commands as v from guilds where id = ?`,
			[guildId],
		);
		return rows[0]?.v == null ? undefined : dbJson(rows[0].v);
	}

	describe("saved replies, and the commands that moved to /savedreplies", () => {
		it("lists add, lists edit and command remove (and its aliases) say where they moved, and change nothing", async () => {
			const s = await setup({ maths: MATHS });
			const replies: string[] = [];
			for (const c of [
				"lists add other https://pastebin.com/ZzZz9999",
				"lists edit maths https://pastebin.com/ZzZz9999",
				"command remove maths",
				"lists remove maths",
				"list remove maths",
			])
				replies.push(...(await run(s.general, s.owner, "ip!" + c)));
			expect(replies).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, \`ip!lists add\` has a new home. Quote lists are added and changed in one place now: </savedreplies:<id>>, then **Add a quote list**, or **Edit** on a list (an empty link deletes it).",
				  "<@<user:owner>>, \`ip!lists edit\` has a new home. Quote lists are added and changed in one place now: </savedreplies:<id>>, then **Add a quote list**, or **Edit** on a list (an empty link deletes it).",
				  "<@<user:owner>>, \`ip!command remove\` has a new home. Custom commands are deleted in one place now: </savedreplies:<id>>: press **Edit** on one, and empty its text, link or name.",
				  "<@<user:owner>>, \`ip!lists remove\` has a new home. Custom commands are deleted in one place now: </savedreplies:<id>>: press **Edit** on one, and empty its text, link or name.",
				  "<@<user:owner>>, \`ip!list remove\` has a new home. Custom commands are deleted in one place now: </savedreplies:<id>>: press **Edit** on one, and empty its text, link or name.",
				]
			`);
			expect(await stored(s.guild.id)).toEqual({ maths: MATHS });
		});

		it("a saved reply is a text command that anyone can run", async () => {
			const s = await setup({ rules: "Be nice. No spam." });
			expect(await run(s.general, s.member, "ip!rules"))
				.toMatchInlineSnapshot(`
					[
					  "Be nice. No spam. ↩",
					]
				`);
		});

		it("command add says saved replies moved to /savedreplies, for anyone, and adds nothing", async () => {
			const s = await setup();
			expect(
				await run(
					s.general,
					s.owner,
					"ip!command add rules Be nice. No spam.",
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, \`ip!command add\` has a new home. Saved replies are added and changed in one place now: </savedreplies:<id>>, then **Add a reply**, or **Edit** on a reply (an empty text deletes it).",
				]
			`);
			expect(
				await run(s.general, s.member, "ip!command add x y"),
			).toEqual([
				expect.stringContaining("`ip!command add` has a new home."),
			]);
			expect(await stored(s.guild.id)).toBeUndefined();
			expect(await run(s.general, s.member, "ip!rules"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, <:error:0> There's no command \`ip!rules\`. To see the commands, use </help:<id>>.",
					]
				`);
		});

		it("text commands take no arguments", async () => {
			const s = await setup({ faq: "read the faq" });
			expect(await run(s.general, s.member, "ip!faq extra words"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, <:error:0> \`ip!faq\` takes nothing after its name. To answer someone with it, reply to their message with \`ip!faq\`.",
					]
				`);
		});

		it("command remove on a saved reply says where it moved, and keeps it", async () => {
			const s = await setup({ faq: "read the faq" });
			expect(await run(s.general, s.owner, "ip!command remove faq"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>, \`ip!command remove\` has a new home. Custom commands are deleted in one place now: </savedreplies:<id>>: press **Edit** on one, and empty its text, link or name.",
					]
				`);
			expect(await stored(s.guild.id)).toEqual({
				faq: { type: "reply", text: "read the faq" },
			});
			expect(await run(s.general, s.member, "ip!faq"))
				.toMatchInlineSnapshot(`
					[
					  "read the faq ↩",
					]
				`);
		});
	});

	describe("quote lists (pastebin)", () => {
		it("the list command picks a quote from pastebin by number", async () => {
			const s = await setup({ maths: MATHS });
			t.discord.external.set("pastebin.com/raw/AbCd1234", {
				status: 200,
				body: QUOTES,
			});
			expect(await run(s.general, s.member, "ip!maths 2"))
				.toMatchInlineSnapshot(`
					[
					  "*The only way to learn mathematics is to do mathematics.*
					— Paul Halmos
					-# 2/3 · \`ip!maths\` ↩",
					]
				`);
			expect(t.discord.externalCalls.at(-1)?.url).toBe(
				"https://pastebin.com/raw/AbCd1234",
			);
		});

		it("a list whose pastebin can't be reached says so", async () => {
			const s = await setup({ maths: MATHS });
			t.discord.external.set("pastebin.com/raw/AbCd1234", {
				unreachable: true,
				body: "",
			});
			expect(await run(s.general, s.member, "ip!maths")).toEqual([
				"<@<user:member>>, <:error:0> Couldn't get the list maths: pastebin didn't answer. Try again in a bit.",
			]);
		});

		it("search narrows the quotes", async () => {
			const s = await setup({ maths: MATHS });
			t.discord.external.set("pastebin.com/raw/AbCd1234", {
				status: 200,
				body: QUOTES,
			});
			expect(await run(s.general, s.member, "ip!maths halmos"))
				.toMatchInlineSnapshot(`
					[
					  "*The only way to learn mathematics is to do mathematics.*
					— Paul Halmos
					-# 1/1 · \`ip!maths\` ↩",
					]
				`);
			expect(await run(s.general, s.member, "ip!maths nothingmatches"))
				.toMatchInlineSnapshot(`
					[
					  "*No results for nothingmatches.*
					-# 1/1 · \`ip!maths\` ↩",
					]
				`);
		});
	});

	describe("running a saved reply, and the commands in DMs", () => {
		it("a name with a space runs; the text keeps its lines; mentions in it don't ping", async () => {
			const s = await setup((member) => ({
				"hello world": "hi there",
				rules: `line one\nline two <@${member.id}> @everyone`,
			}));
			expect(await run(s.general, s.member, "ip!hello world"))
				.toMatchInlineSnapshot(`
					[
					  "hi there ↩",
					]
				`);
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.member, "ip!rules");
			const reply = await t.discord.waitForBotMessage(s.general, {
				after: start,
			});
			const { content, allowed_mentions } = reply.body;
			expect(t.discord.redact({ content, allowed_mentions }))
				.toMatchInlineSnapshot(`
					{
					  "allowed_mentions": {
					    "parse": [],
					    "roles": [],
					    "users": [],
					  },
					  "content": "line one
					line two <@<user:member>> @everyone",
					}
				`);
		});

		it("typed as a reply to someone's message, it answers that message as Answer with a saved reply does", async () => {
			const s = await setup({ rules: "Be nice. No spam." });
			const mod = s.guild.addUser("mod");
			const question = t.discord.userSends(
				s.general,
				s.member,
				"what are the rules?",
			);
			const reference = {
				message_reference: {
					type: 0,
					message_id: question.id,
					channel_id: s.general.id,
					guild_id: s.guild.id,
				},
			};
			const start = t.discord.mark();
			t.discord.userSends(s.general, mod, "ip!rules", reference);
			const answer = await t.discord.waitForBotMessage(s.general, {
				after: start,
			});
			const { content, allowed_mentions, message_reference } =
				answer.body;
			expect(
				t.discord.redact({
					content,
					pings: allowed_mentions,
					replyTo:
						message_reference?.message_id === question.id
							? "the question"
							: message_reference?.message_id,
				}),
			).toMatchInlineSnapshot(`
				{
				  "content": "Be nice. No spam.
				-# Answered by <@<user:mod>> with \`ip!rules\`",
				  "pings": {
				    "parse": [],
				    "replied_user": true,
				    "roles": [],
				    "users": [],
				  },
				  "replyTo": "the question",
				}
			`);
			// a reply to the bot, or to your own message, is answered as if it weren't one
			const own = t.discord.userSends(s.general, mod, "hm");
			expect(
				await run(s.general, mod, "ip!rules", {
					message_reference: {
						type: 0,
						message_id: own.id,
						channel_id: s.general.id,
						guild_id: s.guild.id,
					},
				}),
			).toEqual(["Be nice. No spam. ↩"]);
		});

		it("when the message it answers is gone (another bot, autodelete), it's posted as a plain message", async () => {
			const s = await setup({ rules: "Be nice. No spam." });
			const start = t.discord.mark();
			const typed = t.discord.userSends(s.general, s.member, "ip!rules");
			// deleted before the bot answers
			typed.deleted = true;
			await t.discord.barrier(s.general);
			const posts = t.discord.callsSince(
				start,
				(c) => c.route === ROUTES.postMessage,
			);
			expect(posts.map((c) => c.status)).toEqual([200]);
			expect(
				t.discord
					.botMessagesIn(s.general)
					.map((m) => [m.content, m.message_reference]),
			).toEqual([["Be nice. No spam.", undefined]]);
		});

		it("where the bot can't Read Message History, it's posted without replying", async () => {
			const s = await setup({ rules: "Be nice. No spam.", maths: MATHS });
			t.discord.external.set("pastebin.com/raw/AbCd1234", {
				status: 200,
				body: QUOTES,
			});
			const noHistory = s.guild.addChannel("no-history", {
				overwrites: [
					{
						id: t.discord.botUser.id,
						type: 1,
						allow: 0n,
						deny: P.ReadMessageHistory,
					},
				],
			});
			const start = t.discord.mark();
			for (const cmd of ["ip!rules", "ip!maths 1"]) {
				t.discord.userSends(noHistory, s.member, cmd);
				await t.discord.barrier(noHistory);
			}
			expect(
				t.discord
					.callsSince(start, (c) => c.route === ROUTES.postMessage)
					.map((c) => c.status),
				// refused as a reply, then posted
			).toEqual([400, 200, 400, 200]);
			expect(
				t.discord
					.botMessagesIn(noHistory)
					.map((m) => m.message_reference),
			).toEqual([undefined, undefined]);
		});

		it("a name that starts with another stored first runs; the shorter one runs too", async () => {
			const s = await setup({ hello: "hi", "hello world": "hi world" });
			expect(await run(s.general, s.member, "ip!hello world"))
				.toMatchInlineSnapshot(`
					[
					  "hi world ↩",
					]
				`);
			expect(await run(s.general, s.member, "ip!hello"))
				.toMatchInlineSnapshot(`
					[
					  "hi ↩",
					]
				`);
		});

		it("a saved reply with no text (stored before the panel) says where to give it one", async () => {
			const s = await setup({ empty: "" });
			expect(await run(s.general, s.member, "ip!empty"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, <:error:0> This saved reply has no text. Give it one with **Edit** in </savedreplies:<id>>.",
					]
				`);
		});

		it("in DMs", async () => {
			const s = await setup();
			const dm = t.discord.dmChannelFor(s.member);
			expect(await run(dm, s.member, "command add x y"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, \`command add\` has a new home. Saved replies are added and changed in one place now: </savedreplies:<id>>, then **Add a reply**, or **Edit** on a reply (an empty text deletes it).",
					]
				`);
			expect(await run(dm, s.member, "lists list"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, <:error:0> You can only use \`ip!lists list\` in a server, not in DMs.",
					]
				`);
			expect(await run(dm, s.member, "command remove x")).toEqual([
				expect.stringContaining("`command remove` has a new home."),
			]);
		});
	});

	describe("/reply", () => {
		/** `user` runs /reply with `options`: the answer's text, and whether only they see it. */
		async function reply(
			s: { general: FakeChannel },
			user: FakeUser,
			options: { name?: string; words?: string } = {},
		) {
			// a deferred answer is the edit made after this command, not an earlier test's
			const mark = t.discord.mark();
			const ix = t.discord.slashCommand(
				s.general,
				user,
				"reply",
				Object.entries(options).map(([name, value]) => ({
					type: 3,
					name,
					value,
				})),
			);
			const r = await t.discord.waitForInteractionResponse(ix);
			const later =
				r.type === 5
					? (
							await t.discord.waitForCall(
								(c) =>
									c.route ===
									"PATCH /webhooks/:app/:token/messages/@original",
								{ after: mark },
							)
						).body
					: r.data;
			return {
				text: t.discord.redact(layoutText(later)),
				private: ((r.data?.flags ?? 0) & 64) !== 0,
			};
		}

		it("with a name, posts the saved reply for everyone, as typing it does", async () => {
			const s = await setup({ rules: "Be **nice**." });
			expect(await reply(s, s.member, { name: "Rules" })).toEqual({
				text: "Be **nice**.",
				private: false,
			});
			expect(await reply(s, s.member, { name: "rules", words: "extra" }))
				.toMatchInlineSnapshot(`
				{
				  "private": true,
				  "text": "<:error:0> \`ip!rules\` takes nothing after its name. To answer someone with it, reply to their message with \`ip!rules\`.",
				}
			`);
		});

		it("a quote list takes the words after its name in text", async () => {
			const s = await setup({ maths: MATHS });
			t.discord.external.set("pastebin.com/raw/AbCd1234", {
				status: 200,
				body: QUOTES,
			});
			const r = await reply(s, s.member, { name: "maths", words: "2" });
			expect(r.private).toBe(false);
			expect(r.text).toContain("Paul Halmos");
			expect(r.text).toContain("2/3");
		});

		it("without a name, lists them privately; a name it doesn't have says so", async () => {
			const s = await setup({ maths: MATHS, rules: "Be nice." });
			expect(await reply(s, s.member)).toMatchInlineSnapshot(`
				{
				  "private": true,
				  "text": "**This server's saved replies**
				- \`ip!maths\`: a random quote from <https://pastebin.com/AbCd1234>
				- \`ip!rules\`: Be nice.
				-# They're added and changed in </savedreplies:<id>>.",
				}
			`);
			expect(await reply(s, s.member, { name: "nope" }))
				.toMatchInlineSnapshot(`
				{
				  "private": true,
				  "text": "<:error:0> There's no saved reply or quote list named \`nope\`. </reply:<id>> lists them.",
				}
			`);
		});

		it("suggests the names as they're typed, those starting with it first", async () => {
			const s = await setup({
				maths: MATHS,
				rules: "Be nice.",
				"server rules": "Read #rules.",
			});
			const start = t.discord.mark();
			t.discord.autocomplete(s.general, s.member, "reply", [
				{ type: 3, name: "name", value: "ru", focused: true },
			]);
			const call = await t.discord.waitForCall(
				(c) =>
					c.route ===
					"POST /interactions/:interaction/:token/callback",
				{ after: start },
			);
			expect(
				(call.body.data.choices as { value: string }[]).map(
					(c) => c.value,
				),
			).toEqual(["rules", "server rules"]);
		});
	});

	describe("lists list", () => {
		it("anyone sees every custom command: a reply's text (cut to 40 characters, newlines as spaces), a list's paste; aliases", async () => {
			const s = await setup({
				maths: MATHS,
				short: "hi",
				long: "a text that is\nlonger than twenty-five characters",
			});
			expect(await run(s.general, s.member, "ip!list lists"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, **This server's saved replies**
					- \`ip!long\`: a text that is longer than twenty-five …
					- \`ip!maths\`: a random quote from <https://pastebin.com/AbCd1234>
					- \`ip!short\`: hi
					-# They're added and changed in </savedreplies:<id>>.",
					]
				`);
			expect(await run(s.general, s.member, "ip!command list")).toEqual(
				await run(s.general, s.member, "ip!lists list"),
			);
		});

		it("with none, the reply says how to add one", async () => {
			const s = await setup();
			expect(await run(s.general, s.member, "ip!lists list"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, **This server's saved replies**
					-# None yet.
					-# They're added and changed in </savedreplies:<id>>.",
					]
				`);
		});
	});

	describe("using a quote list", () => {
		function withQuotes() {
			t.discord.external.set("pastebin.com/raw/AbCd1234", {
				status: 200,
				body: QUOTES,
			});
		}

		it("single: each line is a quote; the name in any case; typing first", async () => {
			const s = await setup({ maths: MATHS });
			withQuotes();
			const start = t.discord.mark();
			expect(await run(s.general, s.member, "ip!MATHS single 3"))
				.toMatchInlineSnapshot(`
					[
					  "*an anonymous quote with \\*markdown\\**
					-# 3/3 · \`ip!maths\` ↩",
					]
				`);
			expect(
				t.discord
					.callsSince(start)
					.map((c) => c.route)
					.filter((r) => r.startsWith("POST")),
			).toMatchInlineSnapshot(`
				[
				  "POST /channels/:channel/typing",
				  "POST /channels/:channel/messages",
				]
			`);
		});

		it("a longer word isn't the list; a number past the end is the last quote", async () => {
			const s = await setup({ maths: MATHS });
			withQuotes();
			expect(await run(s.general, s.member, "ip!mathsx"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, <:error:0> There's no command \`ip!mathsx\`. To see the commands, use </help:<id>>.",
					]
				`);
			expect(await run(s.general, s.member, "ip!maths 99"))
				.toMatchInlineSnapshot(`
					[
					  "*an anonymous quote with \\*markdown\\**
					-# 3/3 · \`ip!maths\` ↩",
					]
				`);
		});

		it("quickread deletes the reply after a second", async () => {
			const s = await setup({ maths: MATHS });
			withQuotes();
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.member, "ip!maths quickread 1");
			const reply = await t.discord.waitForBotMessage(s.general, {
				after: start,
			});
			const del = await t.discord.waitForCall(
				(c) =>
					c.route === "DELETE /channels/:channel/messages/:message" &&
					c.params.channel === s.general.id,
				{ after: start },
			);
			// the reply (the quote) goes, the user's message stays
			expect(t.discord.messages.get(del.params.message!)?.author.id).toBe(
				t.discord.botUser.id,
			);
			expect(layoutText(reply.body)).toContain("Copernicus");
			expect(del.at - reply.at).toBeGreaterThanOrEqual(900);
		});

		it("a paste pastebin doesn't have: says it's deleted or not public", async () => {
			const s = await setup({
				gone: { type: "quotes", pasteId: "GoNe1234" },
			});
			t.discord.external.set("pastebin.com/raw/GoNe1234", {
				status: 404,
				body: "Not Found (#404)",
			});
			expect(await run(s.general, s.member, "ip!gone"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, <:error:0> Couldn't get the list gone from pastebin: <https://pastebin.com/GoNe1234> was deleted or isn't public.
					> More Info: <https://interpunct.info/lists>",
					]
				`);
		});

		it("quotes in any alphabet count; a part without a letter isn't a quote", async () => {
			const s = await setup({
				words: { type: "quotes", pasteId: "WoRd1234" },
			});
			t.discord.external.set("pastebin.com/raw/WoRd1234", {
				status: 200,
				body: "Привет, мир. - Аноним\n\n42",
			});
			expect(await run(s.general, s.member, "ip!words"))
				.toMatchInlineSnapshot(`
					[
					  "*Привет, мир.*
					— Аноним
					-# 1/1 · \`ip!words\` ↩",
					]
				`);
		});

		it("a list without a pastebin id", async () => {
			const guild = t.discord.createGuild();
			const general = guild.addChannel("general");
			await t.bot.query(
				`insert into guilds (id, prefix, custom_commands) values (?, 'ip!', ?)`,
				[
					guild.id,
					JSON.stringify({ empty: { type: "quotes", pasteId: "" } }),
				],
			);
			t.discord.deliverGuild(guild);
			expect(await run(general, guild.owner, "ip!empty"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>, <:error:0> There's no list named empty.
					> More Info: <https://interpunct.info/lists>",
					]
				`);
		});

		it("custom commands don't run in DMs", async () => {
			const s = await setup();
			const dm = t.discord.dmChannelFor(s.member);
			expect(await run(dm, s.member, "quote")).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:0> There's no command \`ip!quote\`. To see the commands, use </help:<id>>.",
				]
			`);
		});
	});

	describe("panel commands (made by the panel editor)", () => {
		async function panelGuild(opts: { roleExists?: boolean } = {}) {
			const guild = t.discord.createGuild();
			const general = guild.addChannel("general");
			const botRole = guild.botRole;
			botRole.position = 10;
			const cool = guild.addRole("cool");
			const member = guild.addUser("member");
			const roleId =
				opts.roleExists === false ? "1234567890123456" : cool.id;
			await t.bot.query(
				`insert into guilds (id, prefix, custom_commands) values (?, 'ip!', ?)`,
				[
					guild.id,
					JSON.stringify({
						roles: { type: "panel", panelName: "rp" },
						gone: { type: "panel", panelName: "nope" },
					}),
				],
			);
			await t.bot.query(
				"insert into panels (owner_id, name, created_by, last_updated, data) values (?, ?, ?, ?, ?)",
				[
					guild.id,
					"rp",
					guild.owner.id,
					0,
					JSON.stringify({
						content: "Pick a role!",
						rows: [
							[
								{
									action: {
										kind: "role",
										role_id: roleId,
										role_name: "cool",
									},
									color: "accept",
									label: "Get Cool",
								},
								{
									action: {
										kind: "link",
										url: "https://example.com/",
									},
									color: "secondary",
									label: "Site",
								},
							],
						],
					}),
				],
			);
			t.discord.deliverGuild(guild);
			return { guild, general, member };
		}

		it("sends the saved panel", async () => {
			const s = await panelGuild();
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.guild.owner, "ip!roles");
			const sent = await t.discord.waitForBotMessage(s.general, {
				after: start,
			});
			// (each custom_id starts with its position in the message: #<n>#)
			const body = JSON.stringify(t.discord.redact(sent.body)).replace(
				/"#[0-9a-z]+#/g,
				'"#n#',
			);
			expect(JSON.parse(body)).toMatchInlineSnapshot(`
				{
				  "allowed_mentions": {
				    "parse": [],
				    "roles": [],
				    "users": [],
				  },
				  "components": [
				    {
				      "components": [
				        {
				          "custom_id": "#n#GRANTROLE|<role:cool>|<user:owner>",
				          "disabled": false,
				          "label": "Get Cool",
				          "style": 3,
				          "type": 2,
				        },
				        {
				          "disabled": false,
				          "label": "Site",
				          "style": 5,
				          "type": 2,
				          "url": "https://example.com/",
				        },
				      ],
				      "type": 1,
				    },
				  ],
				  "content": "Pick a role!",
				  "embeds": [],
				}
			`);
			expect(await run(s.general, s.guild.owner, "ip!lists list"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>, **This server's saved replies**
					- \`ip!gone\`: the role buttons saved as \`nope\`
					- \`ip!roles\`: the role buttons saved as \`rp\`
					-# They're added and changed in </savedreplies:<id>>.",
					]
				`);
		});

		it("the panel was deleted, its role was deleted, the runner can't give the role", async () => {
			const s = await panelGuild();
			expect(await run(s.general, s.guild.owner, "ip!gone"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>, <:error:0> There is no saved panel named nope any more. A moderator can delete the command that sends it.",
					]
				`);
			expect(await run(s.general, s.member, "ip!roles"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, <:error:0> Error displaying a panel: You do not have permission to give people <@&<role:cool>> (@cool). You must have permission to Manage Roles and your highest role must be higher than the role you are trying to give.",
					]
				`);
			const s2 = await panelGuild({ roleExists: false });
			expect(await run(s2.general, s2.guild.owner, "ip!roles"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>, <:error:0> Error displaying a panel: Role <@&1234567890123456> (@cool) does not exist on this server.",
					]
				`);
		});
	});
});
