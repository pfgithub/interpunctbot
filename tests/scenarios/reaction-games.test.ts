// Games played with reactions: trivia (opentdb.com, stubbed) and spyfall
// (join with ➕, start with ✅, roles are DMed).

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { ALL_PERMISSIONS, Perm } from "../harness/fake-discord";

const POST_MSG = "POST /channels/:channel_id/messages";
const PATCH_MSG = "PATCH /channels/:channel_id/messages/:message_id";

describe("reaction games", () => {
	// bot timers 10× faster: trivia's 20 s answer window is 2 s
	const t = useBot({ timerScale: 10 });

	function setup(opts: { botPermissions?: bigint } = {}) {
		const guild = t.discord.createGuild(opts);
		const general = guild.addChannel("general");
		const alice = t.discord.makeUser("alice");
		const bob = t.discord.makeUser("bob");
		const carol = t.discord.makeUser("carol");
		const dave = t.discord.makeUser("dave");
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
				(c) => c.route === PATCH_MSG && c.params.message_id === game.id,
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
			await new Promise((r) => setTimeout(r, 50));
			t.discord.userReacts(game, s.bob, "🇨");
			await new Promise((r) => setTimeout(r, 50));
			t.discord.userReacts(game, s.alice, "🇨");
			t.discord.userReacts(game, s.dave, "🍕");
			await t.discord.waitForCall(
				(c) => c.method === "DELETE" && c.params.user_id === s.dave.id,
				{ after: mark },
			);
			await t.discord.waitForCall(
				(c) => c.method === "DELETE" && c.params.user_id === s.bob.id,
				{ after: mark },
			);
			expect(
				t.discord
					.callsSince(mark, (c) => c.method === "DELETE")
					.map((c) =>
						t.discord.redact(
							`${decodeURIComponent(c.params.emoji)} ${c.params.user_id}`,
						),
					)
					.sort(),
			).toEqual(["🇦 <user:bob>", "🍕 <user:dave>"]);

			// answering closes after 20 (bot) seconds
			const final = await t.discord.waitForCall(
				(c) =>
					c.route === PATCH_MSG &&
					c.params.message_id === game.id &&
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
				(c) => c.route === PATCH_MSG && c.params.message_id === game.id,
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
				**Question**: When\\'s "tea time"?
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
			expect(t.discord.redact(call.body.content)).toMatchInlineSnapshot(`
				"<@<user:alice>>, <:error:<id>> I need permission to \`manage messages\` here to remove people's reactions in trivia
				> https://interpunct.info/help/fun/trivia"
			`);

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
			expect(t.discord.redact(call.body.content)).toMatchInlineSnapshot(`
				"<@<user:alice>>, <:error:<id>> I need permission to \`add reactions\` here to play trivia
				> https://interpunct.info/help/fun/trivia"
			`);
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
				`"<@<user:alice>>, <:error:<id>> Couldn't get a trivia question right now. Try again in a few seconds."`,
			);
			expect(
				await t.bot.query("select * from errors where guild = ?", [
					s.guild.id,
				]),
			).toEqual([]);
		});
	});

	// ---------------------------------------------------------------- spyfall

	describe("spyfall", () => {
		async function startInvite(s: ReturnType<typeof setup>) {
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.alice, "ip!spyfall");
			const post = await t.discord.waitForBotMessage(s.general, {
				after: start,
			});
			const invite = t.discord.botMessagesIn(s.general).at(-1)!;
			await t.discord.waitForCall(
				(c) =>
					c.route.endsWith("/reactions/:emoji/@me") &&
					c.params.emoji === "✅",
				{ after: start },
			);
			return { post, invite, start };
		}

		it("join with ➕, start with ✅: everyone is DMed a role, exactly one is the spy", async () => {
			const s = setup();
			const { post, invite } = await startInvite(s);
			expect(t.discord.redact(post.body.content)).toMatchInlineSnapshot(`
				"<@<user:alice>> is looking to start a game of **Spyfall**. 3-8 players are needed to play.
				=== **Players** (1) ===
				<@<user:alice>>
				==============
				React ➕ to join. <@<user:alice>>, React ✅ to start game."
			`);
			expect(invite.reactions.map((r) => r.emoji)).toEqual(["➕", "✅"]);

			t.discord.userReacts(invite, s.bob, "➕");
			t.discord.userReacts(invite, s.carol, "➕");
			await new Promise((r) => setTimeout(r, 100));
			// only the starter's ✅ counts
			t.discord.userReacts(invite, s.bob, "✅");
			await new Promise((r) => setTimeout(r, 100));
			expect(invite.deleted).toBe(false);
			const mark = t.discord.mark();
			t.discord.userReacts(invite, s.alice, "✅");

			const done = await t.discord.waitForBotMessage(s.general, {
				after: mark,
				match: /Started game/,
			});
			expect(t.discord.redact(done.body.content)).toMatchInlineSnapshot(`
				"<@<user:alice>>, <:success:<id>> Started game with <@<user:alice>>
				<@<user:bob>>
				<@<user:carol>>"
			`);
			expect(invite.deleted).toBe(true);

			const dms = [s.alice, s.bob, s.carol].map((u) => {
				const ch = t.discord.dmChannelFor(u);
				return t.discord.botMessagesIn(ch).map((m) => m.content);
			});
			for (const d of dms) {
				expect(d).toHaveLength(1);
				expect(d[0]).toMatch(
					/^=== Spyfall ===\nLocation: \*\*.+\*\* \nRole: \*.+\*$/,
				);
			}
			const locations = dms.map(
				(d) => /Location: \*\*(.+)\*\*/.exec(d[0])![1],
			);
			expect(locations.filter((l) => l === "Spy")).toHaveLength(1);
			expect(new Set(locations.filter((l) => l !== "Spy")).size).toBe(1);
		});

		it("joins that arrive while the bot is still adding its own reactions count", async () => {
			// The bot's ✅ is recorded before Discord answers it; players who react in between
			// must not be lost (the collector used to start only after the answer).
			t.discord.slowResponses.set(
				"PUT /channels/:channel_id/messages/:message_id/reactions/:emoji/@me",
				500,
			);
			const s = setup();
			const { invite } = await startInvite(s);
			t.discord.userReacts(invite, s.bob, "➕");
			t.discord.userReacts(invite, s.carol, "➕");
			await new Promise((r) => setTimeout(r, 700));
			const mark = t.discord.mark();
			t.discord.userReacts(invite, s.alice, "✅");
			const done = await t.discord.waitForBotMessage(s.general, {
				after: mark,
			});
			expect(t.discord.redact(done.body.content)).toMatch(
				/Started game with <@<user:alice>>\n<@<user:bob>>\n<@<user:carol>>$/,
			);
		});

		it("fewer than 3 players", async () => {
			const s = setup();
			const { invite } = await startInvite(s);
			t.discord.userReacts(invite, s.bob, "➕");
			await new Promise((r) => setTimeout(r, 100));
			const mark = t.discord.mark();
			t.discord.userReacts(invite, s.alice, "✅");
			const done = await t.discord.waitForBotMessage(s.general, {
				after: mark,
			});
			expect(t.discord.redact(done.body.content)).toMatchInlineSnapshot(
				`"<@<user:alice>>, <:error:<id>> Not enough players to start game. Must have 3-8 players."`,
			);
			expect(t.discord.dmChannels.has(s.bob.id)).toBe(false);
		});

		it("extra words show usage", async () => {
			const s = setup();
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.alice, "ip!spyfall now");
			const call = await t.discord.waitForBotMessage(s.general, {
				after: start,
			});
			expect(t.discord.redact(call.body.content)).toMatchInlineSnapshot(
				`"<@<user:alice>>, <:error:<id>> Usage: \`ip!spyfall\` (<https://interpunct.info/help/fun/spyfall>)"`,
			);
			expect(
				t.discord.callsSince(start, (c) => c.route === POST_MSG),
			).toHaveLength(1);
		});
	});
});
