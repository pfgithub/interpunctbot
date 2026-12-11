// Docs for framework commands: the same help page, website entry and slash description the
// old router makes from its HelpData (NewRouter.ts addHelpDocsPage, globalCommandHelp), so
// help, the website and slashforms don't change when a command is ported. The text is DG
// markup until Phase 5 replaces it.

import type { Command } from "./command";
import type { ArgError } from "./args";
import type { Ctx, DocsLookup } from "./context";
import { raw } from "./message";
import { fail, type Response } from "./response";

/** The command's help page; undefined if it has none. */
export function docsPath(cmd: Command): string | undefined {
	if ("page" in cmd.docs) return undefined;
	return cmd.docs.path ?? "/help/" + cmd.name.replace(/ /g, "/");
}

/** NewRouter.ts HelpData: what the old router's docs page and the website are made from. */
type HelpData = {
	usage: string;
	description: string;
	extendedDescription?: string;
	examples: ({ in: string; out: string } | { custom: string })[];
	perms: {
		fun?: boolean;
		raw_message?: boolean;
		runner: (
			| "manage_channels"
			| "manage_bot"
			| "manage_emoji"
			| "manage_messages_thischannel"
			| "ban_members"
			| "dm_only"
			| "bot_owner"
		)[];
		bot: readonly (
			| "manage_channels"
			| "manage_emoji"
			| "manage_messages"
			| "ban_members"
		)[];
	};
};

/** The old router's HelpData for this command (its docs page lists the permissions). */
export function helpData(cmd: Command): HelpData {
	if ("page" in cmd.docs) throw new Error(cmd.name + " has no help page");
	// the docs page describes the text command, if there is one
	const req = cmd.textNames.length ? cmd.textRequires : cmd.requires;
	const runner: HelpData["perms"]["runner"] = [];
	for (const p of req.runner ?? []) {
		// HelpData has no guild-wide Manage Messages; nothing shows these permissions
		if (p === "manage_messages") continue;
		runner.push(
			p === "manage_messages_here" ? "manage_messages_thischannel" : p,
		);
	}
	const bot = req.bot ?? [];
	return {
		usage: cmd.docs.usage,
		description: cmd.docs.description,
		extendedDescription: cmd.docs.extendedDescription,
		examples: cmd.docs.examples,
		perms: {
			fun: req.fun,
			raw_message: req.textOnly,
			runner,
			bot: "perms" in bot ? bot.perms : bot,
		},
	};
}

/**
 * The reply to arguments that didn't parse, as argumentparser.ts words it: the usage, what
 * went wrong (the error page's summary) and links. `error` undefined: extra arguments.
 */
export function usageErrorText(
	cmd: Command,
	error: ArgError | undefined,
	docs: DocsLookup,
	opts: { slash: boolean; prefix: string },
): string {
	const path = docsPath(cmd);
	const cmdPage = path === undefined ? undefined : docs.page(path);
	if (path === undefined || !cmdPage)
		throw new Error(cmd.name + ": no docs page " + path);
	const errorPath = error?.page ?? path;
	const errorPage = docs.page(errorPath);
	return (
		(error?.details ? error.details + "\n" : "") +
		"Usage: " +
		docs.toDiscord(cmdPage.usage, opts) +
		"\n" +
		(errorPage ? docs.toDiscord(errorPage.description, opts) : errorPath) +
		"\n> Command Help: <https://interpunct.info" +
		path +
		">" +
		(errorPage
			? "\n> Error Details: <https://interpunct.info" + errorPath + ">"
			: "")
	);
}

/**
 * Info.docs(path, "error"): an error answer that is a docs page's summary (an /errors/…
 * page, written as the reply), with a link to the page.
 */
export async function docsError(ctx: Ctx, path: string): Promise<Response> {
	const page = ctx.docs.page(path);
	if (!page) throw new Error("no docs page " + path);
	return fail(
		raw(
			(await pageText(ctx, page.description)) +
				"\n\n> More Info: <https://interpunct.info" +
				path.replace(/ /g, "-") +
				">",
		),
	);
}

/**
 * Info.docs(path, "usage"): an error answer that is a command page's usage line, with a
 * link to the page (randomword's text form given a word).
 */
export async function docsUsage(ctx: Ctx, path: string): Promise<Response> {
	const page = ctx.docs.page(path);
	if (!page) throw new Error("no docs page " + path);
	return fail(
		raw(
			"Usage: " +
				(await pageText(ctx, page.usage)) +
				" (<https://interpunct.info" +
				path.replace(/ /g, "-") +
				">)",
		),
	);
}

async function pageText(ctx: Ctx, dg: string): Promise<string> {
	const prefix = ctx.guild ? await ctx.guild.settings.getPrefix() : "";
	return ctx.docs.toDiscord(dg, { slash: ctx.surface !== "text", prefix });
}
