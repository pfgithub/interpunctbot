// /play (src/bot/features/games/play.ts) and the lobby every two-player game shares
// (shared/lobby.ts): the picker, a challenge only the member named can join, cancelling,
// playing against yourself, and Rematch at the end.

import { beforeEach, describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { FlowSession } from "../../sim/flow/runner";
import { messageTranscript, type ViewMessage } from "../../sim/flow/view";
import type { Step } from "../../sim/flow/format";

describe("/play and the games' lobby", () => {
	const t = useBot();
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
		/** the newest message `as` sees, `back` messages before it */
		const last = (as: string, back = 0): ViewMessage =>
			session.view(
				session
					.messagesFor(session.channel("games"), session.user(as))
					.at(-1 - back)!,
			);
		/** times move with the clock: shown as <time> */
		const untimed = (s: string) =>
			s.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "<time>");
		const text = (as: string, back = 0) =>
			untimed(
				t.discord.redact(
					messageTranscript(last(as, back), session.names()),
				),
			);
		/** the channel's messages everyone sees */
		const posts = () =>
			session
				.messagesFor(session.channel("games"), session.user("alice"))
				.map((m) => session.view(m))
				.filter((m) => m.ephemeralFor === undefined);
		/** the newest message everyone sees, `back` messages before it */
		const post = (back = 0) =>
			untimed(
				t.discord.redact(
					messageTranscript(posts().at(-1 - back)!, session.names()),
				),
			);
		return {
			step,
			text,
			posts,
			post,
			user: (name: string) => session.user(name),
			channel: () => session.channel("games"),
		};
	}

	it("/play alone is a picker: a game, who to play against, Start", async () => {
		const { step, text, post } = await open();
		await step("alice", { slash: "play" });
		expect(text("alice")).toMatchSnapshot("picker");
		await step("alice", {
			select: ["Tic Tac Toe"],
			placeholder: "Pick a game",
		});
		expect(text("alice")).toContain("Anyone can join");
		// a game for one player asks nobody to play against
		await step("alice", {
			select: ["Calculator"],
			placeholder: "Pick a game",
		});
		expect(text("alice")).not.toContain("Anyone can join");
		await step("alice", {
			select: ["Tic Tac Toe"],
			placeholder: "Pick a game",
		});
		await step("alice", { click: "Start" });
		expect(text("alice", 1)).toContain("Started Tic Tac Toe");
		// a link to the game it posted
		expect(text("alice", 1)).toMatch(
			/\[Go to the game\]\(<https:\/\/discord\.com\/channels\//,
		);
		expect(post()).toMatchSnapshot("open lobby");
	});

	it("a challenge: only the member named can join; either of them can cancel", async () => {
		const { step, text, posts, post } = await open();
		await step("alice", {
			slash: "play",
			options: { game: "connect4", opponent: "bob" },
		});
		expect(post()).toMatchSnapshot("challenge");
		expect(posts().at(-1)!.pings.users).toHaveLength(1);
		const count = posts().length;
		await step("cara", { click: "Join" });
		expect(text("cara")).toContain("so only they can join");
		await step("alice", { click: "Join" });
		expect(text("alice")).toContain("Wait for @bob to join");
		await step("bob", { click: "Cancel" });
		expect(post()).toBe(
			"inter·punct (edited, alice used /play):\n  ### Connect 4\n  Canceled by @bob.\n  [Post again]",
		);
		expect(posts()).toHaveLength(count);
	});

	it("Apps → Challenge to a game on a member: the picker with them as the opponent, two-player games only", async () => {
		const { step, text, post, user, channel } = await open();
		const apps = async (target: string) =>
			await t.discord.waitForInteractionResponse(
				t.discord.userCommand(
					channel(),
					user(target),
					user("alice"),
					"Challenge to a game",
				),
			);
		await apps("bob");
		expect(text("alice")).toContain("Challenge @bob");
		expect(text("alice")).not.toContain("Calculator");
		await step("alice", {
			select: ["Connect 4"],
			placeholder: "Pick a game",
		});
		await step("alice", { click: "Start" });
		expect(post()).toContain("@bob");
		await step("cara", { click: "Join" });
		expect(text("cara")).toContain("so only they can join");
		// a bot can't play; yourself: the picker as /play opens it
		const bot = await t.discord.waitForInteractionResponse(
			t.discord.userCommand(
				channel(),
				t.discord.botUser,
				user("alice"),
				"Challenge to a game",
			),
		);
		expect(t.discord.redact(bot.data.content)).toBe(
			"<:error:0> Bots can't play games. Challenge a member instead.",
		);
		await apps("alice");
		expect(text("alice")).toContain("### Play a game");
	});

	it("naming yourself starts the game at once; rock paper scissors needs someone else", async () => {
		const { step, text, post } = await open();
		await step("alice", {
			slash: "play",
			options: { game: "tictactoe", opponent: "alice" },
		});
		expect(post()).toContain("It's @alice's turn (:ttt_x:).");
		await step("alice", {
			slash: "play",
			options: { game: "rock_paper_scissors", opponent: "alice" },
		});
		expect(text("alice")).toContain("is for two");
		await step("alice", {
			slash: "play",
			options: { game: "calculator", opponent: "bob" },
		});
		expect(text("alice")).toContain(
			"Calculator is for one player, so leave opponent out.",
		);
	});

	it("an opponent only for a two-player game, a word only for the random word", async () => {
		const { step, text } = await open();
		await step("alice", {
			slash: "play",
			options: { game: "trivia", opponent: "bob" },
		});
		expect(text("alice")).toContain(
			"Trivia is for everyone in the channel, so leave opponent out.",
		);
		await step("alice", {
			slash: "play",
			options: { game: "tictactoe", word: "banana" },
		});
		expect(text("alice")).toContain(
			"Only the random word game takes a word.",
		);
	});

	it("giving up a game against yourself: the other player gave up", async () => {
		const { step, text, post } = await open();
		await step("alice", {
			slash: "play",
			options: { game: "tictactoe", opponent: "alice" },
		});
		await step("alice", { click: "Give up" });
		// only the confirmation ends the game
		expect(text("alice")).toContain("Give up this game?");
		expect(post()).toContain("It's @alice's turn");
		await step("alice", { click: "Give up" });
		expect(text("alice")).toContain("You gave up.");
		expect(post()).toContain("🏆 @alice won: other player gave up.");
	});

	it("Rematch posts a new challenge to the other player, once", async () => {
		const { step, text, post } = await open();
		await step("alice", {
			slash: "play",
			options: { game: "tictactoe", opponent: "bob" },
		});
		await step("bob", { click: "Join" });
		await step("alice", { click: "Give up" });
		await step("alice", { click: "Give up" });
		expect(post()).toContain("[Rematch]");
		// only the players can start one
		await step("cara", { click: "Rematch" });
		expect(text("cara")).toContain(
			"Only @alice and @bob can start a rematch. To start a game of your own, use",
		);
		await step("bob", { click: "Rematch" });
		expect(post()).toMatchSnapshot("rematch");
		// the finished game has no Rematch any more
		expect(post(1)).not.toContain("Rematch");
		await step("alice", { click: "Join" });
		expect(post()).toContain("It's @bob's turn (:ttt_x:).");
	});

	it("rock paper scissors: picking joins, a challenge and Rematch", async () => {
		const { step, text, post } = await open();
		await step("alice", {
			slash: "play",
			options: { game: "rock_paper_scissors", opponent: "bob" },
		});
		expect(post()).toMatchSnapshot("rps challenge");
		await step("cara", { click: "Rock" });
		expect(text("cara")).toContain("so only they can join");
		await step("alice", { click: "Rock" });
		await step("bob", { click: "Paper" });
		expect(post()).toMatchSnapshot("rps over");
		await step("alice", { click: "Rematch" });
		expect(post()).toContain("Player 2: @bob, pick to join.");
	});

	it("rock paper scissors: a challenge's Cancel refusal names both members who can cancel", async () => {
		const { step, text, post } = await open();
		await step("alice", {
			slash: "play",
			options: { game: "rock_paper_scissors", opponent: "bob" },
		});
		await step("cara", { click: "Cancel" });
		expect(text("cara")).toContain("Only @alice or @bob can cancel.");
		await step("bob", { click: "Cancel" });
		expect(post()).toContain("Canceled by @bob.");
	});
});
