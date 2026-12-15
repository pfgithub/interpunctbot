// The games' commands: /play, and each game's text command (its command.ts).

import type { Command } from "../../framework";
import { play } from "./play";
import { ticTacToeCommand } from "./tic-tac-toe/command";
import { checkersCommand } from "./checkers/command";
import { circleGameCommand } from "./circle-game/command";
import { paperSoccerCommand } from "./paper-soccer/command";
import { ultimateTicTacToeCommand } from "./ultimate-tic-tac-toe/command";
import { infiniteTicTacToeCommand } from "./infinite-tic-tac-toe/command";
import { connectFourCommand } from "./connect-four/command";
import { gettingOverItCommand } from "./getting-over-it/command";
import { calculatorCommand } from "./calculator/command";
import { battleshipCommand } from "./battleship/command";
import { triviaCommand } from "./trivia/command";
import { randomWordCommand } from "./random-word/command";
import { rockPaperScissorsCommand } from "./rock-paper-scissors/command";

export const commands: Command[] = [
	play,
	ticTacToeCommand,
	checkersCommand,
	circleGameCommand,
	paperSoccerCommand,
	ultimateTicTacToeCommand,
	infiniteTicTacToeCommand,
	connectFourCommand,
	triviaCommand,
	randomWordCommand,
	gettingOverItCommand,
	rockPaperScissorsCommand,
	calculatorCommand,
	battleshipCommand,
];
