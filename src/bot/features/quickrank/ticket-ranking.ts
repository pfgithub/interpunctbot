// The routes of a ticket's rank menu (ticket-menu.ts) and of the Rank button older tickets
// carry: the ranks picked go to the ticket's member, with the checks of reaction ranking.
// The button shows the presser the ranks they may give, privately.

import {
	canManageRole,
	fail,
	markup,
	mention,
	message,
	reply,
	route,
	select,
	type GuildCtx,
	type Response,
} from "../../framework";
import { ticketOwner } from "../tickets";
import {
	cantGive,
	giveRoles,
	giverOf,
	rankAnnouncement,
	rankerRights,
	rolesToGive,
	splitByHas,
} from "./grant";
import { loadQuickrankConfig, type QuickrankConfig } from "./storage";
import { RANK_BUTTON_ID, RANK_PICK_ID, ticketRanks } from "./ticket-menu";
import type { GuildId, RoleId, UserId } from "../../../lib/snowflake";

type Ranking = {
	guildId: GuildId;
	member: UserId;
	config: QuickrankConfig;
	isManager: boolean;
};

/**
 * Who this press would rank, if the presser may rank at all: the member whose ticket this
 * channel is. What to answer otherwise.
 */
async function ranking(ctx: GuildCtx): Promise<Ranking | Response> {
	const guildId = ctx.guild.id;
	const member = await ticketOwner(ctx, ctx.channelId);
	if (!member) return fail("This isn't a ticket any more.");
	const config = await loadQuickrankConfig(guildId);
	const rights = rankerRights(ctx.guilds, guildId, config, ctx.user);
	if (!rights)
		return fail(
			"You need the Manage Roles permission or the quickrank role to give ranks.",
		);
	return { guildId, member, config, isManager: rights.isManager };
}

/** The menu's ranks the presser may give. */
const ranksFor = (ctx: GuildCtx, r: Ranking) =>
	ticketRanks(
		ctx.guilds,
		r.guildId,
		r.config,
		(id) => r.isManager || canManageRole(ctx, id, "runner") === true,
	);

export const rankPicker = route({
	prefix: RANK_PICK_ID,
	requires: { guild: true },
	// the chosen roles, appended by the select
	parse: (roles) => (roles.length ? { roles: roles as RoleId[] } : undefined),
	async handle(ctx, { roles: picked }) {
		const r = await ranking(ctx);
		if (!("member" in r)) return r;
		const allowed = new Set(ranksFor(ctx, r).map((role) => role.id));
		if (!picked.every((id) => allowed.has(id)))
			return fail("One of those ranks can't be given any more.");
		const member = await ctx.discord.member(r.guildId, r.member);
		if (!member) return fail("The member of this ticket left the server.");
		const ranked = rolesToGive(
			ctx,
			r.guildId,
			r.config,
			picked,
			member.roles,
		);
		for (const role of ranked) {
			if (role.deleted) return fail("One of those roles was deleted.");
			if (role.has) continue;
			const refused = await cantGive(ctx, role.id, r.isManager);
			if (refused) return refused;
		}
		const roles = splitByHas(ranked);
		await giveRoles(ctx, r.guildId, member, roles.give, giverOf(ctx));
		return reply(
			message(
				rankAnnouncement(ctx, {
					guildId: r.guildId,
					giverId: ctx.user.id,
					member,
					roles,
					explicit: picked,
				}),
			),
		);
	},
});

export const rankButton = route({
	prefix: RANK_BUTTON_ID,
	requires: { guild: true },
	parse: () => ({}),
	async handle(ctx) {
		const r = await ranking(ctx);
		if (!("member" in r)) return r;
		const ranks = ranksFor(ctx, r);
		if (!ranks.length) return fail("There are no ranks you can give.");
		return reply(
			message(
				markup`Which ranks should ${mention({ user: r.member, ping: false })} get?`,
				[
					[
						select({
							customId: rankPicker.id(),
							placeholder: "Ranks",
							max: ranks.length,
							options: ranks.map((role) => ({
								label: role.name,
								value: role.id,
							})),
						}),
					],
				],
			),
			{ visibility: "private" },
		);
	},
});
