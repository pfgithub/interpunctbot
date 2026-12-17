// How a reply names a command (plans/ux-style.md rule 13): the slash mention on every
// surface, text commands included; the text form with the server's prefix only while the
// mention can't be made (no slash form, or no id for it yet).

import { ownGet } from "../../lib/safekeys";
import type { Command } from "./command";
import type { Ctx } from "./context";
import { joinText, slashMention, raw, Text, treeText } from "./markup";
import { joinPlain, Plain, plainOf } from "./i18n";
import { piece } from "./text-tree";
import { knownSlashMention } from "./slash-mentions";
import { markdownOf } from "./markup";

/** User text in code style: backticks inside it can't end the code span. */
export function code(text: string): Text {
	const fence = text.includes("`") ? "``" : "`";
	const pad = text.startsWith("`") || text.endsWith("`") ? " " : "";
	// eslint-disable-next-line local/no-unlocalized-text -- the text as it is, in a code span
	return raw(fence + pad + text.replace(/\n/g, " ") + pad + fence);
}

/**
 * `parts` with spaces between them in code style (code), with the catalog texts among them
 * kept as its parts, for the string review.
 */
function typedCode(parts: readonly (string | Plain)[]): Text {
	const shown = code(parts.map(plainOf).join(" "));
	if (!parts.some((p) => p instanceof Plain)) return shown;
	const typed = joinPlain(parts, " ");
	const [open = "", close = ""] = markdownOf(shown).split(plainOf(typed));
	// when code() changed the text (a backtick, a line break), the whole is the parts' text
	return treeText({
		k: "rendered",
		node: piece([open, close], [typed.node]),
		s: markdownOf(shown),
	});
}

/** User text in code style (code), as markdown. */
export function inlineCode(text: string): string {
	return markdownOf(code(text));
}

/** The server's text command prefix; none outside a server (in DMs). */
export async function loadCommandPrefix(
	ctx: Pick<Ctx, "guild">,
): Promise<string> {
	return ctx.guild ? await ctx.guild.settings.loadPrefix() : "";
}

/** The prefix as it goes before a command: one ending in a letter or digit needs a space. */
function beforeCommand(prefix: string): string {
	return /[\p{L}\p{N}]$/u.test(prefix) ? prefix + " " : prefix;
}

/**
 * Text as a member types it to run a text command: the prefix, with a space after one that
 * ends in a word, then `words` (`pls help`, `!help`). For a command the framework knows,
 * nameCommand (callOf) names it as rule 13 has it; this is for what has no Command: a
 * custom command's name, an old name, a sample.
 */
export function typedCommand(prefix: string, words: string): string {
	return beforeCommand(prefix) + words;
}

/**
 * A command named as plans/ux-style.md rule 13 has it, on every surface: its slash
 * mention, then `options` as `name:value`; while this process doesn't know the slash
 * command's id, the text form with the server's prefix and `values` in order (`text` is
 * its words; undefined for a command with no text form, which gets its slash form in code
 * style instead). `prefix` overrides the server's, for a reply that names one of its own.
 */
export async function nameCommand(
	ctx: Pick<Ctx, "guild">,
	forms: CommandForms & {
		/** catalog texts among them stay in the result's tree, for the string review */
		readonly values?: readonly (string | Plain)[];
		readonly options?: readonly (readonly [string, string])[];
		readonly prefix?: string;
	},
): Promise<Text> {
	const { values = [], options = [] } = forms;
	const mention =
		forms.slash === undefined ? undefined : knownSlashMention(forms.slash);
	if (
		forms.slash === undefined ||
		(mention === undefined && forms.text !== undefined)
	) {
		const prefix = forms.prefix ?? (await loadCommandPrefix(ctx));
		return typedCode([beforeCommand(prefix) + forms.text, ...values]);
	}
	const name =
		mention === undefined ? slashMention(forms.slash) : new Text(mention);
	if (!options.length) return name;
	return joinText(
		[name, code(options.map(([n, v]) => `${n}:${v}`).join(" "))],
		" ",
	);
}

/** A command's forms by their words: a slash form, a text form, or both. */
export type CommandForms =
	| { readonly slash: string; readonly text?: string }
	| { readonly slash?: undefined; readonly text: string };

/** The forms of a framework command (as nameCommand takes them). */
function formsOf(cmd: Command): CommandForms {
	return cmd.slashPath
		? { slash: cmd.slashPath.join(" "), text: cmd.textNames[0] }
		: { text: cmd.textNames[0] ?? cmd.name };
}

/** Argument values by the command's argument names; the text form takes them in order. */
export type CallArgs = { readonly [name: string]: string | undefined };

/** The values of `args`, in the order of the command's arguments. */
function inOrder(cmd: Command, args: CallArgs): [string, string][] {
	for (const name of Object.keys(args))
		if (!Object.hasOwn(cmd.args, name))
			throw new Error(`${cmd.name} has no argument ${name}`);
	return Object.keys(cmd.args).flatMap((name) => {
		const value = ownGet(args, name);
		return value === undefined ? [] : [[name, value] as [string, string]];
	});
}

/**
 * A call to `cmd` with `args`, named as plans/ux-style.md rule 13 has it: the slash mention
 * then its options as `name:value`, else the text form with the server's prefix. Messages
 * that tell someone what to type next use this, so a renamed command or argument changes
 * them too.
 */
export async function callOf(
	ctx: Ctx,
	cmd: Command,
	args: CallArgs = {},
): Promise<Text> {
	const values = inOrder(cmd, args);
	return await nameCommand(ctx, {
		...formsOf(cmd),
		values: values.map(([, v]) => v),
		// an argument only the text form has isn't an option
		options: values.filter(([n]) => !ownGet(cmd.args, n)?.textOnly),
	});
}
