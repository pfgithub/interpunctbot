// src/bot/features/games/random-word/game.ts: trophies, and a custom word bought with five.

import type * as d from "discord-api-types/v10";
import { afterEach, describe, expect, it, vi } from "vitest";
import { randomWord } from "../../../src/bot/features/games/random-word/game";
import { testCtx } from "../../../src/bot/framework/testing";
import type { Response } from "../../../src/bot/framework";

const PLAYER = "5";
const message = (content: string) =>
	({
		id: "9",
		channel_id: "2",
		content,
		author: { id: PLAYER },
	}) as d.GatewayMessageCreateDispatchData;

/** dummyimage.com answers with `status` */
function picturesAnswer(status: number) {
	vi.stubGlobal(
		"fetch",
		vi.fn(async () => new Response(new Uint8Array([1]), { status })),
	);
}

/** Runs what the command does after its answer. */
async function rest(r: Response) {
	if (r.kind !== "answerFirst") throw new Error("expected answerFirst");
	await r.rest();
	return r.answer;
}

const text = (r: Response) =>
	r.kind === "reply" ? String(r.message.text?.markdown) : r.kind;

/** PLAYER types the first word of the list, `n` times. */
async function winTrophies(n: number) {
	picturesAnswer(200);
	for (let i = 0; i < n; i++) {
		const ctx = testCtx({ channelId: "2", surface: "slash", random: [0] });
		await rest(await randomWord(ctx, undefined));
		ctx.collectors.messageCreated(message("a"));
		await vi.waitFor(() => expect(ctx.sent.length).toBeGreaterThan(1));
	}
}

afterEach(() => vi.unstubAllGlobals());

describe("random word", () => {
	it("KNOWN BUG: a custom word whose picture fails still costs the 5 trophies", async () => {
		await winTrophies(5);
		picturesAnswer(500);
		const ctx = testCtx({
			channelId: "2",
			surface: "slash",
			userId: PLAYER,
		});
		const first = await randomWord(ctx, "secret");
		await expect(rest(first)).rejects.toThrow("HTTP 500");
		// the trophies are gone although no game was played
		const again = await randomWord(
			testCtx({ channelId: "2", surface: "slash", userId: PLAYER }),
			"secret",
		);
		expect(text(again)).toBe("You need 5 trophies to set the word.");
	});
});
