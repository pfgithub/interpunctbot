// The message of a two-player game once it has started, the same in every game: in its box,
// the game's name, whose turn it is (or how it ended), the board, and in small print who
// plays what and what a press does. Rematch joins the buttons when the game is over.

import {
	joinText,
	timestamp,
	type Catalog,
	type Layout,
	type Plain,
	type Row,
	type Text,
} from "../../../framework";
import { gameMessage } from "./game";
import { finishedRows, type Stage } from "./lobby";

export type BoardView = {
	/** the game's name, as its lobby shows it */
	title: Plain;
	/** turnLine or resultLine (game-over.ts) */
	status: Text;
	/** the board drawn as text, for the games that draw one */
	board?: Text;
	/** playersLine (game-over.ts) */
	players: Text;
	/** what a press does, shown while the game is on */
	hint?: Plain;
	/** when the last move was made (ms), shown while the game is on */
	moved?: number;
};

/** A started game's message: `view` above `rows`, with Rematch once it's over. */
export function boardMessage<S>(
	t: Catalog,
	view: BoardView,
	stage: Stage<S>,
	rows: Row<string>[],
): Layout<string> {
	return gameMessage(boardText(t, view, stage), finishedRows(t, stage, rows));
}

/** The text of a started game's message, for games that draw their buttons themselves. */
export function boardText<S>(
	t: Catalog,
	view: BoardView,
	stage: Stage<S>,
): Text {
	const s = t.games.shared;
	const lines = [s.heading(view.title), view.status];
	if (view.board !== undefined) lines.push(view.board);
	lines.push(s.small(view.players));
	if (stage.is === "playing" && view.hint !== undefined)
		lines.push(s.small(view.hint));
	if (stage.is === "playing" && view.moved !== undefined)
		lines.push(s.lastMove(timestamp(Math.floor(view.moved / 1000), "R")));
	if (stage.is === "over" && stage.rematched) lines.push(s.rematchPosted);
	return joinText(lines, "\n");
}
