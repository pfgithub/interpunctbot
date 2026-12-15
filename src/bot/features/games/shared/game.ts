// What the button games share: buttons drawn as the games always drew them, their answers,
// play against yourself, the custom_id message codec, and the declarative boards (goi,
// infinite tic tac toe, battleship) whose buttons carry their own handlers.
//
// Every game is an element (src/bot/framework/elements.ts) whose message is a button's
// name ("join", "T,1,2", "TILE,0,-1"): the name's comma-separated parts are the custom_id's
// parts, so `E|TTT|<id>|<stage>|T,1,2` and the old `GAME|<id>|TTT|<stage>|T,1,2` press the
// same thing (old-ids.ts).

import {
	button,
	container,
	fail,
	layout,
	raw,
	reply,
	row,
	textBlock,
	type Button,
	type Ctx,
	type Element,
	type Layout,
	type Row,
	type Update,
} from "../../../framework";
import { emoji } from "../../../framework";
import { countStarted } from "../metrics";

export type GameUpdate<S> = Update<S, string>;
export type Game<S> = Element<S, string>;

/** The element message codec: a button's name ↔ the custom_id's parts. */
export const names = {
	encode: (name: string): string[] => name.split(","),
	decode: (parts: string[]): string | undefined => parts.join(","),
};

/** Every ported game counts its presses as the button games always did. */
export const GAME_USAGE = "GAME";

export type Style = "primary" | "secondary" | "accept" | "deny";
const STYLES = {
	primary: "primary",
	secondary: "secondary",
	accept: "success",
	deny: "danger",
} as const;

/**
 * A label as the games draw it: trimmed, and an empty one is a zero-width space (Discord
 * needs a label or an emoji; the framework cuts it to 80 characters).
 */
const buttonLabel = (label: string) => label.trim() || "​";

/**
 * A button as the games draw it: an empty label is a zero-width space (Discord needs a
 * label or an emoji); `disabled` is sent only when given.
 */
export function btn(
	name: string,
	label: string,
	style: Style,
	opts: { disabled?: boolean; emoji?: string } = {},
): Button<string> {
	return button<string>({
		label: buttonLabel(label),
		style: STYLES[style],
		on: name,
		...opts,
	});
}

/** The rules emoji, on the games' rules buttons. */
export const RULES_EMOJI = emoji("rules");

/** The games' Rules button (pressing it is the game's `rules` button). */
export const rulesButton = () =>
	btn("rules", "Rules", "secondary", { emoji: RULES_EMOJI });

/**
 * A game's message: one box holding the markdown the game builds itself and its rows of
 * buttons. Every game message is a layout, the lobby included, since a layout can't turn
 * back into a plain message when the game starts on it.
 */
export function board(content: string, rows: Row<string>[]): Layout<string> {
	return layout([
		container({}, [
			textBlock(raw(content)),
			...rows.filter((r) => r.length).map((r) => row(...r)),
		]),
	]);
}

/** An error only the presser sees (`<:error:…> text`). */
export function err<S>(text: string): GameUpdate<S> {
	return { response: fail(raw(text)) };
}

/** A message only the presser sees; the board stays as it is. */
export function hidden<S>(
	content: string,
	rows: Row<never>[] = [],
): GameUpdate<S> {
	return {
		response: reply(
			{ text: raw(content), embeds: [], rows },
			{ visibility: "private" },
		),
	};
}

/**
 * Joining your own game: a copy of the game, offered in a message only you see, whose
 * button joins it as the other player too.
 */
export async function playAgainstYourself<S>(
	game: Game<S>,
	state: S,
	ctx: Ctx,
): Promise<GameUpdate<S>> {
	const response = await game.create(ctx, state, {
		visibility: "private",
		first: () =>
			board("You are already in the game.", [
				[btn("join_anyway", "Play against yourself", "secondary")],
			]),
	});
	// the copy is a game of its own, ended (or abandoned) apart from the lobby
	countStarted(game.kind);
	return { response };
}

// Declarative boards: the render lists each button with what pressing it does; a press
// renders the board again from the stored state and runs the pressed button's handler,
// which may change that state.

type Handler<S> = (ctx: Ctx) => GameUpdate<S> | Promise<GameUpdate<S>>;

export type BoardButton<S> = {
	label: string;
	style: Style;
	disabled?: boolean;
	/** a custom emoji's id */
	emoji?: string;
	name: string;
	press: Handler<S>;
};

export type DeclarativeBoard<S> = {
	content: string;
	rows: BoardButton<S>[][];
};

/**
 * An element's render and update from a declarative board, for the states `P` that draw
 * one (a game may draw its other states itself).
 */
export function declarative<S, P extends S = S>(
	build: (state: P) => DeclarativeBoard<S>,
): {
	render(state: P): Layout<string>;
	update(state: P, name: string, ctx: Ctx): Promise<GameUpdate<S>>;
} {
	return {
		render(state) {
			const b = build(state);
			return board(
				b.content,
				b.rows.map((r) =>
					r.map((x) =>
						button<string>({
							label: buttonLabel(x.label),
							style: STYLES[x.style],
							on: x.name,
							disabled: x.disabled,
							emoji: x.emoji,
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
