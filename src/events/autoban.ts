import * as d from "discord-api-types/v10";
import { core, guildState } from "../bot/connection";
import { autobanWords } from "../bot/features/autoban/storage";
import type Database from "../Database";

/**
 * Autoban (`ip!autoban`): bans a member who joined with one of the server's words in
 * their name. Nothing happens if the bot can't ban them (it doesn't outrank them or lacks
 * Ban Members).
 */
export async function autobanOnJoin(
	member: d.GatewayGuildMemberAddDispatchData,
	db: Database,
	guildId: string,
	userId: string,
	name: string,
): Promise<void> {
	const nameParts = (await autobanWords(guildId, db)).filter((screen) =>
		name.toLowerCase().includes(screen.toLowerCase()),
	);
	if (nameParts.length === 0) return;
	// the bot may ban them: it outranks them and has Ban Members
	const botRoles = guildState.botRoles(guildId);
	const botId = guildState.botUserId;
	const botPerms =
		botRoles && botId
			? guildState.guildPermissions(guildId, botId, botRoles)
			: undefined;
	const bannable =
		guildState.botOutranks(guildId, userId, member.roles) === true &&
		botPerms !== undefined &&
		(botPerms & d.PermissionFlagsBits.BanMembers) !== 0n;
	if (!bannable) return;
	await core.rest.put(d.Routes.guildBan(guildId, userId), {
		body: {},
		reason: `Name contains dissallowed words: ${nameParts.join(`, `)}`,
	});
}
