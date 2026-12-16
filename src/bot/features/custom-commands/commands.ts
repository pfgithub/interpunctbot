// `lists list`: anyone can see the server's custom commands. They're added, changed and
// deleted in /command (panel.ts); the text commands that did that before say so
// (removed.ts).

import {
	callMarkdown,
	command,
	inlineCode,
	raw,
	reply,
	typedCommand,
} from "../../framework";
import { loadCustomCommands } from "./storage";
import { listTexts } from "./texts";
import { savedRepliesCommand } from "./panel";

const listsList = command({
	name: "lists list",
	text: { aliases: ["list lists", "command list"] },
	slash: false,
	docs: {
		path: "/help/customcommands/quotes/list",
		description:
			"Show the server's custom commands: saved replies and quote lists.",
		extendedDescription:
			"Anyone can use it. They're added and changed in {Command|command}.",
		examples: ["lists list"],
	},
	args: {},
	requires: { guild: true },
	async run(ctx) {
		const prefix = await ctx.guild.settings.loadPrefix();
		return reply(
			raw(
				listTexts.allCommands(
					await loadCustomCommands(ctx.guild.id),
					(name) => inlineCode(typedCommand(prefix, name)),
					await callMarkdown(ctx, savedRepliesCommand),
				),
			),
		);
	},
});

export const commands = [listsList];
