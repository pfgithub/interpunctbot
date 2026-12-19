// Saving a custom command from a form: the panel's Add and Edit (a saved reply, a quote
// list, a panel's command) and the menu's Save as a saved reply share these checks. What
// was typed is never thrown away: an answer that can't be a command is kept as a draft
// (storage.ts), which the panel shows with what's wrong and never runs.

import { isPrototypeKey, ownGet } from "../../../lib/safekeys";
import {
	code,
	MAX_CONTENT,
	readBox,
	type Catalog,
	type Ctx,
	type Text,
} from "../../framework";
import { pasteIdOf } from "./quote-lists";
import {
	draftKey,
	updateCustomCommands,
	type CustomCommand,
	type CustomCommands,
	type Draft,
} from "./storage";

/** Why what was typed can't be a command (yet). */
export type Problem =
	| "exists"
	| "reserved"
	| "built in"
	| "no name"
	| "too long"
	| "not a paste link"
	| { problem: Text };

/**
 * What a save did: `missing`, the command or draft an empty answer deletes is gone;
 * `empty`, a new command's answer is empty; `kept`, what was typed is a draft for this
 * reason.
 */
export type Saved =
	"saved" | "removed" | "missing" | "empty" | { kept: Problem };

/** A saved reply's name as typed in a form: stored in lower case, without spaces at its ends. */
export const replyName = (typed: string): string => typed.trim().toLowerCase();

/** A form's answer: the kind of command, its name and its value (Draft's `value`), as typed. */
export type Typed = Pick<Draft, "of" | "name" | "value">;

/** The command a form's answer is; undefined when it's empty (an edit then deletes). */
function commandOf(
	t: Catalog,
	typed: Typed,
): CustomCommand | Problem | undefined {
	switch (typed.of) {
		case "reply": {
			const box = readBox(t, typed.value);
			if ("problem" in box) return { problem: box.problem };
			const { text, design } = box;
			if (!text) return undefined;
			if (!design && text.length > MAX_CONTENT) return "too long";
			return { type: "reply", text, ...(design ? { design } : {}) };
		}
		case "quotes": {
			const link = typed.value.trim();
			if (!link) return undefined;
			const pasteId = pasteIdOf(link);
			return pasteId ? { type: "quotes", pasteId } : "not a paste link";
		}
		case "panel":
			// a panel's command is deleted with an empty name
			return typed.name.trim()
				? { type: "panel", panelName: typed.value }
				: undefined;
	}
}

const isProblem = (c: CustomCommand | Problem): c is Problem =>
	typeof c === "string" || "problem" in c;

/** Why `name` (lower case) can't be a command's name; `target`: the command it changes. */
function nameProblem(
	ctx: Ctx,
	all: CustomCommands,
	name: string,
	target: string | undefined,
): Problem | undefined {
	if (!name) return "no name";
	if (name === target) return undefined;
	if (ownGet(all, name) !== undefined) return "exists";
	if (isPrototypeKey(name)) return "reserved";
	if (ctx.docs.commandPath(name) !== undefined) return "built in";
	return undefined;
}

/** The command a draft changes, if it's still there. */
function targetOf(all: CustomCommands, was: string | undefined) {
	const c = was === undefined ? undefined : ownGet(all, was);
	return c && c.type !== "draft" ? was : undefined;
}

/** Why a draft isn't a command, as things are now; undefined if nothing is wrong any more. */
export function draftProblem(
	ctx: Ctx,
	all: CustomCommands,
	draft: Draft,
): Problem | undefined {
	const c = commandOf(ctx.t, draft);
	if (c && isProblem(c)) return c;
	return nameProblem(
		ctx,
		all,
		replyName(draft.name),
		targetOf(all, draft.was),
	);
}

/**
 * Stores a form's answer: as the command it names (lower case) when nothing is wrong with
 * it, else as a draft. `was` is the command it changes, for an edit: a new name renames it,
 * and an empty answer deletes it; `draft`, the draft's key when it's a draft's form (its
 * `was` then is the draft's, and the draft goes once its answer is a command).
 */
export async function saveTyped(
	ctx: Ctx,
	guildId: string,
	{ was, draft, ...typed }: Typed & { was?: string; draft?: string },
): Promise<Saved> {
	const cmdname = replyName(typed.name);
	return await updateCustomCommands(guildId, (all): Saved => {
		const d = draft === undefined ? undefined : ownGet(all, draft);
		const kept = d?.type === "draft" ? draft : undefined;
		const target = targetOf(all, d?.type === "draft" ? d.was : was);
		const command = commandOf(ctx.t, typed);
		if (!command) {
			if (kept !== undefined) delete all[kept];
			else if (target !== undefined) delete all[target];
			else
				return was !== undefined || draft !== undefined
					? "missing"
					: "empty";
			return "removed";
		}
		const keep = (problem: Problem): Saved => {
			all[kept ?? draftKey(all)] = {
				type: "draft",
				...typed,
				...(target !== undefined ? { was: target } : {}),
			};
			return { kept: problem };
		};
		if (isProblem(command)) return keep(command);
		const bad = nameProblem(ctx, all, cmdname, target);
		if (bad) return keep(bad);
		if (kept !== undefined) delete all[kept];
		if (target !== undefined && target !== cmdname) delete all[target];
		all[cmdname] = command;
		return "saved";
	});
}

/** Why what was typed isn't a command, in a sentence. `editWith`: /savedreplies as the reader types it. */
export function problemText(
	t: Catalog,
	problem: Problem,
	name: string,
	editWith: Text,
): Text {
	const n = code(replyName(name));
	const why = t.customCommands.whyNot;
	if (typeof problem === "object") return problem.problem;
	switch (problem) {
		case "exists":
			return why.exists(n, editWith);
		case "reserved":
			return why.reserved(n);
		case "built in":
			return why.builtIn(n);
		case "no name":
			return why.noName;
		case "not a paste link":
			return why.notAPasteLink;
		case "too long":
			return why.tooLong(MAX_CONTENT);
	}
}

/**
 * What a save that didn't make a command says; undefined when it did (or deleted one).
 * `editWith`: /savedreplies as the reader types it.
 */
export function whyNot(
	t: Catalog,
	outcome: Saved,
	name: string,
	editWith: Text,
): Text | undefined {
	if (typeof outcome === "object")
		return t.customCommands.whyNot.kept(
			problemText(t, outcome.kept, name, editWith),
			editWith,
		);
	switch (outcome) {
		case "saved":
		case "removed":
			return undefined;
		case "missing":
			return t.customCommands.whyNot.missing;
		case "empty":
			return t.customCommands.whyNot.noName;
	}
}
