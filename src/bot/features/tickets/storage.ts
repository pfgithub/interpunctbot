// The ticket settings: one JSON value in the guild's settings row (the `ticket` column).

import GuildRow, { tryParse } from "../../../db/guild-row";
import type { AllowedMentions } from "../../../lib/mentions";

export type TicketMessageType =
	// clicking the join button when you already have a ticket
	| "doublejoin"
	// assigning the ticket to yourself
	| "selfassign";
export type TicketConfig = {
	main: {
		/// category id
		category?: string;
		/// message id (globally unique but channel is included for resolution if necessary)
		invitation?: { channel: string; message: string };
		joinmsg?: string;
		/** What `joinmsg` may ping, decided when it was set (mentionsSetterCanSend). Unset for older configs. */
		joinmsgMentions?: AllowedMentions;
		/** a fancy welcome message (design.ts); `joinmsg` then holds its texts, one per line */
		joinmsgDesign?: unknown[];
		logs?: { uploads_2: undefined | string; pretty: string };
		transcripts?: string;
		/// autodelete ms
		autoclose?: number;
		/// time to delete ms
		deletetime?: number;
		ping?: string;
		/** What `ping` may ping, decided when it was set (mentionsSetterCanSend). Unset for older configs. */
		pingMentions?: AllowedMentions;
		enable_assignment?: boolean;
		// {Mention} is mention, {Name} is name
		messages?: { [key in TicketMessageType]?: string };

		creator_cannot_close?: boolean; // double negative, enjoyable
		dm_on_close?: boolean;
		/** asked in a form when a member opens a ticket; the answer starts the ticket */
		question?: string;
		/** the Open a ticket button the ticket panel posted last */
		button?: { channel: string; message: string };
	};
};

/** The ticket settings of a server that hasn't set any. */
const ticketDefault = (): TicketConfig => ({
	main: {
		dm_on_close: true, // defaults to true if tickets haven't been configured
	},
});

export async function ticketConfig(guildId: string): Promise<TicketConfig> {
	return await new GuildRow(guildId).getJson("ticket", ticketDefault());
}

/** Whether the server has ever set a ticket setting. */
export async function ticketsConfigured(guildId: string): Promise<boolean> {
	return (await new GuildRow(guildId).get("ticket")) != null;
}

/** undefined removes every ticket setting (`ticket disable`). */
export async function setTicketConfig(
	guildId: string,
	config: TicketConfig | undefined,
): Promise<void> {
	await new GuildRow(guildId).setJson("ticket", config);
}

/**
 * Changes the main settings, keeping the rest, in one locked change (GuildRow.updateJson);
 * returns every setting after it.
 */
export async function updateTicketConfig(
	guildId: string,
	change: (main: TicketConfig["main"]) => void,
): Promise<TicketConfig> {
	return await new GuildRow(guildId).updateJson(
		"ticket",
		(stored) => tryParse(stored, ticketDefault()),
		(config) => {
			change(config.main);
			return config;
		},
	);
}
