// Docs for commands: the help page, website entry and slash description, made from the
// command's docs as HelpData (src/docs/registry.ts addHelpDocsPage, globalCommandHelp).
// The text is DG markup until Phase 5 replaces it.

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

/** src/docs/registry.ts HelpData: what a command's docs page and website entry are made from. */
type HelpData = {
	usage: string;
	description: string;
	extendedDescription?: string;
	examples: ({ in: string; out: string } | { custom: string })[];
	hidden?: boolean;
	noExamples?: string;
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

/** The HelpData for this command (its docs page lists the permissions). */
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
 * The reply to arguments that didn't parse: the usage, what went wrong (the error page's
 * summary) and links (none to a hidden command page, which isn't on the website).
 * `error` undefined: extra arguments.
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
		(cmdPage.hidden
			? ""
			: "\n> Command Help: <https://interpunct.info" + path + ">") +
		(errorPage && !errorPage.hidden
			? "\n> Error Details: <https://interpunct.info" + errorPath + ">"
			: "")
	);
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
		link: "<https://interpunct.info" + path.replace(/ /g, "-") + ">",
	};
}
