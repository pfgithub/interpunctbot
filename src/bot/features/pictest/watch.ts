// Watching messages and channels for the picture tests: Message Create in a watched
// channel and Message Update on a watched message are reported in the channel, for
// WATCH_MS.

import { GatewayDispatchEvents } from "discord-api-types/v10";
import { durationFormat } from "../../../lib/duration-format";
import { logger } from "../../../observability/log";
import type { DiscordRest } from "../../../transport/discord-rest";
import type { Core } from "../../../transport/core";
import { describePictures } from "./message-pictures";
import { MINUTE } from "../../../lib/time-units";

const log = logger("picture tests");

/** how long a message or channel is watched for updates */
export const WATCH_MS = 15 * MINUTE;
/** WATCH_MS in words, for the replies */
export const WATCH_FOR = durationFormat(WATCH_MS);

type Watch = {
	reportTo: string;
	label: string;
	until: number;
	last: string;
};

/** The watched messages and channels, which the gateway handlers report on. */
export type Watches = {
	/** reports Message Updates on `messageId` in `reportTo`; `now`: what it holds now */
	watchMessage(
		messageId: string,
		reportTo: string,
		label: string,
		now: string,
	): void;
	/** reports every message sent with a file in the channel until `until` */
	watchChannel(channelId: string, until: number): void;
};

/** a report in the channel: plain text, no pings, no link previews (links in <>) */
async function say(
	rest: DiscordRest,
	channelId: string,
	text: string,
): Promise<void> {
	for (const part of chunks(text, 1900))
		await rest.call("POST /channels/:channel/messages", {
			params: { channel: channelId },
			body: { content: part, allowed_mentions: { parse: [] } },
		});
}

/** the text in parts of at most `size`, split between lines */
function chunks(text: string, size: number): string[] {
	const out: string[] = [];
	let cur = "";
	for (const line of text.split("\n")) {
		if (cur && cur.length + line.length + 1 > size) {
			out.push(cur);
			cur = "";
		}
		cur = cur ? cur + "\n" + line : line;
	}
	if (cur) out.push(cur);
	return out;
}

/** The watch state, with Message Create and Update handlers on the bot's gateway events. */
export function createWatches(core: Core, rest: DiscordRest): Watches {
	const watchedMessages = new Map<string, Watch>();
	const watchedChannels = new Map<string, number>();
	/** Forgets the watches that have ended (on each new one, so the maps stay small). */
	const prune = () => {
		const now = Date.now();
		for (const [id, w] of watchedMessages)
			if (w.until < now) watchedMessages.delete(id);
		for (const [id, until] of watchedChannels)
			if (until < now) watchedChannels.delete(id);
	};
	/** a report that couldn't be posted is only logged: the test goes on */
	const report = (channelId: string, text: string) =>
		void say(rest, channelId, text).catch((e: unknown) =>
			log.warn("report failed", { err: e }),
		);

	const watchMessage: Watches["watchMessage"] = (
		messageId,
		reportTo,
		label,
		now,
	) => {
		prune();
		watchedMessages.set(messageId, {
			reportTo,
			label,
			until: Date.now() + WATCH_MS,
			last: now,
		});
	};

	core.on(GatewayDispatchEvents.MessageCreate, ({ data }) => {
		const until = watchedChannels.get(data.channel_id);
		if (!until || until < Date.now() || !data.attachments.length) return;
		const label = `message ${data.id} from <@${data.author.id}>`;
		const now = describePictures(data).join("\n");
		watchMessage(data.id, data.channel_id, label, now);
		report(
			data.channel_id,
			`🔎 **${label}, when it was sent** (Message Create)\n${now}`,
		);
	});
	core.on(GatewayDispatchEvents.MessageUpdate, ({ data }) => {
		const w = watchedMessages.get(data.id);
		if (!w) return;
		if (w.until < Date.now()) {
			watchedMessages.delete(data.id);
			return;
		}
		const now = describePictures(data).join("\n");
		const changed = now === w.last ? "nothing I show changed" : "changed";
		w.last = now;
		report(
			w.reportTo,
			`🔁 **${w.label}: Message Update** (${changed}, <t:${Math.floor(Date.now() / 1000)}:T>)\n${now}`,
		);
	});

	return {
		watchMessage,
		watchChannel: (channelId, until) => {
			prune();
			watchedChannels.set(channelId, until);
		},
	};
}
