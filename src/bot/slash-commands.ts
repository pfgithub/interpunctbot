// What the bot registers with Discord: the framework's slash commands, with their docs
// descriptions as plain text, then the message context menu.

import type * as d from "discord-api-types/v10";
import type { Framework } from "./framework/framework";
import { slashPlainText } from "./framework/docs/markup/plain";
import type { DocsRegistry } from "./framework/docs/registry";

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
		...framework.slashCommands((dg) => slashPlainText(docs, dg)),
		...framework.messageCommands(),
	]);
	if (list.size > 100) throw new Error("Max 100 slash commands");
	return list;
}
