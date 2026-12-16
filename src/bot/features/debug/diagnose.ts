// /diagnose: the server's id, what inter·punct lacks in this channel, and pointers to help
// with the features it has set up.

import {
	command,
	joinText,
	layout,
	reply,
	textBlock,
	type Text,
} from "../../framework";
import { channelCheck } from "./channel-check";

export const diagnose = command({
	name: "diagnose",
	text: false,
	docs: {
		path: "/help/diagnose",
		description: (t) => t.debug.diagnose.description,
		extendedDescription: (t) => t.debug.diagnose.extendedDescription,
		examples: [],
	},
	args: {},
	requires: { guild: true },
	async run(ctx) {
		const guildId = ctx.guild.id; // requires.guild
		const shard = ctx.guilds.shardOf(guildId);
		const t = ctx.t.debug.diagnose;
		const parts: Text[] = [t.heading(guildId, shard)];
		const missing = channelCheck(ctx);
		if (missing) parts.push(t.thisChannel(missing));
		// each feature set up here says where to get help with it
		parts.push(...(await ctx.features.diagnostics()));
		parts.push(t.support);
		return reply(layout([textBlock(joinText(parts, "\n\n"))]));
	},
});
