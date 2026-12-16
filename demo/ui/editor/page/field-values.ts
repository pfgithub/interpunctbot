// Reading the popover's fields: each field's value from its element, by the field's kind.

import { parseEmoji, type Field } from "../controls.ts";
import { type EditorState, pop } from "./state.ts";

/** What a popover control holds: its text, whether it's ticked, and a swatch's colour. */
export type Read = {
	value: string;
	checked: boolean;
	color: string | undefined;
};

export type FieldOf<K extends Field["kind"]> = Extract<Field, { kind: K }>;

/** A list item's column, from its control. */
export function listItemValue(
	col: FieldOf<"list">["cols"][number],
	read: Read,
) {
	if (col.kind === "check") return read.checked || undefined;
	if (col.kind === "emoji") return parseEmoji(read.value);
	return read.value === "" &&
		col.k !== "label" &&
		col.k !== "value" &&
		col.k !== "media/url"
		? undefined
		: read.value;
}

/** A text field's value: missing when cleared, but for the keys Discord needs. */
function textValue(ed: EditorState, f: Field, read: Read): unknown {
	if (f.k === "content" && ed.selected === "" && read.value === "")
		return undefined;
	return read.value === "" &&
		f.k !== "content" &&
		f.k !== "title" &&
		f.k !== "label" &&
		!f.k.endsWith("url")
		? undefined
		: read.value;
}

function checkValue(f: FieldOf<"check">, { checked }: Read): unknown {
	if (f.set) return checked;
	if (f.keep) return checked;
	if (f.on) return checked ? undefined : false;
	return checked || undefined;
}

/** A swatch's colour, none, or the custom picker's. */
function colorValue(_f: Field, { value, color }: Read): unknown {
	if (color === "none") return undefined;
	if (color !== undefined) return Number(color);
	return parseInt(value.slice(1), 16);
}

/** Each kind of field's value, from its control (a list's is per item: onListField). */
function fieldValues(ed: EditorState): {
	[K in Exclude<Field["kind"], "list">]: (
		f: FieldOf<K>,
		read: Read,
	) => unknown;
} {
	return {
		text: textValue.bind(null, ed),
		area: textValue.bind(null, ed),
		number: (_f, { value }) => (value === "" ? undefined : Number(value)),
		emoji: (_f, { value }) => parseEmoji(value),
		check: checkValue,
		choice: (_f, { value }) =>
			Number.isNaN(Number(value)) ? value : Number(value),
		color: colorValue,
	};
}

/** A field's value from its control, by its kind's reader in fieldValues. */
export function fieldValue(
	ed: EditorState,
	f: Exclude<Field, { kind: "list" }>,
	read: Read,
): unknown {
	// TypeScript can't tie fieldValues[f.kind] to f's own kind
	const reader = fieldValues(ed)[f.kind] as (f: Field, read: Read) => unknown;
	return reader(f, read);
}

/** The custom swatch while its picker is open (the popover isn't drawn again). */
export function showCustomColor(
	ed: EditorState,
	el: HTMLElement & { value: string },
): void {
	el.parentElement!.style.setProperty("--c", el.value);
	for (const sw of pop.querySelectorAll(".swatch.on"))
		sw.classList.remove("on");
	el.parentElement!.classList.add("on");
}

/** A change from the popover's controls. */
/** A popover control that edits a field: an input, a text box, a select or a swatch. */
export type FieldElement =
	| HTMLInputElement
	| HTMLTextAreaElement
	| HTMLSelectElement
	| HTMLButtonElement;

/** The field control an event came from, if it came from one. */
export function fieldElement(t: EventTarget | null): FieldElement | undefined {
	return t instanceof HTMLInputElement ||
		t instanceof HTMLTextAreaElement ||
		t instanceof HTMLSelectElement ||
		t instanceof HTMLButtonElement
		? t
		: undefined;
}
