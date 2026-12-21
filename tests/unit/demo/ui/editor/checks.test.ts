// The components editor's checks (demo/ui/editor/checks.ts): what Discord would refuse in
// a message or modal, or show differently.

import { describe, expect, it } from "vitest";
import {
	COMPONENT as C,
	FLAG,
	type Component,
} from "../../../../../sim/flow/view";
import { issues } from "../../../../../demo/ui/editor/checks";

const button = (over: Partial<Component> = {}): Component => ({
	type: C.BUTTON,
	style: 1,
	label: "Go",
	custom_id: "go",
	...over,
});
const text = (content: string): Component => ({
	type: C.TEXT_DISPLAY,
	content,
});

describe("editor checks", () => {
	it("a modal: title, parts and custom ID", () => {
		expect(issues({ title: "", components: [] })).toEqual([
			"A modal needs a title.",
			"The modal has no custom ID.",
		]);
		expect(
			issues({
				title: "x".repeat(46),
				custom_id: "m",
				components: Array.from({ length: 6 }, () => text("t")),
			}),
		).toEqual([
			"The title is over 45 characters.",
			"A modal has at most 5 parts.",
		]);
		expect(
			issues({ title: "Fine", custom_id: "m", components: [text("t")] }),
		).toEqual([]);
	});

	it("a message: what v2 can't have, what v1 can't have, sizes, empty", () => {
		expect(issues({})).toEqual(["The message is empty."]);
		expect(issues({ content: "hi" })).toEqual([]);
		expect(issues({ embeds: [{ title: "e" }] })).toEqual([]);
		expect(issues({ flags: FLAG.V2 })).toEqual([]);
		expect(
			issues({
				flags: FLAG.V2,
				content: "hi",
				components: [text("x".repeat(4001))],
			}),
		).toEqual([
			"A components v2 message can't have content or embeds.",
			"4001 characters of text: at most 4000.",
		]);
		expect(issues({ flags: FLAG.V2, embeds: [{ title: "e" }] })).toEqual([
			"A components v2 message can't have content or embeds.",
		]);
		expect(issues({ components: [text("t")] })).toEqual([
			"Without components v2, a message has only rows of buttons and selects.",
		]);
		expect(
			issues({
				flags: FLAG.V2,
				components: Array.from({ length: 41 }, () => text("t")),
			}),
		).toEqual(["41 components: at most 40."]);
	});

	it("each part's own checks, and custom IDs used twice", () => {
		expect(
			issues({
				flags: FLAG.V2,
				components: [
					{ type: C.ROW, components: [] },
					{ type: C.ROW },
					{
						type: C.ROW,
						components: Array.from({ length: 6 }, (_, i) =>
							button({ custom_id: `b${i}` }),
						),
					},
					{
						type: C.ROW,
						components: [
							{ type: C.STRING_SELECT, custom_id: "s" },
							button({ custom_id: "b0" }),
						],
					},
					{
						type: C.ROW,
						components: [
							{
								type: C.USER_SELECT,
								custom_id: "u",
							},
						],
					},
					{ type: C.CONTAINER },
					{ type: C.CONTAINER, components: [text("in")] },
					{ type: C.SECTION },
					{
						type: C.SECTION,
						components: [
							text("1"),
							text("2"),
							text("3"),
							text("4"),
						],
						accessory: button({ custom_id: "acc" }),
					},
					{
						type: C.SECTION,
						components: [text("1")],
						accessory: { type: C.THUMBNAIL, media: { url: "u" } },
					},
					button({ custom_id: undefined, label: "Nameless" }),
					button({ custom_id: undefined, url: "https://a.example" }),
					button({ label: undefined, custom_id: "u" }),
					button({
						label: undefined,
						emoji: { name: "👍" },
						custom_id: "e",
					}),
					{
						type: C.STRING_SELECT,
						custom_id: "s",
						options: [{ label: "A", value: "a" }],
					},
				],
			}),
		).toEqual([
			"A row is empty.",
			"A row is empty.",
			"A row has more than 5 buttons.",
			"A select has to be alone in its row.",
			"A select has no options.",
			"A container is empty: drag something into it.",
			"A section has 1 to 3 texts.",
			"A section needs a button, overflow menu or thumbnail beside it.",
			"A section has 1 to 3 texts.",
			'The button "Nameless" has no custom ID.',
			"A button has no label or emoji.",
			"Custom IDs used twice: b0, u, s.",
		]);
	});
});
