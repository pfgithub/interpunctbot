import * as Discord from "discord.js";
import { Routes } from "discord.js";
import * as d from "discord-api-types/v10";
import client, { guildState } from "../../bot";
import { safe } from "../../messages";
import type Database from "../Database";

/** Name screening (`ip!autoban`): bans a member who joined with a screened word in their name. */
export async function autobanOnJoin(
	member: d.GatewayGuildMemberAddDispatchData,
	db: Database,
	guildId: string,
	userId: string,
	name: string,
): Promise<void> {
	const nameParts = (await db.getAutoban()).filter((screen) =>
		name.toLowerCase().includes(screen.toLowerCase()),
	);
	if (nameParts.length > 0) {
		// if any part of name contiains screen. Bannable (discord.js's member.bannable): the
		// bot outranks them and has Ban Members, from our own guild state
		const botRoles = guildState.botRoles(guildId);
		const botPerms =
			botRoles && client.user
				? guildState.guildPermissions(guildId, client.user.id, botRoles)
				: undefined;
		const bannable =
			guildState.botOutranks(guildId, userId, member.roles) === true &&
			botPerms !== undefined &&
			(botPerms & Discord.PermissionFlagsBits.BanMembers) !== 0n;
		if (bannable) {
			await client.rest.put(Routes.guildBan(guildId, userId), {
				body: {},
				reason: `Name contains dissallowed words: ${nameParts.join(`, `)}`,
			});
		} else {
			await db.addError(
				safe`Unable to ban user named ${name}, possibly because interpunct bot does not have permission to ban members.`,
				"name screening",
			);
		}
	}
}
