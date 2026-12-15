// A text command that is neither a command nor a custom command (the customCommands
// feature answers those first): a help page by its words, or the unknown-command reply.
// src/bot/dispatcher.ts asks these after every feature's text fallback.

import { DEFAULT_PREFIX } from "../db/guild-row";
import { loadUnknownCommandsAudience } from "./features/settings/storage";
import {
	code,
	denial,
	docsUrl,
	markup,
	nameCommand,
	noAnswer,
	raw,
	renderDocs,
	reply,
	slashMention,
	typedCommand,
	type Ctx,
	type TextFallback,
} from "./framework";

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
		const body = await renderDocs(ctx, dg);
		return reply(
			raw(
				(
					body +
					"\n\n**Full Help**: <" +
					docsUrl(path) +
					"?syntax=text>"
				).replace(/\n\n+/g, "\n\n"),
			),
		);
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
		const guildId = ctx.guild?.id;
		const setting = guildId
			? await loadUnknownCommandsAudience(guildId)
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
			markup`I don't know the command ${code(typedCommand(prefix, cmd.split(/\s/)[0]!))}. To see the commands, use ${help}.`,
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
			markup`My prefix for text commands here is ${code(prefix)}. To see what I can do, use ${slashMention("help")} or ${code(typedCommand(prefix, "help"))}.`,
		);
	},
};

export const unknownCommandFallbacks: readonly TextFallback[] = [
	docsPage,
	unknownCommand,
];
