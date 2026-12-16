// What the bot and the edge report while they run (src/observability/test-events.ts): received
// over a unix socket, and waited for.

import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import type { FakeDiscord } from "../fake-discord.ts";
import { ownGet } from "../../src/lib/safekeys.ts";
import type { TestEvent } from "../../src/observability/test-events.ts";

/** An event from the bot or the edge (src/observability/test-events.ts), with the sending process. */
export type ReceivedEvent = TestEvent & { pid: number };

/** Which events `waitForEvent` waits for: the fields an event must have, or a test. */
export type EventMatch<E extends TestEvent["event"]> =
	| ({ event: E } & Partial<Extract<TestEvent, { event: E }>>)
	| ((e: ReceivedEvent) => boolean);

/** Which of the events to wait for: from event index `from` on (default all), the `count`th (default 1). */
export type WaitOptions = { timeout?: number; from?: number; count?: number };

/** What the bot and the edge report (src/observability/test-events.ts), as they report it. */
export type Events = {
	socket: string;
	received: ReceivedEvent[];
	/** called after each batch of events and when the bot exits */
	listeners: Set<() => void>;
	close(): Promise<void>;
};

/**
 * The socket each bot and edge process connects to and writes its events to, as JSON
 * lines. A message the bot reports handled is passed on to the fake (discord.barrier).
 */
export async function listenForEvents(
	configDir: string,
	discord: FakeDiscord,
): Promise<Events> {
	const socket = path.join(configDir, "events.sock");
	const received: ReceivedEvent[] = [];
	const listeners = new Set<() => void>();
	const server = net.createServer((conn) => {
		let buffered = "";
		conn.on("data", (chunk) => {
			buffered += chunk.toString();
			for (
				let nl = buffered.indexOf("\n");
				nl >= 0;
				nl = buffered.indexOf("\n")
			) {
				const e = JSON.parse(buffered.slice(0, nl)) as ReceivedEvent;
				buffered = buffered.slice(nl + 1);
				received.push(e);
				if (e.event === "messageHandled")
					discord.messageHandled(e.channel, e.message);
				else if (e.event === "gatewayEventHandled")
					discord.gatewayEventHandled(e.seq);
			}
			for (const l of listeners) l();
		});
		// a process that exits mid-line: its partial event is dropped
		conn.on("error", () => {});
	});
	await new Promise<void>((resolve) => server.listen(socket, resolve));
	return {
		socket,
		received,
		listeners,
		close: () => new Promise((resolve) => server.close(() => resolve())),
	};
}

/**
 * The `count`th event from `from` on that `match`es, once the bot sends it; rejected when
 * the bot exits first or after `timeout`, with the end of its output.
 */
export function waitForEvent(
	events: Events,
	match: EventMatch<TestEvent["event"]>,
	waitOpts: WaitOptions = {},
	bot: { exited: () => number | null | undefined; output: () => string },
): Promise<ReceivedEvent> {
	const { timeout = 20_000, from = 0, count = 1 } = waitOpts;
	const received = events.received;
	const matches =
		typeof match === "function"
			? match
			: (e: ReceivedEvent) =>
					Object.entries(match).every(
						([k, v]) =>
							JSON.stringify(
								ownGet(e as Record<string, unknown>, k),
							) === JSON.stringify(v),
					);
	const describe =
		typeof match === "function"
			? "a matching event"
			: JSON.stringify(match);
	return new Promise((resolve, reject) => {
		const check = () => {
			const found = received.slice(from).filter(matches);
			if (found.length >= count) {
				done();
				resolve(found[count - 1]!);
			} else if (bot.exited() !== undefined) {
				done();
				reject(
					new Error(
						`bot exited (code ${bot.exited()}) before sending ${describe}\n--- bot output (tail) ---\n${bot.output().slice(-4000)}`,
					),
				);
			}
		};
		const timer = setTimeout(() => {
			done();
			reject(
				new Error(
					`bot did not send ${count}× ${describe} within ${timeout}ms\n--- bot output (tail) ---\n${bot.output().slice(-4000)}`,
				),
			);
		}, timeout);
		const done = () => {
			clearTimeout(timer);
			events.listeners.delete(check);
		};
		events.listeners.add(check);
		check();
	});
}

/**
 * Whether `root`'s build reports its events (src/observability/test-events.ts). A demo's
 * older ref doesn't: `eventsFromOutput` reads the few startBot waits for from what it prints.
 */
export function reportsEvents(root: string): boolean {
	return fs.existsSync(
		path.join(root, "built", "src", "observability", "test-events.js"),
	);
}

/**
 * For a build that doesn't report events: the lines a process prints that stand for the
 * events startBot waits for, added to `events` as they appear in `output` (all it printed).
 * Returns the function to call with each new output.
 */
export function eventsFromOutput(
	events: Events,
	pid: () => number,
	lines: [RegExp, ...TestEvent[]][],
): (output: string) => void {
	const seen = new Map<RegExp, number>();
	return (output) => {
		let added = false;
		for (const [re, ...evs] of lines) {
			const flags = re.flags.includes("g") ? re.flags : re.flags + "g";
			const count =
				output.match(new RegExp(re.source, flags))?.length ?? 0;
			for (let i = seen.get(re) ?? 0; i < count; i++)
				for (const e of evs) {
					events.received.push({ ...e, pid: pid() });
					added = true;
				}
			seen.set(re, count);
		}
		if (added) for (const l of events.listeners) l();
	};
}
