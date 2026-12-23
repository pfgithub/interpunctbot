// /diagnose: what inter·punct lacks in this channel, a card for each feature set up on the
// server that says where to get help with it, with its Open button, and the server's ID to
// give the support server. Private on slash (it lists the bot's missing permissions); it
// has no text form.

import {
	ACCENT,
	areaButtonFor,
	command,
	container,
	itemCard,
	layout,
	reply,
	textBlock,
	type Block,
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
		const missing = channelCheck(ctx);
		// each feature set up here says where to get help with it
		const parts = await ctx.features.diagnostics();
		const blocks: Block<never>[] = [
			textBlock(t.heading),
			...(missing
				? [
						container({ accent: ACCENT.warning }, [
							textBlock(t.thisChannel(missing)),
						]),
					]
				: []),
			...parts.map((p) => {
				const open = areaButtonFor(ctx, p.area);
				return itemCard<never>({
					text: p.text,
					...(open ? { accessory: open } : {}),
				});
			}),
			textBlock(t.support),
			textBlock(t.server(guildId, shard)),
		];
		return reply(layout(blocks), { visibility: "private" });
	},
});
