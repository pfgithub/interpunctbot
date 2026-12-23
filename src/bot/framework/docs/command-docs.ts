// Docs for commands: each command as the docs registry describes it (DocsCommand: its help
// page, website entry and slash form), and the answers built from docs pages. The text is
// docs text: Discord markdown with helper calls (src/bot/framework/docs/helpers.ts).

import type { Command } from "../command";
import { ArgError } from "../args/core";
import type { Ctx, DocsLookup } from "../context";
import { Text } from "../markup";
import { localize, type Catalog } from "../i18n";
import { loadCommandPrefix, typedCommand } from "../naming";
import { ownGet } from "../../../lib/safekeys";
import { fail, type Response } from "../response";
import { button, type Button } from "../message";
import { MAX_CUSTOM_ID } from "../limits";
import {
	docsUrl,
	type DocsArg,
	type CommandPage,
	type DocsCommand,
} from "./registry";
import { requirementsInWords } from "../requires";
import { Plain, plainOf } from "../i18n";
import { docsCall, docsSeq, docsTextOf, type DocsText } from "./text";
import type { TextNode } from "../text-tree";

/** The command's help page; undefined if it has none. */
export function docsPath(cmd: Command): string | undefined {
	if (!("examples" in cmd.docs)) return undefined;
	return cmd.docs.path ?? "/help/" + cmd.name.replace(/ /g, "/");
}

/** The command as the docs describe it in `t`'s locale: its names, arguments and help page. */
export function docsCommand(cmd: Command, t: Catalog): DocsCommand {
	return {
		name: cmd.name,
		textNames: cmd.textNames,
		slashPath: cmd.slashPath,
		args: Object.entries(cmd.args).map(([key, a]): DocsArg => ({
			key,
			...(a.description !== undefined && {
				description: docsTextOf(localize(a.description, t)),
			}),
			required: !a.optional,
			textOnly: a.textOnly === true,
			takesRest: a.takesRest === true,
			kind: a.kind,
			...(a.keyword !== undefined && { keyword: a.keyword }),
		})),
		page: commandPage(cmd, t),
	};
}

/** An argument's placeholder words in the usage line ("message count"); the first of several. */
function argLabel(cmd: Command, key: string, t: Catalog): Plain | string {
	const argDocs = "args" in cmd.docs ? cmd.docs.args : undefined;
	const given = argDocs && ownGet(argDocs, key);
	const spec =
		typeof given === "string" ||
		typeof given === "function" ||
		given instanceof Plain
			? { label: given }
			: (given ?? {});
	const label = localize(spec.label ?? key.replace(/_/g, " "), t);
	return typeof label === "string" || label instanceof Plain
		? label
		: (label[0] ?? key);
}

/**
 * The error for a required argument the text command's message stops before: it says
 * which is missing, then what it takes (`error`'s page, as a wrong value would hear).
 */
export function missingArgument(
	cmd: Command,
	key: string,
	error: ArgError,
): ArgError {
	const missing = (t: Catalog) =>
		t.framework.args.missing(argLabel(cmd, key, t));
	return error.page === undefined
		? new ArgError({ message: missing })
		: new ArgError({ page: error.page, details: missing });
}

/**
 * The command's usage line: its name, then each argument's placeholder, as its docs'
 * `args` say (command.ts ArgDocs).
 */
function usageOf(cmd: Command, t: Catalog): DocsText {
	const parts: (string | TextNode)[] = [cmd.name];
	const argDocs = "args" in cmd.docs ? cmd.docs.args : undefined;
	for (const [key, a] of Object.entries(cmd.args)) {
		const given = argDocs && ownGet(argDocs, key);
		const spec =
			typeof given === "string" ||
			typeof given === "function" ||
			given instanceof Plain
				? { label: given }
				: (given ?? {});
		if ("hidden" in spec && spec.hidden) continue;
		const label = localize(spec.label ?? key.replace(/_/g, " "), t);
		const optional = spec.optional ?? a.optional === true;
		const labels =
			typeof label === "string" || label instanceof Plain
				? [label]
				: label;
		for (const l of labels)
			parts.push(
				" ",
				docsCall(optional ? "Optional" : "Required", docsTextOf(l)),
			);
	}
	return docsSeq(...parts);
}

/** The command's help page: its docs as written, its usage line and what it needs; undefined if it has none. */
export function commandPage(cmd: Command, t: Catalog): CommandPage | undefined {
	const path = docsPath(cmd);
	if (path === undefined || !("examples" in cmd.docs)) return undefined;
	// the docs page describes the text command, if there is one
	const req = cmd.textNames.length ? cmd.textRequires : cmd.requires;
	const d = cmd.docs;
	return {
		path,
		docs: {
			description: docsTextOf(localize(d.description, t)),
			...(d.extendedDescription !== undefined && {
				extendedDescription: docsTextOf(
					localize(d.extendedDescription, t),
				),
			}),
			examples: localize(d.examples, t).map(docsTextOf),
			...(d.hidden && { hidden: true }),
			...(d.noExamples !== undefined && { noExamples: d.noExamples }),
		},
		usage: usageOf(cmd, t),
		perms: {
			fun: req.fun,
			textOnly: req.textOnly,
			needs: requirementsInWords(req, t).map(docsTextOf),
		},
	};
}

/**
 * The reply to arguments that didn't parse (plans/ux-style.md rule 11): what went wrong (the
 * error's details, then on the same line its page's summary), then on text commands the
 * usage and an example in small print, and the command's Help button, which opens its page
 * privately (none for a hidden page, which isn't on the website). Slash commands get no
 * usage: Discord's form shows it. `error` undefined: extra arguments. A command without a
 * help page gives only the reason.
 */
export function usageErrorText(
	cmd: Command,
	error: ArgError | undefined,
	docs: DocsLookup,
	t: Catalog,
	opts: { slash: boolean; prefix: string },
): { text: Text; buttons: Button<never>[] } {
	const path = docsPath(cmd);
	const details = error?.details && localize(error.details, t);
	const what = docsSeq(
		...(details ? [docsTextOf(details), " "] : []),
		whatWentWrong(error, docs, t),
	);
	if (path === undefined)
		return { text: new Text(docs.toDiscord(what, opts)), buttons: [] };
	const cmdPage = docs.page(path);
	const usage = cmdPage?.usage;
	if (!cmdPage || usage === undefined)
		throw new Error(cmd.name + ": no docs page with a usage at " + path);
	const lines: DocsText[] = [what];
	if (!opts.slash) {
		lines.push(t.framework.docs.usageSmall(new Plain(usage)).node);
		// an example has helper calls ({Mention|@member}); in a code span, as plain text
		const example =
			"examples" in cmd.docs
				? localize(cmd.docs.examples, t)[0]
				: undefined;
		if (example !== undefined) {
			const plain = docs.toPlain(docsTextOf(example), (c) =>
				typedCommand(opts.prefix, c),
			);
			lines.push(
				t.framework.docs.forExample(typedCommand(opts.prefix, plain))
					.node,
			);
		}
	}
	const help = cmdPage.hidden ? undefined : helpButton(t, path);
	if (!cmdPage.hidden && !help)
		lines.push(t.framework.docs.helpLink(cmd.name, docsUrl(path)).node);
	return {
		text: new Text(
			docs.toDiscord(
				docsSeq(...lines.flatMap((l, i) => (i ? ["\n", l] : [l]))),
				opts,
			),
		),
		buttons: help ? [help] : [],
	};
}

/** An argument error's short reason as a sentence: "no number given" → "No number given." */
function sentence(text: string): string {
	const t = text.charAt(0).toUpperCase() + text.slice(1);
	return /[.?!]$/.test(t) ? t : t + ".";
}

/**
 * An error answer from a docs page (an /errors/… page, written as the reply): what went
 * wrong and how to fix it (the page's overview, without its "More info"), then one small
 * link to the page.
 */
export async function docsError(ctx: Ctx, path: string): Promise<Response> {
	const page = pageOf(ctx, path);
	return fail(
		await renderDocs(
			ctx,
			docsSeq(
				page.overview ?? page.description,
				"\n",
				ctx.t.framework.docs.moreInfoLink(docsUrl(path)).node,
			),
		),
	);
}

/**
 * A command page's usage line as the error answer, with its Help button, for a command
 * that finds its arguments incomplete itself.
 */
export async function docsUsage(ctx: Ctx, path: string): Promise<Response> {
	const page = pageOf(ctx, path);
	if (page.usage === undefined) throw new Error(`${path}: no usage`);
	return fail(
		await renderDocs(
			ctx,
			ctx.t.framework.docs.usage(new Plain(page.usage)).node,
		),
		[page.hidden ? undefined : helpButton(ctx.t, path)],
	);
}

/**
 * What's wrong with the arguments, in a sentence: the error page's overview (without its
 * "More info" link: the help link follows), else the error's own words.
 */
function whatWentWrong(
	error: ArgError | undefined,
	docs: DocsLookup,
	t: Catalog,
): DocsText {
	if (!error) return docsTextOf(t.framework.docs.extraArguments);
	if ("page" in error.why) {
		const page = docs.page(error.why.page);
		if (!page) throw new Error("no docs page " + error.why.page);
		return page.overview ?? page.description;
	}
	const message = localize(error.why.message, t);
	return {
		k: "rendered",
		node: docsTextOf(message),
		s: sentence(plainOf(message)),
	};
}

/** A docs page's full URL on interpunct.info. */
export { docsUrl };

/**
 * Docs text as the surface shows it: commands in the slash form on slash and components,
 * else as text commands with the server's prefix.
 */
export async function renderDocs(ctx: Ctx, text: DocsText): Promise<Text> {
	return new Text(
		ctx.docs.toDiscord(text, {
			slash: ctx.surface !== "text",
			prefix: await loadCommandPrefix(ctx),
		}),
	);
}

function pageOf(ctx: Ctx, path: string) {
	const page = ctx.docs.page(path);
	if (!page) throw new Error("no docs page " + path);
	return page;
}

/**
 * The custom_id prefix of the button that opens a help page privately: the help feature
 * routes it (help/panel.ts).
 */
export const HELP_PAGE_PREFIX = "HELP_PAGE";

/** Room for the position prefix (`#…#`) every bot component's custom_id gets (message.ts). */
const POSITION_ROOM = 6;

/**
 * The Help button that opens the page at `path` as a private help panel; undefined if the
 * path doesn't fit in a custom_id.
 */
export function helpButton(
	t: Catalog,
	path: string,
): Button<never> | undefined {
	const customId = HELP_PAGE_PREFIX + "|" + path;
	if (customId.length + POSITION_ROOM > MAX_CUSTOM_ID || path.includes("|"))
		return undefined;
	return button({
		label: t.framework.docs.help,
		emoji: "❔",
		style: "secondary",
		customId,
	});
}
