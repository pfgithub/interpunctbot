// The fake Discord's latency model: how long Discord takes to answer a REST call and to
// deliver a gateway event. Tests run with no latency (the default); the demo (demo/) uses
// DEMO_LATENCY so the bot feels the way it does against real Discord.

import type { FakeRoute } from "./fake-discord/protocol.ts";

/** About what a bot sees from real Discord: a REST round trip and a gateway event's delay. */
export const DEMO_LATENCY = { restMs: 150, gatewayMs: 50 } as const;

export type LatencyOptions = {
	/** Milliseconds before the fake handles each REST call. */
	restMs?: number;
	/** Milliseconds between dispatching a gateway event and the bot receiving it. */
	gatewayMs?: number;
	/** Per route template ("POST /channels/:channel/messages"): replaces restMs. */
	routes?: Partial<Record<FakeRoute, number>>;
};

export class Latency {
	restMs = 0;
	gatewayMs = 0;
	readonly routes = new Map<FakeRoute, number>();
	private queue: { at: number; fn: () => void }[] = [];
	private timer: NodeJS.Timeout | undefined;

	constructor(opts: LatencyOptions = {}) {
		this.set(opts);
	}

	/** Change the delays; `routes` replaces the per-route ones when given. */
	set(opts: LatencyOptions): void {
		if (opts.restMs !== undefined) this.restMs = opts.restMs;
		if (opts.gatewayMs !== undefined) this.gatewayMs = opts.gatewayMs;
		if (opts.routes) {
			this.routes.clear();
			for (const [k, v] of Object.entries(opts.routes) as [
				FakeRoute,
				number,
			][])
				this.routes.set(k, v);
		}
	}

	/** The delay before handling a REST call on `route` (a template, e.g. "GET /users/@me"). */
	rest(route: FakeRoute): number {
		return this.routes.get(route) ?? this.restMs;
	}

	/**
	 * Run `fn` (a gateway send) gatewayMs from now, after everything queued before it: events
	 * keep their order even if gatewayMs changes in between. With no delay and nothing queued
	 * it runs now.
	 */
	gateway(fn: () => void): void {
		if (this.gatewayMs <= 0 && this.queue.length === 0) {
			fn();
			return;
		}
		const last = this.queue.at(-1)?.at ?? 0;
		this.queue.push({
			at: Math.max(Date.now() + this.gatewayMs, last),
			fn,
		});
		this.schedule();
	}

	private schedule(): void {
		if (this.timer || this.queue.length === 0) return;
		this.timer = setTimeout(
			() => {
				this.timer = undefined;
				const now = Date.now();
				while (this.queue.length && this.queue[0]!.at <= now)
					this.queue.shift()!.fn();
				this.schedule();
			},
			Math.max(0, this.queue[0]!.at - Date.now()),
		);
	}

	/** Drop queued gateway sends (the fake is stopping). */
	clear(): void {
		clearTimeout(this.timer);
		this.timer = undefined;
		this.queue = [];
	}
}
