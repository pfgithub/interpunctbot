// The game commands: `ip!<game>` and `/play <game>`. A game is posted in the channel as a
// plain message (not a reply); on slash, the command answers with an ephemeral ✓.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { gameStarted } from "../../../metrics";
import {
	arg,
	command,
	fail,
	none,
	raw,
	reply,
	slashGroup,
	type Command,
	type Ctx,
	type Response,
} from "../../framework";
import { battleshipGame, newBattleshipGame } from "./battleship/game";
import { calculator, newCalculator } from "./calculator";
import { circleGame, newCircleGame } from "./circlegame";
import { help2, spooky } from "./debug";
import {
	checkersGame,
	connectFour,
	newGamelibGame,
	paperSoccer,
	ultimateTicTacToe,
} from "./gamelibgames";
import { goi, newGoi } from "./goi";
import { infiniteTicTacToe, newInfiniteTicTacToe } from "./ittt";
import type { Game } from "./lib";
import { gameName } from "./metrics";
import { randomword } from "./randomword";
import { newRockPaperScissors, rockPaperScissors } from "./rps";
import { trivia } from "./trivia";
import { newTicTacToe, ticTacToe } from "./ttt";

type Docs = {
	path: string;
	usage: string;
	description: string;
	extendedDescription?: string;
	examples: { in: string; out: string }[];
};

/** Posts the game; slash gets an ephemeral ✓ (the game itself isn't the answer). */
async function post<S>(ctx: Ctx, game: Game<S>, state: S): Promise<Response> {
	await game.post(ctx, state);
	gameStarted(gameName(game.kind));
	return ctx.surface === "text"
		? none
		: reply("✓", { visibility: "private" });
}

function gameCommand<S>(opts: {
	name: string;
	docs: Docs;
	aliases?: string[];
	/** words after the name are ignored (else they are a usage error) */
	ignoreRest?: true;
	/** text only */
	slash?: false;
	game: Game<S>;
	start: (ctx: Ctx) => S;
	check?: (ctx: Ctx) => Response | undefined;
}): Command {
	return command({
		name: opts.name,
		docs: opts.docs,
		args: {},
		requires: { fun: true },
		text: {
			aliases: opts.aliases,
			...(opts.ignoreRest && { ignoreRest: opts.ignoreRest }),
		},
		slash: opts.slash ?? { name: "play " + opts.name },
		run: async (ctx) =>
			opts.check?.(ctx) ?? (await post(ctx, opts.game, opts.start(ctx))),
	});
}

const screenshot = (cmd: string, url: string) => ({
	in: cmd,
	out: `{Screenshot|${url}}`,
});

const tictactoe = gameCommand({
	name: "tictactoe",
	docs: {
		path: "/help/fun/tictactoe",
		usage: "tictactoe",
		description: "Play a game of tic tac toe.",
		extendedDescription: `To play tic tac toe, try to make 3 in a row on your turn.`,
		examples: [screenshot("tictactoe", "https://i.imgur.com/VL8fihL.png")],
	},
	aliases: [
		"knots and crosses",
		"knotsandcrosses",
		"tic tac toe",
		"ticktactoe",
		"tick tac toe",
		"tick tack toâ€™",
		"ttt",
	],
	game: ticTacToe,
	start: (ctx) => newTicTacToe(ctx.user.id),
});

const checkers = gameCommand({
	name: "checkers",
	docs: {
		path: "/help/fun/checkers",
		usage: "checkers",
		description: "Play a game of checkers.",
		extendedDescription:
			"To play checkers, try to take all your opponents' pieces. For more help, look up the rules online. {Link|http://www.darkfish.com/checkers/rules.html}",
		examples: [screenshot("checkers", "https://i.imgur.com/Nx3tVMB.png")],
	},
	ignoreRest: true,
	game: checkersGame,
	start: (ctx) => newGamelibGame(ctx.user.id),
});

const circlegame = gameCommand({
	name: "circlegame",
	docs: {
		path: "/help/fun/circlegame",
		usage: "circlegame",
		description: "Play a game of circlegame.",
		examples: [screenshot("circlegame", "https://i.imgur.com/HW7Pxh6.png")],
	},
	aliases: ["circle game"],
	game: circleGame,
	start: (ctx) => newCircleGame(ctx.user.id),
});

const papersoccer = gameCommand({
	name: "papersoccer",
	docs: {
		path: "/help/fun/papersoccer",
		usage: "papersoccer",
		description: "Play a game of paper soccer.",
		extendedDescription: `To play paper soccer, try to get the ball into the opponent's goal.
You cannot move in a line that has already been drawn.
If you move somewhere that already has lines going from it, you get to move again.

Alternative spellings are accepted, including {Command|paper football}`,
		examples: [
			screenshot("papersoccer", "https://i.imgur.com/FNnudZ6.png"),
		],
	},
	aliases: [
		"paper soccer",
		"paper football",
		"paperfootball",
		"soccer",
		"football",
	],
	game: paperSoccer,
	start: (ctx) => newGamelibGame(ctx.user.id),
});

const ultimatetictactoe = gameCommand({
	name: "ultimatetictactoe",
	docs: {
		path: "/help/fun/ultimatetictactoe",
		usage: "ultimatetictactoe",
		description: "Play a game of ultimate tic tac toe.",
		extendedDescription: `Instructions:
For better instructions, read {Link|https://mathwithbaddrawings.com/2013/06/16/ultimate-tic-tac-toe/}
- On your turn, select which board to play on (if you have a choice) and then play your x/o.
- When you get 3 in a row on a small board, you win that board.
- To win the game, get 3 small boards in a row (up/down, left/right, or diagonal)
- The square you play on determines which square your opponent must play on.

{Screenshot|https://i.imgur.com/m0CGIb5.png}

`,
		examples: [
			screenshot("ultimate tictactoe", "https://i.imgur.com/SsjvYYm.png"),
		],
	},
	aliases: [
		"ultimate tic tac toe",
		"ultimate tictactoe",
		"uttt",
		"bigtictactoe",
		"big tic tac toe",
		"big tictactoe",
		"ultimate knotsandcrosses",
		"ultimateknotsandcrosses",
		"ultimate knots and crosses",
		"big knotsandcrosses",
		"bigknotsandcrosses",
		"big knots and crosses",
	],
	game: ultimateTicTacToe,
	start: (ctx) => newGamelibGame(ctx.user.id),
});

const infinitetictactoe = gameCommand({
	name: "infinitetictactoe",
	docs: {
		path: "/help/fun/infinitetictactoe",
		usage: "infinitetictactoe",
		description: "Play a game of infinitetictactoe.",
		extendedDescription: "To play infinitetictactoe, try to win.",
		examples: [],
	},
	aliases: ["ittt", "infinite tictactoe", "infinite tic tac toe"],
	ignoreRest: true,
	game: infiniteTicTacToe,
	start: (ctx) => newInfiniteTicTacToe(ctx.user.id),
});

const connect4 = gameCommand({
	name: "connect4",
	docs: {
		path: "/help/fun/connect4",
		usage: "connect4",
		description: "Play a game of connect 4.",
		extendedDescription:
			"To play connect4, select where to drop your tile and try to make a sequence of 4 in any direction including diagonal.",
		examples: [screenshot("connect4", "https://i.imgur.com/3YjxBXi.png")],
	},
	aliases: ["connect 4", "conn4"],
	ignoreRest: true,
	game: connectFour,
	start: (ctx) => newGamelibGame(ctx.user.id),
});

const goiCommand = gameCommand({
	name: "goi",
	docs: {
		path: "/help/fun/goi",
		usage: "goi",
		description: "Play a game of Getting Over It with Bennett Foddy",
		examples: [],
	},
	game: goi,
	start: (ctx) => newGoi(ctx.user.id, ctx.now()),
	check(ctx) {
		const perms = ctx.guild
			? ctx.guilds.botPermissionsFor(ctx.channelId)
			: undefined;
		if (perms !== undefined && !(perms & P.UseExternalEmojis))
			return fail(
				raw(
					"I need permission to `use external emojis` here to play goi\n> https://interpunct.info/help/fun/goi",
				),
			);
		return undefined;
	},
});

const calculatorCommand = gameCommand({
	name: "calculator",
	docs: {
		path: "/help/test/calculator",
		usage: "calculator",
		description: "calculator",
		examples: [],
	},
	game: calculator,
	start: (ctx) => newCalculator(ctx.user.id),
});

const battleshipCommand = gameCommand({
	name: "battleship",
	docs: {
		path: "/help/fun/battleship",
		usage: "battleship",
		description: "Play a game of battleship.",
		extendedDescription: "To play battleship, try to win.",
		examples: [],
	},
	aliases: ["bs"],
	ignoreRest: true,
	game: battleshipGame,
	start: (ctx) => newBattleshipGame(ctx.user.id),
});

const triviaCommand = command({
	name: "trivia",
	docs: {
		path: "/help/fun/trivia",
		usage: "trivia",
		description: "play a game of trivia",
		examples: [screenshot("trivia", "https://i.imgur.com/kejbm15.png")],
	},
	args: {},
	requires: { fun: true },
	slash: { name: "play trivia" },
	run: (ctx) => trivia(ctx),
});

const randomwordCommand = command({
	name: "randomword",
	docs: {
		path: "/help/fun/randomword",
		usage: "randomword",
		description: "the first person to type it wins",
		examples: [screenshot("randomword", "https://i.imgur.com/dWOoTBM.png")],
	},
	args: {
		custom_word: arg.optional(
			arg.words({ description: "A custom word. Costs 5 trophies." }),
		),
	},
	requires: { fun: true },
	text: { aliases: ["random word", "randword", "rw"] },
	slash: { name: "play randomword" },
	run: (ctx, { custom_word }) => randomword(ctx, custom_word),
});

const rockPaperScissorsCommand = command({
	name: "rock_paper_scissors",
	docs: { page: false, description: "Play a game of rock paper scissors" },
	args: {},
	errorStyle: "fancy",
	text: false,
	slash: { name: "play rock_paper_scissors" },
	run: (ctx) => {
		gameStarted(gameName(rockPaperScissors.kind));
		return rockPaperScissors.create(ctx, newRockPaperScissors(ctx.user.id));
	},
});

/** in /play's order */
export const commands: Command[] = [
	tictactoe,
	checkers,
	circlegame,
	papersoccer,
	ultimatetictactoe,
	infinitetictactoe,
	connect4,
	triviaCommand,
	randomwordCommand,
	goiCommand,
	rockPaperScissorsCommand,
	calculatorCommand,
	battleshipCommand,
	spooky,
	help2,
];

export const playGroup = slashGroup("play", "Play a game");
