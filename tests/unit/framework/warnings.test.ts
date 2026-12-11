// withWarnings: warnings before the answer, each its own message (Info.warn, then the
// answer), on text commands and interactions.

import { describe, expect, it } from "vitest";
import { command } from "../../../src/bot/framework/command";
import { raw } from "../../../src/bot/framework/message";
import { fail, reply, withWarnings } from "../../../src/bot/framework/response";
import { fwHarness, slash } from "./fwharness";

const docs = { usage: "x", description: "X", examples: [] };
const feature = {
	name: "w",
	commands: [
		command({
			name: "warned",
			docs,
			args: {},
			run: () =>
				withWarnings(
					["first <b>", raw("`second`")],
					reply("done", { tone: "success" }),
				),
		}),
		command({
			name: "refused",
			docs,
			args: {},
			run: () => withWarnings(["careful"], fail("no")),
		}),
		command({
			name: "plain",
			docs,
			args: {},
			run: () => withWarnings([], reply("only this")),
		}),
	],
};

const contents = (sent: unknown[]) =>
	sent.map((s) =>
		"send" in (s as object)
			? (s as { body: { content: string } }).body.content
			: (s as { respond: { data: { content: string; flags?: number } } })
					.respond.data,
	);

describe("withWarnings", () => {
	it("text: a reply per warning, then the answer", async () => {
		const { sent, text } = await fwHarness([feature]);
		await text("warned");
		await text("refused");
		await text("plain");
		expect(contents(sent)).toEqual([
			"<@30>, <:warning:508842207089000468> first \\<b>",
			"<@30>, <:warning:508842207089000468> `second`",
			"<@30>, <:success:508840840416854026> done",
			"<@30>, <:warning:508842207089000468> careful",
			"<@30>, <:error:508841130503438356> no",
			"<@30>,  only this",
		]);
	});

	it("interactions: the warnings are the first answers (public), the answer follows", async () => {
		const { sent, handle } = await fwHarness([feature]);
		await handle(slash("warned"));
		await handle(slash("refused"));
		expect(
			contents(sent).map((d) => {
				const data = d as { content: string; flags?: number };
				return [data.content, data.flags];
			}),
		).toEqual([
			["<:warning:508842207089000468> first \\<b>", undefined],
			["<:warning:508842207089000468> `second`", undefined],
			["<:success:508840840416854026> done", undefined],
			["<:warning:508842207089000468> careful", undefined],
			["<:error:508841130503438356> no", 64],
		]);
	});
});
