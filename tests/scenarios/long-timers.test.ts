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
		const voter = t.discord.makeUser("voter");
		guild.addMember(member);
		guild.addMember(voter);
		const sub15 = guild.addRole("SUB-15");
		const sub10 = guild.addRole("SUB-10");
		guild.roles.find((r) => r.name === "inter·punct")!.position = 100;
		t.discord.deliverGuild(guild);
		return {
			guild,
			channel,
			member,
			voter,
			owner: guild.owner,
			sub10,
			sub15,
		};
	}

	function rolesOf(guild: FakeGuild, user: FakeUser): string[] {
		return guild.members
			.get(user.id)!
			.roles.map((id) => guild.roles.find((r) => r.id === id)!.name)
			.sort();
	}

	describe("reaction ranking", () => {
		async function withReactionRanks(s: ReturnType<typeof setup>) {
			const e10 = t.discord.addEmoji(s.guild, "sub10");
			const e15 = t.discord.addEmoji(s.guild, "sub15");
			for (const [e, role] of [
				[e10, s.sub10],
				[e15, s.sub15],
			] as const) {
				const start = t.discord.mark();
				t.discord.userSends(
					s.channel,
					s.owner,
					`ip!quickrank add reaction <:${e.name}:${e.id}> <@&${role.id}>`,
				);
				const reply = await t.discord.waitForBotMessage(s.channel, {
					after: start,
				});
				expect(reply.body.content).toMatch(/Done!/);
			}
			return { e10, e15 };
		}

		it("not confirmed with ✅ within 60 s: the bot takes its ✅ away and gives nothing", async () => {
			const s = setup();
			const { e10 } = await withReactionRanks(s);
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
				"DELETE DELETE /channels/:channel_id/messages/:message_id/reactions/:emoji",
			);
			expect(removed.params.emoji).toBe("✅");
			// ~60 bot-seconds
			expect(removed.at - check.at).toBeGreaterThanOrEqual(
				60_000 / SCALE - 100,
			);
			expect(target.reactions.map((r) => r.emoji)).not.toContain("✅");
			expect(rolesOf(s.guild, s.member)).toEqual([]);
			expect(
				t.discord.callsSince(start, (c) => c.route === POST_MSG),
			).toEqual([]);
		});

		it("more rank emojis before ✅ give all of those roles", async () => {
			const s = setup();
			const { e10, e15 } = await withReactionRanks(s);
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

	it("vote: tallies reactions and ends after 60 s of no new votes", async () => {
		const s = setup();
		const start = t.discord.mark();
		t.discord.userSends(s.channel, s.member, "ip!vote cats are great");
		await t.discord.waitForCall(
			(c) => c.route === PUT_MY_REACTION && c.params.emoji === "👎",
			{ after: start },
		);
		const vote = t.discord.botMessagesIn(s.channel).at(-1)!;
		t.discord.userReacts(vote, s.voter, "👍");
		t.discord.userReacts(vote, s.owner, "👍");
		const end = await t.discord.waitForCall(
			(c) =>
				c.method === "PATCH" &&
				c.params.message_id === vote.id &&
				/Voting ended/.test(c.body.content),
			{ after: start, timeout: 5000 },
		);
		expect(end.body.content).toMatchInlineSnapshot(
			`"VOTE: cats are great (Votes: +2, 100%, Voting ended.)"`,
		);
	});

	it("vote: keeps going past 15 minutes while people keep voting", async () => {
		const s = setup();
		const start = t.discord.mark();
		t.discord.userSends(s.channel, s.member, "ip!vote dogs are great");
		await t.discord.waitForCall(
			(c) => c.route === PUT_MY_REACTION && c.params.emoji === "👎",
			{ after: start },
		);
		const vote = t.discord.botMessagesIn(s.channel).at(-1)!;
		const ended = () =>
			t.discord
				.callsSince(start)
				.some(
					(c) =>
						c.method === "PATCH" &&
						c.params.message_id === vote.id &&
						/Voting ended/.test(c.body.content),
				);
		// a new voter every 18 bot-seconds for 17 bot-minutes
		for (let i = 0; i < 57; i++) {
			const voter = t.discord.makeUser(`voter${i}`);
			s.guild.addMember(voter);
			t.discord.userReacts(vote, voter, "👍");
			await new Promise((r) => setTimeout(r, 300));
			expect(ended()).toBe(false);
		}
		const end = await t.discord.waitForCall(
			(c) =>
				c.method === "PATCH" &&
				c.params.message_id === vote.id &&
				/Voting ended/.test(c.body.content),
			{ after: start, timeout: 5000 },
		);
		expect(end.body.content).toMatchInlineSnapshot(
			`"VOTE: dogs are great (Votes: +57, 100%, Voting ended.)"`,
		);
	}, 40_000);
});
