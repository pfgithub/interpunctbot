// src/bot/framework/role-display.ts: how a message names a role.

import { expect, test } from "vitest";
import { roleDisplay } from "../../../src/bot/framework/role-display";
import type { GuildLookup } from "../../../src/bot/framework/context";
import type { GuildId, RoleId } from "../../../src/lib/snowflake";

const guildId = "10" as GuildId;
const guilds = (
	roles: { id: string; name: string; mentionable: boolean }[],
): GuildLookup =>
	({
		role: (_: string, id: string) => roles.find((r) => r.id === id),
		botGuildPermissions: () => 0n,
	}) as unknown as GuildLookup;

test("a mentionable role by its name, another by its mention", () => {
	const lookup = guilds([
		{ id: "1", name: "red", mentionable: true },
		{ id: "2", name: "blue", mentionable: false },
	]);
	expect(roleDisplay(lookup, guildId, "1" as RoleId)).toBe("@red");
	expect(roleDisplay(lookup, guildId, "2" as RoleId)).toBe("<@&2>");
});

test("KNOWN BUG: a role the bot doesn't know is shown as nothing", () => {
	expect(roleDisplay(guilds([]), guildId, "3" as RoleId)).toBe("");
});
