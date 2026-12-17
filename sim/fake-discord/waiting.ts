// Waiting for the bot: for a REST call it makes (the call log is the FakeDiscord's), for it
// to finish handling the messages delivered to a channel (the barrier), and for it to answer
// what happened and go quiet (waitForBot, the way a flow step and some tests decide a step is
// done).

import type { FakeDiscord } from "../fake-discord.ts";
import type { FakeChannel } from "./world.ts";
import type { RecordedCall } from "./protocol.ts";
import { ROUTES } from "./route-names.ts";
import { textOf } from "./text.ts";
import { sleep } from "../../src/lib/sleep.ts";

/** Wait for a REST call matching `pred` (including ones already made since `after`, a mark()). */
export function waitForCall(
	fake: FakeDiscord,
	pred: (c: RecordedCall) => boolean,
	opts: { timeout?: number; after?: number } = {},
): Promise<RecordedCall> {
	const after = opts.after ?? 0;
	const ok = (c: RecordedCall) => c.index >= after && pred(c);
	const existing = fake.calls.find(ok);
	if (existing) return Promise.resolve(existing);
	const timeout = opts.timeout ?? 10_000;
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => {
			fake.off("call", onCall);
			reject(
				new Error(
					`fake-discord: timed out after ${timeout}ms waiting for a REST call.\nCalls seen:\n` +
						fake.calls
							.filter((c) => c.index >= after)
							.map(
								(c) => `  ${c.method} ${c.path} -> ${c.status}`,
							)
							.join("\n"),
				),
			);
		}, timeout);
		const onCall = (c: RecordedCall) => {
			if (!ok(c)) return;
			clearTimeout(timer);
			fake.off("call", onCall);
			resolve(c);
		};
		fake.on("call", onCall);
	});
}

export type BotMessageOptions = {
	after?: number;
	timeout?: number;
	/** the message's content matches */
	match?: RegExp;
	/** its whole text matches: the content and every text display of its layout (textOf) */
	matchText?: RegExp;
};

/** Bot posts a message in `channel` (optionally whose content or text matches). */
export function waitForBotMessage(
	fake: FakeDiscord,
	channel: FakeChannel,
	opts: BotMessageOptions = {},
): Promise<RecordedCall> {
	return waitForCall(
		fake,
		(c) =>
			c.route === ROUTES.postMessage &&
			c.params.channel === channel.id &&
			(!opts.match || opts.match.test(c.body?.content ?? "")) &&
			(!opts.matchText || opts.matchText.test(textOf(c.body))),
		opts,
	);
}

/**
 * Each channel's delivered messages the bot hasn't finished handling yet: the gateway adds
 * one when it delivers a MESSAGE_CREATE, the bot's messageHandled event
 * (sim/start-bot.ts) removes it, and barrier() waits for none to be left.
 */
export class MessageHandling {
	private readonly unhandled = new Map<string, Set<string>>();
	private readonly listeners = new Set<() => void>();

	/**
	 * `echoPending`: whether the gateway still holds a MESSAGE_CREATE for the channel, going
	 * out next tick (the echo of a message the bot just sent there).
	 */
	constructor(private readonly echoPending: (channelId: string) => boolean) {}

	/** A MESSAGE_CREATE went out to the bot. */
	delivered(channelId: string, messageId: string): void {
		const unhandled = this.unhandled.get(channelId) ?? new Set();
		unhandled.add(messageId);
		this.unhandled.set(channelId, unhandled);
	}

	/** The bot finished handling a message. */
	handled(channelId: string, messageId: string): void {
		const unhandled = this.unhandled.get(channelId);
		if (!unhandled?.delete(messageId)) return;
		if (!unhandled.size) this.unhandled.delete(channelId);
		for (const l of this.listeners) l();
	}

	/** Whether every message delivered to the channels `counts` takes has been handled. */
	idle(counts: (channelId: string) => boolean = () => true): boolean {
		for (const channelId of this.unhandled.keys())
			if (counts(channelId)) return false;
		return true;
	}

	/** See FakeDiscord.barrier. */
	barrier(channel: { id: string }, timeout: number): Promise<void> {
		return new Promise((resolve, reject) => {
			const check = () => {
				if (this.unhandled.has(channel.id)) return;
				if (this.echoPending(channel.id)) return;
				done();
				resolve();
			};
			const timer = setTimeout(() => {
				done();
				reject(
					new Error(
						`fake-discord: the bot didn't finish handling the messages in ${channel.id} within ${timeout}ms`,
					),
				);
			}, timeout);
			const done = () => {
				clearTimeout(timer);
				this.listeners.delete(check);
			};
			this.listeners.add(check);
			check();
		});
	}
}

/**
 * Gateway events other than MESSAGE_CREATE delivered to the bot and not yet handled, by
 * sequence number: the gateway adds one when it delivers it, the bot's gatewayEventHandled
 * event (sim/start-bot.ts) removes it, and eventsHandled() waits for none to be
 * left.
 */
export class EventHandling {
	/** sequence number -> the guild the event belongs to (none: a DM or the bot's own) */
	private readonly unhandled = new Map<number, string | undefined>();
	private readonly listeners = new Set<() => void>();

	/** An event of `guildId` went out to the bot. */
	delivered(seq: number, guildId: string | undefined): void {
		this.unhandled.set(seq, guildId);
	}

	/** The bot finished handling an event. */
	handled(seq: number): void {
		if (!this.unhandled.delete(seq)) return;
		for (const l of this.listeners) l();
	}

	/** Whether every event delivered of the guilds `counts` takes has been handled. */
	idle(
		counts: (guildId: string | undefined) => boolean = () => true,
	): boolean {
		for (const guildId of this.unhandled.values())
			if (counts(guildId)) return false;
		return true;
	}

	/** See FakeDiscord.eventsHandled. */
	settled(
		timeout: number,
		counts: (guildId: string | undefined) => boolean = () => true,
	): Promise<void> {
		// the events delivered so far; later ones don't hold the wait up
		const waiting = new Set(
			[...this.unhandled].flatMap(([seq, guildId]) =>
				counts(guildId) ? [seq] : [],
			),
		);
		return new Promise((resolve, reject) => {
			const check = () => {
				for (const seq of waiting)
					if (!this.unhandled.has(seq)) waiting.delete(seq);
				if (waiting.size) return;
				done();
				resolve();
			};
			const timer = setTimeout(() => {
				done();
				reject(
					new Error(
						`fake-discord: the bot didn't finish handling gateway events ${[...waiting].join(", ")} within ${timeout}ms`,
					),
				);
			}, timeout);
			const done = () => {
				clearTimeout(timer);
				this.listeners.delete(check);
			};
			this.listeners.add(check);
			check();
		});
	}
}

/** How long a wait gives up after, unless the options say otherwise. */
export const MAX_WAIT_MS = 15_000;

export type WaitOptions = {
	/**
	 * how long the bot must stay idle (FakeDiscord.botBusy) to count as done: what it starts
	 * that long after its handlers finished is not waited for
	 */
	settleMs?: number;
	/** give up after this long */
	maxMs?: number;
};

/**
 * Wait until the bot has finished what happened so far and stays idle: it has handled every
 * message and gateway event delivered to it (their handlers and the work they started in
 * the background), no echo of its own actions waits to go out, and none of its REST calls
 * is in flight. The settle time grows with the fake's latency.
 */
export async function waitForBot(
	discord: FakeDiscord,
	opts: WaitOptions = {},
): Promise<{ timedOut: boolean }> {
	const lat = discord.latency.restMs + discord.latency.gatewayMs;
	const settleMs = opts.settleMs ?? 20 + 2 * lat;
	const maxMs = opts.maxMs ?? MAX_WAIT_MS;
	const start = Date.now();
	let idleSince: number | undefined;
	let count = discord.calls.length;
	for (;;) {
		const now = Date.now();
		if (discord.botBusy() || discord.calls.length !== count) {
			count = discord.calls.length;
			idleSince = undefined;
		} else {
			idleSince ??= now;
			if (now - idleSince >= settleMs) return { timedOut: false };
		}
		if (now - start >= maxMs) return { timedOut: true };
		await sleep(2);
	}
}
