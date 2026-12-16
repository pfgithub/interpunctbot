// Saving the server settings that change how the bot answers: the prefix, who sees errors
// and unknown commands, fun. Columns of the guild's row (src/db/guild-row.ts), which the
// framework reads (src/bot/framework/guild-settings.ts).

import GuildRow, { DEFAULT_PREFIX } from "../../../db/guild-row";
import type { Audience } from "../../framework";
import type { SetupCount } from "../../../observability/db-stats";

export async function savePrefix(
	guildId: string,
	prefix: string,
): Promise<void> {
	await new GuildRow(guildId).save("prefix", prefix);
}

export async function saveCommandErrorsAudience(
	guildId: string,
	to: Audience,
): Promise<void> {
	await new GuildRow(guildId).save("command_errors", to);
}

export async function saveUnknownCommandsAudience(
	guildId: string,
	to: Audience,
): Promise<void> {
	await new GuildRow(guildId).save("unknown_commands", to);
}

export async function saveFunEnabled(
	guildId: string,
	enabled: boolean,
): Promise<void> {
	await new GuildRow(guildId).save("fun_enabled", enabled);
}

/** For the product stats: a server whose prefix isn't the default. */
export const prefixSetup: SetupCount = {
	column: "prefix",
	unset: ["", DEFAULT_PREFIX],
	features: ["prefix"],
	count: () => ({ features: ["prefix"] }),
};
