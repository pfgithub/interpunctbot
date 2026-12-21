// The parts the palette offers, and the parts the editor adds (a button, a text, a select,
// a form field), grouped as the palette shows them.

import {
	BOT_NAME,
	COMPONENT as C,
	type Component,
} from "../../../../sim/flow/view.ts";
import type { PaletteItem } from "../canvas.tsx";
import {
	find,
	isModal,
	isV2,
	type Doc,
	type Keyed,
	type Part,
} from "../model.ts";
import { SLOT_ID, SLOTS } from "../../../../src/bot/framework/design-code.ts";
import type { EditorState } from "./state.ts";
import { freshId } from "./documents.ts";

export const IMAGE = "https://cdn.discordapp.com/embed/avatars/0.png";

// a design's pictures are posted in Discord first (src/bot/framework/design.ts pictureLink)
export const PICTURE_HINT =
	"Post the picture in Discord, then paste its Copy Media Link (on a phone: hold it, Share, Copy Link). The link shows here for a day; in Discord for good";

/** Something the palette adds: dragged in, or clicked. */
export type Item = { name: string; make: () => Keyed };

export const button = (ed: EditorState): Component => ({
	type: C.BUTTON,
	style: 2,
	label: "Button",
	custom_id: freshId(ed, "button"),
});

export const text = (content = "Text"): Component => ({
	type: C.TEXT_DISPLAY,
	content,
});

export const stringSelect = (ed: EditorState): Component => ({
	type: C.STRING_SELECT,
	custom_id: freshId(ed, "select"),
	placeholder: "Make a selection",
	options: [
		{ label: "Option 1", value: "1" },
		{ label: "Option 2", value: "2" },
	],
});

/** A modal input of `type`, keeping `old`'s custom_id. */
export function input(
	ed: EditorState,
	type: number,
	old?: Component,
): Component {
	const custom_id = old?.custom_id ?? freshId(ed, "field");
	const options = [
		{ label: "Option 1", value: "1" },
		{ label: "Option 2", value: "2" },
	];
	switch (type) {
		case C.TEXT_INPUT:
			return { type, custom_id, style: 1 };
		case C.STRING_SELECT:
		case C.RADIO_GROUP:
		case C.CHECKBOX_GROUP:
			return { type, custom_id, options };
		case C.COLOR_PICKER:
			return { type, custom_id, default: 0x5865f2 };
		default:
			return { type, custom_id };
	}
}

const labelled =
	(ed: EditorState, label: string, type: number, style?: number) => () => {
		const c = input(ed, type);
		if (style) c.style = style;
		return { type: C.LABEL, label, component: c };
	};

const row = (...components: Component[]): Component => ({
	type: C.ROW,
	components,
});

/** A new option for the open select, numbered after its options. */
function option(ed: EditorState): Keyed {
	const sel = ed.open ? find(ed.doc, ed.open)?.part : undefined;
	const n = (sel && "options" in sel ? (sel.options?.length ?? 0) : 0) + 1;
	return { label: `Option ${n}`, value: String(n) };
}

/** The document's collapsibles (at the top, or in a container). */
function collapsibles(d: Doc): Component[] {
	return (d.components ?? [])
		.flatMap((c) => [c, ...(c.components ?? [])])
		.filter((c) => c.type === C.COLLAPSIBLE);
}

/** A collapsible's part, numbered after the parts of the document's collapsibles. */
function fold(ed: EditorState): Keyed {
	const n = collapsibles(ed.doc).flatMap((c) => c.items ?? []).length + 1;
	return { label: `Part ${n}`, components: [text()] };
}

/** An action for the open overflow menu (`link`: a link). */
function menuItem(ed: EditorState, link: boolean): Component {
	return link
		? {
				type: C.MENU_ACTION_ITEM,
				style: 3,
				label: "Link",
				url: "https://example.com",
			}
		: {
				type: C.MENU_ACTION_ITEM,
				label: "Action",
				custom_id: freshId(ed, "action"),
			};
}

/** A new overflow menu: one group with one action. */
export const overflowMenu = (ed: EditorState): Component => ({
	type: C.OVERFLOW_MENU,
	groups: [{ components: [menuItem(ed, false)] }],
});

const LAYOUT: Item[] = [
	{ name: "Text", make: () => text() },
	{ name: "Container", make: () => ({ type: C.CONTAINER, components: [] }) },
	{
		name: "Collapsible",
		make: () => ({
			type: C.COLLAPSIBLE,
			items: [{ label: "Part 1", components: [text()] }],
		}),
	},
	{
		name: "Separator",
		make: () => ({ type: C.SEPARATOR, divider: true, spacing: 1 }),
	},
];

// a button makes a row of its own (beside a text, a section); an image makes a gallery
// (beside a text, a section's thumbnail)
function interactiveItems(ed: EditorState): Item[] {
	return [
		{ name: "Button", make: button.bind(null, ed) },
		{ name: "Select menu", make: () => row(stringSelect(ed)) },
		// an overflow menu goes where a button goes (components v2 only)
		...(isV2(ed.doc)
			? [{ name: "Overflow menu", make: () => overflowMenu(ed) }]
			: []),
	];
}

const MEDIA: Item[] = [
	{ name: "Image", make: () => ({ media: { url: IMAGE } }) },
	{
		name: "File",
		make: () => ({ type: C.FILE, file: { url: "attachment://file.txt" } }),
	},
];

function optionItems(ed: EditorState): Item[] {
	return [{ name: "Option", make: option.bind(null, ed) }];
}

// inter·punct's own parts, for a design code (src/bot/framework/design.ts SLOTS): a row with
// one button the bot swaps for the real thing where it stands, and the member's mention
const BOT_BLOCKS: Item[] = [
	{ name: "Member's mention", make: () => text("{Mention}") },
	...Object.entries(SLOTS).map(([slot, name]) => ({
		name,
		make: () =>
			row({
				type: C.BUTTON,
				style: 2,
				label: name,
				custom_id: SLOT_ID + slot,
			}),
	})),
];

/** A modal field: its name in the palette, its label, its component type and style. */
type FieldTemplate = [
	name: string,
	label: string,
	type: number,
	style?: number,
];

const FIELD_TEMPLATES: FieldTemplate[] = [
	["Short answer", "Question", C.TEXT_INPUT, 1],
	["Paragraph", "Question", C.TEXT_INPUT, 2],
	["Dropdown", "Choose", C.STRING_SELECT],
	["User select", "User", C.USER_SELECT],
	["Role select", "Role", C.ROLE_SELECT],
	["Channel select", "Channel", C.CHANNEL_SELECT],
	["Radio group", "Choose one", C.RADIO_GROUP],
	["Checkboxes", "Choose", C.CHECKBOX_GROUP],
	["Checkbox", "Agree", C.CHECKBOX],
	["Color picker", "Color", C.COLOR_PICKER],
	["File upload", "File", C.FILE_UPLOAD],
];

function fieldItems(ed: EditorState): Item[] {
	return FIELD_TEMPLATES.map(([name, label, type, style]) => ({
		name,
		make: labelled(ed, label, type, style),
	}));
}

/** A new part from an item, with keys (`key`: its own). */
export function made(ed: EditorState, item: Item, key?: string): Keyed {
	const x = item.make();
	if (key) x._k = key;
	// keyed as a list's only entry: an image or option has no type, but assign walks it the same
	ed.keys.assign({ components: [x as Part] });
	return x;
}

/** The palette's groups for a kind of document: a modal, a legacy message, a layout. */
function paletteGroups(ed: EditorState, doc: Doc): [string, Item[]][] {
	if (isModal(doc))
		return [
			["Fields", fieldItems(ed)],
			["Layout", [LAYOUT[0]!]],
		];
	if (!isV2(doc)) return [["Interactive", interactiveItems(ed)]];
	return [
		["Layout", LAYOUT],
		["Interactive", interactiveItems(ed)],
		["Media", MEDIA],
		[BOT_NAME, BOT_BLOCKS],
	];
}

/** The palette's groups for the document. */
export function palette(ed: EditorState): [string, Item[]][] {
	const groups = paletteGroups(ed, ed.doc);
	const sel = ed.open ? find(ed.doc, ed.open)?.part : undefined;
	if (sel && "type" in sel && sel.type === C.STRING_SELECT)
		groups.push(["Select menu", optionItems(ed)]);
	if (sel && "type" in sel && sel.type === C.OVERFLOW_MENU)
		groups.push([
			"Overflow menu",
			[
				{ name: "Action", make: () => menuItem(ed, false) },
				{ name: "Link", make: () => menuItem(ed, true) },
			],
		]);
	// a part for a collapsible the message has
	if (collapsibles(ed.doc).length)
		groups.push(["Collapsible", [{ name: "Part", make: () => fold(ed) }]]);
	return groups;
}

/** The palette as the canvas shows it (with the message's own parts, without components v2). */
export function canvasPalette(ed: EditorState): [string, PaletteItem[]][] {
	const groups: [string, PaletteItem[]][] = palette(ed).map(
		([title, items]) => [
			title,
			items.map((i) => ({
				name: i.name,
				make: (key: string) => made(ed, i, key),
			})),
		],
	);
	if (!isModal(ed.doc) && !isV2(ed.doc))
		groups.push([
			"Message",
			[
				...(ed.doc.content
					? []
					: [{ name: "Content", cmd: "add-content" }]),
				{ name: "Embed", cmd: "add-embed" },
			],
		]);
	return groups;
}
