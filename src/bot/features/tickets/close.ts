// Closing a ticket: the channel is renamed closing-…, its topic marked ×, the closer named
// in it, the old logs channel told, the creator DMed (`ticket dmonclose`), and the channel
// deleted after the delete time (`ticket deletetime`, 1 minute by default).
//
// A ticket's state is its channel: the name (ticket-<creator id>, closing-…) and the
// topic's first character (~ nobody wrote yet, + the creator wrote, × closing), with the
// creator mentioned in the topic.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { durationFormat } from "../../../durationFormat";
import { log } from "../../../log";
import { pingUsers } from "../../../mentions";
import { countEvent } from "../../../usage";
import { md, message, raw, type BackgroundCtx } from "../../framework";
import { logNotice } from "./logs";
import { storedText } from "./messages";
import { ticketConfig } from "./storage";

export type TicketCtx = Pick<
	BackgroundCtx,
	"guild" | "guilds" | "discord" | "schedule" | "isScheduled" | "now"
>;

export const DEFAULT_DELETE_TIME = 60 * 1000;

/** The ticket's creator, from its topic ("ERNOID" if there's none). */
export function topicOwner(topic: string | undefined): string {
	return /<@!?([0-9]+?)>/.exec(topic ?? "")?.[1] ?? "ERNOID";
}

// tickets this process is closing, and those it has deleted (a reaction can come in late)
const closing = new Set<string>();
const deleted = new Set<string>();

/**
 * Closes the ticket in `channelId` as `closer` (`roles`: theirs, for the creator check).
 * `inactivity`: closed by the autoclose, in the creator's name.
 */
export async function closeTicket(
	ctx: TicketCtx,
	channelId: string,
	closer: { id: string; roles: readonly string[] },
	inactivity = false,
): Promise<void> {
	try {
		await close(ctx, channelId, closer, inactivity);
	} catch (e) {
		await ctx.discord
			.send(
				channelId,
				message(raw(":x: There was an error closing the ticket.")),
			)
			.catch(() => {});
		throw e;
	} finally {
		closing.delete(channelId);
	}
}

async function close(
	ctx: TicketCtx,
	channelId: string,
	closer: { id: string; roles: readonly string[] },
	inactivity: boolean,
): Promise<void> {
	const config = await ticketConfig(ctx.guild.id);
	const channel = await ctx.discord.fetchChannel(channelId);
	if (!channel) return;
	const topic = channel.topic ?? "";
	if (
		config.main.creator_cannot_close &&
		topic.includes(closer.id) &&
		topic.startsWith("+")
	) {
		const perms = ctx.guilds.guildPermissions(
			ctx.guild.id,
			closer.id,
			closer.roles,
		);
		if (!(perms !== undefined && perms & P.ManageChannels)) {
			await ctx.discord.send(
				channelId,
				message(
					raw(
						"You cannot close your own ticket after sending messages in it.",
					),
				),
			);
			return;
		}
	}
	if (deleted.has(channelId) || closing.has(channelId)) return;
	closing.add(channelId);

	await ctx.discord.editChannel(
		channelId,
		{
			name: "closing-" + (channel.name ?? ""),
			topic: topic.replace("~", "×").replace("+", "×"),
		},
		"Ticket closed by <@" + closer.id + ">",
	);
	const forInactivity = inactivity ? " for inactivity" : "";
	const deleteTime = config.main.deletetime || DEFAULT_DELETE_TIME;
	await ctx.discord.send(
		channelId,
		message(
			raw(
				`Ticket closed by <@${closer.id}>${forInactivity}. This channel will be deleted in ${durationFormat(deleteTime)}.`,
			),
		),
	);
	const owner = topicOwner(topic);
	await logNotice(
		ctx,
		config,
		owner,
		`Closed by <@${closer.id}>${forInactivity}`,
		"red",
	);
	if (config.main.dm_on_close ?? false) {
		const invitation = config.main.invitation?.channel;
		const where = invitation
			? `<#${invitation}>`
			: md`${ctx.guilds.guildName(ctx.guild.id) ?? "the server"}`
					.markdown;
		await ctx.discord
			.dm(
				owner,
				message(
					storedText(
						`Your ticket in ${where} was closed by <@${closer.id}>.`,
						pingUsers(closer.id),
					),
				),
			)
			.catch((e: unknown) =>
				log.debug("ticket: could not DM the creator", { err: e }),
			);
	}

	await new Promise((r) => setTimeout(r, deleteTime));
	deleted.add(channelId);
	try {
		await ctx.discord.deleteChannel(channelId);
	} catch (e) {
		log.warn("ticket: could not delete the channel", { err: e });
		await ctx.discord.send(
			channelId,
			message(
				raw(
					":x: There was an error deleting this channel. Maybe I don't have permissions?",
				),
			),
		);
		return;
	}
	countEvent("ticket", "closed", ctx.guild.id);
}
