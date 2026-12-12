// Saving a text custom command (a "saved reply") from a form: the panel's Add and Edit and
// the menu's Save as a saved reply share these checks with `command add`.

import { isPrototypeKey, ownGet } from "../../../lib/safekeys";
import type { Ctx } from "../../framework";
import { updateCustomCommands } from "./storage";

export type Saved =
	| "saved"
	| "removed"
	| "exists"
	| "reserved"
	| "built in"
	| "no name"
	| "missing";

/**
 * Stores `text` as the command `name` (lower case); `was` is the name it had, for an
 * edit: a new name renames it, empty text removes it.
 */
export async function saveReply(
	ctx: Ctx,
	guildId: string,
	{ was, name, text }: { was?: string; name: string; text: string },
): Promise<Saved> {
	const cmdname = name.trim().toLowerCase();
	const body = text.trim();
	return await updateCustomCommands(guildId, (lists): Saved => {
		if (was !== undefined && ownGet(lists, was) === undefined)
			return "missing";
		if (was !== undefined && !body) {
			delete lists[was];
			return "removed";
		}
		if (!cmdname) return "no name";
		if (cmdname !== was) {
			if (ownGet(lists, cmdname) !== undefined) return "exists";
			if (isPrototypeKey(cmdname)) return "reserved";
			if (ctx.docs.commandPath(cmdname) !== undefined) return "built in";
		}
		if (was !== undefined && was !== cmdname) delete lists[was];
		lists[cmdname] = { type: "command", text: body };
		return "saved";
	});
}

/** Why a save didn't happen, in a sentence; undefined when it did. */
export function whyNot(outcome: Saved, name: string): string | undefined {
	const n = "`" + name.trim().toLowerCase().replace(/`/g, "") + "`";
	switch (outcome) {
		case "saved":
		case "removed":
			return undefined;
		case "exists":
			return `There's already a command named ${n}: choose another name, or edit that one with \`/command\`.`;
		case "reserved":
			return `${n} can't be a command's name. Choose another.`;
		case "built in":
			return `${n} is one of my own commands. Choose another name.`;
		case "no name":
			return "Give the reply a name: members type it after the prefix.";
		case "missing":
			return "That reply was removed meanwhile.";
	}
}
