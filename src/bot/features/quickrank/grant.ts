// Giving ranks: who may, the roles a rank gives (with what they also give), and the
// announcement once they're given. Shared by rank, reaction ranking, Give a rank and the
// ticket's rank menu.

import { highestFirst } from "../../../lib/role-order";
import { hasPermissions } from "../../../lib/permissions";
import { PermissionFlagsBits as P } from "discord-api-types/v10";
import {
	canManageRole,
	cantGiveRole,
	escapeNoPings,
	roleDisplay,
	Text,
	type Ctx,
	type GuildLookup,
	type GuildMember,
	type Response,
} from "../../framework";
import { humanList, plural, auditReason } from "../../../lib/text";
import { withAlsoGiven } from "./ranks";
import { loadQuickrankConfig, type QuickrankConfig } from "./storage";
import { shownName } from "../../../lib/shown-name";
import type { GuildId, RoleId, UserId } from "../../../lib/snowflake";

/** The name the server shows for a member: nickname, else global name, else username. */
function displayName(member: GuildMember): string {
	return shownName({ nick: member.nick, ...member.user });
}

/** Whether the member has the quickrank role (`managerRole`). */
export function hasQuickrankRole(
	config: QuickrankConfig,
	roles: readonly RoleId[],
): boolean {
	return !!config.managerRole && roles.includes(config.managerRole);
}

/**
 * Whether `user` may give ranks: with the quickrank role (`isManager`), every rank; with
 * Manage Roles, the ranks below their highest role. undefined if neither.
 */
export function rankerRights(
	guilds: Pick<GuildLookup, "guildPermissions">,
	guildId: GuildId,
	config: QuickrankConfig,
	user: { id: UserId; roles: readonly RoleId[] },
): { isManager: boolean } | undefined {
	const isManager = hasQuickrankRole(config, user.roles);
	if (isManager) return { isManager };
	const perms = guilds.guildPermissions(guildId, user.id, user.roles);
	return hasPermissions(perms, P.ManageRoles) ? { isManager } : undefined;
}

/** Someone who may give ranks in a server (rankerRights), with its settings. */
export type Ranker = {
	guildId: GuildId;
	config: QuickrankConfig;
	isManager: boolean;
};

/** The ctx's user as a ranker in `guildId`; undefined if they may not give ranks. */
export async function loadRanker(
	ctx: Pick<Ctx, "guilds" | "user">,
	guildId: GuildId,
): Promise<Ranker | undefined> {
	const config = await loadQuickrankConfig(guildId);
	const rights = rankerRights(ctx.guilds, guildId, config, ctx.user);
	return rights && { guildId, config, isManager: rights.isManager };
}

/** Whether the ranker may give `roleId`: every rank with the quickrank role, else the ones they can manage. */
export const mayGive = (ctx: Ctx, r: Ranker, roleId: RoleId): boolean =>
	r.isManager || canManageRole(ctx, roleId, "runner") === true;

/**
 * Why the ctx's user can't give `roleId`, or undefined: the bot must be able to, and so
 * must they unless they have the quickrank role.
 */
export const cantGive = (
	ctx: Ctx,
	roleId: RoleId,
	isManager: boolean,
): Promise<Response | undefined> =>
	cantGiveRole(ctx, roleId, isManager ? ["bot"] : ["runner", "bot"]);

export type PositionedRole = { id: RoleId; position: number };

/** A role the rank gives: one the member has, one to give, or one that was deleted. */
export type RankedRole =
	| { id: RoleId; deleted: true }
	| { id: RoleId; deleted: false; role: PositionedRole; has: boolean };

/** The roles `explicit` gives with what they also give, in the guild as it is now. */
export function rolesToGive(
	ctx: Pick<Ctx, "guilds">,
	guildId: GuildId,
	config: QuickrankConfig,
	explicit: readonly RoleId[],
	memberRoles: readonly RoleId[],
): RankedRole[] {
	return withAlsoGiven(explicit, config).map((id) => {
		const role = ctx.guilds.role(guildId, id);
		return role
			? { id, deleted: false, role, has: memberRoles.includes(id) }
			: { id, deleted: true };
	});
}

/** The roles to give and the ones the member has, once none is deleted. */
export function splitByHas(roles: readonly RankedRole[]): {
	give: PositionedRole[];
	has: PositionedRole[];
} {
	const present = roles.flatMap((r) => (r.deleted ? [] : [r]));
	return {
		give: present.filter((r) => !r.has).map((r) => r.role),
		has: present.filter((r) => r.has).map((r) => r.role),
	};
}

/** Who gives (or takes back) a rank, as the audit log names them: the ctx's user. */
export function giverOf(ctx: Pick<Ctx, "user">): { id: string; name: string } {
	return {
		id: ctx.user.id,
		name: ctx.user.displayName ?? ctx.user.name ?? "",
	};
}

/**
 * Gives the roles, one request each, so a role change made meanwhile isn't lost (if one
 * fails, the ones before it stay given). The audit log says who gave them.
 */
export async function giveRoles(
	ctx: Pick<Ctx, "discord">,
	guildId: GuildId,
	member: GuildMember,
	give: readonly PositionedRole[],
	giver: { id: string; name: string },
): Promise<void> {
	const reason = auditReason("Given", giver);
	for (const role of give)
		await ctx.discord.addRole(guildId, member.user.id, role.id, reason);
}

/**
 * "@member, You were given the roles … by @giver", or, when they had every role, "No roles
 * were given. member already has …" (an answer to the giver: a reply names them already).
 * It pings the giver and the member, never the roles.
 */
export function rankAnnouncement(
	ctx: Pick<Ctx, "guilds">,
	ranked: {
		guildId: GuildId;
		giverId: string;
		member: GuildMember;
		roles: {
			give: readonly PositionedRole[];
			has: readonly PositionedRole[];
		};
		/** the roles asked for, before what they provide */
		explicit: readonly string[];
	},
): Text {
	const { guildId, giverId, member, roles, explicit } = ranked;
	const pings = {
		users: [...new Set([giverId, member.user.id])],
		roles: [],
		everyone: false,
	};
	if (roles.give.length === 0) {
		const had = highestFirst(
			explicit.flatMap((id) => roles.has.filter((r) => r.id === id)),
		).map((r) => roleDisplay(ctx.guilds, guildId, r.id));
		return new Text(
			`No roles were given. ${escapeNoPings(displayName(member))} already has ${humanList(had, "and")}`,
			pings,
		);
	}
	const given = highestFirst(roles.give).map((r) => `<@&${r.id}>`);
	const notGiven = highestFirst(
		roles.has.filter((r) => explicit.includes(r.id)),
	).map((r) => `<@&${r.id}>`);
	return new Text(
		`<@${member.user.id}>, You were given the ${plural(given.length, "role")} ${humanList(given, "and")} by <@${giverId}>` +
			(notGiven.length
				? `\n> The ${plural(notGiven.length, "role")} ${humanList(notGiven, "and")} were not given because you already have them.`
				: ""),
		pings,
	);
}
