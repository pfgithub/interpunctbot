// Small helpers the ticket commands share.

import type { GuildCtx } from "../../framework";

/**
 * The bot's permissions in a channel of the ctx's guild: none in another guild's channel,
 * undefined if guild state doesn't know it (Discord decides then).
 */
export function botPermissionsIn(
	ctx: GuildCtx,
	channelId: string,
): bigint | undefined {
	const guildId = ctx.guild.id;
	const botId = ctx.guilds.botUserId;
	const roles = ctx.guilds.botRoles(guildId);
	if (botId === undefined || roles === undefined) return undefined;
	return ctx.guilds.permissionsFor(guildId, channelId, botId, roles);
}
