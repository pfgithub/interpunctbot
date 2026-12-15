// Saving a text custom command (a "saved reply") from a form: the panel's Add and Edit and
// the menu's Save as a saved reply share these checks with `command add`.

import { isPrototypeKey, ownGet } from "../../../lib/safekeys";
import { readBox, type Ctx, type Design } from "../../framework";
import { updateCustomCommands } from "./storage";

export type Saved =
	| "saved"
	| "removed"
	| "exists"
	| "reserved"
	| "built in"
	| "no name"
	| "missing"
	| "too long"
	| { problem: string };

/** A message's limit for plain text. */
const MAX_TEXT = 2000;

/**
 * Stores `typed` (text, or a design code from the website) as the command `name` (lower
 * case); `was` is the name it had, for an edit: a new name renames it, empty text removes it.
 */
export async function saveReply(
	ctx: Ctx,
	guildId: string,
	{ was, name, typed }: { was?: string; name: string; typed: string },
): Promise<Saved> {
	const cmdname = name.trim().toLowerCase();
	const box = readBox(typed);
	if ("problem" in box) return box;
	const body = box.text;
	const design: Design | undefined = box.design;
	if (!design && body.length > MAX_TEXT) return "too long";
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
		lists[cmdname] = {
			type: "command",
			text: body,
			...(design ? { design } : {}),
		};
		return "saved";
	});
}

/**
 * Why a save didn't happen, in a sentence; undefined when it did. `editWith`: the saved
 * replies' command as the reader types it (callOf).
 */
export function whyNot(
	outcome: Saved,
	name: string,
	editWith: string,
): string | undefined {
	const n = "`" + name.trim().toLowerCase().replace(/`/g, "") + "`";
	if (typeof outcome === "object") return outcome.problem;
	switch (outcome) {
		case "saved":
		case "removed":
			return undefined;
		case "exists":
			return `There's already a command named ${n}: choose another name, or edit that one with ${editWith}.`;
		case "reserved":
			return `${n} can't be a command's name. Choose another.`;
		case "built in":
			return `${n} is one of my own commands. Choose another name.`;
		case "no name":
			return "Give the reply a name: members type it after the prefix.";
		case "missing":
			return "That reply was removed meanwhile.";
		case "too long":
			return `A reply's text can have at most ${MAX_TEXT} characters. For a longer one, make it a design on the website.`;
	}
}
