// A server's custom commands by lowercase name: saved replies, quote lists and panel
// commands, in one JSON object in the guild's row (the `custom_commands` column).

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
import type { SetupCount } from "../../../observability/db-stats";

const COMMANDS = recordOf(
	oneOf(
		// replies with `text`, or with a design (design.ts) whose texts, one per line, are
		// `text` (lists and previews show it)
		object(
			{ type: literal("reply"), text: string },
			{ design: arrayOf(unknown) },
		),
		// replies with a quote from a paste on pastebin.com (quote-lists.ts)
		object({ type: literal("quotes"), pasteId: string }),
		// posts a panel the panel editor saved, by its name
		object({ type: literal("panel"), panelName: string }),
	),
);
/** by lowercase name; null-prototype (names are user-chosen and looked up by user text) */
export type CustomCommands = Infer<typeof COMMANDS>;
export type CustomCommand = CustomCommands[string];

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

/** For the product stats: a server with any custom command. */
export const customCommandsSetup: SetupCount = {
	column: "custom_commands",
	features: ["custom_commands"],
	count: (stored, guildId) => ({
		features: Object.keys(setting.read(stored, guildId)).length
			? ["custom_commands"]
			: [],
	}),
};
