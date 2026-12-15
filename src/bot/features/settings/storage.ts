// Server settings that change how the bot answers: the prefix, who sees errors and unknown
// commands, fun. Columns of the guild's row (src/db/guild-row.ts), which the framework and
// the dispatcher read too (guildSettings).

import GuildRow, { DEFAULT_PREFIX } from "../../../db/guild-row";
import type { GuildSettings } from "../../framework/context";

/** always, admins (Manage Server), never */
export type Audience = "always" | "admins" | "never";

const AUDIENCES: readonly string[] = ["always", "admins", "never"];
/** A stored audience (default: always). */
const audience = (stored: string | undefined): Audience =>
	stored !== undefined && AUDIENCES.includes(stored)
		? (stored as Audience)
		: "always";

/** What the framework reads of a guild's settings, from one load of its row. */
export function guildSettings(guildId: string): GuildSettings {
	const row = new GuildRow(guildId);
	return {
		getPrefix: async () => (await row.get("prefix")) || DEFAULT_PREFIX,
		getManageBotRole: async () =>
			(await row.get("manage_bot_role")) || undefined,
		// unset is on; SQLite returns 0 or 1
		getFunEnabled: async () => {
			const fun = await row.get("fun_enabled");
			return fun == null || Boolean(fun);
		},
		getCommandErrors: async () => audience(await row.get("command_errors")),
	};
}

export async function getPrefix(guildId: string): Promise<string> {
	return await guildSettings(guildId).getPrefix();
}

export async function setPrefix(
	guildId: string,
	prefix: string,
): Promise<void> {
	await new GuildRow(guildId).set("prefix", prefix);
}

export async function setCommandErrors(
	guildId: string,
	to: Audience,
): Promise<void> {
	await new GuildRow(guildId).set("command_errors", to);
}

export async function getUnknownCommandMessages(
	guildId: string,
): Promise<Audience> {
	return audience(await new GuildRow(guildId).get("unknown_commands"));
}

export async function setUnknownCommandMessages(
	guildId: string,
	to: Audience,
): Promise<void> {
	await new GuildRow(guildId).set("unknown_commands", to);
}

export async function setFunEnabled(
	guildId: string,
	enabled: boolean,
): Promise<void> {
	await new GuildRow(guildId).set("fun_enabled", enabled);
}
