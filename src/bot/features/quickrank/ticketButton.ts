// The Rank button that tickets put on a ticket's first message when quickrank is set up.
// Its route is in ticket.ts; this file imports nothing of the tickets feature, which
// imports it.

import { button, type Button } from "../../framework";
import { quickrankConfig, rankRoles } from "./storage";

export const RANK_BUTTON = "QUICKRANK_TICKET";

/** The button, if the server has any ranks to give. */
export async function ticketRankButton(
	guildId: string,
): Promise<Button<never> | undefined> {
	const config = await quickrankConfig(guildId);
	if (!rankRoles(config).size) return undefined;
	return button({ label: "Rank", style: "secondary", customId: RANK_BUTTON });
}
