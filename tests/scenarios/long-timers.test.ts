// Features with minute-long timers, run with the bot's timers sped up 60×
// (useBot({ timerScale }), see tests/harness/fast-timers.cjs): one bot-minute
// is one real second.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { type FakeGuild, type FakeUser } from "../harness/fake-discord";

const SCALE = 60;
const POST_MSG = "POST /channels/:channel_id/messages";
const PUT_MY_REACTION =
	"PUT /channels/:channel_id/messages/:message_id/reactions/:emoji/@me";

describe("long timers (60× faster)", () => {
	const t = useBot({ timerScale: SCALE });

	function setup() {
		const guild = t.discord.createGuild();
		const channel = guild.addChannel("general");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		return { guild, channel, member, owner: guild.owner };
	}

	function rolesOf(guild: FakeGuild, user: FakeUser): string[] {
		return guild.members
			.get(user.id)!
			.roles.map((id) => guild.roles.find((r) => r.id === id)!.name)
			.sort();
	}

	describe("reaction ranking", () => {
		/**
		 * Reaction ranks for SUB-10 and SUB-15, seeded in the settings row (they are set
		 * up in the quickrank panel, quickrank*.test.ts) before the guild is delivered.
		 */
		async function withReactionRanks() {
			const guild = t.discord.createGuild();
			const e10 = t.discord.addEmoji(guild, "sub10");
			const e15 = t.discord.addEmoji(guild, "sub15");
			const sub15 = guild.addRole("SUB-15");
			const sub10 = guild.addRole("SUB-10");
			await t.bot.query(
				"insert into guilds (id, prefix, quickrank) values (?, 'ip!', ?)",
				[
					guild.id,
					JSON.stringify({
						nameAlias: {},
						timeAlias: [],
						emojiAlias: {
							[e10.id]: { role: sub10.id },
							[e15.id]: { role: sub15.id },
						},
						providesAlias: {},
					}),
				],
			);
			const channel = guild.addChannel("general");
			const member = t.discord.makeUser("member");
			guild.addMember(member);
			guild.roles.find((r) => r.name === "inter·punct")!.position = 100;
			t.discord.deliverGuild(guild);
			return { guild, channel, member, owner: guild.owner, e10, e15 };
		}

		it("not confirmed with ✅ within 60 s: the bot takes its ✅ away and gives nothing", async () => {
			const s = await withReactionRanks();
			const { e10 } = s;
			const target = t.discord.userSends(
				s.channel,
				s.member,
				"my run: 9:58",
			);
			const start = t.discord.mark();
			t.discord.userReacts(target, s.owner, e10);
			const check = await t.discord.waitForCall(
				(c) =>
					c.route === PUT_MY_REACTION &&
					c.params.message_id === target.id,
				{ after: start },
			);
			expect(check.params.emoji).toBe("✅");
			const removed = await t.discord.waitForCall(
				(c) =>
					c.method === "DELETE" && c.params.message_id === target.id,
				{ after: start, timeout: 5000 },
			);
			expect(t.discord.redact(`${removed.method} ${removed.route}`)).toBe(
				"DELETE DELETE /channels/:channel_id/messages/:message_id/reactions/:emoji/@me",
			);
			expect(removed.params.emoji).toBe("✅");
			// ~60 bot-seconds
			expect(removed.at - check.at).toBeGreaterThanOrEqual(
				60_000 / SCALE - 100,
			);
			expect(
				target.reactions.find((r) => r.emoji === "✅")?.user_ids,
			).not.toContain(t.discord.botUser.id);
			expect(rolesOf(s.guild, s.member)).toEqual([]);
			expect(
				t.discord.callsSince(start, (c) => c.route === POST_MSG),
			).toEqual([]);
		});

		it("more rank emojis before ✅ give all of those roles", async () => {
			const s = await withReactionRanks();
			const { e10, e15 } = s;
			const target = t.discord.userSends(s.channel, s.member, "my run");
			const start = t.discord.mark();
			t.discord.userReacts(target, s.owner, e10);
			await t.discord.waitForCall(
				(c) =>
					c.route === PUT_MY_REACTION &&
					c.params.message_id === target.id,
				{ after: start },
			);
			t.discord.userReacts(target, s.owner, e15);
			await new Promise((r) => setTimeout(r, 100));
			t.discord.userReacts(target, s.owner, "✅");
			const announce = await t.discord.waitForBotMessage(s.channel, {
				after: start,
			});
			expect(
				t.discord.redact(announce.body.content),
			).toMatchInlineSnapshot(
				`"<@<user:member>>, You were given the roles <@&<role:SUB-10>> and <@&<role:SUB-15>> by <@<user:owner>>"`,
			);
			expect(rolesOf(s.guild, s.member)).toEqual(["SUB-10", "SUB-15"]);
		});
	});

	describe("load", () => {
		/** The command message, the bot's message and every edit of it, in order. */
		async function load(s: ReturnType<typeof setup>, cmd: string) {
			const start = t.discord.mark();
			const msg = t.discord.userSends(s.channel, s.member, cmd);
			// 3 + 6 + 9 + 12 bot-seconds
			const deadline = Date.now() + 5000;
			while (
				t.discord.callsSince(start, (c) => c.method === "PATCH")
					.length < 4 &&
				Date.now() < deadline
			)
				await new Promise((r) => setTimeout(r, 50));
			return {
				msg,
				calls: t.discord
					.callsSince(start, (c) => c.method !== "GET")
					.map((c) => ({
						route: c.route,
						content: t.discord.redact(c.body?.content ?? null),
						allowed_mentions: c.body?.allowed_mentions,
					})),
			};
		}

		it("deletes the command, then edits its message for ~30 s before the text", async () => {
			const s = setup();
			const { msg, calls } = await load(s, "ip!load all done *now*");
			expect(msg.deleted).toBe(true);
			expect(calls).toMatchSnapshot();
		});

		it("without a text: only the success emoji", async () => {
			const s = setup();
			const { calls } = await load(s, "ip!load");
			expect(calls.at(-1)!.content).toMatchInlineSnapshot(
				`"<@<user:member>>, <:success:0> "`,
			);
		});
	});
});
