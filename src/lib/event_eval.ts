import * as d from "discord-api-types/v10";
import { core } from "../bot/connection";
import type { TimedEventExclSearch } from "./TimedEventsAt2";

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

type FeatureEventRunner = (
	guildId: string,
	kind: string,
	data: unknown,
	/** when it was due (ms) */
	due: number,
) => Promise<void>;
let runFeatureEvent: FeatureEventRunner | undefined;

/** Set once by the framework (src/bot/framework/runtime.ts). */
export function setFeatureEventRunner(run: FeatureEventRunner): void {
	runFeatureEvent = run;
}

/** `due`: when the event was due (ms). */
export async function callEventInternal(
	event: TimedEventExclSearch,
	due: number,
): Promise<void> {
	const { content } = event;
	if (content.kind === "delete_message") {
		await core.rest.delete(
			d.Routes.channelMessage(content.channel_id, content.message_id),
		);
	} else if (content.kind === "feature") {
		if (!runFeatureEvent) throw new Error("the framework isn't loaded");
		await runFeatureEvent(content.guild, content.event, content.data, due);
	} else {
		throw new Error("unsupported content kind: " + content.kind);
	}
}
