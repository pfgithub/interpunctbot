import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { Perm } from "../harness/fake-discord";

const POST_MSG = "POST /channels/:channel_id/messages";

const QUOTES = [
	"Mathematics is written for mathematicians. - Nicolaus Copernicus",
	"",
	"The only way to learn mathematics is to do mathematics. - Paul Halmos",
	"",
	"an anonymous quote with *markdown*",
].join("\r\n");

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
		channel: ReturnType<typeof setup>["general"],
		user: any,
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
							JSON.stringify(t.discord.redact(c.body.embeds))
						: ""),
			);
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
				  "<@<user:member>>,  ​ [embed] [{"description":"*The only way to learn mathematics is to do mathematics.*","author":{"name":"Paul Halmos"},"footer":{"text":"2/3"},"color":3092790}]",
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
				  "<@<user:member>>,  ​ [embed] [{"description":"*The only way to learn mathematics is to do mathematics.*","author":{"name":"Paul Halmos"},"footer":{"text":"1/1"},"color":3092790}]",
				]
			`);
			expect(
				await run(s.general, s.member, "ip!maths nothingmatches", 1200),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>,  ​ [embed] [{"description":"*No results for nothingmatches.*","title":"Quote","footer":{"text":"1/1"},"color":3092790}]",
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
});
