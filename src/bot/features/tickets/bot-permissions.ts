// What the bot may do in a channel of the server, from guild state.

import { hasPermissions } from "../../../lib/permissions";
import type { GuildCtx } from "../../framework";
import type { ChannelId } from "../../../lib/snowflake";

/**
 * The bot's permissions in a channel of the ctx's guild: none in another guild's channel,
 * undefined if guild state doesn't know it (Discord decides then).
 */
function botPermissionsIn(
	ctx: GuildCtx,
	channelId: ChannelId,
): bigint | undefined {
	const guildId = ctx.guild.id;
	const botId = ctx.guilds.botUserId;
	const roles = ctx.guilds.botRoles(guildId);
	if (botId === undefined || roles === undefined) return undefined;
	return ctx.guilds.permissionsFor(guildId, channelId, botId, roles);
}

/** Whether guild state says the bot lacks one of `needed` in the channel. */
export function botLacks(
	ctx: GuildCtx,
	channelId: ChannelId,
	needed: bigint,
): boolean {
	const perms = botPermissionsIn(ctx, channelId);
	return hasPermissions(perms, needed) === false;
}
