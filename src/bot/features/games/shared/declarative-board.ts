// Declarative boards (getting over it, infinite tic tac toe, the old battleship boards):
// the render lists each button with what pressing it does; a press renders the board again
// from the stored state and runs the pressed button's handler, which may change that state.

import type { Ctx, Layout } from "../../../framework";
import { gameButton, type ButtonStyle } from "./buttons";
import { gameMessage, type GameUpdate } from "./game";

export type BoardButton<S> = {
	label: string;
	style: ButtonStyle;
	disabled?: boolean;
	/** a custom emoji's id */
	emoji?: string;
	name: string;
	press(ctx: Ctx): GameUpdate<S> | Promise<GameUpdate<S>>;
};

export type DeclarativeBoard<S> = {
	content: string;
	rows: BoardButton<S>[][];
};

/**
 * An element's render and update from a declarative board, for the states `P` that draw
 * one (a game may draw its other states itself).
 */
export function declarativeBoard<S, P extends S = S>(
	build: (state: P) => DeclarativeBoard<S>,
): {
	render(state: P): Layout<string>;
	update(state: P, name: string, ctx: Ctx): Promise<GameUpdate<S>>;
} {
	return {
		render(state) {
			const b = build(state);
			return gameMessage(
				b.content,
				b.rows.map((r) =>
					r.map((x) =>
						gameButton(x.name, x.label, x.style, {
							...(x.disabled !== undefined && {
								disabled: x.disabled,
							}),
							...(x.emoji !== undefined && { emoji: x.emoji }),
						}),
					),
				),
			);
		},
		async update(state, name, ctx) {
			const pressed = build(state)
				.rows.flat()
				.find((x) => x.name === name);
			// a button this render doesn't have (another stage's, or the copy's
			// join_anyway): draw the board as it is now
			if (!pressed) return { state };
			return await pressed.press(ctx);
		},
	};
}
