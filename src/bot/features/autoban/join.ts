// Autoban on join: a member who joins with one of the server's words in their name is
// banned, if the bot can.

import type * as d from "discord-api-types/v10";
import { PermissionFlagsBits as P } from "discord-api-types/v10";
import type { BackgroundCtx, GuildLookup } from "../../framework";
import { loadAutobanWords } from "./storage";
import { shownName } from "../../../lib/shown-name";

/** Whether the bot has Ban Members on the server (undefined: it can't tell). */
export function botCanBan(
	guilds: GuildLookup,
	guildId: string,
): boolean | undefined {
	const roles = guilds.botRoles(guildId);
	const botId = guilds.botUserId;
	const perms =
		roles && botId
			? guilds.guildPermissions(guildId, botId, roles)
			: undefined;
	return perms === undefined ? undefined : (perms & P.BanMembers) !== 0n;
}

/**
 * The member-add hook: bans a member who joined with one of the server's words in their
 * name. Nothing happens if the bot can't ban them (it doesn't outrank them or lacks Ban
 * Members).
 */
export async function autobanOnJoin(
	member: d.GatewayGuildMemberAddDispatchData,
	ctx: BackgroundCtx,
): Promise<void> {
	const guildId = ctx.guild.id;
	const userId = member.user.id;
	// Discord's display name: nickname, else global name, else username
	const name = shownName({
		nick: member.nick,
		globalName: member.user.global_name,
		username: member.user.username,
	});
	const found = (await loadAutobanWords(guildId)).filter((word) =>
		name.toLowerCase().includes(word.toLowerCase()),
	);
	if (found.length === 0) return;
	const bannable =
		ctx.guilds.botOutranks(guildId, userId, member.roles) === true &&
		botCanBan(ctx.guilds, guildId) === true;
	if (!bannable) return;
	await ctx.discord.ban(
		guildId,
		userId,
		`Name contains disallowed words: ${found.join(", ")}`,
	);
}
