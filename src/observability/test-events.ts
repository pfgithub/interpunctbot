// What the bot and the edge finished doing, for the test harness (tests/harness/start-bot.ts):
// a test waits for an event instead of matching log text, so log lines are free to change.
// Each event is a JSON line on the socket in INTERPUNCT_TEST_EVENTS, which only the harness
// sets: without it testEvent does nothing.

import net from "node:net";
import { env } from "../env";

export type TestEvent =
	/** a bot process is connected and has its guilds */
	| { event: "ready" }
	/** slash command registration finished: synced (or already up to date), or not this process's job */
	| { event: "slashCommandsSynced"; synced: boolean }
	/** the registered commands' ids are read (slash mentions work) */
	| { event: "slashIdsRead"; count: number }
	/** the edge's REST proxy and gateway relay accept connections */
	| { event: "edgeListening" }
	/** the edge's policy refused a bot's REST request (its method and route) or gateway message */
	| {
			event: "edgeRefused";
			where: "proxy" | "gateway";
			reason: string;
			method?: string;
			route?: string;
	  }
	/** the edge dropped a message's pings: the mention cap was reached */
	| { event: "edgeMentionsCapped"; method: string; route: string }
	/** the edge closed a bot process's gateway connection that broke its protocol */
	| { event: "edgeClosedBotConnection"; reason: string }
	/** a bot process disconnected from the edge, which closed its shards */
	| { event: "edgeBotLeft"; shards: number[] }
	/** the bot joined a guild */
	| { event: "guildJoined"; guild: string }
	/** a process compared its shards' stored guilds with READY's; `scheduled` deletions */
	| { event: "guildsReconciled"; shards: number[]; scheduled: number }
	/**
	 * a guild's data is to be deleted: the bot left it, or READY didn't list it (in a dry run,
	 * it would be)
	 */
	| {
			event: "guildDataScheduled";
			guild: string;
			why: "left" | "notInReady" | "notInReadyDryRun";
	  }
	/** scheduling a guild's data deletion failed (it is retried) */
	| { event: "guildDataScheduleFailed"; guild: string }
	/**
	 * a guild's pending data deletion was dropped: the bot rejoined it, Discord says the bot
	 * is still in it, or it was canceled or rescheduled while the bot checked
	 */
	| {
			event: "guildDataKept";
			guild: string;
			why: "rejoined" | "stillMember" | "changedDuringCheck";
	  }
	/** a guild's data was deleted */
	| { event: "guildDataDeleted"; guild: string }
	/** a sweep of the pending deletions finished: `due` were processed, `armed` timers set */
	| { event: "guildDeletionsSwept"; due: number; armed: number }
	/** an error report was stored (reportError's background save finished) */
	| { event: "errorReportSaved"; guild: string; source: string }
	/** old error reports were deleted */
	| { event: "errorReportsPurged"; count: number }
	/** old usage rows were deleted */
	| { event: "usagePurged"; count: number }
	/** an autodelete rule paused for lack of permission; `canceled` deletions were dropped */
	| { event: "autodeletePaused"; canceled: number }
	/** this process ran `count` due timed events; `claims`: the claiming queries it took */
	| { event: "timedEventsRan"; count: number; claims: number }
	/**
	 * an in-memory timed event (due within a minute, never stored) ran in this process, and
	 * whatever it does has finished; `kind` as in metrics. `ok`: it worked or failed in an
	 * expected way; false: it failed and the failure was reported
	 */
	| { event: "memoryTimedEventRan"; guild: string; kind: string; ok: boolean }
	/** completed timed events were deleted */
	| { event: "timedEventsPurged"; count: number }
	/** element rows unused for 90 days were deleted */
	| { event: "elementsPurged"; count: number }
	/** a message was handled: its hooks and its command (if any) have finished */
	| { event: "messageHandled"; channel: string; message: string }
	/**
	 * a gateway event's handlers have run and the work they started in the background has
	 * finished; `seq` is the event's sequence number
	 */
	| { event: "gatewayEventHandled"; type: string; seq: number };

let socket: net.Socket | undefined;

/** Whether the harness listens (outside the tests, never). */
export function testEventsOn(): boolean {
	return env.testEventsSocket !== undefined;
}

/** Tells the harness `e` happened; nothing outside the tests. */
export function testEvent(e: TestEvent): void {
	const at = env.testEventsSocket;
	if (at === undefined) return;
	if (!socket) {
		socket = net.createConnection(at);
		// the harness may be gone (a test that ended): its events don't matter then
		socket.on("error", () => {});
		socket.unref();
	}
	socket.write(JSON.stringify({ ...e, pid: process.pid }) + "\n");
}
