// The welcome and goodbye messages: one JSON object in the guild's row (`events`, its
// `userJoin` and `userLeave`).

import GuildRow, { tryParse } from "../../../db/guild-row";
import type { AllowedMentions } from "../../../lib/mentions";

export type Event =
	| {
			action: "none";
			/**
			 * an unfinished or turned-off message the welcome panel keeps (its text, its
			 * channel), to show and edit again; nothing is posted
			 */
			kept?: {
				message: string;
				channel?: string;
				mentions?: AllowedMentions;
				design?: unknown[];
			};
	  }
	| {
			action: "message";
			message: string;
			channel: string;
			/** What `message` may ping, decided when it was set (mentionsSetterCanSend). Unset for older configs. */
			mentions?: AllowedMentions;
			/**
			 * UX proposal: a fancy message made on the website (components v2 JSON, checked
			 * when read); `message` is then its texts, one per line
			 */
			design?: unknown[];
	  };
type Events = {
	userJoin?: Event;
	userLeave?: Event;
};

export type Which = "welcome" | "goodbye";

const FIELD = { welcome: "userJoin", goodbye: "userLeave" } as const;

export async function memberMessage(
	guildId: string,
	which: Which,
): Promise<Event | undefined> {
	return (await new GuildRow(guildId).getJson<Events>("events", {}))[
		FIELD[which]
	];
}

/** Sets one of the two, in one locked change (GuildRow.updateJson). */
export async function setMemberMessage(
	guildId: string,
	which: Which,
	event: Event,
): Promise<void> {
	await new GuildRow(guildId).updateJson(
		"events",
		(stored) => tryParse<Events>(stored, {}),
		(events) => {
			events[FIELD[which]] = event;
		},
	);
}
