// What a timed event does (its stored content, read through CONTENT) and running it: an
// autodelete is one REST call; a framework feature's event goes to the framework, which
// finds the feature's timedEvent by its kind (src/bot/framework/timers.ts).

import type { DiscordRest } from "../transport/discord-rest";
import {
	literal,
	object,
	oneOf,
	readStored,
	string,
	unknown,
	type Infer,
} from "../db/stored-json";
import type { EventToRun } from "./timed-events";

const CONTENT = oneOf(
	// an autodelete
	object({
		kind: literal("delete_message"),
		channel_id: string,
		message_id: string,
	}),
	// a framework feature's timed event (src/bot/framework/timers.ts): its kind and data, and
	// the guild (the row's guild_id has it too)
	object({
		kind: literal("feature"),
		event: string,
		guild: string,
		data: unknown,
	}),
);
/** What a timed event does; "corrupted" if its stored content can't be read. */
export type EventContent = Infer<typeof CONTENT> | { kind: "corrupted" };

/** A stored event's content; "corrupted" if it can't be read. */
export function readEventContent(
	stored: unknown,
	guildId: string,
): EventContent {
	return readStored<EventContent>(stored, CONTENT, {
		fallback: { kind: "corrupted" },
		where: "timed_events.event",
		guildId,
	});
}

/** The kind in metrics and error reports: a feature event's own kind. */
export function eventKind(content: EventContent): string {
	return content.kind === "feature" ? content.event : content.kind;
}

/** What runs an event's content: REST for autodeletes, the framework for features' events. */
export type TimedEventRunners = {
	rest: Pick<DiscordRest, "call">;
	feature(
		guildId: string,
		kind: string,
		data: unknown,
		/** when it was due (ms) */
		due: number,
	): Promise<void>;
};

/** Run one event's content; `due`: when it was due (ms). */
export async function runEventContent(
	event: EventToRun,
	due: number,
	run: TimedEventRunners,
): Promise<void> {
	const { content } = event;
	if (content.kind === "delete_message") {
		await run.rest.call("DELETE /channels/:channel/messages/:message", {
			params: {
				channel: content.channel_id,
				message: content.message_id,
			},
		});
	} else if (content.kind === "feature") {
		await run.feature(content.guild, content.event, content.data, due);
	} else {
		throw new Error("unsupported content kind: " + content.kind);
	}
}
