// Reopen, on the notice a closed ticket gets (close.ts): until the channel is deleted, anyone
// in the ticket can bring it back. The channel loses its closing- name and its topic's ×
// (it counts as written in, so the autoclose leaves it), and the pending delete then
// deletes nothing (ticketDelete checks the name). The notice says who reopened it.

import {
	container,
	fail,
	layout,
	raw,
	route,
	textBlock,
	update,
} from "../../framework";
import { REOPEN } from "./close";

export const reopenButton = route({
	prefix: REOPEN,
	requires: { guild: true },
	parse: () => ({}),
	async handle(ctx) {
		const channel = await ctx.discord.fetchChannel(ctx.channelId);
		const name = channel?.name ?? "";
		if (!channel || !name.startsWith("closing-"))
			return fail("This ticket is open already.");
		await ctx.discord.editChannel(
			ctx.channelId,
			{
				name: name.slice("closing-".length),
				topic: (channel.topic ?? "").replace(/^×/, "+"),
			},
			"Ticket reopened by <@" + ctx.user.id + ">",
		);
		return update(
			layout([
				container({}, [
					textBlock(raw(`🔓 Reopened by <@${ctx.user.id}>.`)),
				]),
			]),
		);
	},
});
