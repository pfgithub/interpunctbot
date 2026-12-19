// `lists list`: anyone can see the server's custom commands. They're added, changed and
// deleted in /savedreplies (panel.ts); the text commands that did that before say so
// (removed.ts).

import { callOf, code, command, reply, typedCommand } from "../../framework";
import { loadCustomCommands } from "./storage";
import { allCommands } from "./texts";
import { savedRepliesCommand } from "./panel";

const listsList = command({
	name: "lists list",
	text: { aliases: ["list lists", "command list"] },
	slash: false,
	docs: {
		path: "/help/customcommands/quotes/list",
		description: (t) => t.customCommands.list.description,
		extendedDescription: (t) => t.customCommands.list.extendedDescription,
		examples: (t) => t.customCommands.list.examples,
	},
	args: {},
	requires: { guild: true },
	async run(ctx) {
		const prefix = await ctx.guild.settings.loadPrefix();
		return reply(
			allCommands(
				ctx.t,
				await loadCustomCommands(ctx.guild.id),
				(name) => code(typedCommand(prefix, name)),
				await callOf(ctx, savedRepliesCommand),
			),
		);
	},
});

export const commands = [listsList];
