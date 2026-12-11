// Message tools (sendmsg writes and editmsg/updatemsg edit in a Discord modal;
// viewmsgsource), plus the remaining
// fun/info commands: members, userinfo, randomword, inspirobot, stats,
// time, vdb, notdev.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import {
	Perm,
	type FakeChannel,
	type FakeGuild,
	type FakeMessage,
	type FakeUser,
} from "../harness/fake-discord";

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
			.map((c) => t.discord.redact(c.body.content ?? ""));
	}

	const linkTo = (guild: FakeGuild, msg: FakeMessage) =>
		`https://discord.com/channels/${guild.id}/${msg.channel_id}/${msg.id}`;

	// ---------------------------------------------------------------- sendmsg

	describe("sendmsg", () => {
		/** `ip!sendmsg`: the reply and its Write button. */
		async function prompt(
			s: ReturnType<typeof setup>,
			cmd = "ip!sendmsg",
			user = s.owner,
		) {
			const out = await run(s.general, user, cmd);
			const msg = t.discord.botMessagesIn(s.general).at(-1)!;
			return {
				out,
				msg,
				button: (msg.components as any[])?.[0]?.components?.[0],
			};
		}
		async function submit(
			s: ReturnType<typeof setup>,
			msg: FakeMessage,
			user: FakeUser,
			values: string[],
		) {
			const start = t.discord.mark();
			const ix = t.discord.submitModal(
				s.general,
				user,
				"SENDMSG",
				values,
				msg,
			);
			const r = await t.discord.waitForInteractionResponse(ix);
			const sent = t.discord.callsSince(
				start,
				(c) =>
					c.route === POST_MSG &&
					c.params.channel_id === s.general.id,
			);
			return { r, sent };
		}

		it("replies with a Write button that opens a modal; submitting sends the message, without pings", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const { out, msg, button } = await prompt(s);
			expect(out).toEqual([
				"<@<user:owner>>,  Press **Write** to write your message; I'll send it in this channel.",
			]);
			expect(button).toEqual({
				type: 2,
				style: 1,
				label: "Write",
				custom_id: "#0#SENDMSG",
			});

			const ix = t.discord.clickButton(msg, s.owner, "SENDMSG");
			const modal = await t.discord.waitForInteractionResponse(ix);
			expect(modal.type).toBe(9);
			expect(modal.data.custom_id).toBe("SENDMSG");
			expect(
				modal.data.components.map((row: any) => [
					row.components[0].custom_id,
					row.components[0].max_length,
					row.components[0].required,
				]),
			).toEqual([["value", 2000, true]]);

			const { r, sent } = await submit(s, msg, s.owner, [
				"hello **world**\nsecond line @everyone",
			]);
			expect(t.discord.redact(r.data.content)).toBe(
				"<:success:<id>> Sent!",
			);
			expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
			expect(sent.map((c) => c.body.content)).toEqual([
				"hello **world**\nsecond line @everyone",
			]);
			expect(sent[0]!.body.allowed_mentions).toEqual({
				parse: [],
				roles: [],
				users: [],
			});
		});

		it("more than one message's 2000 characters is refused", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const { msg } = await prompt(s);
			const { r, sent } = await submit(s, msg, s.owner, [
				"y".repeat(2001),
			]);
			expect(t.discord.redact(r.data.content)).toBe(
				"<:error:<id>> A message can have at most 2000 characters (that's 2001).",
			);
			expect(sent).toEqual([]);
		});

		it("an empty message is refused", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const { msg } = await prompt(s);
			const { r, sent } = await submit(s, msg, s.owner, ["  \n "]);
			expect(t.discord.redact(r.data.content)).toBe(
				"<:error:<id>> The message is empty.",
			);
			expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
			expect(sent).toEqual([]);
		});

		it("needs Manage Messages in the channel: for the command, the button and the submit", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			expect((await prompt(s, "ip!sendmsg", s.member)).out)
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> You need permisison to \`Manage Messages\` to use this command",
				]
			`);
			const { msg } = await prompt(s);
			const ix = t.discord.clickButton(msg, s.member, "SENDMSG");
			const r = await t.discord.waitForInteractionResponse(ix);
			expect(r.type).toBe(4);
			expect(t.discord.redact(r.data.content)).toBe(
				"<:error:<id>> You need permisison to `Manage Messages` to use this command",
			);
			const { r: r2, sent } = await submit(s, msg, s.member, ["sneaky"]);
			expect(t.discord.redact(r2.data.content)).toBe(
				"<:error:<id>> You need permisison to `Manage Messages` to use this command",
			);
			expect(sent).toEqual([]);
		});

		it("a message-creator code is no longer supported; it offers the editor instead", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const before = t.discord.externalCalls.length;
			const { out, button } = await prompt(s, "ip!sendmsg cAb12R");
			expect(out).toEqual([
				"<@<user:owner>>,  Message-creator codes are no longer supported. Press **Write** to write your message; I'll send it in this channel.",
			]);
			expect(button.custom_id).toBe("#0#SENDMSG");
			expect(t.discord.externalCalls.slice(before)).toEqual([]);
		});
	});

	// ---------------------------------------------------------------- updatemsg / editmsg / viewmsgsource

	describe("updatemsg", () => {
		async function botMessage(s: ReturnType<typeof setup>) {
			t.discord.deliverGuild(s.guild);
			await run(s.general, s.owner, "ip!cube");
			return t.discord.botMessagesIn(s.general).at(-1)!;
		}

		it("a leftover code: codes are no longer supported, and it offers the Edit button", async () => {
			const s = setup();
			const msg = await botMessage(s);
			const before = t.discord.externalCalls.length;
			expect(
				await run(
					s.general,
					s.owner,
					`ip!updatemsg ${linkTo(s.guild, msg)} MEd1y`,
				),
			).toEqual([
				"<@<user:owner>>,  Message-creator codes are no longer supported. Press **Edit** to edit " +
					t.discord.redact(linkTo(s.guild, msg)),
			]);
			const button = (
				t.discord.botMessagesIn(s.general).at(-1)!.components as any[]
			)[0].components[0];
			expect(button.custom_id).toBe(
				`#0#EDITMSG|${s.general.id}|${msg.id}`,
			);
			expect(t.discord.externalCalls.slice(before)).toEqual([]);
		});

		it("refuses messages from other users", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const theirs = t.discord.userSends(
				s.general,
				s.member,
				"my message",
			);
			expect(
				await run(
					s.general,
					s.owner,
					`ip!updatemsg ${linkTo(s.guild, theirs)}`,
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> The message you linked was sent by <@<user:member>>, but I can only edit my own messages.",
				]
			`);
		});

		it("refuses users without Manage Messages there", async () => {
			const s = setup();
			const msg = await botMessage(s);
			expect(
				await run(
					s.general,
					s.member,
					`ip!updatemsg ${linkTo(s.guild, msg)}`,
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> You need permission to Manage Messages in <#<channel:general>> in order to edit my message.",
				]
			`);
		});
	});

	describe("editmsg / viewmsgsource", () => {
		/** A bot message in #general, and the reply to `ip!editmsg <link>` with its Edit button. */
		async function editPrompt(
			s: ReturnType<typeof setup>,
			cmd = "editmsg",
			msg?: FakeMessage,
		) {
			t.discord.deliverGuild(s.guild);
			if (!msg) {
				await run(s.general, s.owner, "ip!cube");
				msg = t.discord.botMessagesIn(s.general).at(-1)!;
			}
			const out = await run(
				s.general,
				s.owner,
				`ip!${cmd} ${linkTo(s.guild, msg)}`,
			);
			const prompt = t.discord.botMessagesIn(s.general).at(-1)!;
			const button = (prompt.components as any[])?.[0]?.components?.[0];
			return { msg, out, prompt, button };
		}
		/** Press Edit; returns the interaction response (a modal, or an error). */
		async function pressEdit(
			prompt: FakeMessage,
			user: FakeUser,
			customId: string,
		) {
			const ix = t.discord.clickButton(prompt, user, customId);
			return await t.discord.waitForInteractionResponse(ix);
		}
		async function submit(
			s: ReturnType<typeof setup>,
			prompt: FakeMessage,
			user: FakeUser,
			customId: string,
			value: string,
		) {
			const ix = t.discord.submitModal(
				s.general,
				user,
				customId,
				value,
				prompt,
			);
			return await t.discord.waitForInteractionResponse(ix);
		}

		it("editmsg replies with an Edit button; it opens a modal with the message's text, and submitting edits it", async () => {
			const s = setup();
			const before = t.discord.externalCalls.length;
			const { msg, out, prompt, button } = await editPrompt(s);
			expect(out).toEqual([
				"<@<user:owner>>,  Press **Edit** to edit " +
					t.discord.redact(linkTo(s.guild, msg)),
			]);
			expect(button).toEqual({
				type: 2,
				style: 1,
				label: "Edit",
				custom_id: `#0#EDITMSG|${s.general.id}|${msg.id}`,
			});

			const modal = await pressEdit(prompt, s.owner, button.custom_id);
			expect(modal.type).toBe(9);
			// the modal's custom_id is the button's without its position (#0#)
			expect(modal.data.custom_id).toBe(
				`EDITMSG|${s.general.id}|${msg.id}`,
			);
			expect(modal.data.title).toBe("Edit message");
			const input = modal.data.components[0].components[0];
			expect(input).toMatchObject({
				type: 4,
				custom_id: "value",
				style: 2,
				max_length: 4000,
				required: true,
				value: msg.content,
			});

			const start = t.discord.mark();
			const r = await submit(
				s,
				prompt,
				s.owner,
				button.custom_id,
				"edited @everyone",
			);
			expect(t.discord.redact(r.data.content)).toBe(
				"<:success:<id>> Edited!",
			);
			expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
			expect(msg.content).toBe("edited @everyone");
			const edit = t.discord.callsSince(
				start,
				(c) => c.route === EDIT_ROUTE && c.params.message_id === msg.id,
			);
			expect(edit).toHaveLength(1);
			expect(edit[0]!.body.allowed_mentions).toEqual({
				parse: [],
				users: [],
				roles: [],
			});
			// only the text: the message keeps its embeds and buttons
			expect(edit[0]!.body).not.toHaveProperty("components");
			expect(edit[0]!.body).not.toHaveProperty("embeds");
			// nothing leaves for a link shortener any more
			expect(t.discord.externalCalls.slice(before)).toEqual([]);
		});

		it("updatemsg without a code does the same", async () => {
			const s = setup();
			const { button } = await editPrompt(s, "updatemsg");
			expect(button.custom_id).toMatch(/^#0#EDITMSG\|/);
		});

		it("editmsg refuses messages from other users and users without Manage Messages", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const theirs = t.discord.userSends(
				s.general,
				s.member,
				"my message",
			);
			expect(
				await run(
					s.general,
					s.owner,
					`ip!editmsg ${linkTo(s.guild, theirs)}`,
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> The message you linked was sent by <@<user:member>>, but I can only edit my own messages.",
				]
			`);
			await run(s.general, s.owner, "ip!cube");
			const msg = t.discord.botMessagesIn(s.general).at(-1)!;
			expect(
				await run(
					s.general,
					s.member,
					`ip!editmsg ${linkTo(s.guild, msg)}`,
				),
			).toMatchInlineSnapshot(`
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
			expect(t.discord.redact(r.data.content)).toBe(
				"<:error:<id>> You need permission to Manage Messages in <#<channel:general>> in order to edit my message.",
			);
			// a hand-made submit is refused too
			const r2 = await submit(
				s,
				prompt,
				s.member,
				button.custom_id,
				"hijacked",
			);
			expect(t.discord.redact(r2.data.content)).toBe(
				"<:error:<id>> You need permission to Manage Messages in <#<channel:general>> in order to edit my message.",
			);
			expect(msg.content).toBe(original);
		});

		it("more than 2000 characters", async () => {
			const s = setup();
			const { msg, prompt, button } = await editPrompt(s);
			const original = msg.content;
			const r = await submit(
				s,
				prompt,
				s.owner,
				button.custom_id,
				"x".repeat(2001),
			);
			expect(t.discord.redact(r.data.content)).toBe(
				"<:error:<id>> I can't edit in more than 2000 characters (that's 2001).",
			);
			expect(msg.content).toBe(original);
		});

		it("a message longer than the editor holds", async () => {
			const s = setup();
			const long = t.discord.existingMessage(
				s.general,
				t.discord.botUser,
				"y".repeat(4001),
			);
			const { prompt, button } = await editPrompt(s, "editmsg", long);
			const r = await pressEdit(prompt, s.owner, button.custom_id);
			expect(r.type).toBe(4);
			expect(t.discord.redact(r.data.content)).toBe(
				"<:error:<id>> That message has 4001 characters, more than the editor holds (4000).",
			);
		});

		it("the message was deleted before Edit was pressed", async () => {
			const s = setup();
			const { msg, prompt, button } = await editPrompt(s);
			t.discord.userDeletes(msg);
			const r = await pressEdit(prompt, s.owner, button.custom_id);
			expect(t.discord.redact(r.data.content)).toBe(
				"<:error:<id>> I can't find that message any more.",
			);
		});

		it("a message with only an embed opens an empty editor", async () => {
			const s = setup();
			const embedOnly = t.discord.existingMessage(
				s.general,
				t.discord.botUser,
				"",
			);
			embedOnly.embeds = [{ title: "card" }];
			const { prompt, button } = await editPrompt(
				s,
				"editmsg",
				embedOnly,
			);
			const modal = await pressEdit(prompt, s.owner, button.custom_id);
			expect(modal.type).toBe(9);
			expect(modal.data.components[0].components[0]).toEqual({
				type: 4,
				custom_id: "value",
				style: 2,
				label: "Message",
				min_length: 1,
				max_length: 4000,
				required: true,
			});
		});

		it("a malformed Edit button or modal: the message can't be found", async () => {
			const s = setup();
			const { prompt } = await editPrompt(s);
			for (const id of ["EDITMSG", "EDITMSG|1|", "EDITMSG|123|456"]) {
				const r = await pressEdit(prompt, s.owner, id);
				expect(t.discord.redact(r.data.content)).toBe(
					"<:error:<id>> I can't find that message any more.",
				);
				const r2 = await submit(s, prompt, s.owner, id, "x");
				expect(t.discord.redact(r2.data.content)).toBe(
					"<:error:<id>> I can't find that message any more.",
				);
			}
		});

		it("message links that don't lead to a message", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const other = t.discord.createGuild();
			const elsewhere = other.addChannel("elsewhere");
			t.discord.deliverGuild(other);
			const theirs = t.discord.userSends(elsewhere, other.owner, "hi");
			const replies: string[] = [];
			for (const link of [
				"",
				"nonsense",
				`https://discord.com/channels/${s.guild.id}/${s.general.id}`,
				linkTo(other, theirs),
				`https://discord.com/channels/${s.guild.id}/123456789012345678/123456789012345678`,
				`https://discord.com/channels/${s.guild.id}/${s.general.id}/123456789012345678`,
			])
				replies.push(
					...(await run(s.general, s.owner, `ip!editmsg ${link}`)),
				);
			replies.push(
				...(await run(
					s.general,
					s.owner,
					`ip!viewmsgsource https://discord.com/channels/${s.guild.id}/${s.general.id}/123456789012345678`,
				)),
			);
			expect(replies).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> Usage: \`ip!editmsg <message link>\`
				I need a link to a message he​re. Right-click the message, pick Copy Message Link, and paste it.

				More info\\: - Message links: \`ip!help /arg/message\` — Give a message by its link.
				> Command Help: <https://interpunct.info/help/editmsg>
				> Error Details: <https://interpunct.info/arg/message/not-found>",
				  "<@<user:owner>>, <:error:<id>> Usage: \`ip!editmsg <message link>\`
				I need a link to a message he​re. Right-click the message, pick Copy Message Link, and paste it.

				More info\\: - Message links: \`ip!help /arg/message\` — Give a message by its link.
				> Command Help: <https://interpunct.info/help/editmsg>
				> Error Details: <https://interpunct.info/arg/message/not-found>",
				  "<@<user:owner>>, <:error:<id>> Usage: \`ip!editmsg <message link>\`
				I need a link to a message he​re. Right-click the message, pick Copy Message Link, and paste it.

				More info\\: - Message links: \`ip!help /arg/message\` — Give a message by its link.
				> Command Help: <https://interpunct.info/help/editmsg>
				> Error Details: <https://interpunct.info/arg/message/not-found>",
				  "<@<user:owner>>, <:error:<id>> Usage: \`ip!editmsg <message link>\`
				That message is on another server. Link a message from this server.

				More info\\: - Message links: \`ip!help /arg/message\` — Give a message by its link.
				> Command Help: <https://interpunct.info/help/editmsg>
				> Error Details: <https://interpunct.info/arg/message/different-server>",
				  "<@<user:owner>>, <:error:<id>> Usage: \`ip!editmsg <message link>\`
				I could not find the channel <#<id>>. Maybe I don't have permission to view it?
				> Command Help: <https://interpunct.info/help/editmsg>",
				  "<@<user:owner>>, <:error:<id>> Usage: \`ip!editmsg <message link>\`
				I could not find the message you linked in <#<channel:general>>. Maybe I don't have permission to view it? Make sure I have permission to Read Messages and View Message History.
				> Command Help: <https://interpunct.info/help/editmsg>",
				  "<@<user:owner>>, <:error:<id>> Usage: \`ip!viewmsgsource <message link>\`
				I could not find the message you linked in <#<channel:general>>. Maybe I don't have permission to view it? Make sure I have permission to Read Messages and View Message History.
				> Command Help: <https://interpunct.info/help/viewmsgsource>",
				]
			`);
		});

		it("viewmsgsource works on anyone's message, and replies with the source as a file", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const theirs = t.discord.userSends(
				s.general,
				s.owner,
				"some **markdown**",
			);
			const before = t.discord.externalCalls.length;
			const start = t.discord.mark();
			expect(
				await run(
					s.general,
					s.member,
					`ip!viewmsgsource ${linkTo(s.guild, theirs)}`,
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>,  Message source:",
				]
			`);
			const call = t.discord.callsSince(
				start,
				(c) => c.route === POST_MSG,
			)[0]!;
			expect(
				call.body._files.map((f: any) => [f.filename, f.content]),
			).toEqual([["source.md", "some **markdown**"]]);
			expect(t.discord.externalCalls.slice(before)).toEqual([]);
		});

		it("viewmsgsource needs read access to that channel", async () => {
			const s = setup();
			// the bot may read #hidden, the member may not (the bot only gets messages from channels
			// it can see; it doesn't keep other people's messages, so it fetches this one)
			const hidden = s.guild.addChannel("hidden", {
				overwrites: [
					{
						id: s.guild.id,
						type: 0,
						allow: 0n,
						deny: Perm.ViewChannel,
					},
					{
						id: t.discord.botUser.id,
						type: 1,
						allow: Perm.ViewChannel | Perm.ReadMessageHistory,
						deny: 0n,
					},
				],
			});
			t.discord.deliverGuild(s.guild);
			const secret = t.discord.userSends(hidden, s.owner, "secret");
			expect(
				await run(
					s.general,
					s.member,
					`ip!viewmsgsource ${linkTo(s.guild, secret)}`,
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> You need permission to Read Messages + Read Message History in <#<channel:hidden>> in order to view the message source..",
				]
			`);
		});
	});

	it("the message tools in DMs", async () => {
		const s = setup();
		t.discord.deliverGuild(s.guild);
		const msg = t.discord.userSends(s.general, s.owner, "hi");
		const dm = t.discord.dmChannelFor(s.owner);
		const replies: string[] = [];
		for (const cmd of [
			"ip!sendmsg",
			`ip!editmsg ${linkTo(s.guild, msg)}`,
			`ip!updatemsg ${linkTo(s.guild, msg)}`,
			`ip!viewmsgsource ${linkTo(s.guild, msg)}`,
		])
			replies.push(...(await run(dm, s.owner, cmd)));
		expect(replies).toMatchInlineSnapshot(`
			[
			  "<@<user:owner>>, <:error:<id>> This command cannot be used in a PM",
			  "<@<user:owner>>, <:error:<id>> Usage: \`editmsg <message link>\`
			That message is on another server. Link a message from this server.

			More info\\: - Message links: \`help /arg/message\` — Give a message by its link.
			> Command Help: <https://interpunct.info/help/editmsg>
			> Error Details: <https://interpunct.info/arg/message/different-server>",
			  "<@<user:owner>>, <:error:<id>> Usage: \`updatemsg <message link>\`
			That message is on another server. Link a message from this server.

			More info\\: - Message links: \`help /arg/message\` — Give a message by its link.
			> Command Help: <https://interpunct.info/help/updatemsg>
			> Error Details: <https://interpunct.info/arg/message/different-server>",
			  "<@<user:owner>>, <:error:<id>> Usage: \`viewmsgsource <message link>\`
			That message is on another server. Link a message from this server.

			More info\\: - Message links: \`help /arg/message\` — Give a message by its link.
			> Command Help: <https://interpunct.info/help/viewmsgsource>
			> Error Details: <https://interpunct.info/arg/message/different-server>",
			]
		`);
	});

	describe("/msgs send | edit | source", () => {
		const sub = (name: string, options: unknown[] = []) => [
			{ type: 1, name, options },
		];
		const link = (name: string, value: string) => ({
			type: 3,
			name,
			value,
		});
		async function slash(
			s: ReturnType<typeof setup>,
			user: FakeUser,
			name: string,
			options: unknown[] = [],
		) {
			const ix = t.discord.slashCommand(
				s.general,
				user,
				"msgs",
				sub(name, options),
			);
			return await t.discord.waitForInteractionResponse(ix);
		}

		it("send opens the Write modal directly", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const r = await slash(s, s.owner, "send");
			expect(r.type).toBe(9);
			expect(r.data.custom_id).toBe("SENDMSG");
			expect(r.data.components).toHaveLength(1);
			// and the submit sends it
			const start = t.discord.mark();
			const ix = t.discord.submitModal(s.general, s.owner, "SENDMSG", [
				"from the slash command",
			]);
			const done = await t.discord.waitForInteractionResponse(ix);
			expect(t.discord.redact(done.data.content)).toBe(
				"<:success:<id>> Sent!",
			);
			expect(
				t.discord
					.callsSince(start, (c) => c.route === POST_MSG)
					.map((c) => c.body.content),
			).toEqual(["from the slash command"]);
		});

		it("send needs Manage Messages", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const r = await slash(s, s.member, "send");
			expect(r.type).toBe(4);
			expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
			expect(t.discord.redact(r.data.content)).toContain(
				"Manage Messages",
			);
		});

		it("edit opens the Edit modal prefilled with the message", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			await run(s.general, s.owner, "ip!cube");
			const msg = t.discord.botMessagesIn(s.general).at(-1)!;
			const r = await slash(s, s.owner, "edit", [
				link("message_link", linkTo(s.guild, msg)),
			]);
			expect(r.type).toBe(9);
			expect(r.data.custom_id).toBe(`EDITMSG|${s.general.id}|${msg.id}`);
			expect(r.data.components[0].components[0].value).toBe(msg.content);
		});

		it("edit checks the link and the permission", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			await run(s.general, s.owner, "ip!cube");
			const mine = t.discord.botMessagesIn(s.general).at(-1)!;
			const theirs = t.discord.userSends(
				s.general,
				s.member,
				"my message",
			);
			const replies: string[] = [];
			for (const [user, value] of [
				[s.owner, "not a link"],
				[s.owner, linkTo(s.guild, theirs)],
				[s.member, linkTo(s.guild, mine)],
			] as const) {
				const r = await slash(s, user, "edit", [
					link("message_link", value),
				]);
				expect(r.type).toBe(4);
				expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
				replies.push(t.discord.redact(r.data.content));
			}
			expect(replies).toMatchInlineSnapshot(`
				[
				  "<:error:<id>> Usage: \`/msgs edit message_link:<message link>\`
				I need a link to a message he​re. Right-click the message, pick Copy Message Link, and paste it.

				More info\\: - Message links: \`/help command:/arg/message\` — Give a message by its link.
				> Command Help: <https://interpunct.info/help/editmsg>
				> Error Details: <https://interpunct.info/arg/message/not-found>",
				  "<:error:<id>> The message you linked was sent by <@<user:member>>, but I can only edit my own messages.",
				  "<:error:<id>> You need permission to Manage Messages in <#<channel:general>> in order to edit my message.",
				]
			`);
		});

		it("registers /msgs with these options", async () => {
			await t.bot.waitForOutput(/Slash commands up to date!/);
			const posted = t.discord.calls.find(
				(c) =>
					c.route === "POST /applications/:app/commands" &&
					c.body.name === "msgs",
			);
			// as the sync compares it with Discord's copy (SlashCommandManager.ts normalizeSCO):
			// null, false and [] are the same as leaving the field out
			const normalized = JSON.parse(
				JSON.stringify(posted?.body),
				(_k, v) =>
					v == null ||
					v === false ||
					(Array.isArray(v) && v.length === 0)
						? undefined
						: v,
			);
			expect(normalized).toMatchSnapshot();
		});

		it("source needs read access to that channel", async () => {
			const s = setup();
			const hidden = s.guild.addChannel("hidden", {
				overwrites: [
					{
						id: s.guild.id,
						type: 0,
						allow: 0n,
						deny: Perm.ViewChannel,
					},
				],
			});
			t.discord.deliverGuild(s.guild);
			const secret = t.discord.userSends(hidden, s.owner, "secret");
			const r = await slash(s, s.member, "source", [
				link("message_link", linkTo(s.guild, secret)),
			]);
			expect(r.type).toBe(4);
			expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(`
				"<:error:<id>> Usage: \`/msgs source message_link:<message link>\`
				I could not find the message you linked in <#<channel:hidden>>. Maybe I don't have permission to view it? Make sure I have permission to Read Messages and View Message History.
				> Command Help: <https://interpunct.info/help/viewmsgsource>"
			`);
		});

		it("source answers privately with the source file", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const theirs = t.discord.userSends(
				s.general,
				s.owner,
				"some **markdown**",
			);
			const start = t.discord.mark();
			const r = await slash(s, s.member, "source", [
				link("message_link", linkTo(s.guild, theirs)),
			]);
			expect(r.type).toBe(4);
			expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
			expect(r.data.content).toBe("Message source:");
			const call = t.discord.callsSince(start, (c) =>
				c.route.endsWith("/callback"),
			)[0]!;
			expect(
				call.body._files.map((f: any) => [f.filename, f.content]),
			).toEqual([["source.md", "some **markdown**"]]);
		});
	});

	describe("the right-click menu (Apps → interpunct)", () => {
		async function menu(
			s: ReturnType<typeof setup>,
			msg: FakeMessage,
			user: FakeUser,
		) {
			const ix = t.discord.messageCommand(msg, user, "interpunct");
			const r = await t.discord.waitForInteractionResponse(ix);
			expect(r.type).toBe(4);
			expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
			const buttons = (r.data.components ?? []).flatMap(
				(row: any) => row.components,
			);
			return { r, buttons, labels: buttons.map((b: any) => b.label) };
		}
		/** Press a menu button (the menu is ephemeral, so the click carries the target message instead). */
		async function press(msg: FakeMessage, user: FakeUser, button: any) {
			const ix = t.discord.clickButton(msg, user, button.custom_id);
			return await t.discord.waitForInteractionResponse(ix);
		}

		it("is the only message command registered", async () => {
			const messageCommands = [
				...t.discord.registeredCommands.values(),
			].filter((c) => c.type === 3);
			expect(messageCommands.map((c) => c.name)).toEqual(["interpunct"]);
		});

		it("on my message: Edit and View source; Edit opens the modal and the submit edits", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			await run(s.general, s.owner, "ip!cube");
			const msg = t.discord.botMessagesIn(s.general).at(-1)!;
			const { r, labels, buttons } = await menu(s, msg, s.owner);
			expect(labels).toEqual(["Edit", "View source"]);
			expect(t.discord.redact(r.data.content)).toBe(
				"What do you want to do with " +
					t.discord.redact(linkTo(s.guild, msg)) +
					"?",
			);

			const modal = await press(msg, s.owner, buttons[0]);
			expect(modal.type).toBe(9);
			expect(modal.data.custom_id).toBe(
				`EDITMSG|${s.general.id}|${msg.id}`,
			);
			expect(modal.data.components[0].components[0].value).toBe(
				msg.content,
			);
			const ix = t.discord.submitModal(
				s.general,
				s.owner,
				modal.data.custom_id,
				"edited from the menu",
			);
			const done = await t.discord.waitForInteractionResponse(ix);
			expect(t.discord.redact(done.data.content)).toBe(
				"<:success:<id>> Edited!",
			);
			expect(msg.content).toBe("edited from the menu");
		});

		it("on someone else's message, or without Manage Messages: only View source", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const theirs = t.discord.userSends(
				s.general,
				s.member,
				"some **markdown**",
			);
			expect((await menu(s, theirs, s.owner)).labels).toEqual([
				"View source",
			]);
			await run(s.general, s.owner, "ip!cube");
			const mine = t.discord.botMessagesIn(s.general).at(-1)!;
			expect((await menu(s, mine, s.member)).labels).toEqual([
				"View source",
			]);

			const { buttons } = await menu(s, theirs, s.member);
			const start = t.discord.mark();
			const r = await press(theirs, s.member, buttons[0]);
			expect(r.data.content).toBe("Message source:");
			expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
			const call = t.discord.callsSince(start, (c) =>
				c.route.endsWith("/callback"),
			)[0]!;
			expect(
				call.body._files.map((f: any) => [f.filename, f.content]),
			).toEqual([["source.md", "some **markdown**"]]);
		});

		it("registers the message command", async () => {
			await t.bot.waitForOutput(/Slash commands up to date!/);
			const posted = t.discord.calls.find(
				(c) =>
					c.route === "POST /applications/:app/commands" &&
					c.body.name === "interpunct",
			);
			expect(posted?.body).toMatchInlineSnapshot(`
				{
				  "default_member_permissions": null,
				  "description": "",
				  "name": "interpunct",
				  "type": 3,
				}
			`);
		});

		it("nothing applies: says so", async () => {
			const s = setup();
			const noHistory = s.guild.addChannel("nohistory", {
				overwrites: [
					{
						id: s.guild.id,
						type: 0,
						allow: 0n,
						deny: Perm.ReadMessageHistory,
					},
					{
						id: t.discord.botUser.id,
						type: 1,
						allow: Perm.ViewChannel | Perm.ReadMessageHistory,
						deny: 0n,
					},
				],
			});
			t.discord.deliverGuild(s.guild);
			const theirs = t.discord.userSends(noHistory, s.owner, "hi");
			const ix = t.discord.messageCommand(theirs, s.member, "interpunct");
			const r = await t.discord.waitForInteractionResponse(ix);
			expect([
				r.type,
				r.data.flags,
				t.discord.redact(r.data.content),
				r.data.components ?? [],
			]).toMatchInlineSnapshot(`
				[
				  4,
				  64,
				  "There's nothing I can do with this message.",
				  [],
				]
			`);
		});

		it("a message the bot can't fetch any more", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const theirs = t.discord.userSends(s.general, s.member, "hi");
			t.discord.userDeletes(theirs);
			const ix = t.discord.messageCommand(theirs, s.owner, "interpunct");
			const r = await t.discord.waitForInteractionResponse(ix);
			expect([r.type, r.data.flags, t.discord.redact(r.data.content)])
				.toMatchInlineSnapshot(`
				[
				  4,
				  64,
				  "<:error:<id>> I can't find that message.",
				]
			`);
		});

		it("buttons with an unknown action, or for a deleted message", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const theirs = t.discord.userSends(s.general, s.member, "hi");
			const replies: string[] = [];
			for (const id of [
				`MSGACT|nope|${s.general.id}|${theirs.id}`,
				`MSGACT|source|${s.general.id}|123456789012345678`,
				"MSGACT|source",
			]) {
				const ix = t.discord.clickButton(theirs, s.owner, id);
				const r = await t.discord.waitForInteractionResponse(ix);
				replies.push(t.discord.redact(r.data.content));
			}
			expect(replies).toMatchInlineSnapshot(`
				[
				  "<:error:<id>> That action is no longer available.",
				  "<:error:<id>> I can't find that message any more.",
				  "<:error:<id>> I can't find that message any more.",
				]
			`);
		});

		it("a permission removed between the menu and the button is refused", async () => {
			const s = setup();
			const modRole = s.guild.addRole("mod", Perm.ManageMessages);
			const mod = t.discord.makeUser("mod");
			s.guild.addMember(mod, [modRole]);
			t.discord.deliverGuild(s.guild);
			await run(s.general, s.owner, "ip!cube");
			const msg = t.discord.botMessagesIn(s.general).at(-1)!;
			const { labels, buttons } = await menu(s, msg, mod);
			expect(labels).toEqual(["Edit", "View source"]);
			s.guild.setRolePermissions(modRole, 0n);
			s.guild.everyone.permissions &= ~Perm.ManageMessages;
			const r = await press(msg, mod, buttons[0]);
			expect(r.type).toBe(4);
			expect(t.discord.redact(r.data.content)).toBe(
				"<:error:<id>> You need permission to Manage Messages in <#<channel:general>> in order to edit my message.",
			);
		});
	});

	// ---------------------------------------------------------------- members / userinfo / stats

	// ---------------------------------------------------------------- old buttons, other servers

	describe("buttons and modals posted before the port", () => {
		/** A bot message in s.general (ip!cube). */
		async function botMessage(s: ReturnType<typeof setup>) {
			t.discord.deliverGuild(s.guild);
			await run(s.general, s.owner, "ip!cube");
			return t.discord.botMessagesIn(s.general).at(-1)!;
		}

		it("main's custom_ids (no #n# position) still work: SENDMSG, EDITMSG|…, MSGACT|…", async () => {
			const s = setup();
			const msg = await botMessage(s);
			const answers: unknown[] = [];

			// the Write button and its modal
			let r = await t.discord.waitForInteractionResponse(
				t.discord.clickButton(msg, s.owner, "SENDMSG"),
			);
			answers.push([r.type, r.data.custom_id]);
			let start = t.discord.mark();
			r = await t.discord.waitForInteractionResponse(
				t.discord.submitModal(s.general, s.owner, "SENDMSG", "hi"),
			);
			answers.push([r.type, t.discord.redact(r.data.content)]);
			answers.push(
				t.discord
					.callsSince(start, (c) => c.route === POST_MSG)
					.map((c) => c.body.content),
			);

			// the Edit button and its modal
			const edit = `EDITMSG|${s.general.id}|${msg.id}`;
			r = await t.discord.waitForInteractionResponse(
				t.discord.clickButton(msg, s.owner, edit),
			);
			answers.push([r.type, r.data.custom_id === edit]);
			start = t.discord.mark();
			r = await t.discord.waitForInteractionResponse(
				t.discord.submitModal(s.general, s.owner, edit, "edited", msg),
			);
			answers.push([r.type, t.discord.redact(r.data.content)]);
			answers.push(
				t.discord
					.callsSince(start, (c) => c.route === EDIT_ROUTE)
					.map((c) => c.body.content),
			);

			// the menu's buttons
			r = await t.discord.waitForInteractionResponse(
				t.discord.clickButton(
					msg,
					s.owner,
					`MSGACT|edit|${s.general.id}|${msg.id}`,
				),
			);
			answers.push([r.type, r.data.custom_id === edit]);
			r = await t.discord.waitForInteractionResponse(
				t.discord.clickButton(
					msg,
					s.owner,
					`MSGACT|source|${s.general.id}|${msg.id}`,
				),
			);
			answers.push([
				r.type,
				r.data.flags & EPHEMERAL,
				t.discord.redact(r.data.content),
			]);
			expect(answers).toEqual([
				[9, "SENDMSG"],
				[4, "<:success:<id>> Sent!"],
				["hi"],
				[9, true],
				[4, "<:success:<id>> Edited!"],
				["edited"],
				[9, true],
				[4, EPHEMERAL, "Message source:"],
			]);
		});

		it("EDITMSG and MSGACT ids naming another server's message are refused", async () => {
			// the user's server
			const s = setup();
			const msg = await botMessage(s);
			// a server the user isn't in, whose @everyone has Manage Messages
			const other = t.discord.createGuild({ name: "other" });
			other.everyone.permissions |= Perm.ManageMessages;
			const otherChannel = other.addChannel("general");
			t.discord.deliverGuild(other);
			await run(otherChannel, other.owner, "ip!cube");
			const target = t.discord.botMessagesIn(otherChannel).at(-1)!;
			const ids = `${otherChannel.id}|${target.id}`;

			const start = t.discord.mark();
			const replies: string[] = [];
			for (const ix of [
				t.discord.clickButton(msg, s.member, `EDITMSG|${ids}`),
				t.discord.submitModal(
					s.general,
					s.member,
					`EDITMSG|${ids}`,
					"changed",
				),
				t.discord.clickButton(msg, s.member, `MSGACT|edit|${ids}`),
				t.discord.clickButton(msg, s.member, `MSGACT|source|${ids}`),
			]) {
				const r = await t.discord.waitForInteractionResponse(ix);
				// a modal (type 9) has no content
				replies.push(
					t.discord.redact(r.data.content ?? `type ${r.type}`),
				);
			}
			expect(replies).toEqual([
				"<:error:<id>> You need permission to Manage Messages in <#<channel:general>> in order to edit my message.",
				"<:error:<id>> You need permission to Manage Messages in <#<channel:general>> in order to edit my message.",
				"<:error:<id>> You need permission to Manage Messages in <#<channel:general>> in order to edit my message.",
				"<:error:<id>> You need permission to Read Messages + Read Message History in <#<channel:general>> in order to view the message source..",
			]);
			expect(
				t.discord.callsSince(start, (c) => c.route === EDIT_ROUTE),
			).toEqual([]);
			expect(t.discord.messages.get(target.id)?.content).toBe(
				target.content,
			);
		});
	});

	describe("info", () => {
		it("members, with and without a role", async () => {
			const s = setup();
			const cool = s.guild.addRole("cool");
			const other = t.discord.makeUser("other");
			s.guild.addMember(other, [cool]);
			t.discord.deliverGuild(s.guild);
			// owner, bot, member, other
			expect(await run(s.general, s.member, "ip!members"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>,  This server has 4 members",
				]
			`);
			expect(await run(s.general, s.member, "ip!members cool"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>,  This server has 1 members with the role @cool (25.0%)",
				]
			`);
			// a member joining after delivery is counted
			s.guild.addMember(t.discord.makeUser("late"), [cool]);
			expect(await run(s.general, s.member, `ip!members <@&${cool.id}>`))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>,  This server has 2 members with the role @cool (40.0%)",
				]
			`);
		});

		it("userinfo", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const [out] = await run(
				s.general,
				s.member,
				`ip!userinfo <@${s.owner.id}>`,
			);
			expect(out.replace(/<t:\d+(:R)?>/g, "<t:…$1>"))
				.toMatchInlineSnapshot(`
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
			expect(
				out
					.split("\n")
					.map((l: string) => l.replace(/\d[\d,.:hms]*/g, "N")),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>,  **Statistics**:",
				  "> **Servers**: N total, N on this shard (id N). Serving about N users.",
				  "> **Uptime**: N",
				  "> **Shards**: ",
				  "> **Handled in**: N",
				]
			`);
			// then edits in how long sending took
			const edit = t.discord.callsSince(
				start,
				(c) => c.method === "PATCH",
			)[0]!;
			expect(edit.body.content).toMatch(
				/> \*\*Took\*\*: .* to send this message\.$/,
			);
		});

		it("time", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const [out] = await run(s.general, s.member, "ip!time");
			expect(out).toMatch(/^<@<user:member>>, {2}<t:\d+>$/);
			expect(await run(s.general, s.member, "ip!time ET"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> timezones are not implemented yet :(",
				]
			`);
		});

		it("vdb / notdev", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			expect(await run(s.general, s.member, "ip!vdb apropos word"))
				.toMatchInlineSnapshot(`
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
			expect(await run(s.general, s.member, "ip!notdev"))
				.toMatchInlineSnapshot(`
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
			t.discord.external.set("dummyimage.com/*", {
				status: 200,
				contentType: "image/png",
				body: "PNG",
			});
			const before = t.discord.externalCalls.length;
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.member, "ip!randomword");
			const call = await t.discord.waitForBotMessage(s.general, {
				after: start,
			});
			// the collector is listening once the bot starts "typing"
			await t.discord.waitForCall(
				(c) => c.route === "POST /channels/:channel_id/typing",
				{ after: start },
			);
			const img = t.discord.externalCalls
				.slice(before)
				.find((c) => c.url.includes("dummyimage.com"))!;
			const word = decodeURIComponent(img.url.split("&text=")[1]!);
			return { call, word, start };
		}

		it("posts an image of the word; the first to type it wins", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const { call, word } = await startRandomWord(s);
			expect(call.body.content).toBe("Quick, type the word!");
			expect(call.body._files.map((f: any) => f.filename)).toEqual([
				"type.png",
			]);

			const mark = t.discord.mark();
			t.discord.userSends(s.general, s.owner, "not it");
			const guess = t.discord.userSends(
				s.general,
				s.owner,
				word.toUpperCase(),
			);
			const congrats = await t.discord.waitForBotMessage(s.general, {
				after: mark,
			});
			expect(
				t.discord.redact(congrats.body.content).replace(/\d+ms/, "Nms"),
			).toMatchInlineSnapshot(
				`"Congrats <@<user:owner>>, you typed it first in Nms. Here is your prize: 🏆"`,
			);
			await t.discord.waitForCall(
				(c) =>
					c.route.endsWith("/reactions/:emoji/@me") &&
					c.params.message_id === guess.id,
				{ after: mark },
			);
			expect(guess.reactions.map((r) => r.emoji)).toEqual(["🏆"]);
		});

		it("nobody types it within 10 (bot) seconds: the bot wins", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const { word, start } = await startRandomWord(s);
			await t.discord.waitForBotMessage(s.general, {
				after: start + 1,
				match: /I win/,
				timeout: 5_000,
			});
			const posted = t.discord
				.callsSince(start, (c) => c.route === POST_MSG)
				.map((c) => c.body.content);
			expect(posted.slice(1, 3)[0]).toBe(word);
			expect(posted[2]).toMatch(/^Ha! I win\nMy trophy collection: 🏆+$/);
		});

		it("a custom word only works from the slash command", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			expect(await run(s.general, s.member, "ip!randomword banana"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> Usage: \`ip!randomword\` (<https://interpunct.info/help/fun/randomword>)",
				]
			`);
		});
	});

	it("inspirobot posts the generated image", async () => {
		const s = setup();
		t.discord.deliverGuild(s.guild);
		t.discord.external.set("inspirobot.me/api?generate=true", {
			status: 200,
			body: "https://generated.inspirobot.me/a/abc.jpg",
		});
		t.discord.external.set("generated.inspirobot.me/a/abc.jpg", {
			status: 200,
			contentType: "image/jpeg",
			body: "JPEG",
		});
		const start = t.discord.mark();
		t.discord.userSends(s.general, s.member, "ip!inspireme");
		const call = await t.discord.waitForBotMessage(s.general, {
			after: start,
		});
		expect(t.discord.redact(call.body.content)).toMatchInlineSnapshot(
			`"<@<user:member>>,  ​"`,
		);
		expect(
			call.body._files.map((f: any) => [f.filename, f.content]),
		).toEqual([["inspiration.png", "JPEG"]]);
	});

	// The API's answer is a URL the bot downloads: only an https URL on inspirobot.me, not
	// redirected, and not too large.
	it.each([
		[
			"a URL off inspirobot.me",
			"https://pastebin.com/raw/secret",
			undefined,
		],
		["plain http", "http://generated.inspirobot.me/a/abc.jpg", undefined],
		["not a URL", "/etc/passwd", undefined],
		[
			"a redirect",
			"https://generated.inspirobot.me/a/abc.jpg",
			{
				status: 302,
				body: "",
				headers: { location: "https://pastebin.com/raw/secret" },
			},
		],
		[
			"an image over 8 MiB",
			"https://generated.inspirobot.me/a/abc.jpg",
			{ status: 200, body: "x".repeat(8 * 1024 * 1024 + 1) },
		],
	])("inspirobot refuses %s", async (_case, url, image) => {
		const s = setup();
		t.discord.deliverGuild(s.guild);
		t.discord.external.set("inspirobot.me/api?generate=true", {
			status: 200,
			body: url,
		});
		// a host the tests stub, so a download of it would be seen
		t.discord.external.set("pastebin.com/raw/secret", {
			status: 200,
			body: "SECRET",
		});
		if (image)
			t.discord.external.set("generated.inspirobot.me/a/abc.jpg", image);
		const calls = t.discord.externalCalls.length;
		const start = t.discord.mark();
		t.discord.userSends(s.general, s.member, "ip!inspirobot");
		const call = await t.discord.waitForBotMessage(s.general, {
			after: start,
		});
		expect(call.body.content).toContain("An internal error occured");
		expect(call.body._files ?? []).toEqual([]);
		expect(
			t.discord.externalCalls
				.slice(calls)
				.map((c) => c.url)
				.filter((u) => !u.includes("inspirobot.me")),
		).toEqual([]);
	});
});
