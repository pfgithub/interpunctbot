// Declarative boards (getting over it, infinite tic tac toe, the old battleship boards):
// the render lists each button with what pressing it does; a press renders the board again
// from the stored state and runs the pressed button's handler, which may change that state.

import type {
	Catalog,
	Ctx,
	Layout,
	LayoutRow,
	PlainLike,
	TextLike,
} from "../../../framework";
import { gameButton, type ButtonStyle } from "./buttons";
import { gameMessage, type GameMessageOpts, type GameUpdate } from "./game";

export type BoardButton<S> = {
	label: PlainLike;
	style: ButtonStyle;
	disabled?: boolean;
	/** a custom emoji's id */
	emoji?: string;
	name: string;
	press(ctx: Ctx): GameUpdate<S> | Promise<GameUpdate<S>>;
};

export type DeclarativeBoard<S> = {
	content: TextLike;
	rows: BoardButton<S>[][];
	/** rows after the board's, whose presses the element's own update answers */
	more?: LayoutRow<string>[];
	opts?: GameMessageOpts;
};

/**
 * An element's render and update from a declarative board, for the states `P` that draw
 * one (a game may draw its other states itself). The board is posted for everyone: `build`
 * gets the server's catalog.
 */
export function declarativeBoard<S, P extends S = S>(
	build: (state: P, t: Catalog) => DeclarativeBoard<S>,
): {
	render(state: P, ctx: Ctx): Layout<string>;
	update(state: P, name: string, ctx: Ctx): Promise<GameUpdate<S>>;
} {
	return {
		render(state, ctx) {
			const b = build(state, ctx.guildT);
			return gameMessage(
				b.content,
				[
					...b.rows.map((r) =>
						r.map((x) =>
							gameButton(x.name, x.label, x.style, {
								...(x.disabled !== undefined && {
									disabled: x.disabled,
								}),
								...(x.emoji !== undefined && {
									emoji: x.emoji,
								}),
							}),
						),
					),
					...(b.more ?? []),
				],
				b.opts,
			);
		},
		async update(state, name, ctx) {
			const pressed = build(state, ctx.guildT)
				.rows.flat()
				.find((x) => x.name === name);
			// a button this render doesn't have (another stage's, or the copy's
			// join_anyway): draw the board as it is now
			if (!pressed) return { state };
			return await pressed.press(ctx);
		},
	};
}
