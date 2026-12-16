// A text command that is neither a command nor a custom command (the customCommands
// feature answers those first): a help page by its words, or the unknown-command reply.
// src/bot/dispatcher.ts asks these after every feature's text fallback.

import { DEFAULT_PREFIX } from "../../../db/guild-row";
import {
	code,
	denial,
	docsUrl,
	nameCommand,
	noAnswer,
	renderDocs,
	reply,
	slashMention,
	typedCommand,
	userMarkdown,
	type Ctx,
	type TextFallback,
} from "../../framework";
import { markdownOf } from "../../framework";

/**
 * The prefix these replies show: the server's, or in DMs (where no prefix is needed) the
 * default one, which works there too.
 */
async function shownPrefix(ctx: Pick<Ctx, "guild">): Promise<string> {
	return ctx.guild ? await ctx.guild.settings.loadPrefix() : DEFAULT_PREFIX;
}

/** `ip!help purge` without the `help`: the page at /help/<words> or /<words>. */
const docsPage: TextFallback = {
	usageName: "docs_page",
	async run(ctx, cmd) {
		const words = "/" + cmd.trim().split(" ").join("/");
		const found = [`/help${words}`, words]
			.map((path) => ({ path, dg: ctx.docs.body(path) }))
			.find((p) => p.dg !== undefined);
		if (found?.dg === undefined) return undefined;
		const { path, dg } = found;
		// a text fallback: the page in text command syntax
		// the rendered page (markdown) and its address, as they are
		const page = ctx.t.help.unknown.page(
			userMarkdown(await renderDocs(ctx, dg)),
			userMarkdown(docsUrl(path)),
		);
		// at most one blank line at a time
		return reply(userMarkdown(markdownOf(page).replace(/\n\n+/g, "\n\n")));
	},
};

/**
 * "I don't know the command `ip!x`", unless the server turned it off (`set unknowncommandmessages`)
 * or the text starts with something other than a letter ($10 with another bot's `$`).
 * It ignores the server's `commandErrors` setting.
 */
const unknownCommand: TextFallback = {
	usageName: "unknown",
	async run(ctx, cmd) {
		const setting = ctx.guild
			? await ctx.guild.settings.loadUnknownCommands()
			: "always";
		const shown =
			setting === "always" ||
			(setting === "admins" &&
				!(await denial(ctx, { runner: ["manage_server"] })));
		if (!shown || /^[^a-zA-Z]/.test(cmd)) {
			ctx.count("unknown_command", "not_replied");
			return noAnswer;
		}
		ctx.count("unknown_command", "replied");
		const prefix = await shownPrefix(ctx);
		const help = await nameCommand(ctx, {
			slash: "help",
			text: "help",
			prefix,
		});
		return reply(
			ctx.t.help.unknown.command(
				code(typedCommand(prefix, cmd.split(/\s/)[0]!)),
				help,
			),
			{ tone: "error" },
		);
	},
};

/**
 * A message that is only the bot's mention: the prefix and where to start, so a member
 * who doesn't know either can find them (information: no marker).
 */
export const mentionReply: TextFallback = {
	usageName: "mention",
	async run(ctx) {
		const prefix = await shownPrefix(ctx);
		return reply(
			ctx.t.help.unknown.mention(
				code(prefix),
				slashMention("help"),
				code(typedCommand(prefix, "help")),
			),
		);
	},
};

export const unknownCommandFallbacks: readonly TextFallback[] = [
	docsPage,
	unknownCommand,
];
