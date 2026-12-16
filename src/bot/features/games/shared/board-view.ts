// The message of a two-player game once it has started, the same in every game: in its box,
// the game's name, whose turn it is (or how it ended), the board, and in small print who
// plays what and what a press does. Rematch joins the buttons when the game is over.

import type { Layout, Row } from "../../../framework";
import { gameMessage } from "./game";
import { finishedRows, type Stage } from "./lobby";

export type BoardView = {
	/** the game's name, as its lobby shows it */
	title: string;
	/** turnLine or resultLine (game-over.ts) */
	status: string;
	/** the board drawn as text, for the games that draw one */
	board?: string;
	/** playersLine (game-over.ts) */
	players: string;
	/** what a press does, shown while the game is on */
	hint?: string;
};

/** A started game's message: `view` above `rows`, with Rematch once it's over. */
export function boardMessage<S>(
	view: BoardView,
	stage: Stage<S>,
	rows: Row<string>[],
): Layout<string> {
	return gameMessage(boardText(view, stage), finishedRows(stage, rows));
}

/** The text of a started game's message, for games that draw their buttons themselves. */
export function boardText<S>(view: BoardView, stage: Stage<S>): string {
	const lines = [`### ${view.title}`, view.status];
	if (view.board !== undefined) lines.push(view.board);
	lines.push(`-# ${view.players}`);
	if (stage.is === "playing" && view.hint !== undefined)
		lines.push(`-# ${view.hint}`);
	if (stage.is === "over" && stage.rematched)
		lines.push("-# A rematch was posted below.");
	return lines.join("\n");
}
