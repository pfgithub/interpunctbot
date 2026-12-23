// src/bot/features/channels: purge's choice between bulk and one-at-a-time deletes, its
// count checks, and which mentioned channels send uses, with the framework's fake ctx.

import { memoryElements } from "../../../helpers/memory-db";
import { PermissionFlagsBits } from "discord-api-types/v10";
import { describe, expect, it } from "vitest";
import { purge } from "../../../../../src/bot/features/channels/purge";
import { send } from "../../../../../src/bot/features/channels/send";
import { fakeGuildState, testCtx } from "../../../helpers/test-ctx";
import { guildPayload, role } from "../../../helpers/guild-payload";
import { asMessageId } from "../../../helpers/ids";
import type { Response } from "../../../../../src/bot/framework";
import { markdownOf } from "../../../../../src/bot/framework";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 11);
/** A message id sent at `ms` (a snowflake's time is in its top bits). */
const idAt = (ms: number, n: number) =>
	asMessageId(((BigInt(ms - 1420070400000) << 22n) | BigInt(n)).toString());

describe("purge", () => {
	/** the member turned off purge's question ("Don't ask again"): it deletes at once */
	const noQuestion = { loadAskSkipped: async () => true };

	/** The text of a progress response's views: the first, each shown, and the last. */
	async function played(r: Response): Promise<string[]> {
		if (r.kind !== "progress") throw new Error(`a ${r.kind} response`);
		const shown: string[] = [JSON.stringify(r.first)];
		const last = await r.work(async (v) => {
			shown.push(JSON.stringify(v));
		});
		return [...shown, JSON.stringify(last)];
	}

	it("bulk-deletes recent messages, then old ones one by one, in a message that becomes the result", async () => {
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
		const views = await played(await purge.run(ctx, { count: 4 }));
		expect(ctx.sent).toEqual([]);
		expect(ctx.calls).toEqual([
			["messages", "2", 4],
			["deleteMessages", "2", [idAt(NOW - 1000, 1), idAt(NOW - DAY, 3)]],
			["deleteMessages", "2", [idAt(NOW - 20 * DAY, 4)]],
		]);
		expect(views[0]).toContain("**Deleting 3 messages…**");
		expect(views.at(-1)).toContain(
			"Deleted 3 messages in this channel. Kept 1 pinned message.",
		);
	});

	it("counts one message in the singular", async () => {
		const ctx = testCtx({
			now: NOW,
			settings: noQuestion,
			messages: [{ id: idAt(NOW - 1000, 1), pinned: false }],
		});
		const views = await played(await purge.run(ctx, { count: 1 }));
		expect(views[0]).toContain("**Deleting 1 message…**");
		expect(views.at(-1)).toContain("Deleted 1 message in this channel.");
	});

	it("checks the count first", async () => {
		const ctx = testCtx({ surface: "text" });
		const error = async (count: number) => {
			const r = await purge.run(ctx, { count });
			return r.kind === "error" ? markdownOf(r.error.text) : r.kind;
		};
		expect(await error(0)).toBe("The count must be at least 1.");
		expect(await error(-2)).toBe("The count must be at least 1.");
		expect(await error(101)).toBe("The count must be between 1 and 100.");
		expect(await error(2.5)).toBe("The count must be a whole number.");
		expect(ctx.calls).toEqual([]);
	});
});

describe("send", () => {
	const guilds = fakeGuildState("100", [
		guildPayload({
			id: "1",
			ownerId: "9",
			// the runner sends only where they may see, send and manage messages themselves
			roles: [
				role(
					"1",
					"@everyone",
					0,
					PermissionFlagsBits.ViewChannel |
						PermissionFlagsBits.SendMessages |
						PermissionFlagsBits.ManageMessages,
				),
			],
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
		const ctx = testCtx({
			guilds,
			surface: "text",
			elements: await memoryElements(),
		});
		const r = await send.run(ctx, {
			message:
				"<#20000000000000001> hi @everyone <#20000000000000001> <#20000000000000002> <#20000000000000009>",
		});
		expect(
			ctx.sent.map((s) => [s.channelId, markdownOf(s.msg.text)]),
		).toEqual([["20000000000000001", " hi    "]]);
		// as JSON: a Text is its markdown and pings; Keep editing for the channel refused
		expect(JSON.parse(JSON.stringify(r))).toMatchObject({
			kind: "reply",
			message: {
				text: {
					markdown:
						"<:warning:0> Sent in <#20000000000000001>, but not everywhere.\n<#20000000000000002> isn't a text channel. Choose another channel.",
				},
			},
		});
	});
});
