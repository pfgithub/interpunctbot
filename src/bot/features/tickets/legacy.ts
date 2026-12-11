// What ticket creation needs from the ticket code that isn't ported yet
// (src/commands/ticket.ts, G5): closing a ticket, and the notices in the old logs channel.
// The module is imported when first used, so loading the feature (and its unit tests)
// doesn't load the old code and its discord.js client.

const legacy = () => import("../../../commands/ticket");

/** Closes a ticket as its creator, "for inactivity" (rename, notice, delete later). */
export async function closeForInactivity(
	guildId: string,
	channelId: string,
	creatorId: string,
): Promise<void> {
	await (await legacy()).closeForInactivity(guildId, channelId, creatorId);
}

/** A notice in the old `ticket logs` channel, for servers that still have one set. */
export async function logTicketEvent(
	guildId: string,
	actionerId: string,
	text: string,
	color: "green" | "red",
): Promise<void> {
	await (await legacy()).logTicketEvent(guildId, actionerId, text, color);
}
