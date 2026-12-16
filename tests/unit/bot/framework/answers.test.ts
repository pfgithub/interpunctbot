// Commands' answers and argument text: `noAnswer` on text sends nothing, `answerFirst` answers
// and then does the rest, `text.ignoreRest` ignores words after the arguments.

import { describe, expect, it } from "vitest";
import {
	answerFirst,
	command,
	noAnswer,
	reply,
	markdownOf,
} from "../../../../src/bot/framework";
import { internalErrorText } from "../../../../src/bot/framework/errors";
import { en } from "../../../../src/bot/catalogs";
import { fwHarness } from "../../helpers/framework-harness";
import { slash } from "../../helpers/interactions";

describe("a text command answering none", () => {
	it("sends no reply: its effects were the answer", async () => {
		const h = await fwHarness([
			{
				name: "t",
				commands: [
					command({
						name: "quiet",
						docs: {
							description: "Q.",
							examples: [],
						},
						args: {},
						async run(ctx) {
							await ctx.discord.send(ctx.channelId, {
								text: undefined,
							});
							return ctx.surface === "text"
								? noAnswer
								: reply("✓");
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
		expect(contents[0]).toBe("<@30>, ran");
		expect(contents[1]).toMatch(/Usage/);
	});
});

describe("answerFirst", () => {
	const docs = { usage: "x", description: "X.", examples: [] };
	const steps: string[] = [];
	const feature = {
		name: "t",
		commands: [
			command({
				name: "later",
				docs,
				args: {},
				run: (ctx) =>
					answerFirst(
						ctx.surface === "text" ? noAnswer : reply("✓"),
						async () => {
							steps.push("rest");
							await ctx.discord.send(ctx.channelId, {
								text: undefined,
							});
						},
					),
			}),
			command({
				name: "broken",
				docs,
				args: {},
				run: () =>
					answerFirst(reply("✓"), async () => {
						throw new Error("after");
					}),
			}),
		],
	};

	it("answers, then does the rest: on slash and on text", async () => {
		const h = await fwHarness([feature]);
		await h.handle(slash("later"));
		expect(h.sent.map((s) => Object.keys(s)[0])).toEqual([
			"respond",
			"send",
		]);
		await h.text("later");
		expect(h.sent.map((s) => Object.keys(s)[0])).toEqual([
			"respond",
			"send",
			"send",
		]);
		expect(steps).toEqual(["rest", "rest"]);
	});

	it("an error after the answer is reported and answered as any other", async () => {
		const h = await fwHarness([feature]);
		await h.handle(slash("broken"));
		expect(h.reports).toHaveLength(1);
		const answers = h.sent.map((s) =>
			"respond" in s && "data" in s.respond
				? (s.respond.data as { content?: string }).content
				: undefined,
		);
		const { error_code } = h.reports[0]![3] as { error_code: string };
		expect(answers).toEqual([
			"✓",
			`<:error:0> ${markdownOf(internalErrorText(en, error_code))}`,
		]);
	});
});
