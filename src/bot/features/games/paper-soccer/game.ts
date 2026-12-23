// Paper soccer as a button game (rules.ts has the rules and the board).

import { GAME_KINDS } from "../shared/kinds";
import { gameButton } from "../shared/buttons";
import { boardGame, moveButton } from "../shared/board-game";
import { giveUpMenu } from "../shared/game";
import * as rules from "./rules";
import { fixedText } from "../../../framework";
import { drawn } from "../shared/text";

export const [paperSoccer, paperSoccerLobby, paperSoccerStage] = boardGame({
	kind: GAME_KINDS.papersoccer,
	game: rules.paperSoccerRules,
	title: (t) => t.games.paperSoccer.title,
	goal: (t) => t.games.paperSoccer.goal,
	// a game has two players
	players: (s) => [s.players[0]!.id, s.players[1]!.id],
	seat: (s) => (s.over ? undefined : s.turn === 0 ? 0 : 1),
	// the first player plays toward the top
	marks: () => [drawn("⬆️"), drawn("⬇️")],
	hint: (_, t) => t.games.paperSoccer.hint,
	rules: (t) => t.games.paperSoccer.rules,
	board(moves, _, t) {
		if (!moves) return [];
		const ts = rules.moveButtons;
		const arrow = (tile: string, label: string) =>
			moveButton(moves, tile, fixedText(label));
		return [
			[
				arrow(ts.aa, "↖"),
				arrow(ts.ba, "↑"),
				arrow(ts.ca, "↗"),
				giveUpMenu(t),
			],
			[
				arrow(ts.ab, "←"),
				gameButton("none", fixedText(" "), "secondary", {
					disabled: true,
				}),
				arrow(ts.cb, "→"),
			],
			[arrow(ts.ac, "↙"), arrow(ts.bc, "↓"), arrow(ts.cc, "↘")],
		];
	},
	giveUp(s, winner, reason) {
		// the result line names the player whose turn it is as the winner
		s.turn = winner;
		s.over = { reason, gaveUp: true };
	},
});
