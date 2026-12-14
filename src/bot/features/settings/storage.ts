// Server settings that change how the bot answers: the prefix, who sees errors and unknown
// commands, fun. Columns of the guild's row (src/db/guild-row.ts), which the framework and
// the dispatcher read too (guildSettings).

import GuildRow from "../../../db/guild-row";
import { ownGet } from "../../../lib/safekeys";
import type { GuildSettings } from "../../framework/context";

/** always, admins (Manage Server), never */
export type Audience = "always" | "admins" | "never";

// stored as the old commands did: "false" means never for unknown commands, admins for errors
const UNKNOWN_COMMANDS: { [stored: string]: Audience } = {
	true: "always",
	admins: "admins",
	false: "never",
};
const COMMAND_ERRORS: { [stored: string]: Audience } = {
	true: "always",
	false: "admins",
	noone: "never",
};
const stored = (table: { [stored: string]: Audience }, to: Audience) =>
	Object.keys(table).find((k) => ownGet(table, k) === to);

/** What the framework reads of a guild's settings, from one load of its row. */
export function guildSettings(guildId: string): GuildSettings {
	const row = new GuildRow(guildId);
	return {
		getPrefix: async () => (await row.get("prefix")) || "ip!",
		getManageBotRole: () => row.getJson("managebotrole", { role: "" }),
		getFunEnabled: async () =>
			((await row.get("funEnabled")) || "true") === "true",
		getCommandErrors: async () =>
			ownGet(
				COMMAND_ERRORS,
				(await row.get("failedPrecheckMessages")) ?? "",
			) ?? "always",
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
	await new GuildRow(guildId).set(
		"failedPrecheckMessages",
		stored(COMMAND_ERRORS, to),
	);
}

export async function getUnknownCommandMessages(
	guildId: string,
): Promise<Audience> {
	const value = await new GuildRow(guildId).get("unknownCommandMessages");
	return ownGet(UNKNOWN_COMMANDS, value ?? "") ?? "always";
}

export async function setUnknownCommandMessages(
	guildId: string,
	to: Audience,
): Promise<void> {
	await new GuildRow(guildId).set(
		"unknownCommandMessages",
		stored(UNKNOWN_COMMANDS, to),
	);
}

export async function setFunEnabled(
	guildId: string,
	enabled: boolean,
): Promise<void> {
	await new GuildRow(guildId).set("funEnabled", String(enabled));
}
