// Docs for commands: each command as the docs registry describes it (DocsCommand: its help
// page, website entry and slash form), and the answers built from docs pages. The text is
// docs markup (src/docs/markup/).

import type { Command } from "./command";
import type { ArgError } from "./args";
import type { Ctx, DocsLookup } from "./context";
import { raw } from "./message";
import { loadCommandPrefix, typedCommand } from "./naming";
import { ownGet } from "../../lib/safekeys";
import { fail, type Response } from "./response";
import {
	docsUrl,
	type DocsArg,
	type CommandPage,
	type DocsCommand,
} from "../../docs/registry";
import { requirementsInWords } from "./requires";

/** The command's help page; undefined if it has none. */
export function docsPath(cmd: Command): string | undefined {
	if (!("examples" in cmd.docs)) return undefined;
	return cmd.docs.path ?? "/help/" + cmd.name.replace(/ /g, "/");
}

/** The command as the docs describe it: its names, arguments and help page. */
export function docsCommand(cmd: Command): DocsCommand {
	return {
		name: cmd.name,
		textNames: cmd.textNames,
		slashPath: cmd.slashPath,
		args: Object.entries(cmd.args).map(([key, a]): DocsArg => ({
			key,
			description: a.description,
			required: a.option().required !== false,
			textOnly: a.textOnly === true,
			takesRest: a.takesRest === true,
		})),
		page: commandPage(cmd),
	};
}

/**
 * The command's usage line in docs markup: its name, then each argument's placeholder,
 * as its docs' `args` say (command.ts ArgDocs).
 */
function usageOf(cmd: Command): string {
	const parts = [cmd.name];
	const argDocs = "args" in cmd.docs ? cmd.docs.args : undefined;
	for (const [key, a] of Object.entries(cmd.args)) {
		const given = argDocs && ownGet(argDocs, key);
		const spec =
			typeof given === "string" ? { label: given } : (given ?? {});
		if ("hidden" in spec && spec.hidden) continue;
		const label = spec.label ?? key.replace(/_/g, " ");
		const optional = spec.optional ?? a.option().required === false;
		for (const l of typeof label === "string" ? [label] : label)
			parts.push(optional ? `{Optional|${l}}` : `{Required|${l}}`);
	}
	return parts.join(" ");
}

/** The command's help page: its docs as written, its usage line and what it needs; undefined if it has none. */
export function commandPage(cmd: Command): CommandPage | undefined {
	const path = docsPath(cmd);
	if (path === undefined || !("examples" in cmd.docs)) return undefined;
	// the docs page describes the text command, if there is one
	const req = cmd.textNames.length ? cmd.textRequires : cmd.requires;
	return {
		path,
		docs: cmd.docs,
		usage: usageOf(cmd),
		perms: {
			fun: req.fun,
			textOnly: req.textOnly,
			needs: requirementsInWords(req),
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
	opts: { slash: boolean; prefix: string },
): string {
	const path = docsPath(cmd);
	const what =
		(error?.details ? error.details + "\n" : "") +
		whatWentWrong(error, docs, opts);
	if (path === undefined) return what;
	const cmdPage = docs.page(path);
	const usage = cmdPage?.usage;
	if (!cmdPage || usage === undefined)
		throw new Error(cmd.name + ": no docs page with a usage at " + path);
	const example =
		opts.slash || !("examples" in cmd.docs)
			? undefined
			: cmd.docs.examples[0];
	const lines = [what, "Usage: " + docs.toDiscord(usage, opts)];
	// an example is DG markup ({Atmention|member}); in a code span, as plain text
	if (example !== undefined) {
		const plain = docs.toPlain(example, (c) =>
			typedCommand(opts.prefix, c),
		);
		lines.push("For example: `" + typedCommand(opts.prefix, plain) + "`");
	}
	if (!cmdPage.hidden) lines.push(`[Help: ${cmd.name}](<${docsUrl(path)}>)`);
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
		raw((await render("description")) + "\n\n> More Info: " + link),
	);
}

/**
 * A command page's usage line as the error answer, with a link
 * to the page, for a command that finds its arguments incomplete itself.
 */
export async function docsUsage(ctx: Ctx, path: string): Promise<Response> {
	const { render, link } = pageFor(ctx, path);
	return fail(raw("Usage: " + (await render("usage")) + " (" + link + ")"));
}

/**
 * What's wrong with the arguments, in a sentence: the error page's overview (without its
 * "More info" link: the help link follows), else the error's own words.
 */
function whatWentWrong(
	error: ArgError | undefined,
	docs: DocsLookup,
	opts: { slash: boolean; prefix: string },
): string {
	if (!error) return "There's more after the last option than I can use.";
	const page = error.page === undefined ? undefined : docs.page(error.page);
	if (page) return docs.toDiscord(page.overview ?? page.description, opts);
	return error.reason ?? sentence(error.message);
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

/**
 * The help entry of a debug or owner command: its path and one line, with no examples,
 * hidden from the website and the help menu.
 */
export const hiddenDocs = (path: string, description: string) => ({
	path,
	description,
	examples: [],
	hidden: true as const,
});
