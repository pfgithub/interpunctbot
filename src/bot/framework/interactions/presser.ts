// Who an interaction is from and where, and the guild its handler runs in.

import * as d from "discord-api-types/v10";
import { runsOutsideBotGuilds } from "../command";
import { shownName } from "../../../lib/shown-name";
import type { Target } from "./target";

/** Who pressed or typed, and where. */
export type Presser = {
	guildId: string | undefined;
	userId: string;
	userName: string | undefined;
	/** the name the server shows: nickname, else display name, else username */
	displayName: string | undefined;
	channelId: string | undefined;
};

export function presserOf(i: d.APIInteraction): Presser {
	const userId = i.member?.user.id ?? i.user?.id;
	// Discord sends `member` in a guild and `user` elsewhere: without either it isn't an
	// interaction to answer as someone
	if (userId === undefined) throw new Error("an interaction without a user");
	return {
		guildId: i.guild_id,
		userId,
		userName: i.member?.user.username ?? i.user?.username,
		displayName: i.member
			? shownName({
					nick: i.member.nick,
					globalName: i.member.user.global_name,
					username: i.member.user.username,
				})
			: undefined,
		channelId: interactionChannelId(i),
	};
}

/**
 * A slash command whose `install` offers it in DMs or by user install (it has no guild
 * requirements): it runs without a guild there.
 */
export function offeredOutsideBotGuilds(target: Target): boolean {
	const install =
		target.kind === "slash" ? target.command.install : undefined;
	return install !== undefined && runsOutsideBotGuilds(install);
}

/**
 * Whether the target runs outside the bot's servers (in a DM): a command offered there, or
 * a route that doesn't require a server (a button on a DM the bot sent, like a reminder's).
 */
export function runsOutsideServers(target: Target): boolean {
	return (
		offeredOutsideBotGuilds(target) ||
		(target.kind === "route" && !target.route.requires?.guild)
	);
}

/**
 * The guild the handler runs in: the interaction's, unless a user-installed command runs
 * in a server the bot isn't installed in (Discord leaves the guild install out of
 * authorizing_integration_owners there). The framework has no state or settings for such
 * a server, so the command runs as in a DM. Other targets keep the interaction's guild.
 */
export function handlerGuildId(
	i: d.APIInteraction,
	target: Target,
): string | undefined {
	if (i.guild_id === undefined || !offeredOutsideBotGuilds(target))
		return i.guild_id;
	const owners = i.authorizing_integration_owners as
		d.APIAuthorizingIntegrationOwnersMap | undefined;
	return owners?.[d.ApplicationIntegrationType.GuildInstall] === i.guild_id
		? i.guild_id
		: undefined;
}

/** The interaction's channel: `channel.id`, else the older `channel_id` (the same id). */
function interactionChannelId(i: d.APIInteraction): string | undefined {
	// eslint-disable-next-line @typescript-eslint/no-deprecated -- the fallback for a payload without `channel`
	return i.channel?.id ?? i.channel_id;
}
