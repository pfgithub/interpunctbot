// Autodelete rules in channels where the bot can't delete messages (it lacks Manage
// Messages, or can't see the channel). Usually the server took the permission away instead
// of removing the rule; every delete would fail. So, per rule and channel:
//
// - The caller checks the bot's permissions in the channel before queueing a delete (from
//   the gateway cache: the guild's roles, the channel's overwrites and the bot's own member).
// - Denied, not paused yet: the delete is still queued (permission may be back by the time it
//   is due; if not, the failure is an expected result, counted in metrics, not an error
//   report). After PAUSE_AFTER_DENIALS denials in a row spanning at least PAUSE_AFTER_MS,
//   with no allowed match in between, the rule is paused in that channel: stored in the
//   rule (`pausedIn`, shown on its card in the autodelete panel), no more deletes are queued there,
//   and the pending ones are canceled. One short permission blip doesn't pause anything.
// - Paused: matches are skipped without any REST call. The first match where the bot has the
//   permission again resumes the rule there and queues that delete. No DMs to anyone.
//
// The denial counts are per process, in memory (the guild's messages are handled by one
// shard), in the tracker the bot creates (createPauseTracker); a restart starts them over,
// the pause itself is stored.
import {
	type AutodeleteRule,
	type DeleteRule,
	saveRulePaused,
} from "./storage";
import type { TimedEvents } from "../../../jobs/timed-events";
import { logger } from "../../../observability/log";
import * as metrics from "../../../observability/bot-metrics";
import { testEvent } from "../../../observability/test-events";
import type { ChannelId } from "../../../lib/snowflake";
import { MINUTE } from "../../../lib/time-units";
import type { Catalog, Text } from "../../framework";
import { channelMention } from "../../framework/markup";

const log = logger("autodelete");

const PAUSE_AFTER_DENIALS = 5;
const PAUSE_AFTER_MS = 5 * MINUTE;
const MAX_TRACKED = 10_000;

type Denials = {
	count: number;
	windowPassed: boolean;
	timer: NodeJS.Timeout;
	/**
	 * the rule is being paused, or was, in this channel: the rule a message is matched
	 * against may have been read before the pause was stored
	 */
	pausing?: true;
};
/** Whether a match's delete is queued, per rule and channel (canQueueDelete below). */
export type PauseTracker = {
	canQueueDelete: (
		guildId: string,
		rule: DeleteRule,
		channelId: ChannelId,
		canDelete: boolean,
		deps: {
			timedEvents: Pick<TimedEvents, "cancelDeletesInChannel">;
			savePaused?: (paused: boolean) => Promise<boolean>;
		},
	) => Promise<boolean>;
};

/** A tracker with its own denial counts: one per bot process (src/bot/app.ts). */
export function createPauseTracker(): PauseTracker {
	const denials = new Map<string, Denials>();

	function forget(key: string): void {
		const d = denials.get(key);
		if (!d) return;
		clearTimeout(d.timer);
		denials.delete(key);
	}

	/**
	 * Decide whether to queue the delete for a message that matched `rule` in `channelId`.
	 * `canDelete`: whether the bot may delete it there now. A pause is stored with `savePaused`
	 * (the rule's stored pause by default) and cancels the deletes already queued in that
	 * channel (`timedEvents`).
	 */
	async function canQueueDelete(
		guildId: string,
		rule: DeleteRule,
		channelId: ChannelId,
		canDelete: boolean,
		{
			timedEvents,
			savePaused = (paused) =>
				saveRulePaused(guildId, rule.id, channelId, paused),
		}: {
			timedEvents: Pick<TimedEvents, "cancelDeletesInChannel">;
			savePaused?: (paused: boolean) => Promise<boolean>;
		},
	): Promise<boolean> {
		const key = `${guildId}:${rule.id}:${channelId}`;
		const paused = rule.pausedIn.includes(channelId);
		if (canDelete) {
			forget(key);
			if (paused && (await savePaused(false))) {
				metrics.autodeletePermission("resumed");
				log.info("permission back, rule resumed", {
					guild: guildId,
					rule: rule.id,
					channel: channelId,
				});
			}
			return true;
		}
		let d = denials.get(key);
		if (paused || d?.pausing) {
			metrics.autodeletePermission("skipped");
			return false;
		}
		if (!d) {
			if (denials.size >= MAX_TRACKED)
				for (const k of [...denials.keys()]) forget(k);
			const entry: Denials = {
				count: 0,
				windowPassed: false,
				timer: setTimeout(() => {
					entry.windowPassed = true;
				}, PAUSE_AFTER_MS),
			};
			entry.timer.unref?.();
			denials.set(key, (d = entry));
		}
		d.count++;
		if (d.count < PAUSE_AFTER_DENIALS || !d.windowPassed) {
			metrics.autodeletePermission("denied");
			return true;
		}
		// kept, marked, until the permission is back (forget above), so the matches that come
		// before the pause is stored, or are checked against a rule read before it, skip too
		d.pausing = true;
		clearTimeout(d.timer);
		let stored: boolean;
		try {
			stored = await savePaused(true);
		} catch (e) {
			forget(key);
			throw e;
		}
		if (stored) {
			metrics.autodeletePermission("paused");
			const canceled = await timedEvents.cancelDeletesInChannel(
				guildId,
				channelId,
			);
			log.info("no permission to delete, rule paused", {
				guild: guildId,
				rule: rule.id,
				channel: channelId,
				canceled,
			});
			testEvent({ event: "autodeletePaused", canceled });
		}
		return false;
	}

	return { canQueueDelete };
}

/** For a rule list (uxsamples): why and where a rule is paused; undefined if it isn't. */
export function pausedNote(t: Catalog, rule: AutodeleteRule): Text | undefined {
	const channels = rule.type === "delete" ? rule.pausedIn : [];
	if (channels.length === 0) return undefined;
	return t.autodelete.rule.pausedNote(
		t.autodelete.rule.mentions(channels.map(channelMention)),
	);
}
