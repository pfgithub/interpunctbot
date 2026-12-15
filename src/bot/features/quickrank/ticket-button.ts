// The rank menu that tickets put on a ticket's first message when quickrank is set up: staff
// pick ranks for the member who opened the ticket right there. Picks go to the
// QUICKRANK_PICK route (ticket.ts), which checks the picker may give them. Tickets opened
// before the menu have a Rank button (QUICKRANK_TICKET), which opens the same menu
// privately. This file imports nothing of the tickets feature, which imports it.

import { select, type GuildLookup, type Select } from "../../framework";
import { loadQuickrankConfig, rankRoles } from "./storage";

export const RANK_BUTTON = "QUICKRANK_TICKET";
export const RANK_PICK = "QUICKRANK_PICK";

/** Discord's limit for a select's options. */
const MAX_OPTIONS = 25;

/** The menu, if the server has any ranks to give. */
export async function ticketRankMenu(
	guilds: Pick<GuildLookup, "role">,
	guildId: string,
): Promise<Select<never> | undefined> {
	const config = await loadQuickrankConfig(guildId);
	const ranks = [...rankRoles(config)]
		.flatMap((id) => {
			const role = guilds.role(guildId, id);
			return role ? [role] : [];
		})
		.sort((a, b) => b.position - a.position)
		.slice(0, MAX_OPTIONS);
	if (!ranks.length) return undefined;
	const emojiOf = (id: string) =>
		Object.entries(config.emojiAlias).find(([, r]) => r.role === id)?.[0];
	return select({
		customId: RANK_PICK,
		placeholder: "🏅 Give the member a rank",
		max: ranks.length,
		options: ranks.map((role) => {
			const also = (config.providesAlias[role.id] ?? [])
				.map((p) => guilds.role(guildId, p.role)?.name)
				.filter((n) => n);
			const emoji = emojiOf(role.id);
			return {
				label: role.name,
				value: role.id,
				...(emoji ? { emoji } : {}),
				...(also.length
					? {
							description: `Also gives ${also.join(", ")}`.slice(
								0,
								100,
							),
						}
					: {}),
			};
		}),
	});
}
