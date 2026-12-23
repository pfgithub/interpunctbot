// The games: every button game and rock paper scissors as persistent elements, trivia (and
// its answer buttons) and randomword, /play and its picker, the games' text commands (`ip!<game>`), and the routes
// for buttons posted before the games were elements (old-buttons.ts).

import type { Feature } from "../../framework";
import { battleshipOldBoard } from "./battleship/old-boards";
import {
	battleship,
	battleshipLobby,
	battleshipPlayerBoard,
	battleshipStage,
} from "./battleship/game";
import { calculator } from "./calculator/game";
import {
	circleGame,
	circleGameLobby,
	circleGameStage,
} from "./circle-game/game";
import { gameCommands } from "./commands";
import { docsPages } from "./docs";
import { checkers, checkersLobby, checkersStage } from "./checkers/game";
import {
	connectFour,
	connectFourLobby,
	connectFourStage,
} from "./connect-four/game";
import {
	paperSoccer,
	paperSoccerLobby,
	paperSoccerStage,
} from "./paper-soccer/game";
import {
	ultimateTicTacToe,
	ultimateTicTacToeLobby,
	ultimateTicTacToeStage,
} from "./ultimate-tic-tac-toe/game";
import { gettingOverIt } from "./getting-over-it/game";
import {
	infiniteTicTacToe,
	infiniteTicTacToeLobby,
	infiniteTicTacToeStage,
} from "./infinite-tic-tac-toe/game";
import { forfeit } from "./shared/forfeit";
import { lobbyExpiry } from "./shared/lobby";
import { registerTwoPlayerGames, type TwoPlayerGame } from "./shared/registry";
import { createPlay } from "./play";
import { textCommand } from "./shared/game-command";
import { expiredRockPaperScissors, oldGameIds } from "./old-buttons";
import { countAbandoned, counted, registerGameMetrics } from "./game-metrics";
import {
	rockPaperScissors,
	rockPaperScissorsLobby,
	rockPaperScissorsStage,
} from "./rock-paper-scissors/game";
import { ticTacToe, ticTacToeLobby, ticTacToeStage } from "./tic-tac-toe/game";
import {
	createTriviaRounds,
	triviaAgainRoute,
	triviaAnswerRoute,
} from "./trivia/game";

/** The games feature, with its own state (the trivia questions being answered) for this bot process. */
export function games(): Feature {
	registerGameMetrics();
	const trivia = createTriviaRounds();
	const { play, gamePicker, challenge, startGame } = createPlay({
		trivia,
	});
	// the two-player games with their endings counted (game-metrics.ts), as the elements
	// and as the lobby's closing and the Give Up confirmation act on them (registry.ts)
	const twoPlayer = <S>(g: TwoPlayerGame<S>): TwoPlayerGame<S> => ({
		...g,
		game: counted(g.game),
	});
	const ttt = twoPlayer({
		game: ticTacToe,
		lobby: ticTacToeLobby,
		stageOf: ticTacToeStage,
	});
	const cg = twoPlayer({
		game: circleGame,
		lobby: circleGameLobby,
		stageOf: circleGameStage,
	});
	const ps = twoPlayer({
		game: paperSoccer,
		lobby: paperSoccerLobby,
		stageOf: paperSoccerStage,
	});
	const uttt = twoPlayer({
		game: ultimateTicTacToe,
		lobby: ultimateTicTacToeLobby,
		stageOf: ultimateTicTacToeStage,
	});
	const c4 = twoPlayer({
		game: connectFour,
		lobby: connectFourLobby,
		stageOf: connectFourStage,
	});
	const chk = twoPlayer({
		game: checkers,
		lobby: checkersLobby,
		stageOf: checkersStage,
	});
	const ittt = twoPlayer({
		game: infiniteTicTacToe,
		lobby: infiniteTicTacToeLobby,
		stageOf: infiniteTicTacToeStage,
	});
	const bs = twoPlayer({
		game: battleship,
		lobby: battleshipLobby,
		stageOf: battleshipStage,
	});
	const rps = twoPlayer({
		game: rockPaperScissors,
		lobby: rockPaperScissorsLobby,
		stageOf: rockPaperScissorsStage,
	});
	const twoPlayerGames = [ttt, cg, ps, uttt, c4, chk, ittt, bs, rps];
	registerTwoPlayerGames(twoPlayerGames);
	return {
		name: "games",
		commands: [play, ...gameCommands.map((c) => textCommand(c, startGame))],
		userCommands: [challenge],
		// counted() adds a game's endings to the game metrics (game-metrics.ts); the calculator
		// and getting over it don't end, and battleship's boards end with their game
		elements: [
			ttt.game,
			cg.game,
			ps.game,
			calculator,
			uttt.game,
			c4.game,
			chk.game,
			ittt.game,
			battleshipOldBoard,
			bs.game,
			battleshipPlayerBoard,
			gettingOverIt,
			rps.game,
			gamePicker,
			forfeit,
		],
		timedEvents: [lobbyExpiry],
		routes: [
			oldGameIds,
			expiredRockPaperScissors,
			triviaAnswerRoute(trivia),
			triviaAgainRoute(trivia),
		],
		docsPages,
		// the purged games that never ended
		elementsPurged: countAbandoned,
	};
}
export { en as stringsEn } from "./strings.en";
