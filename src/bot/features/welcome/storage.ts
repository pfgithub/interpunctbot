// The welcome and goodbye messages: one JSON object in the guild's row (`member_messages`,
// its `welcome` and `goodbye`).

import {
	allowedMentions,
	arrayOf,
	jsonSetting,
	literal,
	object,
	string,
	unknown,
	type Infer,
} from "../../../db/stored-json";

/**
 * A message is posted when it has a text and a channel; without either it's off, and the
 * panel keeps what it has to show and edit again.
 */
const MESSAGE = object(
	{
		/** the text; with a design, the design's texts one per line */
		message: string,
	},
	{
		channel: string,
		/** posted in the server's system channel, wherever that is (an older bot's setting) */
		inSystemChannel: literal(true),
		/** what `message` may ping, decided when it was set; unset for older settings */
		mentions: allowedMentions,
		/** a fancy message made on the website (components v2 JSON, checked when read) */
		design: arrayOf(unknown),
	},
);
export type MemberMessage = Infer<typeof MESSAGE>;

export type Which = "welcome" | "goodbye";

const setting = jsonSetting(
	"member_messages",
	object({}, { welcome: MESSAGE, goodbye: MESSAGE }),
	() => ({}),
);

export async function loadMemberMessage(
	guildId: string,
	which: Which,
): Promise<MemberMessage | undefined> {
	return (await setting.load(guildId))[which];
}

/** Sets one of the two, in one locked change; undefined unsets it. */
export function saveMemberMessage(
	guildId: string,
	which: Which,
	message: MemberMessage | undefined,
): Promise<void> {
	return setting.update(guildId, (all) => {
		if (message) all[which] = message;
		else delete all[which];
	});
}
