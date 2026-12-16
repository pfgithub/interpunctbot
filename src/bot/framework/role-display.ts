// How a message names a role. Apart from roles.ts, which imports the command docs: args.ts
// and requires.ts use this, and the command docs import requires.ts.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { everyoneRole, type GuildId, type RoleId } from "../../lib/snowflake";
import type { GuildLookup } from "./context";
import { escapeNoPings } from "./markup";

/**
 * A role in a message: `@name` if it's mentionable or the bot may mention everyone, else
 * `<@&id>`, which is also what a role the bot doesn't know shows (Discord names it, or
 * shows it as a deleted role; the message's allowed mentions keep it from pinging).
 */
export function roleDisplay(
	guilds: GuildLookup,
	guildId: GuildId,
	roleId: RoleId,
): string {
	const role = guilds.role(guildId, roleId);
	if (!role) return `<@&${roleId}>`;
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
