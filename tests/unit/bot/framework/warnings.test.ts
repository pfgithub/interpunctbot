// withWarnings: warnings before the answer, each its own message, on text commands and
// interactions.

import { describe, expect, it } from "vitest";
import { command } from "../../../../src/bot/framework/command";
import { raw } from "../../../../src/bot/framework/markup";
import {
	fail,
	reply,
	warning,
	withWarnings,
} from "../../../../src/bot/framework/response";
import { fwHarness } from "../../helpers/framework-harness";
import { slash } from "../../helpers/interactions";
import { markdownOf } from "../../../../src/bot/framework";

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
			"<@30>, <:warning:0> first <b>",
			"<@30>, <:warning:0> `second`",
			"<@30>, <:success:0> done",
			"<@30>, <:warning:0> careful",
			"<@30>, <:error:0> no",
			"<@30>, only this",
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
			["<:warning:0> first <b>", undefined],
			["<:warning:0> `second`", undefined],
			["<:success:0> done", undefined],
			["<:warning:0> careful", undefined],
			["<:error:0> no", 64],
		]);
	});
});

describe("a warning given as a string", () => {
	it("is markdown, in withWarnings as in warning()", () => {
		const warned = withWarnings(["**bold**"], reply("done"));
		expect(
			warned.kind === "warned" && markdownOf(warned.warnings[0]!),
		).toBe("**bold**");
		const alone = warning("**bold**");
		expect(alone.kind === "reply" && markdownOf(alone.message.text)).toBe(
			"**bold**",
		);
	});
});
