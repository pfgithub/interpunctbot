// Trivia (opentdb.com, stubbed): the channel answers with buttons, each pick only the
// presser sees, and the question shows the answer and who got it when the time runs out.

import { beforeEach, describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { ALL_PERMISSIONS, Perm } from "../../sim/fake-discord";
import { sleep } from "../../src/lib/sleep";
import { ROUTES } from "../../sim/fake-discord/route-names";
import { type FakeUser } from "../../sim/fake-discord";
import { buttonsOf, idOf, labelRows, textOf } from "../harness/layout";

const EPHEMERAL = 1 << 6;

describe("trivia", () => {
	// bot timers 10× faster: trivia's 20 s answer window is 2 s
	const t = useBot({ timerScale: 10 });
	// times move with the clock: shown as <t:…:R>
	beforeEach(() => {
		t.discord.redactTimes = true;
	});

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

		/** ip!trivia: the question's message once posted, and its body. */
		async function ask(s: ReturnType<typeof setup>) {
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.alice, "ip!trivia");
			const post = await t.discord.waitForBotMessage(s.general, {
				after: start,
			});
			const game = t.discord.botMessagesIn(s.general).at(-1)!;
			return { start, post, game };
		}
		const at = (text: string) => text.replace(/<t:\d+:R>/, "<t:…:R>");

		it("full game: the question, private picks, then the answer and who got it, fastest first", async () => {
			const s = setup();
			stubQuestion();
			const { start, post, game } = await ask(s);
			expect(at(t.discord.redact(textOf(post.body))))
				.toMatchInlineSnapshot(`
					"### Trivia
					-# Science & Nature · easy · from [Open Trivia Database](<https://opentdb.com/>)
					**What is H\\<sub\\>2\\</sub\\>O commonly called?**
					Answers close <t:…:R>.
					-# Press an answer. Only you see what you picked, and you can change it until the time is up."
				`);
			// answers sorted: Air Salt Water Wine, lettered in that order
			expect(labelRows(post.body)).toMatchInlineSnapshot(`
				[
				  "Air | Salt | Water | Wine",
				]
			`);
			// nothing to react with
			expect(game.reactions).toEqual([]);

			// carol: wrong. bob: changes A → C (correct). alice: C (correct, after bob's
			// change)
			const press = async (user: FakeUser, label: string) =>
				await t.discord.waitForInteractionResponse(
					t.discord.clickButton(game, user, idOf(post.body, label)),
				);
			const carol = await press(s.carol, "Salt");
			expect(carol.data.flags).toBe(EPHEMERAL);
			expect(carol.data.content).toBe(
				"You picked 🇧 Salt. You can change it until the time is up.",
			);
			await press(s.bob, "Air");
			await sleep(50);
			const changed = await press(s.bob, "Water");
			expect(changed.data.content).toBe(
				"You changed your pick to 🇨 Water.",
			);
			await sleep(50);
			await press(s.alice, "Water");

			// answering closes after 20 (bot) seconds
			const final = await t.discord.waitForCall(
				(c) =>
					c.route === ROUTES.editMessage &&
					c.params.message === game.id &&
					/got it right/.test(textOf(c.body)),
				{ after: start, timeout: 5_000 },
			);
			expect(t.discord.redact(textOf(final.body))).toBe(
				[
					"### Trivia",
					"-# Science & Nature · easy · from [Open Trivia Database](<https://opentdb.com/>)",
					"**What is H\\<sub\\>2\\</sub\\>O commonly called?**",
					"▫️ 🇦 Air · 0",
					"▫️ 🇧 Salt · 1",
					"✅ 🇨 Water · 2",
					"▫️ 🇩 Wine · 0",
					"🏆 <@<user:bob>> and <@<user:alice>> got it right.",
				].join("\n"),
			);
			expect(buttonsOf(final.body).map((b) => b.label)).toEqual([
				"Another question",
			]);
			// Another question asks a new one in the channel
			const again = t.discord.mark();
			const r = await t.discord.waitForInteractionResponse(
				t.discord.clickButton(
					game,
					s.carol,
					idOf(game, "Another question"),
				),
			);
			expect(r.data?.flags & EPHEMERAL).toBe(EPHEMERAL);
			const next = await t.discord.waitForBotMessage(s.general, {
				after: again,
			});
			expect(textOf(next.body)).toMatch(/^### Trivia\n/);
		});

		it("a press after the question closed says so", async () => {
			const s = setup();
			stubQuestion();
			const { start, post, game } = await ask(s);
			const drawn = t.discord.olderRender(game);
			await t.discord.waitForCall(
				(c) =>
					c.route === ROUTES.editMessage &&
					c.params.message === game.id,
				{ after: start, timeout: 5_000 },
			);
			const late = await t.discord.waitForInteractionResponse(
				t.discord.clickButton(drawn, s.bob, idOf(post.body, "Water")),
			);
			expect(t.discord.redact(late.data.content)).toBe(
				"<:error:0> This question has closed. For another one, use </play:<id>>.",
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
			const { post } = await ask(s);
			expect(at(textOf(post.body))).toMatchInlineSnapshot(`
				"### Trivia
				-# General Knowledge · medium · from [Open Trivia Database](<https://opentdb.com/>)
				**When\\'s \\"tea time\\"?**
				Answers close <t:…:R>.
				-# Press an answer. Only you see what you picked, and you can change it until the time is up."
			`);
			expect(labelRows(post.body)).toMatchInlineSnapshot(`
				[
				  "100 | 1000 | 10:30 | 2 o'clock",
				]
			`);
		});

		it("needs neither Add Reactions nor Manage Messages", async () => {
			const s = setup({
				botPermissions:
					ALL_PERMISSIONS &
					~Perm.Administrator &
					~Perm.ManageMessages &
					~Perm.AddReactions,
			});
			stubQuestion();
			const { post } = await ask(s);
			expect(textOf(post.body)).toContain("### Trivia");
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
				`"<:error:0> Couldn't get a trivia question right now. Try again in a few seconds."`,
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
