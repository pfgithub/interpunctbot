// Small helpers the ticket commands share.

import type { Ctx } from "../../framework";

/** requires.guild */
export const guildOf = (ctx: Ctx) => ctx.guild!;

/** Docs markup (DG) as the surface shows it: text commands with the server's prefix. */
export async function dg(ctx: Ctx, text: string): Promise<string> {
	return ctx.docs.toDiscord(text, {
		slash: ctx.surface !== "text",
		prefix: ctx.guild ? await ctx.guild.settings.getPrefix() : "",
	});
}

/**
 * The bot's permissions in a channel of the ctx's guild: none in another guild's channel,
 * undefined if guild state doesn't know it (Discord decides then).
 */
export function botPermissionsIn(
	ctx: Ctx,
	channelId: string,
): bigint | undefined {
	const guildId = guildOf(ctx).id;
	const botId = ctx.guilds.botUserId;
	const roles = ctx.guilds.botRoles(guildId);
	if (botId === undefined || roles === undefined) return undefined;
	return ctx.guilds.permissionsFor(guildId, channelId, botId, roles);
}
