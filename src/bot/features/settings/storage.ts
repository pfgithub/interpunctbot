// Server settings that change how the bot answers: the prefix, who sees errors and unknown
// commands, fun. Columns of the guild's row (src/db/guild-row.ts), which the framework and
// the dispatcher read too (guildSettings).

import GuildRow, { DEFAULT_PREFIX } from "../../../db/guild-row";
import { isAskSkipped, skipAsk } from "../../../db/skipped-asks";
import type { GuildSettings } from "../../framework";
import type { SetupCount } from "../../../observability/db-stats";
import type { RoleId } from "../../../lib/snowflake";

/** Who sees errors or unknown-command answers: everyone, admins (Manage Server), nobody. */
const AUDIENCES = ["always", "admins", "never"] as const;
export type Audience = (typeof AUDIENCES)[number];

/** A stored audience (unset: always). */
const audience = (stored: string | null | undefined): Audience =>
	AUDIENCES.find((a) => a === stored) ?? "always";

/** What the framework reads of a guild's settings, from one load of its row. */
export function guildSettings(guildId: string): GuildSettings {
	const row = new GuildRow(guildId);
	return {
		loadPrefix: async () => (await row.load("prefix")) || DEFAULT_PREFIX,
		loadManageBotRole: async () =>
			((await row.load("manage_bot_role")) as RoleId | null) || undefined,
		// unset is on; SQLite returns 0 or 1
		loadFunEnabled: async () => {
			const fun = await row.load("fun_enabled");
			return fun == null || Boolean(fun);
		},
		loadCommandErrors: async () =>
			audience(await row.load("command_errors")),
		loadAskSkipped: (userId, ask) => isAskSkipped(guildId, userId, ask),
		saveAskSkipped: (userId, ask, now) =>
			skipAsk(guildId, userId, ask, now),
	};
}

export async function loadPrefix(guildId: string): Promise<string> {
	return await guildSettings(guildId).loadPrefix();
}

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

export async function loadUnknownCommandsAudience(
	guildId: string,
): Promise<Audience> {
	return audience(await new GuildRow(guildId).load("unknown_commands"));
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
