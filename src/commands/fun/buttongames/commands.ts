import * as nr from "../../../NewRouter";
import * as itttgame from "./infinite_tictactoe";
import * as battleshipgame from "./battleship";
import { GOIGame } from "../goi";
import { createGame, renderGame } from "./core";
import { TTTGame } from "./ttt";
import { CGGame } from "./circlegame";
import { Calculator } from "./calculator";
import { CheckersGame, Conn4Game, PSGame, UTTTGame } from "./gamelibgames";

nr.globalCommand(
	"/help/fun/tictactoe",
	"tictactoe",
	{
		usage: "tictactoe",
		description: "Play a game of tic tac toe.",
		extendedDescription: `To play tic tac toe, try to make 3 in a row on your turn.`,
		examples: [
			{
				in: "tictactoe",
				out: "{Screenshot|https://i.imgur.com/VL8fihL.png}",
			},
		],
		perms: { fun: true },
	},
	nr.list(),
	async ([], info) => {
		const game_id = await createGame(
			TTTGame,
			TTTGame.init({ author_id: info.message.author.id }),
		);
		await renderGame(info, game_id);
	},
);
nr.globalAlias("tictactoe", "knots and crosses");
nr.globalAlias("tictactoe", "knotsandcrosses");
nr.globalAlias("tictactoe", "tic tac toe");
nr.globalAlias("tictactoe", "ticktactoe");
nr.globalAlias("tictactoe", "tick tac toe");
nr.globalAlias("tictactoe", "tick tack toâ€™");
nr.globalAlias("tictactoe", "ttt");

nr.globalCommand(
	"/help/fun/circlegame",
	"circlegame",
	{
		usage: "circlegame",
		description: "Play a game of circlegame.",
		examples: [
			{
				in: "circlegame",
				out: "{Screenshot|https://i.imgur.com/HW7Pxh6.png}",
			},
		],
		perms: { fun: true },
	},
	nr.list(),
	async ([], info) => {
		const game_id = await createGame(
			CGGame,
			CGGame.init({ author_id: info.message.author.id }),
		);
		await renderGame(info, game_id);
	},
);
nr.globalAlias("circlegame", "circle game");

nr.globalCommand(
	"/help/fun/papersoccer",
	"papersoccer",
	{
		usage: "papersoccer",
		description: "Play a game of paper soccer.",
		extendedDescription: `To play paper soccer, try to get the ball into the opponent's goal.
You cannot move in a line that has already been drawn.
If you move somewhere that already has lines going from it, you get to move again.

Alternative spellings are accepted, including {Command|paper football}`,
		examples: [
			{
				in: "papersoccer",
				out: "{Screenshot|https://i.imgur.com/FNnudZ6.png}",
			},
		],
		perms: { fun: true },
	},
	nr.list(),
	async ([], info) => {
		const game_id = await createGame(
			PSGame,
			PSGame.init({ author_id: info.message.author.id }),
		);
		await renderGame(info, game_id);
	},
);
nr.globalAlias("papersoccer", "paper soccer");
nr.globalAlias("papersoccer", "paper football");
nr.globalAlias("papersoccer", "paperfootball");
nr.globalAlias("papersoccer", "soccer");
nr.globalAlias("papersoccer", "football");

nr.globalCommand(
	"/help/test/calculator",
	"calculator",
	{
		usage: "calculator",
		description: "calculator",
		examples: [],
		perms: { fun: true },
	},
	nr.list(),
	async ([], info) => {
		const game_id = await createGame(
			Calculator,
			Calculator.init({ author_id: info.message.author.id }),
		);
		await renderGame(info, game_id);
	},
);

nr.globalCommand(
	"/help/fun/ultimatetictactoe",
	"ultimatetictactoe",
	{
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
			{
				in: "ultimate tictactoe",
				out: "{Screenshot|https://i.imgur.com/SsjvYYm.png}",
			},
		],
		perms: { fun: true },
	},
	nr.list(),
	async ([], info) => {
		const game_id = await createGame(
			UTTTGame,
			UTTTGame.init({ author_id: info.message.author.id }),
		);
		await renderGame(info, game_id);
	},
);
nr.globalAlias("ultimatetictactoe", "ultimate tic tac toe");
nr.globalAlias("ultimatetictactoe", "ultimate tictactoe");
nr.globalAlias("ultimatetictactoe", "uttt");
nr.globalAlias("ultimatetictactoe", "bigtictactoe");
nr.globalAlias("ultimatetictactoe", "big tic tac toe");
nr.globalAlias("ultimatetictactoe", "big tictactoe");
nr.globalAlias("ultimatetictactoe", "ultimate knotsandcrosses");
nr.globalAlias("ultimatetictactoe", "ultimateknotsandcrosses");
nr.globalAlias("ultimatetictactoe", "ultimate knots and crosses");
nr.globalAlias("ultimatetictactoe", "big knotsandcrosses");
nr.globalAlias("ultimatetictactoe", "bigknotsandcrosses");
nr.globalAlias("ultimatetictactoe", "big knots and crosses");

nr.globalCommand(
	"/help/fun/connect4",
	"connect4",
	{
		usage: "connect4",
		description: "Play a game of connect 4.",
		extendedDescription:
			"To play connect4, select where to drop your tile and try to make a sequence of 4 in any direction including diagonal.",
		examples: [
			{
				in: "connect4",
				out: "{Screenshot|https://i.imgur.com/3YjxBXi.png}",
			},
		],
		perms: { fun: true },
	},
	nr.passthroughArgs,
	async ([], info) => {
		const game_id = await createGame(
			Conn4Game,
			Conn4Game.init({ author_id: info.message.author.id }),
		);
		await renderGame(info, game_id);
	},
);
nr.globalAlias("connect4", "connect 4");
nr.globalAlias("connect4", "conn4");

nr.globalCommand(
	"/help/fun/checkers",
	"checkers",
	{
		usage: "checkers",
		description: "Play a game of checkers.",
		extendedDescription:
			"To play checkers, try to take all your opponents' pieces. For more help, look up the rules online. {Link|http://www.darkfish.com/checkers/rules.html}",
		examples: [
			{
				in: "checkers",
				out: "{Screenshot|https://i.imgur.com/Nx3tVMB.png}",
			},
		],
		perms: { fun: true },
	},
	nr.passthroughArgs,
	async ([], info) => {
		const game_id = await createGame(
			CheckersGame,
			CheckersGame.init({ author_id: info.message.author.id }),
		);
		await renderGame(info, game_id);
	},
);

nr.globalCommand(
	"/help/fun/infinitetictactoe",
	"infinitetictactoe",
	{
		usage: "infinitetictactoe",
		description: "Play a game of infinitetictactoe.",
		extendedDescription: "To play infinitetictactoe, try to win.",
		examples: [],
		perms: { fun: true },
	},
	nr.passthroughArgs,
	async ([], info) => {
		const game_id = await createGame(
			itttgame.ITTTGame,
			itttgame.ITTTGame.init({ author_id: info.message.author.id }),
		);
		await renderGame(info, game_id);
	},
);
nr.globalAlias("infinitetictactoe", "ittt");
nr.globalAlias("infinitetictactoe", "infinite tictactoe");
nr.globalAlias("infinitetictactoe", "infinite tic tac toe");

nr.globalCommand(
	"/help/fun/battleship",
	"battleship",
	{
		usage: "battleship",
		description: "Play a game of battleship.",
		extendedDescription: "To play battleship, try to win.",
		examples: [],
		perms: { fun: true },
	},
	nr.passthroughArgs,
	async ([], info) => {
		const game_id = await createGame(
			battleshipgame.BattleshipGame,
			battleshipgame.BattleshipGame.init({
				author_id: info.message.author.id,
			}),
		);
		await renderGame(info, game_id);
	},
);
nr.globalAlias("battleship", "bs");

nr.globalCommand(
	"/help/fun/goi",
	"goi",
	{
		usage: "goi",
		description: "Play a game of Getting Over It with Bennett Foddy",
		examples: [],
		perms: { fun: true },
	},
	nr.list(),
	async ([], info) => {
		if (info.myChannelPerms) {
			if (!info.myChannelPerms.has("UseExternalEmojis")) {
				return await info.error(
					"I need permission to `use external emojis` here to play goi\n> https://interpunct.info/help/fun/goi",
				);
			}
		}

		const game_id = await createGame(
			GOIGame,
			GOIGame.init({ author_id: info.message.author.id }),
		);
		await renderGame(info, game_id);
	},
);
