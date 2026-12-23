// Whether the bot can ban on a server: the panel warns when it can't, and the join hook
// says so instead of trying.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { hasPermissions } from "../../../lib/permissions";
import type { GuildLookup } from "../../framework";
import type { GuildId } from "../../../lib/snowflake";

/** Whether the bot has Ban Members on the server (undefined: it can't tell). */
export function botCanBan(
	guilds: GuildLookup,
	guildId: GuildId,
): boolean | undefined {
	return hasPermissions(guilds.botGuildPermissions(guildId), P.BanMembers);
}
