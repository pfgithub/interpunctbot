// Waiting for the bot: for a REST call it makes (the call log is the FakeDiscord's), and
// for it to finish handling the messages delivered to a channel (the barrier).

import type { FakeDiscord } from "../fake-discord.ts";
import type { FakeChannel } from "./world.ts";
import type { RecordedCall } from "./protocol.ts";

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

/** Bot posts a message in `channel` (optionally whose content matches). */
export function waitForBotMessage(
	fake: FakeDiscord,
	channel: FakeChannel,
	opts: { after?: number; timeout?: number; match?: RegExp } = {},
): Promise<RecordedCall> {
	return waitForCall(
		fake,
		(c) =>
			c.route === "POST /channels/:channel/messages" &&
			c.params.channel === channel.id &&
			(!opts.match || opts.match.test(c.body?.content ?? "")),
		opts,
	);
}

/**
 * Each channel's delivered messages the bot hasn't finished handling yet: the gateway adds
 * one when it delivers a MESSAGE_CREATE, the bot's messageHandled event
 * (tests/harness/start-bot.ts) removes it, and barrier() waits for none to be left.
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
 * event (tests/harness/start-bot.ts) removes it, and eventsHandled() waits for none to be
 * left.
 */
export class EventHandling {
	private readonly unhandled = new Set<number>();
	private readonly listeners = new Set<() => void>();

	/** An event went out to the bot. */
	delivered(seq: number): void {
		this.unhandled.add(seq);
	}

	/** The bot finished handling an event. */
	handled(seq: number): void {
		if (!this.unhandled.delete(seq)) return;
		for (const l of this.listeners) l();
	}

	/** See FakeDiscord.eventsHandled. */
	settled(timeout: number): Promise<void> {
		// the events delivered so far; later ones don't hold the wait up
		const waiting = new Set(this.unhandled);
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
