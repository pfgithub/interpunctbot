// The rank menu that tickets put on a ticket's first message when quickrank is set up: staff
// pick ranks for the member who opened the ticket right there. Picks go to the
// QUICKRANK_PICK route (ticket-ranking.ts), which checks the picker may give them. Tickets
// opened before the menu existed have a Rank button (QUICKRANK_TICKET), which opens the same
// menu privately. This file imports nothing of the tickets feature, which imports it.

import type { RoleView } from "../../../transport/guilds";
import {
	MAX_SELECT_OPTIONS,
	select,
	type GuildLookup,
	type Select,
} from "../../framework";
import { rankRoleIds } from "./ranks";
import { loadQuickrankConfig, type QuickrankConfig } from "./storage";
import type { GuildId, RoleId } from "../../../lib/snowflake";

/** The custom_id of the Rank button on older tickets' first messages. */
export const RANK_BUTTON_ID = "QUICKRANK_TICKET";
/** The custom_id of the rank menu. */
export const RANK_PICK_ID = "QUICKRANK_PICK";

/**
 * The roles a ticket's rank menu lists, highest first, as many as a select holds: the
 * ranks that still exist, and that `keep` keeps.
 */
export function ticketRanks(
	guilds: Pick<GuildLookup, "role">,
	guildId: GuildId,
	config: QuickrankConfig,
	keep: (roleId: RoleId) => boolean = () => true,
): RoleView[] {
	return [...rankRoleIds(config)]
		.flatMap((id) => {
			const role = guilds.role(guildId, id);
			return role && keep(id) ? [role] : [];
		})
		.sort((a, b) => b.position - a.position)
		.slice(0, MAX_SELECT_OPTIONS);
}

/** The menu, if the server has any ranks to give. */
export async function ticketRankMenu(
	guilds: Pick<GuildLookup, "role">,
	guildId: GuildId,
): Promise<Select<never> | undefined> {
	const config = await loadQuickrankConfig(guildId);
	const ranks = ticketRanks(guilds, guildId, config);
	if (!ranks.length) return undefined;
	const emojiOf = (id: string) =>
		Object.entries(config.byEmoji).find(([, r]) => r === id)?.[0];
	return select({
		customId: RANK_PICK_ID,
		placeholder: "🏅 Give the member a rank",
		max: ranks.length,
		options: ranks.map((role) => {
			const also = (config.alsoGives[role.id] ?? [])
				.map((id) => guilds.role(guildId, id)?.name)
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
