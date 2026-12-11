// Text commands' answers and argument text (text.ts): `none` sends nothing, and
// `text.ignoreRest` ignores words after the arguments.

import { describe, expect, it } from "vitest";
import { command, none, reply } from "../../../src/bot/framework";
import { fwHarness } from "./fwharness";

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

describe("text.ignoreRest", () => {
	it("words after the arguments are ignored instead of a usage error", async () => {
		const docs = { usage: "x", description: "X.", examples: [] };
		const h = await fwHarness([
			{
				name: "t",
				commands: [
					command({
						name: "strict",
						docs,
						args: {},
						run: () => reply("ran"),
					}),
					command({
						name: "lax",
						docs,
						args: {},
						text: { ignoreRest: true },
						run: () => reply("ran"),
					}),
				],
			},
		]);
		await h.text("lax", "extra words");
		await h.text("strict", "extra words");
		const contents = h.sent.map((s) =>
			"send" in s ? (s.body as { content: string }).content : "",
		);
		expect(contents[0]).toBe("<@30>,  ran");
		expect(contents[1]).toMatch(/Usage/);
	});
});
