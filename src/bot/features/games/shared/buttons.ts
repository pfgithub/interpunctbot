// The games' buttons, drawn as the games always drew them.

import { button, emoji, type Button } from "../../../framework";

/** A game button's colour: the framework's styles under the games' own names. */
export type ButtonStyle = "primary" | "secondary" | "accept" | "deny";
const STYLES = {
	primary: "primary",
	secondary: "secondary",
	accept: "success",
	deny: "danger",
} as const;

/**
 * A button as the games draw it: the label trimmed, an empty one a zero-width space
 * (Discord needs a label or an emoji); `disabled` is sent only when given.
 */
export function gameButton(
	name: string,
	label: string,
	style: ButtonStyle,
	opts: { disabled?: boolean; emoji?: string } = {},
): Button<string> {
	return button<string>({
		label: label.trim() || "​",
		style: STYLES[style],
		on: name,
		...opts,
	});
}

/** The rules emoji, on the games' rules buttons. */
export const rulesEmoji = () => emoji("rules");

/** The games' Rules button (pressing it is the game's `rules` button). */
export const rulesButton = () =>
	gameButton("rules", "Rules", "secondary", { emoji: rulesEmoji() });

/** The games' Give Up button (pressing it is the game's `give_up` button). */
export const giveUpButton = () => gameButton("give_up", "Give Up", "deny");
