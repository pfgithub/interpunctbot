// Saving a custom command from a form: the panel's Add and Edit (a saved reply, a quote
// list, a panel's command) and the menu's Save as a saved reply share these checks.

import { isPrototypeKey, ownGet } from "../../../lib/safekeys";
import { inlineCode, MAX_CONTENT, readBox, type Ctx } from "../../framework";
import { updateCustomCommands, type CustomCommand } from "./storage";

export type Saved =
	| "saved"
	| "removed"
	| "exists"
	| "reserved"
	| "built in"
	| "no name"
	| "missing"
	| "too long"
	| "not a paste link"
	| { problem: string };

/** A saved reply's name as typed in a form: stored in lower case, without spaces at its ends. */
export const replyName = (typed: string): string => typed.trim().toLowerCase();

/**
 * Stores `typed` (text, or a design code from the website) as the command `name` (lower
 * case); `was` is the name it had, for an edit: a new name renames it, empty text removes it.
 */
export async function saveReply(
	ctx: Ctx,
	guildId: string,
	{ was, name, typed }: { was?: string; name: string; typed: string },
): Promise<Saved> {
	const box = readBox(ctx.t, typed);
	if ("problem" in box) return { problem: box.problem.markdown };
	const { text: body, design } = box;
	if (!design && body.length > MAX_CONTENT) return "too long";
	return await saveCommand(ctx, guildId, {
		was,
		name,
		command: body
			? { type: "reply", text: body, ...(design ? { design } : {}) }
			: undefined,
	});
}

/**
 * Stores `command` as `name` (lower case), with the checks every custom command's name
 * gets; `was` is the name it had, for an edit: a new name renames it, and no command removes
 * it. A new command needs one.
 */
export async function saveCommand(
	ctx: Ctx,
	guildId: string,
	{
		was,
		name,
		command,
	}: { was?: string; name: string; command: CustomCommand | undefined },
): Promise<Saved> {
	const cmdname = replyName(name);
	return await updateCustomCommands(guildId, (lists): Saved => {
		if (was !== undefined && ownGet(lists, was) === undefined)
			return "missing";
		if (!command) {
			if (was !== undefined) delete lists[was];
			return was !== undefined ? "removed" : "no name";
		}
		if (!cmdname) return "no name";
		if (cmdname !== was) {
			if (ownGet(lists, cmdname) !== undefined) return "exists";
			if (isPrototypeKey(cmdname)) return "reserved";
			if (ctx.docs.commandPath(cmdname) !== undefined) return "built in";
		}
		if (was !== undefined && was !== cmdname) delete lists[was];
		lists[cmdname] = command;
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
	const n = inlineCode(replyName(name));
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
			return "Give it a name: members type it after the prefix.";
		case "missing":
			return "That one was removed meanwhile.";
		case "not a paste link":
			return "Give the paste's link on pastebin.com, like https://pastebin.com/NFuKYjUN.";
		case "too long":
			return `A reply's text can have at most ${MAX_CONTENT} characters. For a longer one, make it a design on the website.`;
	}
}
