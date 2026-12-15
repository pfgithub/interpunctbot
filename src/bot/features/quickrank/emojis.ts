// Loading a rank's custom emoji from Discord (guild state knows only the server's emoji
// ids), and writing one in text.

import { RESTJSONErrorCodes } from "discord-api-types/v10";
import { discordErrorCode } from "../../../lib/discord-errors";
import { logger } from "../../../observability/log";
import type { Ctx, GuildEmoji } from "../../framework";
import type { GuildId } from "../../../lib/snowflake";

const log = logger("quickrank");

/**
 * The server's emoji `id`; undefined if it was deleted since guild state saw it. Any other
 * failure is thrown.
 */
export async function loadEmoji(
	ctx: Pick<Ctx, "discord">,
	guildId: GuildId,
	id: string,
): Promise<GuildEmoji | undefined> {
	try {
		return await ctx.discord.emoji(guildId, id);
	} catch (e) {
		if (discordErrorCode(e) !== RESTJSONErrorCodes.UnknownEmoji) throw e;
		log.debug("emoji gone", { guild: guildId, emoji: id });
		return undefined;
	}
}

/** A custom emoji as Discord writes it in text: `<:name:id>`, or `<a:name:id>` if animated. */
export function emojiMarkdown(e: {
	id: string;
	name: string;
	animated?: boolean;
}): string {
	return `<${e.animated ? "a" : ""}:${e.name}:${e.id}>`;
}
