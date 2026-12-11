// src/bot/features/channels: purge's choice between bulk and one-at-a-time deletes, its
// count checks, and which mentioned channels send uses, with the framework's fake ctx.

import { describe, expect, it } from "vitest";
import { purge } from "../../../src/bot/features/channels/purge";
import { send } from "../../../src/bot/features/channels/send";
import { humanList } from "../../../src/lib/text";
import { fakeGuildState, testCtx } from "../../../src/bot/framework/testing";
import { guildPayload, role } from "../framework/helpers";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 11);
/** A message id sent at `ms` (a snowflake's time is in its top bits). */
const idAt = (ms: number, n: number) =>
	((BigInt(ms - 1420070400000) << 22n) | BigInt(n)).toString();

describe("purge", () => {
	it("bulk-deletes recent messages, then old ones one by one, then the progress message", async () => {
		const ctx = testCtx({
			now: NOW,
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
						"Succesfully deleted 3 messages. (Skipped 1 pinned messages)",
				},
			},
		});
	});

	it("still replies when the progress message can't be deleted", async () => {
		const base = testCtx({
			now: NOW,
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
		const ctx = testCtx({ settings: { getPrefix: async () => "?" } });
		const error = async (count: number) => {
			const r = await purge.run(ctx, { count });
			return r.kind === "error" ? r.error.text.markdown : r.kind;
		};
		expect(await error(0)).toBe(
			"A message limit must be given, such as `?purge 25`",
		);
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

describe("humanList", () => {
	it("joins like the old messages.ts lists", () => {
		expect(humanList(["a"], "and")).toBe("a");
		expect(humanList(["a", "b"], "or")).toBe("a or b");
		expect(humanList(["a", "b", "c"], "and")).toBe("a, b, and c");
	});
});
