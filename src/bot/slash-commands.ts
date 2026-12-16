// What the bot registers with Discord: the framework's slash commands, with their docs
// descriptions as plain text, then the message context menu.

import type * as d from "discord-api-types/v10";
import type { Framework } from "./framework/framework";
import { slashPlainText } from "./framework/docs/helpers";
import { docsTextOf } from "./framework/docs/text";
import type { DocsRegistry } from "./framework/docs/registry";
import { MAX_SLASH_COMMANDS } from "./framework/limits";
import { Plain } from "./framework";

export type UnsubmittedAPIApplicationCommand = Omit<
	d.APIApplicationCommand,
	"id" | "application_id" | "version"
>;
export type NamelessAPIApplicationCommand = Omit<
	UnsubmittedAPIApplicationCommand,
	"name"
>;

/** Each command to register, by its name, in registration order. */
export type SlashCommandList = ReadonlyMap<
	string,
	NamelessAPIApplicationCommand
>;

/** What gets registered with Discord: the framework's slash commands, then the message context menu, in this order. */
export function slashCommandList(
	framework: Framework,
	docs: DocsRegistry,
): SlashCommandList {
	const list = new Map<string, NamelessAPIApplicationCommand>([
		...framework.slashCommands((description) => {
			// docs text, as plain text; Unlocalized (tests) is docs text too
			const node = docsTextOf(description);
			return new Plain({
				k: "rendered",
				node,
				s: slashPlainText(docs, node),
			});
		}),
		...framework.messageCommands(),
	]);
	if (list.size > MAX_SLASH_COMMANDS)
		throw new Error(`Max ${MAX_SLASH_COMMANDS} slash commands`);
	return list;
}
