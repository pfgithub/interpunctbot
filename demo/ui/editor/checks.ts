// The editor's checks of a message or modal: what Discord would refuse, or show
// differently (page.ts shows them under the canvas).

import {
	allComponents,
	COMPONENT as C,
	type Component,
} from "../../flow/view.ts";
import {
	isModal,
	isV2,
	type Doc,
	type MessageDoc,
	type ModalDoc,
} from "./model.ts";
import {
	MAX_COMPONENTS,
	MAX_LAYOUT_TEXT,
	MAX_ROW_BUTTONS,
} from "../../../src/bot/framework/limits.ts";

/** Discord's limits on a modal: its title's characters, and its parts. */
const MAX_MODAL_TITLE = 45;
const MAX_MODAL_PARTS = 5;

function modalIssues(doc: ModalDoc): string[] {
	const out: string[] = [];
	if (!doc.title) out.push("A modal needs a title.");
	if (doc.title.length > MAX_MODAL_TITLE)
		out.push(`The title is over ${MAX_MODAL_TITLE} characters.`);
	if (doc.components.length > MAX_MODAL_PARTS)
		out.push(`A modal has at most ${MAX_MODAL_PARTS} parts.`);
	if (!doc.custom_id) out.push("The modal has no custom ID.");
	return out;
}

/** `all`: every component of the message, nested ones included. */
function messageIssues(doc: MessageDoc, all: Component[]): string[] {
	const out: string[] = [];
	const v2 = isV2(doc);
	if (v2 && (doc.content || doc.embeds?.length))
		out.push("A components v2 message can't have content or embeds.");
	if (!v2 && (doc.components ?? []).some((c) => c.type !== C.ROW))
		out.push(
			"Without components v2, a message has only rows of buttons and selects.",
		);
	if (all.length > MAX_COMPONENTS)
		out.push(`${all.length} components: at most ${MAX_COMPONENTS}.`);
	const chars = all.reduce(
		(n, c) =>
			n + (c.type === C.TEXT_DISPLAY ? (c.content ?? "").length : 0),
		0,
	);
	if (chars > MAX_LAYOUT_TEXT)
		out.push(`${chars} characters of text: at most ${MAX_LAYOUT_TEXT}.`);
	if (
		!v2 &&
		!doc.content &&
		!doc.embeds?.length &&
		!(doc.components ?? []).length
	)
		out.push("The message is empty.");
	return out;
}

/** Each kind of component's own checks, by its type. */
const PART_CHECKS: Record<number, (c: Component, out: string[]) => void> = {
	[C.ROW]: (c, out) => {
		const list = c.components ?? [];
		if (!list.length) out.push("A row is empty.");
		if (list.length > MAX_ROW_BUTTONS)
			out.push(`A row has more than ${MAX_ROW_BUTTONS} buttons.`);
		if (list.some((x) => x.type !== C.BUTTON) && list.length > 1)
			out.push("A select has to be alone in its row.");
	},
	[C.CONTAINER]: (c, out) => {
		if (!(c.components ?? []).length)
			out.push("A container is empty: drag something into it.");
	},
	[C.SECTION]: (c, out) => {
		const n = (c.components ?? []).length;
		if (n < 1 || n > 3) out.push("A section has 1 to 3 texts.");
		if (!c.accessory)
			out.push("A section needs a button or thumbnail beside it.");
	},
	[C.BUTTON]: (c, out) => {
		if (!c.url && !c.custom_id)
			out.push(`The button "${c.label ?? ""}" has no custom ID.`);
		if (!c.label && !c.emoji) out.push("A button has no label or emoji.");
	},
	[C.STRING_SELECT]: (c, out) => {
		if (!(c.options ?? []).length) out.push("A select has no options.");
	},
};

function duplicateIds(all: Component[]): string[] {
	const ids = all.map((c) => c.custom_id).filter((x) => x);
	const twice = ids.filter((x, i) => ids.indexOf(x) !== i);
	return twice.length
		? [`Custom IDs used twice: ${[...new Set(twice)].join(", ")}.`]
		: [];
}

/** What Discord would refuse, or show differently. */
export function issues(doc: Doc): string[] {
	const all = allComponents(doc.components ?? []);
	const out = isModal(doc) ? modalIssues(doc) : messageIssues(doc, all);
	for (const c of all) PART_CHECKS[c.type]?.(c, out);
	out.push(...duplicateIds(all));
	return out;
}
