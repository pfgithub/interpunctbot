// Giving quickrank roles: the roles a rank gives (with what they provide), and the
// announcement once they're given. Shared by rank, reaction ranking and the ticket button.

import {
	escapeNoPings,
	roleDisplay,
	Text,
	type Ctx,
	type GuildMember,
} from "../../framework";
import { humanList } from "../../../lib/text";
import { withProvidedRoles, type QuickrankConfig } from "./storage";

/** The name the server shows for a member: nickname, else global name, else username. */
export function displayName(member: GuildMember): string {
	return member.nick ?? member.user.globalName ?? member.user.username;
}

/** Whether the member has the quickrank role. */
export function isQuickrankManager(
	config: QuickrankConfig,
	roles: readonly string[],
): boolean {
	return !!config.managerRole && roles.includes(config.managerRole);
}

export type RoleOf = { id: string; position: number };

/** A role the rank gives: one the member has, one to give, or one that was deleted. */
export type RankedRole =
	| { id: string; deleted: true }
	| { id: string; deleted: false; role: RoleOf; has: boolean };

/** The roles `explicit` gives with what they provide, in the guild as it is now. */
export function rankedRoles(
	ctx: Pick<Ctx, "guilds">,
	guildId: string,
	config: QuickrankConfig,
	explicit: readonly string[],
	memberRoles: readonly string[],
): RankedRole[] {
	return withProvidedRoles(explicit, config).map((id) => {
		const role = ctx.guilds.role(guildId, id);
		return role
			? { id, deleted: false, role, has: memberRoles.includes(id) }
			: { id, deleted: true };
	});
}

/** The roles to give and the ones the member has, once none is deleted. */
export function split(roles: readonly RankedRole[]): {
	give: RoleOf[];
	has: RoleOf[];
} {
	const present = roles.flatMap((r) => (r.deleted ? [] : [r]));
	return {
		give: present.filter((r) => !r.has).map((r) => r.role),
		has: present.filter((r) => r.has).map((r) => r.role),
	};
}

/**
 * Gives the roles, one request each, so a role change made meanwhile isn't lost (if one
 * fails, the ones before it stay given). The audit log says who gave them.
 */
export async function giveRoles(
	ctx: Pick<Ctx, "discord">,
	guildId: string,
	member: GuildMember,
	give: readonly RoleOf[],
	giver: { id: string; name: string },
): Promise<void> {
	const reason = `Given by <@${giver.id}> (${giver.name})`;
	for (const role of give)
		await ctx.discord.addRole(guildId, member.user.id, role.id, reason);
}

const byPosition = (roles: readonly RoleOf[]) =>
	[...roles].sort((a, b) => b.position - a.position);
const plural = (n: number) => (n === 1 ? "" : "s");

/**
 * "@member, You were given the roles … by @giver", or, when they had every role, "@giver,
 * No roles were given. member already has …". It pings the giver and the member, never
 * the roles.
 */
export function rankedMessage(
	ctx: Pick<Ctx, "guilds">,
	ranked: {
		guildId: string;
		giverId: string;
		member: GuildMember;
		roles: { give: readonly RoleOf[]; has: readonly RoleOf[] };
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
		const had = byPosition(
			explicit.flatMap((id) => roles.has.filter((r) => r.id === id)),
		).map((r) => roleDisplay(ctx.guilds, guildId, r.id));
		return new Text(
			`<@${giverId}>, No roles were given. ${escapeNoPings(displayName(member))} already has ${humanList(had, "and")}`,
			pings,
		);
	}
	const given = byPosition(roles.give).map((r) => `<@&${r.id}>`);
	const notGiven = byPosition(
		roles.has.filter((r) => explicit.includes(r.id)),
	).map((r) => `<@&${r.id}>`);
	return new Text(
		`<@${member.user.id}>, You were given the role${plural(given.length)} ${humanList(given, "and")} by <@${giverId}>` +
			(notGiven.length
				? `\n> The role${plural(notGiven.length)} ${humanList(notGiven, "and")} were not given because you already have them.`
				: ""),
		pings,
	);
}
