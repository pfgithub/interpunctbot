// The routes of a ticket's rank menu (ticket-menu.ts) and of the Rank button older tickets
// carry: the ranks picked go to the ticket's member, given and answered as /rank does.
// The button shows the presser the ranks they may give, privately.

import {
	fail,
	mention,
	message,
	reply,
	route,
	select,
	type GuildCtx,
	type Response,
} from "../../framework";
import { ticketOwner } from "../tickets";
import { loadRanker, mayGive, type Ranker } from "./grant";
import { giveFromCommand } from "./give";
import {
	RANK_BUTTON_ID,
	RANK_PICK_ID,
	rankOptions,
	ticketRanks,
} from "./ticket-menu";
import type { RoleId, UserId } from "../../../lib/snowflake";

/** The presser as a ranker, and the member whose ticket it is. */
type Ranking = Ranker & { member: UserId };

/**
 * Who this press would rank, if the presser may rank at all: the member whose ticket this
 * channel is. What to answer otherwise.
 */
async function ranking(ctx: GuildCtx): Promise<Ranking | Response> {
	const guildId = ctx.guild.id;
	const member = await ticketOwner(ctx, ctx.channelId);
	if (!member) return fail(ctx.t.tickets.controls.notATicket);
	const ranker = await loadRanker(ctx, guildId);
	if (!ranker) return fail(ctx.t.quickrank.give.cantRank);
	return { ...ranker, member };
}

/** The menu's ranks the presser may give. */
const ranksFor = (ctx: GuildCtx, r: Ranking) =>
	ticketRanks(ctx.guilds, r.guildId, r.config, (id) => mayGive(ctx, r, id));

export const rankPicker = route({
	prefix: RANK_PICK_ID,
	requires: { guild: true },
	// the chosen roles, appended by the select
	parse: (roles) => (roles.length ? { roles: roles as RoleId[] } : undefined),
	async handle(ctx, { roles: picked }) {
		const r = await ranking(ctx);
		if (!("member" in r)) return r;
		// answered as everywhere else: the channel is told, and the giver gets Undo
		return await giveFromCommand(ctx, r.member, new Set(picked));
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
		if (!ranks.length) return fail(ctx.t.quickrank.ticket.noRanks);
		return reply(
			message(
				ctx.t.quickrank.ticket.which(
					mention({ user: r.member, ping: false }),
				),
				[
					[
						select({
							customId: rankPicker.id(),
							placeholder: ctx.t.quickrank.ticket.menu,
							max: ranks.length,
							// as the ticket's own rank menu shows them
							options: rankOptions(
								ctx.t,
								ctx.guilds,
								r.guildId,
								r.config,
								ranks,
							),
						}),
					],
				],
			),
			{ visibility: "private" },
		);
	},
});
