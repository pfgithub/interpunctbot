// Random word's custom word (games/random-word/game.ts): its trophies are taken only once
// its picture is posted.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Response as Answer } from "../../../../../src/bot/framework/response";
import { markdownOf } from "../../../../../src/bot/framework";
import { randomWord } from "../../../../../src/bot/features/games/random-word/game";
import * as trophies from "../../../../../src/bot/features/games/random-word/trophies";
import { testCtx } from "../../../helpers/test-ctx";
import { asChannelId, asMessageId } from "../../../helpers/ids";

vi.mock("../../../../../src/bot/features/games/random-word/trophies", () => ({
	trophiesOf: vi.fn(async () => 5),
	spendTrophies: vi.fn(async () => true),
	addTrophies: vi.fn(async () => 1),
}));

beforeEach(() => {
	vi.stubGlobal(
		"fetch",
		vi.fn(async () => new Response(new Uint8Array([1]), { status: 200 })),
	);
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.mocked(trophies.spendTrophies).mockClear();
});

/** /play's answer to a custom word: the picture as a reply, then the round. */
async function slashAnswer(ctx: ReturnType<typeof testCtx>) {
	const r: Answer = await randomWord(ctx, "banana");
	if (r.kind !== "answerFirst" || r.answer.kind !== "reply")
		throw new Error("not the picture, then the round");
	return { reply: r.answer, rest: r.rest };
}

describe("a custom word", () => {
	it("costs nothing when Discord didn't take the picture", async () => {
		const ctx = testCtx({ surface: "slash", userId: "5" });
		const { rest } = await slashAnswer(ctx);
		// no onSent: Discord didn't say where the picture went
		await rest();
		expect(trophies.spendTrophies).not.toHaveBeenCalled();
		expect(ctx.sent).toEqual([]);
	});

	it("costs five trophies once the picture is posted", async () => {
		const ctx = testCtx({ surface: "slash", userId: "5" });
		const { reply, rest } = await slashAnswer(ctx);
		await reply.onSent!({
			channelId: asChannelId("1"),
			messageId: asMessageId("9"),
		});
		await rest();
		expect(trophies.spendTrophies).toHaveBeenCalledWith("1", "5", 5);
	});

	it("isn't played when its trophies were spent before the picture was posted", async () => {
		vi.mocked(trophies.spendTrophies).mockResolvedValueOnce(false);
		const ctx = testCtx({ surface: "slash", userId: "5" });
		const { reply, rest } = await slashAnswer(ctx);
		await reply.onSent!({
			channelId: asChannelId("1"),
			messageId: asMessageId("9"),
		});
		await rest();
		const [said] = ctx.sent;
		expect(said && "text" in said.msg && markdownOf(said.msg.text!)).toBe(
			"The trophies for this word were spent on something else first, so nobody plays it.",
		);
		expect(ctx.typing).toEqual([]);
	});
});
