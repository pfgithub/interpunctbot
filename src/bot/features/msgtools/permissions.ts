// The user's permissions in a linked message's channel, for the message tools' checks.

import type { Ctx, FetchedMessage } from "../../framework";

/**
 * The user's permissions in `m`'s channel; none if it isn't a channel of this server
 * (permissionsFor gives nothing for another server's channel).
 */
export function permissionsIn(ctx: Ctx, m: FetchedMessage): bigint {
	const guildId = ctx.guild?.id;
	if (guildId === undefined) return 0n;
	return (
		ctx.guilds.permissionsFor(
			guildId,
			m.channelId,
			ctx.user.id,
			ctx.user.roles,
		) ?? 0n
	);
}
