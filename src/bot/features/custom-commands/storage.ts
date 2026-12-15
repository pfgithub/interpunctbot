// A server's custom commands, quote lists and panel commands, by lowercase name: one JSON
// object in the guild's row (the `custom_commands` column).

import type { NotPromise } from "../../../db/guild-row";
import {
	arrayOf,
	jsonSetting,
	literal,
	object,
	oneOf,
	recordOf,
	string,
	unknown,
	type Infer,
} from "../../../db/stored-json";
import { nullProto } from "../../../lib/safekeys";

const COMMANDS = recordOf(
	oneOf(
		// a quote list: the pastebin paste's id
		object({ type: literal("list"), pastebin: string }),
		// a saved reply: `text`, or a design's texts one per line (lists show it) with the
		// `design` itself (design.ts)
		object(
			{ type: literal("command"), text: string },
			{ design: arrayOf(unknown) },
		),
		// a panel the panel editor saved, by its name
		object({ type: literal("sendpanel"), guild_command_name: string }),
	),
);
/** by lowercase name; null-prototype (names are user-chosen and looked up by user text) */
export type CustomCommands = Infer<typeof COMMANDS>;

const setting = jsonSetting("custom_commands", COMMANDS, () =>
	nullProto<CustomCommands>({}),
);

export const loadCustomCommands = (guildId: string): Promise<CustomCommands> =>
	setting.load(guildId);

/**
 * Changes the commands in one locked change: `change` edits them in place and returns what
 * the caller gets. A change that changes nothing stores nothing.
 */
export const updateCustomCommands = <R>(
	guildId: string,
	change: (all: CustomCommands) => NotPromise<R>,
): Promise<R> => setting.update(guildId, change);
