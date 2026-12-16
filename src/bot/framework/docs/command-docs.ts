// Docs for commands: each command as the docs registry describes it (DocsCommand: its help
// page, website entry and slash form), and the answers built from docs pages. The text is
// docs markup (src/bot/framework/docs/markup/).

import type { Command } from "../command";
import type { ArgError } from "../args/core";
import type { Ctx, DocsLookup } from "../context";
import { raw } from "../markup";
import { localize, type Catalog } from "../i18n";
import { loadCommandPrefix, typedCommand } from "../naming";
import { ownGet } from "../../../lib/safekeys";
import { fail, type Response } from "../response";
import {
	docsUrl,
	type DocsArg,
	type CommandPage,
	type DocsCommand,
} from "./registry";
import { requirementsInWords } from "../requires";
import { Plain, plainOf } from "../i18n";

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
			description: plainOf(localize(a.description, t)),
			required: !a.optional,
			textOnly: a.textOnly === true,
			takesRest: a.takesRest === true,
		})),
		page: commandPage(cmd, t),
	};
}

/**
 * The command's usage line in docs markup: its name, then each argument's placeholder,
 * as its docs' `args` say (command.ts ArgDocs).
 */
function usageOf(cmd: Command, t: Catalog): string {
	const parts = [cmd.name];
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
		for (const l of labels.map(plainOf))
			parts.push(optional ? `{Optional|${l}}` : `{Required|${l}}`);
	}
	return parts.join(" ");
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
			description: plainOf(localize(d.description, t)),
			...(d.extendedDescription !== undefined && {
				extendedDescription: plainOf(
					localize(d.extendedDescription, t),
				),
			}),
			examples: localize(d.examples, t).map(plainOf),
			...(d.hidden && { hidden: true }),
			...(d.noExamples !== undefined && { noExamples: d.noExamples }),
		},
		usage: usageOf(cmd, t),
		perms: {
			fun: req.fun,
			textOnly: req.textOnly,
			needs: requirementsInWords(req, t),
		},
	};
}

/**
 * The reply to arguments that didn't parse (plans/ux-style.md rule 11): what went wrong (the
 * error's details, then its page's summary), the usage, an example on text commands, and
 * one link to the command's page (none for a hidden page, which isn't on the website).
 * `error` undefined: extra arguments. A command without a help page gives only the reason.
 */
export function usageErrorText(
	cmd: Command,
	error: ArgError | undefined,
	docs: DocsLookup,
	t: Catalog,
	opts: { slash: boolean; prefix: string },
): string {
	const path = docsPath(cmd);
	const details = error?.details && localize(error.details, t);
	const what =
		(details ? plainOf(details) + "\n" : "") +
		whatWentWrong(error, docs, t, opts);
	if (path === undefined) return what;
	const cmdPage = docs.page(path);
	const usage = cmdPage?.usage;
	if (!cmdPage || usage === undefined)
		throw new Error(cmd.name + ": no docs page with a usage at " + path);
	const example =
		opts.slash || !("examples" in cmd.docs)
			? undefined
			: localize(cmd.docs.examples, t)[0];
	const lines = [
		what,
		plainOf(t.framework.docs.usage(docs.toDiscord(usage, opts))),
	];
	// an example is DG markup ({Atmention|member}); in a code span, as plain text
	if (example !== undefined) {
		const plain = docs.toPlain(plainOf(example), (c) =>
			typedCommand(opts.prefix, c),
		);
		lines.push(
			plainOf(
				t.framework.docs.forExample(typedCommand(opts.prefix, plain)),
			),
		);
	}
	if (!cmdPage.hidden)
		lines.push(plainOf(t.framework.docs.helpLink(cmd.name, docsUrl(path))));
	return lines.join("\n");
}

/** An argument error's short reason as a sentence: "no number given" → "No number given." */
function sentence(text: string): string {
	const t = text.charAt(0).toUpperCase() + text.slice(1);
	return /[.?!]$/.test(t) ? t : t + ".";
}

/**
 * An error answer that is a docs page's summary (an /errors/…
 * page, written as the reply), with a link to the page.
 */
export async function docsError(ctx: Ctx, path: string): Promise<Response> {
	const { render, link } = pageFor(ctx, path);
	return fail(
		// eslint-disable-next-line local/no-unlocalized-text -- a docs page's text (docs markup in the catalog's words) and the catalog's link line
		raw(
			(await render("description")) +
				"\n\n" +
				plainOf(ctx.t.framework.docs.moreInfoQuote(link)),
		),
	);
}

/**
 * A command page's usage line as the error answer, with a link
 * to the page, for a command that finds its arguments incomplete itself.
 */
export async function docsUsage(ctx: Ctx, path: string): Promise<Response> {
	const { render, link } = pageFor(ctx, path);
	return fail(
		// eslint-disable-next-line local/no-unlocalized-text -- the catalog's usage line, with docs text in it
		raw(
			plainOf(
				ctx.t.framework.docs.usageWithLink(await render("usage"), link),
			),
		),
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
	opts: { slash: boolean; prefix: string },
): string {
	if (!error) return plainOf(t.framework.docs.extraArguments);
	const page = error.page === undefined ? undefined : docs.page(error.page);
	if (page) return docs.toDiscord(page.overview ?? page.description, opts);
	return error.reason !== undefined
		? plainOf(localize(error.reason, t))
		: sentence(plainOf(localize(error.message, t)));
}

/** A docs page's full URL on interpunct.info. */
export { docsUrl };

/**
 * Docs markup (DG) as the surface shows it: commands in the slash form on slash and
 * components, else as text commands with the server's prefix.
 */
export async function renderDocs(ctx: Ctx, dg: string): Promise<string> {
	return ctx.docs.toDiscord(dg, {
		slash: ctx.surface !== "text",
		prefix: await loadCommandPrefix(ctx),
	});
}

function pageFor(ctx: Ctx, path: string) {
	const page = ctx.docs.page(path);
	if (!page) throw new Error("no docs page " + path);
	return {
		render: async (part: "usage" | "description") => {
			const markup = page[part];
			if (markup === undefined) throw new Error(`${path}: no ${part}`);
			return await renderDocs(ctx, markup);
		},
		link: "<" + docsUrl(path) + ">",
	};
}
