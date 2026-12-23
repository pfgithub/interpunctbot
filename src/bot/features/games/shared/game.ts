// What every game element shares: its types, how a button's name rides in its custom_id,
// the usage key its presses count under, its message, and the answers only the presser
// sees.
//
// Every game is an element (src/bot/framework/elements.ts) whose message is a button's
// name ("join", "T,1,2", "TILE,0,-1"): the name's comma-separated parts are the custom_id's
// parts, so `E|TTT|<id>|<stage>|T,1,2` and the old `GAME|<id>|TTT|<stage>|T,1,2` press the
// same thing (old-buttons.ts).

import {
	ACCENT,
	collapsible,
	container,
	fail,
	layout,
	overflowMenu,
	row,
	textBlock,
	type Catalog,
	type Element,
	type InnerBlock,
	type Layout,
	type LayoutRow,
	type OverflowMenu,
	type Plain,
	type Text,
	type TextLike,
	type Update,
} from "../../../framework";

export type GameUpdate<S> = Update<S, string>;
export type Game<S> = Element<S, string>;

/** A game element's message codec: a button's name ↔ the custom_id's parts. */
export const buttonNameCodec = {
	encode: (name: string): string[] => name.split(","),
	decode: (parts: string[]): string | undefined => parts.join(","),
};

/**
 * The usage key every game's presses are counted under. Stored in the usage counts as
 * "GAME", the key the button games always used.
 */
export const GAME_USAGE_KEY = "GAME";

/** Where a new game comes from, for a press on a game nobody pressed for 90 days. */
export const GAME_OPENED_BY = { slash: "play" };

/**
 * Every game's reason for a win by the other player giving up, as stored with the result;
 * the result line names who gave up instead (game-over.ts).
 */
export const GAVE_UP_REASON = "Other player gave up";

/**
 * Every game's reason for a win claimed after the other player didn't move for a day
 * (lobby.ts IDLE_MS), as stored with the result; the result line names who stopped.
 */
export const ABANDONED_REASON = "Other player stopped playing";

/**
 * What the Give Up confirmation (forfeit.ts) asks a game to do, as the names of its
 * presses: give up, or claim the win. They come only from that confirmation, never from
 * a button on the game.
 */
export const GIVE_UP = { confirmed: "give_up!", claim: "claim" } as const;

/** What a game's box shows besides its text and buttons. */
export type GameMessageOpts = {
	/** the bar's colour: the player to move, or how the game ended (GAME_ACCENT) */
	accent?: number;
	/** the game's rules, as a part each member opens for themselves (rulesPart) */
	rules?: InnerBlock<string>;
};

/**
 * A game's message: one box holding the markdown the game builds itself, its rows of
 * buttons and its rules. Every game message is a layout, the lobby included, since a
 * layout can't turn back into a plain message when the game starts on it.
 */
export function gameMessage(
	content: TextLike,
	rows: LayoutRow<string>[],
	opts: GameMessageOpts = {},
): Layout<string> {
	return layout([
		container(
			{ ...(opts.accent !== undefined && { accent: opts.accent }) },
			[
				textBlock(content),
				...rows.filter((r) => r.length).map((r) => row(...r)),
				...(opts.rules ? [opts.rules] : []),
			],
		),
	]);
}

/**
 * The colours of a game's bar, which its words say too (plans/ux-style.md rule 5): each
 * player's (the colour their pieces or buttons show), a win, and an end with no winner
 * (a tie, a cancel, nobody joining).
 */
export const GAME_ACCENT = {
	blue: 0x5865f2,
	green: ACCENT.on,
	red: ACCENT.danger,
	yellow: 0xfee75c,
	dark: 0x4e5058,
	won: 0xf0b232,
	ended: ACCENT.off,
} as const;

/** The bar of a finished game: gold for a win, grey for a tie. */
export const resultAccent = (won: boolean): number =>
	won ? GAME_ACCENT.won : GAME_ACCENT.ended;

/**
 * A game's rules as a part each member opens for themselves, at the bottom of its lobby
 * and board: under the label, the one line on how to win.
 */
export function rulesPart(
	t: Catalog,
	goal: Plain,
	rules: Text,
): InnerBlock<string> {
	return collapsible<string>({
		label: t.games.shared.rules,
		description: goal,
		blocks: [textBlock(rules)],
	});
}

/** The ⋯ menu with Give up, on a board while its game is on (pressing it is `give_up`). */
export const giveUpMenu = (t: Catalog): OverflowMenu<string> =>
	overflowMenu<string>({
		items: [{ label: t.games.shared.giveUp, danger: true, on: "give_up" }],
	});

/**
 * A Rules button on a message drawn before the rules were a part of it: the game redraws,
 * which shows them.
 */
export const OLD_RULES_BUTTON = "rules";

/** An error only the presser sees (`<:error:…> text`); the game stays as it is. */
export function refuse<S>(text: TextLike): GameUpdate<S> {
	return { response: fail(text) };
}

/**
 * A press on a button the game's current render doesn't draw. Discord only delivers presses
 * on a message's own buttons, and a press from an older render redraws instead of reaching
 * the game (elements/press.ts), so a game's update never gets one.
 */
export function notDrawn(name: string): never {
	throw new Error(
		`a press on ${JSON.stringify(name)}, which this state doesn't draw`,
	);
}

/** A player's mark in the games for X and O. */
export type Mark = "X" | "O";

/** The other player's mark. */
export const otherMark = (mark: Mark): Mark => (mark === "X" ? "O" : "X");

/** The mark of a seat, X first (the games list their players X then O). */
export const markOfSeat = (seat: 0 | 1): Mark => (seat === 0 ? "X" : "O");

/** The seat of a mark: 0 for X, 1 for O. */
export const seatOfMark = (mark: Mark): 0 | 1 => (mark === "X" ? 0 : 1);
