// The welcome and goodbye messages: one JSON object in the guild's row (`member_messages`,
// its `welcome` and `goodbye`).

import {
	allowedMentions,
	arrayOf,
	jsonSetting,
	literal,
	number,
	object,
	snowflake,
	string,
	unknown,
	type Infer,
} from "../../../db/stored-json";
import type { SetupCount } from "../../../observability/db-stats";

/**
 * A message is posted when it has a text and a channel and isn't turned off; without either
 * it's off, and the panel keeps what it has to show and edit again. A text that can't be posted (a design code
 * that doesn't read, or too long: member-message.ts textProblem) is kept as it was typed.
 */
const MESSAGE = object(
	{
		/** the text; with a design, the design's texts one per line */
		message: string,
	},
	{
		channel: snowflake.channel,
		/** posted in the server's system channel, wherever that is (an older bot's setting) */
		inSystemChannel: literal(true),
		/** what `message` may ping, decided when it was set; unset for older settings */
		mentions: allowedMentions,
		/** a fancy message made on the website (components v2 JSON, checked when read) */
		design: arrayOf(unknown),
		/**
		 * members it couldn't be posted for since it last was (or was last saved), when
		 * the first of them joined or left (ms), and whether Discord refused the last one
		 * although my permissions looked right
		 */
		missed: object(
			{ count: number, since: number },
			{ refused: literal(true) },
		),
		/**
		 * whoever saved it last can't send messages in its channel themselves, so it isn't
		 * posted there for them until someone who can saves it
		 */
		setterCantPost: literal(true),
		/** turned off on the panel: its channel and text are kept for turning it on again */
		paused: literal(true),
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

/**
 * Sets one of the two, in one locked change, keeping whether it's turned off (the form
 * doesn't change that); undefined unsets it.
 */
export function saveMemberMessage(
	guildId: string,
	which: Which,
	message: MemberMessage | undefined,
): Promise<void> {
	return setting.update(guildId, (all) => {
		const paused = all[which]?.paused;
		if (message) all[which] = { ...message, ...(paused ? { paused } : {}) };
		else delete all[which];
	});
}

/** Turns one of the two off or on again, keeping its channel and text. */
export function setMemberMessagePaused(
	guildId: string,
	which: Which,
	paused: boolean,
): Promise<void> {
	return setting.update(guildId, (all) => {
		const m = all[which];
		if (!m) return;
		if (paused) m.paused = true;
		else delete m.paused;
	});
}

/**
 * After a member joined or left: counts them as missed (`refused`: Discord refused the
 * post, though my permissions looked right), or forgets the missed ones (`posted`).
 * Saving the message from the panel forgets them too.
 */
export function noteMissed(
	guildId: string,
	which: Which,
	now: number,
	outcome: "missed" | "refused" | "posted",
): Promise<void> {
	return setting.update(guildId, (all) => {
		const m = all[which];
		if (!m) return;
		if (outcome === "posted") delete m.missed;
		else
			m.missed = {
				count: (m.missed?.count ?? 0) + 1,
				since: m.missed?.since ?? now,
				...(outcome === "refused" ? { refused: true as const } : {}),
			};
	});
}

/**
 * For the product stats: each message that is on (it has a text and a place to go, and
 * isn't turned off).
 */
export const memberMessagesSetup: SetupCount = {
	column: "member_messages",
	features: ["welcome", "goodbye"],
	count(stored, guildId) {
		const messages = setting.read(stored, guildId);
		return {
			features: (["welcome", "goodbye"] as const).filter((which) => {
				const m = messages[which];
				return (
					!!m?.message &&
					!m.paused &&
					(!!m.channel || !!m.inSystemChannel)
				);
			}),
		};
	},
};
