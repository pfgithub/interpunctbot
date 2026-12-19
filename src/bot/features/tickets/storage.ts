// The ticket settings: one JSON value in the guild's settings row (the `ticket` column).

import { GuildRow } from "../../../db/guild-row";
import {
	allowedMentions,
	arrayOf,
	boolean,
	jsonSetting,
	messageRef,
	number,
	object,
	snowflake,
	string,
	unknown,
	type Infer,
} from "../../../db/stored-json";
import type { SetupCount } from "../../../observability/db-stats";

/** The texts a server can change, by kind (`messages.ts` has their defaults). */
const TEXTS = object(
	{},
	{
		/** opening a ticket when you already have one */
		alreadyOpen: string,
		/** claiming the ticket */
		claimed: string,
	},
);
export type TicketTextKind = keyof Infer<typeof TEXTS>;

/** The ticket settings; also the ticket panel's stored state (panel.ts). */
export const TICKET_CONFIG = object(
	{},
	{
		/** the category the ticket channels are made in */
		category: snowflake.channel,
		/** the message whose reactions open a ticket (set up before the button) */
		invitation: messageRef,
		/** the invitation's reactions no longer open tickets (the panel's Stop) */
		invitationStopped: boolean,
		/** the message the ticket starts with */
		welcome: string,
		/** what `welcome` may ping, decided when it was set; unset: whatever it mentions */
		welcomeMentions: allowedMentions,
		/**
		 * a design for the welcome message (design.ts); `welcome` then holds its texts, one per
		 * line. Without one, `welcome` may be a design code that doesn't read, kept as it was
		 * typed (messages.ts welcomeProblem)
		 */
		welcomeDesign: arrayOf(unknown),
		/** the logs channel: a line when a ticket opens, closes or is reopened (set up before the panel) */
		logsChannel: snowflake.channel,
		/** the logs channel gets nothing (the panel's Stop) */
		logsStopped: boolean,
		/** the channel every ticket message is copied to */
		transcripts: snowflake.channel,
		/**
		 * a forum channel where each ticket opened while it's set gets a post its messages
		 * are copied to (alongside `transcripts`, if set); the post is in the ticket's topic
		 */
		transcriptsForum: snowflake.channel,
		/** ms after which a ticket nobody wrote in closes */
		autoclose: number,
		/**
		 * the autoclose also closes a ticket nobody wrote in for `autoclose` ms, whoever
		 * wrote before (any message but the bot's starts the time again)
		 */
		autocloseInactive: boolean,
		/** ms a closed ticket's channel stays before it's deleted */
		deleteAfter: number,
		/** the staff roles: they see the category, and are pinged when the member first writes */
		staff: arrayOf(snowflake.role),
		/** a staff ping text the old bot's `ticket ping` set: sent in place of the staff's mentions */
		ping: string,
		/** what the staff ping may ping, decided when it was set; unset: whatever it mentions */
		pingMentions: allowedMentions,
		/** staff can claim a ticket (Claim, 📝) */
		claiming: boolean,
		/** {Mention} is the member's mention, {Name} their name */
		texts: TEXTS,
		/** members can't close their own ticket once they wrote in it */
		creatorCannotClose: boolean,
		/** the member gets a direct message when their ticket closes */
		dmOnClose: boolean,
		/** asked in a form when a member opens a ticket; the answer starts the ticket */
		question: string,
		/** the Open a ticket button the ticket panel posted last */
		button: messageRef,
		/**
		 * the Open a ticket form as it was last sent when its message couldn't be posted (the
		 * box's text and the button's label as typed, and the channel chosen): the form opens
		 * with it until a message is posted
		 */
		unposted: object(
			{ text: string, label: string },
			{ channel: snowflake.channel },
		),
	},
);
export type TicketConfig = Infer<typeof TICKET_CONFIG>;

/** The ticket settings of a server that hasn't set any. */
const setting = jsonSetting("ticket", TICKET_CONFIG, () => ({
	dmOnClose: true,
}));

export const loadTicketConfig = (guildId: string): Promise<TicketConfig> =>
	setting.load(guildId);

/** Whether the server has ever set a ticket setting. */
export async function hasTicketSettings(guildId: string): Promise<boolean> {
	return (await new GuildRow(guildId).load("ticket")) != null;
}

/** undefined removes every ticket setting (Turn tickets off). */
export const saveTicketConfig = (
	guildId: string,
	value: TicketConfig | undefined,
): Promise<void> => setting.save(guildId, value);

/** Changes the settings, keeping the rest, in one locked change; returns them all. */
export function updateTicketConfig(
	guildId: string,
	change: (config: TicketConfig) => void,
): Promise<TicketConfig> {
	return setting.update(guildId, (config) => {
		change(config);
		return config;
	});
}

/** For the product stats: a server that has set any ticket setting. */
export const ticketSetup: SetupCount = {
	column: "ticket",
	features: ["ticket"],
	count: () => ({ features: ["ticket"] }),
};
