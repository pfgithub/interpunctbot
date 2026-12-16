// The server settings the framework reads (context.ts GuildSettings): the prefix, who sees
// errors and unknown commands, fun, and the asks a member turned off. Columns of the guild's
// row (src/db/guild-row.ts), which the settings feature's panel saves, and the
// skipped_asks table (skipped-asks.ts).

import { GuildRow, DEFAULT_PREFIX } from "../../db/guild-row";
import { isAskSkipped, skipAsk } from "./skipped-asks";
import type { GuildSettings } from "./context";
import type { RoleId } from "../../lib/snowflake";

/** Who sees errors or unknown-command answers: everyone, admins (Manage Server), nobody. */
const AUDIENCES = ["always", "admins", "never"] as const;
export type Audience = (typeof AUDIENCES)[number];

/** A stored audience (unset: always). */
const audience = (stored: string | null | undefined): Audience =>
	AUDIENCES.find((a) => a === stored) ?? "always";

/** A guild's settings, from one load of its row. */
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
		loadUnknownCommands: async () =>
			audience(await row.load("unknown_commands")),
		loadAskSkipped: (userId, ask) => isAskSkipped(guildId, userId, ask),
		async saveAskSkipped(userId, ask, now) {
			// the startup check for servers the bot left while it was down finds a server's
			// data by its settings row (src/db/tables.ts reconcile): loading it creates one
			await row.loadRow();
			await skipAsk(guildId, userId, ask, now);
		},
	};
}
