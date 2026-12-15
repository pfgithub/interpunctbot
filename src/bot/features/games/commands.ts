// The games' text commands: `ip!<game>` starts that game as `/play game:<game>` does
// (play.ts), with its own docs page. Slash has the one command, /play.

import { command, type Command } from "../../framework";
import { help2, spooky } from "./debug";
import { play, startGame } from "./play";

type Docs = {
	path: string;
	usage: string;
	description: string;
	extendedDescription?: string;
	examples: ({ in: string; out: string } | { custom: string })[];
};

function gameCommand(opts: {
	/** its id in /play's games */
	name: string;
	docs: Docs;
	aliases?: string[];
	/** words after the name are ignored (else they are a usage error) */
	ignoreRest?: true;
	/** the server's fun setting doesn't turn it off */
	always?: true;
}): Command {
	return command({
		name: opts.name,
		docs: opts.docs,
		args: {},
		...(!opts.always && { requires: { fun: true } }),
		text: {
			aliases: opts.aliases,
			...(opts.ignoreRest && { ignoreRest: opts.ignoreRest }),
		},
		slash: false,
		run: (ctx) => startGame(ctx, opts.name),
	});
}

const tictactoe = gameCommand({
	name: "tictactoe",
	docs: {
		path: "/help/fun/tictactoe",
		usage: "tictactoe",
		description:
			"Start a game of tic tac toe against another member. Get three in a row (across, down or diagonally) to win; a full board with no three in a row is a tie. The text command also answers to ttt and tic tac toe.",
		examples: [
			{
				in: "tictactoe",
				out: "{Bold|Tic Tac Toe}\n{Atmention|alice} wants to play. Anyone can join. (with Join and Cancel buttons)",
			},
			{
				custom: "After a win:\n{ExampleBotMessage|{Atmention|alice} won! (Three in a row). Players: X {Atmention|alice}, O: {Atmention|bob}}",
			},
		],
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
});

const checkers = gameCommand({
	name: "checkers",
	docs: {
		path: "/help/fun/checkers",
		usage: "checkers",
		description:
			"Start a game of checkers against another member. Capture all your opponent's pieces to win. On your turn, press the number of the piece to move, then an arrow for the direction. The Rules button links to the full rules.",
		examples: [
			{
				custom: "After joining:\n{ExampleBotMessage|{Bold|Checkers}\n=== {Atmention|alice}'s turn === (the board, numbered piece buttons and arrow buttons)}",
			},
			{
				custom: "Give Up:\n{ExampleBotMessage|=== {Atmention|alice} won! (Other p. gave up) ===}",
			},
		],
	},
	ignoreRest: true,
});

const circlegame = gameCommand({
	name: "circlegame",
	docs: {
		path: "/help/fun/circlegame",
		usage: "circlegame",
		description:
			"Start a circle game: take turns removing circles, and whoever takes the last one wins. The board has rows of 1 to 5 circles. On your turn, take circles from one row: the number on a button is how many you take. The text command also answers to circle game.",
		examples: [
			{
				in: "circlegame",
				out: "{Bold|Circle Game}\n{Atmention|alice} wants to play. Anyone can join. (with Join and Cancel buttons)",
			},
			{
				custom: "After joining:\n{ExampleBotMessage|It's your turn {Atmention|alice}\nTry to be the last player to take a circle.}",
			},
			{
				custom: "A win:\n{ExampleBotMessage|{Atmention|alice} won! (Took the last circle). Players: {Atmention|alice}, {Atmention|bob}}",
			},
		],
	},
	aliases: ["circle game"],
});

const papersoccer = gameCommand({
	name: "papersoccer",
	docs: {
		path: "/help/fun/papersoccer",
		usage: "papersoccer",
		description:
			"Start a game of paper soccer against another member. Move the ball one step at a time with the arrow buttons. One player wins by reaching the top of the board, the other the bottom; the Rules button says who plays toward which end. You can't move along a line that's already drawn. Landing where a line already is gives you another move, and getting the ball stuck loses. The text command also answers to paper football, soccer and football.",
		examples: [
			{
				custom: "After joining:\n{ExampleBotMessage|{Atmention|alice}'s turn (with arrow buttons, Rules and Give Up)}",
			},
			{
				custom: "Bob presses Give Up:\n{ExampleBotMessage|{Atmention|alice} won.}",
			},
		],
	},
	aliases: [
		"paper soccer",
		"paper football",
		"paperfootball",
		"soccer",
		"football",
	],
});

const ultimatetictactoe = gameCommand({
	name: "ultimatetictactoe",
	docs: {
		path: "/help/fun/ultimatetictactoe",
		usage: "ultimatetictactoe",
		description:
			"Start a game of ultimate tic tac toe: nine small boards inside one big one. On your turn, pick a board (if you have a choice), then a square on it. Three in a row on a small board wins that board, and three won boards in a row win the game. The square you play on decides which board your opponent plays on next. The text command also answers to uttt and ultimate tic tac toe. {Link|https://mathwithbaddrawings.com/2013/06/16/ultimate-tic-tac-toe/|Full rules with pictures}",
		examples: [
			{
				custom: "After joining:\n{ExampleBotMessage|{Bold|Ultimate Tic Tac Toe}\n{Atmention|alice}'s turn (❎) (with board buttons 1–9)}",
			},
			{
				custom: "Rules:\n{ExampleBotMessage|The four rules and a More Help link button to this page}",
			},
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
});

const infinitetictactoe = gameCommand({
	name: "infinitetictactoe",
	docs: {
		path: "/help/fun/infinitetictactoe",
		usage: "infinitetictactoe",
		description:
			"Start a game of tic tac toe on an endless board against another member. Get three in a row to win. You can only play in the 3×3 area around the last move, and the square you play on becomes the center for the next turn. There is no Give Up button. The text command also answers to ittt.",
		examples: [
			{
				in: "infinitetictactoe",
				out: "{Bold|Infinite Tic Tac Toe}\n{Atmention|alice} wants to play. Anyone can join. (with Join, Cancel and Rules buttons)",
			},
			{
				custom: "Rules:\n{ExampleBotMessage|Try to get three in a row. The place you go becomes the center for next turn.}",
			},
		],
	},
	aliases: ["ittt", "infinite tictactoe", "infinite tic tac toe"],
	ignoreRest: true,
});

const connect4 = gameCommand({
	name: "connect4",
	docs: {
		path: "/help/fun/connect4",
		usage: "connect4",
		description:
			"Start a game of connect 4 against another member. Press a column number to drop your piece. Get 4 in a row in any direction, including diagonally, to win.",
		examples: [
			{
				in: "connect4",
				out: "{Bold|Connect 4}\n{Atmention|alice} wants to play. Anyone can join. (with Join, Cancel and Rules buttons)",
			},
			{
				custom: "Rules:\n{ExampleBotMessage|Try to get 4 in a row in any direction, including diagonal. (only you see it)}",
			},
		],
	},
	aliases: ["connect 4", "conn4"],
	ignoreRest: true,
});

const goiCommand = gameCommand({
	name: "goi",
	docs: {
		path: "/help/fun/goi",
		usage: "goi",
		description:
			"Play a text version of Getting Over It with Bennett Foddy on your own. Press the arrows to climb. Each move has a random outcome, and the last five things that happened show on the message. Only the member who started the game can press its buttons. {Interpunct} needs Use External Emojis in the channel.",
		extendedDescription:
			'{Heading|Common problems}\n- "I need permission to `use external emojis` here to play goi" → give {Interpunct} Use External Emojis in that channel.',
		examples: [
			{
				in: "goi",
				out: "{Bold|Getting Over It with Bennett Foddy} (the first level, with ← ↑ → buttons)",
			},
			{
				custom: "Someone else presses a button:\n{ExampleBotMessage|This isn't your game - make your own. (only they see it)}",
			},
		],
	},
});

const calculatorCommand = gameCommand({
	name: "calculator",
	docs: {
		path: "/help/fun/calculator",
		usage: "calculator",
		description:
			"Post a calculator you use with buttons. It does + − × ÷ and powers (xʸ); ± changes the sign, ⌫ deletes a digit and AC clears. Only you can press its buttons.",
		examples: [
			{
				in: "calculator",
				out: "A 0 display with number and operator buttons; pressing 1 2 + 3 = shows 12 + 3, then + 3 = 15",
			},
			{
				custom: "1 ÷ 0 =:\n{ExampleBotMessage|÷ 0 = Infinity}",
			},
		],
	},
});

const battleshipCommand = gameCommand({
	name: "battleship",
	docs: {
		path: "/help/fun/battleship",
		usage: "battleship",
		description:
			"Start a game of battleship against another member: sink their ships before they sink yours. The text command also answers to bs.",
		extendedDescription:
			"{Heading|How to play}\n1. After someone joins, press Your board on the game. Only you see your board.\n2. Place each ship: pick a letter and a number, then press Place Ship.\n3. Press Ready.\n4. Take turns firing at the other player's board: pick a letter and a number, then press Fire!\n\nThe game message shows whose turn it is and what each shot hit, never where the ships are.\n\n{Heading|Common problems}\n- Your board doesn't show the other player's last shot → press ↻: only you see your board, so {Interpunct} can't update it until you press a button on it.",
		examples: [
			{
				in: "battleship",
				out: "{Bold|Battleship}\n{Atmention|alice} wants to play. Anyone can join. (with Join, Cancel and Rules buttons)",
			},
			{
				custom: "A shot:\n{ExampleBotMessage|{Atmention|alice} fired at B4: hit and sank the Destroyer!}",
			},
		],
	},
	aliases: ["bs"],
	ignoreRest: true,
});

const triviaCommand = gameCommand({
	name: "trivia",
	docs: {
		path: "/help/fun/trivia",
		usage: "trivia",
		description:
			"Ask a multiple-choice trivia question; answer with a reaction within 20 seconds. Questions come from opentdb.com. Anyone in the channel can answer by reacting with the answer's letter; reacting again changes your answer. After 20 seconds, {Interpunct} shows the correct answer and mentions everyone who got it right, fastest first. {Interpunct} needs Add Reactions and Manage Messages in the channel.",
		extendedDescription:
			'{Heading|Common problems}\n- "I need permission to `add reactions` here to play trivia" or "…`manage messages` here to remove people\'s reactions in trivia" → give {Interpunct} those permissions in the channel.\n- "Couldn\'t get a trivia question right now. Try again in a few seconds." → wait a few seconds: opentdb.com limits how often it answers.',
		examples: [
			{
				in: "trivia",
				out: "Trivia questions from <https://opentdb.com/>\n{Bold|Category}: Science & Nature\n{Bold|Difficulty}: easy\n(then the question and the answers; at the end)\n{Bold|Correct Answer}: 🇨 - Water\n{Bold|Winners}: {Atmention|bob} and {Atmention|alice}",
			},
		],
	},
});

const randomwordCommand = gameCommand({
	name: "randomword",
	docs: {
		path: "/help/fun/randomword",
		usage: "randomword",
		description:
			"Post a random word as an image; the first member to type it wins a trophy. You have 10 seconds, and capitalization doesn't matter. If nobody types it in time, {Interpunct} posts the word and wins. Trophies are counted until {Interpunct} restarts. A member with 5 trophies can spend them to choose the word: {SlashMention|play} with the game Random Word and a word (slash only, so nobody sees the word first). The text command also answers to rw, randword and random word.",
		examples: [
			{
				in: "randomword",
				out: "Quick, type the word! (with an image of the word; the first correct answer gets) Congrats {Atmention|owner}, you typed it first in 812ms. Here is your prize: 🏆",
			},
			{
				custom: "Nobody types it:\n{ExampleBotMessage|The word, then: Ha! I win\nMy trophy collection: 🏆}",
			},
		],
	},
	aliases: ["random word", "randword", "rw"],
});

const rockPaperScissorsCommand = gameCommand({
	name: "rock_paper_scissors",
	docs: {
		path: "/help/fun/rock_paper_scissors",
		usage: "rock_paper_scissors",
		description:
			"Start a game of rock paper scissors; the first member to pick plays against you. Both players pick rock, paper or scissors with the buttons. Picks stay hidden until both players have picked, and you can't change yours. You need a second member: you can't play against yourself. It works even when fun is turned off in {Command|settings}. The text command also answers to rps.",
		examples: [
			{
				custom: "{ExampleUserMessage|/play game:Rock Paper Scissors}\n{ExampleBotMessage|{Bold|Rock Paper Scissors}\nPlayer 1: {Atmention|you}, has not picked yet\nPlayer 2: nobody yet. Pick to join.}",
			},
			{
				custom: "Both picked:\n{ExampleBotMessage|{Atmention|bob} wins: rock beats scissors.}",
			},
		],
	},
	aliases: ["rps", "rock paper scissors"],
	always: true,
});
export const commands: Command[] = [
	play,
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
