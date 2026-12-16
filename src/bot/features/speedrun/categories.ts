// Finding a category by the name someone typed.

import { markup, type Text } from "../../framework";
import type { Category } from "./api";

/** Category names match without case, with or without a % at the end. */
export function sameCategory(a: string, b: string): boolean {
	const norm = (s: string) => (s.endsWith("%") ? s : s + "%").toLowerCase();
	return norm(a) === norm(b);
}

/** The error for a category name that isn't one of the game's `categories`. */
export function notACategory(
	name: string,
	categories: readonly Category[],
): Text {
	const valid = categories.map((c) => c.name).join(", ");
	return markup`The game has no category called ${name}. Its categories are: ${valid}.`;
}
