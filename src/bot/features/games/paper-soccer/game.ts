// Paper soccer as a button game (rules.ts has the rules and the board).

import { resultLine } from "../shared/game-over";
import { GAVE_UP_REASON } from "../shared/game";
import { GAME_KINDS } from "../shared/kinds";
import { gameButton, rulesButton, giveUpButton } from "../shared/buttons";
import { boardGame, moveButton } from "../shared/board-game";
import * as rules from "./rules";
import {
	fixedText,
	joinText,
	mention,
	type Catalog,
	type Text,
} from "../../../framework";
import { drawn } from "../shared/text";

/** The Rules answer: who plays toward which end (once the game has players), and how it ended. */
function rulesText(t: Catalog, state: rules.PaperSoccer | undefined): Text {
	const ps = t.games.paperSoccer;
	const lines = [ps.rulesTitle];
	if (state) {
		// a game has two players
		const at = (i: number) =>
			mention({ user: state.players[i]!.id, ping: false });
		lines.push(ps.top(at(0)), ps.bottom(at(1)));
	}
	lines.push(ps.rules);
	const text = joinText(lines, "\n");
	if (!state?.over) return text;
	const status = rules.paperSoccerRules.status(state);
	return "turn" in status
		? text
		: joinText(
				[
					text,
					resultLine(
						t,
						status.winner,
						status.reason,
						state.players.map((p) => p.id),
					),
				],
				"\n\n",
			);
}

export const [paperSoccer, paperSoccerLobby] = boardGame({
	kind: GAME_KINDS.papersoccer,
	game: rules.paperSoccerRules,
	title: (t) => t.games.paperSoccer.title,
	goal: (t) => t.games.paperSoccer.goal,
	// a game has two players
	players: (s) => [s.players[0]!.id, s.players[1]!.id],
	// the first player plays toward the top
	marks: () => [drawn("⬆️"), drawn("⬇️")],
	hint: (_, t) => t.games.paperSoccer.hint,
	rules: (state, t) => [rulesText(t, state), []],
	board(moves, _, t) {
		if (!moves) return [[rulesButton(t)]];
		const ts = rules.moveButtons;
		const arrow = (tile: string, label: string) =>
			moveButton(moves, tile, fixedText(label));
		return [
			[arrow(ts.aa, "↖"), arrow(ts.ba, "↑"), arrow(ts.ca, "↗️")],
			[
				arrow(ts.ab, "←"),
				gameButton("none", fixedText(" "), "secondary", {
					disabled: true,
				}),
				arrow(ts.cb, "→"),
			],
			[arrow(ts.ac, "↙"), arrow(ts.bc, "↓"), arrow(ts.cc, "↘")],
			[rulesButton(t), giveUpButton(t)],
		];
	},
	giveUp(s, winner) {
		// the result line names the player whose turn it is as the winner
		s.turn = s.players.findIndex((p) => p.id === winner);
		s.over = { reason: GAVE_UP_REASON, gaveUp: true };
	},
});
