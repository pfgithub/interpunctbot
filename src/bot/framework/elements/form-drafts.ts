// Unfinished forms (elements.ts): a modal's custom_id with its opener, what was typed
// stored as a draft, the form filled from it, and the "Keep editing" button.

import { MAX_CUSTOM_ID } from "../limits";
import { FIELD, type Field } from "../input";
import { checkCustomId, type Modal, resolveModalAction } from "../message";
import type { ModalInput, ModalItem } from "../modal";
import { isLayout } from "../view";
import type { Response } from "../response";
import type { Catalog } from "../i18n";
import {
	arrayOf,
	number,
	object,
	string,
	type Check,
	type Infer,
} from "../../../db/stored-json";
import type { ElementDef } from "../elements";
import { customId, type At } from "./custom-id";

/** Framework parts of an element's custom_id (an element's own parts can't start with ~~). */
export const OPENER = "~~o";
export const DRAFT = "~~d";
/** The kind of the rows that hold unfinished forms. */
export const DRAFT_KIND = "DRAFT";

/** A modal field as stored: [its key, its value]. */
const DRAFT_VALUE: Check<[string, Field]> = (v, path, problems) => {
	if (!Array.isArray(v) || v.length !== 2) {
		problems.push(`${path}: not a [key, value] pair`);
		return undefined;
	}
	const key = string(v[0], `${path}[0]`, problems);
	const field = FIELD(v[1], `${path}[1]`, problems);
	return key === undefined || field === undefined ? undefined : [key, field];
};

export const DRAFT_STATE = object({
	/** the element's row, and who typed it */
	element: number,
	user: string,
	/** the parts of the message that opened the form */
	opener: arrayOf(string),
	values: arrayOf(DRAFT_VALUE),
});
export type Draft = Infer<typeof DRAFT_STATE>;

/** The modal for its element message, with the opener's parts when they fit. */
export function openModal<M>(
	el: ElementDef<unknown, M>,
	at: At,
	modal: Modal<M>,
	opener: string[],
): Modal {
	const resolved = resolveModalAction(modal, (on) => customId(el, at, on));
	if (modal.keepDraft === false || !modal.items) return resolved;
	const withOpener = resolveModalAction(modal, (on) =>
		customId(el, at, on, [OPENER, ...opener]),
	);
	return withOpener.customId.length <= MAX_CUSTOM_ID ? withOpener : resolved;
}

/** The form with what was typed in it before. */
export function fillModal<M>(
	modal: Modal<M>,
	values: [string, Field][],
): Modal<M> {
	if (!modal.items) return modal;
	const typed = new Map(values);
	const items = modal.items.map((item): ModalItem => {
		if (item.type !== "label") return item;
		const f = typed.get(item.key);
		return f ? { ...item, input: fillInput(item.input, f) } : item;
	});
	return { ...modal, items };
}

function fillInput(input: ModalInput, f: Field): ModalInput {
	switch (input.type) {
		case "textInput": {
			if (f.kind !== "text") return input;
			const { value: _, ...rest } = input;
			return f.value ? { ...rest, value: f.value } : rest;
		}
		case "select":
			return f.kind === "select"
				? {
						...input,
						options: input.options.map((o) => ({
							...o,
							default: f.values.includes(o.value),
						})),
					}
				: input;
		case "userSelect":
		case "roleSelect":
		case "channelSelect":
			return f.kind === "select"
				? { ...input, defaults: f.values }
				: input;
		case "radioGroup":
			return f.kind === "radio"
				? {
						...input,
						options: input.options.map((o) => ({
							...o,
							default: o.value === f.value,
						})),
					}
				: input;
		case "checkboxGroup":
			return f.kind === "checkboxes"
				? {
						...input,
						options: input.options.map((o) => ({
							...o,
							default: f.values.includes(o.value),
						})),
					}
				: input;
		case "checkbox":
			return f.kind === "checkbox"
				? { ...input, default: f.value }
				: input;
		default:
			// mentionable selects and uploads start empty again
			return input;
	}
}

/** Whether an answer refuses what was submitted. */
export function refusal(r: Response | undefined): boolean {
	return (
		r?.kind === "error" ||
		(r?.kind === "reply" && (r.tone === "warning" || r.tone === "error"))
	);
}

/** The refusal, private, with a button under it. */
export function withKeepEditing(
	t: Catalog,
	r: Response,
	buttonId: string,
): Response {
	const keep = {
		type: "button" as const,
		label: t.framework.stale.keepEditing,
		style: "primary" as const,
		customId: checkCustomId(buttonId),
	};
	const answer: Extract<Response, { kind: "reply" }> =
		r.kind === "error"
			? {
					kind: "reply",
					message: { text: r.error.text },
					visibility: "private",
					tone: "error",
				}
			: (r as Extract<Response, { kind: "reply" }>);
	const m = answer.message;
	return {
		...answer,
		message: isLayout(m)
			? { ...m, layout: [...m.layout, { type: "row", row: [keep] }] }
			: { ...m, rows: [...(m.rows ?? []), [keep]] },
	};
}
