// The Rank button on a ticket's first message ("Buttons over reactions"): it shows the
// presser the ranks they may give, and the ranks they pick go to the ticket's member, with
// the checks of reaction ranking. Rank emojis on ticket headers posted before keep working
// (reactions.ts).

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import {
	canManageRole,
	fail,
	manageRoleError,
	md,
	mention,
	message,
	reply,
	route,
	select,
	type Ctx,
	type Response,
} from "../../framework";
import { ticketOwner } from "../tickets";
import {
	giveRoles,
	isQuickrankManager,
	rankedMessage,
	rankedRoles,
	split,
} from "./grant";
import { quickrankConfig, rankRoles, type QuickrankConfig } from "./storage";
import { RANK_BUTTON } from "./ticketButton";

/** At most this many ranks in the menu (Discord's limit for a select). */
const MAX_OPTIONS = 25;

type Ranking = {
	guildId: string;
	member: string;
	config: QuickrankConfig;
	isManager: boolean;
};

/**
 * Who this press would rank, if the presser may rank at all: the member whose ticket this
 * channel is. What to answer otherwise.
 */
async function ranking(ctx: Ctx): Promise<Ranking | Response> {
	const guildId = ctx.guild!.id;
	const member = await ticketOwner(ctx, ctx.channelId);
	if (!member) return fail("This isn't a ticket any more.");
	const config = await quickrankConfig(guildId);
	const isManager = isQuickrankManager(config, ctx.user.roles);
	const perms = ctx.guilds.guildPermissions(
		guildId,
		ctx.user.id,
		ctx.user.roles,
	);
	if (
		!isManager &&
		(perms === undefined || (perms & P.ManageRoles) !== P.ManageRoles)
	)
		return fail(
			"You need the Manage Roles permission or the quickrank role to give ranks.",
		);
	return { guildId, member, config, isManager };
}

/** The ranks the presser may give: the roles of the server's rank names, emojis and times. */
function ranksFor(ctx: Ctx, r: Ranking) {
	return [...rankRoles(r.config)].flatMap((id) => {
		const role = ctx.guilds.role(r.guildId, id);
		if (!role) return [];
		if (!r.isManager && canManageRole(ctx, id, "runner") !== true)
			return [];
		return [role];
	});
}

export const rankPicker = route({
	prefix: "QUICKRANK_PICK",
	requires: { guild: true },
	// the chosen roles, appended by the select
	parse: (roles) => (roles.length ? { roles } : undefined),
	async handle(ctx, { roles: picked }) {
		const r = await ranking(ctx);
		if (!("member" in r)) return r;
		const allowed = new Set(ranksFor(ctx, r).map((role) => role.id));
		if (!picked.every((id) => allowed.has(id)))
			return fail("One of those ranks can't be given any more.");
		const member = await ctx.discord.member(r.guildId, r.member);
		if (!member) return fail("The member of this ticket left the server.");
		const ranked = rankedRoles(
			ctx,
			r.guildId,
			r.config,
			picked,
			member.roles,
		);
		for (const role of ranked) {
			if (role.deleted) return fail("One of those roles was deleted.");
			if (role.has) continue;
			for (const who of r.isManager
				? (["bot"] as const)
				: (["runner", "bot"] as const)) {
				const can = canManageRole(ctx, role.id, who);
				if (can !== true) return await manageRoleError(ctx, who, can);
			}
		}
		const roles = split(ranked);
		await giveRoles(ctx, r.guildId, member, roles.give, {
			id: ctx.user.id,
			name: ctx.user.displayName ?? ctx.user.name ?? "",
		});
		return reply(
			message(
				rankedMessage(
					ctx,
					r.guildId,
					ctx.user.id,
					member,
					roles,
					picked,
				),
			),
		);
	},
});

export const rankButton = route({
	prefix: RANK_BUTTON,
	requires: { guild: true },
	parse: () => ({}),
	async handle(ctx) {
		const r = await ranking(ctx);
		if (!("member" in r)) return r;
		const ranks = ranksFor(ctx, r)
			.sort((a, b) => b.position - a.position)
			.slice(0, MAX_OPTIONS);
		if (!ranks.length) return fail("There are no ranks you can give.");
		return reply(
			message(
				md`Which ranks should ${mention({ user: r.member, ping: false })} get?`,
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
