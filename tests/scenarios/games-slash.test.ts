// The slash forms of trivia, randomword and the calculator (`/play trivia`, `/play
// randomword`, `/play calculator`), and what trivia's last edit may ping. Their text
// forms are in reaction-games.test.ts, message-tools.test.ts and button-games.test.ts.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { rowsOf, textOf } from "../harness/layout";

const PATCH_MSG = "PATCH /channels/:channel_id/messages/:message_id";
const POST_MSG = "POST /channels/:channel_id/messages";

/**
 * A message as Discord reads it: empty allow-lists and a new message's empty component
 * list are the same as none.
 */
function shown(data: any): any {
	const { components, allowed_mentions: am, ...rest } = data;
	const lists = Object.entries(am ?? {}).filter(
		([k, v]) => k !== "parse" && (v as unknown[]).length,
	);
	return {
		...rest,
		...(components?.length ? { components } : {}),
		// with allowed_mentions, a missing `parse` parses nothing
		allowed_mentions: {
			parse: am?.parse ?? [],
			...Object.fromEntries(lists),
		},
	};
}

describe("trivia, randomword and calculator from /play", () => {
	// bot timers 10× faster: trivia's 20 s answer window is 2 s, randomword's 10 s is 1 s
	const t = useBot({ timerScale: 10 });

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const alice = t.discord.makeUser("alice");
		const bob = t.discord.makeUser("bob");
		guild.addMember(alice);
		guild.addMember(bob);
		t.discord.deliverGuild(guild);
		return { guild, general, alice, bob };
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

	it("/play trivia answers ✓ and plays in the channel; the last edit pings the winners", async () => {
		const s = setup();
		t.discord.external.set("opentdb.com/api.php?amount=1&encode=url3986", {
			status: 200,
			contentType: "application/json",
			body: JSON.stringify(QUESTION),
		});
		const mark = t.discord.mark();
		const ix = t.discord.slashCommand(s.general, s.alice, "play", [
			{ type: 3, name: "game", value: "trivia" },
		]);
		const answer = await t.discord.waitForInteractionResponse(ix);
		expect(answer.type).toBe(4);
		expect(shown(answer.data)).toEqual({
			allowed_mentions: { parse: [] },
			content: "✓",
			flags: 64,
		});
		const post = await t.discord.waitForBotMessage(s.general, {
			after: mark,
		});
		expect(post.body.content).toMatch(/^Trivia questions from/);
		const game = t.discord.botMessagesIn(s.general).at(-1)!;
		await t.discord.waitForCall(
			(c) => c.route === PATCH_MSG && c.params.message_id === game.id,
			{ after: mark },
		);
		t.discord.userReacts(game, s.bob, "🇨");
		const final = await t.discord.waitForCall(
			(c) =>
				c.route === PATCH_MSG &&
				c.params.message_id === game.id &&
				/Winners/.test(c.body.content),
			{ after: mark, timeout: 5_000 },
		);
		expect(t.discord.redact(shown(final.body).allowed_mentions)).toEqual({
			parse: [],
			users: ["<user:bob>"],
		});
		const running = t.discord
			.callsSince(
				mark,
				(c) =>
					c.route === PATCH_MSG &&
					c.params.message_id === game.id &&
					!/Winners/.test(c.body.content),
			)
			.map((c) => shown(c.body).allowed_mentions);
		expect(running[0]).toEqual({ parse: [] });
	});

	it("/play randomword answers ✓ and plays in the channel", async () => {
		const s = setup();
		t.discord.external.set("dummyimage.com/*", {
			status: 200,
			contentType: "image/png",
			body: "PNG",
		});
		const mark = t.discord.mark();
		const ix = t.discord.slashCommand(s.general, s.alice, "play", [
			{ type: 3, name: "game", value: "randomword" },
		]);
		const answer = await t.discord.waitForInteractionResponse(ix);
		expect(shown(answer.data)).toEqual({
			allowed_mentions: { parse: [] },
			content: "✓",
			flags: 64,
		});
		const post = await t.discord.waitForBotMessage(s.general, {
			after: mark,
		});
		expect(post.body.content).toBe("Quick, type the word!");
		expect(post.body._files.map((f: any) => f.filename)).toEqual([
			"type.png",
		]);
		await t.discord.waitForBotMessage(s.general, {
			after: mark + 1,
			match: /Nobody typed it in time/,
			timeout: 5_000,
		});
		const posted = t.discord
			.callsSince(mark, (c) => c.route === POST_MSG)
			.map((c) => c.body);
		// the word, then the bot's win; nothing pings
		expect(posted[2].content).toMatch(
			/^Nobody typed it in time, so I get the trophy\.\nMy trophies since I restarted: 🏆+$/,
		);
		expect(shown(posted[1]).allowed_mentions).toEqual({ parse: [] });
		expect(shown(posted[2]).allowed_mentions).toEqual({ parse: [] });
	});

	it("/play calculator posts a calculator only its player can press", async () => {
		const s = setup();
		const mark = t.discord.mark();
		const ix = t.discord.slashCommand(s.general, s.alice, "play", [
			{ type: 3, name: "game", value: "calculator" },
		]);
		const answer = await t.discord.waitForInteractionResponse(ix);
		expect(shown(answer.data)).toEqual({
			allowed_mentions: { parse: [] },
			content: "✓",
			flags: 64,
		});
		const post = await t.discord.waitForBotMessage(s.general, {
			after: mark,
		});
		// a board: one box, the display then the buttons
		expect(textOf(post.body)).toBe("```\n0\n```");
		const msg = t.discord.botMessagesIn(s.general).at(-1)!;
		const seven = rowsOf(post.body)
			.flatMap((r) => r.components)
			.find((b) => b.label === "7").custom_id;
		const bob = await t.discord.waitForInteractionResponse(
			t.discord.clickButton(msg, s.bob, seven),
		);
		expect(bob.data.content).toMatch(
			/Only the member who posted this calculator/,
		);
		const alice = await t.discord.waitForInteractionResponse(
			t.discord.clickButton(msg, s.alice, seven),
		);
		expect(textOf(alice.data)).toBe("```\n7\n```");
	});
});
