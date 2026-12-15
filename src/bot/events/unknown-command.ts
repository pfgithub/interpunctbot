// A text command that is neither a command nor a custom command (the customCommands
// feature answers those first): a help page by its words, or the unknown-command reply.
// src/bot/dispatcher.ts asks these after every feature's text fallback.

import { DEFAULT_PREFIX } from "../../db/guild-row";
import { loadUnknownCommandsAudience } from "../features/settings/storage";
import {
	denial,
	md,
	none,
	raw,
	renderDocs,
	reply,
	slashMention,
	type TextFallback,
} from "../framework";
import { beforeCommand, code, loadCommandPrefix } from "../framework/naming";
import { docsUrl } from "../framework";
import { countEvent } from "../../observability/command-usage";

/** `ip!help purge` without the `help`: the page at /help/<words> or /<words>. */
const docsPage: TextFallback = {
	usageName: "docs_page",
	async run(ctx, cmd) {
		const words = "/" + cmd.trim().split(" ").join("/");
		const path = [`/help${words}`, words].find(
			(p) => ctx.docs.body(p) !== undefined,
		);
		const markup = path === undefined ? undefined : ctx.docs.body(path);
		if (path === undefined || markup === undefined) return undefined;
		// a text fallback: the page in text command syntax
		const body = await renderDocs(ctx, markup);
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
		if (!shown || /^[^a-zA-Z]/.exec(cmd)) {
			countEvent("unknown_command", "not_replied", guildId);
			return none;
		}
		countEvent("unknown_command", "replied", guildId);
		const prefix = await loadCommandPrefix(ctx);
		const before = beforeCommand(prefix);
		return reply(
			md`I don't know the command ${code(before + (cmd.split(/\s/)[0] ?? cmd))}. To see the commands, use ${code(before + "help")}.`,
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
		const prefix = ctx.guild
			? await ctx.guild.settings.loadPrefix()
			: DEFAULT_PREFIX;
		return reply(
			md`My prefix for text commands here is ${code(prefix)}. To see what I can do, use ${slashMention("help")} or ${code(beforeCommand(prefix) + "help")}.`,
		);
	},
};

export const unknownCommandFallbacks: readonly TextFallback[] = [
	docsPage,
	unknownCommand,
];
