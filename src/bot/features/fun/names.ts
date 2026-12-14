import { log } from "../../../observability/log";
import type { Ctx } from "../../framework";

/**
 * The name the server shows for someone: their nickname, display name or username; ""
 * if Discord can't say (the award is then padded as for an empty name).
 */
export async function displayName(
	ctx: Ctx,
	guildId: string,
	userId: string,
): Promise<string> {
	try {
		const member = await ctx.discord.member(guildId, userId);
		if (member)
			return (
				member.nick ?? member.user.globalName ?? member.user.username
			);
		return (await ctx.discord.user(userId))?.username ?? "";
	} catch (e) {
		// only the padding depends on it: a Discord outage doesn't stop the award
		log.warn("award: could not fetch the name", { err: e });
		return "";
	}
}
