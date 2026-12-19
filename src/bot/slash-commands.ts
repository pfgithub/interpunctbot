// What the bot registers with Discord: the framework's slash commands, with their docs
// descriptions as plain text, then its message and user commands (Apps).

import * as d from "discord-api-types/v10";
import type { Framework } from "./framework/framework";
import { slashPlainText } from "./framework/docs/helpers";
import { docsTextOf } from "./framework/docs/text";
import type { DocsRegistry } from "./framework/docs/registry";
import {
	MAX_MESSAGE_COMMANDS,
	MAX_SLASH_COMMANDS,
	MAX_USER_COMMANDS,
} from "./framework/limits";
import { Plain } from "./framework";

export type UnsubmittedAPIApplicationCommand = Omit<
	d.APIApplicationCommand,
	"id" | "application_id" | "version"
>;
export type NamelessAPIApplicationCommand = Omit<
	UnsubmittedAPIApplicationCommand,
	"name"
>;

/**
 * Each command to register, by its key (commandKey), in registration order. A slash
 * command's key is its name.
 */
export type SlashCommandList = ReadonlyMap<
	string,
	UnsubmittedAPIApplicationCommand
>;

/**
 * A command's key in the list: its name, after its type for a message or user command
 * (Discord's names are unique within a type, so "Give rank" can be both).
 */
export function commandKey(c: {
	type?: d.ApplicationCommandType;
	name: string;
}) {
	const type = c.type ?? d.ApplicationCommandType.ChatInput;
	return type === d.ApplicationCommandType.ChatInput
		? c.name
		: `${type}:${c.name}`;
}

/** How many commands of each type Discord lets an application register. */
const MAX_OF_TYPE = new Map<d.ApplicationCommandType, number>([
	[d.ApplicationCommandType.ChatInput, MAX_SLASH_COMMANDS],
	[d.ApplicationCommandType.Message, MAX_MESSAGE_COMMANDS],
	[d.ApplicationCommandType.User, MAX_USER_COMMANDS],
]);

/** Throws when the list has more commands of a type than Discord registers. */
export function checkCommandCounts(
	list: Iterable<{ type?: d.ApplicationCommandType }>,
): void {
	const counts = new Map<d.ApplicationCommandType, number>();
	for (const c of list) {
		const type = c.type ?? d.ApplicationCommandType.ChatInput;
		counts.set(type, (counts.get(type) ?? 0) + 1);
	}
	for (const [type, count] of counts) {
		const max = MAX_OF_TYPE.get(type);
		if (max !== undefined && count > max)
			throw new Error(
				`${count} ${d.ApplicationCommandType[type]} commands: Discord registers at most ${max}`,
			);
	}
}

/** What gets registered with Discord: the framework's slash commands, then its message and user commands, in this order. */
export function slashCommandList(
	framework: Framework,
	docs: DocsRegistry,
): SlashCommandList {
	const slash = framework.slashCommands((description) => {
		// docs text, as plain text; Unlocalized (tests) is docs text too
		const node = docsTextOf(description);
		return new Plain({
			k: "rendered",
			node,
			s: slashPlainText(docs, node),
		});
	});
	const commands: UnsubmittedAPIApplicationCommand[] = [
		...[...slash].map(([name, payload]) => ({ ...payload, name })),
		...framework.contextMenuCommands(),
	];
	checkCommandCounts(commands);
	return new Map(commands.map((c) => [commandKey(c), c]));
}
