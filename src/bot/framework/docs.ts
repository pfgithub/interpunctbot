// Docs for commands: each command as the docs registry describes it (DocsCommand: its help
// page, website entry and slash form), and the answers built from docs pages. The text is
// docs markup (src/docs/markup/).

import type { Command } from "./command";
import type { ArgError } from "./args";
import type { Ctx, DocsLookup } from "./context";
import { raw } from "./message";
import { beforeCommand } from "./naming";
import { ownGet } from "../../lib/safekeys";
import { fail, type Response } from "./response";
import {
	docsURL,
	type DocsArg,
	type DocsCommand,
	type HelpData,
	type DocsRunnerPermission,
} from "../../docs/registry";

/** The command's help page; undefined if it has none. */
export function docsPath(cmd: Command): string | undefined {
	if ("page" in cmd.docs) return undefined;
	return cmd.docs.path ?? "/help/" + cmd.name.replace(/ /g, "/");
}

/** The command as the docs describe it: its names, arguments and help page. */
export function docsCommand(cmd: Command): DocsCommand {
	const path = docsPath(cmd);
	return {
		name: cmd.name,
		textNames: cmd.textNames,
		slashPath: cmd.slashPath,
		args: Object.entries(cmd.args).map(([key, a]): DocsArg => ({
			key,
			description: a.description,
			required: a.option().required !== false,
			textOnly: a.textOnly === true,
			takesRest: a.kind === "words",
		})),
		page: path === undefined ? undefined : { path, help: helpData(cmd) },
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

/** The HelpData for this command (its docs page lists the permissions). */
export function helpData(cmd: Command): HelpData {
	if ("page" in cmd.docs) throw new Error(cmd.name + " has no help page");
	// the docs page describes the text command, if there is one
	const req = cmd.textNames.length ? cmd.textRequires : cmd.requires;
	const runner: DocsRunnerPermission[] = [];
	for (const p of req.runner ?? []) {
		// HelpData has no guild-wide Manage Messages; nothing shows these permissions
		if (p === "manage_messages") continue;
		runner.push(
			p === "manage_messages_here" ? "manage_messages_thischannel" : p,
		);
	}
	const bot = req.bot ?? [];
	return {
		usage: usageOf(cmd),
		description: cmd.docs.description,
		extendedDescription: cmd.docs.extendedDescription,
		examples: cmd.docs.examples,
		...(cmd.docs.hidden && { hidden: true }),
		...(cmd.docs.noExamples !== undefined && {
			noExamples: cmd.docs.noExamples,
		}),
		perms: {
			fun: req.fun,
			raw_message: req.textOnly,
			runner,
			bot: "perms" in bot ? bot.perms : bot,
		},
	};
}

/**
 * The reply to arguments that didn't parse (plans/ux-style.md E4, E7): what went wrong (the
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
	const errorPage =
		error?.page !== undefined ? docs.page(error.page) : undefined;
	const what =
		(error?.details ? error.details + "\n" : "") +
		(errorPage
			? // the summary without its "More info" link: the help link follows (E7)
				docs.toDiscord(
					errorPage.description.split("\n\nMore info:")[0]!,
					opts,
				)
			: error?.reason !== undefined
				? error.reason
				: error
					? sentence(error.message)
					: "There's more after the last option than I can use.");
	if (path === undefined) return what;
	const cmdPage = docs.page(path);
	if (!cmdPage) throw new Error(cmd.name + ": no docs page " + path);
	const example =
		opts.slash || !("examples" in cmd.docs)
			? undefined
			: cmd.docs.examples.find((e) => "in" in e);
	return (
		what +
		"\nUsage: " +
		docs.toDiscord(cmdPage.usage, opts) +
		(example && "in" in example
			? // an example is DG markup ({Atmention|member}); in a code span, as plain text
				"\nFor example: `" +
				beforeCommand(opts.prefix) +
				docs.toPlain(
					example.in,
					(c) => beforeCommand(opts.prefix) + c,
				) +
				"`"
			: "") +
		(cmdPage.hidden
			? ""
			: `\n[Help: ${cmd.name}](<https://interpunct.info${path}>)`)
	);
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
	const { render, link } = await pageFor(ctx, path);
	return fail(raw(render("description") + "\n\n> More Info: " + link));
}

/**
 * A command page's usage line as the error answer, with a link
 * to the page, for a command that finds its arguments incomplete itself.
 */
export async function docsUsage(ctx: Ctx, path: string): Promise<Response> {
	const { render, link } = await pageFor(ctx, path);
	return fail(raw("Usage: " + render("usage") + " (" + link + ")"));
}

/** A docs page's full URL on interpunct.info. */
export { docsURL };

/**
 * Docs markup (DG) as the surface shows it: commands in the slash form on slash and
 * components, else as text commands with the server's prefix.
 */
export async function renderDocs(ctx: Ctx, dg: string): Promise<string> {
	return ctx.docs.toDiscord(dg, {
		slash: ctx.surface !== "text",
		prefix: ctx.guild ? await ctx.guild.settings.getPrefix() : "",
	});
}

async function pageFor(ctx: Ctx, path: string) {
	const page = ctx.docs.page(path);
	if (!page) throw new Error("no docs page " + path);
	const prefix = ctx.guild ? await ctx.guild.settings.getPrefix() : "";
	return {
		render: (part: "usage" | "description") =>
			ctx.docs.toDiscord(page[part], {
				slash: ctx.surface !== "text",
				prefix,
			}),
		link: "<" + docsURL(path) + ">",
	};
}
