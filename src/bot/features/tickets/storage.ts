// The ticket settings: one JSON value in the guild's settings row (the `ticket` column).

import GuildRow from "../../../db/guild-row";
import {
	allowedMentions,
	arrayOf,
	boolean,
	messageRef,
	number,
	object,
	readStored,
	recordOf,
	string,
	unknown,
	type Check,
} from "../../../db/stored-json";
import type { AllowedMentions } from "../../../lib/allowed-mentions";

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
		logs?: { uploads_2?: string; pretty: string };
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

const CHECK: Check<TicketConfig> = object({
	main: object(
		{},
		{
			category: string,
			invitation: messageRef,
			joinmsg: string,
			joinmsgMentions: allowedMentions,
			joinmsgDesign: arrayOf(unknown),
			logs: object({ pretty: string }, { uploads_2: string }),
			transcripts: string,
			autoclose: number,
			deletetime: number,
			ping: string,
			pingMentions: allowedMentions,
			enable_assignment: boolean,
			messages: recordOf(string),
			creator_cannot_close: boolean,
			dm_on_close: boolean,
			question: string,
			button: messageRef,
		},
	),
});

const read = (stored: unknown, guildId: string): TicketConfig =>
	readStored(stored, CHECK, ticketDefault(), "guilds.ticket", guildId);

export async function ticketConfig(guildId: string): Promise<TicketConfig> {
	return read(await new GuildRow(guildId).get("ticket"), guildId);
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
		(stored) => read(stored, guildId),
		(config) => {
			change(config.main);
			return config;
		},
	);
}
