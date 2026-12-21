// The popover's fields for each kind of part: what can be edited, with Discord's limits.

import {
	COMPONENT as C,
	FLAG,
	type Component,
} from "../../../../sim/flow/view.ts";
import { isModal, isV2 } from "../model.ts";
import type { Field } from "../controls.ts";
import { arrayAt, nodePath, type Json } from "../paths.ts";
import {
	MAX_COLLAPSIBLE_TEXT,
	MAX_CONTENT,
	MAX_LABEL,
	MAX_MENU_ITEM_DESCRIPTION,
	MAX_LAYOUT_TEXT,
	MAX_SELECT_OPTION_TEXT,
	MAX_SELECT_PLACEHOLDER,
	MODAL_LIMITS,
} from "../../../../src/bot/framework/limits.ts";
import type { EditorState } from "./state.ts";
import { get, asComponent, componentAt, freshId } from "./documents.ts";
import {
	IMAGE,
	PICTURE_HINT,
	button,
	overflowMenu,
	text,
	stringSelect,
	input,
} from "./templates.ts";

const STYLES: [number, string][] = [
	[1, "Primary"],
	[2, "Secondary"],
	[3, "Success"],
	[4, "Danger"],
	[5, "Link"],
];

function buttonFields(ed: EditorState, c: Component): Field[] {
	return [
		{ k: "label", label: "Label", kind: "text", max: MAX_LABEL },
		{ k: "emoji", label: "Emoji", kind: "emoji" },
		{
			k: "style",
			label: "Style",
			kind: "choice",
			choices: STYLES,
			set: (node, v) => {
				node.style = v;
				if (v === 5) {
					delete node.custom_id;
					node.url ??= "https://example.com";
				} else {
					delete node.url;
					node.custom_id ??= freshId(ed, "button");
				}
			},
		},
		c.style === 5
			? { k: "url", label: "URL", kind: "text" }
			: { k: "custom_id", label: "Custom ID", kind: "text" },
		{ k: "disabled", label: "Disabled", kind: "check" },
	];
}

const MENU_ITEM_STYLES: [number, string][] = [
	[1, "Default"],
	[2, "Danger"],
	[3, "Link"],
];

/** An overflow menu item's fields: an action (default or danger) or a link. */
function menuItemFields(ed: EditorState, c: Component): Field[] {
	return [
		{ k: "label", label: "Label", kind: "text", max: MAX_LABEL },
		{
			k: "description",
			label: "Description",
			kind: "text",
			max: MAX_MENU_ITEM_DESCRIPTION,
		},
		{ k: "emoji", label: "Emoji", kind: "emoji" },
		{
			k: "style",
			label: "Style",
			kind: "choice",
			choices: MENU_ITEM_STYLES,
			set: (node, v) => {
				node.style = v;
				if (v === 3) {
					delete node.custom_id;
					node.url ??= "https://example.com";
				} else {
					delete node.url;
					node.custom_id ??= freshId(ed, "action");
				}
			},
		},
		c.style === 3
			? { k: "url", label: "URL", kind: "text" }
			: { k: "custom_id", label: "Custom ID", kind: "text" },
		{ k: "disabled", label: "Disabled", kind: "check" },
	];
}

const OPTION_COLS: Extract<Field, { kind: "list" }>["cols"] = [
	{ k: "label", label: "Label", kind: "text" },
	{ k: "value", label: "Value", kind: "text" },
	{ k: "description", label: "Description", kind: "text" },
	{ k: "emoji", label: "Emoji", kind: "emoji" },
	{ k: "default", label: "Default", kind: "check" },
];

function optionsField(ed: EditorState, pre = ""): Field {
	return {
		k: pre + "options",
		label: "Options",
		kind: "list",
		cols: OPTION_COLS,
		blank: () => {
			const n =
				(arrayAt(pre + "options", get(ed, nodePath(ed.selected ?? "")))
					?.length ?? 0) + 1;
			return { label: `Option ${n}`, value: String(n) };
		},
	};
}

const SELECT_TYPES: [number, string][] = [
	[C.STRING_SELECT, "Options"],
	[C.USER_SELECT, "Users"],
	[C.ROLE_SELECT, "Roles"],
	[C.MENTIONABLE_SELECT, "Users and roles"],
	[C.CHANNEL_SELECT, "Channels"],
];

function selectFields(
	ed: EditorState,
	c: Component,
	{ pre = "", modal = false }: { pre?: string; modal?: boolean } = {},
): Field[] {
	return [
		...(modal
			? []
			: [
					{
						k: pre + "type",
						label: "Selects",
						kind: "choice",
						choices: SELECT_TYPES,
						set: (node: Json, v: unknown) => {
							node.type = v;
							if (v === C.STRING_SELECT)
								node.options ??= stringSelect(ed).options;
							else delete node.options;
						},
					} satisfies Field,
				]),
		{ k: pre + "custom_id", label: "Custom ID", kind: "text" },
		{
			k: pre + "placeholder",
			label: "Placeholder",
			kind: "text",
			max: MAX_SELECT_PLACEHOLDER,
		},
		{ k: pre + "min_values", label: "At least", kind: "number" },
		{ k: pre + "max_values", label: "At most", kind: "number" },
		...(modal
			? [
					{
						k: pre + "required",
						label: "Required",
						kind: "check",
						on: true,
					} satisfies Field,
				]
			: [
					{
						k: pre + "disabled",
						label: "Disabled",
						kind: "check",
					} satisfies Field,
				]),
		// a message's options are on the canvas (click the select to show them)
		...(c.type === C.STRING_SELECT && modal ? [optionsField(ed, pre)] : []),
	];
}

const INPUT_TYPES: [number, string][] = [
	[C.TEXT_INPUT, "Text"],
	[C.STRING_SELECT, "Dropdown"],
	[C.USER_SELECT, "User select"],
	[C.ROLE_SELECT, "Role select"],
	[C.MENTIONABLE_SELECT, "Mentionable select"],
	[C.CHANNEL_SELECT, "Channel select"],
	[C.RADIO_GROUP, "Radio group"],
	[C.CHECKBOX_GROUP, "Checkbox group"],
	[C.CHECKBOX, "Checkbox"],
	[C.FILE_UPLOAD, "File upload"],
	[C.COLOR_PICKER, "Color picker"],
];

/** A modal input's fields (`pre`: "component/" under a label). */
function inputFields(ed: EditorState, c: Component, pre: string): Field[] {
	const req: Field = {
		k: pre + "required",
		label: "Required",
		kind: "check",
		on: true,
	};
	switch (c.type) {
		case C.TEXT_INPUT:
			return [
				{
					k: pre + "style",
					label: "Size",
					kind: "choice",
					choices: [
						[1, "Short"],
						[2, "Paragraph"],
					],
				},
				{ k: pre + "custom_id", label: "Custom ID", kind: "text" },
				{
					k: pre + "placeholder",
					label: "Placeholder",
					kind: "text",
					max: 100,
				},
				{ k: pre + "value", label: "Prefilled", kind: "area" },
				{ k: pre + "min_length", label: "Min length", kind: "number" },
				{ k: pre + "max_length", label: "Max length", kind: "number" },
				req,
			];
		case C.STRING_SELECT:
		case C.USER_SELECT:
		case C.ROLE_SELECT:
		case C.MENTIONABLE_SELECT:
		case C.CHANNEL_SELECT:
			return selectFields(ed, c, { pre, modal: true });
		case C.RADIO_GROUP:
		case C.CHECKBOX_GROUP:
			return [
				{ k: pre + "custom_id", label: "Custom ID", kind: "text" },
				req,
				optionsField(ed, pre),
			];
		case C.CHECKBOX:
			return [
				{ k: pre + "custom_id", label: "Custom ID", kind: "text" },
				{ k: pre + "value", label: "Checked", kind: "check" },
			];
		case C.COLOR_PICKER:
			return [
				{ k: pre + "custom_id", label: "Custom ID", kind: "text" },
				{ k: pre + "default", label: "Starts as", kind: "color" },
				req,
			];
		default:
			return [
				{ k: pre + "custom_id", label: "Custom ID", kind: "text" },
				{ k: pre + "min_values", label: "At least", kind: "number" },
				{ k: pre + "max_values", label: "At most", kind: "number" },
				req,
			];
	}
}

function flag(bit: number, label: string, hint?: string): Field {
	return {
		k: "flags",
		bit,
		label,
		hint,
		kind: "check",
		set: (node, v) => {
			const flags =
				(typeof node.flags === "number" ? node.flags : 0) & ~bit;
			node.flags = v ? flags | bit : flags;
		},
	};
}

/** The fields a selection edits. */
export function fieldsFor(ed: EditorState, path: string): Field[] {
	if (path === "content")
		return [
			{ k: "content", label: "Content", kind: "area", max: MAX_CONTENT },
		];
	if (path === "title" || (path === "" && isModal(ed.doc)))
		return [
			{
				k: "title",
				label: "Title",
				kind: "text",
				max: MODAL_LIMITS.title,
			},
			{ k: "custom_id", label: "Custom ID", kind: "text" },
		];
	if (path === "") return messageFields(ed);
	if (/^embeds\/\d+$/.test(path)) return [];
	if (/\/items\/\d+$/.test(path))
		return componentAt(ed, path.replace(/\/items\/\d+$/, ""))?.type ===
			C.COLLAPSIBLE
			? foldFields()
			: imageFields();
	if (/\/groups\/\d+$/.test(path))
		return [
			{
				k: "label",
				label: "Group label",
				kind: "text",
				max: MAX_LABEL,
				hint: "Shown above the group's items (optional)",
			},
		];
	if (/\/options\/\d+$/.test(path))
		return [
			{
				k: "label",
				label: "Label",
				kind: "text",
				max: MAX_SELECT_OPTION_TEXT,
			},
			{
				k: "value",
				label: "Value",
				kind: "text",
				max: MAX_SELECT_OPTION_TEXT,
			},
			{
				k: "description",
				label: "Description",
				kind: "text",
				max: MAX_SELECT_OPTION_TEXT,
			},
			{ k: "emoji", label: "Emoji", kind: "emoji" },
			{ k: "default", label: "Selected by default", kind: "check" },
		];
	const c = componentAt(ed, path);
	return c ? (componentFields(ed).get(c.type)?.(c) ?? []) : [];
}

/** The message's own fields: its content (not in a layout) and its flags. */
function messageFields(ed: EditorState): Field[] {
	return [
		...(isV2(ed.doc)
			? []
			: [
					{
						k: "content",
						label: "Content",
						kind: "area",
						max: MAX_CONTENT,
					} satisfies Field,
				]),
		{
			...flag(
				FLAG.V2,
				"Components v2",
				"Layouts: text, sections, containers. No content or embeds.",
			),
			set: (_node, v) => {
				// the message itself is selected: its flags are the document's
				if (isModal(ed.doc)) return;
				const d = ed.doc;
				d.flags = v
					? (d.flags ?? 0) | FLAG.V2
					: (d.flags ?? 0) & ~FLAG.V2;
				// the content becomes the first text, and back
				if (v && d.content) {
					d.components = [text(d.content), ...(d.components ?? [])];
					delete d.content;
				}
				const first = d.components?.[0];
				if (!v && first?.type === C.TEXT_DISPLAY && !d.content) {
					d.content = first.content;
					d.components = d.components!.slice(1);
				}
			},
		},
		flag(FLAG.EPHEMERAL, "Only you can see this (ephemeral)"),
		flag(FLAG.SUPPRESS_NOTIFICATIONS, "Silent"),
	];
}

/** A collapsible's part's fields. */
function foldFields(): Field[] {
	return [
		{
			k: "label",
			label: "Label",
			kind: "text",
			max: MAX_COLLAPSIBLE_TEXT,
			hint: "Plain text, no markdown",
		},
		{
			k: "description",
			label: "Description",
			kind: "text",
			max: MAX_COLLAPSIBLE_TEXT,
		},
		{
			k: "expanded",
			label: "Open to start with",
			kind: "check",
			hint: "Each member opens and closes it for themselves",
		},
	];
}

/** A gallery image's or a thumbnail's fields. */
function imageFields(): Field[] {
	return [
		{
			k: "media/url",
			label: "Image URL",
			kind: "text",
			hint: PICTURE_HINT,
		},
		{ k: "description", label: "Alt text", kind: "text" },
		{ k: "spoiler", label: "Spoiler", kind: "check" },
	];
}

/** Each component type's fields; a type without an entry has none. */
function componentFields(ed: EditorState) {
	return new Map<number, (c: Component) => Field[]>([
		[
			C.TEXT_DISPLAY,
			() => [
				{
					k: "content",
					label: "Text",
					kind: "area",
					max: MAX_LAYOUT_TEXT,
					hint: "Markdown: **bold**, # heading, -# small, [link](https://…), <@id>, <#id>",
				},
			],
		],
		[C.BUTTON, buttonFields.bind(null, ed)],
		[C.MENU_ACTION_ITEM, menuItemFields.bind(null, ed)],
		...[
			C.STRING_SELECT,
			C.USER_SELECT,
			C.ROLE_SELECT,
			C.MENTIONABLE_SELECT,
			C.CHANNEL_SELECT,
		].map((t): [number, (c: Component) => Field[]] => [
			t,
			(c) => selectFields(ed, c),
		]),
		[
			C.TEXT_INPUT,
			(c) => [
				{
					k: "label",
					label: "Label",
					kind: "text",
					max: MODAL_LIMITS.label,
				},
				...inputFields(ed, c, ""),
			],
		],
		[
			C.SECTION,
			() => [
				{
					k: "accessory",
					label: "Beside the text",
					kind: "choice",
					choices: [
						[C.BUTTON, "A button"],
						[C.OVERFLOW_MENU, "An overflow menu"],
						[C.THUMBNAIL, "A thumbnail"],
					],
					set: (node, v) => {
						node.accessory =
							v === C.THUMBNAIL
								? { type: C.THUMBNAIL, media: { url: IMAGE } }
								: v === C.OVERFLOW_MENU
									? overflowMenu(ed)
									: button(ed);
					},
				},
			],
		],
		[C.THUMBNAIL, imageFields],
		[
			C.FILE,
			() => [
				{
					k: "file/url",
					label: "File",
					kind: "text",
					hint: "attachment://name of an attached file",
				},
				{ k: "spoiler", label: "Spoiler", kind: "check" },
			],
		],
		[
			C.SEPARATOR,
			() => [
				{
					k: "divider",
					label: "Line",
					kind: "check",
					on: true,
					keep: true,
				},
				{
					k: "spacing",
					label: "Space",
					kind: "choice",
					choices: [
						[1, "Small"],
						[2, "Large"],
					],
				},
			],
		],
		[
			C.CONTAINER,
			() => [
				{ k: "accent_color", label: "Accent", kind: "color" },
				{ k: "spoiler", label: "Spoiler", kind: "check" },
			],
		],
		[
			C.LABEL,
			(c) => [
				{
					k: "label",
					label: "Label",
					kind: "text",
					max: MODAL_LIMITS.label,
				},
				{
					k: "description",
					label: "Description",
					kind: "text",
					max: MODAL_LIMITS.description,
				},
				{
					k: "component/type",
					label: "Input",
					kind: "choice",
					choices: INPUT_TYPES,
					set: (node, v) => {
						if (typeof v !== "number") return;
						node.component = input(
							ed,
							v,
							asComponent(node.component),
						);
					},
				},
				...inputFields(
					ed,
					c.component ?? { type: C.TEXT_INPUT },
					"component/",
				),
			],
		],
	]);
}
