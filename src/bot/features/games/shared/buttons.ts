// The games' buttons, drawn as the games always drew them.

import {
	button,
	emoji,
	fixedText,
	plainOf,
	type Button,
	type PlainLike,
} from "../../../framework";

/** A game button's colour: the framework's styles under the games' own names. */
export type ButtonStyle = "primary" | "secondary" | "accept" | "deny";
const STYLES = {
	primary: "primary",
	secondary: "secondary",
	accept: "success",
	deny: "danger",
} as const;

/**
 * A button as the games draw it: a blank label is a zero-width space
 * (Discord needs a label or an emoji); `disabled` is sent only when given.
 */
export function gameButton(
	name: string,
	label: PlainLike,
	style: ButtonStyle,
	opts: { disabled?: boolean; emoji?: string } = {},
): Button<string> {
	return button<string>({
		label: plainOf(label).trim() ? label : fixedText("​"),
		style: STYLES[style],
		on: name,
		...opts,
	});
}

/** The rules emoji (the style guide's samples show it on a Rules button). */
export const rulesEmoji = () => emoji("rules");
