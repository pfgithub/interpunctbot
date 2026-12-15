import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { everyoneRole, type GuildId, type RoleId } from "../../lib/snowflake";
import type { GuildLookup } from "./context";
import { escapeNoPings } from "./message";

/** A role in a message: `@name` if it's mentionable or the bot may mention everyone, else `<@&id>`. */
export function roleDisplay(
	guilds: GuildLookup,
	guildId: GuildId,
	roleId: RoleId,
): string {
	const role = guilds.role(guildId, roleId);
	if (!role) return "";
	const botPerms = guilds.botGuildPermissions(guildId);
	const canMentionEveryone =
		botPerms !== undefined &&
		(botPerms & P.MentionEveryone) === P.MentionEveryone;
	// @everyone's name has its @ already (its id is the server's)
	const name =
		role.id === everyoneRole(guildId) ? role.name : "@" + role.name;
	return role.mentionable || canMentionEveryone
		? escapeNoPings(name)
		: `<@&${role.id}>`;
}
