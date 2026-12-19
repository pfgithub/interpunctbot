// The custom commands' list: a line for each, and what it posts (markdown, sent as it is).

import { truncate } from "../../../lib/text";
import { code, userMarkdown, type Catalog, type Text } from "../../framework";
import { commandsOf, type CustomCommand, type CustomCommands } from "./storage";

/** What a custom command posts, in a line of the list of them. */
function whatItPosts(t: Catalog, c: CustomCommand): Text {
	switch (c.type) {
		case "quotes":
			return t.customCommands.list.postsQuote(c.pasteId);
		case "panel":
			return t.customCommands.list.postsPanel(code(c.panelName));
		case "reply":
			return userMarkdown(truncate(c.text.replace(/\n/g, " "), 40));
	}
}

/**
 * Every custom command, a line each: how it's typed (`typed`) and what it posts.
 * `panel`: /savedreplies as the reader types it.
 */
export function allCommands(
	t: Catalog,
	all: CustomCommands,
	typed: (name: string) => Text,
	panel: Text,
): Text {
	return t.customCommands.list.all(
		commandsOf(all)
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([name, c]) =>
				t.customCommands.list.line(typed(name), whatItPosts(t, c)),
			),
		panel,
	);
}

/** A list's name as the server wrote it (shown as it is). */
export const listName = (name: string): Text => userMarkdown(name);
