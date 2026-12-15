import * as d from "discord-api-types/v10";
import type { BackgroundCtx } from "../../framework";
import { loadAutobanWords } from "./storage";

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
	const name = member.nick ?? member.user.global_name ?? member.user.username;
	const nameParts = (await loadAutobanWords(guildId)).filter((screen) =>
		name.toLowerCase().includes(screen.toLowerCase()),
	);
	if (nameParts.length === 0) return;
	// the bot may ban them: it outranks them and has Ban Members
	const botRoles = ctx.guilds.botRoles(guildId);
	const botId = ctx.guilds.botUserId;
	const botPerms =
		botRoles && botId
			? ctx.guilds.guildPermissions(guildId, botId, botRoles)
			: undefined;
	const bannable =
		ctx.guilds.botOutranks(guildId, userId, member.roles) === true &&
		botPerms !== undefined &&
		(botPerms & d.PermissionFlagsBits.BanMembers) !== 0n;
	if (!bannable) return;
	await ctx.discord.ban(
		guildId,
		userId,
		`Name contains dissallowed words: ${nameParts.join(`, `)}`,
	);
}
