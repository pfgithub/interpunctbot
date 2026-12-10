// Message tools (sendmsg / updatemsg read codes from the s.pfg.pw message
// creator; editmsg edits in a Discord modal; viewmsgsource), plus the remaining
// fun/info commands: vote2, members, userinfo, randomword, inspirobot, stats,
// time, vdb, notdev.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { Perm, type FakeChannel, type FakeGuild, type FakeMessage, type FakeUser } from "../harness/fake-discord";

const POST_MSG = "POST /channels/:channel_id/messages";
const EDIT_ROUTE = "PATCH /channels/:channel_id/messages/:message_id";
const EPHEMERAL = 1 << 6;

describe("message tools & info commands", () => {
	// bot timers 5× faster: randomword's 10 s window is 2 s
	const t = useBot({ timerScale: 5 });

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		return { guild, general, member, owner: guild.owner };
	}

	/** Run a command; returns the redacted contents of everything the bot posted in the channel. */
	async function run(channel: FakeChannel, user: FakeUser, cmd: string, settle = 150) {
		const start = t.discord.mark();
		t.discord.userSends(channel, user, cmd);
		await t.discord.waitForBotMessage(channel, { after: start });
		await new Promise(r => setTimeout(r, settle));
		return t.discord.callsSince(start, c => c.route === POST_MSG && c.params.channel_id === channel.id)
			.map(c => t.discord.redact(c.body.content ?? ""));
	}

	const linkTo = (guild: FakeGuild, msg: FakeMessage) =>
		`https://discord.com/channels/${guild.id}/${msg.channel_id}/${msg.id}`;

	/** s.pfg.pw/<code> redirects to the message creator with the message JSON in ?s=. */
	function stubMessageCode(code: string, text: string) {
		t.discord.external.set("s.pfg.pw/" + code, {
			status: 302, body: "",
			headers: { location: "https://pfg.pw/spoilerbot/spoiler?s=" + encodeURIComponent(JSON.stringify({ text })) },
		});
	}

	// ---------------------------------------------------------------- sendmsg

	describe("sendmsg", () => {
		it("without a code it links to the message creator", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			expect(await run(s.general, s.owner, "ip!sendmsg")).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>,  Create your message at <https://pfg.pw/sitepages/messagecreator>.",
				]
			`);
		});

		it("sends the message behind a code", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			stubMessageCode("Ab12", "hello **world**\nsecond line @everyone");
			const start = t.discord.mark();
			const out = await run(s.general, s.owner, "ip!sendmsg cAb12R");
			expect(out).toEqual(["hello **world**\nsecond line @everyone"]);
			// mentions are not parsed
			const call = t.discord.callsSince(start, c => c.route === POST_MSG)[0];
			expect(call.body.allowed_mentions).toMatchInlineSnapshot(`
				{
				  "parse": [],
				  "roles": [],
				  "users": [],
				}
			`);
		});

		it("a long message is split", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			stubMessageCode("Long1", ("word ".repeat(100) + "\n").repeat(5));
			const out = await run(s.general, s.owner, "ip!sendmsg cLong1R", 300);
			expect(out.length).toBe(2);
			expect(out.every(m => m.length <= 2000)).toBe(true);
		});

		it("malformed codes show usage", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			expect(await run(s.general, s.owner, "ip!sendmsg xAb12R")).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> Usage: \`ip!sendmsg\` (<https://interpunct.info/help/sendmsg>)",
				]
			`);
			expect(await run(s.general, s.owner, "ip!sendmsg cA-b1R")).toHaveLength(1);
			expect(t.discord.externalCalls.some(c => c.url.includes("A-b1"))).toBe(false);
		});

		it("shortener errors", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			t.discord.external.set("s.pfg.pw/NoLoc", { status: 200, body: "" });
			t.discord.external.set("s.pfg.pw/Other", { status: 302, body: "", headers: { location: "https://example.com/" } });
			expect(await run(s.general, s.owner, "ip!sendmsg cNoLocR")).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> Error 0x1fA4v43",
				]
			`);
			expect(await run(s.general, s.owner, "ip!sendmsg cOtherR")).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> Error 0x432na9f",
				]
			`);
		});

		it("needs Manage Messages in the channel", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			stubMessageCode("Ab12", "hi");
			expect(await run(s.general, s.member, "ip!sendmsg cAb12R")).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> You need permisison to \`Manage Messages\` to use this command",
				]
			`);
		});
	});

	// ---------------------------------------------------------------- updatemsg / editmsg / viewmsgsource

	describe("updatemsg", () => {
		async function botMessage(s: ReturnType<typeof setup>) {
			t.discord.deliverGuild(s.guild);
			await run(s.general, s.owner, "ip!cube");
			return t.discord.botMessagesIn(s.general).at(-1)!;
		}

		it("edits one of the bot's messages", async () => {
			const s = setup();
			const msg = await botMessage(s);
			stubMessageCode("Ed1", "edited text");
			const start = t.discord.mark();
			expect(await run(s.general, s.owner, `ip!updatemsg ${linkTo(s.guild, msg)} MEd1y`)).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:success:<id>> Edited!",
				]
			`);
			const edit = t.discord.callsSince(start, c => c.route === "PATCH /channels/:channel_id/messages/:message_id" && c.params.message_id === msg.id);
			expect(edit).toHaveLength(1);
			expect(msg.content).toBe("edited text");
		});

		it("refuses messages from other users", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const theirs = t.discord.userSends(s.general, s.member, "my message");
			stubMessageCode("Ed1", "edited text");
			expect(await run(s.general, s.owner, `ip!updatemsg ${linkTo(s.guild, theirs)} MEd1y`)).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> The message you linked was sent by <@<user:member>>, but I can only edit my own messages.",
				]
			`);
		});

		it("refuses users without Manage Messages there", async () => {
			const s = setup();
			const msg = await botMessage(s);
			stubMessageCode("Ed1", "edited text");
			expect(await run(s.general, s.member, `ip!updatemsg ${linkTo(s.guild, msg)} MEd1y`)).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> You need permission to Manage Messages in <#<channel:general>> in order to edit my message.",
				]
			`);
		});

		it("more than 2000 characters", async () => {
			const s = setup();
			const msg = await botMessage(s);
			stubMessageCode("Big", "x".repeat(2001));
			expect(await run(s.general, s.owner, `ip!updatemsg ${linkTo(s.guild, msg)} MBigy`)).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> I can't edit in more than 2000 characters.",
				]
			`);
		});
	});

	describe("editmsg / viewmsgsource", () => {
		/** A bot message in #general, and the reply to `ip!editmsg <link>` with its Edit button. */
		async function editPrompt(s: ReturnType<typeof setup>, cmd = "editmsg", msg?: FakeMessage) {
			t.discord.deliverGuild(s.guild);
			if (!msg) {
				await run(s.general, s.owner, "ip!cube");
				msg = t.discord.botMessagesIn(s.general).at(-1)!;
			}
			const out = await run(s.general, s.owner, `ip!${cmd} ${linkTo(s.guild, msg)}`);
			const prompt = t.discord.botMessagesIn(s.general).at(-1)!;
			const button = (prompt.components as any[])?.[0]?.components?.[0];
			return { msg, out, prompt, button };
		}
		/** Press Edit; returns the interaction response (a modal, or an error). */
		async function pressEdit(prompt: FakeMessage, user: FakeUser, customId: string) {
			const ix = t.discord.clickButton(prompt, user, customId);
			return await t.discord.waitForInteractionResponse(ix);
		}
		async function submit(s: ReturnType<typeof setup>, prompt: FakeMessage, user: FakeUser, customId: string, value: string) {
			const ix = t.discord.submitModal(s.general, user, customId, value, prompt);
			return await t.discord.waitForInteractionResponse(ix);
		}

		it("editmsg replies with an Edit button; it opens a modal with the message's text, and submitting edits it", async () => {
			const s = setup();
			const before = t.discord.externalCalls.length;
			const { msg, out, prompt, button } = await editPrompt(s);
			expect(out).toEqual(["<@<user:owner>>,  Press **Edit** to edit " + t.discord.redact(linkTo(s.guild, msg))]);
			expect(button).toEqual({ type: 2, style: 1, label: "Edit", custom_id: `EDITMSG|${s.general.id}|${msg.id}` });

			const modal = await pressEdit(prompt, s.owner, button.custom_id);
			expect(modal.type).toBe(9);
			expect(modal.data.custom_id).toBe(button.custom_id);
			expect(modal.data.title).toBe("Edit message");
			const input = modal.data.components[0].components[0];
			expect(input).toMatchObject({ type: 4, custom_id: "value", style: 2, max_length: 4000, required: true, value: msg.content });

			const start = t.discord.mark();
			const r = await submit(s, prompt, s.owner, button.custom_id, "edited @everyone");
			expect(t.discord.redact(r.data.content)).toBe("<:success:<id>> Edited!");
			expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
			expect(msg.content).toBe("edited @everyone");
			const edit = t.discord.callsSince(start, c => c.route === EDIT_ROUTE && c.params.message_id === msg.id);
			expect(edit).toHaveLength(1);
			expect(edit[0].body.allowed_mentions).toEqual({ parse: [] });
			// nothing leaves for a link shortener any more
			expect(t.discord.externalCalls.slice(before)).toEqual([]);
		});

		it("updatemsg without a code does the same", async () => {
			const s = setup();
			const { button } = await editPrompt(s, "updatemsg");
			expect(button.custom_id).toMatch(/^EDITMSG\|/);
		});

		it("editmsg refuses messages from other users and users without Manage Messages", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const theirs = t.discord.userSends(s.general, s.member, "my message");
			expect(await run(s.general, s.owner, `ip!editmsg ${linkTo(s.guild, theirs)}`)).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> The message you linked was sent by <@<user:member>>, but I can only edit my own messages.",
				]
			`);
			await run(s.general, s.owner, "ip!cube");
			const msg = t.discord.botMessagesIn(s.general).at(-1)!;
			expect(await run(s.general, s.member, `ip!editmsg ${linkTo(s.guild, msg)}`)).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> You need permission to Manage Messages in <#<channel:general>> in order to edit my message.",
				]
			`);
		});

		it("the button and the modal check the permission of whoever uses them", async () => {
			const s = setup();
			const { msg, prompt, button } = await editPrompt(s);
			const original = msg.content;
			const r = await pressEdit(prompt, s.member, button.custom_id);
			expect(r.type).toBe(4);
			expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
			expect(t.discord.redact(r.data.content)).toBe("<:error:<id>> You need permission to Manage Messages in <#<channel:general>> in order to edit my message.");
			// a hand-made submit is refused too
			const r2 = await submit(s, prompt, s.member, button.custom_id, "hijacked");
			expect(t.discord.redact(r2.data.content)).toBe("<:error:<id>> You need permission to Manage Messages in <#<channel:general>> in order to edit my message.");
			expect(msg.content).toBe(original);
		});

		it("more than 2000 characters", async () => {
			const s = setup();
			const { msg, prompt, button } = await editPrompt(s);
			const original = msg.content;
			const r = await submit(s, prompt, s.owner, button.custom_id, "x".repeat(2001));
			expect(t.discord.redact(r.data.content)).toBe("<:error:<id>> I can't edit in more than 2000 characters (that's 2001).");
			expect(msg.content).toBe(original);
		});

		it("a message longer than the editor holds", async () => {
			const s = setup();
			const long = t.discord.existingMessage(s.general, t.discord.botUser, "y".repeat(4001));
			const { prompt, button } = await editPrompt(s, "editmsg", long);
			const r = await pressEdit(prompt, s.owner, button.custom_id);
			expect(r.type).toBe(4);
			expect(t.discord.redact(r.data.content)).toBe("<:error:<id>> That message has 4001 characters, more than the editor holds (4000).");
		});

		it("the message was deleted before Edit was pressed", async () => {
			const s = setup();
			const { msg, prompt, button } = await editPrompt(s);
			t.discord.userDeletes(msg);
			const r = await pressEdit(prompt, s.owner, button.custom_id);
			expect(t.discord.redact(r.data.content)).toBe("<:error:<id>> I can't find that message any more.");
		});

		it("viewmsgsource works on anyone's message, and replies with the source as a file", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const theirs = t.discord.userSends(s.general, s.owner, "some **markdown**");
			const before = t.discord.externalCalls.length;
			const start = t.discord.mark();
			expect(await run(s.general, s.member, `ip!viewmsgsource ${linkTo(s.guild, theirs)}`)).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>,  Message source:",
				]
			`);
			const call = t.discord.callsSince(start, c => c.route === POST_MSG)[0];
			expect(call.body._files.map((f: any) => [f.filename, f.content])).toEqual([["source.md", "some **markdown**"]]);
			expect(t.discord.externalCalls.slice(before)).toEqual([]);
		});

		it("viewmsgsource needs read access to that channel", async () => {
			const s = setup();
			const hidden = s.guild.addChannel("hidden", { overwrites: [{ id: s.guild.id, type: 0, allow: 0n, deny: Perm.ViewChannel }] });
			t.discord.deliverGuild(s.guild);
			const secret = t.discord.userSends(hidden, s.owner, "secret");
			expect(await run(s.general, s.member, `ip!viewmsgsource ${linkTo(s.guild, secret)}`)).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> You need permission to Read Messages + Read Message History in <#<channel:hidden>> in order to view the message source..",
				]
			`);
		});
	});

	// ---------------------------------------------------------------- vote2

	describe("vote2", () => {
		it("reacts 👍 👎 on the user's own message", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const start = t.discord.mark();
			const msg = t.discord.userSends(s.general, s.member, "ip!vote2 tabs are better");
			await t.discord.waitForCall(c => c.route.endsWith("/reactions/:emoji/@me") && c.params.emoji === "👎", { after: start });
			expect(msg.reactions.map(r => r.emoji)).toEqual(["👍", "👎"]);
			expect(t.discord.callsSince(start, c => c.route === POST_MSG)).toEqual([]);
		});

		it("without a statement shows usage", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			expect(await run(s.general, s.member, "ip!vote2")).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> Usage: \`ip!vote2 <contraversial statement>\` (<https://interpunct.info/help/fun/vote2>)",
				]
			`);
		});
	});

	// ---------------------------------------------------------------- members / userinfo / stats

	describe("info", () => {
		it("members, with and without a role", async () => {
			const s = setup();
			const cool = s.guild.addRole("cool");
			const other = t.discord.makeUser("other");
			s.guild.addMember(other, [cool]);
			t.discord.deliverGuild(s.guild);
			// owner, bot, member, other
			expect(await run(s.general, s.member, "ip!members")).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>,  This server has 4 members",
				]
			`);
			expect(await run(s.general, s.member, "ip!members cool")).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>,  This server has 1 members with the role @cool (25.0%)",
				]
			`);
			// a member joining after delivery is counted
			s.guild.addMember(t.discord.makeUser("late"), [cool]);
			expect(await run(s.general, s.member, `ip!members <@&${cool.id}>`)).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>,  This server has 2 members with the role @cool (40.0%)",
				]
			`);
		});

		it("userinfo", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const [out] = await run(s.general, s.member, `ip!userinfo <@${s.owner.id}>`);
			expect(out.replace(/<t:\d+(:R)?>/g, "<t:…$1>")).toMatchInlineSnapshot(`
				"<@<user:member>>,  Info about <@<user:owner>>
				Joined discord <t:…:R> <t:…>
				Joined this server <t:…:R> <t:…>"
			`);
		});

		it("stats", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const start = t.discord.mark();
			const [out] = await run(s.general, s.member, "ip!stats", 400);
			expect(out.split("\n").map((l: string) => l.replace(/\d[\d,.:hms]*/g, "N"))).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>,  **Statistics**:",
				  "> **Servers**: N total, N on this shard (id N). Serving about N users.",
				  "> **Uptime**: N",
				  "> **Shards**: ",
				  "> **Handled in**: N",
				]
			`);
			// then edits in how long sending took
			const edit = t.discord.callsSince(start, c => c.method === "PATCH")[0];
			expect(edit.body.content).toMatch(/> \*\*Took\*\*: .* to send this message\.$/);
		});

		it("time", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const [out] = await run(s.general, s.member, "ip!time");
			expect(out).toMatch(/^<@<user:member>>, {2}<t:\d+>$/);
			expect(await run(s.general, s.member, "ip!time ET")).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> timezones are not implemented yet :(",
				]
			`);
		});

		it("vdb / notdev", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			expect(await run(s.general, s.member, "ip!vdb apropos word")).toMatchInlineSnapshot(`
				[
				  "\`\`\`
				GNU vdb (VDB) 2.4.1
				Copyright (C) 2019 Free Software Foundation, Inc.
				License GPLv3+: GNU GPL version 3 or later <http://gnu.org/licenses/gpl.html>
				This is free software: you are free to change and redistribute it.
				There is NO WARRANTY, to the extent permitted by law.
				Type "show copying" and "show warranty" for details.
				This VDB was configured as "x86_64-pc-btw-i-use-arch".
				Type "show configuration" for configuration details.
				For bug reporting instructions, please see:
				<http://www.gnu.org/software/vdb/bugs/>.
				Find the VDB manual and other documentation resources online at:
				    <http://www.gnu.org/software/vdb/documentation/>.

				For help, type "help".
				Type "apropos word" to search for commands related to "word".
				(vdb) apropos word
				if -- Execute nested commands once IF the conditional expression is non zero.
				while -- Execute nested commands WHILE the conditional expression is non zero.
				x -- Examine memory: x/FMT ADDRESS.
				(vdb) quit
				\`\`\`",
				]
			`);
			expect(await run(s.general, s.member, "ip!notdev")).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> Command \`notdev\` not found, type \`ip!botdev\` for a list of commands.",
				]
			`);
		});
	});

	// ---------------------------------------------------------------- randomword / inspirobot

	describe("randomword", () => {
		/** The word is only visible in the dummyimage.com URL the bot downloads. */
		async function startRandomWord(s: ReturnType<typeof setup>) {
			t.discord.external.set("dummyimage.com/*", { status: 200, contentType: "image/png", body: "PNG" });
			const before = t.discord.externalCalls.length;
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.member, "ip!randomword");
			const call = await t.discord.waitForBotMessage(s.general, { after: start });
			// the collector is listening once the bot starts "typing"
			await t.discord.waitForCall(c => c.route === "POST /channels/:channel_id/typing", { after: start });
			const img = t.discord.externalCalls.slice(before).find(c => c.url.includes("dummyimage.com"))!;
			const word = decodeURIComponent(img.url.split("&text=")[1]);
			return { call, word, start };
		}

		it("posts an image of the word; the first to type it wins", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const { call, word } = await startRandomWord(s);
			expect(call.body.content).toBe("Quick, type the word!");
			expect(call.body._files.map((f: any) => f.filename)).toEqual(["type.png"]);

			const mark = t.discord.mark();
			t.discord.userSends(s.general, s.owner, "not it");
			const guess = t.discord.userSends(s.general, s.owner, word.toUpperCase());
			const congrats = await t.discord.waitForBotMessage(s.general, { after: mark });
			expect(t.discord.redact(congrats.body.content).replace(/\d+ms/, "Nms")).toMatchInlineSnapshot(`"Congrats <@<user:owner>>, you typed it first in Nms. Here is your prize: 🏆"`);
			await t.discord.waitForCall(c => c.route.endsWith("/reactions/:emoji/@me") && c.params.message_id === guess.id, { after: mark });
			expect(guess.reactions.map(r => r.emoji)).toEqual(["🏆"]);
		});

		it("nobody types it within 10 (bot) seconds: the bot wins", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const { word, start } = await startRandomWord(s);
			await t.discord.waitForBotMessage(s.general, { after: start + 1, match: /I win/, timeout: 5_000 });
			const posted = t.discord.callsSince(start, c => c.route === POST_MSG).map(c => c.body.content);
			expect(posted.slice(1, 3)[0]).toBe(word);
			expect(posted[2]).toMatch(/^Ha! I win\nMy trophy collection: 🏆+$/);
		});

		it("a custom word only works from the slash command", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			expect(await run(s.general, s.member, "ip!randomword banana")).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> Usage: \`ip!randomword\` (<https://interpunct.info/help/fun/randomword>)",
				]
			`);
		});
	});

	it("inspirobot posts the generated image", async () => {
		const s = setup();
		t.discord.deliverGuild(s.guild);
		t.discord.external.set("inspirobot.me/api?generate=true", { status: 200, body: "https://generated.inspirobot.me/a/abc.jpg" });
		t.discord.external.set("generated.inspirobot.me/a/abc.jpg", { status: 200, contentType: "image/jpeg", body: "JPEG" });
		const start = t.discord.mark();
		t.discord.userSends(s.general, s.member, "ip!inspireme");
		const call = await t.discord.waitForBotMessage(s.general, { after: start });
		expect(t.discord.redact(call.body.content)).toMatchInlineSnapshot(`"<@<user:member>>,  ​"`);
		expect(call.body._files.map((f: any) => [f.filename, f.content])).toEqual([["inspiration.png", "JPEG"]]);
	});
});
