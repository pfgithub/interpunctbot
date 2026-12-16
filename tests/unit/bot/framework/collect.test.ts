// ctx.collect (context.ts over events.ts's Collectors): a handler's collectors watch the
// ctx's channel, and what their callbacks throw is reported, not lost.

import type * as d from "discord-api-types/v10";
import { describe, expect, it, vi } from "vitest";
import { testCtx } from "../../helpers/test-ctx";
import { asMessageId } from "../../helpers/ids";

const reaction = (messageId: string, emoji: string, userId = "5") =>
	({
		message_id: messageId,
		channel_id: "2",
		user_id: userId,
		emoji: { id: null, name: emoji },
	}) as d.GatewayMessageReactionAddDispatchData;
const message = (content: string, channelId = "2") =>
	({
		id: "9",
		channel_id: channelId,
		content,
		author: { id: "5" },
	}) as d.GatewayMessageCreateDispatchData;

describe("ctx.collect", () => {
	it("reactions on one message; messages in the ctx's channel; until ended", async () => {
		const ctx = testCtx({ channelId: "2" });
		const seen: string[] = [];
		const r = ctx.collect.reactions(asMessageId("40"), {
			on: (e) => void seen.push("r " + e.emoji.name),
		});
		const m = ctx.collect.messages({
			on: (e) => void seen.push("m " + e.content),
		});
		ctx.collectors.reactionAdded(reaction("40", "🇦"));
		ctx.collectors.reactionAdded(reaction("41", "🇧"));
		ctx.collectors.messageCreated(message("hi"));
		ctx.collectors.messageCreated(message("elsewhere", "3"));
		r.end();
		m.end();
		await Promise.all([r.done, m.done]);
		ctx.collectors.reactionAdded(reaction("40", "🇨"));
		ctx.collectors.messageCreated(message("late"));
		expect(seen).toEqual(["r 🇦", "m hi"]);
	});

	it("a callback's error, thrown or rejected, is reported and the collector goes on", async () => {
		const ctx = testCtx();
		let calls = 0;
		const c = ctx.collect.messages({
			async on(e) {
				calls++;
				if (e.content === "boom") throw new Error("async boom");
			},
		});
		const s = ctx.collect.messages({
			on(e) {
				if (e.content === "boom") throw new Error("sync boom");
			},
		});
		ctx.collectors.messageCreated(message("boom"));
		ctx.collectors.messageCreated(message("fine"));
		await new Promise((r) => setTimeout(r, 0));
		expect(calls).toBe(2);
		expect(
			ctx.collectErrors.map((e) => (e as Error).message).sort(),
		).toEqual(["async boom", "sync boom"]);
		c.end();
		s.end();
	});

	it("ends by itself after `afterMs`", async () => {
		const ctx = testCtx();
		const c = ctx.collect.messages({ ends: { afterMs: 5 }, on: () => {} });
		await c.done;
		expect(ctx.collectors.size).toBe(0);
	});

	it("`endIn` ends it that long from now, instead of after `afterMs` or `idleMs`", async () => {
		vi.useFakeTimers();
		try {
			const ctx = testCtx({ channelId: "2" });
			let ended = false;
			const timed = ctx.collect.messages({
				ends: { afterMs: 1000 },
				on: () => {},
			});
			void timed.done.then(() => (ended = true));
			await vi.advanceTimersByTimeAsync(800);
			// the window starts now: 500 ms from here, past the 1000 it had
			timed.endIn(500);
			await vi.advanceTimersByTimeAsync(400);
			expect(ended).toBe(false);
			await vi.advanceTimersByTimeAsync(100);
			expect(ended).toBe(true);

			// an idle collector: arrivals no longer push the end back
			const idle = ctx.collect.messages({
				ends: { idleMs: 300 },
				on: () => {},
			});
			let idleEnded = false;
			void idle.done.then(() => (idleEnded = true));
			idle.endIn(500);
			await vi.advanceTimersByTimeAsync(400);
			ctx.collectors.messageCreated(message("hi"));
			expect(idleEnded).toBe(false);
			await vi.advanceTimersByTimeAsync(100);
			expect(idleEnded).toBe(true);
		} finally {
			vi.useRealTimers();
		}
	});

	it("`end` runs once the collector has ended; its errors are reported", async () => {
		const ctx = testCtx();
		const order: string[] = [];
		const c = ctx.collect.messages({
			on: () => void order.push("on"),
			end: () => {
				order.push("end");
				throw new Error("end boom");
			},
		});
		ctx.collectors.messageCreated(message("hi"));
		c.end();
		await c.done;
		await new Promise((r) => setTimeout(r, 0));
		expect(order).toEqual(["on", "end"]);
		expect(ctx.collectErrors.map((e) => (e as Error).message)).toEqual([
			"end boom",
		]);
	});
});
