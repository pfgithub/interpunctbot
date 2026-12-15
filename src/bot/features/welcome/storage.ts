// The welcome and goodbye messages: one JSON object in the guild's row (`member_messages`,
// its `welcome` and `goodbye`).

import {
	allowedMentions,
	arrayOf,
	jsonSetting,
	literal,
	object,
	oneOf,
	string,
	unknown,
	type Infer,
} from "../../../db/stored-json";

const MESSAGE = oneOf(
	object(
		{ action: literal("none") },
		{
			// an unfinished or turned-off message the welcome panel keeps (its text, its
			// channel), to show and edit again; nothing is posted
			kept: object(
				{ message: string },
				{
					channel: string,
					mentions: allowedMentions,
					design: arrayOf(unknown),
				},
			),
		},
	),
	object(
		{ action: literal("message"), message: string, channel: string },
		{
			// what `message` may ping, decided when it was set; unset for older configs
			mentions: allowedMentions,
			// a fancy message made on the website (components v2 JSON, checked when
			// read); `message` is then its texts, one per line
			design: arrayOf(unknown),
		},
	),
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

/** Sets one of the two, in one locked change. */
export function saveMemberMessage(
	guildId: string,
	which: Which,
	message: MemberMessage,
): Promise<void> {
	return setting.update(guildId, (all) => {
		all[which] = message;
	});
}
