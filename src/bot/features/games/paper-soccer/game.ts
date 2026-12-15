// Paper soccer as a button game (rules.ts has the rules and the board).

import { GAME_KINDS } from "../shared/kinds";
import { btn, err, rulesButton } from "../shared/button-games";
import { boardGame, moveButton } from "../shared/board-game";
import * as rules from "./rules";

export const [paperSoccer, paperSoccerLobby] = boardGame({
	kind: GAME_KINDS.papersoccer,
	game: rules.paperSoccerRules,
	title: "Paper Soccer",
	goal: "Move the ball one step at a time and get it to your end.",
	// a game has two players
	players: (s) => [s.players[0]!.id, s.players[1]!.id],
	rules: (state) => [
		"== **Paper Soccer** ==\n" +
			// a game has two players, and turn is 0 or 1
			(state
				? "⬆️ <@" +
					state.players[0]!.id +
					"> wins by getting the ball to the **top** of the screen.\n"
				: "") +
			(state
				? "⬇️ <@" +
					state.players[1]!.id +
					"> wins by getting the ball to the **bottom** of the screen.\n"
				: "") +
			"You cannot move across a line that has already been drawn.\n" +
			"If the location you move to already has a line, you get to keep going.\n" +
			"If you get the ball stuck, your opponent wins." +
			(state?.over
				? "\n\nThis game is over. <@" +
					state.players[state.turn]!.id +
					"> won (" +
					state.over.reason +
					")"
				: ""),
		[],
	],
	board(moves, rendered) {
		// the rules' render returns the rules and the board
		if (!moves) return [rendered[1]!, [[rulesButton()]]];
		const ts = rules.buttonReactions;
		return [
			rendered[1]!,
			[
				[
					moveButton(moves, ts.aa, "↖"),
					moveButton(moves, ts.ba, "↑"),
					moveButton(moves, ts.ca, "↗️"),
				],
				[
					moveButton(moves, ts.ab, "←"),
					btn("none", " ", "secondary", { disabled: true }),
					moveButton(moves, ts.cb, "→"),
				],
				[
					moveButton(moves, ts.ac, "↙"),
					moveButton(moves, ts.bc, "↓"),
					moveButton(moves, ts.cc, "↘"),
				],
				[rulesButton(), btn("give_up", "Give Up", "deny")],
			],
		];
	},
	giveUp(by, playing) {
		const s = playing.state;
		// a game has two players, and turn is 0 or 1
		if (s.players[s.turn]!.id !== by) return err("It's not your turn");
		// the other player wins
		s.turn = (s.turn + 1) % s.players.length;
		s.over = { reason: "Other player gave up", gaveUp: true };
		return { state: playing };
	},
});
