// A server's custom commands, quote lists and panel commands, by lowercase name: one JSON
// object in the guild's row (the `custom_commands` column).

import GuildRow, { type NotPromise, tryParse } from "../../../db/guild-row";
import { nullProto } from "../../../lib/safekeys";

export type CustomCommand =
	| { type: "list"; pastebin: string }
	/** `text`: the reply, or a design's texts one per line (lists show it); `design`: a fancy one (design.ts) */
	| { type: "command"; text: string; design?: unknown[] }
	| { type: "sendpanel"; guild_command_name: string };
export type CustomCommands = { [name: string]: CustomCommand };

/** null-prototype: names are user-chosen and looked up by user text */
const commandsFrom = (stored: string | undefined): CustomCommands =>
	nullProto(tryParse<CustomCommands>(stored, {}));

export async function customCommands(guildId: string): Promise<CustomCommands> {
	return commandsFrom(await new GuildRow(guildId).get("custom_commands"));
}

/**
 * Changes the commands in one locked change (GuildRow.updateJson): `change` edits them in
 * place and returns what the caller gets. A change that changes nothing stores nothing.
 */
export async function updateCustomCommands<R>(
	guildId: string,
	change: (commands: CustomCommands) => NotPromise<R>,
): Promise<R> {
	return await new GuildRow(guildId).updateJson(
		"custom_commands",
		commandsFrom,
		change,
	);
}
