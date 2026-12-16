// Reopen, on the notice a closed ticket gets (close.ts): until the channel is deleted, anyone
// in the ticket can bring it back. The channel loses its closing- name and its topic is
// marked written (so the autoclose leaves it), and its pending delete is canceled (so closing
// it again counts its time from then). The notice says who reopened it, and so does the logs
// channel.

import {
	container,
	fail,
	layout,
	raw,
	route,
	textBlock,
	update,
} from "../../framework";
import { isClosingName, reopenedName, topicOwner, withMark } from "./channel";
import { logNotice, whoseTicket } from "./logs";
import { loadTicketConfig } from "./storage";
import { deleteKey, REOPEN_ID } from "./close";
import { auditReason } from "../../../lib/text";

export const reopenButton = route({
	prefix: REOPEN_ID,
	requires: { guild: true },
	parse: () => ({}),
	async handle(ctx) {
		const channel = await ctx.discord.fetchChannel(ctx.channelId);
		const name = channel?.name ?? "";
		if (!channel || !isClosingName(name))
			return fail("This ticket is open already.");
		await ctx.discord.editChannel(
			ctx.channelId,
			{
				name: reopenedName(name),
				topic: withMark(channel.topic ?? "", "written"),
			},
			auditReason("Ticket reopened", {
				id: ctx.user.id,
				name: ctx.user.displayName ?? ctx.user.name,
			}),
		);
		await ctx.cancelScheduled(deleteKey(ctx.channelId));
		await logNotice(
			ctx,
			await loadTicketConfig(ctx.guild.id),
			`🔓 ${whoseTicket(topicOwner(channel.topic ?? ""))} was reopened by <@${ctx.user.id}>.`,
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
