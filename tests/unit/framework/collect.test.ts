// ctx.collect (context.ts over events.ts's Collectors): a handler's collectors watch the
// ctx's channel, and what their callbacks throw is reported, not lost.

import type * as d from "discord-api-types/v10";
import { describe, expect, it } from "vitest";
import { command, none, reply } from "../../../src/bot/framework";
import { testCtx } from "../../../src/bot/framework/testing";
import { fwHarness } from "./fwharness";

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
		const r = ctx.collect.reactions("40", {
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

	it("ends by itself after `time`", async () => {
		const ctx = testCtx();
		const c = ctx.collect.messages({ time: 5, on: () => {} });
		await c.done;
		expect(ctx.collectors.size).toBe(0);
	});
});

describe("a text command answering none", () => {
	it("sends no reply: its effects were the answer", async () => {
		const h = await fwHarness([
			{
				name: "t",
				commands: [
					command({
						name: "quiet",
						docs: {
							usage: "quiet",
							description: "Q.",
							examples: [],
						},
						args: {},
						async run(ctx) {
							await ctx.discord.send(ctx.channelId, {
								text: undefined,
							});
							return ctx.surface === "text" ? none : reply("✓");
						},
					}),
				],
			},
		]);
		await h.text("quiet");
		expect(h.sent.map((s) => Object.keys(s)[0])).toEqual(["send"]);
	});
});
