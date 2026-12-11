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
	stripPosition,
	wireFiles,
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

describe("files", () => {
	it("are named in the JSON's attachments and uploaded as files[i]", () => {
		const msg: Msg = {
			text: raw("Spoiler"),
			files: [
				{
					name: "a.png",
					data: new Uint8Array([1, 2]),
					contentType: "image/png",
				},
				{ name: "b.bin", data: new Uint8Array([3]), description: "B" },
			],
		};
		expect(wireMessage(msg).attachments).toEqual([
			{ id: "0", filename: "a.png" },
			{ id: "1", filename: "b.bin", description: "B" },
		]);
		expect(wireFiles(msg)).toEqual([
			{
				key: "files[0]",
				name: "a.png",
				data: Buffer.from([1, 2]),
				contentType: "image/png",
			},
			{
				key: "files[1]",
				name: "b.bin",
				data: Buffer.from([3]),
				contentType: "application/octet-stream",
			},
		]);
		expect(wireMessage(message("hi")).attachments).toBeUndefined();
		expect(wireFiles(message("hi"))).toBeUndefined();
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
		).toEqual(["#0#E|K|1|0|1", "#1#E|K|1|0|2"]);
	});
});
