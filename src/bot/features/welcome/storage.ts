// The welcome and goodbye messages: one JSON object in the guild's row (`events`, its
// `userJoin` and `userLeave`), through Database's row. Servers set up by the old bot keep
// theirs in the `welcome` and `goodbye` columns, which Database reads as messages for the
// system messages channel.

import Database, { type Event } from "../../../Database";

export type Which = "welcome" | "goodbye";

const FIELD = { welcome: "userJoin", goodbye: "userLeave" } as const;

export async function memberMessage(
	guildId: string,
	which: Which,
): Promise<Event | undefined> {
	return (await new Database(guildId).getEvents())[FIELD[which]];
}

/** A read, then a write of both: setting both at the same moment can lose one. */
export async function setMemberMessage(
	guildId: string,
	which: Which,
	event: Event,
): Promise<void> {
	const db = new Database(guildId);
	const events = await db.getEvents();
	events[FIELD[which]] = event;
	await db.setEvents(events);
}
