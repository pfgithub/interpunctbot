// Autoban on join: a member who joins with one of the server's words in their name is
// banned, if the bot can.

import { hasPermissions } from "../../../lib/permissions";
import type * as d from "discord-api-types/v10";
import { PermissionFlagsBits as P } from "discord-api-types/v10";
import type { BackgroundCtx, GuildLookup } from "../../framework";
import { loadAutobanWords } from "./storage";
import { shownName } from "../../../lib/shown-name";
import type { GuildId, RoleId, UserId } from "../../../lib/snowflake";

/** Whether the bot has Ban Members on the server (undefined: it can't tell). */
export function botCanBan(
	guilds: GuildLookup,
	guildId: GuildId,
): boolean | undefined {
	return hasPermissions(guilds.botGuildPermissions(guildId), P.BanMembers);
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
	// the gateway's payload: its ids enter here
	const userId = member.user.id as UserId;
	const roles = member.roles as RoleId[];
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
		ctx.guilds.botOutranks(guildId, userId, roles) === true &&
		botCanBan(ctx.guilds, guildId) === true;
	if (!bannable) return;
	await ctx.discord.ban(
		guildId,
		userId,
		`Name contains disallowed words: ${found.join(", ")}`,
	);
}
