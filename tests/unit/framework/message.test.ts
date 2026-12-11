// src/bot/framework/message.ts: escaping, pings and Discord's JSON.

import { describe, expect, it } from "vitest";
import {
	button,
	escapeMarkdown,
	md,
	mention,
	message,
	raw,
	resolveActions,
	select,
	wireMessage,
	type Msg,
} from "../../../src/bot/framework/message";

describe("text", () => {
	it("escapes interpolated strings, not the template or raw()", () => {
		const t = md`**${"*not bold* <@1> [x](y)"}** ${raw("_kept_")} ${3}`;
		expect(t.markdown).toBe(
			"**\\*not bold\\* \\<@1> \\[x\\](y)** _kept_ 3",
		);
		expect(escapeMarkdown("# title\n> quote\n- item\n1. one")).toBe(
			"\\# title\n\\> quote\n\\- item\n\\1. one",
		);
		expect(escapeMarkdown("a-b 12:30 ~~x~~ `c` |s| \\")).toBe(
			"a-b 12:30 \\~\\~x\\~\\~ \\`c\\` \\|s\\| \\\\",
		);
	});

	it("pings only mentions that ask to", () => {
		const t = md`${mention({ user: "1", ping: true })} ${mention({ user: "2", ping: false })} ${mention({ role: "3", ping: true })} ${mention({ user: "1", ping: true })}`;
		expect(t.markdown).toBe("<@1> <@2> <@&3> <@1>");
		expect(wireMessage({ text: t }).allowed_mentions).toEqual({
			parse: [],
			users: ["1"],
			roles: ["3"],
		});
		expect(wireMessage(message("@everyone")).allowed_mentions).toEqual({
			parse: [],
			users: [],
			roles: [],
		});
	});
});

describe("components", () => {
	it("become Discord's JSON", () => {
		const msg = message("hi", [
			[
				button({ label: "A", customId: "X|1" }),
				button({
					label: "B",
					style: "danger",
					emoji: "<:e:123>",
					customId: "X|2",
				}),
				button({ label: "Site", url: "https://interpunct.info" }),
			],
			[
				select({
					options: [{ label: "One", value: "1" }],
					customId: "X|3",
				}),
			],
		]);
		expect(wireMessage(msg).components).toEqual([
			{
				type: 1,
				components: [
					{ type: 2, style: 2, custom_id: "X|1", label: "A" },
					{
						type: 2,
						style: 4,
						custom_id: "X|2",
						label: "B",
						emoji: { id: "123", name: "e", animated: false },
					},
					{
						type: 2,
						style: 5,
						url: "https://interpunct.info",
						label: "Site",
					},
				],
			},
			{
				type: 1,
				components: [
					{
						type: 3,
						custom_id: "X|3",
						options: [{ label: "One", value: "1" }],
					},
				],
			},
		]);
	});

	it("refuse custom_ids that are too long or used twice", () => {
		expect(() =>
			wireMessage(message("", [[button({ customId: "x".repeat(101) })]])),
		).toThrow(/longer than 100/);
		expect(() =>
			wireMessage(
				message("", [
					[button({ customId: "a" }), button({ customId: "a" })],
				]),
			),
		).toThrow(/two components/);
	});

	it("an element's messages become custom_ids when it renders", () => {
		const msg: Msg<number> = {
			rows: [
				[button({ label: "1", on: 1 }), button({ label: "2", on: 2 })],
			],
		};
		const resolved = resolveActions(msg, (n) => "E|K|1|0|" + n);
		expect(
			wireMessage(resolved).components[0].components.map((c) =>
				"custom_id" in c ? c.custom_id : undefined,
			),
		).toEqual(["E|K|1|0|1", "E|K|1|0|2"]);
	});
});
