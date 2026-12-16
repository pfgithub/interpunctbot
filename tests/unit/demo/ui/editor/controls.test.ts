// The components editor's popover controls (demo/ui/editor/controls.ts): each kind of
// field's HTML for a part's values.

import { describe, expect, it } from "vitest";
import {
	control,
	parseEmoji,
	type Field,
} from "../../../../../demo/ui/editor/controls";

const cases: [string, Field, unknown][] = [
	[
		"text",
		{ k: "label", label: "Label", kind: "text", max: 80 },
		{ label: 'a "b"' },
	],
	[
		"text, no value",
		{ k: "label", label: "Label", kind: "text", placeholder: "p" },
		{},
	],
	[
		"area",
		{ k: "content", label: "Text", kind: "area" },
		{ content: "a\nb" },
	],
	[
		"area, long",
		{ k: "content", label: "Text", kind: "area", max: 4000 },
		{ content: "\n".repeat(20) },
	],
	["number", { k: "min", label: "Min", kind: "number" }, { min: 2 }],
	[
		"emoji, custom",
		{ k: "emoji", label: "Emoji", kind: "emoji" },
		{ emoji: { id: "1", name: "x", animated: true } },
	],
	[
		"emoji, unicode",
		{ k: "emoji", label: "Emoji", kind: "emoji" },
		{ emoji: { name: "👋" } },
	],
	[
		"check, a flag's bit on",
		{ k: "flags", label: "Spoiler", kind: "check", bit: 4 },
		{ flags: 5 },
	],
	[
		"check, a flag's bit off",
		{ k: "flags", label: "Spoiler", kind: "check", bit: 2 },
		{ flags: 5 },
	],
	[
		"check, on when missing",
		{ k: "divider", label: "Divider", kind: "check", on: true },
		{},
	],
	[
		"check, on when missing, false",
		{ k: "divider", label: "Divider", kind: "check", on: true },
		{ divider: false },
	],
	[
		"check, true",
		{ k: "disabled", label: "Disabled", kind: "check" },
		{ disabled: true },
	],
	["check, missing", { k: "disabled", label: "Disabled", kind: "check" }, {}],
	[
		"choice",
		{
			k: "style",
			label: "Style",
			kind: "choice",
			choices: [
				[1, "Primary"],
				[2, "Secondary"],
			],
		},
		{ style: 2 },
	],
	[
		"choice, none picked",
		{
			k: "style",
			label: "Style",
			kind: "choice",
			choices: [
				[1, "Primary"],
				[2, "Secondary"],
			],
		},
		{},
	],
	[
		"choice, the accessory's type",
		{
			k: "accessory",
			label: "Beside",
			kind: "choice",
			choices: [
				[2, "Button"],
				[11, "Thumbnail"],
			],
		},
		{ accessory: { type: 11 } },
	],
	["color, none", { k: "accent_color", label: "Accent", kind: "color" }, {}],
	[
		"color, an accent",
		{ k: "accent_color", label: "Accent", kind: "color" },
		{ accent_color: 0x5865f2 },
	],
	[
		"color, custom",
		{ k: "accent_color", label: "Accent", kind: "color" },
		{ accent_color: 0x123456 },
	],
	[
		"list",
		{
			k: "options",
			label: "Options",
			kind: "list",
			cols: [
				{ k: "label", label: "Label", kind: "text" },
				{ k: "emoji", label: "Emoji", kind: "emoji" },
				{ k: "default", label: "Default", kind: "check" },
			],
			blank: () => ({}),
		},
		{
			options: [
				{ label: "a", emoji: { name: "👋" }, default: true },
				{ label: "b" },
			],
		},
	],
	[
		"list, empty",
		{
			k: "options",
			label: "Options",
			kind: "list",
			cols: [],
			blank: () => ({}),
		},
		{},
	],
];

describe("popover controls", () => {
	it.each(cases)("%s", (_name, field, node) => {
		expect(control(field, 3, node)).toMatchSnapshot();
	});
	it("reads an emoji as typed", () => {
		expect(parseEmoji(" <a:x:1> ")).toEqual({
			name: "x",
			id: "1",
			animated: true,
		});
		expect(parseEmoji("<:x:1>")).toEqual({ name: "x", id: "1" });
		expect(parseEmoji("👋")).toEqual({ name: "👋" });
		expect(parseEmoji(" ")).toBeUndefined();
	});
});
