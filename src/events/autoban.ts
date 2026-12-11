import * as Discord from "discord.js";
import { Routes } from "discord.js";
import * as d from "discord-api-types/v10";
import client, { guildState } from "../../bot";
import { autobanWords } from "../bot/features/autoban/storage";
import type Database from "../Database";

/**
 * Autoban (`ip!autoban`): bans a member who joined with one of the server's words in
 * their name. Nothing happens if the bot can't ban them (it doesn't outrank them or lacks
 * Ban Members). `db` is the instance the welcome message reads next (one row load per join).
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
	// discord.js's member.bannable, from our own guild state
	const botRoles = guildState.botRoles(guildId);
	const botPerms =
		botRoles && client.user
			? guildState.guildPermissions(guildId, client.user.id, botRoles)
			: undefined;
	const bannable =
		guildState.botOutranks(guildId, userId, member.roles) === true &&
		botPerms !== undefined &&
		(botPerms & Discord.PermissionFlagsBits.BanMembers) !== 0n;
	if (!bannable) return;
	await client.rest.put(Routes.guildBan(guildId, userId), {
		body: {},
		reason: `Name contains dissallowed words: ${nameParts.join(`, `)}`,
	});
}
