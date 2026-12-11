import { describe, expect, it } from "vitest";
import { dbJson, useBot } from "../harness/bot";
import { Perm, type FakeChannel, type FakeUser } from "../harness/fake-discord";

const POST_MSG = "POST /channels/:channel_id/messages";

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

describe("custom commands and quote lists", () => {
	const t = useBot();

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		return { guild, general, member, owner: guild.owner };
	}

	async function run(
		channel: FakeChannel,
		user: FakeUser,
		cmd: string,
		settle = 150,
	) {
		const start = t.discord.mark();
		t.discord.userSends(channel, user, cmd);
		await t.discord.waitForBotMessage(channel, { after: start });
		await new Promise((r) => setTimeout(r, settle));
		return t.discord
			.callsSince(
				start,
				(c) =>
					c.route === POST_MSG && c.params.channel_id === channel.id,
			)
			.map(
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

	/** the guild's custom commands as stored (searchablePastebins) */
	async function stored(guildId: string): Promise<unknown> {
		const rows = await t.bot.query<{ v: unknown }>(
			`select "searchablePastebins" as v from guilds where id = ?`,
			[guildId],
		);
		return rows[0]?.v == null ? undefined : dbJson(rows[0].v);
	}

	describe("command add / remove", () => {
		it("adds a text command that anyone can run", async () => {
			const s = setup();
			expect(
				await run(
					s.general,
					s.owner,
					"ip!command add rules Be nice. No spam.",
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:success:<id>> Command added. Try it with \`ip!rules\`",
				]
			`);
			expect(await run(s.general, s.member, "ip!rules"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>,  Be nice. No spam.",
				]
			`);
		});

		it("refuses names of built-in commands and duplicates", async () => {
			const s = setup();
			expect(await run(s.general, s.owner, "ip!command add test hi"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> That command is already built into interpunct bot. Pick a different name.",
				]
			`);
			await run(s.general, s.owner, "ip!command add faq read the faq");
			expect(await run(s.general, s.owner, "ip!command add faq again"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> That command already exists. Remove it with \`ip!command remove faq\`",
				]
			`);
		});

		it("text commands take no arguments", async () => {
			const s = setup();
			await run(s.general, s.owner, "ip!command add faq read the faq");
			expect(await run(s.general, s.member, "ip!faq extra words"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> No args.",
				]
			`);
		});

		it("remove, then it's an unknown command again", async () => {
			const s = setup();
			await run(s.general, s.owner, "ip!command add faq read the faq");
			expect(await run(s.general, s.owner, "ip!command remove faq"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:success:<id>> List faq removed.",
				]
			`);
			expect(await run(s.general, s.member, "ip!faq"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> Command \`ip!faq\` not found. Type \`ip!help\` for a list of commands.",
				]
			`);
		});

		it("requires Manage Server to add", async () => {
			const s = setup();
			expect(await run(s.general, s.member, "ip!command add x y"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> You need permisison to \`Manage Server\` to use this command",
				]
			`);
		});
	});

	describe("quote lists (pastebin)", () => {
		it("lists add, then the list command picks a quote from pastebin by number", async () => {
			const s = setup();
			t.discord.external.set("pastebin.com/raw/AbCd1234", {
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
				  "<@<user:owner>>, <:success:<id>> Added list maths with pastebin URL <https://pastebin.com/AbCd1234>
				Try it out with \`ip!maths\`",
				]
			`);
			expect(await run(s.general, s.member, "ip!maths 2", 1200))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>,  ​ [embed] [{"author":{"name":"Paul Halmos"},"color":3092790,"description":"*The only way to learn mathematics is to do mathematics.*","footer":{"text":"2/3"}}]",
					]
				`);
			expect(t.discord.externalCalls.at(-1)?.url).toBe(
				"https://pastebin.com/raw/AbCd1234",
			);
		});

		it("search narrows the quotes", async () => {
			const s = setup();
			t.discord.external.set("pastebin.com/raw/AbCd1234", {
				body: QUOTES,
			});
			await run(
				s.general,
				s.owner,
				"ip!lists add maths https://pastebin.com/AbCd1234",
			);
			expect(await run(s.general, s.member, "ip!maths halmos", 1200))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>,  ​ [embed] [{"author":{"name":"Paul Halmos"},"color":3092790,"description":"*The only way to learn mathematics is to do mathematics.*","footer":{"text":"1/1"}}]",
					]
				`);
			expect(
				await run(s.general, s.member, "ip!maths nothingmatches", 1200),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>,  ​ [embed] [{"color":3092790,"description":"*No results for nothingmatches.*","footer":{"text":"1/1"},"title":"Quote"}]",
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
				body: QUOTES,
			});
			await run(
				general,
				guild.owner,
				"ip!lists add maths https://pastebin.com/AbCd1234",
			);
			expect(await run(general, guild.owner, "ip!maths 1", 1200))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>,  Nicolaus Copernicus
				> *Mathematics is written for mathematicians.*
				1/3",
				]
			`);
		});

		it("lists list / lists edit / bad url", async () => {
			const s = setup();
			await run(
				s.general,
				s.owner,
				"ip!lists add maths https://pastebin.com/AbCd1234",
			);
			expect(await run(s.general, s.member, "ip!lists list"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>,  **Lists**:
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
				  "<@<user:owner>>, <:success:<id>> Updated list maths with new pastebin URL <https://pastebin.com/ZzZz9999>
				Try it out with \`ip!maths\`",
				]
			`);
			expect(await run(s.general, s.owner, "ip!lists add other notaurl"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> A valid pastebin URL is required as the second argument to this command. For example: \`ip!lists add other https://pastebin.com/NFuKYjUN\`.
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
				  "<@<user:owner>>, <:error:<id>> List missing does not exist, add it with \`lists add missing https://pastebin.com/ZzZz9999\`
				> More Info: <https://interpunct.info/lists>",
				]
			`);
		});
	});

	describe("unknown command help fallback", () => {
		it("`ip!autodelete` (a docs page, not a command) shows the help page", async () => {
			const s = setup();
			expect(
				await run(s.general, s.member, "ip!autodelete"),
			).toMatchSnapshot();
		});
	});

	describe("command add: names, text and what is stored", () => {
		it("a backticked name may have spaces and capitals; it's stored lower case", async () => {
			const s = setup();
			expect(
				await run(
					s.general,
					s.owner,
					"ip!command add `Hello World` hi there",
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:success:<id>> Command added. Try it with \`ip!hello world\`",
				]
			`);
			expect(await run(s.general, s.member, "ip!hello world"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>,  hi there",
				]
			`);
			expect(await stored(s.guild.id)).toMatchInlineSnapshot(`
				{
				  "hello world": {
				    "text": "hi there",
				    "type": "command",
				  },
				}
			`);
		});

		it("the text keeps its lines; mentions in it don't ping", async () => {
			const s = setup();
			await run(
				s.general,
				s.owner,
				`ip!command add Rules line one\nline two <@${s.member.id}> @everyone`,
			);
			expect(t.discord.redact(await stored(s.guild.id)))
				.toMatchInlineSnapshot(`
				{
				  "rules": {
				    "text": "line one
				line two <@<user:member>> @everyone",
				    "type": "command",
				  },
				}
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
				  "content": "<@<user:member>>,  line one
				line two <@<user:member>> @everyone",
				}
			`);
		});

		it("argument errors: no name, an unsafe backticked name, a newline after the backticks", async () => {
			const s = setup();
			expect(await run(s.general, s.owner, "ip!command add"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>, <:error:<id>> Usage: \`ip!command add <name> <text>\`
					I need a name here. If it has spaces, put it between backticks, like \\\`gold pot\\\`.

					More info\\: - Names with spaces: \`ip!help /arg/backtick\` — Put a name that has spaces between backticks, like \\\`gold pot\\\`.
					> Command Help: <https://interpunct.info/help/customcommands/add>
					> Error Details: <https://interpunct.info/arg/backtick/not-found>",
					]
				`);
			expect(await run(s.general, s.owner, "ip!command add `he*llo` hi"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>, <:error:<id>> Usage: \`ip!command add <name> <text>\`
					That name has a character I can\\'t use. Remove any \\* \\_ \\\` \\~ \\\\ \\< \\> \\[ \\' \\( \\) \\: and the words everyone and here, then try again.

					More info\\: - Names with spaces: \`ip!help /arg/backtick\` — Put a name that has spaces between backticks, like \\\`gold pot\\\`.
					> Command Help: <https://interpunct.info/help/customcommands/add>
					> Error Details: <https://interpunct.info/arg/backtick/unsafe>",
					]
				`);
			// the backticks need text after them on the same line, or the first word is the name
			expect(await run(s.general, s.owner, "ip!command add `my cmd`\nhi"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:success:<id>> Command added. Try it with \`ip!\\\`my\`",
				]
			`);
			expect(await stored(s.guild.id)).toMatchInlineSnapshot(`
				{
				  "\`my": {
				    "text": "cmd\`
				hi",
				    "type": "command",
				  },
				}
			`);
		});

		it("a | in the name shows in the reply", async () => {
			const s = setup();
			expect(await run(s.general, s.owner, "ip!command add a|b hi"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:success:<id>> Command added. Try it with \`ip!a|b\`",
				]
			`);
			expect(await stored(s.guild.id)).toMatchInlineSnapshot(`
				{
				  "a|b": {
				    "text": "hi",
				    "type": "command",
				  },
				}
			`);
		});

		it("a name with no text adds a command that replies with nothing", async () => {
			const s = setup();
			expect(await run(s.general, s.owner, "ip!command add empty"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:success:<id>> Command added. Try it with \`ip!empty\`",
				]
			`);
			expect(await stored(s.guild.id)).toMatchInlineSnapshot(`
				{
				  "empty": {
				    "text": "",
				    "type": "command",
				  },
				}
			`);
		});

		it("in DMs", async () => {
			const s = setup();
			const dm = t.discord.dmChannelFor(s.member);
			expect(await run(dm, s.member, "command add x y"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> This command cannot be used in a PM",
				]
			`);
			expect(await run(dm, s.member, "lists list"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> This command cannot be used in PMs!
				> **Support Server**: <https://interpunct.info/support>
				> **About this Error**: <https://interpunct.info/command-cannot-be-used-in-pms>",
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
				  "<@<user:member>>, <:error:<id>> This command cannot be used in a PM",
				]
			`);
			expect(await run(dm, s.member, "command remove x"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> This command cannot be used in a PM",
				]
			`);
		});
	});

	describe("command remove", () => {
		it("its aliases, and a name that doesn't exist", async () => {
			const s = setup();
			await run(s.general, s.owner, "ip!command add a x");
			await run(s.general, s.owner, "ip!command add b x");
			expect(await run(s.general, s.owner, "ip!lists remove a"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:success:<id>> List a removed.",
				]
			`);
			expect(await run(s.general, s.owner, "ip!list remove b"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:success:<id>> List b removed.",
				]
			`);
			expect(await run(s.general, s.owner, "ip!command remove c"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> There is no list named c. See a list of lists using \`ip!lists list\`.
				> More Info: <https://interpunct.info/lists>",
				]
			`);
			expect(await stored(s.guild.id)).toMatchInlineSnapshot(`{}`);
		});

		it("a name typed with capitals is found", async () => {
			const s = setup();
			await run(s.general, s.owner, "ip!command add faq read the faq");
			expect(await run(s.general, s.owner, "ip!command remove FAQ"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:success:<id>> List faq removed.",
				]
			`);
			expect(await stored(s.guild.id)).toEqual({});
		});

		it("requires Manage Server", async () => {
			const s = setup();
			expect(await run(s.general, s.member, "ip!command remove x"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> You need permisison to \`Manage Server\` to use this command",
				]
			`);
		});

		it("without a name", async () => {
			const s = setup();
			expect(await run(s.general, s.owner, "ip!command remove"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> There is no list named . See a list of lists using \`ip!lists list\`.
				> More Info: <https://interpunct.info/lists>",
				]
			`);
		});
	});

	describe("lists list", () => {
		it("shows commands' text (cut at 25 characters, without newlines), lists and panels; aliases", async () => {
			const s = setup();
			await run(s.general, s.owner, "ip!command add short hi");
			await run(
				s.general,
				s.owner,
				"ip!command add long a text that is\nlonger than twenty-five characters",
			);
			await run(
				s.general,
				s.owner,
				"ip!lists add maths https://pastebin.com/AbCd1234",
			);
			expect(await run(s.general, s.member, "ip!list lists"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>,  **Lists**:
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
			const s = setup();
			expect(await run(s.general, s.member, "ip!lists list"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>,  **Lists**:
					> *No lists yet. Create some with \`ip!lists add\`*",
					]
				`);
		});
	});

	describe("lists add / edit", () => {
		it("argument errors: no name, an unsafe name, a duplicate", async () => {
			const s = setup();
			expect(await run(s.general, s.owner, "ip!lists add"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> A list name and pastebin URL is required. For example: \`ip!lists add listname pastebin.com/NFuKYjUN\`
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
				  "<@<user:owner>>, <:error:<id>> List name must be safe",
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
				  "<@<user:owner>>, <:error:<id>> Command maths already exists, edit it with \`ip!lists edit maths https://pastebin.com/ZzZz9999\` or delete it with \`ip!command remove maths\`
				> More Info: <https://interpunct.info/lists>",
				]
			`);
			expect(await stored(s.guild.id)).toMatchInlineSnapshot(`
				{
				  "maths": {
				    "pastebin": "AbCd1234",
				    "type": "list",
				  },
				}
			`);
		});

		it("lists add refuses a built-in command's name", async () => {
			const s = setup();
			expect(
				await run(
					s.general,
					s.owner,
					"ip!lists add about https://pastebin.com/AbCd1234",
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> That command is already built into interpunct bot. Pick a different name.",
				]
			`);
		});

		it("lists edit turns a text command into a list", async () => {
			const s = setup();
			await run(s.general, s.owner, "ip!command add faq read the faq");
			await run(
				s.general,
				s.owner,
				"ip!lists edit faq https://pastebin.com/AbCd1234",
			);
			expect(await stored(s.guild.id)).toMatchInlineSnapshot(`
				{
				  "faq": {
				    "pastebin": "AbCd1234",
				    "type": "list",
				  },
				}
			`);
		});

		it("require Manage Server", async () => {
			const s = setup();
			expect(
				await run(
					s.general,
					s.member,
					"ip!lists add x https://pastebin.com/AbCd1234",
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> You need permisison to \`Manage Server\` to use this command",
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
				  "<@<user:member>>, <:error:<id>> You need permisison to \`Manage Server\` to use this command",
				]
			`);
		});
	});

	describe("using a quote list", () => {
		function withQuotes() {
			t.discord.external.set("pastebin.com/raw/AbCd1234", {
				body: QUOTES,
			});
		}

		it("single: each line is a quote; the name in any case; typing first", async () => {
			const s = setup();
			withQuotes();
			await run(
				s.general,
				s.owner,
				"ip!lists add maths https://pastebin.com/AbCd1234",
			);
			const start = t.discord.mark();
			expect(await run(s.general, s.member, "ip!MATHS single 3", 1200))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>,  ​ [embed] [{"color":3092790,"description":"*an anonymous quote with \\\\*markdown\\\\**","footer":{"text":"3/3"},"title":"Quote"}]",
					]
				`);
			expect(
				t.discord
					.callsSince(start)
					.map((c) => c.route)
					.filter((r) => r.startsWith("POST")),
			).toMatchInlineSnapshot(`
				[
				  "POST /channels/:channel_id/typing",
				  "POST /channels/:channel_id/messages",
				]
			`);
		});

		it("a longer word isn't the list; a number past the end is the last quote", async () => {
			const s = setup();
			withQuotes();
			await run(
				s.general,
				s.owner,
				"ip!lists add maths https://pastebin.com/AbCd1234",
			);
			expect(await run(s.general, s.member, "ip!mathsx"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> Command \`ip!mathsx\` not found. Type \`ip!help\` for a list of commands.",
				]
			`);
			expect(await run(s.general, s.member, "ip!maths 99", 1200))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>,  ​ [embed] [{"color":3092790,"description":"*an anonymous quote with \\\\*markdown\\\\**","footer":{"text":"3/3"},"title":"Quote"}]",
					]
				`);
		});

		it("quickread deletes the reply after a second", async () => {
			const s = setup();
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
					c.route ===
						"DELETE /channels/:channel_id/messages/:message_id" &&
					c.params.channel_id === s.general.id,
				{ after: start },
			);
			// the reply (with the quote's embed) goes, the user's message stays
			expect(
				t.discord.messages.get(del.params.message_id!)?.author.id,
			).toBe(t.discord.botUser.id);
			expect(reply.body.embeds).toHaveLength(1);
			expect(del.at - reply.at).toBeGreaterThanOrEqual(900);
		});

		it("lists stored by older versions: the quotes column and a bare pastebin id", async () => {
			const guild = t.discord.createGuild();
			const general = guild.addChannel("general");
			await t.bot.query(
				`insert into guilds (id, prefix, quotes, "searchablePastebins") values (?, 'ip!', 'AbCd1234', ?)`,
				[guild.id, JSON.stringify({ maths: "AbCd1234" })],
			);
			t.discord.deliverGuild(guild);
			withQuotes();
			expect(await run(general, guild.owner, "ip!quote 2", 1200))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>,  ​ [embed] [{"author":{"name":"Paul Halmos"},"color":3092790,"description":"*The only way to learn mathematics is to do mathematics.*","footer":{"text":"2/3"}}]",
					]
				`);
			expect(await run(general, guild.owner, "ip!maths 1", 1200))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>,  ​ [embed] [{"author":{"name":"Nicolaus Copernicus"},"color":3092790,"description":"*Mathematics is written for mathematicians.*","footer":{"text":"1/3"}}]",
					]
				`);
			expect(await run(general, guild.owner, "ip!lists list"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>,  **Lists**:
				> maths: <https://pastebin.com/AbCd1234>
				> quote: <https://pastebin.com/AbCd1234>",
				]
			`);
			// written back in today's shape, the quotes column's list included
			await run(general, guild.owner, "ip!command add hi hello");
			expect(await stored(guild.id)).toMatchInlineSnapshot(`
				{
				  "hi": {
				    "text": "hello",
				    "type": "command",
				  },
				  "maths": {
				    "pastebin": "AbCd1234",
				    "type": "list",
				  },
				  "quote": {
				    "pastebin": "AbCd1234",
				    "type": "list",
				  },
				}
			`);
		});

		it("a list without a pastebin id", async () => {
			const guild = t.discord.createGuild();
			const general = guild.addChannel("general");
			await t.bot.query(
				`insert into guilds (id, prefix, "searchablePastebins") values (?, 'ip!', ?)`,
				[guild.id, JSON.stringify({ empty: "" })],
			);
			t.discord.deliverGuild(guild);
			expect(await run(general, guild.owner, "ip!empty"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> The list empty does not exist.
				> More Info: <https://interpunct.info/lists>",
				]
			`);
		});

		it("custom commands don't run in DMs", async () => {
			const s = setup();
			const dm = t.discord.dmChannelFor(s.member);
			expect(await run(dm, s.member, "quote")).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> Command \`quote\` not found. Type \`help\` for a list of commands.",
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
			const member = t.discord.makeUser("member");
			guild.addMember(member);
			const roleId =
				opts.roleExists === false ? "1234567890123456" : cool.id;
			await t.bot.query(
				`insert into guilds (id, prefix, "searchablePastebins") values (?, 'ip!', ?)`,
				[
					guild.id,
					JSON.stringify({
						roles: { type: "sendpanel", guild_command_name: "rp" },
						gone: { type: "sendpanel", guild_command_name: "nope" },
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
				  "<@<user:owner>>,  **Lists**:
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
				  "<@<user:owner>>, <:error:<id>> Error displaying panel, it no longer exists. Named: [nope]. tell a server mod to do command /delete or something.",
				]
			`);
			expect(await run(s.general, s.member, "ip!roles"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> Error displaying a panel: You do not have permission to give people <@&<role:cool>> (@cool). You must have permission to Manage Roles and your highest role must be higher than the role you are trying to give.",
				]
			`);
			const s2 = await panelGuild({ roleExists: false });
			expect(await run(s2.general, s2.guild.owner, "ip!roles"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> Error displaying a panel: Role <@&1234567890123456> (@cool) does not exist on this server.",
				]
			`);
		});
	});
});
