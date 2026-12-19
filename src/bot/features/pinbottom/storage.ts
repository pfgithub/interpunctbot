// pinbottom's settings: per channel, in the guild's `pinbottom` JSON column. A channel's
// entry has the message kept at its bottom (text, or a design's texts with the design), what
// it may ping, the wait between copies, and the copy posted last. A text that can't be posted (a design code that
// doesn't read, or too long) is kept as it was typed, and isn't posted (repost.ts).

import type { NotPromise } from "../../../db/guild-row";
import {
	allowedMentions,
	arrayOf,
	jsonSetting,
	literal,
	number,
	object,
	recordOf,
	snowflake,
	string,
	unknown,
	type Infer,
} from "../../../db/stored-json";
import { nullProto, ownGet } from "../../../lib/safekeys";
import type { ChannelId } from "../../../lib/snowflake";
import type { SetupCount } from "../../../observability/db-stats";

const PIN = object(
	{},
	{
		/** the text, or a design's texts one per line */
		message: string,
		/** what `message` may ping, decided when it was set; unset for older configs */
		mentions: allowedMentions,
		/** a fancy message (design.ts) */
		design: arrayOf(unknown),
		/** seconds between copies at least (unset: DEFAULT_WAIT_SECONDS) */
		waitSeconds: number,
		/** the id of the copy posted last */
		lastCopy: snowflake.message,
		/**
		 * whoever saved it last can't send messages in the channel themselves, so it isn't
		 * posted there for them until someone who can saves it
		 */
		setterCantPost: literal(true),
	},
);
export type Pinbottom = Infer<typeof PIN>;

/** The waits between copies a channel can choose, in seconds. */
export const WAIT_CHOICES = [5, 10, 30, 60, 5 * 60, 15 * 60, 60 * 60] as const;
export const DEFAULT_WAIT_SECONDS = 5;

/** The channel's wait between copies, in seconds: a stored one if it is one of the choices. */
export function waitOf(p: Pinbottom): number {
	const w = p.waitSeconds;
	return w !== undefined && (WAIT_CHOICES as readonly number[]).includes(w)
		? w
		: DEFAULT_WAIT_SECONDS;
}

const setting = jsonSetting("pinbottom", recordOf(PIN), () =>
	nullProto<Record<string, Pinbottom>>({}),
);

export async function loadPinbottom(
	guildId: string,
	channelId: string,
): Promise<Pinbottom | undefined> {
	return ownGet(await setting.load(guildId), channelId);
}

/** Every channel with a message kept at its bottom. */
export async function loadAllPinbottoms(
	guildId: string,
): Promise<{ channel: ChannelId; pin: Pinbottom & { message: string } }[]> {
	const all = await setting.load(guildId);
	// the setting is keyed by channel id
	return (Object.keys(all) as ChannelId[]).flatMap((channel) => {
		const pin = ownGet(all, channel);
		return pin?.message
			? [{ channel, pin: { ...pin, message: pin.message } }]
			: [];
	});
}

/** Changes the channel's settings, in one locked change; a channel left with none is dropped. */
export function updatePinbottom<R>(
	guildId: string,
	channelId: string,
	change: (p: Pinbottom) => NotPromise<R>,
): Promise<R> {
	return setting.update(guildId, (all) => {
		const p = ownGet(all, channelId) ?? {};
		const result = change(p);
		if (Object.keys(p).length) all[channelId] = p;
		else delete all[channelId];
		return result;
	});
}

/** For the product stats: a server with a message kept at the bottom of any channel. */
export const pinbottomSetup: SetupCount = {
	column: "pinbottom",
	features: ["pinbottom"],
	count(stored, guildId) {
		const all = setting.read(stored, guildId);
		const any = Object.values(all).some((p) => p.message);
		return { features: any ? ["pinbottom"] : [] };
	},
};
