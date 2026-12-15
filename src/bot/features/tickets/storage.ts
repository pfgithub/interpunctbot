// The ticket settings: one JSON value in the guild's settings row (the `ticket` column).

import GuildRow from "../../../db/guild-row";
import {
	allowedMentions,
	arrayOf,
	boolean,
	jsonSetting,
	messageRef,
	number,
	object,
	string,
	unknown,
	type Infer,
} from "../../../db/stored-json";

/** The texts a server can change, by kind (`messages.ts` has their defaults). */
const MESSAGES = object(
	{},
	{
		/** opening a ticket when you already have one */
		doublejoin: string,
		/** assigning the ticket to yourself */
		selfassign: string,
	},
);
export type TicketMessageType = keyof Infer<typeof MESSAGES>;

const CONFIG = object({
	main: object(
		{},
		{
			/** the category the ticket channels are made in */
			category: string,
			/** the message whose reactions open a ticket */
			invitation: messageRef,
			/** the welcome message the ticket starts with */
			joinmsg: string,
			/** what `joinmsg` may ping, decided when it was set; unset for older configs */
			joinmsgMentions: allowedMentions,
			/** a fancy welcome message (design.ts); `joinmsg` then holds its texts, one per line */
			joinmsgDesign: arrayOf(unknown),
			/** the channel each closed ticket's log goes to */
			logs: object({ pretty: string }, { uploads_2: string }),
			/** the channel every ticket message is copied to */
			transcripts: string,
			/** ms after which a ticket nobody wrote in closes */
			autoclose: number,
			/** ms a closed ticket's channel stays before it's deleted */
			deletetime: number,
			/** the staff ping when the member first writes */
			ping: string,
			/** what `ping` may ping, decided when it was set; unset for older configs */
			pingMentions: allowedMentions,
			enable_assignment: boolean,
			/** {Mention} is the member's mention, {Name} their name */
			messages: MESSAGES,
			/** members can't close their own ticket */
			creator_cannot_close: boolean,
			/** the member gets a direct message when their ticket closes */
			dm_on_close: boolean,
			/** asked in a form when a member opens a ticket; the answer starts the ticket */
			question: string,
			/** the Open a ticket button the ticket panel posted last */
			button: messageRef,
		},
	),
});
export type TicketConfig = Infer<typeof CONFIG>;

/** The ticket settings of a server that hasn't set any. */
const setting = jsonSetting("ticket", CONFIG, () => ({
	main: { dm_on_close: true },
}));

export const loadTicketConfig = (guildId: string): Promise<TicketConfig> =>
	setting.load(guildId);

/** Whether the server has ever set a ticket setting. */
export async function hasTicketSettings(guildId: string): Promise<boolean> {
	return (await new GuildRow(guildId).get("ticket")) != null;
}

/** undefined removes every ticket setting (Turn tickets off). */
export const saveTicketConfig = (
	guildId: string,
	value: TicketConfig | undefined,
): Promise<void> => setting.save(guildId, value);

/** Changes the main settings, keeping the rest, in one locked change; returns them all. */
export function updateTicketConfig(
	guildId: string,
	change: (main: TicketConfig["main"]) => void,
): Promise<TicketConfig> {
	return setting.update(guildId, (all) => {
		change(all.main);
		return all;
	});
}
