// /diagnose: the server's id and pointers to help with the features it has set up.

import { command, layout, raw, reply, textBlock } from "../../framework";

export const diagnose = command({
	name: "diagnose",
	text: false,
	docs: {
		path: "/help/diagnose",
		description:
			"Show this server's ID and where to get help with inter·punct's setup.",
		extendedDescription:
			"Anyone can use it, and everyone in the channel sees the reply. If the server has autodelete rules or tickets, the reply also says where to get help with them. Give the server ID when you ask for help on the support server. There is no text form.",
		examples: [],
	},
	args: {},
	requires: { guild: true },
	async run(ctx) {
		const guildId = ctx.guild.id; // requires.guild
		const shard = ctx.guilds.shardOf(guildId);
		const parts = [
			"## Diagnostics\nServer ID: `" +
				guildId +
				"`" +
				(shard === undefined ? "" : ` (shard id ${shard})`),
		];
		// each feature set up here says where to get help with it
		for (const part of await ctx.features.diagnostics())
			parts.push(part.markdown);
		parts.push(
			"### Support server\nIf you need help with the bot, ask on the support server: <https://interpunct.info/support>",
		);
		return reply(layout([textBlock(raw(parts.join("\n\n")))]));
	},
});
