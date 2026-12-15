// src/bot/features/channels: purge's choice between bulk and one-at-a-time deletes, its
// count checks, and which mentioned channels send uses, with the framework's fake ctx.

import { describe, expect, it } from "vitest";
import { purge } from "../../../src/bot/features/channels/purge";
import { send } from "../../../src/bot/features/channels/send";
import { setCommandIds } from "../../../src/bot/slash-mentions";
import { fakeGuildState, testCtx } from "../test-ctx";
import { guildPayload, role } from "../framework/helpers";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 11);
/** A message id sent at `ms` (a snowflake's time is in its top bits). */
const idAt = (ms: number, n: number) =>
	((BigInt(ms - 1420070400000) << 22n) | BigInt(n)).toString();

describe("purge", () => {
	/** the member turned off purge's question ("Don't ask again"): it deletes at once */
	const noQuestion = { loadAskSkipped: async () => true };

	it("bulk-deletes recent messages, then old ones one by one, then the progress message", async () => {
		const ctx = testCtx({
			now: NOW,
			settings: noQuestion,
			messages: [
				{ id: idAt(NOW - 1000, 1), pinned: false },
				{ id: idAt(NOW - 2000, 2), pinned: true },
				{ id: idAt(NOW - DAY, 3), pinned: false },
				{ id: idAt(NOW - 20 * DAY, 4), pinned: false },
			],
		});
		const r = await purge.run(ctx, { count: 4 });
		expect(ctx.sent.map((s) => s.msg.text?.markdown)).toEqual([
			"Deleting 3 messages...",
		]);
		expect(ctx.calls).toEqual([
			["messages", "2", 4],
			["deleteMessages", "2", [idAt(NOW - 1000, 1), idAt(NOW - DAY, 3)]],
			["deleteMessages", "2", [idAt(NOW - 20 * DAY, 4)]],
			["deleteMessages", "2", ["1"]],
		]);
		expect(r).toMatchObject({
			kind: "reply",
			tone: "success",
			message: {
				text: {
					markdown:
						"Deleted 3 messages in this channel. Kept 1 pinned message.",
				},
			},
		});
	});

	it("the progress message counts one message in the singular", async () => {
		const ctx = testCtx({
			now: NOW,
			settings: noQuestion,
			messages: [{ id: idAt(NOW - 1000, 1), pinned: false }],
		});
		await purge.run(ctx, { count: 1 });
		expect(ctx.sent.map((s) => s.msg.text?.markdown)).toEqual([
			"Deleting 1 message...",
		]);
	});

	it("still replies when the progress message can't be deleted", async () => {
		const base = testCtx({
			now: NOW,
			settings: noQuestion,
			messages: [{ id: idAt(NOW - 1000, 1), pinned: false }],
		});
		const ctx = {
			...base,
			discord: {
				...base.discord,
				deleteMessages: async (c: string, ids: readonly string[]) => {
					if (ids.includes("1")) throw new Error("Unknown Message");
					await base.discord.deleteMessages(c, ids);
				},
			},
		};
		const r = await purge.run(ctx, { count: 1 });
		expect(r).toMatchObject({ kind: "reply", tone: "success" });
	});

	it("checks the count first", async () => {
		const ctx = testCtx({
			surface: "text",
			settings: { loadPrefix: async () => "?" },
		});
		const error = async (count: number, on = ctx) => {
			const r = await purge.run(on, { count });
			return r.kind === "error" ? r.error.text.markdown : r.kind;
		};
		// KNOWN BUG: 0 is a count that was given, not a missing one
		expect(await error(0)).toBe(
			"A message limit must be given, such as `?purge 25`",
		);
		// once the slash command's id is known, the example is its mention with the option,
		// on text commands too (plans/ux-style.md rule 13)
		setCommandIds([{ name: "purge", id: "1" }]);
		try {
			for (const on of [ctx, testCtx({ surface: "slash" })])
				expect(await error(0, on)).toBe(
					"A message limit must be given, such as </purge:1> `count:25`",
				);
		} finally {
			setCommandIds([]);
		}
		expect(await error(-2)).toBe("Message limit must be positive.");
		expect(await error(101)).toBe(
			"Message limit must be between 1 and 100",
		);
		expect(await error(2.5)).toBe("Message limit must be an integer.");
		expect(ctx.calls).toEqual([]);
	});
});

describe("send", () => {
	const guilds = fakeGuildState("100", [
		guildPayload({
			id: "1",
			ownerId: "9",
			roles: [role("1", "@everyone", 0, 0n)],
			channels: [
				{ id: "20000000000000001", name: "general" },
				{ id: "20000000000000002", name: "voice", type: 2 },
			],
		}),
		guildPayload({
			id: "2",
			ownerId: "9",
			roles: [role("2", "@everyone", 0, 0n)],
			channels: [{ id: "20000000000000009", name: "elsewhere" }],
		}),
	]);

	it("sends to this server's text channels, each once, without mentions", async () => {
		const ctx = testCtx({ guilds, surface: "text" });
		const r = await send.run(ctx, {
			message:
				"<#20000000000000001> hi @everyone <#20000000000000001> <#20000000000000002> <#20000000000000009>",
		});
		expect(
			ctx.sent.map((s) => [s.channelId, s.msg.text?.markdown]),
		).toEqual([["20000000000000001", " hi    "]]);
		expect(r).toMatchObject({
			kind: "error",
			error: {
				text: {
					markdown: expect.stringMatching(
						/^Your message was sent to <#20000000000000001>\.\nIt could not be sent to <#20000000000000002>\./,
					),
				},
			},
		});
	});
});
