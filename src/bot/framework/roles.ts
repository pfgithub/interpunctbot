// Role helpers: whether someone may give or take a role, from our guild state.
//
// Discord lets a member give a role when they have Manage Roles in the server (Administrator
// has it) and the role is strictly below their highest role; only the owner may give any
// role. Both the runner's and the bot's permissions are the server-wide ones: Discord
// doesn't look at channel overwrites when roles are given.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import type { Ctx, GuildLookup } from "./context";
import { docsError } from "./docs";
import type { Response } from "./response";

/** Why a role can't be given: no Manage Roles, or the role isn't below the highest role. */
export type RoleRefusal = "permission" | "position";

/**
 * Whether `who` (the ctx's user, or the bot) may give or take `roleId` in the ctx's guild.
 * A role the guild doesn't have is "position". When the guild state doesn't know the
 * bot's roles, the bot may (Discord decides, as `requires` does); the runner may not.
 */
export function canManageRole(
	ctx: Pick<Ctx, "guild" | "guilds" | "user">,
	roleId: string,
	who: "runner" | "bot",
): true | RoleRefusal {
	const guildId = ctx.guild?.id;
	if (guildId === undefined) return "permission";
	const userId = who === "bot" ? ctx.guilds.botUserId : ctx.user.id;
	const roles = who === "bot" ? ctx.guilds.botRoles(guildId) : ctx.user.roles;
	if (userId === undefined || roles === undefined)
		return who === "bot" ? true : "permission";
	const perms = ctx.guilds.guildPermissions(guildId, userId, roles);
	if (perms === undefined) return who === "bot" ? true : "permission";
	if ((perms & P.ManageRoles) !== P.ManageRoles) return "permission";
	// only the owner skips the role order; Administrator doesn't
	if (userId === ctx.guilds.ownerId(guildId)) return true;
	const target = ctx.guilds.role(guildId, roleId);
	if (!target) return "position";
	const highest = highestRole(ctx.guilds, guildId, roles);
	// strictly below: a member can't give their own highest role
	return comparePositions(highest, target) > 0 ? true : "position";
}

const REFUSAL_PAGES = {
	runner: {
		permission: "/errors/perm/manage-roles",
		position: "/errors/theirperms/manage-roles/not-high-enough",
	},
	bot: {
		permission: "/errors/ourperms/manage-roles",
		position: "/errors/ourperms/manage-roles/not-high-enough",
	},
} as const;

/**
 * Whether the runner and the bot (or only those in `who`, checked in that order) may give
 * the role: undefined if they may, else the answer to the first refusal (manageRoleError).
 */
export async function cantGiveRole(
	ctx: Ctx,
	roleId: string,
	who: readonly ("runner" | "bot")[] = ["runner", "bot"],
): Promise<Response | undefined> {
	for (const w of who) {
		const can = canManageRole(ctx, roleId, w);
		if (can !== true) return await manageRoleError(ctx, w, can);
	}
	return undefined;
}

/** The answer to a refusal: the error page's summary, with a link. */
export function manageRoleError(
	ctx: Ctx,
	who: "runner" | "bot",
	refusal: RoleRefusal,
): Promise<Response> {
	return docsError(ctx, REFUSAL_PAGES[who][refusal]);
}

type Positioned = { id: string; position: number };

/**
 * How Discord orders roles: positive if `a` is higher. By position, then the older role
 * (lower id) is higher.
 */
export function comparePositions(a: Positioned, b: Positioned): number {
	if (a.position !== b.position) return a.position - b.position;
	const [x, y] = [BigInt(a.id), BigInt(b.id)];
	return x === y ? 0 : x < y ? 1 : -1;
}

/** The highest of these roles, or @everyone (the role with the guild's id) without any. */
function highestRole(
	guilds: GuildLookup,
	guildId: string,
	roleIds: readonly string[],
): Positioned {
	let best: Positioned = guilds.role(guildId, guildId) ?? {
		id: guildId,
		position: 0,
	};
	for (const id of roleIds) {
		const r = guilds.role(guildId, id);
		if (r && comparePositions(r, best) > 0) best = r;
	}
	return best;
}
