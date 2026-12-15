// Small helpers scenario tests share: route names, slash option builders, the bot's role.

import type { FakeGuild, FakeRole, FakeRoute } from "./fake-discord";

/** The REST routes tests most often look for in `discord.calls`. */
export const ROUTES = {
	postMessage: "POST /channels/:channel/messages",
	editMessage: "PATCH /channels/:channel/messages/:message",
	deleteMessage: "DELETE /channels/:channel/messages/:message",
	callback: "POST /interactions/:interaction/:token/callback",
	putRole: "PUT /guilds/:guild/members/:user/roles/:role",
} as const satisfies { [name: string]: FakeRoute };

/** Waits `ms` of wall-clock time: only for what has nothing to wait on (see tests/README.md). */
export const sleep = (ms: number): Promise<void> =>
	new Promise((r) => setTimeout(r, ms));

// slash command options, as Discord sends them
export const sub = (name: string, options: unknown[] = []) => ({
	type: 1,
	name,
	options,
});
export const group = (name: string, options: unknown[]) => ({
	type: 2,
	name,
	options,
});
export const str = (name: string, value: string) => ({ type: 3, name, value });
export const chan = (name: string, value: string) => ({
	type: 7,
	name,
	value,
});

/** The bot's own role in a guild ("inter·punct"). */
export function botRoleOf(guild: FakeGuild): FakeRole {
	const role = guild.roles.find((r) => r.name === "inter·punct");
	if (!role) throw new Error("the guild has no inter·punct role");
	return role;
}
