// Who may give and take a role, from our guild state: the checks the old router made with
// discord.js members (Info.ts memberCanManageRole, permTheyCanManageRole,
// permWeCanManageRole), for the runner or the bot.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import type { Ctx } from "./context";

/**
 * Why someone may not give a role: `manage_roles`, they lack Manage Roles in the server;
 * `too_low`, the role isn't below their highest role; `unknown`, the guild, the role or
 * the bot's roles aren't known (refused, since a role grant is privileged).
 */
export type RoleRefusal = "manage_roles" | "too_low" | "unknown";

/**
 * Whether the runner (ctx.user) or the bot may give and take `roleId` in ctx.guild:
 * undefined if it may, else why not. Manage Roles is checked server-wide; their highest
 * role (@everyone if none) must be at or above the role, ties going to the lower id as
 * Discord sorts them, so a member holding the role itself passes. Administrator (and so
 * the owner) skips the position check, as the old router's did.
 *
 * To check someone other than the runner (a button's sender), pass a ctx with that user
 * and their roles, fetched over REST: `{ ...ctx, user: { id, roles } }`.
 */
export function canManageRole(
	ctx: Pick<Ctx, "guild" | "guilds" | "user">,
	roleId: string,
	who: "runner" | "bot",
): RoleRefusal | undefined {
	const guildId = ctx.guild?.id;
	if (guildId === undefined) return "unknown";
	const userId = who === "runner" ? ctx.user.id : ctx.guilds.botUserId;
	const roles =
		who === "runner" ? ctx.user.roles : ctx.guilds.botRoles(guildId);
	const role = ctx.guilds.role(guildId, roleId);
	if (userId === undefined || roles === undefined || !role) return "unknown";
	const perms = ctx.guilds.guildPermissions(guildId, userId, roles);
	if (perms === undefined) return "unknown";
	if ((perms & P.ManageRoles) !== P.ManageRoles) return "manage_roles";
	if ((perms & P.Administrator) === P.Administrator) return undefined;
	let highest = { id: guildId, position: -Infinity };
	for (const id of [guildId, ...roles]) {
		const r = ctx.guilds.role(guildId, id);
		if (r && above(r, highest)) highest = r;
	}
	return highest.id === role.id || above(highest, role)
		? undefined
		: "too_low";
}

/** Whether `a` sorts above `b` in Discord's role list. */
function above(
	a: { id: string; position: number },
	b: { id: string; position: number },
): boolean {
	if (a.position !== b.position) return a.position > b.position;
	return BigInt(a.id) < BigInt(b.id);
}
