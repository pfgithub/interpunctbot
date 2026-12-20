// Giving ranks: who may, the roles a rank gives (with what they also give), and what the
// channel is told once they're given. Shared by rank, reaction ranking, Give a rank and
// the ticket's rank menu, so every way answers alike.

import { highestFirst } from "../../../lib/role-order";
import { hasPermissions } from "../../../lib/permissions";
import {
	PermissionFlagsBits as P,
	RESTJSONErrorCodes,
} from "discord-api-types/v10";
import { discordErrorCode } from "../../../lib/discord-errors";
import { logger } from "../../../observability/log";
import {
	canManageRole,
	cantGiveRole,
	joinText,
	mention,
	refusedForPermission,
	type Catalog,
	type Text,
	type Ctx,
	type GuildLookup,
	type GuildMember,
	type Response,
} from "../../framework";
import { roleList, withAlsoGiven } from "./ranks";
import { loadQuickrankConfig, type QuickrankConfig } from "./storage";
import type { GuildId, RoleId, UserId } from "../../../lib/snowflake";

const log = logger("quickrank");

/** Whether the member has one of the quickrank roles (`managerRoles`). */
function hasQuickrankRole(
	config: QuickrankConfig,
	roles: readonly RoleId[],
): boolean {
	return config.managerRoles.some((r) => roles.includes(r));
}

/**
 * Whether `user` may give ranks: with a quickrank role (`isManager`), every rank; with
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

/** Whether the ranker may give `roleId`: every rank with a quickrank role, else the ones they can manage. */
export const mayGive = (ctx: Ctx, r: Ranker, roleId: RoleId): boolean =>
	r.isManager || canManageRole(ctx, roleId, "runner") === true;

/**
 * Why the ctx's user can't give `roleId`, or undefined: the bot must be able to, and so
 * must they unless they have a quickrank role.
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
export function giverOf(ctx: Pick<Ctx, "user">): { id: UserId; name: string } {
	return {
		id: ctx.user.id,
		name: ctx.user.displayName ?? ctx.user.name ?? "",
	};
}

/**
 * Why a role of the rank wasn't given: Discord refused (a permission, or the role is above
 * inter·punct's), the role was deleted meanwhile, or something else went wrong.
 */
export type NotGivenWhy = "refused" | "deleted" | "error";
export type NotGiven = { role: RoleId; why: NotGivenWhy };

/**
 * Gives the roles, one request each, so a role change made meanwhile isn't lost. Discord
 * can't give several roles as one change, so when one fails the others are still given and
 * the member keeps them: `failed` says which weren't, and why. The audit log says who gave
 * them, in the server's words. When none was given and one failed for a reason other than
 * a refusal or a deleted role, that error is thrown, for the usual error report.
 */
export async function giveRoles(
	ctx: Pick<Ctx, "discord" | "guildT">,
	guildId: GuildId,
	member: GuildMember,
	give: readonly PositionedRole[],
	giver: { id: string; name: string },
): Promise<{ given: PositionedRole[]; failed: NotGiven[] }> {
	const reason = ctx.guildT.framework.format.auditReason(
		ctx.guildT.quickrank.grant.given,
		giver,
	);
	const given: PositionedRole[] = [];
	const failed: NotGiven[] = [];
	let unexpected: { e: unknown } | undefined;
	for (const role of give) {
		try {
			await ctx.discord.addRole(guildId, member.user.id, role.id, reason);
			given.push(role);
		} catch (e) {
			const why: NotGivenWhy = refusedForPermission(e)
				? "refused"
				: discordErrorCode(e) === RESTJSONErrorCodes.UnknownRole
					? "deleted"
					: "error";
			if (why === "error") {
				unexpected ??= { e };
				log.error("giving a role failed", {
					guild: guildId,
					role: role.id,
					err: e,
				});
			} else
				log.warn("discord didn't give a role", {
					guild: guildId,
					role: role.id,
					why,
				});
			failed.push({ role: role.id, why });
		}
	}
	if (!given.length && unexpected) throw unexpected.e;
	return { given, failed };
}

/**
 * Why roles weren't given (giveRoles' `failed`), a sentence for each reason, in `t`'s
 * words; undefined when every role was given.
 */
export function notGivenText(
	t: Catalog,
	failed: readonly NotGiven[],
): Text | undefined {
	const said = t.quickrank.grant.notGiven;
	const sentence = (why: NotGivenWhy, roles: RoleId[]): Text => {
		const list = roleList(t, roles);
		switch (why) {
			case "refused":
				return said.refused(list, roles.length);
			case "deleted":
				return said.deleted(list, roles.length);
			case "error":
				return said.error(list);
		}
	};
	const sentences = (["refused", "deleted", "error"] as const).flatMap(
		(why) => {
			const roles = failed
				.filter((f) => f.why === why)
				.map((f) => f.role);
			return roles.length ? [sentence(why, roles)] : [];
		},
	);
	return sentences.length ? joinText(sentences, " ") : undefined;
}

/**
 * What every way of giving a rank says in the channel: "@member got @A and @B for this, from
 * @giver." ("for this" when it answers the member's message), in `t`'s words (the
 * server's). It pings the member only.
 */
export function gotRanks(
	t: Catalog,
	given: {
		member: UserId;
		/** highest first */
		roles: readonly RoleId[];
		giver: UserId;
		forMessage: boolean;
	},
): Text {
	return t.quickrank.grant.got(
		mention({ user: given.member, ping: true }),
		roleList(t, given.roles),
		mention({ user: given.giver, ping: false }),
		given.forMessage,
	);
}

/** What giving says when the member has every role already: "@member has @A already." No pings. */
export function hasRanks(
	t: Catalog,
	member: UserId,
	roles: readonly RoleId[],
): Text {
	return t.quickrank.grant.has(
		mention({ user: member, ping: false }),
		roleList(t, roles),
	);
}

/** The roles asked for that the member has already (else every one they have), highest first. */
export function hadAlready(
	has: readonly PositionedRole[],
	asked: Iterable<RoleId>,
): RoleId[] {
	const set = new Set(asked);
	const askedFor = has.filter((r) => set.has(r.id));
	return highestIds(askedFor.length ? askedFor : has);
}

/** The roles, highest first. */
export const highestIds = (roles: readonly PositionedRole[]): RoleId[] =>
	highestFirst(roles).map((r) => r.id);
