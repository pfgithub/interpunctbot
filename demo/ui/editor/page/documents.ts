// The documents the editor edits: the samples it starts with, reading pasted JSON, and
// finding a part and naming it.

import {
	allComponents,
	COMPONENT as C,
	FLAG,
	type Component,
} from "../../../../sim/flow/view.ts";
import { isModal, type Doc, type MessageDoc, type ModalDoc } from "../model.ts";
import { arrayAt, isRecord, valueAt } from "../paths.ts";
import type { EditorState } from "./state.ts";

export function sampleMessage(): MessageDoc {
	return {
		flags: FLAG.V2,
		components: [
			{
				type: C.CONTAINER,
				components: [
					{
						type: C.TEXT_DISPLAY,
						content: "## A heading\nSome text with **markdown**.",
					},
					{
						type: C.SECTION,
						components: [
							{
								type: C.TEXT_DISPLAY,
								content: "A section: text beside a button",
							},
						],
						accessory: {
							type: C.BUTTON,
							style: 2,
							label: "Edit",
							custom_id: "edit",
						},
					},
				],
			},
			{
				type: C.ROW,
				components: [
					{
						type: C.BUTTON,
						style: 1,
						label: "Button",
						custom_id: "button",
					},
				],
			},
		],
	};
}

export function sampleModal(): ModalDoc {
	return {
		title: "Form",
		custom_id: "form",
		components: [
			{
				type: C.LABEL,
				label: "Question",
				component: {
					type: C.TEXT_INPUT,
					custom_id: "answer",
					style: 1,
				},
			},
		],
	};
}

/** A message or a modal from pasted JSON: the payload, an interaction response's data, a
 * components list, or Discohook's export. A string says why it isn't one. */
export function normalise(ed: EditorState, raw: unknown): Doc | string {
	const d = parse(raw);
	return typeof d === "string" ? d : ed.keys.assign(d);
}

/**
 * Pasted JSON as a document. Its parts are taken as they are: the editor shows what Discord
 * would refuse (checks.ts) instead of refusing them here, so the casts below are where
 * pasted JSON becomes the document's types.
 */
export function parse(raw: unknown): Doc | string {
	let x = raw;
	if (isRecord(x)) {
		const first: unknown = arrayAt("messages", x)?.[0];
		if (isRecord(first) && "data" in first) x = first.data;
		else if ("type" in x && isRecord(x.data)) x = x.data;
	}
	if (Array.isArray(x)) {
		const list = x as Component[];
		return {
			flags: list.some((c) => c.type !== C.ROW) ? FLAG.V2 : 0,
			components: list,
		};
	}
	if (!isRecord(x)) return "That isn't a message or a modal.";
	const o = x;
	if (typeof o.title === "string")
		return {
			...o,
			title: o.title,
			components: (o.components as Component[]) ?? [],
		};
	if ("components" in o || "content" in o || "embeds" in o) return o;
	return "That isn't a message or a modal: no components, content or title.";
}

export function get(
	ed: EditorState,
	path: string,
	from: unknown = ed.doc,
): unknown {
	return valueAt(path, from);
}

/** `v` as a component, if it is one (an object with a numeric type). */
export function asComponent(v: unknown): Component | undefined {
	return isRecord(v) && typeof v.type === "number"
		? (v as Component)
		: undefined;
}

/** The component at `path` in the document, if a part is there. */
export function componentAt(
	ed: EditorState,
	path: string,
): Component | undefined {
	return asComponent(get(ed, path));
}

const TYPE_NAMES = new Map<number, string>([
	[C.ROW, "Row"],
	[C.BUTTON, "Button"],
	[C.STRING_SELECT, "Select"],
	[C.TEXT_INPUT, "Text input"],
	[C.USER_SELECT, "User select"],
	[C.ROLE_SELECT, "Role select"],
	[C.MENTIONABLE_SELECT, "Mentionable select"],
	[C.CHANNEL_SELECT, "Channel select"],
	[C.SECTION, "Section"],
	[C.TEXT_DISPLAY, "Text"],
	[C.THUMBNAIL, "Thumbnail"],
	[C.MEDIA_GALLERY, "Media gallery"],
	[C.FILE, "File"],
	[C.SEPARATOR, "Separator"],
	[C.CONTAINER, "Container"],
	[C.LABEL, "Label"],
	[C.FILE_UPLOAD, "File upload"],
	[C.RADIO_GROUP, "Radio group"],
	[C.CHECKBOX_GROUP, "Checkbox group"],
	[C.CHECKBOX, "Checkbox"],
	[C.COLLAPSIBLE, "Collapsible"],
	[C.OVERFLOW_MENU, "Overflow menu"],
	[C.MENU_ACTION_ITEM, "Menu item"],
	[C.COLOR_PICKER, "Color picker"],
]);

export function nameOfPart(ed: EditorState, path: string): string {
	if (path === "") return isModal(ed.doc) ? "Modal" : "Message";
	if (path === "title") return "Title";
	if (path === "content") return "Content";
	if (/^embeds\/\d+$/.test(path)) return "Embed";
	if (/\/items\/\d+$/.test(path))
		return componentAt(ed, path.replace(/\/items\/\d+$/, ""))?.type ===
			C.COLLAPSIBLE
			? "Collapsible part"
			: "Image";
	if (/\/groups\/\d+$/.test(path)) return "Menu group";
	if (/\/options\/\d+$/.test(path)) return "Option";
	const c = componentAt(ed, path);
	return (c && TYPE_NAMES.get(c.type)) ?? `Type ${c?.type}`;
}

export function freshId(ed: EditorState, prefix: string): string {
	const used = new Set(
		allComponents(ed.doc.components ?? []).map((c) => c.custom_id),
	);
	if (!used.has(prefix)) return prefix;
	for (let i = 2; ; i++)
		if (!used.has(`${prefix}_${i}`)) return `${prefix}_${i}`;
}
