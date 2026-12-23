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
		// a form's answer that can't be a command (save-reply.ts), kept as it was typed until
		// it's fixed: `of` the kind of command, `name` as typed, `value` the reply's text or
		// the quote list's link as typed, or the panel's name; `was` the command it changes.
		// It never runs, and its key isn't a name (draftKey).
		object(
			{
				type: literal("draft"),
				of: oneOf(
					literal("reply"),
					literal("quotes"),
					literal("panel"),
				),
				name: string,
				value: string,
			},
			{ was: string },
		),
	),
);
/**
 * by lowercase name, and drafts by their keys; null-prototype (names are user-chosen and
 * looked up by user text)
 */
export type CustomCommands = Infer<typeof COMMANDS>;
/** a stored command or draft */
export type Stored = CustomCommands[string];
export type Draft = Extract<Stored, { type: "draft" }>;
/** A command that runs: a saved reply, a quote list or a panel's command. */
export type CustomCommand = Exclude<Stored, Draft>;

/**
 * A new draft's key: a space and a number. A command's name has no space at its ends, so
 * it's never a name.
 */
export function draftKey(all: CustomCommands): string {
	let n = 1;
	while (Object.hasOwn(all, ` ${n}`)) n++;
	return ` ${n}`;
}

/** The commands that run, by name: the stored ones without the drafts. */
export function commandsOf(all: CustomCommands): [string, CustomCommand][] {
	return Object.entries(all).flatMap(([name, c]) =>
		c.type === "draft" ? [] : [[name, c] as [string, CustomCommand]],
	);
}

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
		features: commandsOf(setting.read(stored, guildId)).length
			? ["custom_commands"]
			: [],
	}),
};
