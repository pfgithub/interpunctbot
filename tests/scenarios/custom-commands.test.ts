import { describe, expect, it } from "vitest";
import { dbJson, useBot } from "../harness/bot";
import { Perm, type FakeChannel, type FakeUser } from "../harness/fake-discord";
import { postsAnswering } from "../harness/conversation";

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
		const member = t.discord.createUser("member");
		guild.addMember(member);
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

	async function run(channel: FakeChannel, user: FakeUser, cmd: string) {
		return (await postsAnswering(t.discord, channel, user, cmd)).map(
			(c) =>
				t.discord.redact(c.body.content ?? "") +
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

	describe("saved replies, and command add / remove", () => {
		it("a saved reply is a text command that anyone can run", async () => {
			const s = await setup({ rules: "Be nice. No spam." });
			expect(await run(s.general, s.member, "ip!rules"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, Be nice. No spam.",
					]
				`);
		});

		it("command add says saved replies moved to /command, for anyone, and adds nothing", async () => {
			const s = await setup();
			expect(
				await run(
					s.general,
					s.owner,
					"ip!command add rules Be nice. No spam.",
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, \`ip!command add\` has a new home. Saved replies are added and changed in one place now: </command:<id>>, then **Add a reply**, or **Edit** on a reply (an empty text deletes it).",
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
					  "<@<user:member>>, <:error:0> I don't know the command \`ip!rules\`. To see the commands, use \`ip!help\`.",
					]
				`);
		});

		it("text commands take no arguments", async () => {
			const s = await setup({ faq: "read the faq" });
			expect(await run(s.general, s.member, "ip!faq extra words"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, <:error:0> No args.",
					]
				`);
		});

		it("command remove on a saved reply says to delete it in /command, and keeps it", async () => {
			const s = await setup({ faq: "read the faq" });
			expect(await run(s.general, s.owner, "ip!command remove faq"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>, \`ip!faq\` is a saved reply: Saved replies are added and changed in one place now: </command:<id>>, then **Add a reply**, or **Edit** on a reply (an empty text deletes it).",
					]
				`);
			expect(await stored(s.guild.id)).toEqual({
				faq: { type: "reply", text: "read the faq" },
			});
			expect(await run(s.general, s.member, "ip!faq"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, read the faq",
					]
				`);
		});
	});

	describe("quote lists (pastebin)", () => {
		it("lists add, then the list command picks a quote from pastebin by number", async () => {
			const s = await setup();
			t.discord.external.set("pastebin.com/raw/AbCd1234", {
				status: 200,
				body: QUOTES,
			});
			expect(
				await run(
					s.general,
					s.owner,
					"ip!lists add maths https://pastebin.com/AbCd1234",
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:success:0> Added list maths with pastebin URL <https://pastebin.com/AbCd1234>
				Try it out with \`ip!maths\`",
				]
			`);
			expect(await run(s.general, s.member, "ip!maths 2"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, ​ [embed] [{"author":{"name":"Paul Halmos"},"color":3092790,"description":"*The only way to learn mathematics is to do mathematics.*","footer":{"text":"2/3"}}]",
					]
				`);
			expect(t.discord.externalCalls.at(-1)?.url).toBe(
				"https://pastebin.com/raw/AbCd1234",
			);
		});

		it("a list whose pastebin can't be reached says so", async () => {
			const s = await setup();
			t.discord.external.set("pastebin.com/raw/AbCd1234", {
				unreachable: true,
				body: "",
			});
			await run(
				s.general,
				s.owner,
				"ip!lists add maths https://pastebin.com/AbCd1234",
			);
			expect(await run(s.general, s.member, "ip!maths")).toEqual([
				"<@<user:member>>, <:error:0> I couldn't get the list maths: pastebin didn't answer. Try again in a bit.",
			]);
		});

		it("lists add takes a pastebin.com link (or a bare id), and refuses other text", async () => {
			const s = await setup();
			const refused: string[] = [];
			for (const [name, link] of [
				["a", "https://pastebin.com/"],
				["b", "https://pastebin.com/AbCd12345"],
				["c", "https://example.com/AbCd1234"],
				["d", "<https://pastebin.com/raw/AbCd1234>"],
				["e", "pastebin.com/EfGh5678"],
				["f", "IjKl9012"],
			])
				if (
					!(
						await run(
							s.general,
							s.owner,
							`ip!lists add ${name} ${link}`,
						)
					)[0]?.includes("Added list")
				)
					refused.push(name!);
			expect(refused).toEqual(["a", "b", "c"]);
			expect(await stored(s.guild.id)).toEqual({
				d: { type: "quotes", pasteId: "AbCd1234" },
				e: { type: "quotes", pasteId: "EfGh5678" },
				f: { type: "quotes", pasteId: "IjKl9012" },
			});
		});

		it("search narrows the quotes", async () => {
			const s = await setup();
			t.discord.external.set("pastebin.com/raw/AbCd1234", {
				status: 200,
				body: QUOTES,
			});
			await run(
				s.general,
				s.owner,
				"ip!lists add maths https://pastebin.com/AbCd1234",
			);
			expect(await run(s.general, s.member, "ip!maths halmos"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, ​ [embed] [{"author":{"name":"Paul Halmos"},"color":3092790,"description":"*The only way to learn mathematics is to do mathematics.*","footer":{"text":"1/1"}}]",
					]
				`);
			expect(await run(s.general, s.member, "ip!maths nothingmatches"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, ​ [embed] [{"color":3092790,"description":"*No results for nothingmatches.*","footer":{"text":"1/1"},"title":"Quote"}]",
				]
			`);
		});

		it("without Embed Links it replies in plain text", async () => {
			const guild = t.discord.createGuild({
				botPermissions:
					Perm.ViewChannel |
					Perm.SendMessages |
					Perm.ReadMessageHistory |
					Perm.AddReactions,
			});
			guild.everyone.permissions = Perm.ViewChannel | Perm.SendMessages;
			const general = guild.addChannel("general");
			t.discord.deliverGuild(guild);
			t.discord.external.set("pastebin.com/raw/AbCd1234", {
				status: 200,
				body: QUOTES,
			});
			await run(
				general,
				guild.owner,
				"ip!lists add maths https://pastebin.com/AbCd1234",
			);
			expect(await run(general, guild.owner, "ip!maths 1"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>, Nicolaus Copernicus
					> *Mathematics is written for mathematicians.*
					1/3",
					]
				`);
		});

		it("lists list / lists edit / bad url", async () => {
			const s = await setup();
			await run(
				s.general,
				s.owner,
				"ip!lists add maths https://pastebin.com/AbCd1234",
			);
			expect(await run(s.general, s.member, "ip!lists list"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, **Custom commands**:
					> maths: <https://pastebin.com/AbCd1234>",
					]
				`);
			expect(
				await run(
					s.general,
					s.owner,
					"ip!lists edit maths https://pastebin.com/ZzZz9999",
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:success:0> Updated list maths with new pastebin URL <https://pastebin.com/ZzZz9999>
				Try it out with \`ip!maths\`",
				]
			`);
			expect(await run(s.general, s.owner, "ip!lists add other notaurl"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>, <:error:0> A valid pastebin URL is required as the second argument to this command. For example: \`ip!lists add other https://pastebin.com/NFuKYjUN\`.
					> More Info: <https://interpunct.info/lists>",
					]
				`);
			expect(
				await run(
					s.general,
					s.owner,
					"ip!lists edit missing https://pastebin.com/ZzZz9999",
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:0> List missing does not exist, add it with \`ip!lists add missing https://pastebin.com/ZzZz9999\`
				> More Info: <https://interpunct.info/lists>",
				]
			`);
		});
	});

	describe("unknown command help fallback", () => {
		it("`ip!customcommands` (a docs page, not a command) shows the help page", async () => {
			const s = await setup();
			expect(await run(s.general, s.member, "ip!customcommands"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, ## Custom commands

				Saved replies are your own text commands, like \`rules\` or \`faq\`, that reply with a text you write. Quote lists are custom commands that reply with a random quote from a list on pastebin.com.

				### Set it up
				1. Open \`ip!command\` and press **Add a reply**\\: give it a name, like rules, and its text, several lines if you like. Or save a good answer you already wrote\\: right-click it, then Apps → interpunct → Save as a saved reply.
				2. Anyone can now use it as a text command\\: your server\\'s prefix, then \`rules\`. Saved replies have no slash form.
				3. To answer someone with it, right-click their message, then Apps → interpunct → Answer with a saved reply\\: the answer is a reply to their message, so they\\'re notified.
				4. To change or delete one, press **Edit** on it in \`ip!command\`.

				### Commands
				- \`ip!command\` — The server\\'s saved replies\\: add one, or edit one\\'s name and text.
				- \`ip!lists list\` — Show the server\\'s custom commands and quote lists.
				- Quote lists: \`ip!help customcommands quotes\` — Make a command that replies with a random quote from a pastebin list.

				### Common problems
				- "… is one of my own commands" → Pick a name that isn\\'t one of <@<user:bot>>\\'s commands.
				- "No args." → Use the custom command on its own, with nothing after its name.
				- Mentions in the text are shown but don\\'t ping anyone.

				**Full Help**: <https://interpunct.info/help/customcommands?syntax=text>",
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
					  "<@<user:member>>, hi there",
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
					  "content": "<@<user:member>>, line one
					line two <@<user:member>> @everyone",
					}
				`);
		});

		it("a name that starts with another stored first runs; the shorter one runs too", async () => {
			const s = await setup({ hello: "hi", "hello world": "hi world" });
			expect(await run(s.general, s.member, "ip!hello world"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, hi world",
					]
				`);
			expect(await run(s.general, s.member, "ip!hello"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, hi",
					]
				`);
		});

		it("a saved reply with no text (stored before the panel) says where to give it one", async () => {
			const s = await setup({ empty: "" });
			expect(await run(s.general, s.member, "ip!empty"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, <:error:0> This saved reply has no text. Give it one with **Edit** in </command:<id>>.",
					]
				`);
		});

		it("in DMs", async () => {
			const s = await setup();
			const dm = t.discord.dmChannelFor(s.member);
			expect(await run(dm, s.member, "command add x y"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, \`command add\` has a new home. Saved replies are added and changed in one place now: </command:<id>>, then **Add a reply**, or **Edit** on a reply (an empty text deletes it).",
					]
				`);
			expect(await run(dm, s.member, "lists list"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, <:error:0> You can only use \`lists list\` in a server, not in DMs.",
					]
				`);
			expect(
				await run(
					dm,
					s.member,
					"lists add x https://pastebin.com/AbCd1234",
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:0> You can only use \`lists add\` in a server, not in DMs.",
				]
			`);
			expect(await run(dm, s.member, "command remove x"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, <:error:0> You can only use \`command remove\` in a server, not in DMs.",
					]
				`);
		});
	});

	describe("command remove", () => {
		const list = { type: "quotes", pasteId: "AbCd1234" } as const;

		it("its aliases remove quote lists, which are then unknown commands; a name that doesn't exist", async () => {
			const s = await setup({ a: list, b: list });
			expect(await run(s.general, s.owner, "ip!lists remove a"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>, <:success:0> List a removed.",
					]
				`);
			expect(await run(s.general, s.owner, "ip!list remove b"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>, <:success:0> List b removed.",
					]
				`);
			expect(await run(s.general, s.owner, "ip!command remove c"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>, <:error:0> There is no list named c. See a list of lists using \`ip!lists list\`.
					> More Info: <https://interpunct.info/lists>",
					]
				`);
			expect(await stored(s.guild.id)).toMatchInlineSnapshot(`{}`);
			expect(await run(s.general, s.member, "ip!a"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, <:error:0> I don't know the command \`ip!a\`. To see the commands, use \`ip!help\`.",
					]
				`);
		});

		it("a name typed with capitals is found", async () => {
			const s = await setup({ faq: list });
			expect(await run(s.general, s.owner, "ip!command remove FAQ"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>, <:success:0> List faq removed.",
					]
				`);
			expect(await stored(s.guild.id)).toEqual({});
		});

		it("requires Manage Server", async () => {
			const s = await setup();
			expect(await run(s.general, s.member, "ip!command remove x"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, <:error:0> You need the **Manage Server** permission to use \`ip!command remove\`.",
					]
				`);
		});

		it("without a name", async () => {
			const s = await setup();
			expect(await run(s.general, s.owner, "ip!command remove"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>, <:error:0> There is no list named . See a list of lists using \`ip!lists list\`.
					> More Info: <https://interpunct.info/lists>",
					]
				`);
		});
	});

	describe("lists list", () => {
		it("shows commands' text (cut at 25 characters, without newlines), lists and panels; aliases", async () => {
			const s = await setup({
				short: "hi",
				long: "a text that is\nlonger than twenty-five characters",
			});
			await run(
				s.general,
				s.owner,
				"ip!lists add maths https://pastebin.com/AbCd1234",
			);
			expect(await run(s.general, s.member, "ip!list lists"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, **Custom commands**:
					> short: hi
					> long: a text that islonger tha...
					> maths: <https://pastebin.com/AbCd1234>",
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
					  "<@<user:member>>, **Custom commands**:
					> *None yet. Add a quote list with \`ip!lists add\`*",
					]
				`);
		});
	});

	describe("lists add / edit", () => {
		it("argument errors: no name, an unsafe name, a duplicate", async () => {
			const s = await setup();
			expect(await run(s.general, s.owner, "ip!lists add"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>, <:error:0> A list name and pastebin URL is required. For example: \`ip!lists add listname pastebin.com/NFuKYjUN\`
					> More Info: <https://interpunct.info/lists>",
					]
				`);
			expect(
				await run(
					s.general,
					s.owner,
					"ip!lists add ma*ths https://pastebin.com/AbCd1234",
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:0> List name must be safe",
				]
			`);
			await run(
				s.general,
				s.owner,
				"ip!lists add Maths https://pastebin.com/AbCd1234",
			);
			expect(
				await run(
					s.general,
					s.owner,
					"ip!lists add maths https://pastebin.com/ZzZz9999",
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:0> Command maths already exists, edit it with \`ip!lists edit maths https://pastebin.com/ZzZz9999\` or delete it with \`ip!command remove maths\`
				> More Info: <https://interpunct.info/lists>",
				]
			`);
			expect(await stored(s.guild.id)).toMatchInlineSnapshot(`
				{
				  "maths": {
				    "pasteId": "AbCd1234",
				    "type": "quotes",
				  },
				}
			`);
		});

		it("lists add refuses a built-in command's name", async () => {
			const s = await setup();
			expect(
				await run(
					s.general,
					s.owner,
					"ip!lists add about https://pastebin.com/AbCd1234",
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:0> \`about\` is one of my own commands. Choose another name.",
				]
			`);
		});

		it("lists edit on a saved reply says to change it in /command, and keeps it", async () => {
			// as command remove does: saved replies are changed in the /command panel
			const s = await setup({ faq: "read the faq" });
			expect(
				await run(
					s.general,
					s.owner,
					"ip!lists edit faq https://pastebin.com/AbCd1234",
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:0> \`ip!faq\` is a saved reply: Saved replies are added and changed in one place now: </command:<id>>, then **Add a reply**, or **Edit** on a reply (an empty text deletes it).",
				]
			`);
			expect(await stored(s.guild.id)).toEqual({
				faq: { type: "reply", text: "read the faq" },
			});
		});

		it("require Manage Server", async () => {
			const s = await setup();
			expect(
				await run(
					s.general,
					s.member,
					"ip!lists add x https://pastebin.com/AbCd1234",
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:0> You need the **Manage Server** permission to use \`ip!lists add\`.",
				]
			`);
			expect(
				await run(
					s.general,
					s.member,
					"ip!lists edit x https://pastebin.com/AbCd1234",
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:0> You need the **Manage Server** permission to use \`ip!lists edit\`.",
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
			const s = await setup();
			withQuotes();
			await run(
				s.general,
				s.owner,
				"ip!lists add maths https://pastebin.com/AbCd1234",
			);
			const start = t.discord.mark();
			expect(await run(s.general, s.member, "ip!MATHS single 3"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, ​ [embed] [{"color":3092790,"description":"*an anonymous quote with \\\\*markdown\\\\**","footer":{"text":"3/3"},"title":"Quote"}]",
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
			const s = await setup();
			withQuotes();
			await run(
				s.general,
				s.owner,
				"ip!lists add maths https://pastebin.com/AbCd1234",
			);
			expect(await run(s.general, s.member, "ip!mathsx"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, <:error:0> I don't know the command \`ip!mathsx\`. To see the commands, use \`ip!help\`.",
					]
				`);
			expect(await run(s.general, s.member, "ip!maths 99"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, ​ [embed] [{"color":3092790,"description":"*an anonymous quote with \\\\*markdown\\\\**","footer":{"text":"3/3"},"title":"Quote"}]",
					]
				`);
		});

		it("quickread deletes the reply after a second", async () => {
			const s = await setup();
			withQuotes();
			await run(
				s.general,
				s.owner,
				"ip!lists add maths https://pastebin.com/AbCd1234",
			);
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
			// the reply (with the quote's embed) goes, the user's message stays
			expect(t.discord.messages.get(del.params.message!)?.author.id).toBe(
				t.discord.botUser.id,
			);
			expect(reply.body.embeds).toHaveLength(1);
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
					  "<@<user:member>>, <:error:0> I couldn't get the list gone from pastebin: <https://pastebin.com/GoNe1234> was deleted or isn't public.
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
					  "<@<user:member>>, ​ [embed] [{"author":{"name":"Аноним"},"color":3092790,"description":"*Привет, мир.*","footer":{"text":"1/1"}}]",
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
					  "<@<user:owner>>, <:error:0> The list empty does not exist.
					> More Info: <https://interpunct.info/lists>",
					]
				`);
		});

		it("custom commands don't run in DMs", async () => {
			const s = await setup();
			const dm = t.discord.dmChannelFor(s.member);
			expect(await run(dm, s.member, "quote")).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:0> I don't know the command \`quote\`. To see the commands, use \`help\`.",
				]
			`);
		});
	});

	describe("panel commands (made by the panel editor)", () => {
		async function panelGuild(opts: { roleExists?: boolean } = {}) {
			const guild = t.discord.createGuild();
			const general = guild.addChannel("general");
			const botRole = guild.roles.find((r) => r.name === "inter·punct")!;
			botRole.position = 10;
			const cool = guild.addRole("cool");
			const member = t.discord.createUser("member");
			guild.addMember(member);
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
					  "<@<user:owner>>, **Custom commands**:
					> roles: sendpanel rp
					> gone: sendpanel nope",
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
