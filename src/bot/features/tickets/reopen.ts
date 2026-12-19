// Reopen, on the notice a closed ticket gets (close.ts): until the channel is deleted, anyone
// in the ticket can bring it back. The channel loses its closing- name and its topic is
// marked written (so the autoclose for unwritten tickets leaves it; the one for quiet tickets
// starts its time again), and its pending delete is canceled (so closing it again counts its
// time from then). The notice says who reopened it, and so does the logs
// channel.

import {
	container,
	fail,
	layout,
	mention,
	route,
	textBlock,
	update,
} from "../../framework";
import { isClosingName, reopenedName, topicOwner, withMark } from "./channel";
import { logNotice, whoseTicket } from "./logs";
import { loadTicketConfig } from "./storage";
import { deleteKey, REOPEN_ID } from "./close";
import { restartAutoclose } from "./autoclose";

export const reopenButton = route({
	prefix: REOPEN_ID,
	requires: { guild: true },
	parse: () => ({}),
	async handle(ctx) {
		const channel = await ctx.discord.fetchChannel(ctx.channelId);
		const name = channel?.name ?? "";
		if (!channel || !isClosingName(name))
			return fail(ctx.t.tickets.reopen.openAlready);
		// the channel's name, the logs and the notice are the server's
		const t = ctx.guildT;
		const by = mention({ user: ctx.user.id, ping: false });
		await ctx.discord.editChannel(
			ctx.channelId,
			{
				name: reopenedName(name),
				topic: withMark(channel.topic ?? "", "written"),
			},
			t.framework.format.auditReason(t.tickets.audit.reopened, {
				id: ctx.user.id,
				name: ctx.user.displayName ?? ctx.user.name,
			}),
		);
		await ctx.cancelScheduled(deleteKey(ctx.channelId));
		const config = await loadTicketConfig(ctx.guild.id);
		// a quiet ticket closes again after the autoclose's time
		const owner = topicOwner(channel.topic ?? "");
		if (config.autocloseInactive && config.autoclose && owner)
			await restartAutoclose(
				ctx,
				ctx.channelId,
				owner,
				config.autoclose,
				ctx.now(),
			);
		await logNotice(
			ctx,
			config,
			t.tickets.logs.reopened(whoseTicket(t, owner), by),
		);
		return update(
			layout([
				container({}, [textBlock(t.tickets.reopen.reopenedBy(by))]),
			]),
		);
	},
});
