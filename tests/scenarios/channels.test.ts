import http from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { textOf } from "../harness/layout";
import { Panel } from "../harness/panels";
import {
	ALL_PERMISSIONS,
	Perm,
	snowflake,
	type FakeChannel,
	type FakeMessage,
	type FakeUser,
} from "../harness/fake-discord";
import { sleep, postsAnswering } from "../harness/helpers";

const POST_MSG = "POST /channels/:channel/messages";
const DELETE_MSG = "DELETE /channels/:channel/messages/:message";
const EDIT_MSG = "PATCH /channels/:channel/messages/:message";
const BULK_DELETE = "POST /channels/:channel/messages/bulk-delete";
const DAY = 24 * 60 * 60 * 1000;

/** Serves `body` at a local URL (an attachment's "CDN") while `fn` runs. */
async function withCdn<T>(
	body: Buffer,
	fn: (url: (filename: string) => string) => Promise<T>,
): Promise<T> {
	const cdn = http.createServer((_req, res) => {
		res.writeHead(200, { "content-type": "image/png" });
		res.end(body);
	});
	await new Promise<void>((r) => cdn.listen(0, "127.0.0.1", r));
	try {
		const port = (cdn.address() as AddressInfo).port;
		return await fn((filename) => `http://127.0.0.1:${port}/${filename}`);
	} finally {
		cdn.close();
	}
}

const PNG = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
	"base64",
);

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

	/**
	 * `user` turned off purge's question ("Don't ask again"): purge deletes at once. The
	 * tests of what it deletes use this; "purge asks first" tests the question.
	 */
	async function noPurgeQuestion(
		s: ReturnType<typeof setup>,
		user: FakeUser = s.owner,
	): Promise<void> {
		await t.bot.query(
			"insert into skipped_asks (guild_id, user_id, ask, created_at) values (?, ?, 'purge', 0)",
			[s.guild.id, user.id],
		);
	}

	/** Run a command and return everything the bot posted in that channel. */
	async function run(
		channel: ReturnType<typeof setup>["general"],
		user: any,
		cmd: string,
	) {
		return (await postsAnswering(t.discord, channel, user, cmd)).map((c) =>
			t.discord.redact(textOf(c.body)),
		);
	}

	describe("purge", () => {
		it("bulk-deletes the last N messages (including the command), skipping pinned ones", async () => {
			const s = setup();
			await noPurgeQuestion(s);
			const m1 = t.discord.userSends(s.general, s.member, "one");
			const m2 = t.discord.userSends(s.general, s.member, "two");
			const pinned = t.discord.userSends(s.general, s.member, "pinned", {
				pinned: true,
			});
			const m3 = t.discord.userSends(s.general, s.member, "three");
			await t.discord.barrier(s.general);

			const start = t.discord.mark();
			t.discord.userSends(s.general, s.owner, "ip!purge 4");
			const done = await t.discord.waitForBotMessage(s.general, {
				after: start,
				match: /deleted/i,
			});
			expect(t.discord.redact(done.body.content)).toMatchInlineSnapshot(
				`"<@<user:owner>>, <:success:0> Deleted 3 messages in this channel. Kept 1 pinned message."`,
			);

			const bulk = t.discord.callsSince(
				start,
				(c) =>
					c.route === "POST /channels/:channel/messages/bulk-delete",
			);
			expect(bulk).toHaveLength(1);
			// the 4 newest are: command, three, pinned, two → pinned is skipped
			expect(bulk[0]!.body.messages).toHaveLength(3);
			expect(bulk[0]!.body.messages).toEqual(
				expect.arrayContaining([m3.id, m2.id]),
			);
			expect(m1.deleted).toBe(false);
			expect(pinned.deleted).toBe(false);
			// the progress message is posted then deleted
			await t.discord.waitForCall(
				(c) =>
					c.route === "DELETE /channels/:channel/messages/:message",
				{ after: start },
			);
		});

		it("rejects counts outside 1..100", async () => {
			const s = setup();
			expect(await run(s.general, s.owner, "ip!purge 0"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>, <:error:0> The count must be at least 1.",
					]
				`);
			expect(await run(s.general, s.owner, "ip!purge 101"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>, <:error:0> The count must be between 1 and 100.",
					]
				`);
		});

		it("requires Manage Messages in the channel", async () => {
			const s = setup();
			expect(await run(s.general, s.member, "ip!purge 2"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, <:error:0> You need the **Manage Messages** permission in this channel to use </purge:<id>>.",
					]
				`);
		});
	});

	describe("purge asks first", () => {
		/** `user` sends `ip!purge <count>`: the confirmation it posts. */
		async function ask(
			s: ReturnType<typeof setup>,
			count: number,
			user: FakeUser = s.owner,
		): Promise<{ confirm: Panel; command: FakeMessage }> {
			const start = t.discord.mark();
			const command = t.discord.userSends(
				s.general,
				user,
				`ip!purge ${count}`,
			);
			await t.discord.waitForBotMessage(s.general, { after: start });
			const confirm = new Panel(
				t.discord,
				t.discord.botMessagesIn(s.general).at(-1)!,
				user,
			);
			return { confirm, command };
		}
		const deleted = (start: number) =>
			t.discord
				.callsSince(
					start,
					(c) => c.route === BULK_DELETE || c.route === DELETE_MSG,
				)
				.flatMap((c) =>
					c.route === BULK_DELETE
						? (c.body.messages as string[])
						: [c.params.message!],
				)
				// not the bot's own progress message
				.filter(
					(id) =>
						t.discord.messages.get(id)?.author.id !==
						t.discord.botUser.id,
				);

		it("Delete deletes the last N messages (the command is one, the question isn't); the question becomes the result", async () => {
			const s = setup();
			const msgs = [1, 2].map((i) =>
				t.discord.userSends(s.general, s.member, "m" + i),
			);
			await t.discord.barrier(s.general);
			const start = t.discord.mark();
			const { confirm, command } = await ask(s, 2);
			expect(t.discord.redact(confirm.text)).toMatchInlineSnapshot(`
				"<@<user:owner>>, 
				**Delete the last 2 messages in this channel?**
				Pinned messages are kept. Your command message is one of them. You can't undo this.
				-# **Don't ask again** does it now, and next time does it without asking."
			`);
			// nothing yet
			expect(deleted(start)).toEqual([]);
			await confirm.press("Delete 2 messages");
			expect(deleted(start).sort()).toEqual(
				[msgs[1]!.id, command.id].sort(),
			);
			expect(confirm.text).toBe(
				"<:success:0> Deleted 2 messages in this channel.",
			);
			// the progress message is gone; the result stays
			expect(t.discord.botMessagesIn(s.general)).toHaveLength(1);
		});

		it("Delete 100 messages deletes 100 (one more fetched for the question)", async () => {
			const s = setup();
			for (let i = 0; i < 110; i++)
				t.discord.existingMessage(s.general, s.member, "old " + i);
			const start = t.discord.mark();
			const { confirm } = await ask(s, 100);
			await confirm.press("Delete 100 messages");
			expect(deleted(start)).toHaveLength(100);
			expect(confirm.text).toBe(
				"<:success:0> Deleted 100 messages in this channel.",
			);
		});

		it("Cancel deletes nothing; someone else's press is answered privately", async () => {
			const s = setup();
			const admin = t.discord.makeUser("admin");
			s.guild.addMember(admin, [
				s.guild.addRole("admins", Perm.ManageMessages),
			]);
			const start = t.discord.mark();
			const { confirm } = await ask(s, 5);
			const answers = async (user: FakeUser) =>
				(await confirm.press("Delete 5 messages", user))
					.filter((r: any) => r.kind === "callback" && r.type === 4)
					.map((r: any) => t.discord.redact(textOf(r.data)));
			t.discord.storeInteractionReplies = true;
			try {
				expect(await answers(s.member)).toMatchInlineSnapshot(`
					[
					  "<:error:0> You need the **Manage Messages** permission in this channel to do that.",
					]
				`);
				expect(await answers(admin)).toMatchInlineSnapshot(`
					[
					  "Only <@<user:owner>> can answer this. To delete messages yourself, use </purge:<id>>.",
					]
				`);
			} finally {
				t.discord.storeInteractionReplies = false;
			}
			await confirm.press("Cancel");
			expect(confirm.text).toBe("Canceled. Nothing was deleted.");
			expect(deleted(start)).toEqual([]);
		});

		it("Don't ask again deletes, and from then on purge deletes at once, for that member in that server", async () => {
			const s = setup();
			const { confirm, command } = await ask(s, 1);
			let start = t.discord.mark();
			await confirm.press("Don't ask again");
			expect(deleted(start)).toEqual([command.id]);
			expect(
				await t.bot.query(
					"select user_id, ask from skipped_asks where guild_id = ?",
					[s.guild.id],
				),
			).toEqual([{ user_id: s.owner.id, ask: "purge" }]);
			// the next one deletes at once
			start = t.discord.mark();
			t.discord.userSends(s.general, s.owner, "ip!purge 1");
			const reply = await t.discord.waitForBotMessage(s.general, {
				after: start,
				match: /Deleted/,
			});
			expect(t.discord.redact(reply.body.content)).toBe(
				"<@<user:owner>>, <:success:0> Deleted 1 message in this channel.",
			);
			// another member is still asked
			const admin = t.discord.makeUser("admin");
			s.guild.addMember(admin, [
				s.guild.addRole("admins", Perm.ManageMessages),
			]);
			const asked = await ask(s, 1, admin);
			expect(asked.confirm.button("Delete 1 message")).toBeDefined();
		});

		it("/purge asks privately; Delete answers in place", async () => {
			const s = setup();
			const msgs = [1, 2].map((i) =>
				t.discord.userSends(s.general, s.member, "m" + i),
			);
			await t.discord.barrier(s.general);
			t.discord.storeInteractionReplies = true;
			try {
				const start = t.discord.mark();
				const ix = t.discord.slashCommand(s.general, s.owner, "purge", [
					{ type: 4, name: "count", value: 2 },
				]);
				const r = await t.discord.waitForInteractionResponse(ix);
				expect(r.data.flags & 64).toBe(64);
				const confirm = new Panel(
					t.discord,
					t.discord.botMessagesIn(s.general).at(-1)!,
					s.owner,
				);
				expect(confirm.text).toContain(
					"**Delete the last 2 messages in this channel?**\nPinned messages are kept. You can't undo this.",
				);
				await confirm.press("Delete 2 messages");
				expect(deleted(start).sort()).toEqual(
					[msgs[0]!.id, msgs[1]!.id].sort(),
				);
				expect(confirm.text).toBe(
					"<:success:0> Deleted 2 messages in this channel.",
				);
			} finally {
				t.discord.storeInteractionReplies = false;
			}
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
				  "<@<user:owner>>, <:success:0> Slowmode for <#<channel:other>> set to 2 seconds.",
				]
			`);
			const patch = t.discord.callsSince(
				start,
				(c) => c.route === "PATCH /channels/:channel",
			);
			expect(
				patch.map((c) => [
					c.params.channel === s.other.id,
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
				  "<@<user:owner>>, <:success:0> Slowmode for <#<channel:other>> set to 45 minutes.",
				]
			`);
			expect(
				t.discord.callsSince(
					start,
					(c) => c.route === "PATCH /channels/:channel",
				)[0]!.body.rate_limit_per_user,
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
				  "<@<user:member>>, <:error:0> You need the **Manage Channels** permission to use </slowmode set:<id>>.",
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
				  "<@<user:owner>>, <:success:0> Your message was sent to <#<channel:other>> and <#<channel:third>>.",
				]
			`);
			const sent = t.discord.callsSince(
				start,
				(c) =>
					c.route === POST_MSG && c.params.channel !== s.general.id,
			);
			expect(
				sent.map((c) => [
					t.discord.redact(c.params.channel),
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
				  "<@<user:owner>>, <:error:0> Your message was sent to <#<channel:other>>.
				It could not be sent to <#<channel:locked>>. Maybe <@<user:bot>> does not have permission to Read and Send Messages there?
				Check the channel settings to see if <@<user:bot>> has permission to read and send messages.
				> Discord Support: <https://support.discord.com/hc/en-us/articles/206029707-Setting-Up-Permissions-FAQ>
				> Command Help: <https://interpunct.info/sending-messages-to-multiple-channels>",
				]
			`);
		});

		it("needs at least one channel", async () => {
			const s = setup();
			expect(await run(s.general, s.owner, "ip!send hi"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>, <:error:0> **No channels were tagged!**
					To send a message to multiple channels, tag every channel you want to send the message to, like this:
					\`ip!send This is my great message! #rules #general\`
					> More Info: <https://interpunct.info/sending-messages-to-multiple-channels>",
					]
				`);
		});
	});

	describe("pinbottom", () => {
		/** The custom_id of the button labelled `label` on `message`. */
		function buttonId(message: FakeMessage, label: string): string {
			const find = (list: any[]): any =>
				list
					.map((c) =>
						c.label === label && c.custom_id
							? c
							: find([
									...(c.components ?? []),
									...(c.accessory ? [c.accessory] : []),
								]),
					)
					.find((c) => c);
			const button = find(message.components as any[]);
			if (!button) throw new Error("no button " + label);
			return button.custom_id;
		}

		/** `user` opens `ip!pinbottom` in #general and keeps `text` at the bottom of `channel`. */
		async function keep(
			s: ReturnType<typeof setup>,
			user: FakeUser,
			channel: FakeChannel,
			text: string,
		) {
			await run(s.general, user, "ip!pinbottom");
			const panel = t.discord.botMessagesIn(s.general).at(-1)!;
			const click = t.discord.clickButton(
				panel,
				user,
				buttonId(panel, "Keep a message at the bottom"),
			);
			const form = await t.discord.waitForInteractionResponse(click);
			expect(form.type).toBe(9);
			const ix = t.discord.submitLabelledModal(
				s.general,
				user,
				form.data.custom_id,
				{
					channel: { type: 8, values: [channel.id] },
					message: { type: 4, value: text },
				},
				{ message: panel },
			);
			return { ix, panel };
		}

		it("typing the old form (a channel and a message) saves nothing and opens the list", async () => {
			const s = setup();
			expect(
				await run(
					s.general,
					s.owner,
					`ip!pinbottom <#${s.other.id}> Read the rules!`,
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:warning:0> I didn't save what you typed after \`pinbottom\`: messages kept at the bottom are set here now.",
				  "<@<user:owner>>, 
				## 📌 Kept at the bottom
				-# A message I post again after each new message in its channel, so it's always the last one (at most once every 5 seconds).
				-# None yet. Rules or a how-to that should never scroll away go well here.",
				]
			`);
			t.discord.userSends(s.other, s.member, "chat");
			await t.discord.barrier(s.other);
			expect(t.discord.botMessagesIn(s.other)).toEqual([]);
		});

		it("keeps a message at the bottom: posts it at once, re-sends after each message and deletes the previous copy", async () => {
			const s = setup();
			let start = t.discord.mark();
			await keep(s, s.owner, s.other, "Read the rules!");
			const first = await t.discord.waitForBotMessage(s.other, {
				after: start,
			});
			expect(first.body.content).toBe("Read the rules!");

			// throttled to once per 5s per channel; the follow-up is scheduled for later
			await sleep(5200);
			start = t.discord.mark();
			t.discord.userSends(s.other, s.member, "chat 2");
			await t.discord.waitForBotMessage(s.other, { after: start });
			await t.discord.waitForCall(
				(c) =>
					c.route === "DELETE /channels/:channel/messages/:message",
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
			const start = t.discord.mark();
			await keep(
				s,
				mod,
				s.other,
				`@@everyoneeveryone <<@1>@&${role.id}> rules`,
			);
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
				  "<@<user:member>>, <:error:0> You need the **Manage Server** permission to use </msgs pinbottom:<id>>.",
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
					  "<@<user:member>>, <:error:0> Attach an image.",
					]
				`);
		});

		it("posts the file as a spoiler with the text hidden, and deletes the command", async () => {
			const s = setup();
			await withCdn(PNG, async (url) => {
				const start = t.discord.mark();
				const cmd = t.discord.userSends(
					s.general,
					s.member,
					"ip!spoiler the ending <@" + s.owner.id + ">",
					{ attachments: [attachment(url, "cat.png")] },
				);
				const posted = await t.discord.waitForBotMessage(s.general, {
					after: start,
				});
				expect(
					t.discord.redact([
						posted.body.content,
						posted.body.allowed_mentions,
						posted.body._files.map((f: any) => f.filename),
					]),
				).toMatchInlineSnapshot(`
					[
					  "<@<user:member>> sent a spoiler: ||the ending <@<user:owner>>||",
					  {
					    "parse": [],
					    "roles": [],
					    "users": [],
					  },
					  [
					    "SPOILER_cat.png",
					  ],
					]
				`);
				await t.discord.waitForCall(
					(c) =>
						c.route === DELETE_MSG && c.params.message === cmd.id,
					{ after: start },
				);
			});
		});

		it("keeps the user's own spoiler marks, and works without text", async () => {
			const s = setup();
			await withCdn(PNG, async (url) => {
				for (const cmd of ["ip!spoiler a ||b|| c", "ip!spoiler"]) {
					const start = t.discord.mark();
					t.discord.userSends(s.general, s.member, cmd, {
						attachments: [attachment(url, "cat.png")],
					});
					const posted = await t.discord.waitForBotMessage(
						s.general,
						{ after: start },
					);
					expect(
						t.discord.redact(posted.body.content),
					).toMatchSnapshot(cmd);
				}
			});
		});

		it("takes only one file", async () => {
			const s = setup();
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.member, "ip!spoiler two", {
				attachments: [
					attachment(() => "http://127.0.0.1:1/a.png", "a.png"),
					attachment(() => "http://127.0.0.1:1/b.png", "b.png"),
				],
			});
			const reply = await t.discord.waitForBotMessage(s.general, {
				after: start,
			});
			expect(t.discord.redact(reply.body.content)).toMatchInlineSnapshot(
				`"<@<user:member>>, <:error:0> Attach only one image."`,
			);
		});

		it("needs Manage Messages for the bot", async () => {
			const guild = t.discord.createGuild({
				botPermissions:
					ALL_PERMISSIONS &
					~Perm.Administrator &
					~Perm.ManageMessages,
			});
			const general = guild.addChannel("general");
			const member = t.discord.makeUser("member");
			guild.addMember(member);
			t.discord.deliverGuild(guild);
			expect(await run(general, member, "ip!spoiler secret"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, <:error:0> I need the **Manage Messages** permission in this channel to use \`ip!spoiler\`. Give it to my role in the channel's permissions, then try again.",
					]
				`);
		});
	});

	describe("purge: more", () => {
		it("one message: deleted on its own, not in bulk", async () => {
			const s = setup();
			await noPurgeQuestion(s);
			const start = t.discord.mark();
			const cmd = t.discord.userSends(s.general, s.owner, "ip!purge 1");
			const done = await t.discord.waitForBotMessage(s.general, {
				after: start,
				match: /deleted/i,
			});
			expect(t.discord.redact(done.body.content)).toMatchInlineSnapshot(
				`"<@<user:owner>>, <:success:0> Deleted 1 message in this channel."`,
			);
			const deletes = t.discord.callsSince(
				start,
				(c) => c.route === DELETE_MSG || c.route === BULK_DELETE,
			);
			// the command message, then the progress message
			expect(deletes.map((c) => [c.route, c.params.message === cmd.id]))
				.toMatchInlineSnapshot(`
				[
				  [
				    "DELETE /channels/:channel/messages/:message",
				    true,
				  ],
				  [
				    "DELETE /channels/:channel/messages/:message",
				    false,
				  ],
				]
			`);
		});

		it("the count must be a whole number", async () => {
			const s = setup();
			for (const cmd of [
				"ip!purge 1.5",
				"ip!purge -3",
				"ip!purge many",
				"ip!purge",
				"ip!purge 3 4",
			])
				expect(await run(s.general, s.owner, cmd)).toMatchSnapshot(cmd);
		});

		it("messages older than 13 days are deleted one at a time", async () => {
			const s = setup();
			await noPurgeQuestion(s);
			const old = [1, 2].map((i) =>
				t.discord.userSends(s.general, s.member, "old " + i, {
					id: snowflake(Date.now() - 20 * DAY + i),
				}),
			);
			const recent = t.discord.userSends(s.general, s.member, "recent");
			await t.discord.barrier(s.general);
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.owner, "ip!purge 4");
			await t.discord.waitForBotMessage(s.general, {
				after: start,
				match: /deleted/i,
			});
			const deletes = t.discord.callsSince(
				start,
				(c) => c.route === DELETE_MSG || c.route === BULK_DELETE,
			);
			expect(deletes[0]!.route).toBe(BULK_DELETE);
			expect(deletes[0]!.body.messages).toContain(recent.id);
			expect(
				deletes
					.slice(1, 3)
					.map((c) => c.params.message)
					.sort(),
			).toEqual(old.map((m) => m.id).sort());
			expect(old.every((m) => m.deleted)).toBe(true);
		});

		it("the progress bar counts every message, bulk-deleted ones too", async () => {
			// refreshed every 3 s: after the bulk delete (3) and the first old message, 4 of 5
			const s = setup();
			await noPurgeQuestion(s);
			for (const i of [1, 2])
				t.discord.userSends(s.general, s.member, "old " + i, {
					id: snowflake(Date.now() - 20 * DAY + i),
				});
			for (const i of [1, 2])
				t.discord.userSends(s.general, s.member, "recent " + i);
			await t.discord.barrier(s.general);
			t.discord.slowRoutes.set(DELETE_MSG, 2000);
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.owner, "ip!purge 5");
			const progress = await t.discord.waitForBotMessage(s.general, {
				after: start,
			});
			expect(progress.body.content).toBe("Deleting 5 messages...");
			await t.discord.waitForBotMessage(s.general, {
				after: start,
				match: /deleted/i,
				timeout: 15_000,
			});
			expect(
				t.discord
					.callsSince(start, (c) => c.route === EDIT_MSG)
					.map((c) => c.body.content),
			).toEqual(["Deleting messages... [`XXXXXXXX  `] (4 / 5)"]);
		}, 20_000);

		it("without Manage Messages for the bot: says which permission to give, before deleting anything", async () => {
			const guild = t.discord.createGuild({
				botPermissions:
					ALL_PERMISSIONS &
					~Perm.Administrator &
					~Perm.ManageMessages,
			});
			const general = guild.addChannel("general");
			t.discord.deliverGuild(guild);
			t.discord.userSends(general, guild.owner, "one");
			const start = t.discord.mark();
			t.discord.userSends(general, guild.owner, "ip!purge 2");
			const reply = await t.discord.waitForBotMessage(general, {
				after: start,
				match: /permissions/,
			});
			expect(t.discord.redact(reply.body.content)).toMatchInlineSnapshot(
				`"<@<user:owner>>, <:error:0> I need the **Manage Messages** permission in this channel to use </purge:<id>>. Give it to my role in the channel's permissions, then try again."`,
			);
			expect(
				t.discord
					.botMessagesIn(general)
					.map((m) => m.content)
					.filter((c) => c.startsWith("Deleting")),
			).toEqual([]);
			expect(
				t.discord.callsSince(start, (c) => c.route === BULK_DELETE),
			).toEqual([]);
		});
	});

	describe("/purge", () => {
		async function slash(
			channel: FakeChannel,
			user: FakeUser,
			count: number,
		) {
			const ix = t.discord.slashCommand(channel, user, "purge", [
				{ type: 4, name: "count", value: count },
			]);
			return t.discord.redact(
				await t.discord.waitForInteractionResponse(ix),
			);
		}

		it("deletes the last N messages (the command isn't one), with the progress message", async () => {
			const s = setup();
			await noPurgeQuestion(s);
			const msgs = [1, 2, 3].map((i) =>
				t.discord.userSends(s.general, s.member, "m" + i),
			);
			await t.discord.barrier(s.general);
			const start = t.discord.mark();
			expect(await slash(s.general, s.owner, 2)).toMatchInlineSnapshot(`
				{
				  "data": {
				    "allowed_mentions": {
				      "parse": [],
				      "roles": [],
				      "users": [],
				    },
				    "components": [],
				    "content": "<:success:0> Deleted 2 messages in this channel.",
				  },
				  "kind": "callback",
				  "type": 4,
				}
			`);
			const bulk = t.discord.callsSince(
				start,
				(c) => c.route === BULK_DELETE,
			);
			expect(bulk.map((c) => c.body.messages.sort())).toEqual([
				[msgs[1]!.id, msgs[2]!.id].sort(),
			]);
			expect(
				t.discord
					.callsSince(start, (c) => c.route === POST_MSG)
					.map((c) => c.body.content),
			).toMatchInlineSnapshot(`
				[
				  "Deleting 2 messages...",
				]
			`);
			await t.discord.waitForCall((c) => c.route === DELETE_MSG, {
				after: start,
			});
			expect(t.discord.botMessagesIn(s.general)).toEqual([]);
		});

		it("errors and permissions", async () => {
			const s = setup();
			expect(await slash(s.general, s.owner, 0)).toMatchInlineSnapshot(`
				{
				  "data": {
				    "allowed_mentions": {
				      "parse": [],
				      "roles": [],
				      "users": [],
				    },
				    "components": [],
				    "content": "<:error:0> The count must be at least 1.",
				    "flags": 64,
				  },
				  "kind": "callback",
				  "type": 4,
				}
			`);
			expect(await slash(s.general, s.owner, -1)).toMatchInlineSnapshot(`
				{
				  "data": {
				    "allowed_mentions": {
				      "parse": [],
				      "roles": [],
				      "users": [],
				    },
				    "components": [],
				    "content": "<:error:0> The count must be at least 1.",
				    "flags": 64,
				  },
				  "kind": "callback",
				  "type": 4,
				}
			`);
			expect(await slash(s.general, s.owner, 101)).toMatchInlineSnapshot(`
				{
				  "data": {
				    "allowed_mentions": {
				      "parse": [],
				      "roles": [],
				      "users": [],
				    },
				    "components": [],
				    "content": "<:error:0> The count must be between 1 and 100.",
				    "flags": 64,
				  },
				  "kind": "callback",
				  "type": 4,
				}
			`);
			expect(await slash(s.general, s.member, 2)).toMatchInlineSnapshot(`
				{
				  "data": {
				    "allowed_mentions": {
				      "parse": [],
				      "roles": [],
				      "users": [],
				    },
				    "components": [],
				    "content": "<:error:0> You need the **Manage Messages** permission in this channel to use </purge:<id>>.",
				    "flags": 64,
				  },
				  "kind": "callback",
				  "type": 4,
				}
			`);
		});
	});

	describe("slowmode: more", () => {
		it("only text channels", async () => {
			const s = setup();
			const voice = s.guild.addChannel("voice", { type: 2 });
			expect(
				await run(
					s.general,
					s.owner,
					`ip!slowmode set <#${voice.id}> 5s`,
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:0> Slowmode can only be set on text channels.",
				]
			`);
		});

		it("0s turns it off; the audit log names who set it", async () => {
			const s = setup();
			const start = t.discord.mark();
			expect(
				await run(
					s.general,
					s.owner,
					`ip!slowmode set <#${s.other.id}> 0s`,
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:success:0> Slowmode for <#<channel:other>> turned off.",
				]
			`);
			const patch = t.discord.callsSince(
				start,
				(c) => c.route === "PATCH /channels/:channel",
			);
			expect(
				t.discord.redact(
					patch.map((c) => [
						c.body.rate_limit_per_user,
						c.auditLogReason,
					]),
				),
			).toMatchInlineSnapshot(`
				[
				  [
				    0,
				    "Set by owner (<user:owner>)",
				  ],
				]
			`);
		});

		it("at most 6 hours", async () => {
			const s = setup();
			const start = t.discord.mark();
			expect(
				await run(
					s.general,
					s.owner,
					`ip!slowmode set <#${s.other.id}> 6h 1s`,
				),
			).toEqual([
				"<@<user:owner>>, <:error:0> Slowmode can be at most 6 hours.",
			]);
			expect(
				await run(
					s.general,
					s.owner,
					`ip!slowmode set <#${s.other.id}> 6h`,
				),
			).toEqual([
				"<@<user:owner>>, <:success:0> Slowmode for <#<channel:other>> set to 6 hours.",
			]);
			expect(
				t.discord
					.callsSince(
						start,
						(c) => c.route === "PATCH /channels/:channel",
					)
					.map((c) => c.body.rate_limit_per_user),
			).toEqual([21600]);
		});

		it("argument errors", async () => {
			const s = setup();
			for (const cmd of [
				`ip!slowmode set <#${s.other.id}>`,
				`ip!slowmode set <#${s.other.id}> soon`,
				"ip!slowmode set 5s",
			])
				expect(await run(s.general, s.owner, cmd)).toMatchSnapshot();
		});

		it("/slowmode set", async () => {
			const s = setup();
			const slash = async (user: FakeUser, options: unknown[]) =>
				t.discord.redact(
					await t.discord.waitForInteractionResponse(
						t.discord.slashCommand(s.general, user, "slowmode", [
							{ type: 1, name: "set", options },
						]),
					),
				);
			const start = t.discord.mark();
			expect(
				await slash(s.owner, [
					{ type: 7, name: "channel", value: s.other.id },
					{ type: 3, name: "duration", value: "45m" },
				]),
			).toMatchInlineSnapshot(`
				{
				  "data": {
				    "allowed_mentions": {
				      "parse": [],
				      "roles": [],
				      "users": [],
				    },
				    "components": [],
				    "content": "<:success:0> Slowmode for <#<channel:other>> set to 45 minutes.",
				  },
				  "kind": "callback",
				  "type": 4,
				}
			`);
			expect(
				t.discord.redact(
					t.discord
						.callsSince(
							start,
							(c) => c.route === "PATCH /channels/:channel",
						)
						.map((c) => [
							c.params.channel,
							c.body.rate_limit_per_user,
							c.auditLogReason,
						]),
				),
			).toMatchInlineSnapshot(`
				[
				  [
				    "<channel:other>",
				    2700,
				    "Set by owner (<user:owner>)",
				  ],
				]
			`);
			expect(
				await slash(s.owner, [
					{ type: 7, name: "channel", value: s.other.id },
					{ type: 3, name: "duration", value: "soon" },
				]),
			).toMatchInlineSnapshot(`
				{
				  "data": {
				    "allowed_mentions": {
				      "parse": [],
				      "roles": [],
				      "users": [],
				    },
				    "components": [],
				    "content": "<:error:0> I need a length of time here, like 10s, 5m or 1h.
				Usage: \`/slowmode set channel:<channel> duration:<duration>\`
				[Help: slowmode set](<https://interpunct.info/help/channels/slowmode/set>)",
				    "flags": 64,
				  },
				  "kind": "callback",
				  "type": 4,
				}
			`);
			expect(
				await slash(s.member, [
					{ type: 7, name: "channel", value: s.other.id },
					{ type: 3, name: "duration", value: "5s" },
				]),
			).toMatchInlineSnapshot(`
				{
				  "data": {
				    "allowed_mentions": {
				      "parse": [],
				      "roles": [],
				      "users": [],
				    },
				    "components": [],
				    "content": "<:error:0> You need the **Manage Channels** permission to use </slowmode set:<id>>.",
				    "flags": 64,
				  },
				  "kind": "callback",
				  "type": 4,
				}
			`);
		});
	});

	describe("send: more", () => {
		it("no channel takes it: a voice channel isn't a text channel, the locked one is a permission", async () => {
			const s = setup();
			const voice = s.guild.addChannel("voice", { type: 2 });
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
					`ip!send <#${voice.id}> <#${locked.id}> hi`,
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:0> Your message wasn't sent to <#<channel:voice>>: only text channels work.
				It could not be sent to <#<channel:locked>>. Maybe <@<user:bot>> does not have permission to Read and Send Messages there?
				Check the channel settings to see if <@<user:bot>> has permission to read and send messages.
				> Discord Support: <https://support.discord.com/hc/en-us/articles/206029707-Setting-Up-Permissions-FAQ>
				> Command Help: <https://interpunct.info/sending-messages-to-multiple-channels>",
				]
			`);
		});

		it("the old name channels sendMany still works and says so", async () => {
			const s = setup();
			// a warning is the whole reply here (run() waits past warnings)
			const start = t.discord.mark();
			t.discord.userSends(
				s.general,
				s.owner,
				`ip!channels sendMany <#${s.other.id}> hi`,
			);
			const warned = await t.discord.waitForBotMessage(s.general, {
				after: start,
			});
			expect([t.discord.redact(warned.body.content)])
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>, <:warning:0> Message sent. \`ip!channels sendMany\` has been renamed, next time you can use \`ip!send #channels …message\`",
					]
				`);
			// typed in any case, it's the old name
			const lower = t.discord.mark();
			t.discord.userSends(
				s.general,
				s.owner,
				`ip!channels sendmany <#${s.other.id}> hi`,
			);
			const again = await t.discord.waitForBotMessage(s.general, {
				after: lower,
			});
			expect(t.discord.redact(again.body.content)).toBe(
				t.discord.redact(warned.body.content),
			);
			// the new name, with the old one in the message: no note
			expect(
				await run(
					s.general,
					s.owner,
					`ip!send <#${s.other.id}> about channels sendMany`,
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:success:0> Your message was sent to <#<channel:other>>.",
				]
			`);
		});

		it("needs Manage Channels, and a server", async () => {
			const s = setup();
			expect(
				await run(s.general, s.member, `ip!send <#${s.other.id}> hi`),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:0> You need the **Manage Channels** permission to use \`ip!send\`.",
				]
			`);
			const dm = t.discord.dmChannelFor(s.member);
			expect(await run(dm, s.member, `ip!send <#${s.other.id}> hi`))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, <:error:0> You can only use \`send\` in a server, not in DMs.",
					]
				`);
		});

		it("only to channels of this server", async () => {
			const s = setup();
			const elsewhere = t.discord.createGuild({ name: "elsewhere" });
			const theirs = elsewhere.addChannel("theirs");
			t.discord.deliverGuild(elsewhere);
			const start = t.discord.mark();
			expect(await run(s.general, s.owner, `ip!send <#${theirs.id}> hi`))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>, <:error:0> **No channels were tagged!**
					To send a message to multiple channels, tag every channel you want to send the message to, like this:
					\`ip!send This is my great message! #rules #general\`
					> More Info: <https://interpunct.info/sending-messages-to-multiple-channels>",
					]
				`);
			expect(
				t.discord.callsSince(
					start,
					(c) =>
						c.route === POST_MSG && c.params.channel === theirs.id,
				),
			).toHaveLength(0);
		});
	});

	describe("removed and renamed commands", () => {
		it("each notice", async () => {
			const s = setup();
			// (`ip!settings` itself is the settings panel now, settings.test.ts)
			for (const cmd of [
				"ip!settings lists",
				"ip!settings speedrun",
				"ip!listroles",
				"ip!settings listroles",
				"ip!settings prefix !",
				"ip!channels spacing dash",
				"ip!settings autospacechannels",
			])
				expect(await run(s.general, s.member, cmd)).toMatchSnapshot(
					cmd,
				);
		});

		it("settings logging says logging is gone", async () => {
			const s = setup();
			expect(await run(s.general, s.member, "ip!settings logging"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:0> The command \`ip!settings logging\` has been removed.

				Discord's rules for message logs changed.
				> Join the support server to complain if this removal affects you: <https://interpunct.info/support>",
				]
			`);
		});

		it("help pages", async () => {
			const s = setup();
			for (const cmd of [
				"ip!help listroles",
				"ip!help channels spacing",
				"ip!help spoiler",
			])
				expect(await run(s.general, s.member, cmd)).toMatchSnapshot(
					cmd,
				);
		});
	});

	it("help pages list the ported commands by name", async () => {
		const s = setup();
		const [channels] = await run(s.general, s.member, "ip!help channels");
		const [admin] = await run(
			s.general,
			s.member,
			"ip!help administration",
		);
		for (const page of [channels, admin]) {
			expect(page).not.toContain("(no help page)");
			expect(page).toContain("`ip!purge <message count>`");
		}
		expect(channels).toContain("`ip!send ");
		expect(channels).toContain("`ip!spoiler ");
	});

	it("help finds a command by its old name too", async () => {
		const s = setup();
		const [byName] = await run(s.general, s.member, "ip!help send");
		const [byAlias] = await run(
			s.general,
			s.member,
			"ip!help channels sendmany",
		);
		expect(byName).toContain("### send\n");
		expect(byAlias).toBe(byName);
	});

	it("registers /purge, /slowmode and /spoiler with these options", async () => {
		await t.bot.waitForEvent({ event: "slashCommandsSynced" });
		for (const name of ["purge", "slowmode", "spoiler"]) {
			const posted = t.discord.calls.find(
				(c) =>
					c.route === "POST /applications/:app/commands" &&
					c.body.name === name,
			);
			// as the sync compares it with Discord's copy (src/bot/slash-sync.ts normalizeOptions)
			const normalized = JSON.parse(
				JSON.stringify(posted?.body),
				(_k, v) =>
					v == null ||
					v === false ||
					(Array.isArray(v) && v.length === 0)
						? undefined
						: v,
			);
			expect(normalized).toMatchSnapshot(name);
		}
	});
});

function attachment(url: (filename: string) => string, filename: string) {
	return {
		id: snowflake(),
		filename,
		size: PNG.length,
		url: url(filename),
		proxy_url: url(filename),
		content_type: "image/png",
	};
}
