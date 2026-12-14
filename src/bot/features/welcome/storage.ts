// The welcome and goodbye messages: one JSON object in the guild's row (`events`, its
// `userJoin` and `userLeave`), through Database's row. Servers set up by the old bot keep
// theirs in the `welcome` and `goodbye` columns, which Database reads as messages for the
// system messages channel.

import Database, { type Event } from "../../../db/guild-row";

export type Which = "welcome" | "goodbye";

const FIELD = { welcome: "userJoin", goodbye: "userLeave" } as const;

export async function memberMessage(
	guildId: string,
	which: Which,
): Promise<Event | undefined> {
	return (await new Database(guildId).getEvents())[FIELD[which]];
}

/** Sets one of the two, in one locked change (Database.updateJson). */
export async function setMemberMessage(
	guildId: string,
	which: Which,
	event: Event,
): Promise<void> {
	await new Database(guildId).updateEvents((events) => {
		events[FIELD[which]] = event;
	});
}
