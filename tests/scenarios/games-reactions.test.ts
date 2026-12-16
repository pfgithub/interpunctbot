// Games played with reactions: trivia (opentdb.com, stubbed): answers are reactions,
// scored when the time runs out.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { ALL_PERMISSIONS, Perm } from "../../sim/fake-discord";
import { sleep } from "../../src/lib/sleep";
import { ROUTES } from "../../sim/fake-discord/route-names";

describe("reaction games", () => {
	// bot timers 10× faster: trivia's 20 s answer window is 2 s
	const t = useBot({ timerScale: 10 });

	function setup(opts: { botPermissions?: bigint } = {}) {
		const guild = t.discord.createGuild(opts);
		const general = guild.addChannel("general");
		const alice = t.discord.createUser("alice");
		const bob = t.discord.createUser("bob");
		const carol = t.discord.createUser("carol");
		const dave = t.discord.createUser("dave");
		for (const u of [alice, bob, carol, dave]) guild.addMember(u);
		t.discord.deliverGuild(guild);
		return { guild, general, alice, bob, carol, dave };
	}

	// ---------------------------------------------------------------- trivia

	describe("trivia", () => {
		// opentdb's encode=url3986: every string is percent-encoded (RFC 3986)
		const url3986 = (s: string) =>
			encodeURIComponent(s).replace(
				/[!'()*]/g,
				(c) => "%" + c.charCodeAt(0).toString(16).toUpperCase(),
			);
		const QUESTION = {
			response_code: 0,
			results: [
				{
					category: url3986("Science & Nature"),
					type: "multiple",
					difficulty: "easy",
					question: url3986(
						"What is H<sub>2</sub>O commonly called?",
					),
					correct_answer: "Water",
					incorrect_answers: ["Salt", "Wine", "Air"],
				},
			],
		};
		const stubQuestion = (q: unknown = QUESTION) =>
			t.discord.external.set(
				"opentdb.com/api.php?amount=1&encode=url3986",
				{
					status: 200,
					contentType: "application/json",
					body: JSON.stringify(q),
				},
			);

		it("full game: question, answers, winners in answer order", async () => {
			const s = setup();
			stubQuestion();
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.alice, "ip!trivia");
			const post = await t.discord.waitForBotMessage(s.general, {
				after: start,
			});
			expect(t.discord.redact(post.body.content)).toMatchInlineSnapshot(`
				"Trivia questions from <https://opentdb.com/>
				**Category**: Science & Nature
				**Difficulty**: easy
				> When the question appears, react with the correct answer before the time runs out."
			`);
			const game = t.discord.botMessagesIn(s.general).at(-1)!;

			// answers sorted: Air Salt Water Wine; two start with W, so A/B/C/D letters are used
			const firstEdit = await t.discord.waitForCall(
				(c) =>
					c.route === ROUTES.editMessage &&
					c.params.message === game.id,
				{ after: start },
			);
			expect(game.reactions.map((r) => r.emoji)).toEqual([
				"🇦",
				"🇧",
				"🇨",
				"🇩",
			]);
			expect(
				firstEdit.body.content.replace(
					/\*\*Time Left\*\*: \d+s/,
					"**Time Left**: Ns",
				),
			).toMatchInlineSnapshot(`
				"Trivia questions from <https://opentdb.com/>
				**Category**: Science & Nature
				**Difficulty**: easy
				**Question**: What is H\\<sub\\>2\\</sub\\>O commonly called?
				**Answers**:
				> 🇦 - Air
				> 🇧 - Salt
				> 🇨 - Water
				> 🇩 - Wine
				**Time Left**: Ns"
			`);

			// carol: wrong. bob: changes A → C (correct). alice: C (correct, after bob's first pick).
			// dave: a reaction that isn't an answer is removed.
			const mark = t.discord.mark();
			t.discord.userReacts(game, s.carol, "🇧");
			t.discord.userReacts(game, s.bob, "🇦");
			await sleep(50);
			t.discord.userReacts(game, s.bob, "🇨");
			await sleep(50);
			t.discord.userReacts(game, s.alice, "🇨");
			t.discord.userReacts(game, s.dave, "🍕");
			await t.discord.waitForCall(
				(c) => c.method === "DELETE" && c.params.user === s.dave.id,
				{ after: mark },
			);
			await t.discord.waitForCall(
				(c) => c.method === "DELETE" && c.params.user === s.bob.id,
				{ after: mark },
			);
			expect(
				t.discord
					.callsSince(mark, (c) => c.method === "DELETE")
					.map((c) =>
						t.discord.redact(
							`${decodeURIComponent(c.params.emoji!)} ${c.params.user}`,
						),
					)
					.sort(),
			).toEqual(["🇦 <user:bob>", "🍕 <user:dave>"]);

			// answering closes after 20 (bot) seconds
			const final = await t.discord.waitForCall(
				(c) =>
					c.route === ROUTES.editMessage &&
					c.params.message === game.id &&
					/Winners/.test(c.body.content),
				{ after: mark, timeout: 5_000 },
			);
			expect(t.discord.redact(final.body.content)).toMatchInlineSnapshot(`
				"Trivia questions from <https://opentdb.com/>
				**Category**: Science & Nature
				**Difficulty**: easy
				**Question**: What is H\\<sub\\>2\\</sub\\>O commonly called?
				**Answers**:
				> 🇦 - Air
				> 🇧 - Salt
				> 🇨 - Water
				> 🇩 - Wine
				**Correct Answer**: 🇨 - Water
				**Winners**: <@<user:bob>> and <@<user:alice>>"
			`);
		});

		it("the 20 seconds start once the answer reactions are there", async () => {
			const s = setup();
			stubQuestion();
			// each of the four reactions takes 0.6 s: longer than the 2 s window together
			t.discord.slowRoutes.set(
				"PUT /channels/:channel/messages/:message/reactions/:emoji/@me",
				600,
			);
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.alice, "ip!trivia");
			await t.discord.waitForBotMessage(s.general, { after: start });
			const game = t.discord.botMessagesIn(s.general).at(-1)!;
			// the first edit, once the reactions are there, shows the question
			const firstEdit = await t.discord.waitForCall(
				(c) =>
					c.route === ROUTES.editMessage &&
					c.params.message === game.id,
				{ after: start, timeout: 5_000 },
			);
			// alice answers right away, and is right
			t.discord.userReacts(game, s.alice, "🇨");
			const final = await t.discord.waitForCall(
				(c) =>
					c.route === ROUTES.editMessage &&
					c.params.message === game.id &&
					/Winners/.test(c.body.content),
				{ after: start, timeout: 5_000 },
			);
			expect(firstEdit.body.content).toMatch(/\*\*Time Left\*\*: 20s$/);
			expect(t.discord.redact(final.body.content)).toMatch(
				/\*\*Winners\*\*: <@<user:alice>>$/,
			);
		});

		it("answers are decoded, then sorted", async () => {
			const s = setup();
			stubQuestion({
				response_code: 0,
				results: [
					{
						category: url3986("General Knowledge"),
						type: "multiple",
						difficulty: "medium",
						question: url3986('When\'s "tea time"?'),
						correct_answer: url3986("2 o'clock"),
						incorrect_answers: ["100", "1000", "10:30"].map(
							url3986,
						),
					},
				],
			});
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.alice, "ip!trivia");
			await t.discord.waitForBotMessage(s.general, { after: start });
			const game = t.discord.botMessagesIn(s.general).at(-1)!;
			const firstEdit = await t.discord.waitForCall(
				(c) =>
					c.route === ROUTES.editMessage &&
					c.params.message === game.id,
				{ after: start },
			);
			expect(
				firstEdit.body.content.replace(
					/\*\*Time Left\*\*: \d+s/,
					"**Time Left**: Ns",
				),
			).toMatchInlineSnapshot(`
				"Trivia questions from <https://opentdb.com/>
				**Category**: General Knowledge
				**Difficulty**: medium
				**Question**: When\\'s \\"tea time\\"?
				**Answers**:
				> 🇦 - 100
				> 🇧 - 1000
				> 🇨 - 10\\:30
				> 🇩 - 2 o\\'clock
				**Time Left**: Ns"
			`);
		});

		it("needs Add Reactions and Manage Messages", async () => {
			const s = setup({
				botPermissions:
					ALL_PERMISSIONS &
					~Perm.Administrator &
					~Perm.ManageMessages,
			});
			stubQuestion();
			let start = t.discord.mark();
			t.discord.userSends(s.general, s.alice, "ip!trivia");
			let call = await t.discord.waitForBotMessage(s.general, {
				after: start,
			});
			expect(t.discord.redact(call.body.content)).toMatchInlineSnapshot(
				`"<@<user:alice>>, <:error:0> I need the **Manage Messages** permission in this channel to remove people's reactions in trivia. Give it to my role in the channel's permissions, then try again."`,
			);

			const s2 = setup({
				botPermissions:
					ALL_PERMISSIONS & ~Perm.Administrator & ~Perm.AddReactions,
			});
			s2.guild.setRolePermissions(
				s2.guild.everyone,
				s2.guild.everyone.permissions & ~Perm.AddReactions,
			);
			start = t.discord.mark();
			t.discord.userSends(s2.general, s2.alice, "ip!trivia");
			call = await t.discord.waitForBotMessage(s2.general, {
				after: start,
			});
			expect(t.discord.redact(call.body.content)).toMatchInlineSnapshot(
				`"<@<user:alice>>, <:error:0> I need the **Add Reactions** permission in this channel to play trivia. Give it to my role in the channel's permissions, then try again."`,
			);
		});

		it("a non-zero opentdb response code (e.g. 5, rate limited) is a user-facing error, not logged", async () => {
			const s = setup();
			stubQuestion({ response_code: 5, results: [] });
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.alice, "ip!trivia");
			const call = await t.discord.waitForBotMessage(s.general, {
				after: start,
			});
			expect(t.discord.redact(call.body.content)).toMatchInlineSnapshot(
				`"<@<user:alice>>, <:error:0> Couldn't get a trivia question right now. Try again in a few seconds."`,
			);
			expect(
				await t.bot.query(
					"select id from error_reports where guild_id = ?",
					[s.guild.id],
				),
			).toEqual([]);
		});

		it("an HTTP error from opentdb is the user-facing error, not reported", async () => {
			const s = setup();
			t.discord.external.set(
				"opentdb.com/api.php?amount=1&encode=url3986",
				{
					status: 503,
					contentType: "text/html",
					body: "<h1>busy</h1>",
				},
			);
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.alice, "ip!trivia");
			const call = await t.discord.waitForBotMessage(s.general, {
				after: start,
			});
			expect(call.body.content).toContain(
				"Couldn't get a trivia question right now.",
			);
			expect(
				await t.bot.query(
					"select id from error_reports where guild_id = ?",
					[s.guild.id],
				),
			).toEqual([]);
		});
	});
});
