// pinbottom's settings: per channel in the guild's `channel_options` JSON (its text or design,
// what it may ping, the copy last posted).

import GuildRow from "../../../db/guild-row";
import {
	allowedMentions,
	arrayOf,
	object,
	readStored,
	recordOf,
	string,
	unknown,
} from "../../../db/stored-json";
import type { AllowedMentions } from "../../../lib/allowed-mentions";
import { ownGet } from "../../../lib/safekeys";

export type Pinbottom = {
	pinBottom?: string;
	/** what `pinBottom` may ping, decided when it was set; unset for older configs */
	pinBottomMentions?: AllowedMentions;
	/** a fancy message (design.ts); `pinBottom` then holds its texts, one per line */
	pinBottomDesign?: unknown[];
	/** the copy last posted (the misspelling is the stored JSON key) */
	lastestPinBottom?: string;
};

type Channels = { [channel: string]: Pinbottom };

const CHECK = recordOf<Pinbottom>(
	object(
		{},
		{
			pinBottom: string,
			pinBottomMentions: allowedMentions,
			pinBottomDesign: arrayOf(unknown),
			lastestPinBottom: string,
		},
	),
);

const read = (stored: unknown, guildId: string): Channels =>
	readStored(stored, CHECK, {}, "guilds.channel_options", guildId);

const channels = async (guildId: string): Promise<Channels> =>
	read(await new GuildRow(guildId).get("channel_options"), guildId);

export async function pinbottomOf(
	guildId: string,
	channelId: string,
): Promise<Pinbottom | undefined> {
	return ownGet(await channels(guildId), channelId);
}

/** Every channel with a message kept at its bottom. */
export async function allPinbottoms(
	guildId: string,
): Promise<{ channel: string; pin: Pinbottom }[]> {
	const all = await channels(guildId);
	return Object.keys(all).flatMap((channel) => {
		const pin = ownGet(all, channel);
		return pin?.pinBottom ? [{ channel, pin }] : [];
	});
}

/** Changes the channel's settings, in one locked change (GuildRow.updateJson). */
export async function updatePinbottom(
	guildId: string,
	channelId: string,
	change: (p: Pinbottom) => void,
): Promise<void> {
	await new GuildRow(guildId).updateJson(
		"channel_options",
		(stored) => read(stored, guildId),
		(all) => {
			const p = ownGet(all, channelId) ?? {};
			change(p);
			all[channelId] = p;
		},
	);
}
