// src/bot/framework/text.ts runTextFallbacks: what features answer to text no command
// name matched (custom commands), asked in feature-list order.

import { describe, expect, it } from "vitest";
import type { Feature } from "../../../../src/bot/framework/feature";
import {
	defer,
	fail,
	noAnswer,
	raw,
	reply,
	UserError,
} from "../../../../src/bot/framework";
import { fwHarness } from "../../helpers/framework-harness";

const feature = (
	name: string,
	run: NonNullable<Feature["textFallback"]>["run"],
): Feature => ({ name, textFallback: { usageName: name, run } });

describe("text fallbacks", () => {
	it("asks each feature in order until one answers; its answer is a text reply", async () => {
		const asked: string[] = [];
		const h = await fwHarness([
			feature("first", (_ctx, text) => {
				asked.push("first " + text);
				return undefined;
			}),
			feature("second", (ctx, text) => {
				asked.push("second " + text);
				return reply(raw(`hi <@${ctx.user.id}>, ${text}`));
			}),
			feature("third", () => {
				asked.push("third");
				return reply("never");
			}),
		]);
		expect(await h.fallback("rules now")).toEqual({
			name: "second",
			result: "ok",
		});
		expect(asked).toEqual(["first rules now", "second rules now"]);
		expect(h.sent).toEqual([
			{
				send: "20",
				body: {
					components: [],
					content: "hi <@30>, rules now",
					allowed_mentions: { parse: [], users: [], roles: [] },
					message_reference: {
						message_id: "50",
						fail_if_not_exists: false,
					},
				},
				files: [],
			},
		]);
	});

	it("nobody answers: undefined, nothing sent", async () => {
		const h = await fwHarness([feature("a", async () => undefined)]);
		expect(await h.fallback("x")).toBeUndefined();
		expect(h.sent).toEqual([]);
	});

	it("errors: fail() and a thrown UserError are answers; anything else is reported", async () => {
		const h = await fwHarness([
			feature("failing", (_ctx, text) =>
				text === "a"
					? fail("no args")
					: text === "b"
						? (() => {
								throw new UserError("thrown");
							})()
						: text === "c"
							? (() => {
									throw new Error("bug");
								})()
							: undefined,
			),
		]);
		expect(await h.fallback("a")).toEqual({
			name: "failing",
			result: "ok",
		});
		expect(await h.fallback("b")).toEqual({
			name: "failing",
			result: "ok",
		});
		expect(await h.fallback("c")).toEqual({
			name: "failing",
			result: "error",
		});
		const texts = h.sent.map((s) =>
			"send" in s ? (s.body as { content: string }).content : s,
		);
		expect(texts[0]).toMatch(/^<:error:\d+> no args$/);
		expect(texts[1]).toMatch(/^<:error:\d+> thrown$/);
		expect(texts[2]).toMatch(/Something went wrong|error/i);
		expect(h.reports).toHaveLength(1);
		expect(h.reports[0]!.slice(0, 2)).toEqual(["10", "fallback:failing"]);
	});

	it("none: the feature's own messages were the answer", async () => {
		const h = await fwHarness([
			feature("panel", async (ctx) => {
				await ctx.discord.send(ctx.channelId, { text: raw("a panel") });
				return noAnswer;
			}),
		]);
		expect(await h.fallback("x")).toEqual({ name: "panel", result: "ok" });
		expect(h.sent).toHaveLength(1);
	});

	it("a deferred answer shows typing first; deleteAfterMs deletes the reply after that long", async () => {
		const h = await fwHarness([
			feature("quick", () =>
				defer("public", async () =>
					reply("a quote", { deleteAfterMs: 20 }),
				),
			),
		]);
		const start = Date.now();
		await h.fallback("x");
		// a 20 ms timer can measure 19 ms by Date.now (its clock rounds differently)
		expect(Date.now() - start).toBeGreaterThanOrEqual(19);
		expect(h.sent.map((s) => Object.keys(s)[0])).toEqual([
			"typing",
			"send",
			"delete",
		]);
		expect(h.sent[2]).toEqual({ delete: ["20", ["999"]] });
	});

	it("deleteAfterMs deletes each part of a split reply on its own (a bulk delete needs Manage Messages)", async () => {
		const long = Array.from({ length: 3 }, () => "x".repeat(1500)).join(
			"\n",
		);
		const h = await fwHarness([
			feature("quick", () => reply(long, { deleteAfterMs: 1 })),
		]);
		await h.fallback("x");
		expect(h.sent.map((s) => Object.keys(s)[0])).toEqual([
			"send",
			"send",
			"send",
			"delete",
			"delete",
			"delete",
		]);
		for (const s of h.sent.slice(3))
			expect(s).toEqual({ delete: ["20", ["999"]] });
	});
});
