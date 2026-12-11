// replies(): several messages in order, on interactions and on text.

import { describe, expect, it } from "vitest";
import { command, fail, raw, replies, reply } from "../../../src/bot/framework";
import { fwHarness, slash } from "./fwharness";

const warnThenSave = command({
	name: "save",
	docs: { usage: "save", description: "Saves.", examples: [] },
	args: {},
	run: () =>
		replies(
			reply(raw("careful"), { tone: "warning" }),
			fail("not quite"),
			reply(raw("saved"), { tone: "success" }),
		),
});

describe("replies", () => {
	it("on an interaction: the first answers, the others follow, in order", async () => {
		const h = await fwHarness([{ name: "t", commands: [warnThenSave] }]);
		await h.handle(slash("save"));
		expect(
			h.sent.map((s) =>
				"respond" in s
					? [
							s.respond.type,
							(s.respond as { data?: { content?: string } }).data
								?.content,
						]
					: s,
			),
		).toEqual([
			[4, "<:warning:508842207089000468> careful"],
			[4, "<:error:508841130503438356> not quite"],
			[4, "<:success:508840840416854026> saved"],
		]);
	});

	it("on text: one reply each, in order", async () => {
		const h = await fwHarness([{ name: "t", commands: [warnThenSave] }]);
		await h.text("save");
		expect(
			h.sent.flatMap((s) =>
				"send" in s ? [(s.body as { content: string }).content] : [],
			),
		).toEqual([
			"<@30>, <:warning:508842207089000468> careful",
			"<@30>, <:error:508841130503438356> not quite",
			"<@30>, <:success:508840840416854026> saved",
		]);
	});

	it("one message is that message; none is a mistake", () => {
		const one = reply(raw("x"));
		expect(replies(one)).toBe(one);
		expect(() => replies()).toThrow("no messages");
	});
});
