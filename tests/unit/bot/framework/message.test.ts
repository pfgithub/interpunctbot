// src/bot/framework/message.ts: escaping, pings and Discord's JSON.

import { describe, expect, it } from "vitest";
import {
	button,
	message,
	resolveActions,
	stripPosition,
	wireMessage,
	type LegacyMessage,
} from "../../../../src/bot/framework/message";
import {
	escapeMarkdown,
	markup,
	mention,
	raw,
} from "../../../../src/bot/framework/markup";
import { markdownOf } from "../../../../src/bot/framework";

describe("text", () => {
	it("escapes interpolated strings, not the template or raw()", () => {
		const t = markup`**${"*not bold* <@1> [x](y)"}** ${raw("_kept_")} ${3}`;
		expect(markdownOf(t)).toBe(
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
		const t = markup`${mention({ user: "1", ping: true })} ${mention({ user: "2", ping: false })} ${mention({ role: "3", ping: true })} ${mention({ user: "1", ping: true })}`;
		expect(markdownOf(t)).toBe("<@1> <@2> <@&3> <@1>");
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
			[button({ label: "C", customId: "X|1" })],
		]);
		expect(wireMessage(msg).components).toEqual([
			{
				type: 1,
				components: [
					{ type: 2, style: 2, custom_id: "#0#X|1", label: "A" },
					{
						type: 2,
						style: 4,
						custom_id: "#1#X|2",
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
				// the same custom_id again: its position keeps it distinct
				components: [
					{ type: 2, style: 2, custom_id: "#3#X|1", label: "C" },
				],
			},
		]);
	});

	it("refuse custom_ids that are too long with their position", () => {
		expect(() =>
			wireMessage(message("", [[button({ customId: "x".repeat(98) })]])),
		).toThrow(/longer than 100/);
		expect(
			wireMessage(message("", [[button({ customId: "x".repeat(97) })]])),
		).toBeTruthy();
		expect(stripPosition("#a#GRANTROLE|1")).toBe("GRANTROLE|1");
		expect(stripPosition("GRANTROLE|1")).toBe("GRANTROLE|1");
	});

	it("an element's messages become custom_ids when it renders", () => {
		const msg: LegacyMessage<number> = {
			rows: [
				[button({ label: "1", on: 1 }), button({ label: "2", on: 2 })],
			],
		};
		const resolved = resolveActions(msg, (n) => "E|K|1|0|" + n);
		expect(
			wireMessage(resolved).components[0]!.components.map((c) =>
				"custom_id" in c ? c.custom_id : undefined,
			),
		).toEqual(["#0#E|K|1|0|1", "#1#E|K|1|0|2"]);
	});
});

describe("button emoji", () => {
	it("unicode, <:name:id>, or a custom emoji's bare id; none for a :name: stand-in", () => {
		const emojis = [
			"👍",
			"<a:spin:456>",
			"476514294075490306",
			"<:x:bad>",
			":rules:",
		].map(
			(emoji) =>
				wireMessage(message("x", [[button({ emoji, customId: "X" })]]))
					.components[0]!.components[0]!,
		);
		expect(emojis.map((b) => ("emoji" in b ? b.emoji : undefined))).toEqual(
			[
				{ name: "👍" },
				{ id: "456", name: "spin", animated: true },
				{ id: "476514294075490306" },
				{ id: "bad", name: "x", animated: false },
				undefined,
			],
		);
	});
});

describe("Discord's length limits", () => {
	it("content longer than 2000 characters is cut", () => {
		// a render of user text, e.g. a game's or a reminder's: Discord would refuse it
		const json = wireMessage({ text: raw("x".repeat(2001)) });
		expect(json.content).toBe("x".repeat(1999) + "…");
	});

	it("a button label longer than 80 characters is cut", () => {
		// a label typed by a user: Discord would refuse it
		const json = wireMessage({
			rows: [[button({ label: "x".repeat(81), customId: "X" })]],
		});
		expect(
			(json.components[0]!.components[0] as { label: string }).label,
		).toBe("x".repeat(79) + "…");
	});
});
