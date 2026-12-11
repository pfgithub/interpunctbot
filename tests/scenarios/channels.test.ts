import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { Perm } from "../harness/fake-discord";

const POST_MSG = "POST /channels/:channel_id/messages";

describe("channel management", () => {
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

	/** Run a command and return everything the bot posted in that channel. */
	async function run(
		channel: ReturnType<typeof setup>["general"],
		user: any,
		cmd: string,
	) {
		const start = t.discord.mark();
		t.discord.userSends(channel, user, cmd);
		// warnings come first; the command ends with its success or error reply
		await t.discord.waitForBotMessage(channel, {
			after: start,
			match: /^(?!<@\d+>, <:warning:)/,
		});
		// and nothing after it
		await new Promise((r) => setTimeout(r, 150));
		return t.discord
			.callsSince(
				start,
				(c) =>
					c.route === POST_MSG && c.params.channel_id === channel.id,
			)
			.map((c) => t.discord.redact(c.body.content));
	}

	describe("purge", () => {
		it("bulk-deletes the last N messages (including the command), skipping pinned ones", async () => {
			const s = setup();
			const m1 = t.discord.userSends(s.general, s.member, "one");
			const m2 = t.discord.userSends(s.general, s.member, "two");
			const pinned = t.discord.userSends(s.general, s.member, "pinned", {
				pinned: true,
			});
			const m3 = t.discord.userSends(s.general, s.member, "three");
			await new Promise((r) => setTimeout(r, 100));

			const start = t.discord.mark();
			t.discord.userSends(s.general, s.owner, "ip!purge 4");
			const done = await t.discord.waitForBotMessage(s.general, {
				after: start,
				match: /deleted/i,
			});
			expect(t.discord.redact(done.body.content)).toMatchInlineSnapshot(
				`"<@<user:owner>>, <:success:<id>> Succesfully deleted 3 messages. (Skipped 1 pinned messages)"`,
			);

			const bulk = t.discord.callsSince(
				start,
				(c) =>
					c.route ===
					"POST /channels/:channel_id/messages/bulk-delete",
			);
			expect(bulk).toHaveLength(1);
			// the 4 newest are: command, three, pinned, two → pinned is skipped
			expect(bulk[0].body.messages).toHaveLength(3);
			expect(bulk[0].body.messages).toEqual(
				expect.arrayContaining([m3.id, m2.id]),
			);
			expect(m1.deleted).toBe(false);
			expect(pinned.deleted).toBe(false);
			// the progress message is posted then deleted
			await t.discord.waitForCall(
				(c) =>
					c.route ===
					"DELETE /channels/:channel_id/messages/:message_id",
				{ after: start },
			);
		});

		it("rejects counts outside 1..100", async () => {
			const s = setup();
			expect(await run(s.general, s.owner, "ip!purge 0"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> A message limit must be given, such as \`ip!purge 25\`",
				]
			`);
			expect(await run(s.general, s.owner, "ip!purge 101"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> Message limit must be between 1 and 100",
				]
			`);
		});

		it("requires Manage Messages in the channel", async () => {
			const s = setup();
			expect(await run(s.general, s.member, "ip!purge 2"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> You need permisison to \`Manage Messages\` to use this command",
				]
			`);
		});
	});

	describe("slowmode set", () => {
		it("sets rate_limit_per_user, rounding up to whole seconds", async () => {
			const s = setup();
			const start = t.discord.mark();
			expect(
				await run(
					s.general,
					s.owner,
					`ip!slowmode set <#${s.other.id}> 1500ms`,
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:success:<id>> Slowmode for <#<channel:other>> set to 2 seconds.",
				]
			`);
			const patch = t.discord.callsSince(
				start,
				(c) => c.route === "PATCH /channels/:channel_id",
			);
			expect(
				patch.map((c) => [
					c.params.channel_id === s.other.id,
					c.body.rate_limit_per_user,
				]),
			).toEqual([[true, 2]]);
		});

		it("can set values Discord's UI doesn't offer, like 45 minutes", async () => {
			const s = setup();
			const start = t.discord.mark();
			expect(
				await run(
					s.general,
					s.owner,
					`ip!slowmode set <#${s.other.id}> 45 minutes`,
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:success:<id>> Slowmode for <#<channel:other>> set to 45 minutes.",
				]
			`);
			expect(
				t.discord.callsSince(
					start,
					(c) => c.route === "PATCH /channels/:channel_id",
				)[0].body.rate_limit_per_user,
			).toBe(2700);
		});

		it("requires Manage Channels", async () => {
			const s = setup();
			expect(
				await run(
					s.general,
					s.member,
					`ip!slowmode set <#${s.other.id}> 5s`,
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> You need permisison to \`Manage Channels\` to use this command",
				]
			`);
		});
	});

	describe("send", () => {
		it("sends to several channels with mentions stripped", async () => {
			const s = setup();
			const third = s.guild.addChannel("third");
			const start = t.discord.mark();
			const out = await run(
				s.general,
				s.owner,
				`ip!send <#${s.other.id}> <#${third.id}> hello @everyone <@${s.member.id}>`,
			);
			expect(out).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:success:<id>> Your message was sent to <#<channel:other>> and <#<channel:third>>.",
				]
			`);
			const sent = t.discord.callsSince(
				start,
				(c) =>
					c.route === POST_MSG &&
					c.params.channel_id !== s.general.id,
			);
			expect(
				sent.map((c) => [
					t.discord.redact(c.params.channel_id),
					c.body.content,
				]),
			).toMatchInlineSnapshot(`
				[
				  [
				    "<channel:other>",
				    "  hello  ",
				  ],
				  [
				    "<channel:third>",
				    "  hello  ",
				  ],
				]
			`);
		});

		it("reports channels it can't send to", async () => {
			const s = setup();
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
			expect(
				await run(
					s.general,
					s.owner,
					`ip!send <#${s.other.id}> <#${locked.id}> hi`,
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> Your message was sent to <#<channel:other>>.
				It could not be sent to <#<channel:locked>>. Maybe <@<user:bot>> does not have permission to Read and Send Messages there?
				Check the channel settings to see if <@<user:bot>> has permission to read and send messages.
				> Discord Support: <https://support.discordapp.com/hc/en-us/articles/206029707-How-do-I-set-up-Permissions->
				> Command Help: <https://interpunct.info/sending-messages-to-multiple-channels>",
				]
			`);
		});

		it("needs at least one channel", async () => {
			const s = setup();
			expect(await run(s.general, s.owner, "ip!send hi"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> **No channels were tagged!**
				To send a message to multiple channels, tag every channel you want to send the message to, like this:
				\`\`\`
				ip!send This is my great message! #rules #general
				\`\`\`
				> More Info: <https://interpunct.info/sending-messages-to-multiple-channels>",
				]
			`);
		});
	});

	describe("pinbottom", () => {
		it("keeps a message at the bottom: re-sends after each message and deletes the previous copy", async () => {
			const s = setup();
			// NOTE current behaviour: setting it doesn't post the message right away;
			// the first copy appears after the next message in that channel.
			expect(
				await run(
					s.general,
					s.owner,
					`ip!pinbottom <#${s.other.id}> Read the rules!`,
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:success:<id>> Success!",
				]
			`);
			expect(t.discord.botMessagesIn(s.other)).toEqual([]);

			let start = t.discord.mark();
			t.discord.userSends(s.other, s.member, "chat 1");
			const first = await t.discord.waitForBotMessage(s.other, {
				after: start,
			});
			expect(first.body.content).toBe("Read the rules!");

			// throttled to once per 5s per channel; the follow-up is scheduled for later
			await new Promise((r) => setTimeout(r, 5200));
			start = t.discord.mark();
			t.discord.userSends(s.other, s.member, "chat 2");
			await t.discord.waitForBotMessage(s.other, { after: start });
			await t.discord.waitForCall(
				(c) =>
					c.route ===
					"DELETE /channels/:channel_id/messages/:message_id",
				{ after: start },
			);
			const live = t.discord.botMessagesIn(s.other);
			expect(live.map((m) => m.content)).toEqual(["Read the rules!"]);
		}, 15_000);

		it("nested mentions can't slip past the strip and ping", async () => {
			const s = setup();
			const role = s.guild.addRole("staff");
			const mod = t.discord.makeUser("mod");
			s.guild.everyone.permissions &= ~Perm.MentionEveryone;
			s.guild.addMember(mod, [s.guild.addRole("mod", Perm.ManageGuild)]);
			await run(
				s.general,
				mod,
				`ip!pinbottom <#${s.other.id}> @@everyoneeveryone <<@1>@&${role.id}> rules`,
			);
			const start = t.discord.mark();
			t.discord.userSends(s.other, s.member, "chat");
			const pinned = await t.discord.waitForBotMessage(s.other, {
				after: start,
			});
			expect([pinned.body.content, pinned.body.allowed_mentions]).toEqual(
				["rules", { parse: [], users: [], roles: [] }],
			);
		});

		it("requires Manage Server", async () => {
			const s = setup();
			expect(
				await run(
					s.general,
					s.member,
					`ip!pinbottom <#${s.other.id}> hi`,
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> You need permisison to \`Manage Server\` to use this command",
				]
			`);
		});
	});

	describe("spoiler (text command)", () => {
		it("asks for an image when there's no attachment", async () => {
			const s = setup();
			expect(await run(s.general, s.member, "ip!spoiler secret"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> Attach an image.",
				]
			`);
		});
	});
});
