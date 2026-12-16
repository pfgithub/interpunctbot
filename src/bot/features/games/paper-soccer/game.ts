// Paper soccer as a button game (rules.ts has the rules and the board).

import { resultLine } from "../shared/game-over";
import { GAVE_UP_REASON } from "../shared/game";
import { GAME_KINDS } from "../shared/kinds";
import { gameButton, rulesButton, giveUpButton } from "../shared/buttons";
import { boardGame, moveButton } from "../shared/board-game";
import * as rules from "./rules";

/** The Rules answer: who plays toward which end (once the game has players), and how it ended. */
function rulesText(state: rules.PaperSoccer | undefined): string {
	const lines = ["== **Paper Soccer** =="];
	// a game has two players, and turn is 0 or 1
	if (state)
		lines.push(
			`⬆️ <@${state.players[0]!.id}> wins by getting the ball to the **top** of the screen.`,
			`⬇️ <@${state.players[1]!.id}> wins by getting the ball to the **bottom** of the screen.`,
		);
	lines.push(
		"You cannot move across a line that has already been drawn.",
		"If the location you move to already has a line, you get to keep going.",
		"If you get the ball stuck, your opponent wins.",
	);
	const text = lines.join("\n");
	if (!state?.over) return text;
	const status = rules.paperSoccerRules.status(state);
	return "turn" in status
		? text
		: `${text}\n\n${resultLine(
				status.winner,
				status.reason,
				state.players.map((p) => p.id),
			)}`;
}

export const [paperSoccer, paperSoccerLobby] = boardGame({
	kind: GAME_KINDS.papersoccer,
	game: rules.paperSoccerRules,
	title: "Paper Soccer",
	goal: "Move the ball one step at a time and get it to your end.",
	// a game has two players
	players: (s) => [s.players[0]!.id, s.players[1]!.id],
	// the first player plays toward the top
	marks: () => ["⬆️", "⬇️"],
	hint: () =>
		"Press an arrow to move the ball along a new line. A point that has a line already gives you another move.",
	rules: (state) => [rulesText(state), []],
	board(moves) {
		if (!moves) return [[rulesButton()]];
		const ts = rules.moveButtons;
		return [
			[
				moveButton(moves, ts.aa, "↖"),
				moveButton(moves, ts.ba, "↑"),
				moveButton(moves, ts.ca, "↗️"),
			],
			[
				moveButton(moves, ts.ab, "←"),
				gameButton("none", " ", "secondary", { disabled: true }),
				moveButton(moves, ts.cb, "→"),
			],
			[
				moveButton(moves, ts.ac, "↙"),
				moveButton(moves, ts.bc, "↓"),
				moveButton(moves, ts.cc, "↘"),
			],
			[rulesButton(), giveUpButton()],
		];
	},
	giveUp(s, winner) {
		// the result line names the player whose turn it is as the winner
		s.turn = s.players.findIndex((p) => p.id === winner);
		s.over = { reason: GAVE_UP_REASON, gaveUp: true };
	},
});
