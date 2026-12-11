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
