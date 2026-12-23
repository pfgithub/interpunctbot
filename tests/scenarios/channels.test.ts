import http from "node:http";
import type { AddressInfo } from "node:net";
import { beforeEach, describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { textOf } from "../harness/layout";
import { Panel } from "../harness/features/panels";
import {
	ALL_PERMISSIONS,
	Perm,
	snowflake,
	type FakeChannel,
	type FakeMessage,
	type FakeUser,
} from "../../sim/fake-discord";
import { postsAnswering } from "../harness/conversation";
import { ROUTES } from "../../sim/fake-discord/route-names";
import { allComponents } from "../../sim/flow/view";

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

/**
 * The bot's own timers run this many times faster here (sim/start-bot/fast-timers.cjs): purge's
 * progress edits come every 3 s / TIMER_SCALE.
 */
const TIMER_SCALE = 3;

describe("channel management", () => {
	const t = useBot({
		timerScale: TIMER_SCALE,
	});

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const other = guild.addChannel("other");
		const member = guild.addUser("member");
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

	/**
	 * `user` sends `text` in #general: the reply purge edits into its result (the last edit
	 * that says what it deleted), as text.
	 */
	async function purgeDone(
		s: ReturnType<typeof setup>,
		text: string,
		user: FakeUser = s.owner,
	): Promise<{ start: number; done: string; command: FakeMessage }> {
		const start = t.discord.mark();
		const command = t.discord.userSends(s.general, user, text);
		const edit = await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.editMessage &&
				textOf(c.body).includes("Deleted"),
			{ after: start, timeout: 15_000 },
		);
		return { start, done: t.discord.redact(textOf(edit.body)), command };
	}

	/** Run a command and return everything the bot posted in that channel. */
	async function run(
		channel: ReturnType<typeof setup>["general"],
		user: FakeUser,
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

			const { start, done } = await purgeDone(s, "ip!purge 4");
			expect(done).toMatchInlineSnapshot(
				`
				"<@<user:owner>>, 
				<:success:0> Deleted 3 messages in this channel. Kept 1 pinned message."
			`,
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
			// the reply that counted them stays, as the result
			expect(t.discord.botMessagesIn(s.general)).toHaveLength(1);
		});

		it("rejects counts outside 1..100", async () => {
			const s = setup();
			expect(await run(s.general, s.owner, "ip!purge 0"))
				.toMatchInlineSnapshot(`
					[
					  "<:error:0> The count must be at least 1.",
					]
				`);
			expect(await run(s.general, s.owner, "ip!purge 101"))
				.toMatchInlineSnapshot(`
					[
					  "<:error:0> The count must be between 1 and 100.",
					]
				`);
		});

		it("requires Manage Messages in the channel", async () => {
			const s = setup();
			expect(await run(s.general, s.member, "ip!purge 2"))
				.toMatchInlineSnapshot(`
					[
					  "<:error:0> You need the **Manage Messages** permission in this channel to use \`ip!purge\`.",
					]
				`);
		});
	});

	describe("purge asks first", () => {
		// the question's expiry moves with the clock: shown as <t:…:R>
		beforeEach(() => {
			t.discord.redactTimes = true;
		});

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
					(c) =>
						c.route === ROUTES.bulkDelete ||
						c.route === ROUTES.deleteMessage,
				)
				.flatMap((c) =>
					c.route === ROUTES.bulkDelete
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
			const asked = Date.now();
			const { confirm, command } = await ask(s, 2);
			// it expires 5 minutes after it was asked
			const expires = Number(
				[...confirm.text.matchAll(/<t:(\d+):R>/g)].at(-1)?.[1],
			);
			expect(expires * 1000 - asked).toBeGreaterThanOrEqual(
				5 * 60_000 - 1000,
			);
			expect(expires * 1000 - asked).toBeLessThan(5 * 60_000 + 10_000);
			expect(t.discord.redact(confirm.text)).toMatchInlineSnapshot(`
				"**Delete the last 2 messages in this channel?**
				The count includes your command message. Pinned messages are kept. You can't undo this.
				-# **Don't ask again** does it now, and next time does it without asking.
				-# From <@<user:owner>> (1) and <@<user:member>> (1), the oldest <t:…:R>
				-# Expires <t:…:R>"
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
			// the question became the result; nothing else was posted
			expect(t.discord.botMessagesIn(s.general)).toHaveLength(1);
		});

		it("in the text form, the result goes after a few seconds", async () => {
			const s = setup();
			t.discord.userSends(s.general, s.member, "m1");
			await t.discord.barrier(s.general);
			const { confirm } = await ask(s, 1);
			const start = t.discord.mark();
			await confirm.press("Delete 1 message");
			expect(confirm.text).toBe(
				"<:success:0> Deleted 1 message in this channel.",
			);
			await t.discord.waitForCall(
				(c) =>
					c.route === ROUTES.deleteMessage &&
					c.params.message === confirm.message.id,
				{ after: start, timeout: 30_000 },
			);
		}, 40_000);

		it("filters: only the matching messages among the last N go, and the question names the filters", async () => {
			const s = setup();
			const spam = t.discord.userSends(
				s.general,
				s.member,
				"join discord.gg/x",
			);
			t.discord.userSends(s.general, s.member, "hello");
			t.discord.userSends(s.general, s.owner, "see discord.gg/y");
			t.discord.webhookSends(s.general, "Hook", "posted");
			await t.discord.barrier(s.general);
			const start = t.discord.mark();
			t.discord.userSends(
				s.general,
				s.owner,
				`ip!purge 10 <@${s.member.id}> contains DISCORD.GG`,
			);
			await t.discord.waitForBotMessage(s.general, { after: start });
			const confirm = new Panel(
				t.discord,
				t.discord.botMessagesIn(s.general).at(-1)!,
				s.owner,
			);
			expect(t.discord.redact(confirm.text)).toMatchInlineSnapshot(`
				"**Delete the matching messages among the last 10 messages in this channel?**
				Only messages from <@<user:member>>.
				Only messages containing “DISCORD.GG”.
				The count includes your command message. Pinned messages are kept. You can't undo this.
				-# **Don't ask again** does it now, and next time does it without asking.
				-# From <@<user:member>> (1), the oldest <t:…:R>
				-# Expires <t:…:R>"
			`);
			await confirm.press("Delete matching messages");
			expect(deleted(start)).toEqual([spam.id]);
			expect(confirm.text).toBe(
				"<:success:0> Deleted 1 message in this channel.",
			);
		});

		it("/purge bots: only messages from bots and webhooks; none matching deletes nothing", async () => {
			const s = setup();
			t.discord.userSends(s.general, s.member, "hi");
			const hook = t.discord.webhookSends(s.general, "Hook", "posted");
			await t.discord.barrier(s.general);
			const slash = async (options: unknown[]) => {
				const ix = t.discord.slashCommand(
					s.general,
					s.owner,
					"purge",
					options,
				);
				await t.discord.waitForInteractionResponse(ix);
				return new Panel(
					t.discord,
					t.discord.botMessagesIn(s.general).at(-1)!,
					s.owner,
				);
			};
			t.discord.storeInteractionReplies = true;
			try {
				const start = t.discord.mark();
				const confirm = await slash([
					{ type: 4, name: "count", value: 5 },
					{ type: 5, name: "bots", value: true },
				]);
				expect(confirm.text).toContain(
					"**Delete the matching messages among the last 5 messages in this channel?**\nOnly messages from bots and webhooks.\nPinned messages are kept.",
				);
				await confirm.press("Delete matching messages");
				expect(deleted(start)).toEqual([hook.id]);

				const none = await slash([
					{ type: 4, name: "count", value: 5 },
					{ type: 3, name: "contains", value: "nowhere" },
				]);
				await none.press("Delete matching messages");
				expect(none.text).toBe(
					"None of the last 5 messages match, so nothing was deleted.",
				);
			} finally {
				t.discord.storeInteractionReplies = false;
			}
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
			const admin = t.discord.createUser("admin");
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
					  "<:error:0> Only <@<user:owner>> can answer this. To delete messages yourself, use </purge:<id>>.",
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
			const start = t.discord.mark();
			await confirm.press("Don't ask again");
			expect(deleted(start)).toEqual([command.id]);
			expect(
				await t.bot.query(
					"select user_id, ask from skipped_asks where guild_id = ?",
					[s.guild.id],
				),
			).toEqual([{ user_id: s.owner.id, ask: "purge" }]);
			// the next one deletes at once
			expect((await purgeDone(s, "ip!purge 1")).done).toBe(
				"<@<user:owner>>, \n<:success:0> Deleted 1 message in this channel.",
			);
			// another member is still asked
			const admin = t.discord.createUser("admin");
			s.guild.addMember(admin, [
				s.guild.addRole("admins", Perm.ManageMessages),
			]);
			const asked = await ask(s, 1, admin);
			expect(asked.confirm.button("Delete 1 message")).toBeDefined();
		});

		it("/purge: Don't ask again is kept, so /purge, the text command and Delete from here down all delete at once", async () => {
			const s = setup();
			const msgs = [1, 2, 3].map((i) =>
				t.discord.userSends(s.general, s.member, "m" + i),
			);
			await t.discord.barrier(s.general);
			/** waits for the delete after `start` */
			const deletedAfter = (start: number) =>
				t.discord.waitForCall(
					(c) =>
						c.route === ROUTES.bulkDelete ||
						c.route === ROUTES.deleteMessage,
					{ after: start },
				);
			t.discord.storeInteractionReplies = true;
			try {
				const slash = async () => {
					const ix = t.discord.slashCommand(
						s.general,
						s.owner,
						"purge",
						[{ type: 4, name: "count", value: 1 }],
					);
					await t.discord.waitForInteractionResponse(ix);
					return new Panel(
						t.discord,
						t.discord.botMessagesIn(s.general).at(-1)!,
						s.owner,
					);
				};
				let start = t.discord.mark();
				const confirm = await slash();
				await confirm.press("Don't ask again");
				expect(deleted(start)).toEqual([msgs[2]!.id]);
				expect(
					await t.bot.query(
						"select user_id, ask from skipped_asks where guild_id = ?",
						[s.guild.id],
					),
				).toEqual([{ user_id: s.owner.id, ask: "purge" }]);
				// /purge again: no question
				start = t.discord.mark();
				const second = await slash();
				expect(second.button("Delete 1 message")).toBeUndefined();
				await deletedAfter(start);
				expect(deleted(start)).toEqual([msgs[1]!.id]);
				// Delete from here down: no question either
				start = t.discord.mark();
				const ix = t.discord.messageCommand(
					msgs[0]!,
					s.owner,
					"Delete from here down",
				);
				await t.discord.waitForInteractionResponse(ix);
				await deletedAfter(start);
				expect(deleted(start)).toEqual([msgs[0]!.id]);
			} finally {
				t.discord.storeInteractionReplies = false;
			}
			// nor the text command
			expect((await purgeDone(s, "ip!purge 1")).done).toBe(
				"<@<user:owner>>, \n<:success:0> Deleted 1 message in this channel.",
			);
		});

		it("Delete pressed after 5 minutes: the question expired, and nothing is deleted", async () => {
			const s = setup();
			const start = t.discord.mark();
			const { confirm } = await ask(s, 2);
			// the bot's clock can't be moved: the question's buttons say it was asked 6
			// minutes ago, as they would 6 minutes from now
			const asked = (Date.now() - 6 * 60_000).toString(36);
			for (const c of allComponents(confirm.components))
				if (c.custom_id)
					c.custom_id = c.custom_id.replace(
						/^(.*PURGE\|\w+\|\d+\|\d+\|)[0-9a-z]+/,
						`$1${asked}`,
					);
			await confirm.press("Delete 2 messages");
			expect(t.discord.redact(confirm.text)).toMatchInlineSnapshot(
				`"This confirmation expired after 5 minutes, so nothing was deleted. To try again, use </purge:<id>>."`,
			);
			expect(deleted(start)).toEqual([]);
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
					`ip!slowmode 1500ms <#${s.other.id}>`,
				),
			).toMatchInlineSnapshot(`
				[
				  "<:success:0> Slowmode in <#<channel:other>> is 2 seconds now.",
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

		it("doesn't set slowmode in a channel where the runner can't manage channels", async () => {
			const guild = t.discord.createGuild();
			const general = guild.addChannel("general");
			const mods = guild.addRole("channel mods", Perm.ManageChannels);
			const mod = guild.addUser("mod", [mods]);
			const locked = guild.addChannel("locked", {
				overwrites: [
					{
						id: mods.id,
						type: 0,
						allow: 0n,
						deny: Perm.ManageChannels,
					},
				],
			});
			t.discord.deliverGuild(guild);
			const start = t.discord.mark();
			expect(await run(general, mod, `ip!slowmode 5s <#${locked.id}>`))
				.toMatchInlineSnapshot(`
					[
					  "<:error:0> You need the **Manage Channels** permission in <#<channel:locked>> to set its slowmode.",
					]
				`);
			expect(
				t.discord.callsSince(
					start,
					(c) =>
						c.route === "PATCH /channels/:channel" &&
						c.params.channel === locked.id,
				),
			).toEqual([]);
		});

		it("Undo acts only while the slowmode is still the one it set", async () => {
			const s = setup();
			t.discord.storeInteractionReplies = true;
			try {
				const ix = t.discord.slashCommand(
					s.general,
					s.owner,
					"slowmode",
					[{ type: 3, name: "duration", value: "45m" }],
				);
				await t.discord.waitForInteractionResponse(ix);
				const reply = new Panel(
					t.discord,
					t.discord.botMessagesIn(s.general).at(-1)!,
					s.owner,
				);
				// someone set another slowmode in Discord's own settings
				s.general.rate_limit_per_user = 10;
				const start = t.discord.mark();
				await reply.press("Undo");
				expect(t.discord.redact(reply.message.content)).toBe(
					"The slowmode in <#<channel:general>> was changed since then and is 10 seconds now, so Undo changed nothing.",
				);
				expect(
					t.discord.callsSince(
						start,
						(c) => c.route === "PATCH /channels/:channel",
					),
				).toEqual([]);
			} finally {
				t.discord.storeInteractionReplies = false;
			}
		});

		it("/slowmode's duration suggests this channel's slowmode, then common ones", async () => {
			const s = setup();
			s.general.rate_limit_per_user = 30;
			const start = t.discord.mark();
			t.discord.autocomplete(s.general, s.owner, "slowmode", [
				{ type: 3, name: "duration", value: "", focused: true },
			]);
			const call = await t.discord.waitForCall(
				(c) =>
					c.route ===
					"POST /interactions/:interaction/:token/callback",
				{ after: start },
			);
			expect(
				(call.body.data.choices as { name: string; value: string }[])
					.slice(0, 4)
					.map((c) => `${c.name} → ${c.value}`),
			).toEqual([
				"30 seconds (now) → 30s",
				"Off → 0s",
				"5 seconds → 5s",
				"10 seconds → 10s",
			]);
		});

		it("can set values Discord's UI doesn't offer, like 45 minutes", async () => {
			const s = setup();
			const start = t.discord.mark();
			expect(
				await run(
					s.general,
					s.owner,
					`ip!slowmode 45 minutes <#${s.other.id}>`,
				),
			).toMatchInlineSnapshot(`
				[
				  "<:success:0> Slowmode in <#<channel:other>> is 45 minutes now.",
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
					`ip!slowmode 5s <#${s.other.id}>`,
				),
			).toMatchInlineSnapshot(`
				[
				  "<:error:0> You need the **Manage Channels** permission to use \`ip!slowmode\`.",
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
				  "<:success:0> Sent in <#<channel:other>> and <#<channel:third>>.",
				]
			`);
			const sent = t.discord.callsSince(
				start,
				(c) =>
					c.route === ROUTES.postMessage &&
					c.params.channel !== s.general.id,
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
				  "<:warning:0> Sent in <#<channel:other>>, but not everywhere.
				inter·punct can't send messages in <#<channel:locked>>. Give it **Send Messages** there, or choose another channel.",
				]
			`);
		});

		it("doesn't send to a channel the runner can't see or write in", async () => {
			const guild = t.discord.createGuild();
			const general = guild.addChannel("general");
			const mods = guild.addRole("mods", Perm.ManageMessages);
			const mod = guild.addUser("mod", [mods]);
			// staff only: the mod can't see it
			const staff = guild.addChannel("staff", {
				overwrites: [
					{
						id: guild.id,
						type: 0,
						allow: 0n,
						deny: Perm.ViewChannel,
					},
				],
			});
			t.discord.deliverGuild(guild);
			const start = t.discord.mark();
			expect(await run(general, mod, `ip!send <#${staff.id}> hi`))
				.toMatchInlineSnapshot(`
					[
					  "<:error:0> The message wasn't sent.
					You can't send messages in <#<channel:staff>>, so inter·punct won't post there for you. Choose another channel.",
					]
				`);
			expect(
				t.discord
					.callsSince(start)
					.filter((c) => c.path === `/channels/${staff.id}/messages`),
			).toEqual([]);
		});

		it("needs at least one channel", async () => {
			const s = setup();
			expect(await run(s.general, s.owner, "ip!send hi"))
				.toMatchInlineSnapshot(`
					[
					  "Press **Write** to write the message and choose the channels. inter·punct posts it there.",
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
					  "<:error:0> Attach a file.",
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
						c.route === ROUTES.deleteMessage &&
						c.params.message === cmd.id,
					{ after: start },
				);
			});
		});

		it("keeps the file's alt text", async () => {
			const s = setup();
			await withCdn(PNG, async (url) => {
				const start = t.discord.mark();
				t.discord.userSends(s.general, s.member, "ip!spoiler", {
					attachments: [
						{ ...attachment(url, "cat.png"), description: "a cat" },
					],
				});
				const posted = await t.discord.waitForBotMessage(s.general, {
					after: start,
				});
				expect(
					(posted.body.attachments as { description?: string }[]).map(
						(a) => a.description,
					),
				).toEqual(["a cat"]);
			});
		});

		it("hides all of the text, its own || marks too, and works without text", async () => {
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

		it("a file over 25 MB is refused, and the command stays", async () => {
			const s = setup();
			await withCdn(Buffer.alloc(25 * 1024 * 1024 + 1), async (url) => {
				const start = t.discord.mark();
				const cmd = t.discord.userSends(
					s.general,
					s.member,
					"ip!spoiler huge",
					{ attachments: [attachment(url, "huge.png")] },
				);
				const reply = await t.discord.waitForBotMessage(s.general, {
					after: start,
				});
				expect(
					t.discord.redact(reply.body.content),
				).toMatchInlineSnapshot(
					`"<:error:0> That file is too big to post again: 25 MB at most."`,
				);
				expect(cmd.deleted).toBe(false);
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
				`"<:error:0> Attach only one file."`,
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
			const member = guild.addUser("member");
			t.discord.deliverGuild(guild);
			expect(await run(general, member, "ip!spoiler secret"))
				.toMatchInlineSnapshot(`
					[
					  "<:error:0> inter·punct needs the **Manage Messages** permission in this channel to use \`ip!spoiler\`. Give it to inter·punct's role in the channel's permissions, then try again.",
					]
				`);
		});
	});

	describe("purge: more", () => {
		it("one message: deleted on its own, not in bulk", async () => {
			const s = setup();
			await noPurgeQuestion(s);
			const {
				start,
				done,
				command: cmd,
			} = await purgeDone(s, "ip!purge 1");
			expect(done).toMatchInlineSnapshot(
				`
				"<@<user:owner>>, 
				<:success:0> Deleted 1 message in this channel."
			`,
			);
			const deletes = t.discord.callsSince(
				start,
				(c) =>
					c.route === ROUTES.deleteMessage ||
					c.route === ROUTES.bulkDelete,
			);
			// the command message alone
			expect(deletes.map((c) => [c.route, c.params.message === cmd.id]))
				.toMatchInlineSnapshot(`
				[
				  [
				    "DELETE /channels/:channel/messages/:message",
				    true,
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
			const { start } = await purgeDone(s, "ip!purge 4");
			const deletes = t.discord.callsSince(
				start,
				(c) =>
					c.route === ROUTES.deleteMessage ||
					c.route === ROUTES.bulkDelete,
			);
			expect(deletes[0]!.route).toBe(ROUTES.bulkDelete);
			expect(deletes[0]!.body.messages).toContain(recent.id);
			expect(
				deletes
					.slice(1, 3)
					.map((c) => c.params.message)
					.sort(),
			).toEqual(old.map((m) => m.id).sort());
			expect(old.every((m) => m.deleted)).toBe(true);
		});

		it("the reply counts every message while old ones go one at a time, bulk-deleted ones too", async () => {
			// refreshed every 3 s (1 s at this TIMER_SCALE): at once after the bulk delete
			// (3 of 5), then after the first old message (4 of 5). Each old message takes 2/3 of
			// that, so the second refresh comes between the first old message and the second.
			const s = setup();
			await noPurgeQuestion(s);
			for (const i of [1, 2])
				t.discord.userSends(s.general, s.member, "old " + i, {
					id: snowflake(Date.now() - 20 * DAY + i),
				});
			for (const i of [1, 2])
				t.discord.userSends(s.general, s.member, "recent " + i);
			await t.discord.barrier(s.general);
			t.discord.slowRoutes.set(ROUTES.deleteMessage, 2000 / TIMER_SCALE);
			const { start } = await purgeDone(s, "ip!purge 5");
			expect(
				t.discord
					.callsSince(start, (c) => c.route === ROUTES.postMessage)
					.map((c) => t.discord.redact(textOf(c.body))),
			).toEqual(["<@<user:owner>>, \n**Deleting 5 messages…**"]);
			expect(
				t.discord
					.callsSince(start, (c) => c.route === ROUTES.editMessage)
					.map((c) => t.discord.redact(textOf(c.body))),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, 
				**Deleting 5 messages…**
				3 of 5 deleted.
				-# Messages older than two weeks go one at a time, so this takes a while.",
				  "<@<user:owner>>, 
				**Deleting 5 messages…**
				4 of 5 deleted.
				-# Messages older than two weeks go one at a time, so this takes a while.",
				  "<@<user:owner>>, 
				<:success:0> Deleted 5 messages in this channel.",
				]
			`);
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
				`"<:error:0> inter·punct needs the **Manage Messages** permission in this channel to use \`ip!purge\`. Give it to inter·punct's role in the channel's permissions, then try again."`,
			);
			expect(t.discord.botMessagesIn(general)).toHaveLength(1);
			expect(
				t.discord.callsSince(
					start,
					(c) => c.route === ROUTES.bulkDelete,
				),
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

		it("deletes the last N messages (the command isn't one); its private answer becomes the result", async () => {
			const s = setup();
			await noPurgeQuestion(s);
			const msgs = [1, 2, 3].map((i) =>
				t.discord.userSends(s.general, s.member, "m" + i),
			);
			await t.discord.barrier(s.general);
			const start = t.discord.mark();
			const answer = await slash(s.general, s.owner, 2);
			expect(answer.data.flags & 64).toBe(64);
			expect(textOf(answer.data)).toBe("**Deleting 2 messages…**");
			const result = await t.discord.waitForCall(
				(c) =>
					c.route ===
					"PATCH /webhooks/:app/:token/messages/@original",
				{ after: start },
			);
			expect(textOf(result.body)).toBe(
				"<:success:0> Deleted 2 messages in this channel.",
			);
			const bulk = t.discord.callsSince(
				start,
				(c) => c.route === ROUTES.bulkDelete,
			);
			expect(bulk.map((c) => c.body.messages.sort())).toEqual([
				[msgs[1]!.id, msgs[2]!.id].sort(),
			]);
			// nothing in the channel
			expect(
				t.discord.callsSince(
					start,
					(c) => c.route === ROUTES.postMessage,
				),
			).toEqual([]);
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

	describe("Delete from here down (Apps)", () => {
		// the question's expiry moves with the clock: shown as <t:…:R>
		beforeEach(() => {
			t.discord.redactTimes = true;
		});

		/** `user` picks Apps → Delete from here down on `target`: the answer, and the interaction it answered. */
		async function fromHere(target: FakeMessage, user: FakeUser) {
			const ix = t.discord.messageCommand(
				target,
				user,
				"Delete from here down",
			);
			const r = await t.discord.waitForInteractionResponse(ix);
			return { r, ix };
		}

		it("on the last message: asks about it alone, and Delete deletes it", async () => {
			const s = setup();
			const last = t.discord.userSends(s.general, s.member, "oops");
			await t.discord.barrier(s.general);
			const { r, ix } = await fromHere(last, s.owner);
			expect(r.data.flags & 64).toBe(64);
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(`
				"**Delete this message?**
				Messages sent before you answer go too. You can't undo this.
				-# **Don't ask again** does it now, and next time does it without asking.
				-# From <@<user:member>> (1), the oldest <t:…:R>
				-# Expires <t:…:R>"
			`);
			const confirm = new Panel(
				t.discord,
				t.discord.replyMessage(ix),
				s.owner,
			);
			const start = t.discord.mark();
			await confirm.press("Delete 1 message");
			expect(
				t.discord
					.callsSince(
						start,
						// in this channel: an earlier test's purge result deletes itself later
						(c) =>
							c.params.channel === s.general.id &&
							(c.route === ROUTES.bulkDelete ||
								c.route === ROUTES.deleteMessage),
					)
					.map((c) => c.params.message ?? c.body.messages),
			).toEqual([last.id]);
		});

		it("a pinned message after it is kept, and the question says so", async () => {
			const s = setup();
			const first = t.discord.userSends(s.general, s.member, "from here");
			t.discord.userSends(s.general, s.member, "keep me", {
				pinned: true,
			});
			t.discord.userSends(s.general, s.member, "and this");
			await t.discord.barrier(s.general);
			const { r } = await fromHere(first, s.owner);
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(`
				"**Delete this message and the 2 messages after it?**
				Pinned messages are kept. Messages sent before you answer go too. You can't undo this.
				-# **Don't ask again** does it now, and next time does it without asking.
				-# From <@<user:member>> (2), the oldest <t:…:R>
				-# Expires <t:…:R>"
			`);
		});

		it("a message more than 100 messages up can't be deleted from", async () => {
			const s = setup();
			const first = t.discord.existingMessage(
				s.general,
				s.member,
				"long ago",
			);
			for (let i = 0; i < 100; i++)
				t.discord.existingMessage(s.general, s.member, "after " + i);
			const { r } = await fromHere(first, s.owner);
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(
				`"<:error:0> That message is more than 100 messages up, or it's gone. At most the last 100 can be deleted at once."`,
			);
		});

		it("without Manage Messages in that channel: refused, nothing deleted", async () => {
			const s = setup();
			const modRole = s.guild.addRole("mod", Perm.ManageMessages);
			const mod = t.discord.createUser("mod");
			s.guild.addMember(mod, [modRole]);
			const target = t.discord.userSends(s.general, s.member, "hi");
			await t.discord.barrier(s.general);
			s.guild.setRolePermissions(modRole, 0n);
			const { r } = await fromHere(target, mod);
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(
				`"<:error:0> You need the **Manage Messages** permission in this channel to use **Delete from here down**."`,
			);
			expect(target.deleted).toBe(false);
		});

		it("an old menu's Delete from here down button still asks", async () => {
			const s = setup();
			const target = t.discord.userSends(s.general, s.member, "hi");
			await t.discord.barrier(s.general);
			const id = `MSGACT|purge|${s.general.id}|${target.id}`;
			const old = t.discord.botMessageWith(s.general, [id]);
			const r = await t.discord.waitForInteractionResponse(
				t.discord.clickButton(old, s.owner, id),
			);
			expect(t.discord.redact(textOf(r.data))).toContain(
				"**Delete this message and the 1 message after it?**",
			);
		});
	});

	describe("slowmode: more", () => {
		it("works in voice channels and threads, not in announcement channels", async () => {
			const s = setup();
			const voice = s.guild.addChannel("voice", { type: 2 });
			const thread = s.guild.addChannel("thread", {
				type: 11,
				parent_id: s.general.id,
			});
			const news = s.guild.addChannel("news", { type: 5 });
			await t.discord.barrier(s.general);
			for (const c of [voice, thread]) {
				const start = t.discord.mark();
				await run(s.general, s.owner, `ip!slowmode 5s <#${c.id}>`);
				expect(
					t.discord
						.callsSince(
							start,
							(x) => x.route === "PATCH /channels/:channel",
						)
						.map((x) => [
							x.params.channel,
							x.body.rate_limit_per_user,
						]),
				).toEqual([[c.id, 5]]);
			}
			expect(await run(news, s.owner, "ip!slowmode 5s"))
				.toMatchInlineSnapshot(`
					[
					  "<:error:0> Discord has no slowmode in announcement channels or categories.",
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
					`ip!slowmode 0s <#${s.other.id}>`,
				),
			).toMatchInlineSnapshot(`
				[
				  "<:success:0> Slowmode in <#<channel:other>> is off now.",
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
					`ip!slowmode 6h 1s <#${s.other.id}>`,
				),
			).toEqual(["<:error:0> Slowmode can be at most 6 hours."]);
			expect(
				await run(
					s.general,
					s.owner,
					`ip!slowmode 6h <#${s.other.id}>`,
				),
			).toEqual([
				"<:success:0> Slowmode in <#<channel:other>> is 6 hours now.",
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
				`ip!slowmode <#${s.other.id}>`,
				`ip!slowmode soon <#${s.other.id}>`,
				"ip!slowmode 5s",
				"ip!slowmode set #other 5s",
			])
				expect(await run(s.general, s.owner, cmd)).toMatchSnapshot();
		});

		it("/slowmode: this channel by default, privately, with Undo", async () => {
			const s = setup();
			const slash = async (user: FakeUser, options: unknown[]) =>
				t.discord.redact(
					await t.discord.waitForInteractionResponse(
						t.discord.slashCommand(
							s.general,
							user,
							"slowmode",
							options,
						),
					),
				);
			t.discord.storeInteractionReplies = true;
			try {
				const start = t.discord.mark();
				const answer = await slash(s.owner, [
					{ type: 3, name: "duration", value: "45m" },
				]);
				expect(answer.data.flags & 64).toBe(64);
				expect(textOf(answer.data)).toBe(
					"<:success:0> Slowmode in <#<channel:general>> is 45 minutes now.",
				);
				const reply = new Panel(
					t.discord,
					t.discord.botMessagesIn(s.general).at(-1)!,
					s.owner,
				);
				expect(reply.button("Undo")).toBeDefined();
				await reply.press("Undo");
				expect(t.discord.redact(reply.message.content)).toBe(
					"Slowmode in <#<channel:general>> is off again.",
				);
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
					    "<channel:general>",
					    2700,
					    "Set by owner (<user:owner>)",
					  ],
					  [
					    "<channel:general>",
					    0,
					    "Set by owner (<user:owner>)",
					  ],
					]
				`);
				// another channel, by its option
				expect(
					textOf(
						(
							await slash(s.owner, [
								{ type: 3, name: "duration", value: "10s" },
								{ type: 7, name: "channel", value: s.other.id },
							])
						).data,
					),
				).toBe(
					"<:success:0> Slowmode in <#<channel:other>> is 10 seconds now.",
				);
			} finally {
				t.discord.storeInteractionReplies = false;
			}
			expect(
				await slash(s.owner, [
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
				    "components": [
				      {
				        "components": [
				          {
				            "custom_id": "#0#HELP_PAGE|/help/channels/slowmode",
				            "emoji": {
				              "name": "❔",
				            },
				            "label": "Help",
				            "style": 2,
				            "type": 2,
				          },
				        ],
				        "type": 1,
				      },
				    ],
				    "content": "<:error:0> This needs a length of time, like 10s, 5m or 1h.",
				    "flags": 64,
				  },
				  "kind": "callback",
				  "type": 4,
				}
			`);
			expect(
				await slash(s.member, [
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
				    "content": "<:error:0> You need the **Manage Channels** permission to use </slowmode:<id>>.",
				    "flags": 64,
				  },
				  "kind": "callback",
				  "type": 4,
				}
			`);
		});

		it("the old slowmode set says where it went", async () => {
			const s = setup();
			expect(
				await run(
					s.general,
					s.owner,
					`ip!slowmode set <#${s.other.id}> 5s`,
				),
			).toMatchInlineSnapshot(`
				[
				  "\`ip!slowmode set\` has a new home. Use </slowmode:<id>> in the channel, with the time.",
				]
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
				  "<:error:0> The message wasn't sent.
				<#<channel:voice>> isn't a text channel. Choose another channel.
				inter·punct can't send messages in <#<channel:locked>>. Give it **Send Messages** there, or choose another channel.",
				]
			`);
		});

		it("the old names sendmsg and channels sendMany say where they went, and send nothing", async () => {
			const s = setup();
			const start = t.discord.mark();
			for (const cmd of ["ip!channels sendMany #other hi", "ip!sendmsg"])
				expect(await run(s.general, s.owner, cmd)).toMatchSnapshot(cmd);
			expect(
				t.discord.callsSince(
					start,
					(c) =>
						c.route === ROUTES.postMessage &&
						c.params.channel === s.other.id,
				),
			).toEqual([]);
		});

		it("needs Manage Messages, and a server", async () => {
			const s = setup();
			expect(
				await run(s.general, s.member, `ip!send <#${s.other.id}> hi`),
			).toMatchInlineSnapshot(`
				[
				  "<:error:0> You need the **Manage Messages** permission to use \`ip!send\`.",
				]
			`);
			const dm = t.discord.dmChannelFor(s.member);
			expect(await run(dm, s.member, `ip!send <#${s.other.id}> hi`))
				.toMatchInlineSnapshot(`
					[
					  "<:error:0> You can only use \`ip!send\` in a server, not in DMs.",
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
					  "Press **Write** to write the message and choose the channels. inter·punct posts it there.",
					]
				`);
			expect(
				t.discord.callsSince(
					start,
					(c) =>
						c.route === ROUTES.postMessage &&
						c.params.channel === theirs.id,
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
				"ip!vote should we?",
				"ip!spyfall",
				"ip!settings discmoji",
				"ip!settings rankmoji",
				"ip!settings namescreening",
				"ip!settings events",
				"ip!settings permreplacements",
				"ip!help2",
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
					  "\`ip!settings logging\` isn't a command anymore. inter·punct stopped keeping message logs when Discord's rules for them changed, so there's nothing to download, reset or turn on or off. If you need a message log, another bot can keep one.",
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
			expect(page).toContain(
				"`ip!purge <message count> [member] [bots] [contains text]`",
			);
		}
		expect(channels).toContain("`ip!send ");
		expect(channels).toContain("`ip!spoiler ");
	});

	it("help finds send", async () => {
		const s = setup();
		const [byName] = await run(s.general, s.member, "ip!help send");
		expect(byName).toContain("### send\n");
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
