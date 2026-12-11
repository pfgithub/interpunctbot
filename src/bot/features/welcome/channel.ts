// The check welcome, goodbye and pinbottom make on the channel they'll post in.

import { ChannelType, PermissionFlagsBits as P } from "discord-api-types/v10";
import {
	fail,
	raw,
	type ChannelArg,
	type Ctx,
	type Response,
} from "../../framework";

/** Why the bot can't post in `channel` later, or undefined if it can. */
export function cannotSendIn(
	ctx: Ctx,
	channel: ChannelArg,
): Response | undefined {
	if (channel.type !== (ChannelType.GuildText as number))
		return fail(
			raw(
				`Cannot send messages in a ${channel.type} channel. Please select a text channel.`,
			),
		);
	const perms = ctx.guilds.botPermissionsFor(channel.id);
	if (perms !== undefined && (perms & P.SendMessages) === 0n)
		return fail(
			raw(
				`I do not have permissions to send messages in <#${channel.id}>.`,
			),
		);
	return undefined;
}
