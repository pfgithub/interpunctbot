// The slash forms of trivia, randomword and the calculator (`/play trivia`, `/play
// randomword`, `/play calculator`): trivia's answer buttons and how a question ends, the
// random word's picture and its result as a reply, and the calculator only its player
// sees. Their text forms are in games-reactions.test.ts, games-random-word.test.ts and
// games-buttons.test.ts.

import { beforeEach, describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { FlowSession } from "../../sim/flow/runner";
import { messageTranscript, type ViewMessage } from "../../sim/flow/view";
import type { Step } from "../../sim/flow/format";
import { ROUTES } from "../../sim/fake-discord/route-names";

describe("trivia, randomword and calculator from /play", () => {
	// bot timers 10× faster: trivia's 20 s answer window is 2 s, randomword's 10 s is 1 s
	const t = useBot({ timerScale: 10 });
	// times move with the clock: shown as <t:…:R>
	beforeEach(() => {
		t.discord.redactTimes = true;
	});

	async function open() {
		const session = new FlowSession(t.discord, {
			users: [
				{ name: "alice", owner: true },
				{ name: "bob" },
				{ name: "cara" },
			],
			channels: [{ name: "games" }],
		});
		expect((await session.start()).every((r) => r.ok)).toBe(true);
		const step = async (as: string, s: Step) => {
			const r = await session.run({ as, in: "games", ...s });
			expect(r.error, JSON.stringify(s)).toBeUndefined();
		};
		const messages = (as: string): ViewMessage[] =>
			session
				.messagesFor(session.channel("games"), session.user(as))
				.map((m) => session.view(m));
		/** the newest message `as` sees, `back` messages before it */
		const text = (as: string, back = 0) =>
			t.discord.redact(
				messageTranscript(messages(as).at(-1 - back)!, session.names()),
			);
		/** the newest message everyone sees, `back` messages before it */
		const post = (back = 0) =>
			t.discord.redact(
				messageTranscript(
					messages("alice")
						.filter((m) => m.ephemeralFor === undefined)
						.at(-1 - back)!,
					session.names(),
				),
			);
		return { step, text, post, session, messages };
	}

	const QUESTION = {
		response_code: 0,
		results: [
			{
				category: "Science%20%26%20Nature",
				type: "multiple",
				difficulty: "easy",
				question: "Water%3F",
				correct_answer: "Water",
				incorrect_answers: ["Salt", "Wine", "Air"],
			},
		],
	};

	it("/play trivia: answer buttons only the presser sees the pick of, then the answer and who got it", async () => {
		const { step, text, post } = await open();
		t.discord.external.set("opentdb.com/api.php?amount=1&encode=url3986", {
			status: 200,
			contentType: "application/json",
			body: JSON.stringify(QUESTION),
		});
		const mark = t.discord.mark();
		await step("alice", { slash: "play", options: { game: "trivia" } });
		expect(post().replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/, "<time>"))
			.toMatchInlineSnapshot(`
				"inter·punct (alice used /play):
				  ### Trivia
				  -# Science & Nature · easy · from [Open Trivia Database](<https://opentdb.com/>)
				  **Water?**
				  Answers close <time>.
				  -# Press an answer. Only you see what you picked, and you can change it until the time is up.
				  [🇦 Air] [🇧 Salt] [🇨 Water] [🇩 Wine]"
			`);
		// cara changes her pick; bob is right; alice is wrong
		await step("cara", { click: "Air" });
		expect(text("cara")).toContain(
			"You picked 🇦 Air. You can change it until the time is up.",
		);
		await step("cara", { click: "Water" });
		expect(text("cara")).toContain("You changed your pick to 🇨 Water.");
		await step("bob", { click: "Water" });
		await step("alice", { click: "Salt" });
		// nobody else sees a pick
		expect(text("alice")).not.toContain("Water");
		// the question is the command's answer: it closes through the interaction
		await t.discord.waitForCall(
			(c) =>
				c.route === "PATCH /webhooks/:app/:token/messages/@original" &&
				/got it right/.test(JSON.stringify(c.body)),
			{ after: mark, timeout: 5_000 },
		);
		await step("alice", { pause: 100 });
		expect(post()).toMatchInlineSnapshot(`
			"inter·punct (edited, alice used /play):
			  ### Trivia
			  -# Science & Nature · easy · from [Open Trivia Database](<https://opentdb.com/>)
			  **Water?**
			  ▫️ 🇦 Air · 0
			  ▫️ 🇧 Salt · 1
			  ✅ 🇨 Water · 2
			  ▫️ 🇩 Wine · 0
			  🏆 @cara and @bob got it right.
			  [Another question]"
		`);
	});

	it("/play randomword answers with the picture in a box, and answers under it", async () => {
		const { step, post, session } = await open();
		t.discord.external.set("dummyimage.com/*", {
			status: 200,
			contentType: "image/png",
			body: "PNG",
		});
		const mark = t.discord.mark();
		await step("alice", {
			slash: "play",
			options: { game: "randomword" },
		});
		const picture = await t.discord.waitForCall(
			(c) => c.route === ROUTES.callback,
			{ after: mark },
		);
		expect(
			picture.body._files.map((f: { filename: string }) => f.filename),
		).toEqual(["type.png"]);
		const shown = post().replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/, "<time>");
		// the picture is the command's answer: Discord shows who used /play
		expect(shown).toContain("(alice used /play)");
		expect(shown).toContain(
			"Quick, type the word in the picture! The first to type it gets a trophy.\n  Time's up <time>.",
		);
		const result = await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.postMessage &&
				/nobody typed it/.test(c.body.content),
			{ after: mark, timeout: 5_000 },
		);
		// the word and the bot's win in one reply to the picture; nothing pings
		expect(result.body.content).toMatch(
			/^Time's up\. The word was \*\*.+\*\*, and nobody typed it in time, so inter·punct gets the trophy\.\n-# inter·punct's trophies in this server: 🏆+$/,
		);
		const message = t.discord
			.botMessagesIn(session.channel("games"))
			.find((m) => JSON.stringify(m).includes("type.png"));
		expect(result.body.message_reference?.message_id).toBe(message!.id);
		expect(result.body.allowed_mentions?.parse ?? []).toEqual([]);
	});

	it("/play calculator opens a calculator only its player sees", async () => {
		const { step, text, messages } = await open();
		await step("alice", {
			slash: "play",
			options: { game: "calculator" },
		});
		expect(text("alice")).toMatchInlineSnapshot(`
			"inter·punct (only alice, alice used /play):
			  \`\`\`
			  0
			  \`\`\`
			  [xʸ](off) [±] [⌫] [AC]
			  [7] [8] [9] [÷](off)
			  [4] [5] [6] [×](off)
			  [1] [2] [3] [-](off)
			  [0] [.] [=](off) [+](off)"
		`);
		await step("alice", { click: "7" });
		expect(text("alice")).toContain("7");
		// nobody else sees it
		expect(messages("bob")).toEqual([]);
	});
});
