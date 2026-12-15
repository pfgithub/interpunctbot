import type { DiscordRest } from "../transport/discord-rest";
import type { TimedEventExclSearch } from "./timed-events";

export type EventContent =
	| {
			kind: "delete_message";
			channel_id: string;
			message_id: string;
	  }
	| {
			// a framework feature's timed event (src/bot/framework/timers.ts)
			kind: "feature";
			event: string;
			/** the guild, also in for_guild (rows from before for_guild was text need this one) */
			guild: string;
			data: unknown;
	  }
	| {
			kind: "corrupted";
	  };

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
export async function runTimedEvent(
	event: TimedEventExclSearch,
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
