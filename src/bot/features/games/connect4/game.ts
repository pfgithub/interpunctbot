// Connect 4 as a button game (rules.ts has the rules and the board).

import { GAME_KINDS } from "../shared/kinds";
import { btn, err, rulesButton } from "../shared/button-games";
import { boardGame, moveButton } from "../shared/board-game";
import * as rules from "./rules";

export const [connectFour, connectFourLobby] = boardGame({
	kind: GAME_KINDS.connect4,
	game: rules.connectFourRules,
	title: "Connect 4",
	goal: "Get four in a row, in any direction.",
	players: (s) => [s.players.r.id, s.players.y.id],
	rules: () => [
		"Try to get 4 in a row in any direction, including diagonal.",
		[],
	],
	board(moves, rendered) {
		// render returns the board; i is 0 to 6, a column
		if (!moves) return [rendered[0]!, [[rulesButton()]]];
		const ts = rules.tileset.tiles;
		const n = (i: number) =>
			moveButton(moves, ts.buttons[i]!, String(i + 1));
		return [
			rendered[0]!,
			[
				[n(0), n(1), n(2), n(3)],
				[n(4), n(5), n(6)],
				[rulesButton(), btn("give_up", "Give Up", "deny")],
			],
		];
	},
	giveUp(by, playing) {
		const s = playing.state;
		if (s.status.s !== "playing" || s.players[s.turn].id !== by)
			return err("It's not your turn.");
		s.status = {
			s: "winner",
			winner: s.players[s.turn === "r" ? "y" : "r"],
			reason: "Other player gave up",
			gaveUp: true,
		};
		return { state: playing };
	},
});
